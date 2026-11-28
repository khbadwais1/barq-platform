// فحوص أمنية في متصفح حقيقي على نسخة العرض
import { test, expect } from "@playwright/test";

test("XSS: اسم حساب أو عميل يحتوي كود HTML لا يُنفَّذ عند عرض التلميح أو الصفحات", async ({ page }) => {
  await page.goto("/#/login");
  await page.waitForFunction(() => !!localStorage.getItem("barq-demo-state-v6"));
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("barq-demo-state-v6")!);
    s.accounts[0].name = '<img src=x onerror="window.__xss=1">';
    s.customers[0].name = '<img src=x onerror="window.__xss=1">';
    s.products[0].name = '<img src=x onerror="window.__xss=1">';
    localStorage.setItem("barq-demo-state-v6", JSON.stringify(s));
    localStorage.removeItem("barq-demo-session");
  });
  await page.reload();
  await page.locator('[data-act="demoLogin"][data-u="sulaiman"]').click();
  await expect(page.locator(".user-chip")).toBeVisible();
  for (const path of ["/owner/dashboard", "/accounts", "/customers", "/inventory"]) {
    await page.goto(`/#${path}`);
    for (const t of (await page.locator("[data-tip]").all()).slice(0, 40)) await t.hover({ timeout: 500 }).catch(() => {});
  }
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
});
