import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAuth, ApiError, ensureSystemCredentials, audit } from "@/lib/auth";
import { apiError, json } from "@/lib/api";

/** فهرست سامانه‌ها بر اساس دسترسی کاربر */
export async function GET(req: NextRequest) {
  try {
    const user = await requireAuth(req);
    const all = await db.clinicSystem.findMany({
      orderBy: { sortOrder: "asc" },
      include: { metrics: true },
    });

    // برای مدیر کل: اطمینان از وجود مشخصات اتصال و ارسال آن‌ها (مدیریت اتصال SSO)
    let creds: Record<string, { clientId: string | null; clientSecret: string | null }> = {};
    if (user.role === "SUPER_ADMIN") {
      for (const s of all) {
        const c = await ensureSystemCredentials(s.id);
        creds[s.id] = c;
      }
    }

    const access = await db.systemAccess.findMany({ where: { userId: user.id } });
    const allowed = new Set(access.map((a) => a.systemId));

    return json({
      systems: all.map((s) => ({
        ...s,
        clientId: creds[s.id]?.clientId ?? null,
        clientSecret: creds[s.id]?.clientSecret ?? null,
        hasAccess: allowed.has(s.id) || user.role === "SUPER_ADMIN",
      })),
    });
  } catch (e) {
    return apiError(e);
  }
}

/** تعریف سامانه جدید (مدیر کل) */
export async function POST(req: NextRequest) {
  try {
    const user = await requireAuth(req);
    if (user.role !== "SUPER_ADMIN") throw new ApiError("شما مجوز مدیریت سامانه‌ها را ندارید", 403);
    const body = await req.json();
    if (!body.name || !body.url) return json({ error: "نام و نشانی سامانه الزامی است" }, 400);
    const count = await db.clinicSystem.count();
    const sys = await db.clinicSystem.create({
      data: {
        name: body.name,
        url: body.url,
        description: body.description || "",
        icon: body.icon || "Globe",
        color: body.color || "#c2185b",
        connectionLevel: body.connectionLevel || "BASIC",
        // سامانه جدید تا تایید مدیر کل در فرایند «تایید اتصال» منتظر می‌ماند
        approvalStatus: "PENDING",
        status: body.status || "در حال بررسی اتصال",
        sortOrder: count + 1,
      },
    });
    await audit({
      userId: user.id,
      userName: user.name,
      action: "ثبت سامانه جدید (در انتظار تایید اتصال)",
      entity: "system",
      details: `${sys.name} — ${sys.url}`,
    });
    return json({ system: sys }, 201);
  } catch (e) {
    return apiError(e);
  }
}
