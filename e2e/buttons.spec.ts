// فحص كل زر في كل صفحة لكل دور: يضغطه في متصفح حقيقي ويتأكد أنه يعمل فعلًا (يغيّر شيئًا) وبلا أخطاء
// يدخل داخل النوافذ والقوائم ولوحة الأدوات والتبويبات، ويزور عدة مستندات من كل نوع (حالات مختلفة).
// زر «ميت» = لا ينتقل ولا يفتح شيئًا ولا يغيّر الصفحة ولا ينزّل ملفًا. قواعد الأعمال: BR-008
import { test, expect, type Page } from "@playwright/test";
import { appendFileSync } from "node:fs";

test.describe.configure({ mode: "parallel" });

const CLICKABLE = '[data-act]:not([data-act="noop"]),[data-tbl-sort],[data-tbl-page],[data-tbl-export],[data-tbl-cols]';
const CONTAINERS = [".modal", ".dropdown", ".tools-panel"];
// تُفحص بشكل خاص في النهاية: تُنهي الجلسة أو تمسح البيانات، أو ليست أزرارًا (رابط التخطي وخلفية النافذة)
const LATER = new Set(["logout", "switchUser", "reset", "demoLogin", "confirmYes", "overlay", "skip", "mnav"]);
const ROLES = ["sulaiman", "finance", "seller1", "yard"];

async function loginAs(page: Page, username: string) {
  await page.goto("/#/login");
  await page.evaluate(() => localStorage.removeItem("barq-demo-session"));
  await page.reload();
  await page.locator(`[data-act="demoLogin"][data-u="${username}"]`).click();
  await expect(page.locator(".user-chip")).toBeVisible();
}
type DS = Record<string, string | undefined>;
// أزرار التبويبات والقوائم: كل خيار يُفحص وحده لأنه يكشف أزرارًا مختلفة
const PER_OPTION: Record<string, string> = { custTab: "t", tlTab: "k", stTab: "t", menu: "m", quick: "h", cfType: "k" };
const keyOf = (a: DS) => (a.act ? (PER_OPTION[a.act] && a[PER_OPTION[a.act]] ? `${a.act}:${a[PER_OPTION[a.act]]}` : a.act) : a.tblSort ? "tbl-sort" : a.tblPage ? "tbl-page" : a.tblExport ? "tbl-export" : "tbl-cols");
const selOf = (k: string) => {
  if (k.startsWith("tbl-")) return `[data-${k}]`;
  const [act, v] = k.split(":");
  return v ? `[data-act="${act}"][data-${PER_OPTION[act]}="${v}"]` : `[data-act="${act}"]`;
};
const pattern = (h: string) => h.replace(/\?.*$/, "?").replace(/[a-z]+-[a-z0-9]{6,}|[A-Z]+(-[A-Z]+)*-\d{4}-\d+(-\d+)?|\d{4}-\d{2}-\d{2}|p\d+|a-[a-z]+|\d{4}(-\d+)?/g, ":id");

async function armObserver(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __m: number; __o?: MutationObserver };
    document.getElementById("toasts")!.innerHTML = "";
    w.__o?.disconnect();
    w.__m = 0;
    w.__o = new MutationObserver((rs) => {
      for (const r of rs) {
        const t = r.target as Element;
        const el = t.nodeType === 1 ? t : t.parentElement;
        if (el?.closest(".hclock")) continue; // الساعة تتحدث كل ثانية
        w.__m++;
      }
    });
    w.__o.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  });
}

/** يضغط أول عنصر ظاهر ويرجع: ok (حدث أثر) / dead / missing / disabled / blocked */
async function clickAndSee(page: Page, sel: string, scope = "") {
  const loc = page.locator(`${scope}${sel}`).filter({ visible: true }).first();
  if (!(await loc.count())) return "missing";
  if (await loc.isDisabled().catch(() => false)) return "disabled";
  await armObserver(page);
  const url = page.url();
  let dl = false;
  const onDl = () => (dl = true);
  page.on("download", onDl);
  const popup = page.context().waitForEvent("page", { timeout: 700 }).then((p) => (p.close(), true)).catch(() => false);
  // PDF يُجهَّز في المتصفح ويأخذ عدة ثوانٍ: ننتظر الملف نفسه
  const isPdf = sel.includes('"pdf"');
  const pdfDl = isPdf ? page.waitForEvent("download", { timeout: 30_000 }).then(() => true).catch(() => false) : null;
  try {
    await loc.click({ timeout: 3000, noWaitAfter: true });
    if (pdfDl) dl = await pdfDl;
  } catch (e) {
    page.off("download", onDl);
    const msg = String((e as Error).message).split("\n");
    return "blocked: " + (msg.find((l) => /intercepts|not visible|detached|outside/.test(l)) || msg.slice(0, 2).join(" | ") + " | " + msg.slice(-3).join(" | ")).trim().slice(0, 300);
  }
  await page.waitForTimeout(300);
  page.off("download", onDl);
  const m = await page.evaluate(() => (window as unknown as { __m: number }).__m);
  return m > 0 || page.url() !== url || dl || (await popup) ? "ok" : "dead";
}
const openContainer = (page: Page) => page.evaluate((cs) => cs.find((c) => !!document.querySelector(c)) || "", CONTAINERS);
async function closeOverlays(page: Page) {
  for (let i = 0; i < 4; i++) {
    if (!(await openContainer(page))) return;
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    if (i >= 1) await page.locator('.tools-panel [data-act="toggleTools"]').first().click({ timeout: 800 }).catch(() => {});
  }
}

