// تدقيق محاسبي وبيعي مستقل: سيناريو بأرقام محسوبة يدويًا، والنظام يجب أن يطابقها حرفيًا
const fs = require("fs");
const vm = require("vm");
const html = fs.readFileSync(__dirname + "/../barq-demo.html", "utf8");
const app = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((x) => x.includes("function seedState")).replace(/\/\* ── التشغيل ── \*\/[\s\S]*$/, "");
const store = {};
const el = () => ({ innerHTML: "", appendChild() {}, classList: { add() {}, remove() {}, toggle() {} }, querySelector: () => null, style: {}, remove() {}, focus() {} });
const ctx = {
  console, Intl, Date, Math, JSON, crypto: require("crypto").webcrypto, TextEncoder, btoa: (s) => Buffer.from(s, "binary").toString("base64"), setTimeout: (f) => f(), clearTimeout() {}, setInterval() {}, URLSearchParams, Blob: class {}, URL,
  localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => (store[k] = String(v)), removeItem: (k) => delete store[k] },
  location: { hash: "#/" },
  document: { addEventListener() {}, querySelector: () => el(), querySelectorAll: () => [], getElementById: () => null, createElement: () => el(), activeElement: null, body: el() },
  window: { addEventListener() {}, scrollTo() {} },
  innerWidth: 1400,
};
ctx.window.qrSvg = ctx.qrSvg = () => "<svg/>";
vm.createContext(ctx);
vm.runInContext(app, ctx);
const X = vm.runInContext("({seedState,get S(){return S},byId,createSale,recordPayment,createRental,deliverRental,returnRental,billRental,rentalDeposit,depositHeld,createExpense,cancelSale,invRemaining,accountBalance,customerSummary,glBalance,trialBalance,incomeStatement,balanceSheet,ledgerReconcile,journal,isBalanced,balances,dayNo,DAY})", ctx);
module.exports = { X, ctx };
if (require.main !== module) return;
X.seedState();
const S = X.S;
const U = (n) => S.users.find((u) => u.username === n);
const owner = U("sulaiman"), fin = U("finance"), seller = U("seller1"), yard = U("yard");
const cust = S.customers.find((c) => c.type === "COMPANY" && S.projects.some((p) => p.customerId === c.id));
const proj = S.projects.find((p) => p.customerId === cust.id);
const p1 = X.byId(S.products, "p1"), p3 = X.byId(S.products, "p3");
let pass = 0;
const fails = [];
const ok = (name, cond, info = "") => (cond ? pass++ : fails.push(`✗ ${name} ${info}`));
const ACCS = ["1201", "2201", "2101", "4101", "4201", "4302", "1301", "5101"];
const glCode = { "a-cash": null, "a-rajhi": null };
const snap = () => {
  const o = {};
  for (const c of ACCS) o[c] = X.glBalance(c);
  for (const a of S.accounts) (o["gl:" + a.id] = X.glBalance(X.journal().find((e) => e.src === "OPENING" && e.no.includes(a.id)).lines[0].acc)), (o["bk:" + a.id] = X.accountBalance(a.id));
  o.exp = X.trialBalance(-Infinity, Infinity).rows.filter((r) => r.type === "EXPENSE" && r.code !== "5101").reduce((t, r) => t + r.close, 0);
  o.cust = X.customerSummary(cust.id).balance;
  o.custP = X.customerSummary(cust.id, proj.id).balance;
  return o;
};
const delta = (a, b) => Object.fromEntries(Object.keys(b).map((k) => [k, b[k] - a[k]]));
const expect = (name, d, exp) => {
  for (const k of Object.keys(d)) {
    const want = exp[k] ?? 0;
    ok(`${name}: ${k}`, d[k] === want, `المتوقع ${want / 100} والنظام ${d[k] / 100}`);
  }
};
const general = (name) => {
  ok(`${name}: مطابقة الدفاتر مع القيود`, X.ledgerReconcile().length === 0, X.ledgerReconcile().join(" | "));
  ok(`${name}: كل القيود متوازنة`, X.journal().every(X.isBalanced));
  const tb = X.trialBalance(-Infinity, Infinity);
  ok(`${name}: ميزان المراجعة مدين = دائن`, tb.tot.dr === tb.tot.cr && tb.tot.closeDr === tb.tot.closeCr);
  const bs = X.balanceSheet(Infinity);
  ok(`${name}: الأصول = الخصوم + حقوق الملكية`, bs.balanced, `${bs.A} vs ${bs.L}+${bs.E}`);
  ok(`${name}: صافي الربح في قائمة الدخل = ميزان المراجعة`, X.incomeStatement(-Infinity, Infinity).net === tb.net);
  ok(`${name}: الأرباح في المركز المالي = صافي الربح`, bs.earnings === tb.net);
  const ar = S.customers.reduce((t, c) => t + X.customerSummary(c.id).balance, 0);
  ok(`${name}: مجموع أرصدة العملاء = حساب الذمم 1201`, ar === X.glBalance("1201"), `${ar} vs ${X.glBalance("1201")}`);
};
general("بداية");

