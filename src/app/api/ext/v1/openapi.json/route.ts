import { NextResponse } from "next/server";

/**
 * مشخصات OpenAPI وب‌سرویس‌های عمومی رز هاب — نسخه ۱
 * قابل بارگذاری در Swagger UI / Postman برای ساخت کلاینت خودکار.
 */
export async function GET() {
  const spec = {
    openapi: "3.0.3",
    info: {
      title: "Rose Hub API",
      version: "1.0.0",
      description:
        "وب‌سرویس‌های مدیریت کاربران، مراکز و اطلاعات پایهٔ رز هاب برای سامانه‌های متصل. احراز هویت با کلید API در هدر Authorization: Bearer <key> یا X-API-Key.",
    },
    servers: [{ url: "/", description: "سرور جاری" }],
    components: {
      securitySchemes: {
        bearerKey: { type: "http", scheme: "bearer", description: "کلید API صادرشده از پنل مدیریت" },
        apiKeyHeader: { type: "apiKey", in: "header", name: "X-API-Key" },
      },
    },
    security: [{ bearerKey: [] }, { apiKeyHeader: [] }],
    paths: {
      "/api/ext/v1/me": {
        get: {
          summary: "اطلاعات کلید فراخوان",
          tags: ["عمومی"],
          responses: { "200": { description: "OK" }, "401": { description: "کلید نامعتبر" } },
        },
      },
      "/api/ext/v1/users": {
        get: {
          summary: "فهرست کاربران",
          tags: ["کاربران"],
          parameters: [
            { name: "q", in: "query", schema: { type: "string" }, description: "جستجو در نام/ایمیل/کد ملی/موبایل" },
            { name: "role", in: "query", schema: { type: "string" } },
            { name: "unit", in: "query", schema: { type: "string" } },
            { name: "province", in: "query", schema: { type: "string" } },
            { name: "status", in: "query", schema: { type: "string", enum: ["ACTIVE", "SUSPENDED", "INACTIVE"] } },
            { name: "limit", in: "query", schema: { type: "integer", default: 50, maximum: 200 } },
            { name: "offset", in: "query", schema: { type: "integer", default: 0 } },
          ],
          responses: { "200": { description: "OK" }, "403": { description: "دسترسی users:read لازم است" } },
        },
        post: {
          summary: "ایجاد کاربر جدید",
          tags: ["کاربران"],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["email", "name", "password"],
                  properties: {
                    email: { type: "string", format: "email" },
                    name: { type: "string" },
                    password: { type: "string", minLength: 8 },
                    username: { type: "string", description: "کد ملی ۱۰ رقمی" },
                    role: { type: "string", enum: ["SUPER_ADMIN", "UNIT_MANAGER", "THERAPIST", "STAFF", "TEACHER", "EXTERNAL"] },
                    unit: { type: "string" },
                    jobTitle: { type: "string" },
                    phone: { type: "string" },
                    province: { type: "string" },
                    clinic: { type: "string" },
                    centerId: { type: "string", nullable: true },
                    systemIds: { type: "array", items: { type: "string" } },
                  },
                },
              },
            },
          },
          responses: { "201": { description: "ایجاد شد" }, "409": { description: "ایمیل یا کد ملی تکراری" } },
        },
      },
      "/api/ext/v1/users/{id}": {
        get: { summary: "مشخصات یک کاربر", tags: ["کاربران"], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "OK" }, "404": { description: "یافت نشد" } } },
        patch: { summary: "ویرایش کاربر", tags: ["کاربران"], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "OK" } } },
        delete: {
          summary: "غیرفعال‌سازی کاربر (با hard=true حذف کامل)",
          tags: ["کاربران"],
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string" } },
            { name: "hard", in: "query", schema: { type: "boolean", default: false } },
          ],
          responses: { "200": { description: "OK" } },
        },
      },
      "/api/ext/v1/centers": {
        get: {
          summary: "فهرست مراکز و کلینیک‌ها",
          tags: ["مراکز"],
          parameters: [
            { name: "q", in: "query", schema: { type: "string" } },
            { name: "type", in: "query", schema: { type: "string", enum: ["CENTER", "HQ", "CLINIC", "EMDAD"] } },
            { name: "province", in: "query", schema: { type: "string" } },
            { name: "active", in: "query", schema: { type: "boolean" } },
            { name: "limit", in: "query", schema: { type: "integer", default: 100, maximum: 500 } },
            { name: "offset", in: "query", schema: { type: "integer", default: 0 } },
          ],
          responses: { "200": { description: "OK" } },
        },
        post: {
          summary: "ثبت یا به‌روزرسانی مرکز (upsert بر اساس code)",
          tags: ["مراکز"],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["name"],
                  properties: {
                    code: { type: "string", description: "کلید همگام‌سازی — در صورت وجود رکورد، به‌روزرسانی می‌شود" },
                    name: { type: "string" },
                    type: { type: "string", enum: ["CENTER", "HQ", "CLINIC", "EMDAD"] },
                    province: { type: "string" },
                    county: { type: "string" },
                    city: { type: "string" },
                    address: { type: "string" },
                    phone: { type: "string" },
                    lat: { type: "number", nullable: true },
                    lng: { type: "number", nullable: true },
                    radiusM: { type: "integer" },
                    isActive: { type: "boolean" },
                  },
                },
              },
            },
          },
          responses: { "200": { description: "OK" } },
        },
      },
      "/api/ext/v1/centers/{idOrCode}": {
        get: { summary: "مشخصات یک مرکز", tags: ["مراکز"], parameters: [{ name: "idOrCode", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "OK" }, "404": { description: "یافت نشد" } } },
        patch: { summary: "ویرایش مرکز", tags: ["مراکز"], parameters: [{ name: "idOrCode", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "OK" } } },
      },
      "/api/ext/v1/basic-info": {
        get: { summary: "اطلاعات پایه (نقش‌ها، واحدها، استان‌ها، مراکز، مدیریت‌ها)", tags: ["اطلاعات پایه"], responses: { "200": { description: "OK" } } },
      },
      "/api/gateway/{serviceSlug}/{...path}": {
        get: {
          summary: "گیت‌وی سرویس‌ها — مسیرهای تعریف‌شده در «مدیریت API»",
          tags: ["گیت‌وی"],
          parameters: [{ name: "serviceSlug", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "پاسخ سرویس بالادست" }, "404": { description: "مسیر تعریف نشده" } },
        },
      },
    },
  };
  return NextResponse.json(spec, { headers: { "Cache-Control": "no-store" } });
}
