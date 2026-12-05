import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireApiKey, logApiRequest } from "@/lib/api-auth";
import { audit } from "@/lib/auth";
import { apiError, json, readBody } from "@/lib/api";

const CENTER_TYPES = ["CENTER", "HQ", "CLINIC", "EMDAD"];

/**
 * وب‌سرویس یک مرکز — نسخه ۱
 * GET   /api/ext/v1/centers/{idOrCode} — شناسه می‌تواند cuid یا کد مرکز باشد (centers:read)
 * PATCH /api/ext/v1/centers/{idOrCode} — ویرایش (centers:write)
 */
async function findCenter(idOrCode: string) {
  return (
    (await db.center.findUnique({ where: { id: idOrCode } })) ||
    (await db.center.findUnique({ where: { code: idOrCode } }))
  );
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const started = Date.now();
  const { id } = await ctx.params;
  try {
    await requireApiKey(req, "centers:read");
    const center = await findCenter(id);
    if (!center) return json({ error: "مرکز یافت نشد" }, 404);
    return json({ center });
  } catch (e) {
    await logApiRequest({ method: "GET", path: `/api/ext/v1/centers/${id}`, status: 500, durationMs: Date.now() - started, req, error: (e as Error).message });
    return apiError(e);
  }
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const started = Date.now();
  const { id } = await ctx.params;
  try {
    const { client } = await requireApiKey(req, "centers:write");
    const center = await findCenter(id);
    if (!center) return json({ error: "مرکز یافت نشد" }, 404);

    const body = await readBody<{
      name?: string; type?: string; region?: string; province?: string; county?: string;
      city?: string; address?: string; phone?: string; lat?: number | null; lng?: number | null;
      radiusM?: number; managerId?: string | null; isActive?: boolean;
    }>(req);

    const data: Record<string, unknown> = {};
    for (const key of ["name", "region", "province", "county", "city", "address", "phone", "managerId"]) {
      if (body[key as keyof typeof body] !== undefined) data[key] = body[key as keyof typeof body];
    }
    if (body.type && CENTER_TYPES.includes(body.type)) data.type = body.type;
    if (body.isActive !== undefined) data.isActive = body.isActive;
    if (body.radiusM !== undefined && Number(body.radiusM) > 0) data.radiusM = Number(body.radiusM);
    if (body.lat !== undefined || body.lng !== undefined) {
      const lat = body.lat === undefined ? center.lat : Number.isNaN(Number(body.lat)) ? null : Number(body.lat);
      const lng = body.lng === undefined ? center.lng : Number.isNaN(Number(body.lng)) ? null : Number(body.lng);
      if ((lat === null) !== (lng === null)) return json({ error: "هر دو مختصات باید با هم ثبت شوند" }, 400);
      data.lat = lat;
      data.lng = lng;
    }

    const updated = await db.center.update({ where: { id: center.id }, data });

    await audit({
      userName: client.name,
      action: "ویرایش مرکز از وب‌سرویس",
      entity: "Center",
      details: `${updated.name} (${updated.code}) — کلید: ${client.keyPrefix}`,
    });
    await logApiRequest({ clientKey: client.keyPrefix, method: "PATCH", path: `/api/ext/v1/centers/${id}`, status: 200, durationMs: Date.now() - started, req });

    return json({ center: updated });
  } catch (e) {
    await logApiRequest({ method: "PATCH", path: `/api/ext/v1/centers/${id}`, status: 500, durationMs: Date.now() - started, req, error: (e as Error).message });
    return apiError(e);
  }
}