// 1) بيع آجل 10 × قائم 1م بسعر 28 ر.س: صافي 280، ضريبة 42، إجمالي 322، تكلفة 10 × 17.36 = 173.60
let b = snap();
const sale1 = X.createSale({ customerId: cust.id, projectId: proj.id, wh: "w3", lines: [{ pid: "p1", count: 10, price: 2800 }], term: "CREDIT", idemKey: "au1" }, seller);
expect("بيع آجل", delta(b, snap()), { 1201: 32200, 4101: -28000, 2201: -4200, 1301: -17360, 5101: 17360, cust: 32200, custP: 32200 });
const inv1 = X.byId(S.invoices, sale1.sale.invoiceId);
ok("فاتورة البيع الآجل: 280 + 42 = 322", inv1.taxable === 28000 && inv1.vat === 4200 && inv1.total === 32200);
general("بعد البيع الآجل");

// 2) تحصيل 120 ر.س على الراجحي
b = snap();
X.recordPayment({ customerId: cust.id, allocations: [{ invoiceId: inv1.id, amount: 12000 }], method: "TRANSFER", accountId: "a-rajhi", repId: S.reps[0].id, idemKey: "au2" }, fin);
expect("تحصيل", delta(b, snap()), { 1201: -12000, "gl:a-rajhi": 12000, "bk:a-rajhi": 12000, cust: -12000, custP: -12000 });
ok("المتبقي على الفاتورة 202", X.invRemaining(inv1) === 20200);
ok("التحصيل الزائد مرفوض", (() => { try { X.recordPayment({ customerId: cust.id, allocations: [{ invoiceId: inv1.id, amount: 20201 }], method: "CASH", accountId: "a-cash", repId: S.reps[0].id, idemKey: "au2x" }, fin); return false; } catch { return true; } })());
general("بعد التحصيل");

// 3) بيع نقدي 5 × قائم 2م بسعر 56 مع خصم 10 ر.س: 280 − 10 = 270، ضريبة 40.50، إجمالي 310.50، تكلفة 5 × 34.72 = 173.60
b = snap();
const sale2 = X.createSale({ customerId: cust.id, projectId: proj.id, wh: "w3", lines: [{ pid: "p3", count: 5, price: 5600 }], docDisc: 1000, term: "CASH", accountId: "a-cash", method: "CASH", idemKey: "au3" }, seller);
expect("بيع نقدي بخصم", delta(b, snap()), { 4101: -27000, 2201: -4050, 1301: -17360, 5101: 17360, "gl:a-cash": 31050, "bk:a-cash": 31050 });
ok("البيع النقدي مسدد بالكامل", X.invRemaining(X.byId(S.invoices, sale2.sale.invoiceId)) === 0);
general("بعد البيع النقدي");

