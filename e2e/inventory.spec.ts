// المخزون كما في تاريخ: داخل المستودع وبره عند العملاء — قاعدة الأعمال: BR-052
import { test, expect, type Page } from "@playwright/test";

async function loginAs(page: Page, username: string) {
  await page.goto("/#/login");
  await page.evaluate(() => localStorage.removeItem("barq-demo-session"));
  await page.reload();
  await page.locator(`[data-act="demoLogin"][data-u="${username}"]`).click();
  await expect(page.locator(".user-chip")).toBeVisible();
}

test("المخزون كما في تاريخ سابق، والمعدات عند العملاء في ذلك اليوم", async ({ page }) => {
  await loginAs(page, "sulaiman");
  await page.goto("/#/inventory");
  const outNow = await page.locator(".card", { hasText: "المؤجر عند العملاء" }).locator(".bold").innerText();
  const d = new Date(Date.now() + 3 * 3600000 - 40 * 86400000).toISOString().slice(0, 10);
  await page.locator("#inv-date").fill(d);
  await expect.poll(() => page.url()).toContain(`#/inventory?d=${d}`);
  await expect(page.locator(".page-head")).toContainText("كما كان في نهاية يوم");
  const outPast = await page.locator(".card", { hasText: "المؤجر عند العملاء" }).locator(".bold").innerText();
  // الأرقام من نفس دفتر الحركات: «بره» في الماضي = مجموع صفحة العهد في نفس اليوم
  await page.locator(".card", { hasText: "المؤجر عند العملاء" }).locator("a").click();
  await expect.poll(() => page.url()).toContain(`#/inventory/custody?d=${d}`);
  await expect(page.locator(".page-head")).toContainText(`${outPast.trim()} قطعة`);
  expect(outNow.length).toBeGreaterThan(0);
  // الرجوع لليوم
  await page.goto(`/#/inventory?d=${d}`);
  await page.locator(".page-head a.btn", { hasText: "اليوم" }).click();
  await expect(page.locator(".card", { hasText: "المؤجر عند العملاء" }).locator(".bold")).toHaveText(outNow);
});
