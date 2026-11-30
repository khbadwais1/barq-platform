// دفتر الصندوق والبنوك: حساب واحد بعرض الصفحة مع تبويبات، أو كل الحسابات — قاعدة الأعمال: BR-005
import { test, expect, type Page } from "@playwright/test";

async function loginAs(page: Page, username: string) {
  await page.goto("/#/login");
  await page.evaluate(() => localStorage.removeItem("barq-demo-session"));
  await page.reload();
  await page.locator(`[data-act="demoLogin"][data-u="${username}"]`).click();
  await expect(page.locator(".user-chip")).toBeVisible();
}

test("دفتر الصندوق والبنوك بتبويبات وجدول بعرض الصفحة", async ({ page }) => {
  await loginAs(page, "finance");
  await page.goto("/#/cashbook");
  await expect(page.locator("#cb-sheet .card")).toHaveCount(1);
  await expect(page.locator("#cb-sheet thead")).toContainText("البيان");
  await expect(page.locator("#cb-sheet thead")).toContainText("مدين (داخل)");
  // تبويب البنك
  await page.locator(".seg a", { hasText: "الراجحي" }).click();
  await expect(page.locator("#cb-sheet thead")).toContainText("إيداع");
  await expect(page.locator("#cb-sheet h3")).toContainText("الراجحي");
  // كل الحسابات: جدول لكل حساب
  await page.locator(".seg a", { hasText: "كل الحسابات" }).click();
  const n = await page.locator(".cb-acc").count();
  await expect(page.locator("#cb-sheet .card")).toHaveCount(n - 1);
});
