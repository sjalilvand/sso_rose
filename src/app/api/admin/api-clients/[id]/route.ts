import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAuth, ApiError, audit } from "@/lib/auth";
import { API_SCOPE_KEYS } from "@/lib/api-auth";
import { apiError, json, readBody } from "@/lib/api";

/**
 * مدیریت یک کلید API — فقط مدیر کل
 * PATCH  — ویرایش نام/دسترسی/سقف نرخ/فعال و غیرفعال
 * DELETE — حذف کامل کلید (همه فراخوانی‌ها با آن بلافاصله باطل می‌شود)
 */
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireAuth(req);
    if (me.role !== "SUPER_ADMIN") throw new ApiError("شما مجوز مدیریت API را ندارید", 403);
    const { id } = await ctx.params;
    const body = await readBody<{ name?: string; scopes?: string[]; rateLimitMin?: number; isActive?: boolean }>(req);

    const data: Record<string, unknown> = {};
    if (body.name?.trim()) data.name = body.name.trim();
    if (body.scopes) {
      const scopes = body.scopes.filter((s) => API_SCOPE_KEYS.includes(s));
      if (!scopes.length) return json({ error: "حداقل یک دسترسی لازم است" }, 400);
      data.scopes = scopes.join(",");
    }
    if (Number(body.rateLimitMin) > 0) data.rateLimitMin = Number(body.rateLimitMin);
    if (typeof body.isActive === "boolean") data.isActive = body.isActive;

    const client = await db.apiClient.update({ where: { id }, data });
    await audit({ userId: me.id, userName: me.name, action: "ویرایش کلید API", entity: "api-client", details: client.name });
    return json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireAuth(req);
    if (me.role !== "SUPER_ADMIN") throw new ApiError("شما مجوز مدیریت API را ندارید", 403);
    const { id } = await ctx.params;
    const client = await db.apiClient.delete({ where: { id } });
    await audit({ userId: me.id, userName: me.name, action: "حذف کلید API", entity: "api-client", details: client.name });
    return json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
