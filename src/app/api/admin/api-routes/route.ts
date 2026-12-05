import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAuth, ApiError, audit } from "@/lib/auth";
import { API_SCOPE_KEYS } from "@/lib/api-auth";
import { apiError, json, readBody } from "@/lib/api";

/**
 * مسیرهای گیت‌وی — فقط مدیر کل
 * GET  /api/admin/api-routes?serviceId= — فهرست مسیرهای یک سرویس یا همه
 * POST /api/admin/api-routes            — تعریف مسیر جدید
 */
export async function GET(req: NextRequest) {
  try {
    const me = await requireAuth(req);
    if (me.role !== "SUPER_ADMIN") throw new ApiError("شما مجوز مدیریت API را ندارید", 403);
    const { searchParams } = new URL(req.url);
    const serviceId = searchParams.get("serviceId") || undefined;
    const routes = await db.apiRoute.findMany({
      where: serviceId ? { serviceId } : undefined,
      orderBy: [{ path: "asc" }],
      include: { service: { select: { id: true, slug: true, name: true } } },
    });
    return json({ routes, scopes: API_SCOPE_KEYS });
  } catch (e) {
    return apiError(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const me = await requireAuth(req);
    if (me.role !== "SUPER_ADMIN") throw new ApiError("شما مجوز مدیریت API را ندارید", 403);
    const body = await readBody<{
      serviceId?: string; method?: string; path?: string; targetPath?: string;
      scope?: string; description?: string;
    }>(req);

    if (!body.serviceId) return json({ error: "انتخاب سرویس الزامی است" }, 400);
    const method = (body.method || "GET").toUpperCase();
    if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(method)) {
      return json({ error: "متد پشتیبانی نمی‌شود" }, 400);
    }
    const path = (body.path || "").trim().replace(/^\/+/, "").replace(/\/+$/, "");
    const targetPath = (body.targetPath || "").trim().replace(/^\/+/, "");
    if (!path || !targetPath) return json({ error: "مسیر عمومی و مسیر مقصد الزامی است" }, 400);
    if (body.scope && !API_SCOPE_KEYS.includes(body.scope)) {
      return json({ error: "دسترسی انتخابی معتبر نیست" }, 400);
    }

    const service = await db.apiService.findUnique({ where: { id: body.serviceId } });
    if (!service) return json({ error: "سرویس یافت نشد" }, 404);

    const dup = await db.apiRoute.findUnique({
      where: { serviceId_method_path: { serviceId: body.serviceId, method, path } },
    });
    if (dup) return json({ error: "این مسیر قبلاً برای این سرویس و متد ثبت شده است" }, 409);

    const route = await db.apiRoute.create({
      data: {
        serviceId: body.serviceId,
        method,
        path,
        targetPath,
        scope: body.scope || "",
        description: body.description || "",
      },
    });

    await audit({
      userId: me.id,
      userName: me.name,
      action: "تعریف مسیر گیت‌وی",
      entity: "api-route",
      details: `${method} /api/gateway/${service.slug}/${path} → ${targetPath}`,
    });
    return json({ route }, 201);
  } catch (e) {
    return apiError(e);
  }
}
