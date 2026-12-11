import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { apiKeyFromRequest, requireApiKey, logApiRequest } from "@/lib/api-auth";
import { getAuthUser, ApiError } from "@/lib/auth";
import { json } from "@/lib/api";

const FORWARDED_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const HOP_HEADERS = ["connection", "keep-alive", "transfer-encoding", "upgrade", "host", "content-length"];

interface MatchedRoute {
  id: string;
  method: string;
  path: string;
  targetPath: string;
  scope: string;
}

/**
 * تطبیق مسیر الگو با مسیر واقعی — الگو مثل users/:id/posts
 * بخش serviceSlug از مسیر حذف شده و الگو نسبت به باقی مسیر سنجیده می‌شود.
 */
function matchRoute(pattern: string, segments: string[]): boolean {
  const parts = pattern.split("/").filter(Boolean);
  if (parts.length !== segments.length) return false;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p.startsWith(":")) continue; // پارامتر پویا — هر مقداری می‌پذیرد
    if (p !== segments[i]) return false;
  }
  return true;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * جایگزینی دقیق پارامترهای :p در مسیر مقصد با مقادیر واقعی
 * (جلوگیری از تداخل نام‌های هم‌نام/پیشوندی مثل :id و :idNumber و جایگزینی همهٔ نمونه‌ها)
 */
function fillTarget(target: string, pattern: string, segments: string[]): string {
  const parts = pattern.split("/").filter(Boolean);
  let out = target;
  for (let i = 0; i < parts.length; i++) {
    const param = parts[i];
    if (!param.startsWith(":")) continue;
    const encoded = encodeURIComponent(segments[i] ?? "");
    const re = new RegExp(`${escapeRegExp(param)}(?=(?:[/?&#]|$))`, "g");
    out = out.replace(re, encoded);
  }
  return out;
}

/**
 * ساخت URL نهایی سرویس بالادست به‌گونه‌ای که اگر targetPath با / شروع شود،
 * ریشه دامنه را جایگزین مسیر پایه چندبخشی نکند مگر آنکه نشانی کامل http/https باشد.
 */
function resolveUpstreamUrl(baseUrl: string, resolvedTarget: string): URL {
  const trimmedTarget = resolvedTarget.trim();
  if (/^https?:\/\//i.test(trimmedTarget)) {
    return new URL(trimmedTarget);
  }
  const normalizedBase = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  const relativeTarget = trimmedTarget.replace(/^\/+/, "");
  return new URL(relativeTarget, normalizedBase);
}

async function handle(req: NextRequest, ctx: { params: Promise<{ service: string; path?: string[] }> }) {
  const started = Date.now();
  const { service: slug, path: pathSegments = [] } = await ctx.params;
  const method = req.method.toUpperCase();
  const basePath = `/api/gateway/${slug}`;

  try {
    if (!FORWARDED_METHODS.includes(method)) {
      throw new ApiError("متد پشتیبانی نمی‌شود", 405);
    }

    // ---------- احراز فراخوان: کلید API یا نشست پنل ----------
    let clientKey = "";
    let sessionUserId: string | null = null;
    let keyScopes: string[] = [];
    if (apiKeyFromRequest(req)) {
      const { client, scopes } = await requireApiKey(req, "gateway:call");
      clientKey = client.keyPrefix;
      keyScopes = scopes;
    } else {
      const user = await getAuthUser(req);
      if (!user) throw new ApiError("احراز هویت لازم است — کلید API یا نشست معتبر پنل", 401);
      sessionUserId = user.id;
    }

    // ---------- سرویس و مسیر ----------
    const service = await db.apiService.findUnique({ where: { slug } });
    if (!service || !service.isActive) throw new ApiError("سرویسی با این نام در گیت‌وی فعال نیست", 404);

    const joined = pathSegments.join("/");
    const routes = await db.apiRoute.findMany({ where: { serviceId: service.id, isActive: true } });
    const route = routes.find((r) => r.method === method && matchRoute(r.path, pathSegments)) as MatchedRoute | undefined;
    if (!route) {
      throw new ApiError(
        `مسیری برای «${method} /${joined}» در سرویس «${slug}» تعریف نشده است`,
        404
      );
    }

    // دسترسی لازم مسیر — فقط برای فراخوان کلیددار اعمال می‌شود (نشست پنل از مجوزهای نقش می‌گذرد)
    if (clientKey && route.scope && !keyScopes.includes(route.scope)) {
      throw new ApiError(`این کلید دسترسی «${route.scope}» ندارد`, 403);
    }

    // ---------- ساخت درخواست بالادست ----------
    const targetUrl = resolveUpstreamUrl(
      service.baseUrl,
      fillTarget(route.targetPath, route.path, pathSegments)
    );
    req.nextUrl.searchParams.forEach((v, k) => targetUrl.searchParams.set(k, v));

    const headers = new Headers();
    for (const [k, v] of req.headers.entries()) {
      if (!HOP_HEADERS.includes(k.toLowerCase()) && !k.toLowerCase().startsWith("x-rose-")) {
        headers.set(k, v);
      }
    }
    // هدرهای شناسه‌گذاری گیت‌وی
    headers.set("x-rose-gateway", "rose-hub");
    headers.set("x-rose-service", slug);
    if (clientKey) headers.set("x-rose-client", clientKey);
    if (sessionUserId) headers.set("x-rose-user", sessionUserId);
    // احراز در برابر سرویس بالادست بر اساس پیکربندی سرویس
    if (service.authType === "HEADER" && service.authHeader && service.authValue) {
      headers.set(service.authHeader, service.authValue);
    } else if (service.authType === "BEARER" && service.authValue) {
      headers.set("Authorization", `Bearer ${service.authValue}`);
    }

    const body = method === "GET" || method === "DELETE" ? undefined : await req.arrayBuffer();

    const upstream = await fetch(targetUrl.toString(), {
      method,
      headers,
      body,
      signal: AbortSignal.timeout(service.timeoutMs || 15000),
    });

    // انتقال پاسخ بالادست — هدرهای پرشی امن نگه داشته می‌شوند
    const resHeaders = new Headers();
    for (const [k, v] of upstream.headers.entries()) {
      if (!HOP_HEADERS.includes(k.toLowerCase())) resHeaders.set(k, v);
    }
    resHeaders.set("x-rose-gateway", "rose-hub");
    resHeaders.set("x-rose-upstream-status", String(upstream.status));

    const payload = await upstream.arrayBuffer();

    await logApiRequest({
      clientKey,
      userId: sessionUserId,
      serviceId: service.id,
      routeId: route.id,
      method,
      path: `${basePath}/${joined}`,
      status: upstream.status,
      durationMs: Date.now() - started,
      req,
    });

    return new NextResponse(payload, { status: upstream.status, headers: resHeaders });
  } catch (e) {
    // خطاهای خود گیت‌وی — پاسخ JSON یکدست فارسی (مگر آنکه خطای بالادست باشد)
    const status = e instanceof ApiError ? e.status : 502;
    const message =
      e instanceof ApiError
        ? e.message
        : e instanceof Error && /timeout|aborted/i.test(e.message)
          ? `سرویس بالادست در مهلت ${service?.timeoutMs || 15000} میلی‌ثانیه پاسخ نداد`
          : "خطا در ارتباط با سرویس بالادست";

    const errMessage = e instanceof Error ? e.message : message;
    await logApiRequest({
      method,
      path: `${basePath}/${pathSegments.join("/")}`,
      status,
      durationMs: Date.now() - started,
      req,
      error: errMessage,
    });
    return json({ error: message }, status);
  }
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
