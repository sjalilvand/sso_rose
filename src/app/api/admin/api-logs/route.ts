import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAuth, ApiError } from "@/lib/auth";
import { apiError, json } from "@/lib/api";

/**
 * لاگ درخواست‌های گیت‌وی و وب‌سرویس‌های خارجی — فقط مدیر کل
 * GET /api/admin/api-logs?limit=100&serviceId=&status=4xx
 */
export async function GET(req: NextRequest) {
  try {
    const me = await requireAuth(req);
    if (me.role !== "SUPER_ADMIN") throw new ApiError("شما مجوز مدیریت API را ندارید", 403);
    const { searchParams } = new URL(req.url);
    const limit = Math.min(Number(searchParams.get("limit")) || 100, 500);
    const serviceId = searchParams.get("serviceId") || "";
    const statusFilter = searchParams.get("status") || ""; // ok / 4xx / 5xx

    const where: Record<string, unknown> = {};
    if (serviceId) where.serviceId = serviceId;
    if (statusFilter === "ok") where.status = { gte: 200, lt: 400 };
    if (statusFilter === "4xx") where.status = { gte: 400, lt: 500 };
    if (statusFilter === "5xx") where.status = { gte: 500 };

    const [logs, total] = await Promise.all([
      db.apiRequestLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: limit,
        include: { service: { select: { slug: true, name: true } } },
      }),
      db.apiRequestLog.count({ where }),
    ]);
    return json({ logs, total });
  } catch (e) {
    return apiError(e);
  }
}
