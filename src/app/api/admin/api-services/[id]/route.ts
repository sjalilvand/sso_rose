import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAuth, ApiError, audit } from "@/lib/auth";
import { apiError, json, readBody } from "@/lib/api";

/**
 * مدیریت یک سرویس بالادست — فقط مدیر کل
 * PATCH  — ویرایش مشخصات سرویس
 * DELETE — حذف سرویس به‌همراه مسیرهایش
 */
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireAuth(req);
    if (me.role !== "SUPER_ADMIN") throw new ApiError("شما مجوز مدیریت API را ندارید", 403);
    const { id } = await ctx.params;
    const body = await readBody<{
      name?: string; baseUrl?: string; description?: string; systemId?: string | null;
      authType?: string; authHeader?: string; authValue?: string; timeoutMs?: number; isActive?: boolean;
    }>(req);

    const data: Record<string, unknown> = {};
    if (body.name?.trim()) data.name = body.name.trim();
    if (body.baseUrl?.trim()) {
      try {
        new URL(body.baseUrl);
      } catch {
        return json({ error: "نشانی پایه معتبر نیست" }, 400);
      }
      data.baseUrl = body.baseUrl.trim().replace(/\/+$/, "");
    }
    if (body.description !== undefined) data.description = body.description;
    if (body.systemId !== undefined) data.systemId = body.systemId || null;
    if (body.authType && ["NONE", "HEADER", "BEARER"].includes(body.authType)) data.authType = body.authType;
    if (body.authHeader !== undefined) data.authHeader = body.authHeader;
    if (body.authValue !== undefined) data.authValue = body.authValue;
    if (Number(body.timeoutMs) > 0) data.timeoutMs = Number(body.timeoutMs);
    if (typeof body.isActive === "boolean") data.isActive = body.isActive;

    const service = await db.apiService.update({ where: { id }, data });
    await audit({ userId: me.id, userName: me.name, action: "ویرایش سرویس بالادست", entity: "api-service", details: service.name });
    return json({ service });
  } catch (e) {
    return apiError(e);
  }
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireAuth(req);
    if (me.role !== "SUPER_ADMIN") throw new ApiError("شما مجوز مدیریت API را ندارید", 403);
    const { id } = await ctx.params;
    const service = await db.apiService.delete({ where: { id } });
    await audit({ userId: me.id, userName: me.name, action: "حذف سرویس بالادست", entity: "api-service", details: service.name });
    return json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
