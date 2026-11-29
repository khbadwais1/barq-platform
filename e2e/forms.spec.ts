// النماذج الورقية: كرت الحديد، كرت الأخشاب، كشف دخول الأخشاب — قاعدة الأعمال: BR-053
import { test, expect, type Page } from "@playwright/test";

async function loginAs(page: Page, username: string) {
  await page.goto("/#/login");
  await page.evaluate(() => localStorage.removeItem("barq-demo-session"));
  await page.reload();
  await page.locator(`[data-act="demoLogin"][data-u="${username}"]`).click();
  await expect(page.locator(".user-chip")).toBeVisible();
}

test("كرت الحديد وكرت الأخشاب بأعمدة الورق، وكشف دخول الأخشاب", async ({ page }) => {
  await loginAs(page, "sulaiman");
  const ids = (await page.evaluate(`(() => {
    const tc = S.categories.find((c) => c.name === "أخشاب").id;
    const isT = (pid) => S.products.find((p) => p.id === pid).cat === tc;
    const c = S.customers.find((c) => S.deliveries.some((d) => d.customerId === c.id && d.kind === "RENTAL" && d.lines.some((l) => isT(l.pid))));
    const rn = S.returns.find((r) => r.lines.some((l) => isT(l.pid)));
    return { c: c.id, rn: rn.id };
  })()`)) as { c: string; rn: string };

  await page.goto(`/#/print/statement/${ids.c}?card=steel`);
  const steel = page.locator(".print-sheet");
  await expect(steel).toContainText("كرت حساب — حديد");
  for (const h of ["برواز البرق", "ماسورة", "دعامات", "تايرود", "عامود دائري", "خزان", "قمطة", "زرجينة", "اسم الكفيل"]) await expect(steel).toContainText(h);

  await page.getByRole("link", { name: /كرت حساب — أخشاب/ }).click();
  const timber = page.locator(".print-sheet");
  await expect(timber).toContainText("كرت حساب — أخشاب");
  for (const h of ["بلايود", "وجه واحد", "مرابيع ط", "مرابيع ق", "ج = جديد، م = مستعمل"]) await expect(timber).toContainText(h);

  await page.goto(`/#/print/rn/${ids.rn}`);
  const rn = page.locator(".print-sheet").last();
  await expect(rn).toContainText("كشف دخول اخشاب");
  for (const h of ["إجمالي القصير", "إجمالي الطويل", "ملخص إجماليات", "٥٠ سم", "شراء", "إيجار"]) await expect(rn).toContainText(h);
});
