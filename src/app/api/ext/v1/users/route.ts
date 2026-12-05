import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireApiKey, logApiRequest } from "@/lib/api-auth";
import { hashPassword, normalizeIdentifier, audit } from "@/lib/auth";
import { apiError, json, readBody } from "@/lib/api";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NID_RE = /^\d{10}$/;
const ROLES = ["SUPER_ADMIN", "UNIT_MANAGER", "THERAPIST", "STAFF", "TEACHER", "EXTERNAL"];

/**
 * وب‌سرویس کاربران برای سامانه‌های متصل — نسخه ۱
 * GET  /api/ext/v1/users      — فهرست با فیلتر و صفحه‌بندی (users:read)
 * POST /api/ext/v1/users      — ایجاد کاربر جدید (users:write)
 */
export async function GET(req: NextRequest) {
  const started = Date.now();
  try {
    await requireApiKey(req, "users:read");
    const { searchParams } = new URL(req.url);
    const q = searchParams.get("q")?.trim() || "";
    const role = searchParams.get("role")?.trim() || "";
    const unit = searchParams.get("unit")?.trim() || "";
    const province = searchParams.get("province")?.trim() || "";
    const status = searchParams.get("status")?.trim() || "";
    const limit = Math.min(Number(searchParams.get("limit")) || 50, 200);
    const offset = Math.max(Number(searchParams.get("offset")) || 0, 0);

    const where: Record<string, unknown> = {};
    if (role) where.role = role;
    if (unit) where.unit = unit;
    if (province) where.province = { contains: province };
    if (status) where.status = status;
    if (q) {
      where.OR = [
        { name: { contains: q } },
        { email: { contains: q } },
        { username: { contains: q } },
        { phone: { contains: q } },
        { personalCode: { contains: q } },
      ];
    }

    const [total, users] = await Promise.all([
      db.user.count({ where }),
      db.user.findMany({
        where,
        select: {
          id: true, email: true, username: true, name: true, role: true, unit: true,
          jobTitle: true, phone: true, province: true, clinic: true, education: true,
          workLicense: true, profRank: true, contractNo: true, provinceCode: true,
          personalCode: true, bankSheba: true, status: true, lastLoginAt: true, createdAt: true,
          centerId: true, clinicId: true, managementId: true,
          center: { select: { id: true, code: true, name: true, type: true } },
          management: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: "asc" },
        take: limit,
        skip: offset,
      }),
    ]);

    await logApiRequest({ method: "GET", path: "/api/ext/v1/users", status: 200, durationMs: Date.now() - started, req });
    return json({ total, limit, offset, users });
  } catch (e) {
    const status = e instanceof Error && "status" in e ? (e as { status: number }).status : 500;
    await logApiRequest({ method: "GET", path: "/api/ext/v1/users", status, durationMs: Date.now() - started, req, error: (e as Error).message });
    return apiError(e);
  }
}

export async function POST(req: NextRequest) {
  const started = Date.now();
  try {
    const { client } = await requireApiKey(req, "users:write");
    const body = await readBody<{
      email?: string; username?: string; name?: string; password?: string; role?: string;
      unit?: string; jobTitle?: string; phone?: string; province?: string; clinic?: string;
      education?: string; workLicense?: string; profRank?: string; contractNo?: string;
      provinceCode?: string; personalCode?: string; bankSheba?: string; centerId?: string | null;
      clinicId?: string | null; managementId?: string | null; systemIds?: string[];
    }>(req);

    if (!body.email || !body.name || !body.password) return json({ error: "نام، ایمیل و رمز عبور الزامی است" }, 400);
    if (body.password.length < 8) return json({ error: "رمز عبور باید حداقل ۸ نویسه باشد" }, 400);

    const email = body.email.trim().toLowerCase();
    if (!EMAIL_RE.test(email)) return json({ error: "قالب ایمیل معتبر نیست" }, 400);
    if (await db.user.findUnique({ where: { email } })) return json({ error: "این ایمیل قبلاً ثبت شده است" }, 409);

    let username: string | null = null;
    if (body.username) {
      const nid = normalizeIdentifier(body.username).replace(/[^0-9]/g, "");
      if (nid) {
        username = nid.length >= 8 && nid.length < 10 ? nid.padStart(10, "0") : nid;
        if (!NID_RE.test(username)) return json({ error: "کد ملی باید ۱۰ رقم باشد" }, 400);
        if (await db.user.findUnique({ where: { username } }))
          return json({ error: "این کد ملی قبلاً ثبت شده است" }, 409);
      }
    }

    const newUser = await db.user.create({
      data: {
        email,
        username,
        name: body.name,
        passwordHash: hashPassword(body.password),
        role: (ROLES.includes(body.role || "") ? body.role : "STAFF") as never,
        unit: body.unit || "عمومی",
        jobTitle: body.jobTitle || "",
        phone: body.phone || "",
        province: body.province || "",
        clinic: body.clinic || "",
        education: body.education || "",
        workLicense: body.workLicense || "",
        profRank: body.profRank || "",
        contractNo: body.contractNo || "",
        provinceCode: body.provinceCode || "",
        personalCode: body.personalCode || "",
        bankSheba: body.bankSheba || "",
        centerId: body.centerId || null,
        clinicId: body.clinicId || null,
        managementId: body.managementId || null,
      },
      select: { id: true, email: true, username: true, name: true, role: true, unit: true, status: true, createdAt: true },
    });

    if (body.systemIds?.length) {
      await db.systemAccess.createMany({
        data: body.systemIds.map((systemId) => ({ userId: newUser.id, systemId })),
      });
    }

    await audit({
      userName: client.name,
      action: "ایجاد کاربر از وب‌سرویس",
      entity: "user",
      details: `${body.name} (${email}) — کلید: ${client.keyPrefix}`,
    });
    await logApiRequest({ clientKey: client.keyPrefix, method: "POST", path: "/api/ext/v1/users", status: 201, durationMs: Date.now() - started, req });

    return json({ user: newUser }, 201);
  } catch (e) {
    await logApiRequest({ method: "POST", path: "/api/ext/v1/users", status: 500, durationMs: Date.now() - started, req, error: (e as Error).message });
    return apiError(e);
  }
}
