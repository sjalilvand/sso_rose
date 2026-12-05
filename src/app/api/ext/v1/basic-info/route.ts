import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireApiKey, logApiRequest } from "@/lib/api-auth";
import { apiError, json } from "@/lib/api";
import { ROLE_LABELS } from "@/lib/permissions";

/**
 * وب‌سرویس اطلاعات پایه — نسخه ۱
 * مقادیر مرجع برای کمبوباکس‌ها و فرم‌های سامانه‌های متصل (basicinfo:read)
 */
export async function GET(req: NextRequest) {
  const started = Date.now();
  try {
    await requireApiKey(req, "basicinfo:read");

    const [units, provinces, centerTypes, centers, managements, counts] = await Promise.all([
      db.user.findMany({ select: { unit: true }, distinct: ["unit"] }),
      db.user.findMany({ where: { province: { not: "" } }, select: { province: true }, distinct: ["province"] }),
      db.center.findMany({ select: { type: true }, distinct: ["type"] }),
      db.center.findMany({
        where: { isActive: true },
        select: { id: true, code: true, name: true, type: true, province: true, city: true },
        orderBy: [{ province: "asc" }, { name: "asc" }],
      }),
      db.management.findMany({
        where: { isActive: true },
        select: { id: true, name: true, description: true },
        orderBy: { name: "asc" },
      }),
      Promise.all([
        db.user.count({ where: { status: "ACTIVE" } }),
        db.center.count({ where: { isActive: true } }),
        db.clinicSystem.count({ where: { approvalStatus: "APPROVED" } }),
      ]),
    ]);

    await logApiRequest({ method: "GET", path: "/api/ext/v1/basic-info", status: 200, durationMs: Date.now() - started, req });
    return json({
      roles: Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label })),
      centerTypes: centerTypes.map((c) => c.type),
      units: units.map((u) => u.unit).filter(Boolean).sort((a, b) => a.localeCompare(b, "fa")),
      provinces: provinces.map((p) => p.province).sort((a, b) => a.localeCompare(b, "fa")),
      centers,
      managements,
      stats: { activeUsers: counts[0], activeCenters: counts[1], approvedSystems: counts[2] },
    });
  } catch (e) {
    await logApiRequest({ method: "GET", path: "/api/ext/v1/basic-info", status: 500, durationMs: Date.now() - started, req, error: (e as Error).message });
    return apiError(e);
  }
}
