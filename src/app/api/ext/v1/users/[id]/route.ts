import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireApiKey, logApiRequest } from "@/lib/api-auth";
import { hashPassword, audit } from "@/lib/auth";
import { apiError, json, readBody } from "@/lib/api";

const ROLES = ["SUPER_ADMIN", "UNIT_MANAGER", "THERAPIST", "STAFF", "TEACHER", "EXTERNAL"];
const STATUSES = ["ACTIVE", "SUSPENDED", "INACTIVE"];

/**
 * وب‌سرویس یک کاربر — نسخه ۱
 * GET    /api/ext/v1/users/{id}  — مشخصات کامل (users:read)
 * PATCH  /api/ext/v1/users/{id}  — ویرایش (users:write)
 * DELETE /api/ext/v1/users/{id}  — غیرفعال‌سازی (users:write)؛ ?hard=true حذف کامل
 */
async function findUser(idOrUsername: string) {
  // شناسه می‌تواند cuid یا کد ملی (username) باشد
  return (
    (await db.user.findUnique({ where: { id: idOrUsername } })) ||
    (await db.user.findUnique({ where: { username: idOrUsername } }))
  );
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const started = Date.now();
  const { id } = await ctx.params;
  try {
    await requireApiKey(req, "users:read");
    const user = await db.user.findUnique({
      where: { id },
      select: {
        id: true, email: true, username: true, name: true, role: true, unit: true,
        jobTitle: true, phone: true, province: true, clinic: true, education: true,
        workLicense: true, profRank: true, contractNo: true, provinceCode: true,
        personalCode: true, bankSheba: true, status: true, lastLoginAt: true, createdAt: true,
        updatedAt: true, centerId: true, clinicId: true, managementId: true, managerId: true,
        center: { select: { id: true, code: true, name: true, type: true } },
        clinicCenter: { select: { id: true, code: true, name: true } },
        management: { select: { id: true, name: true } },
        systemAccess: { select: { systemId: true } },
      },
    });
    if (!user) return json({ error: "کاربر یافت نشد" }, 404);
    return json({ user: { ...user, systemIds: user.systemAccess.map((a) => a.systemId), systemAccess: undefined } });
  } catch (e) {
    await logApiRequest({ method: "GET", path: `/api/ext/v1/users/${id ?? ""}`, status: 500, durationMs: Date.now() - started, req, error: (e as Error).message });
    return apiError(e);
  }
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const started = Date.now();
  const { id } = await ctx.params;
  try {
    const { client } = await requireApiKey(req, "users:write");
    const user = await findUser(id);
    if (!user) return json({ error: "کاربر یافت نشد" }, 404);

    const body = await readBody<{
      name?: string; role?: string; unit?: string; jobTitle?: string; phone?: string;
      province?: string; clinic?: string; education?: string; workLicense?: string;
      profRank?: string; contractNo?: string; provinceCode?: string; personalCode?: string;
      bankSheba?: string; status?: string; password?: string; centerId?: string | null;
      clinicId?: string | null; managementId?: string | null; systemIds?: string[];
    }>(req);

    const data: Record<string, unknown> = {};
    for (const key of ["name", "unit", "jobTitle", "phone", "province", "clinic", "education", "workLicense", "profRank", "contractNo", "provinceCode", "personalCode", "bankSheba"]) {
      if (body[key as keyof typeof body] !== undefined) data[key] = body[key as keyof typeof body];
    }
    if (body.role && ROLES.includes(body.role)) data.role = body.role;
    if (body.status && STATUSES.includes(body.status)) data.status = body.status;
    if (body.password) {
      if (body.password.length < 8) return json({ error: "رمز عبور باید حداقل ۸ نویسه باشد" }, 400);
      data.passwordHash = hashPassword(body.password);
    }
    for (const key of ["centerId", "clinicId", "managementId"]) {
      if (body[key as keyof typeof body] !== undefined) data[key] = body[key as keyof typeof body];
    }

    const updated = await db.user.update({ where: { id: user.id }, data });

    if (body.systemIds) {
      await db.systemAccess.deleteMany({ where: { userId: user.id } });
      if (body.systemIds.length) {
        await db.systemAccess.createMany({
          data: body.systemIds.map((systemId) => ({ userId: user.id, systemId })),
        });
      }
    }

    await audit({
      userName: client.name,
      action: "ویرایش کاربر از وب‌سرویس",
      entity: "user",
      details: `${user.name} — کلید: ${client.keyPrefix}`,
    });
    await logApiRequest({ clientKey: client.keyPrefix, method: "PATCH", path: `/api/ext/v1/users/${id}`, status: 200, durationMs: Date.now() - started, req });

    return json({ user: { id: updated.id, name: updated.name, role: updated.role, status: updated.status } });
  } catch (e) {
    await logApiRequest({ method: "PATCH", path: `/api/ext/v1/users/${id}`, status: 500, durationMs: Date.now() - started, req, error: (e as Error).message });
    return apiError(e);
  }
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const started = Date.now();
  const { id } = await ctx.params;
  try {
    const { client } = await requireApiKey(req, "users:write");
    const user = await findUser(id);
    if (!user) return json({ error: "کاربر یافت نشد" }, 404);

    const hard = new URL(req.url).searchParams.get("hard") === "true";
    if (hard) {
      await db.user.delete({ where: { id: user.id } });
      await audit({
        userName: client.name,
        action: "حذف کامل کاربر از وب‌سرویس",
        entity: "user",
        details: `${user.name} (${user.email}) — کلید: ${client.keyPrefix}`,
      });
    } else {
      await db.user.update({ where: { id: user.id }, data: { status: "INACTIVE" } });
      await audit({
        userName: client.name,
        action: "غیرفعال‌سازی کاربر از وب‌سرویس",
        entity: "user",
        details: `${user.name} — کلید: ${client.keyPrefix}`,
      });
    }
    await logApiRequest({ clientKey: client.keyPrefix, method: "DELETE", path: `/api/ext/v1/users/${id}`, status: 200, durationMs: Date.now() - started, req });

    return json({ ok: true, mode: hard ? "deleted" : "deactivated" });
  } catch (e) {
    await logApiRequest({ method: "DELETE", path: `/api/ext/v1/users/${id}`, status: 500, durationMs: Date.now() - started, req, error: (e as Error).message });
    return apiError(e);
  }
}