// 4) إيجار 10 × قائم 1م يومي + تأمين 500 نقدًا؛ التسليم والرد لا يحركان المخزون بالتكلفة
b = snap();
const r = X.createRental({ customerId: cust.id, projectId: proj.id, wh: "w1", basis: "DAILY", periods: 3, mode: "OPEN", lines: [{ pid: "p1", qty: 10 }], deposit: 50000, idemKey: "au4" }, seller).rental;
X.rentalDeposit(r.id, { kind: "RECEIVED", amount: 50000, accountId: "a-cash" }, fin);
X.deliverRental(r.id, { lines: [{ idx: 0, qty: 10 }], idemKey: "au4d" }, yard);
expect("إيجار + تأمين + تسليم", delta(b, snap()), { 2101: -50000, "gl:a-cash": 50000, "bk:a-cash": 50000 });
const rented = Object.entries(X.balances()).filter(([k]) => k.startsWith("p1|")).reduce((t, [, v]) => t + v.RENTED, 0);
ok("الكمية عند العميل تشمل 10 قطع من العقد", rented >= 10);
b = snap();
X.returnRental(r.id, { lines: [{ idx: 0, qty: 10, cond: "GOOD" }], idemKey: "au4r" }, yard);
const inv2 = X.billRental(r.id, fin);
const t2 = inv2.taxable, v2 = Math.round(t2 * 0.15);
ok("فاتورة الإيجار: الضريبة 15% من الصافي", inv2.vat === v2, `${inv2.vat} vs ${v2}`);
ok("فاتورة الإيجار: يوم واحد على الأقل × 10 قطع × 0.75", t2 >= 750 && t2 % 750 === 0, String(t2));
expect("رد وفوترة الإيجار", delta(b, snap()), { 1201: t2 + v2, 4201: -t2, 2201: -v2, cust: t2 + v2, custP: t2 + v2 });
// رد 200 من التأمين ومصادرة 300 كإيراد
b = snap();
X.rentalDeposit(r.id, { kind: "REFUNDED", amount: 20000, accountId: "a-cash" }, fin);
X.rentalDeposit(r.id, { kind: "FORFEITED", amount: 30000, accountId: "a-cash" }, fin);
expect("رد ومصادرة التأمين", delta(b, snap()), { 2101: 50000, 4302: -30000, "gl:a-cash": -20000, "bk:a-cash": -20000 });
ok("التأمين المحتفظ به = صفر", X.depositHeld(r.id) === 0);
ok("رد تأمين أكبر من المحتفظ به مرفوض", (() => { try { X.rentalDeposit(r.id, { kind: "REFUNDED", amount: 1, accountId: "a-cash" }, fin); return false; } catch { return true; } })());
general("بعد الإيجار");

// 5) مصروف صيانة 300 نقدًا (تحت حد الاعتماد)
b = snap();
X.createExpense({ cat: "مصروف صيانة", amount: 30000, accountId: "a-cash", method: "CASH", idemKey: "au5" }, fin);
expect("مصروف", delta(b, snap()), { exp: 30000, "gl:a-cash": -30000, "bk:a-cash": -30000 });
general("بعد المصروف");

// 6) إلغاء بيع: المدفوع لا يُلغى، وغير المدفوع يُعكس كاملًا بإشعار دائن
ok("إلغاء بيع عليه دفعات مرفوض", (() => { try { X.cancelSale(sale1.sale.id, "اختبار", owner); return false; } catch { return true; } })());
const sale3 = X.createSale({ customerId: cust.id, projectId: proj.id, wh: "w3", lines: [{ pid: "p1", count: 4, price: 2800 }], term: "CREDIT", idemKey: "au6" }, seller);
b = snap();
X.cancelSale(sale3.sale.id, "خطأ إدخال", owner);
expect("إلغاء بيع آجل", delta(b, snap()), { 1201: -12880, 4101: 11200, 2201: 1680, 1301: 6944, 5101: -6944, cust: -12880, custP: -12880 });
const cn = (S.creditNotes || []).find((c) => c.invoiceId === sale3.sale.invoiceId);
ok("الإشعار الدائن بنفس مبلغ الفاتورة الملغاة", cn && cn.total === 12880 && cn.vat === 1680);
ok("البائع لا يلغي البيع", (() => { try { X.cancelSale(sale1.sale.id, "x", seller); return false; } catch { return true; } })());
general("بعد الإلغاء");

// 7) الضريبة المستحقة = مجموع ضريبة الفواتير القائمة − الإشعارات الدائنة
const vatInv = S.invoices.reduce((t, i) => t + i.vat, 0) - (S.creditNotes || []).reduce((t, c) => t + c.vat, 0);
ok("حساب الضريبة 2201 = ضريبة الفواتير − الإشعارات الدائنة", -X.glBalance("2201") === vatInv, `${-X.glBalance("2201")} vs ${vatInv}`);
// 8) الإيرادات حسب النوع = مجموع صافي الفواتير القائمة من النوع
for (const [k, acc] of [["SALE", "4101"], ["RENTAL", "4201"]]) {
  const sum = S.invoices.filter((i) => i.kind === k && i.status !== "CANCELLED").reduce((t, i) => t + i.taxable, 0);
  ok(`إيرادات ${k} = صافي فواتيره`, -X.glBalance(acc) === sum, `${-X.glBalance(acc)} vs ${sum}`);
}

console.log(`تدقيق محاسبي وبيعي: ${pass} نجح، ${fails.length} فشل`);
for (const f of fails) console.log(f);
process.exit(fails.length ? 1 : 0);
