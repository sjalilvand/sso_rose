/* =============================================================================
 * fix-rose-doctor.cjs — اصلاح ثبت «رز دکتر» در رز هاب
 *
 * مشکل گزارش‌شده:
 *   ۱) دو ثبت تکراری «رز دکتر» در رز هاب وجود دارد (یکی با نشانی ناقص
 *      130.185.73.157 و یکی با rosedoctor.ir) و هر دو در وضعیت
 *      «در حال بررسی اتصال» (approvalStatus = PENDING) هستند → دکمهٔ
 *      «ورود یکپارچه با رز هاب» در rosedoctor.ir کار نمی‌کند.
 *   ۲) backend رز دکتر با Client ID  rose-c9c785f7-178749  و Secret
 *      da7b03a419a820632c893519c02f97654daee54421e81eb4  (faz 106-b) تنظیم شده؛
 *      ثبت سمت رز هاب باید دقیقاً همین مشخصات را داشته باشد وگرنه اعتبارسنجی
 *      توکن SSO شکست می‌خورد.
 *
 * کاری که این اسکریپت می‌کند:
 *   - ثبت اصلی «رز دکتر» را پیدا می‌کند (اولویت: clientId مورد انتظار، سپس
 *     نشانی rosedoctor، سپس قدیمی‌ترین ثبت) و آن را اصلاح می‌کند:
 *       name = «رز دکتر»
 *       url  = http://rosedoctor.ir
 *       clientId     = rose-c9c785f7-178749
 *       clientSecret = da7b03a419a820632c893519c02f97654daee54421e81eb4 (فقط اگر خالی بود)
 *       approvalStatus = APPROVED ، status = «متصل» ، approvedAt = اکنون
 *   - بقیهٔ ثبت‌های تکراریِ «رز دکتر» (نشانی ناقص 130.185.73.157 و …) را حذف
 *     می‌کند — فقط ثبت‌هایی که نامشان «رز دکتر» است و id آن‌ها با ثبت اصلی
 *     فرق دارد؛ هیچ سامانهٔ دیگری دست نمی‌خورد.
 *   - در پایان clientId / clientSecret نهایی را چاپ می‌کند تا با env
 *     بک‌اند رز دکتر (ROSE_HUB_CLIENT_SECRET) مقایسه کنید.
 *
 * اجرا روی سرور ویندوزی رز هاب:  node scripts\fix-rose-doctor.cjs
 * ============================================================================= */
const { PrismaClient } = require("@prisma/client");
const db = new PrismaClient();

const EXPECTED_CLIENT_ID = "rose-c9c785f7-178749";
const EXPECTED_CLIENT_SECRET = "da7b03a419a820632c893519c02f97654daee54421e81eb4";
const CANONICAL_URL = "http://rosedoctor.ir";
const CANONICAL_NAME = "رز دکتر";

(async () => {
  // همهٔ ثبت‌هایی که ممکن است «رز دکتر» باشند (نام یا نشانی)
  const candidates = await db.clinicSystem.findMany({
    where: {
      OR: [{ name: { contains: "رز دکتر" } }, { url: { contains: "rosedoctor" } }],
    },
    orderBy: { createdAt: "asc" },
  });

  console.log(`RoseDoctor candidates found: ${candidates.length}`);
  for (const c of candidates) {
    console.log(
      `  - id=${c.id} name="${c.name}" url="${c.url}" clientId=${c.clientId || "-"} approval=${c.approvalStatus} created=${c.createdAt.toISOString()}`
    );
  }

  if (candidates.length === 0) {
    // هیچ ثبتِ موجودی نیست — یک ثبت تازه می‌سازیم
    const created = await db.clinicSystem.create({
      data: {
        name: CANONICAL_NAME,
        url: CANONICAL_URL,
        description: "سامانه رز دکتر — پنل پزشک و خدمات درمانی (rosedoctor.ir)",
        icon: "HeartPulse",
        color: "#c2185b",
        status: "متصل",
        clientId: EXPECTED_CLIENT_ID,
        clientSecret: EXPECTED_CLIENT_SECRET,
        approvalStatus: "APPROVED",
        approvalNote: "اصلاح خودکار fix-rose-doctor.cjs — تایید اتصال بر اساس تنظیمات backend رز دکتر (فاز ۱۰۶-ب)",
        approvedAt: new Date(),
      },
    });
    console.log(`CREATED new RoseDoctor system id=${created.id}`);
    printFinal(created);
    return;
  }

  // انتخاب ثبت اصلی: اول clientId مورد انتظار، بعد نشانی rosedoctor، بعد قدیمی‌ترین
  let primary =
    candidates.find((c) => c.clientId === EXPECTED_CLIENT_ID) ||
    candidates.find((c) => (c.url || "").toLowerCase().includes("rosedoctor")) ||
    candidates[0];

  const duplicates = candidates.filter((c) => c.id !== primary.id);

  // اصلاح ثبت اصلی
  const data = {
    name: CANONICAL_NAME,
    url: CANONICAL_URL,
    approvalStatus: "APPROVED",
    approvalNote: "تایید اتصال بر اساس تنظیمات backend رز دکتر (فاز ۱۰۶-ب) — fix-rose-doctor.cjs",
    approvedAt: new Date(),
    status: "متصل",
    checkResult: "",
  };
  if (primary.clientId !== EXPECTED_CLIENT_ID) data.clientId = EXPECTED_CLIENT_ID;
  if (!primary.clientSecret) data.clientSecret = EXPECTED_CLIENT_SECRET;

  primary = await db.clinicSystem.update({ where: { id: primary.id }, data });
  console.log(`FIXED primary RoseDoctor system id=${primary.id} -> url=${primary.url} approval=${primary.approvalStatus}`);

  // حذف ثبت‌های تکراری «رز دکتر»
  for (const dup of duplicates) {
    await db.clinicSystem.delete({ where: { id: dup.id } });
    console.log(`DELETED duplicate RoseDoctor entry id=${dup.id} name="${dup.name}" url="${dup.url}"`);
  }
  if (duplicates.length === 0) console.log("No duplicate RoseDoctor entries to delete");

  printFinal(primary);
})()
  .catch((e) => {
    console.error("FIX_FAILED " + (e && e.message ? e.message : e));
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });

function printFinal(sys) {
  console.log("==============================================================");
  console.log("FINAL RoseDoctor registration in Rose Hub:");
  console.log(`  id             : ${sys.id}`);
  console.log(`  name           : ${sys.name}`);
  console.log(`  url            : ${sys.url}`);
  console.log(`  approvalStatus : ${sys.approvalStatus}`);
  console.log(`  status         : ${sys.status}`);
  console.log(`  clientId       : ${sys.clientId}`);
  console.log(`  clientSecret   : ${sys.clientSecret}`);
  console.log("--------------------------------------------------------------");
  console.log("Compare with backend/.env of special-spoon (Rose Doctor):");
  console.log("  ROSE_HUB_CLIENT_ID       must equal clientId above");
  console.log("  ROSE_HUB_CLIENT_SECRET   must equal clientSecret above");
  console.log("  (defaults in code are rose-c9c785f7-178749 / da7b03a419a8…)");
  console.log("==============================================================");
}
