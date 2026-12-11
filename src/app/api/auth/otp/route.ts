import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import {
  normalizeIdentifier,
  verifyPassword,
  generateOTP,
  audit,
  ipFromRequest,
  ApiError,
} from "@/lib/auth";
import { apiError, json, readBody } from "@/lib/api";

interface OtpRequestBody {
  email?: string;
  password?: string;
}

/**
 * صدور کد تأیید دومرحله‌ای (OTP) پس از احراز اولیهٔ رمز عبور
 * POST /api/auth/otp
 */
export async function POST(req: NextRequest) {
  try {
    const { email, password } = await readBody<OtpRequestBody>(req);
    if (!email || !password) {
      throw new ApiError("ایمیل/کد ملی و رمز عبور الزامی است", 400);
    }

    const identifier = normalizeIdentifier(email);
    const user = await db.user.findFirst({
      where: { OR: [{ email: identifier }, { username: identifier }] },
    });

    if (!user || !verifyPassword(password, user.passwordHash)) {
      await audit({
        action: "تلاش ناموفق درخواست کد دومرحله‌ای",
        entity: "auth",
        details: identifier,
        ip: ipFromRequest(req),
      });
      throw new ApiError("ایمیل/کد ملی یا رمز عبور نادرست است", 401);
    }

    if (user.status === "SUSPENDED") {
      throw new ApiError("حساب شما به حالت تعلیق درآمده است. با مدیر سامانه تماس بگیرید.", 403);
    }
    if (user.status === "INACTIVE") {
      throw new ApiError("حساب شما غیرفعال است.", 403);
    }

    const demoCode = await generateOTP(user.id);

    await audit({
      userId: user.id,
      userName: user.name,
      action: "صدور کد تأیید دومرحله‌ای (OTP)",
      entity: "auth",
      ip: ipFromRequest(req),
    });

    return json({
      ok: true,
      expiresInSeconds: 180,
      demoCode,
    });
  } catch (e) {
    return apiError(e);
  }
}
