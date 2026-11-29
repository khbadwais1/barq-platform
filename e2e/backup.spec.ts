// النسخ الاحتياطي والاستعادة (CR-005) في متصفح حقيقي — قاعدة الأعمال: BR-045
import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

async function loginAs(page: Page, username: string) {
  await page.goto("/#/login");
  await page.evaluate(() => localStorage.removeItem("barq-demo-session"));
  await page.reload();
  await page.locator(`[data-act="demoLogin"][data-u="${username}"]`).click();
  await expect(page.locator(".user-chip")).toBeVisible();
}

test("المالك ينزّل Excel ونسخة كاملة ثم يستعيدها", async ({ page }) => {
  await loginAs(page, "sulaiman");
  await page.goto("/#/backup");
  await expect(page.locator("h1")).toContainText("النسخ الاحتياطي");

  const [xlsx] = await Promise.all([page.waitForEvent("download"), page.locator('[data-act="bkExcel"]').click()]);
  expect(xlsx.suggestedFilename()).toMatch(/\.xlsx$/);
  const xbuf = readFileSync((await xlsx.path())!);
  expect(xbuf.subarray(0, 2).toString()).toBe("PK");

  const [full] = await Promise.all([page.waitForEvent("download"), page.locator('[data-act="bkFull"]').click()]);
  expect(full.suggestedFilename()).toMatch(/\.json$/);
  const text = readFileSync((await full.path())!, "utf8");
  expect(text).not.toContain('"password"');
  const backup = JSON.parse(text);
  expect(backup.format).toBe("barq-backup");

  // ملف معدّل يُرفض
  await page.locator("#bk-file").setInputFiles({ name: "bad.json", mimeType: "application/json", buffer: Buffer.from(text.replace(/"version":\d+/, '"version":5')) });
  await expect(page.locator(".toast").last()).toContainText("إصدار");

  // الاستعادة من الملف الصحيح
  await page.locator("#bk-file").setInputFiles({ name: "ok.json", mimeType: "application/json", buffer: Buffer.from(text) });
  await expect(page.locator(".modal")).toContainText("استعادة النسخة الاحتياطية");
  const [safety] = await Promise.all([page.waitForEvent("download"), page.locator('[data-act="confirmYes"]').click()]);
  expect(safety.suggestedFilename()).toContain("قبل-الاستعادة");
  await expect(page.getByText("تمت الاستعادة بنجاح")).toBeVisible();
  await expect(page.locator(".tbl tbody")).toContainText("استعادة");
});

test("غير المالك لا يرى صفحة النسخ الاحتياطي", async ({ page }) => {
  await loginAs(page, "finance");
  await expect(page.locator('a[href="#/backup"]')).toHaveCount(0);
  await page.goto("/#/backup");
  await expect(page.locator("body")).toContainText("403");
});
