import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAuth, ApiError, audit } from "@/lib/auth";
import { API_SCOPE_KEYS } from "@/lib/api-auth";
import { apiError, json, readBody } from "@/lib/api";

/** ویرایش یا حذف یک مسیر گیت‌وی — فقط مدیر کل */
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireAuth(req);
    if (me.role !== "SUPER_ADMIN") throw new ApiError("شما مجوز مدیریت API را ندارید", 403);
    const { id } = await ctx.params;
    const body = await readBody<{ method?: string; path?: string; targetPath?: string; scope?: string; description?: string; isActive?: boolean }>(req);

    const data: Record<string, unknown> = {};
    if (body.method && ["GET", "POST", "PUT", "PATCH", "DELETE"].includes(body.method.toUpperCase())) {
      data.method = body.method.toUpperCase();
    }
    if (body.path) data.path = body.path.trim().replace(/^\/+/, "").replace(/\/+$/, "");
    if (body.targetPath) data.targetPath = body.targetPath.trim().replace(/^\/+/, "");
    if (body.scope !== undefined) {
      if (body.scope && !API_SCOPE_KEYS.includes(body.scope)) return json({ error: "دسترسی انتخابی معتبر نیست" }, 400);
      data.scope = body.scope;
    }
    if (body.description !== undefined) data.description = body.description;
    if (typeof body.isActive === "boolean") data.isActive = body.isActive;

    const route = await db.apiRoute.update({ where: { id }, data });
    await audit({ userId: me.id, userName: me.name, action: "ویرایش مسیر گیت‌وی", entity: "api-route", details: `${route.method} /${route.path}` });
    return json({ route });
  } catch (e) {
    return apiError(e);
  }
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireAuth(req);
    if (me.role !== "SUPER_ADMIN") throw new ApiError("شما مجوز مدیریت API را ندارید", 403);
    const { id } = await ctx.params;
    const route = await db.apiRoute.delete({ where: { id } });
    await audit({ userId: me.id, userName: me.name, action: "حذف مسیر گیت‌وی", entity: "api-route", details: `${route.method} /${route.path}` });
    return json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
