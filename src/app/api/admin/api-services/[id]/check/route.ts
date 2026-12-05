import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAuth, ApiError, audit } from "@/lib/auth";
import { apiError, json } from "@/lib/api";

/**
 * بررسی سلامت سرویس بالادست — فقط مدیر کل.
 * درخواستی به نشانی پایه سرویس می‌زند و نتیجه را ثبت می‌کند.
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireAuth(req);
    if (me.role !== "SUPER_ADMIN") throw new ApiError("شما مجوز مدیریت API را ندارید", 403);
    const { id } = await ctx.params;
    const service = await db.apiService.findUnique({ where: { id } });
    if (!service) throw new ApiError("سرویس یافت نشد", 404);

    let status = "✗ ناموفق";
    let httpStatus = 0;
    try {
      const res = await fetch(service.baseUrl, { signal: AbortSignal.timeout(10_000), redirect: "manual" });
      httpStatus = res.status;
      status = res.status < 500 ? `✓ پاسخ ${res.status}` : `✗ پاسخ ${res.status}`;
    } catch (err) {
      status = `✗ ${(err as Error).message.slice(0, 120)}`;
    }

    const updated = await db.apiService.update({
      where: { id },
      data: { lastCheckAt: new Date(), checkStatus: status },
    });

    await audit({
      userId: me.id,
      userName: me.name,
      action: "بررسی سلامت سرویس بالادست",
      entity: "api-service",
      details: `${service.name} — ${status}`,
    });
    return json({ checkStatus: updated.checkStatus, lastCheckAt: updated.lastCheckAt, httpStatus });
  } catch (e) {
    return apiError(e);
  }
}
