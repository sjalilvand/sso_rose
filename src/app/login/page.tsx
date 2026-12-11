"use client";

import { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { InputOTP, InputOTPGroup, InputOTPSlot, InputOTPSeparator } from "@/components/ui/input-otp";
import { Loader2, Lock, User, ShieldCheck, Smartphone, QrCode, Sparkles, Zap } from "lucide-react";
import { toast } from "sonner";
import Image from "next/image";
import QRCode from "qrcode";
import { Interactive3DCard } from "@/components/panel/card-3d";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [needsOtp, setNeedsOtp] = useState(false);
  const [loading, setLoading] = useState(false);

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, otpCode: otp || undefined }),
      });
      const data = await res.json();
      if (data.requiresTwoFactor) {
        setNeedsOtp(true);
        toast.info("کد تأیید دومرحله‌ای را وارد کنید");
        return;
      }
      if (!res.ok) {
        toast.error(data.error || "ورود ناموفق بود");
        return;
      }
      toast.success(`خوش آمدید ${data.user.name}`);
      router.replace(searchParams.get("next") || "/");
      router.refresh();
    } catch {
      toast.error("خطا در ارتباط با سرور");
    } finally {
      setLoading(false);
    }
  }

  async function requestDemoOtp() {
    const res = await fetch("/api/auth/otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error);
      return;
    }
    toast.info(`کد نمایشی: ${data.demoCode}`, { duration: 8000 });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="email">ایمیل سازمانی یا کد ملی</Label>
        <div className="relative group">
          <User className="absolute right-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
          <Input
            id="email"
            type="text"
            dir="ltr"
            autoComplete="username"
            placeholder="name@rose.ir یا کد ملی"
            className="pr-9 text-left h-11 rounded-xl bg-background/70 backdrop-blur transition-all focus:ring-2 focus:ring-primary/30"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">رمز عبور</Label>
        <div className="relative group">
          <Lock className="absolute right-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
          <Input
            id="password"
            type="password"
            dir="ltr"
            autoComplete="current-password"
            placeholder="••••••••"
            className="pr-9 text-left h-11 rounded-xl bg-background/70 backdrop-blur transition-all focus:ring-2 focus:ring-primary/30"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </div>
      </div>

      {needsOtp && (
        <div className="space-y-2 rounded-xl border border-dashed border-primary/40 bg-primary/5 p-4 animate-fade-up">
          <div className="flex items-center gap-2 text-sm font-medium">
            <ShieldCheck className="size-4 text-primary" />
            کد تأیید دومرحله‌ای
          </div>
          <InputOTP maxLength={6} value={otp} onChange={setOtp} dir="ltr">
            <InputOTPGroup>
              <InputOTPSlot index={0} />
              <InputOTPSlot index={1} />
              <InputOTPSlot index={2} />
            </InputOTPGroup>
            <InputOTPSeparator />
            <InputOTPGroup>
              <InputOTPSlot index={3} />
              <InputOTPSlot index={4} />
              <InputOTPSlot index={5} />
            </InputOTPGroup>
          </InputOTP>
          <button
            type="button"
            onClick={requestDemoOtp}
            className="text-xs text-primary hover:underline"
          >
            درخواست کد (نمایشی — در نسخه واقعی پیامک/ایمیل می‌شود)
          </button>
        </div>
      )}

      <Button
        type="submit"
        className="w-full h-11 text-base rounded-xl font-bold bg-gradient-to-l from-[#c2185b] to-[#9c1449] hover:from-[#ad1457] hover:to-[#880e4f] shadow-lg shadow-rose-600/25 flash-auto"
        disabled={loading}
      >
        {loading ? (
          <Loader2 className="size-5 animate-spin" />
        ) : (
          <span className="flex items-center gap-2">
            ورود به رز هاب <Zap className="size-4" />
          </span>
        )}
      </Button>

      <div className="flex flex-col sm:flex-row items-center justify-between gap-2 text-sm pt-1">
        <Link href="/register" className="text-primary hover:underline font-medium">
          حساب ندارید؟ ثبت‌نام
        </Link>
        <Link href="/forgot-password" className="text-muted-foreground hover:text-primary hover:underline">
          فراموشی رمز عبور؟
        </Link>
      </div>
    </form>
  );
}

function QrPanel() {
  const [qr, setQr] = useState<string>("");

  useEffect(() => {
    const url = `${window.location.origin}/login`;
    QRCode.toDataURL(url, {
      width: 512,
      margin: 1,
      color: { dark: "#9f1239", light: "#ffffff" },
      errorCorrectionLevel: "M",
    })
      .then(setQr)
      .catch(() => setQr(""));
  }, []);

  return (
    <Interactive3DCard
      className="w-full max-w-md border-rose-200/70 dark:border-rose-900/40"
      glowColor="rgba(15, 118, 110, 0.2)"
      maxTilt={7}
    >
      <CardHeader className="text-center pb-2">
        <CardTitle className="flex items-center justify-center gap-2 text-lg">
          <span className="p-1.5 rounded-lg bg-teal-500/10 text-teal-600">
            <Smartphone className="size-5" />
          </span>
          ورود سریع با موبایل
        </CardTitle>
        <CardDescription>با دوربین موبایل این کد را اسکن کنید</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col items-center gap-3 pb-6">
        <div className="relative rounded-2xl border-2 border-primary/20 bg-white p-3.5 shadow-xl flash-sweep">
          {qr ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qr} alt="بارکد ورود به رز هاب با موبایل" className="size-44 sm:size-48" />
          ) : (
            <div className="size-44 sm:size-48 flex items-center justify-center text-muted-foreground">
              <QrCode className="size-16 animate-pulse" />
            </div>
          )}
        </div>
        <p className="text-xs text-muted-foreground text-center leading-6">
          اسکن این بارکد، صفحهٔ ورود رز هاب را روی تلفن همراه باز می‌کند.
          <br />
          همان حساب، همان رمز — بدون نصب برنامه.
        </p>
      </CardContent>
    </Interactive3DCard>
  );
}

