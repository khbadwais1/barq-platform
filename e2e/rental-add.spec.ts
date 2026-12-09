// CR-015 في متصفح حقيقي: إضافة كمية على عقد قائم لنفس المشروع، والرد يوزَّع تلقائيًا (الإضافة أولًا)
// قواعد الأعمال: BR-055
import { test, expect, type Page } from "@playwright/test";

async function loginAs(page: Page, username: string) {
  await page.goto("/#/login");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.locator(`[data-act="demoLogin"][data-u="${username}"]`).click();
  await expect(page.locator(".user-chip")).toBeVisible();
}

test("إضافة 5 قطع على عقد فيه نفس الصنف بالموقع، ثم رد الكمية الكلية يُغلق الإضافة أولًا", async ({ page }) => {
  await loginAs(page, "sulaiman");
  // عقد نشط فيه بند مسلّم بالموقع ومتوفر من صنفه 5 قطع على الأقل
  const target = await page.evaluate(() => {
    const ev = globalThis.eval;
    const st = ev("S") as { rentals: { id: string; status: string; wh: string; lines: { pid: string; delivered: number; returned: number }[] }[] };
    const bal = ev("bal") as (pid: string, wh: string) => { AVAILABLE: number };
    const r = st.rentals.find((x) => !["CLOSED", "CANCELLED"].includes(x.status) && x.lines.some((l) => l.delivered - l.returned > 0 && bal(l.pid, x.wh).AVAILABLE >= 5))!;
    const l = r.lines.find((x) => x.delivered - x.returned > 0 && bal(x.pid, r.wh).AVAILABLE >= 5)!;
    return { id: r.id, pid: l.pid, onSite: l.delivered - l.returned, lines: r.lines.length };
  });
  await page.goto(`/#/rentals/${target.id}`);
  await page.locator('[data-act="addRental"]').click();
  await page.locator('.modal select[data-k="pid"]').selectOption(target.pid);
  await page.locator("#ar-qty").fill("5");
  await page.locator('[data-act="arPricing"][data-k="CUSTOM"]').click();
  await page.locator('.modal select[data-k="basis"]').selectOption("DAILY");
  await page.locator("#ar-rate").fill("3");
  await page.locator("#ar-days").fill("10");
  await expect(page.locator(".modal .alert.ok")).toContainText("15.00 ر.س");
  await page.locator('[data-act="arSave"]').click();
  await expect(page.locator(".toast").last()).toContainText("أُضيفت 5");
  await expect(page.locator(".tbl tbody tr", { hasText: "سعر خاص" })).toHaveCount(1);

  // تسليم الإضافة من منطق النظام نفسه
  await page.evaluate((t) => {
    const ev = globalThis.eval;
    (ev("deliverRental") as (id: string, i: object, a: unknown) => unknown)(t.id, { lines: [{ idx: t.lines, qty: 5 }], idemKey: "e2e-add-d" }, ev("ME"));
    (ev("save") as () => void)();
  }, target);
  await page.waitForTimeout(600); // الحفظ في المتصفح مؤجل 250 ملّي ثانية
  await page.reload();

  await page.locator('[data-act="returnNote"]').click();
  // الإدخال على الكشف نفسه: الصنف يُكتب مرة واحدة ويوزّعه النظام على البنود (الإضافات أولًا)
  await expect(page.locator(".print-sheet").first()).toBeVisible();
  const qi = await page.evaluate((pid) => ((globalThis.eval("UI") as { de: { pids: string[] } }).de.pids.indexOf(pid)), target.pid);
  await page.locator(`#deq-${qi}`).fill("7");
  await page.locator('[data-act="neSave"]').click();
  await expect(page.locator(".toast").last()).toContainText("تم حفظ كشف الدخول");
  const result = await page.evaluate((t) => {
    const ev = globalThis.eval;
    const st = ev("S") as { rentals: { id: string; lines: { delivered: number; returned: number }[] }[]; audit: { action: string; entityId: string }[] };
    const r = st.rentals.find((x) => x.id === t.id)!;
    return { added: r.lines[t.lines].delivered - r.lines[t.lines].returned, overrides: st.audit.filter((a) => a.action === "RETURN_SPLIT_OVERRIDE" && a.entityId === t.id).length };
  }, target);
  expect(result).toEqual({ added: 0, overrides: 0 });
});
