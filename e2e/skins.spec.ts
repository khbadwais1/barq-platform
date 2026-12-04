// CR-014 الثيمات المقترحة: «السجل» و«الموقع» بجانب الشكل الحالي — لا تغيّر رقمًا ولا صلاحية
import { test, expect, type Page } from "@playwright/test";

async function loginAs(page: Page, username: string) {
  await page.goto("/#/login");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.locator(`[data-act="demoLogin"][data-u="${username}"]`).click();
  await expect(page.locator(".user-chip")).toBeVisible();
}

test("كل ثيم يعرض لوحة المالك بتصميمه وبنفس السيولة، ويبقى بعد إعادة التحميل", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await loginAs(page, "sulaiman");
  await page.goto("/#/owner/dashboard");

  await page.locator('.skin-pick [data-s="ledger"]').click();
  await expect(page.locator("h1")).toHaveText("موقف المؤسسة");
  const liqLedger = (await page.locator(".lg-strip > div").first().locator("b").innerText()).trim();

  await page.locator('.skin-pick [data-s="site"]').click();
  await expect(page.locator("h1")).toContainText("سليمان");
  await expect(page.locator(".tn-group").first()).toBeVisible();
  const liqSite = (await page.locator(".st-dark b").innerText()).replace("ر.س", "").trim();
  expect(liqSite).toBe(liqLedger);

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-skin", "site");
  await page.locator('.skin-pick [data-s="default"]').click();
  await expect(page.locator("h1")).toContainText("لوحة سليمان الجربوع");
  expect(errors).toEqual([]);
});

test("«الموقع»: البائع لا يرى تبويبات المحاسبة والإدارة، والصفحات الممنوعة ما زالت 403", async ({ page }) => {
  await loginAs(page, "seller1");
  await page.locator('.skin-pick [data-s="site"]').click();
  const tabs = await page.locator(".tn-tab").allInnerTexts();
  expect(tabs.join(" ")).not.toMatch(/المحاسبة|الإدارة/);
  await page.goto("/#/ledger");
  await expect(page.locator("body")).toContainText("403");
});
