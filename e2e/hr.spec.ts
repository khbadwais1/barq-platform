// الموارد البشرية والسيارات (CR-017) في متصفح حقيقي — قواعد الأعمال: BR-069
import { test, expect, type Page } from "@playwright/test";

async function loginAs(page: Page, username: string) {
  await page.goto("/#/login");
  await page.evaluate(() => localStorage.removeItem("barq-demo-session"));
  await page.reload();
  await page.locator(`[data-act="demoLogin"][data-u="${username}"]`).click();
  await expect(page.locator(".user-chip")).toBeVisible();
}

test("المالية: لوحة التواريخ القريبة، موظف جديد بتاريخ هجري، خروج ودخول، والتنبيهات", async ({ page }) => {
  await loginAs(page, "finance");
  await page.goto("/#/hr");
  await expect(page.locator("h1")).toHaveText("التواريخ القريبة");
  await expect(page.locator(".tbl tbody tr").first()).toContainText("منتهي");

  // موظف جديد: الإقامة تُكتب بالهجري وتتحول للميلادي
  await page.locator('[data-act="hrEmpNew"]').first().click();
  await page.locator("#hrE-name").fill("موظف تجربة المتصفح");
  await page.locator("#hrE-iqama").fill("2555555555");
  await page.locator("#hrE-h-iqamaExp").fill("1/9/1448");
  await page.locator("#hrE-h-iqamaExp").press("Tab");
  await expect(page.locator('input[type="date"][data-k="iqamaExp"]')).not.toHaveValue("");
  await page.locator('[data-act="hrEmpSave"]').click();
  await expect(page.locator("h1")).toHaveText("موظف تجربة المتصفح");
  await expect(page.locator(".card").first()).toContainText("1448");

  // تسجيل خروج ثم دخول
  await page.locator('.page-head [data-act="hrTravel"]').click();
  await page.locator('[data-act="hrTravelSave"]').click();
  await expect(page.locator(".alert.warn, .alert.danger").first()).toContainText("خارج المملكة حاليًا");
  await page.locator('.page-head [data-act="hrTravel"]').click();
  await page.locator('[data-act="hrTravelSave"]').click();
  await expect(page.locator(".alert.ok").first()).toContainText("داخل المملكة");
  await expect(page.locator(".tbl tbody tr")).toHaveCount(2);

  // جرس التنبيهات فيه تنبيهات الموارد البشرية ورابطها يفتح الملف
  await page.locator('[data-act="menu"][data-m="notif"]').click();
  const hrNotif = page.locator('.dropdown a[href^="#/hr/"]').first();
  await expect(hrNotif).toBeVisible();
  await hrNotif.click();
  await expect(page).toHaveURL(/#\/hr\/(employees|vehicles)\//);
});

test("البائع لا يرى قسم الموارد البشرية ولا يفتح صفحاته", async ({ page }) => {
  await loginAs(page, "seller1");
  await expect(page.locator('.sidebar a[href="#/hr"]')).toHaveCount(0);
  await page.goto("/#/hr/employees");
  await expect(page.locator("h2")).toContainText("403");
});

test("سجل السيارة: إضافة قطعة بضمان وصيانة، والتنبيه قبل انتهاء الضمان", async ({ page }) => {
  await loginAs(page, "finance");
  await page.goto("/#/hr/vehicles/veh-000004");
  await expect(page.locator(".tbl")).toContainText("لا توجد صيانات");
  await page.locator('[data-act="hrRecNew"][data-t="PART"]').click();
  await page.locator("#hrR-desc").fill("كفر احتياطي");
  await page.locator("#hrR-vendor").fill("مركز الإطارات");
  await page.locator("#hrR-amount").fill("650");
  const soon = await page.evaluate(() => new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10));
  await page.locator('input[type="date"][data-k="warrantyUntil"]').fill(soon);
  await page.locator('[data-act="hrRecSave"]').click();
  const row = page.locator(".tbl tbody tr", { hasText: "كفر احتياطي" });
  await expect(row).toContainText("650.00");
  await expect(row).toContainText("باقي");
  await page.locator('[data-act="hrRecNew"][data-t="MAINT"]').click();
  await page.locator("#hrR-desc").fill("تغيير زيت");
  await page.locator("#hrR-amount").fill("200");
  await page.locator('[data-act="hrRecSave"]').click();
  await expect(page.locator(".tbl tbody tr")).toHaveCount(2);
  await expect(page.locator(".kpi").first()).toContainText("850.00");
  await page.locator('[data-act="menu"][data-m="notif"]').click();
  await expect(page.locator(".dropdown")).toContainText("ضمان: كفر احتياطي");
});
