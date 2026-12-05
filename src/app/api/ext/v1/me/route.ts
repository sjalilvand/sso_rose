import { NextRequest } from "next/server";
import { requireApiKey } from "@/lib/api-auth";
import { apiError, json } from "@/lib/api";

/** اطلاعات کلید فراخوان — برای تست اتصال سامانه به رز هاب */
export async function GET(req: NextRequest) {
  try {
    const { client } = await requireApiKey(req);
    return json({
      client: {
        id: client.id,
        name: client.name,
        keyPrefix: client.keyPrefix,
        scopes: client.scopes.split(",").filter(Boolean),
        rateLimitPerMinute: client.rateLimitMin,
        requestCount: client.requestCount,
        lastUsedAt: client.lastUsedAt,
        createdAt: client.createdAt,
      },
    });
  } catch (e) {
    return apiError(e);
  }
}
