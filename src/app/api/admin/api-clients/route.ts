import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAuth, ApiError, audit } from "@/lib/auth";
import { requireApiKey, generateApiKey, API_SCOPES, API_SCOPE_KEYS } from "@/lib/api-auth";
import { apiError, json, readBody } from "@/lib/api";

/**
 * کلیدهای API برای سامانه‌های متصل — فقط مدیر کل
 * GET  /api/admin/api-clients — فهرست (بدون هش کلید)
 * POST /api/admin/api-clients — صدور کلید جدید (کلید کامل فقط یک‌بار برگردانده می‌شود)
 */
export async function GET(req: NextRequest) {
  try {
    const me = await requireAuth(req);
    if (me.role !== "SUPER_ADMIN") throw new ApiError("شما مجوز مدیریت API را ندارید", 403);
    const clients = await db.apiClient.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true, name: true, systemId: true, keyPrefix: true, scopes: true,
        rateLimitMin: true, isActive: true, requestCount: true, lastUsedAt: true, createdAt: true,
        system: { select: { id: true, name: true } },
      },
    });
    return json({ clients, scopes: API_SCOPES });
  } catch (e) {
    return apiError(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const me = await requireAuth(req);
    if (me.role !== "SUPER_ADMIN") throw new ApiError("شما مجوز مدیریت API را ندارید", 403);
    const body = await readBody<{ name?: string; systemId?: string | null; scopes?: string[]; rateLimitMin?: number }>(req);
    if (!body.name?.trim()) return json({ error: "نام فراخوان الزامی است" }, 400);

    const scopes = (body.scopes || []).filter((s) => API_SCOPE_KEYS.includes(s));
    if (!scopes.length) return json({ error: "حداقل یک دسترسی انتخاب کنید" }, 400);

    const key = generateApiKey();
    const client = await db.apiClient.create({
      data: {
        name: body.name.trim(),
        systemId: body.systemId || null,
        keyPrefix: key.prefix,
        keyHash: key.hash,
        scopes: scopes.join(","),
        rateLimitMin: Number(body.rateLimitMin) > 0 ? Number(body.rateLimitMin) : 120,
        createdById: me.id,
      },
    });

    await audit({
      userId: me.id,
      userName: me.name,
      action: "صدور کلید API",
      entity: "api-client",
      details: `${client.name} — دسترسی‌ها: ${scopes.join(", ")}`,
    });

    return json({ client: { id: client.id, name: client.name, keyPrefix: client.keyPrefix, scopes, rateLimitMin: client.rateLimitMin }, apiKey: key.full }, 201);
  } catch (e) {
    return apiError(e);
  }
}