for (const role of ROLES) {
  test(`كل الأزرار تعمل — ${role}`, async ({ page, context }) => {
    test.setTimeout(900_000);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(`${page.url().split("#")[1]} → ${e.message}`));
    page.on("console", (m) => m.type() === "error" && !/favicon|ERR_|net::/.test(m.text()) && errors.push(`${page.url().split("#")[1]} console → ${m.text()}`));
    await loginAs(page, role);

    // الصفحات: روابط القائمة + الملف الشخصي، ثم حتى 4 مستندات من كل نوع (حالات مختلفة)
    const nav = await page.$$eval('a[href^="#/"]', (as) => as.map((a) => a.getAttribute("href")!));
    const queue = [...new Set([...nav, "#/profile"])];
    const perPat = new Map<string, number>();
    for (const q of queue) perPat.set(pattern(q), 1);
    const pages: string[] = [];
    while (queue.length && pages.length < 110) {
      const h = queue.shift()!;
      pages.push(h);
      await page.goto("/" + h);
      await page.waitForTimeout(100);
      for (const x of await page.$$eval('#root a[href^="#/"]', (as) => as.map((a) => a.getAttribute("href")!))) {
        const p = pattern(x);
        const n = perPat.get(p) || 0;
        const cap = /print\//.test(x) ? 1 : /^#\/(rentals|sales)\//.test(x) ? 7 : p.includes(":id") ? 3 : 1;
        if (n < cap && !queue.includes(x) && !pages.includes(x)) {
          perPat.set(p, n + 1);
          queue.push(x);
        }
      }
    }

    const tested = new Map<string, string>();
    const dead: string[] = [];
    const scan = (scope: string) =>
      page.$$eval(scope ? `${scope} :is(${CLICKABLE})` : CLICKABLE, (els, inside) => els.filter((e) => (e as HTMLElement).offsetParent !== null || (e as HTMLElement).closest(".tools-panel")).filter((e) => inside || !e.closest(".modal,.dropdown,.tools-panel")).map((e) => ({ ...(e as HTMLElement).dataset })), !!scope);

    /** يضغط كل زر جديد في هذا المكان، ويدخل ما يفتحه (نافذة/قائمة/لوحة) ويكرر حتى لا يظهر جديد */
    async function explore(h: string, scope: string, depth: number) {
      const skip = new Set<string>();
      for (let round = 0; round < 40; round++) {
        if (!scope && !page.url().endsWith(h)) await page.goto("/" + h);
        if (!scope) await closeOverlays(page);
        if (scope && !(await page.locator(scope.trim()).count())) return;
        // نافذة فتحها زر داخل القائمة تغطيها — تُغلق قبل متابعة القائمة
        if (scope && scope.trim() !== ".modal" && (await page.locator(".modal").count())) {
          await page.keyboard.press("Escape");
          await page.waitForTimeout(150);
          if (!(await page.locator(scope.trim()).count())) return;
        }
        const keys = [...new Set((await scan(scope.trim())).map(keyOf))];
        const k = keys.find((x) => !tested.has(x) && !LATER.has(x) && !skip.has(x) && x !== "closeModal");
        if (!k) return;
        let r = await clickAndSee(page, selOf(k), scope);
        // العرض يعيد رسم الصفحة كل 20 ثانية؛ لو صادف الضغط لحظة الرسم نعيد المحاولة مرة
        if (r.startsWith("blocked")) {
          await page.waitForTimeout(500);
          r = await clickAndSee(page, selOf(k), scope);
        }
        if (r === "missing" || r === "disabled") {
          skip.add(k);
          continue;
        }
        tested.set(k, h + (scope ? ` (${scope.trim()})` : ""));
        if (r !== "ok") dead.push(`${k} @ ${h}${scope ? " " + scope.trim() : ""}${r === "dead" ? "" : " — " + r}`);
        const c = await openContainer(page);
        if (c && depth < 3 && c !== scope.trim()) await explore(h, c + " ", depth + 1);
      }
    }
    const t0 = Date.now();
    for (const h of pages) await explore(h, "", 0);

    console.log(`[${role}] الاستكشاف ${Math.round((Date.now() - t0) / 1000)} ث`);
    if (process.env.BTN_DUMP) appendFileSync(process.env.BTN_DUMP, [...tested.keys()].join("\n") + "\n");
    page.setDefaultTimeout(10_000);
    const openUserMenu = async () => {
      await closeOverlays(page);
      if (!(await page.locator('.dropdown [data-act="shortcuts"]').count())) await page.locator(".user-chip").click();
    };
    // إغلاق النافذة من زر الإغلاق ومن الخلفية
    await page.goto("/#/profile");
    await openUserMenu();
    await page.locator('[data-act="shortcuts"]').click();
    expect(await clickAndSee(page, '[data-act="closeModal"]', ".modal ")).toBe("ok");
    await openUserMenu();
    await page.locator('[data-act="shortcuts"]').click();
    await page.locator(".overlay").click({ position: { x: 5, y: 5 } });
    await expect(page.locator(".modal")).toHaveCount(0);
    tested.set("closeModal", "/profile").set("overlay", "/profile");

    // قائمة الجوال
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/#/customers");
    expect(await clickAndSee(page, '[data-act="mnav"]')).toBe("ok");
    tested.set("mnav", "390px");
    await page.setViewportSize({ width: 1440, height: 900 });

    // تبديل المستخدم ثم الخروج
    await page.goto("/#/customers");
    await openUserMenu();
    await page.locator('[data-act="switchUser"]').click();
    await expect(page.locator('[data-act="demoLogin"]').first()).toBeVisible();
    await loginAs(page, role);
    await openUserMenu();
    await page.locator('[data-act="logout"]').click();
    await expect(page.locator('[data-act="demoLogin"]').first()).toBeVisible();
    tested.set("switchUser", "menu").set("logout", "menu").set("demoLogin", "login");

    // إعادة بيانات العرض (مع التأكيد) — للمالك فقط في آخر الاختبار
    if (role === "sulaiman") {
      await loginAs(page, role);
      await page.locator('[data-act="reset"]').first().click();
      await page.locator('[data-act="confirmYes"]').click();
      await expect(page.locator(".user-chip")).toBeVisible();
      tested.set("reset", "banner").set("confirmYes", "reset");
    }

    if (process.env.BTN_DUMP) appendFileSync(process.env.BTN_DUMP, ["closeModal", "overlay", "mnav", "switchUser", "logout", "demoLogin", ...(role === "sulaiman" ? ["reset", "confirmYes"] : [])].join("\n") + "\n");
    console.log(`[${role}] صفحات ${pages.length} · أزرار مختلفة فُحصت ${tested.size} · ميتة ${dead.length} · أخطاء ${errors.length}`);
    expect(errors, "أخطاء في المتصفح").toEqual([]);
    expect(dead, "أزرار لا تفعل شيئًا").toEqual([]);
  });
}

