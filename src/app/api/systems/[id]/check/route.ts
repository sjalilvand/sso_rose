import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAuth, ApiError, audit } from "@/lib/auth";
import { apiError, json } from "@/lib/api";

/**
 * بررسی دسترس‌پذیری نشانی سامانه (سرور به سرور) — فقط مدیر کل.
 * درخواستی به system.url می‌زند و نتیجه را در checkResult ثبت می‌کند.
 * این مرحله قبل از تایید اتصال، برای اطمینان از درستی نشانی و دسترس‌پذیری انجام می‌شود.
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireAuth(req);
    if (me.role !== "SUPER_ADMIN") throw new ApiError("شما مجوز بررسی سامانه‌ها را ندارید", 403);
    const { id } = await ctx.params;

    const system = await db.clinicSystem.findUnique({ where: { id } });
    if (!system) throw new ApiError("سامانه یافت نشد", 404);

    let result: string;
    let ok = false;
    let httpStatus = 0;
    try {
      const res = await fetch(system.url, {
        signal: AbortSignal.timeout(10_000),
        redirect: "manual",
        headers: { "User-Agent": "RoseHub-ConnectionCheck/1.0" },
      });
      httpStatus = res.status;
      ok = res.status > 0 && res.status < 500;
      result = ok ? `OK — پاسخ ${res.status}` : `پاسخ ${res.status} از سرور سامانه`;
    } catch (err) {
      result = `عدم دسترسی: ${(err as Error).message.slice(0, 140)}`;
    }

    const updated = await db.clinicSystem.update({
      where: { id },
      data: { lastCheckAt: new Date(), checkResult: result },
    });

    await audit({
      userId: me.id,
      userName: me.name,
      action: "بررسی اتصال سامانه",
      entity: "system",
      details: `${system.name} — ${result}`,
    });

    return json({ ok, httpStatus, checkResult: updated.checkResult, lastCheckAt: updated.lastCheckAt });
  } catch (e) {
    return apiError(e);
  }
}
