import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireApiKey, logApiRequest } from "@/lib/api-auth";
import { audit } from "@/lib/auth";
import { apiError, json, readBody } from "@/lib/api";

const CENTER_TYPES = ["CENTER", "HQ", "CLINIC", "EMDAD"];

/**
 * وب‌سرویس اطلاعات پایهٔ مراکز — نسخه ۱
 * GET  /api/ext/v1/centers — فهرست با فیلتر (centers:read)
 * POST /api/ext/v1/centers — ثبت یا به‌روزرسانی با کلید «code» (centers:write)
 */
export async function GET(req: NextRequest) {
  const started = Date.now();
  try {
    await requireApiKey(req, "centers:read");
    const { searchParams } = new URL(req.url);
    const q = searchParams.get("q")?.trim() || "";
    const type = searchParams.get("type")?.trim() || "";
    const province = searchParams.get("province")?.trim() || "";
    const activeOnly = searchParams.get("active") === "true";
    const limit = Math.min(Number(searchParams.get("limit")) || 100, 500);
    const offset = Math.max(Number(searchParams.get("offset")) || 0, 0);

    const where: Record<string, unknown> = {};
    if (type) where.type = type;
    if (province) where.province = { contains: province };
    if (activeOnly) where.isActive = true;
    if (q) where.OR = [{ name: { contains: q } }, { code: { contains: q } }, { city: { contains: q } }];

    const [total, centers] = await Promise.all([
      db.center.count({ where }),
      db.center.findMany({
        where,
        orderBy: [{ province: "asc" }, { type: "asc" }, { name: "asc" }],
        take: limit,
        skip: offset,
      }),
    ]);
    await logApiRequest({ method: "GET", path: "/api/ext/v1/centers", status: 200, durationMs: Date.now() - started, req });
    return json({ total, limit, offset, centers });
  } catch (e) {
    await logApiRequest({ method: "GET", path: "/api/ext/v1/centers", status: 500, durationMs: Date.now() - started, req, error: (e as Error).message });
    return apiError(e);
  }
}

export async function POST(req: NextRequest) {
  const started = Date.now();
  try {
    const { client } = await requireApiKey(req, "centers:write");
    const body = await readBody<{
      code?: string; name?: string; type?: string; region?: string; province?: string;
      county?: string; city?: string; address?: string; phone?: string; lat?: number | null;
      lng?: number | null; radiusM?: number; managerId?: string | null; isActive?: boolean;
    }>(req);

    const name = (body.name || "").trim();
    if (!name) return json({ error: "نام مرکز الزامی است" }, 400);
    const code = (body.code || "").trim() || `C${Date.now().toString(36).toUpperCase()}`;

    const lat = body.lat === null || body.lat === undefined || Number.isNaN(Number(body.lat)) ? null : Number(body.lat);
    const lng = body.lng === null || body.lng === undefined || Number.isNaN(Number(body.lng)) ? null : Number(body.lng);

    const data = {
      name,
      type: CENTER_TYPES.includes(body.type || "") ? (body.type as string) : "CLINIC",
      region: (body.region || "").trim(),
      province: (body.province || "").trim(),
      county: (body.county || "").trim(),
      city: (body.city || "").trim(),
      address: (body.address || "").trim(),
      phone: (body.phone || "").trim(),
      lat,
      lng,
      radiusM: Number(body.radiusM) > 0 ? Number(body.radiusM) : 300,
      managerId: body.managerId || null,
      isActive: body.isActive !== false,
    };

    // Upsert بر اساس کد مرکز — برای همگام‌سازی دوره‌ای از سامانه‌های دیگر
    const center = await db.center.upsert({
      where: { code },
      update: data,
      create: { code, ...data, source: "MANUAL" },
    });

    await audit({
      userName: client.name,
      action: "ثبت/به‌روزرسانی مرکز از وب‌سرویس",
      entity: "Center",
      details: `${center.name} (${center.code}) — کلید: ${client.keyPrefix}`,
    });
    await logApiRequest({ clientKey: client.keyPrefix, method: "POST", path: "/api/ext/v1/centers", status: 200, durationMs: Date.now() - started, req });

    return json({ center, created: center.createdAt.getTime() >= Date.now() - 5000 });
  } catch (e) {
    await logApiRequest({ method: "POST", path: "/api/ext/v1/centers", status: 500, durationMs: Date.now() - started, req, error: (e as Error).message });
    return apiError(e);
  }
}
