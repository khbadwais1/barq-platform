// القيود المحاسبية (CR-008) في متصفح حقيقي — قواعد الأعمال: BR-046 BR-047 BR-048
import { test, expect, type Page } from "@playwright/test";

async function loginAs(page: Page, username: string) {
  await page.goto("/#/login");
  await page.evaluate(() => localStorage.removeItem("barq-demo-session"));
  await page.reload();
  await page.locator(`[data-act="demoLogin"][data-u="${username}"]`).click();
  await expect(page.locator(".user-chip")).toBeVisible();
}

test("المالية تسجل قيدًا يدويًا والمالك يعتمده والميزان يبقى متوازنًا", async ({ page }) => {
  await loginAs(page, "finance");
  await page.goto("/#/ledger");
  await expect(page.locator(".alert.ok")).toContainText("مطابقة للدفاتر");

  await page.goto("/#/ledger/new");
  // الحسابات الرقابية لا تظهر في القائمة
  await expect(page.locator('select[data-k="acc"]').first().locator('option[value="1201"]')).toHaveCount(0);
  await page.locator("#jv-memo").fill("إهلاك المعدات لشهر نوفمبر");
  await page.locator('select[data-i="0"][data-k="acc"]').selectOption("5901");
  await page.locator("#jv-dr-0").fill("500");
  await page.locator('select[data-i="1"][data-k="acc"]').selectOption("3101");
  await page.locator("#jv-cr-1").fill("499");
  await expect(page.locator("#jv-bal")).toContainText("الفرق");
  await page.locator('[data-act="jvSave"]').click();
  await expect(page.getByText("غير متوازن").first()).toBeVisible();
  await page.locator("#jv-cr-1").fill("500");
  await expect(page.locator("#jv-bal")).toContainText("متوازن");
  await page.locator('[data-act="jvSave"]').click();
  await expect(page.locator(".page-head")).toContainText("JV-");
  await expect(page.locator("#je-sheet")).toContainText("بانتظار الاعتماد");
  // الحفظ في المتصفح مؤجَّل 250ms — ننتظره قبل إعادة التحميل وتبديل المستخدم
  await expect.poll(() => page.evaluate(() => (localStorage.getItem("barq-demo-state-v6") || "").includes("إهلاك المعدات لشهر نوفمبر")), { timeout: 10000 }).toBe(true);

  await loginAs(page, "sulaiman");
  await page.goto("/#/approvals");
  const card = page.locator(".card", { hasText: "قيد يومية يدوي" }).first();
  await card.locator('[data-d="APPROVED"]').click();
  await expect(page.getByText("تم اعتماد العملية")).toBeVisible();

  await page.goto("/#/trial");
  await expect(page.locator(".page-head")).toContainText("ميزان المراجعة");
  await expect(page.locator("body")).toContainText("الميزان متوازن");
  await expect(page.locator("#tb-sheet")).toContainText("فروقات الجرد والتسويات");

  // دفتر الأستاذ: كل الحسابات ثم حساب واحد من القائمة
  await expect(page.locator('a[href="#/gl"]')).toHaveCount(1);
  await page.goto("/#/gl");
  await expect(page.locator(".page-head")).toContainText("دفتر الأستاذ العام");
  await page.locator('select[data-act-change="glPick"]').selectOption("5901");
  await expect(page).toHaveURL(/#\/gl\?acc=5901$/);
  await expect(page.locator("#gl-sheet")).toContainText("إهلاك المعدات لشهر نوفمبر");
  await expect(page.locator("#gl-sheet")).toContainText("رصيد آخر المدة");
  const [xl] = await Promise.all([page.waitForEvent("download"), page.locator('[data-act="glXlsx"]').click()]);
  expect(xl.suggestedFilename()).toMatch(/\.xlsx$/);
});

test("البائع ومسؤول العدد لا يرون المحاسبة", async ({ page }) => {
  await loginAs(page, "seller1");
  await expect(page.locator('a[href="#/ledger"]')).toHaveCount(0);
  await page.goto("/#/trial");
  await expect(page.getByText("403 — غير مصرح")).toBeVisible();
});
