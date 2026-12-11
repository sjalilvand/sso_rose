import { createHash, randomBytes } from "crypto";
import { db } from "@/lib/db";
import { ApiError, ipFromRequest } from "@/lib/auth";
import type { ApiClient } from "@prisma/client";

// ---------- فهرست دسترسی‌های وب‌سرویس ----------

export const API_SCOPES: { key: string; label: string }[] = [
  { key: "users:read", label: "خواندن کاربران" },
  { key: "users:write", label: "ایجاد و ویرایش کاربران" },
  { key: "centers:read", label: "خواندن مراکز و کلینیک‌ها" },
  { key: "centers:write", label: "ایجاد و ویرایش مراکز" },
  { key: "basicinfo:read", label: "خواندن اطلاعات پایه" },
  { key: "gateway:call", label: "فراخوانی سرویس‌ها از گیت‌وی" },
];

export const API_SCOPE_KEYS: string[] = API_SCOPES.map((s) => s.key);

// ---------- تولید کلید ----------

export interface GeneratedKey {
  full: string; // کلید کامل — فقط یک‌بار نمایش داده می‌شود
  prefix: string; // چند نویسهٔ آغازین برای شناسایی
  hash: string; // SHA-256 کلید کامل
}

/** کلید با قالب rh_<۲۴ نویسهٔ آغازین>.<۲۴ نویسهٔ پایانی> */
export function generateApiKey(): GeneratedKey {
  const a = randomBytes(18).toString("base64url");
  const b = randomBytes(18).toString("base64url");
  const full = `rh_${a}.${b}`;
  const parts = full.slice(3).split(".");
  return {
    full,
    prefix: `rh_${parts[0]}`,
    hash: hashApiKey(full),
  };
}

export function hashApiKey(key: string): string {
  return createHash("sha256").update(key.trim()).digest("hex");
}

/** استخراج کلید از هدر — Bearer یا X-API-Key */
export function apiKeyFromRequest(req: Request): string | null {
  const auth = req.headers.get("authorization") || "";
  if (auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim() || null;
  const direct = req.headers.get("x-api-key");
  if (direct) return direct.trim() || null;
  return null;
}

// ---------- محدودسازی نرخ (اشتراکی در پایگاه‌داده + پشتیبان درون‌حافظه‌ای) ----------

const rateMap = new Map<string, { count: number; resetAt: number }>();

function checkMemoryRateLimit(keyId: string, limitPerMin: number): boolean {
  const now = Date.now();
  let rec = rateMap.get(keyId);
  if (!rec || now > rec.resetAt) {
    rec = { count: 0, resetAt: now + 60_000 };
    rateMap.set(keyId, rec);
  }
  rec.count += 1;
  return rec.count <= limitPerMin;
}

async function checkRateLimit(client: ApiClient): Promise<boolean> {
  const limitPerMin = client.rateLimitMin > 0 ? client.rateLimitMin : 120;
  const windowStart = new Date(Date.now() - 60_000);
  try {
    const recentCount = await db.apiRequestLog.count({
      where: {
        clientKey: client.keyPrefix,
        createdAt: { gte: windowStart },
      },
    });
    return recentCount + 1 <= limitPerMin;
  } catch {
    return checkMemoryRateLimit(client.id, limitPerMin);
  }
}

// ---------- احراز کلید ----------

export interface ApiKeyUser {
  client: ApiClient;
  scopes: string[];
}

/**
 * اعتبارسنجی کلید API — مثل requireAuth ولی برای سرویس‌به‌سرویس.
 * @param scope دسترسی لازم؛ خالی یعنی فقط کلید فعال کافی است
 */
export async function requireApiKey(req: Request, scope = ""): Promise<ApiKeyUser> {
  const key = apiKeyFromRequest(req);
  if (!key) throw new ApiError("کلید API ارسال نشده است — هدر Authorization: Bearer <key>", 401);

  const client = await db.apiClient.findUnique({ where: { keyHash: hashApiKey(key) } });
  if (!client) throw new ApiError("کلید API نامعتبر است", 401);
  if (!client.isActive) throw new ApiError("این کلید API غیرفعال است", 403);

  if (!(await checkRateLimit(client))) {
    throw new ApiError(`محدودیت نرخ فراخوانی: سقف ${client.rateLimitMin} درخواست در دقیقه`, 429);
  }

  const scopes = client.scopes.split(",").map((s) => s.trim()).filter(Boolean);
  if (scope && !scopes.includes(scope)) {
    throw new ApiError(`این کلید دسترسی «${scope}» ندارد`, 403);
  }

  // به‌روزرسانی آمار استفاده — بدون انتظار و بدون توقف جریان اصلی
  db.apiClient
    .update({ where: { id: client.id }, data: { lastUsedAt: new Date(), requestCount: { increment: 1 } } })
    .catch(() => {});

  return { client, scopes };
}

// ---------- ثبت لاگ درخواست ----------

export async function logApiRequest(params: {
  clientKey?: string;
  userId?: string | null;
  serviceId?: string | null;
  routeId?: string | null;
  method: string;
  path: string;
  status: number;
  durationMs: number;
  req?: Request;
  error?: string;
}) {
  try {
    await db.apiRequestLog.create({
      data: {
        clientKey: params.clientKey || "",
        userId: params.userId ?? null,
        serviceId: params.serviceId ?? null,
        routeId: params.routeId ?? null,
        method: params.method,
        path: params.path,
        status: params.status,
        durationMs: params.durationMs,
        ip: params.req ? ipFromRequest(params.req) : "",
        error: params.error || "",
      },
    });
  } catch {
    // لاگ نباید جریان اصلی را متوقف کند
  }
}
