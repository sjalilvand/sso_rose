import { NextResponse } from "next/server";

/**
 * وب‌سرویس عمومی رز هاب — نسخه ۱ (سرویس‌به‌سرویس)
 * احراز هویت با کلید API در هدر Authorization: Bearer <key> یا X-API-Key.
 * این مسیر احراز خودش را انجام می‌دهد و در middleware عمومی است.
 */
export async function GET() {
  return NextResponse.json(
    {
      service: "Rose Hub API",
      version: "v1",
      auth: {
        header: "Authorization: Bearer <api-key>",
        alternative: "X-API-Key: <api-key>",
        note: "کلیدها از صفحه «مدیریت API» پنل مدیریت صادر می‌شوند و فقط هنگام ساخت یک‌بار نمایش داده می‌شوند.",
      },
      endpoints: {
        me: "GET /api/ext/v1/me",
        users: "GET|POST /api/ext/v1/users — GET /api/ext/v1/users/{id} — PATCH|DELETE /api/ext/v1/users/{id}",
        centers: "GET|POST /api/ext/v1/centers — GET|PATCH /api/ext/v1/centers/{idOrCode}",
        basicInfo: "GET /api/ext/v1/basic-info",
        openapi: "GET /api/ext/v1/openapi.json",
        gateway: "/api/gateway/{serviceSlug}/{...path}",
      },
      scopes: ["users:read", "users:write", "centers:read", "centers:write", "basicinfo:read", "gateway:call"],
      docs: "/admin/api-manager",
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
