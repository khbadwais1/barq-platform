// CR-013 في متصفح حقيقي: الفاتورة الضريبية لا تُطبع قبل اعتماد الهيئة، والمعلّقة تُرسل عند عودة الاتصال
// قواعد الأعمال: BR-054
import { test, expect, type Page } from "@playwright/test";

async function loginAs(page: Page, username: string) {
  await page.goto("/#/login");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.locator(`[data-act="demoLogin"][data-u="${username}"]`).click();
  await expect(page.locator(".user-chip")).toBeVisible();
}

test("انقطاع الهيئة: فاتورة المنشأة لا تُطبع، وبعد عودة الاتصال تُعتمد وتُطبع", async ({ page }) => {
  await loginAs(page, "sulaiman");
  await page.goto("/#/zatca");
  await expect(page.locator("h1")).toContainText("الفوترة الإلكترونية");
  await page.locator('[data-act="zOffline"]').click();
  await expect(page.locator(".alert.info")).toContainText("محاكاة الانقطاع مفعّلة");

  // بيع لمنشأة مكتملة البيانات أثناء الانقطاع (من منطق النظام نفسه، كما تفعله شاشة البيع)
  const invId = await page.evaluate(() => {
    type Row = { id: string; type?: string; customerId?: string; testTag?: string };
    const ev = (window as unknown as { eval: (code: string) => unknown }).eval;
    const st = ev("S") as { customers: Row[]; projects: Row[]; products: Row[] };
    const addrMissing = ev("addrMissing") as (c: Row) => string[];
    const createSale = ev("createSale") as (input: object, actor: unknown) => { invoice: Row };
    const c = st.customers.find((x) => x.type === "COMPANY" && !addrMissing(x).length && st.projects.some((p) => p.customerId === x.id))!;
    const p = st.projects.find((x) => x.customerId === c.id)!;
    const pr = st.products.find((x) => x.testTag === "TEST_FRAME")!;
    const r = createSale({ customerId: c.id, projectId: p.id, wh: "w1", lines: [{ pid: pr.id, count: 1, price: 10000 }], docDisc: 0, term: "CREDIT", idemKey: "e2e-z" }, ev("ME"));
    (ev("save") as () => void)();
    return r.invoice.id;
  });

  await page.goto(`/#/invoices/${invId}`);
  await expect(page.locator(".alert.warn")).toContainText("لم تعتمدها الهيئة بعد");
  await page.goto(`/#/print/invoice/${invId}`);
  await expect(page.locator(".alert.danger")).toContainText("لا تُطبع ولا تُرسل للعميل قبل اعتماد الهيئة");
  await expect(page.locator(".print-sheet")).toHaveCount(0);

  await page.goto("/#/zatca");
  await page.locator('[data-act="zOffline"]').click();
  await page.locator('[data-act="zRetryAll"]').click();
  await expect(page.locator(".toast").last()).toContainText("أُرسل");
  await page.goto(`/#/print/invoice/${invId}`);
  await expect(page.locator(".print-sheet")).toContainText("فاتورة ضريبية");
  await expect(page.locator(".print-sheet")).toContainText("معتمدة من الهيئة");
  await expect(page.locator(".print-sheet")).toContainText("العنوان الوطني للعميل");
});

test("منشأة بلا عنوان وطني: الفاتورة معلّقة، وإكمال العنوان من بروفايل العميل يرسلها", async ({ page }) => {
  await loginAs(page, "finance");
  await page.goto("/#/zatca");
  const row = page.locator("tr", { hasText: "معلّقة: بيانات ناقصة" }).first();
  await expect(row).toBeVisible();
  await row.locator("a", { hasText: "إكمال البيانات" }).click();
  await page.locator('[data-act="editAddress"]').click();
  await page.locator("#af-building").fill("2468");
  await page.locator("#af-street").fill("قباء");
  await page.locator("#af-district").fill("قربان");
  await page.locator("#af-postal").fill("42311");
  await page.locator('[data-act="afSave"]').click();
  await expect(page.locator(".toast").last()).toContainText("أُرسلت");
  await expect(page.getByText("مكتمل للفاتورة الضريبية")).toBeVisible();
});

test("البائع لا يرى صفحة الفوترة الإلكترونية", async ({ page }) => {
  await loginAs(page, "seller1");
  await page.goto("/#/zatca");
  await expect(page.locator("body")).toContainText("403");
});