// أزرار لا تظهر إلا في حالة معينة (عقد محجوز، لوحة الأدوات، البحث، الجوال...) — تُفحص هنا مباشرة
test("الأزرار التي تعتمد على حالة المستند أو الشاشة", async ({ page, context }) => {
  test.setTimeout(240_000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const results: Record<string, string> = {};
  const hit = async (name: string, sel: string, scope = "") => (results[name] = await clickAndSee(page, sel, scope));

  await loginAs(page, "sulaiman");
  // رابط التخطي ينقل التركيز للمحتوى
  await page.keyboard.press("Tab");
  await page.locator('[data-act="skip"]').click();
  results.skip = (await page.evaluate(() => document.activeElement?.id)) === "content" ? "ok" : "dead";

  // لوحة الأدوات: أزرار الحاسبة والتذكيرات
  await page.keyboard.press("k");
  await expect(page.locator(".tools-panel")).toBeVisible();
  await hit("calcKey", '[data-act="calcKey"][data-k="7"]', ".tools-panel ");
  await hit("calcKey=", '[data-act="calcKey"][data-k="="]', ".tools-panel ");
  await hit("calcVat", '[data-act="calcVat"][data-k="add"]', ".tools-panel ");
  await page.locator('[data-act="tlTab"][data-k="todo"]').click();
  await page.locator("#tl-rmtext").fill("تذكير اختبار");
  await page.locator('[data-act="rmAdd"]').click();
  await hit("rmDel", '[data-act="rmDel"]', ".tools-panel ");
  await page.keyboard.press("Escape");

  // البحث العام: الضغط على نتيجة ينقل ويغلق البحث
  await page.locator("#gsearch").fill("الأفق");
  await hit("closeSearch", '[data-act="closeSearch"]');
  // كان الضغط على نتيجة البحث لا يفتح شيئًا (وجده هذا الفحص) — يجب أن يفتح بروفايل العميل ويغلق القائمة
  await expect(page).toHaveURL(/#\/customers\/cus-/);
  await expect(page.locator(".search-results")).toHaveCount(0);

  // اختصارات لوحة المفاتيح من قائمة المستخدم
  await page.locator(".user-chip").click();
  await hit("shortcuts", '[data-act="shortcuts"]');
  await page.keyboard.press("Escape");

  // المرفقات في بروفايل العميل
  // حالة العرض في متغير S على مستوى الصفحة (ليس على window) — تُقرأ بتعبير نصي
  const cid = (await page.evaluate("S.customers[0].id")) as string;
  await page.goto(`/#/customers/${cid}`);
  await page.locator('[data-act="custTab"][data-t="files"]').click();
  await hit("addFile", '[data-act="addFile"]');
  await hit("viewFile", '[data-act="viewFile"]');

  // عقد محجوز لم يُسلَّم: تسليم، ثم عقد آخر: إلغاء
  const rentals = (await page.evaluate("S.rentals.map((r) => ({ id: r.id, status: r.status, d: r.lines.reduce((s, l) => s + l.delivered, 0), out: r.lines.reduce((s, l) => s + l.delivered - l.returned, 0) }))")) as { id: string; status: string; d: number; out: number }[];
  // بيانات العرض ليس فيها عقد محجوز لم يُسلَّم — ننشئ عقدين بنفس دالة النظام ثم نضغط أزرارهما في المتصفح
  const made = (await page.evaluate(`(() => {
    const c = S.customers[0], p = S.projects.find((x) => x.customerId === c.id);
    const pr = S.products.find((x) => bal(x.id, "w1").AVAILABLE > 10);
    const mk = (k) => { const x = createRental({ customerId: c.id, projectId: p.id, wh: "w1", basis: "MONTHLY", periods: 1, mode: "FIXED", lines: [{ pid: pr.id, qty: 2 }], idemKey: k }, ME); return (x.rental || x).id; };
    const ids = [mk("btn-r1"), mk("btn-r2")];
    render();
    return ids;
  })()`)) as string[];
  const reserved = made.map((id) => ({ id }));
  expect(reserved.length).toBe(2);
  await page.goto(`/#/rentals/${reserved[0].id}`);
  await hit("deliver", '[data-act="deliver"]');
  await hit("neSave", '[data-act="neSave"]');
  await page.waitForURL(/#\/print\/dn\//); // بعد الحفظ يفتح السند المحفوظ
  await page.goto(`/#/rentals/${(reserved[1] || reserved[0]).id}`);
  if (await page.locator('[data-act="cancelRental"]').count()) {
    await hit("cancelRental", '[data-act="cancelRental"]');
    await hit("crSave", '[data-act="crSave"]', ".modal ");
    await page.keyboard.press("Escape");
  }
  // زر «إغلاق العقد» يظهر فقط بعد رد كل المعدات: عقد يُسلَّم ويُرد بالكامل بدوال النظام ثم يُغلق من الزر
  const done = rentals.find((r) => r.d > 0 && r.out === 0 && !["CLOSED", "CANCELLED"].includes(r.status))?.id ||
    ((await page.evaluate(`(() => {
      const c = S.customers[1], p = S.projects.find((x) => x.customerId === c.id), yard = S.users.find((u) => u.username === "yard");
      const pr = S.products.find((x) => bal(x.id, "w1").AVAILABLE > 10);
      const x = createRental({ customerId: c.id, projectId: p.id, wh: "w1", basis: "MONTHLY", periods: 1, mode: "FIXED", lines: [{ pid: pr.id, qty: 2 }], idemKey: "btn-r3" }, ME);
      const id = (x.rental || x).id;
      deliverRental(id, { lines: [{ idx: 0, qty: 2 }], idemKey: "btn-d3" }, yard);
      returnRental(id, { lines: [{ idx: 0, qty: 2, cond: "GOOD" }], idemKey: "btn-n3" }, yard);
      render();
      return id;
    })()`)) as string);
  await page.goto(`/#/rentals/${done}`);
  await hit("closeRental", '[data-act="closeRental"]');
  await page.keyboard.press("Escape");

  // شاشة البيع على الجوال: ورقة الملخص
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/#/sales/new");
  await hit("posSheet", '[data-act="posSheet"]');

  console.log("[حالات خاصة]", JSON.stringify(results));
  expect(errors, "أخطاء في المتصفح").toEqual([]);
  expect(Object.entries(results).filter(([, v]) => v !== "ok"), "أزرار لا تعمل").toEqual([]);
});
