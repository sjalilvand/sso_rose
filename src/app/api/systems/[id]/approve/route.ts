import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAuth, ApiError, audit, ensureSystemCredentials } from "@/lib/auth";
import { apiError, json, readBody } from "@/lib/api";

/**
 * فرایند تایید اتصال سامانه — فقط مدیر کل
 *
 * POST /api/systems/{id}/approve
 *   { action: "APPROVE" | "REJECT" | "SUSPEND" | "PENDING", note?: string }
 *
 * APPROVE  — تایید اتصال: پس از این عملیات SSO و گیت‌وی برای سامانه فعال می‌شود
 *            و مشخصات اتصال (clientId / clientSecret) در صورت نبود ساخته می‌شود.
 * REJECT   — رد درخواست اتصال
 * SUSPEND  — تعلیق موقت اتصالِ تاییدشده (مثلاً هنگام رخداد امنیتی)
 * PENDING  — بازگشت به حالت «در انتظار بررسی»
 */
const ACTIONS: Record<string, { status: string; systemStatus: string | null; label: string }> = {
  APPROVE: { status: "APPROVED", systemStatus: "متصل", label: "تایید اتصال سامانه" },
  REJECT: { status: "REJECTED", systemStatus: "اتصال رد شد", label: "رد اتصال سامانه" },
  SUSPEND: { status: "SUSPENDED", systemStatus: "اتصال معلق", label: "تعلیق اتصال سامانه" },
  PENDING: { status: "PENDING", systemStatus: "در حال بررسی اتصال", label: "بازگشت اتصال به انتظار بررسی" },
};

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireAuth(req);
    if (me.role !== "SUPER_ADMIN") throw new ApiError("شما مجوز تایید اتصال سامانه‌ها را ندارید", 403);
    const { id } = await ctx.params;
    const body = await readBody<{ action?: string; note?: string }>(req);

    const system = await db.clinicSystem.findUnique({ where: { id } });
    if (!system) throw new ApiError("سامانه یافت نشد", 404);

    const act = ACTIONS[body.action || ""];
    if (!act) throw new ApiError("عملیات باید یکی از مقادیر APPROVE / REJECT / SUSPEND / PENDING باشد", 400);

    const data: Record<string, unknown> = {
      approvalStatus: act.status,
      approvalNote: body.note?.trim() || "",
      approvedById: me.id,
      approvedAt: new Date(),
    };
    if (act.systemStatus) data.status = act.systemStatus;

    const updated = await db.clinicSystem.update({ where: { id }, data });

    // در لحظه تایید، مشخصات اتصال SSO آماده می‌شود تا به تیم فنی سامانه تحویل داده شود
    let credentials: { clientId: string; clientSecret: string } | null = null;
    if (act.status === "APPROVED") {
      credentials = await ensureSystemCredentials(id);
    }

    await audit({
      userId: me.id,
      userName: me.name,
      action: act.label,
      entity: "system",
      details: `${system.name}${body.note ? ` — یادداشت: ${body.note.trim()}` : ""}`,
    });

    return json({
      system: updated,
      credentials,
      message:
        act.status === "APPROVED"
          ? "اتصال تایید شد. Client ID و Client Secret را با تیم فنی سامانه هماهنگ کنید."
          : `وضعیت اتصال به «${act.label}» تغییر کرد.`,
    });
  } catch (e) {
    return apiError(e);
  }
}