export default function LoginPage() {
  return (
    <div className="min-h-screen flex flex-col lg:flex-row overflow-hidden">
      <div className="relative hidden lg:flex lg:w-[46%] bg-gradient-to-br from-[#9c1449] via-[#c2185b] to-[#0f766e] text-white p-8 lg:p-14 flex-col justify-between overflow-hidden">
        <div className="absolute inset-0 bg-grid-3d opacity-40" aria-hidden />

        <div className="absolute inset-0 pointer-events-none flex items-center justify-center" aria-hidden>
          <div className="relative size-[440px] perspective-scene">
            <div className="absolute inset-0 rounded-full border border-white/25 animate-orbit" />
            <div
              className="absolute inset-10 rounded-full border-2 border-dashed border-teal-200/30 animate-orbit"
              style={{ animationDuration: "24s", animationDirection: "reverse" }}
            />
            <div className="absolute top-1/4 right-1/4 size-44 rounded-full bg-rose-400/25 blur-3xl animate-pulse" />
            <div className="absolute bottom-1/4 left-1/4 size-52 rounded-full bg-teal-300/25 blur-3xl animate-pulse" />
          </div>
        </div>

        <motion.div
          initial={{ opacity: 0, y: -16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
          className="relative z-10"
        >
          <div className="flex items-center gap-3.5">
            <div className="size-16 rounded-2xl bg-white/15 backdrop-blur-md border border-white/25 shadow-2xl flex items-center justify-center animate-float-3d flash-auto">
              <Image src="/logo.svg" alt="رز هاب" width={42} height={42} />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-shadow-soft flex items-center gap-2">
                رز هاب | Rose Hub
                <Sparkles className="size-5 text-amber-300 animate-pulse" />
              </h1>
              <p className="text-white/85 text-sm">درگاه یکپارچه مجموعه کلینیک رز سفید</p>
            </div>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, delay: 0.15 }}
          className="relative z-10 space-y-6 my-10"
        >
          <div className="rounded-3xl bg-white/10 backdrop-blur-md border border-white/20 p-6 shadow-2xl flash-sweep">
            <h2 className="text-3xl lg:text-4xl font-bold leading-relaxed text-shadow-soft">
              یک حساب کاربری،
              <br />
              دسترسی به همه سامانه‌های مجموعه
            </h2>
            <p className="text-white/90 leading-8 max-w-md mt-4 text-sm">
              داشبورد شخصی، وظایف، تقویم شمسی، اطلاعیه‌ها، گفتگوهای سازمانی و یادداشت‌ها — همه در یک
              محیط سه‌بعدی، امن و هماهنگ.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            {["ورود یکپارچه (SSO)", "مدیریت وظایف", "تقویم شمسی", "گفتگوی سازمانی", "گزارش مدیریتی"].map((f) => (
              <span
                key={f}
                className="rounded-full bg-white/15 hover:bg-white/25 transition-colors backdrop-blur-md border border-white/20 px-3.5 py-1.5 shadow-sm"
              >
                {f}
              </span>
            ))}
          </div>
        </motion.div>

        <p className="relative z-10 text-white/70 text-xs">
          ارتباطات رمزگذاری‌شده · کنترل دسترسی سمت سرور · OpenID Connect / OAuth 2.0
        </p>
      </div>

      <div className="flex-1 flex flex-col relative">
        <div className="lg:hidden flex items-center gap-3 p-5 pb-0">
          <div className="size-12 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center animate-float-3d">
            <Image src="/logo.svg" alt="رز هاب" width={30} height={30} />
          </div>
          <div>
            <h1 className="text-lg font-bold">رز هاب</h1>
            <p className="text-xs text-muted-foreground">درگاه یکپارچه مجموعه کلینیک رز سفید</p>
          </div>
        </div>

        <div className="flex-1 flex items-center justify-center p-4 sm:p-6">
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.5 }}
            className="w-full max-w-3xl flex flex-col xl:flex-row items-center xl:items-stretch justify-center gap-6"
          >
            <div className="w-full max-w-md flex flex-col justify-between space-y-4">
              <Interactive3DCard className="border-rose-200/70 dark:border-rose-900/40" maxTilt={6}>
                <CardHeader className="text-center">
                  <CardTitle className="text-xl font-bold">ورود به حساب کاربری</CardTitle>
                  <CardDescription>با ایمیل یا کد ملی و یک رمز عبور وارد شوید</CardDescription>
                </CardHeader>
                <CardContent>
                  <Suspense fallback={<div className="h-40" />}>
                    <LoginForm />
                  </Suspense>
                </CardContent>
              </Interactive3DCard>

              <p className="text-center text-xs text-muted-foreground">
                ورود یکپارچه به معنای دسترسی به همه سامانه‌ها نیست؛ مجوز هر سامانه جداگانه تعیین می‌شود.
              </p>
            </div>

            <Suspense fallback={<div className="hidden" />}>
              <QrPanel />
            </Suspense>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
