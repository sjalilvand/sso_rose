import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAuth, ApiError, audit } from "@/lib/auth";
import { apiError, json, readBody } from "@/lib/api";

/**
 * سرویس‌های بالادست (رجیستری API) — فقط مدیر کل
 * GET  /api/admin/api-services — فهرست سرویس‌ها به‌همراه مسیرهایشان
 * POST /api/admin/api-services — ثبت سرویس جدید
 */
export async function GET(req: NextRequest) {
  try {
    const me = await requireAuth(req);
    if (me.role !== "SUPER_ADMIN") throw new ApiError("شما مجوز مدیریت API را ندارید", 403);
    const services = await db.apiService.findMany({
      orderBy: { createdAt: "asc" },
      include: { routes: { orderBy: { path: "asc" } }, system: { select: { id: true, name: true } } },
    });
    const systems = await db.clinicSystem.findMany({
      select: { id: true, name: true },
      orderBy: { sortOrder: "asc" },
    });
    return json({ services, systems });
  } catch (e) {
    return apiError(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const me = await requireAuth(req);
    if (me.role !== "SUPER_ADMIN") throw new ApiError("شما مجوز مدیریت API را ندارید", 403);
    const body = await readBody<{
      slug?: string; name?: string; baseUrl?: string; description?: string; systemId?: string | null;
      authType?: string; authHeader?: string; authValue?: string; timeoutMs?: number;
    }>(req);

    const slug = (body.slug || "").trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) {
      return json({ error: "نام کوتاه سرویس فقط حروف انگلیسی کوچک، رقم و خط تیره است" }, 400);
    }
    if (!body.name?.trim() || !body.baseUrl?.trim()) return json({ error: "نام و نشانی پایه الزامی است" }, 400);
    try {
      new URL(body.baseUrl);
    } catch {
      return json({ error: "نشانی پایه معتبر نیست — مثل https://host:port" }, 400);
    }
    if (await db.apiService.findUnique({ where: { slug } })) {
      return json({ error: "سرویسی با این نام کوتاه قبلاً ثبت شده است" }, 409);
    }

    const service = await db.apiService.create({
      data: {
        slug,
        name: body.name.trim(),
        baseUrl: body.baseUrl.trim().replace(/\/+$/, ""),
        description: body.description || "",
        systemId: body.systemId || null,
        authType: ["NONE", "HEADER", "BEARER"].includes(body.authType || "") ? (body.authType as string) : "NONE",
        authHeader: body.authHeader || "X-Api-Key",
        authValue: body.authValue || "",
        timeoutMs: Number(body.timeoutMs) > 0 ? Number(body.timeoutMs) : 15000,
        createdById: me.id,
      },
    });

    await audit({ userId: me.id, userName: me.name, action: "ثبت سرویس بالادست", entity: "api-service", details: `${service.name} (${service.slug})` });
    return json({ service }, 201);
  } catch (e) {
    return apiError(e);
  }
}
