/* ═══════════ قواعد العمل (نفس قواعد الخادم في النظام الكامل) ═══════════ */
"use strict";

class DomainError extends Error {}
let S = null; // الحالة الكاملة
let VER = 0; // يزيد مع كل عملية لتحديث الذاكرة المؤقتة
const memo = {};
function cached(key, fn) {
  if (memo[key] && memo[key].v === VER) return memo[key].val;
  const val = fn();
  memo[key] = { v: VER, val };
  return val;
}
function touch() {
  VER++;
  save();
}

/* ─── أدوات ─── */
const byId = (arr, id) => arr.find((x) => x.id === id);
const uid = (p) => p + "-" + Math.random().toString(36).slice(2, 10);
const vatOf = (taxable, rate) => Math.round((taxable * rate) / 100); // نصف للأعلى على الهللة
const yearOf = (t) => new Date(t + RIYADH).getUTCFullYear();
function nextNo(prefix, at, pad = 5) {
  const key = `${prefix}-${yearOf(at)}`;
  S.seq[key] = (S.seq[key] || 0) + 1;
  return `${key}-${String(S.seq[key]).padStart(pad, "0")}`;
}
function nextCode(prefix, pad = 4) {
  S.seq[prefix] = (S.seq[prefix] || 0) + 1;
  return `${prefix}-${String(S.seq[prefix]).padStart(pad, "0")}`;
}
function audit(actor, action, entity, id, before, after, at) {
  S.audit.push({
    id: uid("au"),
    at: at || Date.now(),
    userId: actor?.id || null,
    role: actor?.role || null,
    action,
    entity,
    entityId: id,
    before: before ? JSON.parse(JSON.stringify(before)) : null,
    after: after ? JSON.parse(JSON.stringify(after)) : null,
  });
}
/** مفتاح الطلب الثابت: إعادة نفس الطلب تعيد نفس النتيجة ولا تكرر الأثر */
function idem(key) {
  return key && S.idem[key] ? S.idem[key] : null;
}
function remember(key, result) {
  if (key) S.idem[key] = result;
}

/* ─── المخزون: الرصيد يُشتق دائمًا من دفتر الحركات ─── */
const STATES = ["AVAILABLE", "RESERVED", "RENTED", "DAMAGED", "LOST", "MAINTENANCE"];
const STATE_LABEL = { AVAILABLE: "متاح", RESERVED: "محجوز", RENTED: "مؤجر", DAMAGED: "تالف", LOST: "مفقود", MAINTENANCE: "تحت الصيانة" };
function balances() {
  return cached("bal", () => {
    const m = {};
    for (const mv of S.movements) {
      const k = mv.pid + "|" + mv.wh;
      const b = (m[k] ||= { AVAILABLE: 0, RESERVED: 0, RENTED: 0, DAMAGED: 0, LOST: 0, MAINTENANCE: 0, SOLD: 0 });
      if (mv.from) b[mv.from] -= mv.qty;
      if (mv.to) b[mv.to] += mv.qty;
      if (mv.type === "SALE_OUT") b.SOLD += mv.qty;
      if (mv.type === "SALE_RETURN") b.SOLD -= mv.qty;
    }
    return m;
  });
}
function bal(pid, wh) {
  const b = balances()[pid + "|" + wh];
  return b || { AVAILABLE: 0, RESERVED: 0, RENTED: 0, DAMAGED: 0, LOST: 0, MAINTENANCE: 0, SOLD: 0 };
}
function balAll(pid) {
  const out = { AVAILABLE: 0, RESERVED: 0, RENTED: 0, DAMAGED: 0, LOST: 0, MAINTENANCE: 0, SOLD: 0 };
  for (const w of S.warehouses) {
    const b = bal(pid, w.id);
    for (const k in out) out[k] += b[k];
  }
  return out;
}
function move(mv) {
  S.movements.push({ id: uid("mv"), at: Date.now(), ...mv });
}

/* ─── المستودعات (CR-016، BR-058) ─── */
const WH_ADMINS = ["OWNER", "FINANCE"];
/** هل يرى المستخدم المستودع؟ المالك والمالية والمستودع يرون الكل؛ البائع يرى ما خُصّص له + الرئيسية للإيجار */
function whVisible(u, w) {
  if (!u || !w) return false;
  if (["OWNER", "FINANCE", "WAREHOUSE"].includes(u.role)) return true;
  if ((w.access || []).includes(u.id)) return true;
  // البائع يرى المستودع الرئيسي المخصص له فقط؛ إن لم يُخصَّص له رئيسي بعد يرى الرئيسي غير المخصص لأحد
  if ((w.kind || "MAIN") !== "MAIN") return false;
  if (u.role === "SELLER") return !(w.access || []).length && !S.warehouses.some((x) => (x.kind || "MAIN") === "MAIN" && x.active !== false && (x.access || []).includes(u.id));
  return true;
}
/** صرف المواد: الصيانة والإهلاك لا يُصرف منهما؛ الإيجار من الرئيسي فقط؛ البائع يبيع من مستودع مبيعات مخصّص له (عند تفعيل القاعدة) */
function assertWhUse(whId, purpose, actor) {
  const w = byId(S.warehouses, whId);
  if (!w) throw new DomainError("المستودع غير موجود");
  if (w.active === false) throw new DomainError(`المستودع «${w.name}» موقوف`);
  const kind = w.kind || "MAIN";
  if (kind === "MAINT" || kind === "SCRAP") throw new DomainError(`لا يُصرف من «${w.name}» — انقل المواد أولًا إلى مستودع رئيسي أو مبيعات`);
  if (purpose === "rental" && kind !== "MAIN") throw new DomainError(`الإيجار يُصرف من مستودع رئيسي فقط — «${w.name}» مستودع ${WH_KIND[kind]}`);
  if (purpose === "rental" && actor?.role === "SELLER" && !whVisible(actor, w)) throw new DomainError(`المستودع «${w.name}» غير مخصّص لك — الإيجار من مستودعك المخصّص`);
  if (purpose === "sale" && actor?.role === "SELLER" && S.settings.whRule) {
    if (kind !== "SALES") throw new DomainError(`موظف المبيعات يبيع من مستودع المبيعات فقط — «${w.name}» مستودع ${WH_KIND[kind]}`);
    if (!(w.access || []).includes(actor.id)) throw new DomainError(`المستودع «${w.name}» غير مخصّص لك — راجع المالية`);
  }
  return w;
}
/** سند تحويل مخزني: حركتان مترابطتان (خروج من مستودع/حالة ودخول إلى مستودع/حالة) — الكمية الكلية لا تتغير فلا قيد محاسبي */
function transferStock(input, actor) {
  const hit = idem(input.idemKey);
  if (hit) return { ...hit, duplicate: true };
  if (!["OWNER", "FINANCE", "WAREHOUSE"].includes(actor.role)) throw new DomainError("التحويل بين المستودعات للمالية والمستودع والمالك");
  const p = byId(S.products, input.pid);
  if (!p) throw new DomainError("اختر الصنف");
  const fw = byId(S.warehouses, input.fromWh), tw = byId(S.warehouses, input.toWh);
  if (!fw || !tw) throw new DomainError("اختر المستودعين");
  const fs = input.fromState || "AVAILABLE", ts = input.toState || (tw.kind === "MAINT" ? "MAINTENANCE" : tw.kind === "SCRAP" ? "DAMAGED" : "AVAILABLE");
  const movable = ["AVAILABLE", "DAMAGED", "MAINTENANCE"];
  if (!movable.includes(fs) || !movable.includes(ts)) throw new DomainError("يُحوَّل المتاح أو التالف أو تحت الصيانة فقط");
  if (fw.id === tw.id && fs === ts) throw new DomainError("اختر مستودعًا أو حالة مختلفة");
  if (tw.active === false) throw new DomainError(`المستودع «${tw.name}» موقوف`);
  const q = Number(input.qty);
  if (!Number.isInteger(q) || q <= 0) throw new DomainError("الكمية غير صالحة");
  const have = bal(p.id, fw.id)[fs];
  if (q > have) throw new DomainError(`الكمية أكبر من الرصيد — ${STATE_LABEL[fs]} في ${fw.name}: ${have}`);
  const no = nextNo("TR", input.at || Date.now());
  const at = input.at || Date.now();
  const base = { type: "TRANSFER", pid: p.id, qty: q, at, by: actor.id, trNo: no, reason: input.notes || "تحويل مخزني" };
  move({ ...base, wh: fw.id, from: fs, to: null });
  move({ ...base, wh: tw.id, from: null, to: ts });
  const tr = { id: uid("tr"), no, pid: p.id, qty: q, fromWh: fw.id, toWh: tw.id, fromState: fs, toState: ts, notes: input.notes || "", at, by: actor.id };
  (S.transfers ||= []).push(tr);
  audit(actor, "STOCK_TRANSFER", "Transfer", tr.id, null, tr);
  touch();
  const res = { transfer: tr };
  remember(input.idemKey, res);
  return res;
}
/** إنشاء/تعديل مستودع وتخصيص موظفيه — للمالية والمالك */
function saveWarehouse(input, actor) {
  if (!WH_ADMINS.includes(actor.role)) throw new DomainError("إنشاء المستودعات وتخصيصها للمالية والمالك");
  const name = String(input.name || "").trim();
  if (!name) throw new DomainError("اسم المستودع مطلوب");
  if (!WH_KIND[input.kind]) throw new DomainError("اختر نوع المستودع");
  if (S.warehouses.some((w) => w.id !== input.id && w.name === name)) throw new DomainError("يوجد مستودع بنفس الاسم");
  const access = (input.access || []).filter((id) => S.users.some((u) => u.id === id));
  if (input.id) {
    const w = byId(S.warehouses, input.id);
    if (!w) throw new DomainError("المستودع غير موجود");
    if (input.active === false && w.active !== false) {
      const left = S.products.some((p) => { const b = bal(p.id, w.id); return b.AVAILABLE + b.RESERVED + b.RENTED + b.MAINTENANCE + b.DAMAGED > 0; });
      if (left) throw new DomainError("لا يُوقف مستودع فيه رصيد — حوّل المواد أولًا");
    }
    if (input.kind !== w.kind && S.products.some((p) => bal(p.id, w.id).RENTED + bal(p.id, w.id).RESERVED > 0)) throw new DomainError("لا يتغير نوع مستودع عليه عقود إيجار قائمة");
    const before = { ...w, access: [...(w.access || [])] };
    Object.assign(w, { name, kind: input.kind, access, active: input.active !== false });
    audit(actor, "WAREHOUSE_UPDATE", "Warehouse", w.id, before, { ...w });
    touch();
    return w;
  }
  let n = S.warehouses.length + 1;
  while (S.warehouses.some((w) => w.id === "w" + n)) n++;
  const w = { id: "w" + n, name, kind: input.kind, access, active: true };
  S.warehouses.push(w);
  audit(actor, "WAREHOUSE_CREATE", "Warehouse", w.id, null, { ...w });
  touch();
  return w;
}

/* ─── حسابات البيع ─── */
function lineCalc(p, l) {
  const meters = p.len ? Math.round(p.len * l.count * 100) / 100 : null;
  const priceQty = p.pricing === "METER" && meters ? meters : l.count;
  const gross = Math.round(priceQty * l.price);
  const disc = Math.max(0, Math.round(l.disc || 0));
  return { meters, priceQty, gross, disc, net: gross - disc };
}
function saleTotals(lines, docDisc, rate) {
  const calc = lines.map((l) => lineCalc(byId(S.products, l.pid), l));
  const gross = calc.reduce((a, c) => a + c.gross, 0);
  const itemsDisc = calc.reduce((a, c) => a + c.disc, 0);
  const net = gross - itemsDisc;
  const doc = Math.max(0, Math.round(docDisc || 0));
  const taxable = net - doc;
  const vat = vatOf(taxable, rate);
  const totalDisc = itemsDisc + doc;
  return { calc, gross, itemsDisc, docDisc: doc, taxable, vat, total: taxable + vat, totalDisc, discPct: gross ? (totalDisc / gross) * 100 : 0 };
}

/* ─── الفواتير والذمم ─── */
function allocIndex() {
  return cached("alloc", () => {
    const m = {};
    for (const p of S.payments) if (payLive(p)) for (const a of p.allocations) m[a.invoiceId] = (m[a.invoiceId] || 0) + a.amount;
    return m;
  });
}
const invPaid = (inv) => allocIndex()[inv.id] || 0;
/** ما سُدّد من الفاتورة بخصم دفعة مقدمة (BR-063) */
const invAdvancePaid = (inv) => S.payments.filter(payLive).reduce((s, p) => s + p.allocations.filter((a) => a.adv && a.invoiceId === inv.id).reduce((q, a) => q + a.amount, 0), 0);
const invRemaining = (inv) => (inv.status === "CANCELLED" ? 0 : inv.total - invPaid(inv));
function invStatus(inv, now = Date.now()) {
  if (inv.status === "CANCELLED") return "CANCELLED";
  const paid = invPaid(inv);
  if (paid >= inv.total) return "PAID";
  if (dayNo(now) > dayNo(inv.due)) return "OVERDUE";
  return paid > 0 ? "PARTIAL" : "UNPAID";
}
function createInvoice({ kind, refId, customerId, projectId, sellerId, at, due, gross, disc, taxable, rate, items, periodFrom, periodTo, actor, notes }) {
  const vat = vatOf(taxable, rate);
  const inv = {
    id: uid("inv"),
    no: nextNo("INV", at, 6),
    kind,
    refId,
    customerId,
    projectId,
    sellerId,
    at,
    due,
    gross,
    disc,
    taxable,
    rate,
    vat,
    total: taxable + vat,
    items,
    periodFrom,
    periodTo,
    status: "ISSUED",
    createdBy: actor.id,
    notes: notes || "",
    uuid: crypto.randomUUID ? crypto.randomUUID() : uid("uuid"),
    // CR-013: المنشأة فاتورة ضريبية تُعتمد قبل التسليم، والفرد مبسطة تُبلّغ بعد التسليم
    form: invForm(byId(S.customers, customerId)),
  };
  S.invoices.push(inv);
  newZatca(inv, at);
  return inv;
}

/* ─── الحسابات المالية (صندوق/بنك): الرصيد = الافتتاحي + المدين − الدائن ─── */
function transactions() {
  return cached("txs", () => {
    const t = [];
    for (const p of S.payments)
      if (payLive(p)) t.push({ id: "tx-" + p.id, at: p.at, accountId: p.accountId, dir: "IN", amount: p.amount, src: "PAYMENT", ref: p.id, desc: `سند قبض ${p.no}`, customerId: p.customerId });
    for (const e of S.expenses)
      if (e.status === "APPROVED") t.push({ id: "tx-" + e.id, at: e.postedAt || e.at, accountId: e.accountId, dir: "OUT", amount: e.amount, src: "EXPENSE", ref: e.id, desc: `مصروف ${e.no} - ${e.cat}` });
    for (const d of S.deposits.filter((x) => x.kind !== "FORFEITED"))
      t.push({ id: "tx-" + d.id, at: d.at, accountId: d.accountId, dir: d.kind === "RECEIVED" ? "IN" : "OUT", amount: d.amount, src: "DEPOSIT", ref: d.rentalId, desc: (d.kind === "RECEIVED" ? "تأمين مقبوض - " : "رد تأمين - ") + byId(S.rentals, d.rentalId)?.no });
    return t.sort((a, b) => a.at - b.at);
  });
}
function accountBalance(aid, until = Infinity) {
  const a = byId(S.accounts, aid);
  let b = a.opening;
  for (const t of transactions()) if (t.accountId === aid && t.at < until) b += t.dir === "IN" ? t.amount : -t.amount;
  return b;
}

/** الصندوق النقدي لا يصرف أكثر من رصيده */
function assertCash(accountId, amount) {
  const a = byId(S.accounts, accountId);
  if (a && a.type === "CASH" && accountBalance(accountId) < amount) throw new DomainError(`رصيد ${a.name} (${(accountBalance(accountId) / 100).toFixed(2)}) لا يكفي لصرف ${(amount / 100).toFixed(2)}`);
}

/** كل سندات الصرف: المصروفات المعتمدة المرحّلة وردود التأمين */
function paymentVouchers() {
  return cached("pvs", () => {
    const out = [];
    for (const e of S.expenses) if (e.status === "APPROVED" && e.pvNo) out.push({ id: e.id, kind: "exp", no: e.pvNo, at: e.postedAt, payee: e.payee || e.cat, amount: e.amount, accountId: e.accountId, method: e.method || "CASH", chequeNo: e.chequeNo || "", forWhat: `${e.cat}${e.desc && e.desc !== e.cat ? " — " + e.desc : ""}`, projectId: e.projectId, by: e.requestedBy, approvedBy: e.reviewedBy, ref: e.no });
    for (const d of S.deposits) if (d.kind === "REFUNDED" && d.pvNo) { const r = byId(S.rentals, d.rentalId); out.push({ id: d.id, kind: "dep", no: d.pvNo, at: d.at, payee: byId(S.customers, r.customerId).name, amount: d.amount, accountId: d.accountId, method: byId(S.accounts, d.accountId).type === "CASH" ? "CASH" : "TRANSFER", chequeNo: "", forWhat: "رد تأمين عقد إيجار " + r.no, projectId: r.projectId, by: d.by, approvedBy: d.by, ref: r.no, customerId: r.customerId }); }
    return out.sort((a, b) => b.at - a.at);
  });
}

/* ─── العملاء ─── */
function blacklistState(cid) {
  const ev = S.blacklist.filter((b) => b.customerId === cid).sort((a, b) => a.at - b.at);
  const last = ev[ev.length - 1];
  return last && last.action === "BLACKLIST" ? last : null;
}
/* ─── القائمة السوداء (BR-056 — CR-016، طلب العميل 2026-12-08) ───
   المالية أو المالك يضيفون/يرفعون مباشرة. البائع يرفع «طلبًا» بسبب، والقرار للمالية أو المالك. كل حدث يُحفظ ولا يُحذف. */
const BL_DECIDERS = ["OWNER", "FINANCE"];
function setBlacklist(input, actor) {
  if (!BL_DECIDERS.includes(actor.role)) throw new DomainError("قرار القائمة السوداء للمالية أو المالك — ارفع طلبًا");
  const c = byId(S.customers, input.customerId);
  if (!c) throw new DomainError("اختر العميل");
  const reason = (input.reason || "").trim();
  if (!reason) throw new DomainError("اكتب سبب القرار");
  const cur = blacklistState(c.id);
  const action = input.action || (cur ? "UNBLACKLIST" : "BLACKLIST");
  if (action === "BLACKLIST" && cur && cur.scope === input.scope) throw new DomainError("العميل في القائمة السوداء بنفس النطاق");
  if (action === "UNBLACKLIST" && !cur) throw new DomainError("العميل ليس في القائمة السوداء");
  const ev = { id: uid("bl"), customerId: c.id, action, scope: action === "BLACKLIST" ? (input.scope === "ALL" ? "ALL" : "CREDIT") : cur.scope, reason, by: actor.id, at: input.at || Date.now(), requestId: input.requestId || null };
  S.blacklist.push(ev);
  audit(actor, action, "Customer", c.id, null, { scope: ev.scope, reason });
  touch();
  return ev;
}
function requestBlacklist(input, actor) {
  S.blRequests ||= [];
  const c = byId(S.customers, input.customerId);
  if (!c) throw new DomainError("اختر العميل");
  const reason = (input.reason || "").trim();
  if (!reason) throw new DomainError("اكتب سبب الطلب");
  if (blacklistState(c.id)?.scope === "ALL") throw new DomainError("العميل في القائمة السوداء أصلًا");
  if (S.blRequests.some((r) => r.customerId === c.id && r.status === "PENDING")) throw new DomainError("يوجد طلب معلّق لهذا العميل");
  const r = { id: uid("blr"), customerId: c.id, scope: input.scope === "ALL" ? "ALL" : "CREDIT", reason, by: actor.id, at: Date.now(), status: "PENDING" };
  S.blRequests.push(r);
  audit(actor, "BLACKLIST_REQUEST", "Customer", c.id, null, { scope: r.scope, reason });
  touch();
  return r;
}
function decideBlacklistRequest(id, decision, note, actor) {
  if (!BL_DECIDERS.includes(actor.role)) throw new DomainError("القرار للمالية أو المالك");
  const r = (S.blRequests || []).find((x) => x.id === id);
  if (!r || r.status !== "PENDING") throw new DomainError("الطلب غير موجود أو تم البت فيه");
  r.status = decision === "APPROVED" ? "APPROVED" : "REJECTED";
  r.decidedBy = actor.id;
  r.decidedAt = Date.now();
  r.note = (note || "").trim();
  if (r.status === "APPROVED") setBlacklist({ customerId: r.customerId, action: "BLACKLIST", scope: r.scope, reason: r.reason + (r.note ? " — " + r.note : ""), requestId: r.id }, actor);
  audit(actor, "BLACKLIST_REQUEST_" + r.status, "Customer", r.customerId, null, { note: r.note });
  touch();
  return r;
}
function assertCanTransact(cid, term) {
  const bl = blacklistState(cid);
  if (!bl) return;
  if (bl.scope === "ALL") throw new DomainError(`العميل في القائمة السوداء (${bl.reason}). العمليات الجديدة موقوفة بقرار الإدارة.`);
  if (bl.scope === "CREDIT" && term !== "CASH") throw new DomainError(`العميل في القائمة السوداء للبيع الآجل (${bl.reason}). المسموح نقدي فقط.`);
}
function assertProject(cid, pid) {
  const p = byId(S.projects, pid);
  if (!p || p.customerId !== cid) throw new DomainError("المشروع لا يتبع هذا العميل");
}

/* ─── البيع ─── */
function createSale(input, actor) {
  const dup = idem(input.idemKey);
  if (dup) return { ...dup, duplicate: true };
  const at = input.at || Date.now();
  assertOpenPeriod(at);
  const cust = byId(S.customers, input.customerId);
  if (!cust) throw new DomainError("اختر العميل");
  if (!input.projectId) throw new DomainError("اختر المشروع");
  assertProject(cust.id, input.projectId);
  assertCanTransact(cust.id, input.term);
  assertWhUse(input.wh, "sale", actor);
  if (!input.lines?.length) throw new DomainError("أضف صنفًا واحدًا على الأقل");
  const rate = S.settings.vatRate;
  const lines = input.lines.map((l) => {
    const p = byId(S.products, l.pid);
    if (!p || p.status !== "ACTIVE") throw new DomainError("صنف غير متاح للبيع");
    if (!Number.isInteger(l.count) || l.count <= 0) throw new DomainError(`العدد غير صالح للصنف ${p.name}`);
    return { pid: p.id, sku: p.sku, name: p.name, len: p.len, pricing: p.pricing, count: l.count, price: l.price ?? p.price, cost: p.cost, disc: l.disc || 0 };
  });
  let t;
  try {
    t = saleTotals(lines, input.docDisc, rate);
  } catch (e) {
    throw new DomainError(e.message);
  }
  lines.forEach((l, i) => {
    if (t.calc[i].disc > t.calc[i].gross) throw new DomainError(`خصم البند أكبر من قيمته (${l.name})`);
  });
  if (t.docDisc > t.gross - t.itemsDisc) throw new DomainError("خصم المستند أكبر من الصافي");
  // المخزون: مجموع العدد لكل صنف ≤ المتاح في المستودع المختار
  const need = {};
  lines.forEach((l) => (need[l.pid] = (need[l.pid] || 0) + l.count));
  for (const pid in need) {
    const avail = bal(pid, input.wh).AVAILABLE;
    if (need[pid] > avail) {
      const p = byId(S.products, pid);
      const other = S.warehouses.filter((w) => w.id !== input.wh && whVisible(actor, w) && !["MAINT", "SCRAP"].includes(w.kind) && bal(pid, w.id).AVAILABLE >= need[pid]);
      throw new DomainError(`الكمية غير متوفرة: ${p.name} — المتاح ${avail} في ${byId(S.warehouses, input.wh).name}${other.length ? ` (متوفر في ${other[0].name})` : ""}`);
    }
  }
  const paidNow = input.term === "CREDIT" ? 0 : Math.round(input.paid ?? (input.term === "CASH" ? t.total : 0));
  if (paidNow < 0 || paidNow > t.total) throw new DomainError("المدفوع لا يمكن أن يتجاوز الإجمالي");
  if (input.term === "CASH" && paidNow !== t.total) throw new DomainError("البيع النقدي يُدفع بالكامل");
  if (input.term === "PARTIAL" && (paidNow <= 0 || paidNow >= t.total)) throw new DomainError("في الدفع الجزئي أدخل مبلغًا أقل من الإجمالي");
  if (paidNow > 0 && !input.accountId) throw new DomainError("اختر حساب القبض");

  const seller = byId(S.users, input.sellerId || actor.id);
  const limit = actor.role === "OWNER" ? 100 : seller?.maxDisc ?? S.settings.sellerMaxDiscountPct;
  const needsApproval = t.discPct > limit + 1e-9;

  const sale = {
    id: uid("sale"),
    no: nextNo("S", at),
    at,
    sellerId: seller.id,
    repId: input.repId || cust.repId || null,
    customerId: cust.id,
    projectId: input.projectId,
    wh: input.wh,
    term: input.term,
    due: input.term === "CASH" ? at : input.due || at + S.settings.creditDays * DAY,
    lines,
    docDisc: t.docDisc,
    rate,
    gross: t.gross,
    itemsDisc: t.itemsDisc,
    taxable: t.taxable,
    vat: t.vat,
    total: t.total,
    cost: lines.reduce((a, l) => a + l.cost * l.count, 0),
    status: needsApproval ? "PENDING_APPROVAL" : "CONFIRMED",
    notes: input.notes || "",
    location: input.location || "",
    ref: (input.ref || "").trim(),
    refDate: input.refDate || "",
    pendingPayment: needsApproval && paidNow > 0 ? { amount: paidNow, accountId: input.accountId, method: input.method } : null,
  };
  S.sales.push(sale);
  audit(actor, "SALE_CREATE", "Sale", sale.id, null, { no: sale.no, total: sale.total, status: sale.status }, at);
  let result;
  if (needsApproval) {
    S.approvals.push({ id: uid("ap"), type: "SALE_DISCOUNT", entity: "Sale", entityId: sale.id, status: "PENDING", at, requestedBy: actor.id, amount: t.totalDisc, summary: `خصم ${t.discPct.toFixed(1)}% على البيع ${sale.no} (الحد ${limit}%)` });
    result = { sale, pending: true };
  } else {
    result = { sale, ...confirmSale(sale, actor, { paidNow, accountId: input.accountId, method: input.method, at, driver: input.driver }) };
  }
  remember(input.idemKey, result);
  touch();
  return result;
}

/** تأكيد البيع: حركة خروج + سند استلام + فاتورة + قبض (إن وجد) — كلها معًا */
function confirmSale(sale, actor, { paidNow = 0, accountId, method, at, driver } = {}) {
  at = at || Date.now();
  assertOpenPeriod(at);
  for (const l of sale.lines) {
    if (bal(l.pid, sale.wh).AVAILABLE < l.count) throw new DomainError(`الكمية لم تعد متوفرة: ${l.name}`);
  }
  const dn = {
    id: uid("dn"),
    no: nextNo("DN", at),
    kind: "SALE",
    refId: sale.id,
    customerId: sale.customerId,
    projectId: sale.projectId,
    wh: sale.wh,
    at,
    driver: driver || "",
    notes: sale.notes || "",
    repName: byId(S.reps, sale.repId)?.name || "",
    lines: sale.lines.map((l) => ({ pid: l.pid, name: l.name, count: l.count, meters: lineCalc(byId(S.products, l.pid), l).meters, price: l.price })),
    createdBy: actor.id,
  };
  S.deliveries.push(dn);
  for (const l of sale.lines) move({ type: "SALE_OUT", pid: l.pid, wh: sale.wh, qty: l.count, from: "AVAILABLE", to: null, at, saleId: sale.id, dnId: dn.id, customerId: sale.customerId, projectId: sale.projectId, by: actor.id });
  const inv = createInvoice({
    kind: "SALE",
    refId: sale.id,
    customerId: sale.customerId,
    projectId: sale.projectId,
    sellerId: sale.sellerId,
    at,
    due: sale.due,
    gross: sale.gross,
    disc: sale.itemsDisc + sale.docDisc,
    taxable: sale.taxable,
    rate: sale.rate,
    items: sale.lines.map((l) => ({ desc: l.name, qty: l.count, price: l.price, disc: l.disc, net: lineCalc(byId(S.products, l.pid), l).net })),
    actor,
  });
  sale.status = "CONFIRMED";
  sale.invoiceId = inv.id;
  sale.dnId = dn.id;
  let payment = null;
  if (paidNow > 0) {
    payment = recordPaymentRaw({ customerId: sale.customerId, projectId: sale.projectId, allocations: [{ invoiceId: inv.id, amount: paidNow }], method: method || "CASH", accountId, repId: sale.repId, at, notes: `دفعة عند البيع ${sale.no}` }, actor);
  }
  return { invoice: inv, dn, payment };
}

/* ─── التحصيل ─── */
/** سند القبض يدخل الدفاتر فقط بعد الترحيل؛ «بانتظار المالية» و«مرفوض» و«ملغى» لا تؤثر (BR-057) */
const payLive = (p) => !p.status || p.status === "POSTED";
function recordPayment(input, actor) {
  const dup = idem(input.idemKey);
  if (dup) return { ...dup, duplicate: true };
  const p = recordPaymentRaw(input, actor);
  remember(input.idemKey, p);
  touch();
  return p;
}
function recordPaymentRaw(input, actor) {
  const at = input.at || Date.now();
  assertOpenPeriod(at);
  if (!input.accountId) throw new DomainError("اختر الحساب");
  // BR-063: «دفعة من الإيجارات» أكبر من المستحق — الباقي دفعة مقدمة تُخصم من فواتير الإيجار القادمة (موافقة خالد 2026-12-09)
  const advance = input.purpose === "RENT" ? Math.round(input.advance || 0) : 0;
  if (!Number.isFinite(advance) || advance < 0) throw new DomainError("مبلغ الدفعة المقدمة غير صالح");
  if (!input.allocations?.length && !advance) throw new DomainError("لا توجد فاتورة للتخصيص");
  if (!input.allocations?.length && !input.projectId) throw new DomainError("اختر المشروع للدفعة المقدمة");
  let total = advance;
  for (const a of input.allocations) {
    const inv = byId(S.invoices, a.invoiceId);
    if (!inv || inv.customerId !== input.customerId) throw new DomainError("الفاتورة لا تخص هذا العميل");
    if (!Number.isFinite(a.amount) || a.amount <= 0) throw new DomainError("المبلغ يجب أن يكون أكبر من صفر");
    const rem = invRemaining(inv);
    if (a.amount > rem) throw new DomainError(`المبلغ يتجاوز المتبقي على الفاتورة ${inv.no} (${(rem / 100).toFixed(2)})`);
    total += a.amount;
  }
  if (input.method === "CHEQUE" && !input.ref) throw new DomainError("أدخل رقم الشيك");
  const acc = byId(S.accounts, input.accountId);
  if (!acc) throw new DomainError("اختر الحساب");
  if (input.method === "CASH" && acc.type !== "CASH") throw new DomainError("القبض النقدي يدخل الصندوق — اختر الصندوق");
  if (input.method && input.method !== "CASH" && acc.type !== "BANK") throw new DomainError("الشيك والحوالة ومدى تدخل البنك — اختر البنك");
  const pending = input.pending === true;
  if (pending) {
    // الطلبات المعلّقة الأخرى على نفس الفاتورة لا تتجاوز المتبقي مجتمعة
    for (const a of input.allocations) {
      const held = S.payments.filter((p) => p.status === "PENDING" && p.id !== input.replaces).reduce((s, p) => s + p.allocations.filter((x) => x.invoiceId === a.invoiceId).reduce((q, x) => q + x.amount, 0), 0);
      const inv = byId(S.invoices, a.invoiceId);
      if (held + a.amount > invRemaining(inv)) throw new DomainError(`على الفاتورة ${inv.no} سند آخر بانتظار المالية — المتاح ${((invRemaining(inv) - held) / 100).toFixed(2)}`);
    }
  }
  const rep = byId(S.reps, input.repId);
  const pay = {
    id: uid("pay"),
    no: input.dryRun ? null : nextNo(pending ? "RQ" : "RV", at),
    at,
    customerId: input.customerId,
    projectId: input.projectId || byId(S.invoices, input.allocations[0].invoiceId).projectId,
    amount: total,
    method: input.method || "CASH",
    accountId: input.accountId,
    ref: input.ref || "",
    repId: rep?.id || null,
    repName: rep?.name || "",
    recordedBy: actor.id,
    allocations: (input.allocations || []).map((a) => ({ ...a })),
    advance,
    advanceTotal: advance,
    notes: input.notes || "",
    purpose: input.purpose === "RENT" ? "RENT" : "INV",
    attachment: input.attachment || null,
    status: pending ? "PENDING" : "POSTED",
    receivedAt: at,
  };
  if (input.dryRun) return pay;
  S.payments.push(pay);
  audit(actor, "PAYMENT_CREATE", "Payment", pay.id, null, { no: pay.no, amount: pay.amount, account: pay.accountId, advance: advance || undefined }, at);
  VER++;
  if (advance && payLive(pay)) applyAdvances(pay.customerId, pay.projectId, actor, at);
  return pay;
}

/** «دفعة من الإيجارات»: توزيع المبلغ على فواتير الإيجار المفتوحة للعميل (والمشروع إن حُدد) الأقدم أولًا */
function rentAllocations(customerId, projectId, amount) {
  const open = S.invoices.filter((i) => i.customerId === customerId && i.kind === "RENTAL" && i.status !== "CANCELLED" && invRemaining(i) > 0 && (!projectId || i.projectId === projectId)).sort((a, b) => a.due - b.due || a.at - b.at);
  const avail = open.reduce((s, i) => s + invRemaining(i), 0);
  if (amount > avail) throw new DomainError(`المبلغ أكبر من مستحق فواتير الإيجار (${(avail / 100).toFixed(2)} ر.س)`);
  const out = [];
  let left = amount;
  for (const i of open) {
    if (left <= 0) break;
    const a = Math.min(left, invRemaining(i));
    out.push({ invoiceId: i.id, amount: a });
    left -= a;
  }
  return out;
}
/** BR-063: «دفعة من الإيجارات» تُوزّع على فواتير الإيجار المفتوحة والباقي دفعة مقدمة */
function rentSplit(customerId, projectId, amount) {
  const open = S.invoices.filter((i) => i.customerId === customerId && i.kind === "RENTAL" && i.status !== "CANCELLED" && invRemaining(i) > 0 && (!projectId || i.projectId === projectId)).sort((a, b) => a.due - b.due || a.at - b.at);
  const avail = open.reduce((s, i) => s + invRemaining(i), 0);
  const allocations = amount > 0 ? rentAllocations(customerId, projectId, Math.min(amount, avail)) : [];
  return { allocations, advance: Math.max(0, amount - avail), due: avail };
}
/** ما يُقيَّد دائنًا للعميل من السند في كشف الحساب: تخصيصاته (حسب المشروع/الكرت) + الدفعة المقدمة غير المخصومة */
function payCredit(p, pid, invOk = () => true, advOk = true) {
  const a = p.allocations.filter((x) => { const inv = byId(S.invoices, x.invoiceId); return inv && (!pid || inv.projectId === pid) && invOk(inv); }).reduce((s, x) => s + x.amount, 0);
  return a + (advOk && (!pid || p.projectId === pid) ? p.advance || 0 : 0);
}
/** الدفعة المقدمة الباقية للعميل (والمشروع إن حُدد) — سندات مرحّلة فقط */
const advanceLeft = (customerId, projectId) => S.payments.filter((p) => payLive(p) && p.customerId === customerId && (!projectId || p.projectId === projectId) && p.advance > 0).reduce((s, p) => s + p.advance, 0);
/** خصم الدفعات المقدمة من فواتير الإيجار المفتوحة لنفس العميل والمشروع: الأقدم أولًا. يُسجّل في السند نفسه كتخصيص «من دفعة مقدمة» */
function applyAdvances(customerId, projectId, actor, at) {
  at = at || Date.now();
  const pays = S.payments.filter((p) => payLive(p) && p.customerId === customerId && p.projectId === projectId && p.advance > 0).sort((a, b) => a.at - b.at);
  if (!pays.length) return [];
  const invs = S.invoices.filter((i) => i.customerId === customerId && i.projectId === projectId && i.kind === "RENTAL" && i.status !== "CANCELLED").sort((a, b) => a.due - b.due || a.at - b.at);
  const done = [];
  for (const inv of invs)
    for (const p of pays) {
      const rem = invRemaining(inv);
      if (rem <= 0) break;
      const amt = Math.min(rem, p.advance);
      if (amt <= 0) continue;
      p.allocations.push({ invoiceId: inv.id, amount: amt, adv: true, at: Math.max(at, p.at) });
      p.advance -= amt;
      VER++;
      done.push({ pay: p.no, invoice: inv.no, amount: amt });
    }
  if (done.length) audit(actor, "ADVANCE_APPLY", "Customer", customerId, null, done, at);
  return done;
}
/** سند القبض من المندوب/البائع (CR-016): يُحفظ «بانتظار المالية» ولا يدخل الصندوق أو البنك حتى تؤكد المالية الاستلام */
function submitReceipt(input, actor) {
  const dup = idem(input.idemKey);
  if (dup) return { ...dup, duplicate: true };
  const p = recordPaymentRaw({ ...input, pending: actor.role === "SELLER" }, actor);
  if (p.status === "PENDING") audit(actor, "RECEIPT_SUBMIT", "Payment", p.id, null, { no: p.no, amount: p.amount }, p.at);
  remember(input.idemKey, p);
  touch();
  return p;
}
function confirmReceipt(id, actor) {
  if (!["OWNER", "FINANCE"].includes(actor.role)) throw new DomainError("تأكيد الاستلام للمالية");
  const p = byId(S.payments, id);
  if (!p || p.status !== "PENDING") throw new DomainError("السند ليس بانتظار المالية");
  const at = Date.now();
  assertOpenPeriod(at);
  for (const a of p.allocations) {
    const inv = byId(S.invoices, a.invoiceId);
    if (a.amount > invRemaining(inv)) throw new DomainError(`تغيّر المتبقي على الفاتورة ${inv.no} — عدّل السند أولًا`);
  }
  p.reqNo = p.no;
  p.no = nextNo("RV", at);
  p.at = at;
  p.status = "POSTED";
  p.confirmedBy = actor.id;
  p.confirmedAt = at;
  audit(actor, "RECEIPT_CONFIRM", "Payment", p.id, { status: "PENDING", no: p.reqNo }, { status: "POSTED", no: p.no }, at);
  VER++;
  if (p.advance > 0) applyAdvances(p.customerId, p.projectId, actor, at);
  touch();
  return p;
}
function rejectReceipt(id, reason, actor) {
  if (!["OWNER", "FINANCE"].includes(actor.role)) throw new DomainError("القرار للمالية");
  const p = byId(S.payments, id);
  if (!p || p.status !== "PENDING") throw new DomainError("السند ليس بانتظار المالية");
  if (!(reason || "").trim()) throw new DomainError("اكتب سبب الرفض");
  p.status = "REJECTED";
  p.rejectReason = reason.trim();
  p.decidedBy = actor.id;
  audit(actor, "RECEIPT_REJECT", "Payment", p.id, { status: "PENDING" }, { status: "REJECTED", reason: p.rejectReason });
  touch();
  return p;
}
/** التعديل من داخل السند: المعلّق يُعدّل كاملًا (صاحبه أو المالية)، والمرحّل تُعدّل بياناته الوصفية فقط (المالية) — المبلغ المرحّل لا يتغير */
function updateReceipt(id, input, actor) {
  const p = byId(S.payments, id);
  if (!p) throw new DomainError("السند غير موجود");
  const fin = ["OWNER", "FINANCE"].includes(actor.role);
  const before = { notes: p.notes, ref: p.ref, repId: p.repId, attachment: p.attachment?.name || null };
  if (p.status === "PENDING") {
    if (!fin && p.recordedBy !== actor.id) throw new DomainError("السند لموظف آخر");
    const fresh = recordPaymentRaw({ ...input, customerId: p.customerId, pending: true, replaces: p.id, at: p.receivedAt, dryRun: true }, actor);
    Object.assign(p, { ...fresh, id: p.id, no: p.no, recordedBy: p.recordedBy });
  } else if (p.status === "POSTED") {
    if (!fin) throw new DomainError("تعديل السند المرحّل للمالية");
    if (input.notes !== undefined) p.notes = input.notes;
    if (input.ref !== undefined) {
      if (p.method === "CHEQUE" && !input.ref) throw new DomainError("أدخل رقم الشيك");
      p.ref = input.ref;
    }
    if (input.repId !== undefined) {
      const rep = byId(S.reps, input.repId);
      p.repId = rep?.id || null;
      p.repName = rep?.name || "";
    }
    if (input.attachment !== undefined) p.attachment = input.attachment;
  } else throw new DomainError("السند مغلق — لا يُعدّل");
  audit(actor, "RECEIPT_EDIT", "Payment", p.id, before, { notes: p.notes, ref: p.ref, repId: p.repId, attachment: p.attachment?.name || null, amount: p.amount });
  touch();
  return p;
}

/* ─── الإيجار ─── */
const BASIS_DAYS = { DAILY: 1, WEEKLY: 7, MONTHLY: 30 };
const BASIS_LABEL = { DAILY: "يومي", WEEKLY: "أسبوعي", MONTHLY: "شهري" };
const BASIS_UNIT = { DAILY: "يوم", WEEKLY: "أسبوع", MONTHLY: "شهر" };
const rateFor = (p, basis) => (basis === "DAILY" ? p.rentD : basis === "WEEKLY" ? p.rentW : p.rentM);

function rentalEstimate(lines, periods, discount, rate) {
  const lineTotals = lines.map((l) => l.qty * l.rate * periods);
  const gross = lineTotals.reduce((a, b) => a + b, 0);
  const disc = Math.max(0, Math.round(discount || 0));
  const taxable = gross - disc;
  const vat = vatOf(taxable, rate);
  return { lineTotals, gross, disc, taxable, vat, total: taxable + vat };
}

function createRental(input, actor) {
  const dup = idem(input.idemKey);
  if (dup) return { ...dup, duplicate: true };
  const at = input.at || Date.now();
  assertOpenPeriod(at);
  const cust = byId(S.customers, input.customerId);
  if (!cust) throw new DomainError("اختر العميل");
  if (!input.projectId) throw new DomainError("اختر المشروع");
  assertProject(cust.id, input.projectId);
  assertCanTransact(cust.id, "CREDIT");
  assertWhUse(input.wh, "rental", actor);
  if (!input.lines?.length) throw new DomainError("أضف صنفًا واحدًا على الأقل");
  const periods = Math.round(input.periods);
  if (!(periods > 0)) throw new DomainError("المدة يجب أن تكون أكبر من صفر");
  const need = {};
  const lines = input.lines.map((l) => {
    const p = byId(S.products, l.pid);
    if (!Number.isInteger(l.qty) || l.qty <= 0) throw new DomainError("الكمية غير صالحة");
    need[p.id] = (need[p.id] || 0) + l.qty;
    return { pid: p.id, sku: p.sku, name: p.name, len: p.len, qty: l.qty, rate: l.rate ?? rateFor(p, input.basis), delivered: 0, returned: 0, billedThrough: null };
  });
  for (const pid in need) {
    const avail = bal(pid, input.wh).AVAILABLE;
    if (need[pid] > avail) throw new DomainError(`الكمية غير متوفرة: ${byId(S.products, pid).name} — المتاح ${avail}`);
  }
  const rate = S.settings.vatRate;
  const est = rentalEstimate(lines, periods, input.discount, rate);
  const startDay = dayNo(input.start || at);
  const r = {
    id: uid("rent"),
    no: nextNo("R", at),
    at,
    sellerId: input.sellerId || actor.id,
    repId: input.repId || cust.repId || null,
    customerId: cust.id,
    projectId: input.projectId,
    wh: input.wh,
    mode: input.mode || "FIXED",
    basis: input.basis,
    periods,
    startDay,
    endDay: startDay + periods * BASIS_DAYS[input.basis],
    rate,
    discount: est.disc,
    est,
    lines,
    deposit: Math.round(input.deposit || 0),
    status: "RESERVED",
    notes: input.notes || "",
    location: input.location || "",
  };
  S.rentals.push(r);
  for (const l of lines) move({ type: "RESERVE", pid: l.pid, wh: r.wh, qty: l.qty, from: "AVAILABLE", to: "RESERVED", at, rentalId: r.id, customerId: r.customerId, projectId: r.projectId, by: actor.id });
  let invoice = null;
  if (r.mode === "FIXED") {
    // المدة المتفق عليها تُفوتر عند العقد؛ ما يزيد عنها يُفوتر لاحقًا
    invoice = createInvoice({
      kind: "RENTAL",
      refId: r.id,
      customerId: r.customerId,
      projectId: r.projectId,
      sellerId: r.sellerId,
      at,
      due: at + (input.dueDays ?? 7) * DAY,
      gross: est.gross,
      disc: est.disc,
      taxable: est.taxable,
      rate,
      periodFrom: dayStart(r.startDay),
      periodTo: dayStart(r.endDay),
      items: lines.map((l, i) => ({ desc: `إيجار ${l.name} × ${l.qty} لمدة ${periods} ${BASIS_UNIT[r.basis]}`, qty: l.qty, price: l.rate * periods, disc: 0, net: est.lineTotals[i] })),
      actor,
    });
    lines.forEach((l) => (l.billedThrough = r.endDay));
  }
  audit(actor, "RENTAL_CREATE", "Rental", r.id, null, { no: r.no, estimate: est.total, mode: r.mode }, at);
  const result = { rental: r, invoice };
  remember(input.idemKey, result);
  touch();
  return result;
}

/** أيام وحدة التسعير للبند: بند الإضافة بسعر مختلف له أساسه (يومي/أسبوعي/شهري)، وغيره يتبع العقد */
const lineDays = (r, l) => BASIS_DAYS[l.basis || r.basis];

/** CR-015 / BR-055 — إضافة كمية على عقد قائم لنفس المشروع.
 *  بند مستقل دائمًا (بنفس سعر العقد أو بسعر وأساس مختلفين) يُفوتر من يوم تسليمه قطعة × يوم،
 *  حتى لا تضيع أيام القطع الإضافية في عقد محدد المدة فُوترت مدته الأصلية مقدمًا. */
function addToRental(rentalId, input, actor) {
  const dup = idem(input.idemKey);
  if (dup) return { ...dup, duplicate: true };
  const r = byId(S.rentals, rentalId);
  if (!r) throw new DomainError("العقد غير موجود");
  if (!can(actor, "rentals.create") || !canSeeRental(actor, r)) throw new DomainError("لا تملك صلاحية الإضافة على هذا العقد");
  if (["CLOSED", "CANCELLED"].includes(r.status)) throw new DomainError("العقد مغلق — افتح عقدًا جديدًا");
  const at = input.at || Date.now();
  assertOpenPeriod(at);
  assertCanTransact(r.customerId, "CREDIT");
  const p = byId(S.products, input.pid);
  if (!p) throw new DomainError("اختر الصنف");
  const qty = input.qty;
  if (!Number.isInteger(qty) || qty <= 0) throw new DomainError("الكمية غير صالحة");
  const avail = bal(p.id, r.wh).AVAILABLE;
  if (qty > avail) throw new DomainError(`الكمية غير متوفرة: ${p.name} — المتاح ${avail}`);
  const custom = input.pricing === "CUSTOM";
  let basis = r.basis,
    rate;
  if (custom) {
    basis = input.basis;
    if (!BASIS_DAYS[basis]) throw new DomainError("اختر أساس السعر (يومي/أسبوعي/شهري)");
    rate = Math.round(input.rate);
    if (!(rate > 0)) throw new DomainError("أدخل سعر الإضافة");
  } else rate = r.lines.find((l) => l.pid === p.id && !l.addition)?.rate ?? rateFor(p, r.basis);
  const days = input.days ? Math.round(input.days) : null;
  if (days !== null && !(days > 0)) throw new DomainError("مدة الإضافة غير صالحة");
  const startDay = dayNo(at);
  const line = { pid: p.id, sku: p.sku, name: p.name, len: p.len, qty, rate, delivered: 0, returned: 0, billedThrough: null, addition: { at, by: actor.id, pricing: custom ? "CUSTOM" : "SAME", startDay, endDay: days ? startDay + days : null } };
  if (custom) line.basis = basis;
  r.lines.push(line);
  const idx = r.lines.length - 1;
  move({ type: "RESERVE", pid: p.id, wh: r.wh, qty, from: "AVAILABLE", to: "RESERVED", at, rentalId: r.id, lineIdx: idx, customerId: r.customerId, projectId: r.projectId, by: actor.id });
  r.status = rentalStatusCalc(r);
  audit(actor, "RENTAL_ADD", "Rental", r.id, null, { no: r.no, item: p.name, qty, rate, basis, pricing: line.addition.pricing, days }, at);
  const result = { rental: r, line, idx };
  remember(input.idemKey, result);
  touch();
  return result;
}

/** BR-055 — توزيع المرتجع على بنود الصنف نفسه: الإضافات أولًا (الأقرب انتهاءً ثم الأحدث)، والبند الأصلي أخيرًا */
function suggestReturnSplit(r, pid, qty) {
  const order = r.lines
    .map((l, idx) => ({ l, idx, onSite: l.delivered - l.returned }))
    .filter((x) => x.l.pid === pid && x.onSite > 0)
    .sort((a, b) => (a.l.addition ? 0 : 1) - (b.l.addition ? 0 : 1) || (a.l.addition?.endDay ?? Infinity) - (b.l.addition?.endDay ?? Infinity) || b.idx - a.idx);
  const total = order.reduce((s, x) => s + x.onSite, 0);
  if (qty > total) throw new DomainError(`المرتجع أكبر من الموجود لدى العميل من هذا الصنف (${total})`);
  const out = [];
  let left = qty;
  for (const x of order) {
    if (left <= 0) break;
    const take = Math.min(left, x.onSite);
    out.push({ idx: x.idx, qty: take });
    left -= take;
  }
  return out;
}

/** أحداث العهدة لبند: تسليم (+) ورد (−) بأيام الرياض */
function lineEvents(rentalId, idx) {
  return S.movements
    .filter((m) => m.rentalId === rentalId && m.lineIdx === idx && (m.type === "RENTAL_OUT" || m.type === "RENTAL_RETURN"))
    // عرف المؤسسة: الأيام تُحسب شاملة يوم التسليم ويوم الرد (كشف 01/02 ← 30/05 = 119 يومًا)
    // لذلك يخرج المرتجع من العدّ في اليوم التالي لرده
    .map((m) => ({ day: dayNo(m.at) + (m.type === "RENTAL_RETURN" ? 1 : 0), delta: m.type === "RENTAL_OUT" ? m.qty : -m.qty }));
}
function pieceDays(events, fromDay, toDay) {
  if (toDay <= fromDay) return 0;
  const ev = [...events].sort((a, b) => a.day - b.day);
  let total = 0,
    onSite = 0,
    cursor = fromDay;
  for (const e of ev) {
    if (e.day <= fromDay) {
      onSite += e.delta;
      continue;
    }
    if (e.day >= toDay) break;
    total += onSite * (e.day - cursor);
    cursor = e.day;
    onSite += e.delta;
  }
  return Math.max(0, total + onSite * (toDay - cursor));
}
/** القيمة المستحقة غير المفوترة حتى يوم معيّن (حصري) */
function rentalUnbilled(r, untilDay = dayNo(Date.now()) + 1) {
  let gross = 0;
  const parts = r.lines.map((l, i) => {
    const ev = lineEvents(r.id, i);
    if (!ev.length) return { pd: 0, amount: 0 };
    const firstDay = Math.min(...ev.map((e) => e.day));
    const from = l.billedThrough ?? firstDay;
    const pd = pieceDays(ev, from, untilDay);
    const amount = Math.round((pd * l.rate) / lineDays(r, l));
    gross += amount;
    return { pd, amount, from };
  });
  return { gross, parts };
}
/** قيمة الإيجار المستحقة فعليًا منذ البداية حتى اليوم (للعرض في البروفايل) */
function rentalAccruedToDate(r) {
  const today = dayNo(Date.now()) + 1;
  let gross = 0;
  r.lines.forEach((l, i) => {
    const ev = lineEvents(r.id, i);
    if (!ev.length) return;
    const first = Math.min(...ev.map((e) => e.day));
    gross += Math.round((pieceDays(ev, first, today) * l.rate) / lineDays(r, l));
  });
  return gross;
}
function rentalInvoiced(r) {
  return S.invoices.filter((i) => i.refId === r.id && i.status !== "CANCELLED").reduce((a, i) => a + i.total, 0);
}
function rentalStatusCalc(r) {
  if (r.status === "CANCELLED" || r.status === "CLOSED") return r.status;
  const delivered = r.lines.reduce((a, l) => a + l.delivered, 0);
  const returned = r.lines.reduce((a, l) => a + l.returned, 0);
  const ordered = r.lines.reduce((a, l) => a + l.qty, 0);
  if (!delivered) return "RESERVED";
  if (returned >= delivered && delivered >= ordered) return "RETURNED";
  if (returned > 0) return "PARTIALLY_RETURNED";
  return "ACTIVE";
}
function isRentalOverdue(r) {
  const st = rentalStatusCalc(r);
  if (st !== "ACTIVE" && st !== "PARTIALLY_RETURNED") return false;
  const today = dayNo(Date.now());
  // إضافة بمدة انتهت وما زالت قطعها بالموقع = تجاوز مدتها حتى لو لم ينتهِ العقد الأصلي
  const addLate = r.lines.some((l) => l.addition?.endDay && l.delivered - l.returned > 0 && today >= l.addition.endDay);
  return (r.mode === "FIXED" && today >= r.endDay) || addLate;
}

function deliverRental(rentalId, input, actor) {
  const dup = idem(input.idemKey);
  if (dup) return { ...dup, duplicate: true };
  const r = byId(S.rentals, rentalId);
  const at = input.at || Date.now();
  assertOpenPeriod(at);
  if (["CLOSED", "CANCELLED"].includes(r.status)) throw new DomainError("العقد مغلق — لا يمكن التسليم");
  const lines = input.lines.filter((x) => x.qty > 0);
  if (!lines.length) throw new DomainError("أدخل الكميات المسلمة");
  for (const x of lines) {
    const l = r.lines[x.idx];
    if (x.qty > l.qty - l.delivered) throw new DomainError(`الكمية أكبر من المتبقي للتسليم (${l.name}: ${l.qty - l.delivered})`);
  }
  const dn = {
    id: uid("dn"),
    no: nextNo("DN", at),
    kind: "RENTAL",
    refId: r.id,
    customerId: r.customerId,
    projectId: r.projectId,
    wh: r.wh,
    at,
    driver: input.driver || "",
    receiver: input.receiver || "",
    notes: (input.notes || "").trim(),
    repName: byId(S.reps, r.repId)?.name || "",
    lines: lines.map((x) => {
      const l = r.lines[x.idx];
      return { pid: l.pid, name: l.name, count: x.qty, meters: l.len ? Math.round(l.len * x.qty * 100) / 100 : null, price: l.rate };
    }),
    createdBy: actor.id,
  };
  S.deliveries.push(dn);
  for (const x of lines) {
    const l = r.lines[x.idx];
    l.delivered += x.qty;
    move({ type: "RENTAL_OUT", pid: l.pid, wh: r.wh, qty: x.qty, from: "RESERVED", to: "RENTED", at, rentalId: r.id, lineIdx: x.idx, dnId: dn.id, customerId: r.customerId, projectId: r.projectId, by: actor.id });
  }
  const transport = Math.round(input.transport || 0);
  if (transport < 0) throw new DomainError("أجرة النقل غير صالحة");
  if (transport > 0) dn.transportInvoiceId = feesInvoice(r, transport, `أجرة نقل — تسليم ${dn.no}`, at, actor).id;
  dn.transport = transport;
  r.status = rentalStatusCalc(r);
  audit(actor, "RENTAL_DELIVER", "Rental", r.id, null, { dn: dn.no, qty: lines.reduce((a, x) => a + x.qty, 0) }, at);
  const result = { dn };
  remember(input.idemKey, result);
  touch();
  return result;
}

/** فاتورة رسوم (نقل، صيانة/تعويض) مرتبطة بالعقد */
function feesInvoice(r, amount, desc, at, actor) {
  return createInvoice({ kind: "FEES", refId: r.id, customerId: r.customerId, projectId: r.projectId, sellerId: r.sellerId, at, due: at + 7 * DAY, gross: amount, disc: 0, taxable: amount, rate: S.settings.vatRate, items: [{ desc, qty: 1, price: amount, disc: 0, net: amount }], actor });
}

const COND_LABEL = { GOOD: "سليم", MAINTENANCE: "يحتاج صيانة", DAMAGED: "تالف", LOST: "مفقود" };
const COND_STATE = { GOOD: "AVAILABLE", MAINTENANCE: "MAINTENANCE", DAMAGED: "DAMAGED", LOST: "LOST" };

function returnRental(rentalId, input, actor) {
  const dup = idem(input.idemKey);
  if (dup) return { ...dup, duplicate: true };
  const r = byId(S.rentals, rentalId);
  const at = input.at || Date.now();
  assertOpenPeriod(at);
  const lines = input.lines.filter((x) => x.qty > 0);
  if (!lines.length) throw new DomainError("أدخل الكميات المرتجعة");
  const perLine = {};
  for (const x of lines) perLine[x.idx] = (perLine[x.idx] || 0) + x.qty;
  for (const idx in perLine) {
    const l = r.lines[idx];
    const onSite = l.delivered - l.returned;
    if (perLine[idx] > onSite) throw new DomainError(`المرتجع أكبر من الموجود لدى العميل (${l.name}: ${onSite})`);
  }
  const fee = Math.round(input.fee || 0);
  if (fee < 0) throw new DomainError("مبلغ الصيانة غير صالح");
  const rn = {
    id: uid("rn"),
    no: nextNo("RN", at),
    rentalId: r.id,
    customerId: r.customerId,
    projectId: r.projectId,
    wh: r.wh,
    at,
    driver: input.driver || "",
    counter: input.counter || actor.name,
    gate: input.gate || "",
    fee,
    lines: lines.map((x) => ({ idx: x.idx, pid: r.lines[x.idx].pid, name: r.lines[x.idx].name, qty: x.qty, cond: x.cond || "GOOD", add: !!r.lines[x.idx].addition })),
    createdBy: actor.id,
    notes: input.notes || "",
  };
  S.returns.push(rn);
  for (const x of rn.lines) {
    const l = r.lines[x.idx];
    l.returned += x.qty;
    move({ type: "RENTAL_RETURN", pid: l.pid, wh: r.wh, qty: x.qty, from: "RENTED", to: COND_STATE[x.cond], at, rentalId: r.id, lineIdx: x.idx, rnId: rn.id, customerId: r.customerId, projectId: r.projectId, by: actor.id, cond: x.cond });
  }
  let feeInvoice = null;
  if (fee > 0) {
    feeInvoice = feesInvoice(r, fee, `مبلغ صيانة/تعويض — كشف دخول ${rn.no}`, at, actor);
    rn.feeInvoiceId = feeInvoice.id;
  }
  const transport = Math.round(input.transport || 0);
  if (transport < 0) throw new DomainError("أجرة النقل غير صالحة");
  if (transport > 0) rn.transportInvoiceId = feesInvoice(r, transport, `أجرة نقل — مرتجع ${rn.no}`, at, actor).id;
  rn.transport = transport;
  // عند اكتمال الرد يُلغى حجز ما لم يُسلَّم
  r.status = rentalStatusCalc(r);
  audit(actor, "RENTAL_RETURN", "Rental", r.id, null, { rn: rn.no, qty: rn.lines.reduce((a, x) => a + x.qty, 0), fee }, at);
  // BR-055: إن عدّل الموظف التوزيع المقترح يُسجّل باسمه
  if (input.suggested) {
    const pids = new Set(Object.keys(input.suggested).map((k) => r.lines[k]?.pid));
    const actual = {};
    for (const x of rn.lines) if (pids.has(x.pid)) actual[x.idx] = (actual[x.idx] || 0) + x.qty;
    const keys = new Set([...Object.keys(input.suggested), ...Object.keys(actual)]);
    if ([...keys].some((k) => (input.suggested[k] || 0) !== (actual[k] || 0))) {
      rn.splitOverride = true;
      audit(actor, "RETURN_SPLIT_OVERRIDE", "Rental", r.id, input.suggested, actual, at);
    }
  }
  const result = { rn, feeInvoice };
  remember(input.idemKey, result);
  touch();
  return result;
}

/** فوترة الإيجار حتى اليوم: قطعة × يوم الفعلية منذ آخر فوترة */
function billRental(rentalId, actor, untilDay, at, opts = {}) {
  const r = byId(S.rentals, rentalId);
  at = at || Date.now();
  assertOpenPeriod(at);
  untilDay = untilDay ?? dayNo(at) + 1;
  const ub = rentalUnbilled(r, untilDay);
  if (ub.gross <= 0) throw new DomainError("لا توجد قيمة غير مفوترة حتى اليوم");
  const from = Math.min(...ub.parts.filter((p) => p.amount > 0).map((p) => p.from));
  const inv = createInvoice({
    kind: "RENTAL",
    refId: r.id,
    customerId: r.customerId,
    projectId: r.projectId,
    sellerId: r.sellerId,
    at,
    due: at + 7 * DAY,
    gross: ub.gross,
    disc: 0,
    taxable: ub.gross,
    rate: S.settings.vatRate,
    periodFrom: dayStart(from),
    periodTo: dayStart(untilDay),
    items: r.lines
      .map((l, i) => ({ l, p: ub.parts[i] }))
      .filter((x) => x.p.amount > 0)
      .map(({ l, p }) => ({ desc: `إيجار ${l.name}: ${p.pd} قطعة×يوم`, qty: p.pd, price: Math.round(l.rate / lineDays(r, l)), disc: 0, net: p.amount })),
    actor,
  });
  r.lines.forEach((l, i) => {
    if (ub.parts[i].pd > 0 || l.billedThrough) l.billedThrough = Math.max(l.billedThrough || 0, untilDay);
  });
  audit(actor, "RENTAL_BILL", "Rental", r.id, null, { invoice: inv.no, total: inv.total }, at);
  VER++;
  if (!opts.noAdvance) applyAdvances(r.customerId, r.projectId, actor, at);
  touch();
  return inv;
}

function rentalDeposit(rentalId, input, actor) {
  const r = byId(S.rentals, rentalId);
  const at = input.at || Date.now();
  assertOpenPeriod(at);
  const amount = Math.round(input.amount);
  if (!(amount > 0)) throw new DomainError("المبلغ غير صالح");
  const held = depositHeld(r.id);
  if (input.kind !== "RECEIVED" && amount > held) throw new DomainError("المبلغ أكبر من التأمين المحتفظ به");
  if (input.kind === "REFUNDED") assertCash(input.accountId, amount);
  const d = { id: uid("dep"), rentalId, kind: input.kind, amount, accountId: input.accountId, at, by: actor.id, pvNo: input.kind === "REFUNDED" ? nextNo("PV", at) : null };
  S.deposits.push(d);
  audit(actor, "DEPOSIT_" + input.kind, "Rental", r.id, null, { amount }, at);
  touch();
  return d;
}
function depositHeld(rentalId) {
  return S.deposits.filter((d) => d.rentalId === rentalId).reduce((a, d) => a + (d.kind === "RECEIVED" ? d.amount : -d.amount), 0);
}

/* ─── المصروفات والموافقات ─── */
function createExpense(input, actor) {
  const dup = idem(input.idemKey);
  if (dup) return { ...dup, duplicate: true };
  const at = input.at || Date.now();
  assertOpenPeriod(at);
  const amount = Math.round(input.amount);
  if (!(amount > 0)) throw new DomainError("المبلغ يجب أن يكون أكبر من صفر");
  if (!input.accountId) throw new DomainError("اختر الحساب");
  if (input.method === "CHEQUE" && !(input.chequeNo || "").trim()) throw new DomainError("أدخل رقم الشيك");
  if (!input.cat) throw new DomainError("اختر نوع المصروف");
  const needs = amount >= S.settings.expenseThreshold;
  if (!needs) assertCash(input.accountId, amount);
  const e = {
    id: uid("exp"),
    no: nextNo("EX", at),
    at,
    cat: input.cat,
    amount,
    accountId: input.accountId,
    projectId: input.projectId || null,
    desc: input.desc || "",
    payee: (input.payee || "").trim(),
    method: input.method || (byId(S.accounts, input.accountId)?.type === "CASH" ? "CASH" : "TRANSFER"),
    chequeNo: (input.chequeNo || "").trim(),
    attachment: input.attachment || null,
    status: needs ? "PENDING" : "APPROVED",
    requestedBy: actor.id,
    reviewedBy: needs ? null : actor.id,
    reviewedAt: needs ? null : at,
    postedAt: needs ? null : at,
    pvNo: needs ? null : nextNo("PV", at),
    reason: needs ? "" : "اعتماد تلقائي (أقل من حد الاعتماد)",
  };
  S.expenses.push(e);
  if (needs) S.approvals.push({ id: uid("ap"), type: "EXPENSE", entity: "Expense", entityId: e.id, status: "PENDING", at, requestedBy: actor.id, amount, summary: `مصروف ${e.cat} بمبلغ ${(amount / 100).toLocaleString("en-US")} ر.س` });
  audit(actor, "EXPENSE_CREATE", "Expense", e.id, null, { no: e.no, amount, status: e.status }, at);
  const result = { expense: e };
  remember(input.idemKey, result);
  touch();
  return result;
}

// تعديل بيانات سند استلام المواد وكشف الدخول على الورقة نفسها (CR-016): المستلم/السائق/العدد/البوابة/الملاحظات.
// الكميات لا تُعدّل هنا لأنها حرّكت المخزون والفوترة — تصحيحها بكشف دخول أو تسليم جديد.
const DOC_EDITORS = ["OWNER", "FINANCE", "WAREHOUSE"];
const DOC_FIELDS = { dn: ["receiver", "driver", "notes"], rn: ["counter", "gate", "driver", "notes"] };
const canEditDoc = (u, d) => DOC_EDITORS.includes(u.role) || d.createdBy === u.id;
function updateDocInfo(kind, id, input, actor) {
  const d = byId(kind === "dn" ? S.deliveries : S.returns, id);
  if (!d || !DOC_FIELDS[kind]) throw new DomainError("السند غير موجود");
  if (!canEditDoc(actor, d)) throw new DomainError("تعديل السند لمنشئه أو المالية أو المستودع");
  const before = {},
    after = {};
  for (const k of DOC_FIELDS[kind]) {
    if (input[k] === undefined) continue;
    const v = String(input[k] || "").trim();
    if (v.length > 300) throw new DomainError("النص طويل جدًا");
    before[k] = d[k] || "";
    d[k] = v;
    after[k] = v;
  }
  audit(actor, kind === "dn" ? "DN_EDIT" : "RN_EDIT", kind === "dn" ? "Delivery" : "Return", d.id, before, after);
  touch();
  return d;
}

/* تصحيح كميات سند الاستلام (الإيجار) وكشف الدخول على الورقة نفسها — موافقة خالد 2026-12-08 («2 ايوا»).
   المخزون: حركة تصحيح بتاريخ السند الأصلي (corr) فيتصحّح الرصيد وأيام الإيجار من يوم السند.
   الإيجار: غير المفوتر يتصحّح وحده؛ وما فُوتر بعد تاريخ السند تُلغى فاتورته بإشعار دائن ويُعاد فوترته بالكميات الصحيحة،
   وتنتقل دفعاتها للفاتورة الجديدة. */
function docLineIdx(kind, d) {
  if (kind === "rn") return d.lines.map((l) => l.idx);
  const orig = S.movements.filter((m) => m.dnId === d.id && m.type === "RENTAL_OUT" && !m.corr);
  return d.lines.map((_, i) => orig[i]?.lineIdx);
}
function correctDocQty(kind, id, changes, actor) {
  const d = byId(kind === "dn" ? S.deliveries : S.returns, id);
  if (!d) throw new DomainError("السند غير موجود");
  if (!canEditDoc(actor, d)) throw new DomainError("تعديل السند لمنشئه أو المالية أو المستودع");
  if (kind === "dn" && d.kind !== "RENTAL") throw new DomainError("كميات البيع مرتبطة بفاتورة ضريبية — تُصحَّح بإلغاء البيع أو بمرتجع");
  const r = byId(S.rentals, kind === "dn" ? d.refId : d.rentalId);
  if (["CLOSED", "CANCELLED"].includes(r.status)) throw new DomainError("العقد مغلق — لا تُعدّل كمياته");
  const at = Date.now();
  assertOpenPeriod(d.at);
  assertOpenPeriod(at);
  const idxs = docLineIdx(kind, d);
  const plan = [];
  for (const [k, ch] of Object.entries(changes || {})) {
    const i = +k,
      dl = d.lines[i];
    if (!dl || idxs[i] == null) throw new DomainError("سطر غير موجود في السند");
    const oldQ = kind === "dn" ? dl.count : dl.qty;
    const q = ch.qty === undefined ? oldQ : Number(ch.qty);
    if (!Number.isInteger(q) || q < 0) throw new DomainError(`الكمية غير صالحة (${dl.name})`);
    const cond = kind === "rn" ? ch.cond || dl.cond : null;
    if (cond && !COND_STATE[cond]) throw new DomainError("حالة غير صالحة");
    if (q === oldQ && cond === (kind === "rn" ? dl.cond : null)) continue;
    plan.push({ i, dl, li: idxs[i], oldQ, q, cond, delta: q - oldQ });
  }
  if (!plan.length) return { changed: 0 };
  // تحقق الحدود قبل أي تغيير
  const byLine = {};
  for (const x of plan) byLine[x.li] = (byLine[x.li] || 0) + x.delta;
  for (const [li, delta] of Object.entries(byLine)) {
    const l = r.lines[li];
    if (kind === "dn") {
      if (l.delivered + delta > l.qty) throw new DomainError(`المسلَّم أكبر من كمية العقد (${l.name}: ${l.qty}) — أضف الكمية على العقد أولًا`);
      if (l.delivered + delta < l.returned) throw new DomainError(`رجع من ${l.name} ${l.returned} — لا يقل المسلَّم عن المرتجع`);
    } else {
      if (l.returned + delta > l.delivered) throw new DomainError(`المرتجع أكبر من المسلَّم (${l.name}: ${l.delivered})`);
      if (l.returned + delta < 0) throw new DomainError("كمية غير صالحة");
    }
  }
  const mark = S.movements.length;
  for (const x of plan) {
    const l = r.lines[x.li];
    const base = { pid: l.pid, wh: r.wh, at: d.at, rentalId: r.id, lineIdx: x.li, customerId: r.customerId, projectId: r.projectId, by: actor.id, corr: true };
    if (kind === "dn") move({ ...base, type: "RENTAL_OUT", qty: x.delta, from: "RESERVED", to: "RENTED", dnId: d.id });
    else {
      move({ ...base, type: "RENTAL_RETURN", qty: -x.oldQ, from: "RENTED", to: COND_STATE[x.dl.cond], rnId: d.id, cond: x.dl.cond });
      if (x.q) move({ ...base, type: "RENTAL_RETURN", qty: x.q, from: "RENTED", to: COND_STATE[x.cond], rnId: d.id, cond: x.cond });
    }
  }
  // لا يصير الموجود لدى العميل سالبًا في أي يوم (مثلًا تقليل تسليم سبقه مرتجع)
  for (const li of Object.keys(byLine)) {
    let onSite = 0;
    for (const e of lineEvents(r.id, +li).sort((a, b) => a.day - b.day || b.delta - a.delta)) {
      onSite += e.delta;
      if (onSite < 0) {
        S.movements.length = mark;
        VER++;
        throw new DomainError(`التعديل يجعل ${r.lines[li].name} بالسالب لدى العميل في تاريخ لاحق — صحّح كشف الدخول أولًا`);
      }
    }
  }
  // ولا يصير رصيد المخزون سالبًا (مثلًا تقليل مرتجع سليم أُعيد تأجيره)
  VER++;
  for (const x of plan) {
    const b = bal(r.lines[x.li].pid, r.wh);
    const neg = Object.entries(b).find(([, v]) => v < 0);
    if (neg) {
      S.movements.length = mark;
      VER++;
      throw new DomainError(`التعديل يجعل رصيد ${r.lines[x.li].name} بالسالب في المستودع — الكمية خرجت مرة أخرى`);
    }
  }
  // إعادة فوترة الإيجار المفوتر بعد تاريخ السند
  let rebill = null;
  try {
    rebill = rebillRentalFrom(r, dayNo(d.at), actor, at, `تصحيح كميات ${d.no}`);
  } catch (e) {
    S.movements.length = mark;
    VER++;
    throw e;
  }
  const before = plan.map((x) => ({ line: x.dl.name, qty: x.oldQ, cond: x.dl.cond }));
  for (const x of plan) {
    const l = r.lines[x.li];
    if (kind === "dn") {
      l.delivered += x.delta;
      x.dl.count = x.q;
      if (x.dl.meters != null && l.len) x.dl.meters = Math.round(l.len * x.q * 100) / 100;
    } else {
      l.returned += x.delta;
      x.dl.qty = x.q;
      x.dl.cond = x.cond;
    }
  }
  r.status = rentalStatusCalc(r);
  audit(actor, kind === "dn" ? "DN_QTY_CORRECT" : "RN_QTY_CORRECT", kind === "dn" ? "Delivery" : "Return", d.id, before, { lines: plan.map((x) => ({ line: x.dl.name, qty: x.q, cond: x.cond })), cancelled: rebill?.cancelled.map((i) => i.no) || [], invoice: rebill?.invoice?.no || null }, at);
  touch();
  return { changed: plan.length, rebill };
}
/** تُلغى فواتير الإيجار التي تغطي ما بعد يوم معيّن وتُعاد بالكميات الحالية، وتنتقل دفعاتها للفاتورة الجديدة */
function rebillRentalFrom(r, fromDay, actor, at, reason) {
  const affected = S.invoices.filter((i) => i.refId === r.id && i.kind === "RENTAL" && i.status !== "CANCELLED" && i.periodTo && dayNo(i.periodTo) > fromDay);
  if (!affected.length) return null;
  const start = Math.min(...affected.map((i) => dayNo(i.periodFrom)));
  const until = Math.max(...affected.map((i) => dayNo(i.periodTo)));
  const paid = affected.reduce((a, i) => a + invPaid(i), 0);
  const saved = r.lines.map((l) => l.billedThrough);
  r.lines.forEach((l) => {
    if (l.billedThrough != null && l.billedThrough > start) l.billedThrough = start;
  });
  const ub = rentalUnbilled(r, until);
  const newTotal = ub.gross + Math.round((ub.gross * S.settings.vatRate) / 100);
  if (paid > newTotal) {
    r.lines.forEach((l, i) => (l.billedThrough = saved[i]));
    throw new DomainError(`المدفوع على فواتير الإيجار (${(paid / 100).toFixed(2)}) أكبر من الإيجار بعد التصحيح (${(newTotal / 100).toFixed(2)}) — راجع المالية لرد الفرق أولًا`);
  }
  for (const inv of affected) {
    inv.status = "CANCELLED";
    inv.cancelledAt = at;
    const cn = createCreditNote(inv, reason, actor, at);
    inv.cancelNote = `أُلغيت بالإشعار الدائن ${cn.no} — ${reason} (أُعيدت فوترتها)`;
  }
  const invoice = ub.gross > 0 ? billRental(r.id, actor, until, at, { noAdvance: true }) : null;
  if (invoice) {
    invoice.notes = `بدل ${affected.map((i) => i.no).join("، ")} — ${reason}`;
    const ids = new Set(affected.map((i) => i.id));
    for (const p of S.payments)
      if (p.allocations.some((a) => ids.has(a.invoiceId))) {
        const m = new Map();
        for (const a of p.allocations) {
          const invoiceId = ids.has(a.invoiceId) ? invoice.id : a.invoiceId;
          const k = invoiceId + (a.adv ? "|adv" : "");
          const x = m.get(k) || { ...a, invoiceId, amount: 0 };
          x.amount += a.amount;
          m.set(k, x);
        }
        p.allocations = [...m.values()];
      }
    VER++;
    applyAdvances(r.customerId, r.projectId, actor, at);
  }
  return { cancelled: affected, invoice };
}

// تعديل سند الصرف من داخل السند نفسه (CR-016): المعلّق يُعدّل بالكامل، والمرحّل بيانه فقط
function updateExpense(id, input, actor) {
  const e = byId(S.expenses, id);
  if (!e) throw new DomainError("السند غير موجود");
  const fin = ["OWNER", "FINANCE"].includes(actor.role);
  const before = { amount: e.amount, cat: e.cat, accountId: e.accountId, method: e.method, chequeNo: e.chequeNo, payee: e.payee, desc: e.desc, projectId: e.projectId };
  const txt = (v) => (v === undefined ? undefined : String(v).trim());
  if (e.status === "PENDING") {
    if (!fin && e.requestedBy !== actor.id) throw new DomainError("السند لموظف آخر");
    const amount = input.amount === undefined ? e.amount : Math.round(input.amount);
    if (!(amount > 0)) throw new DomainError("المبلغ يجب أن يكون أكبر من صفر");
    const method = input.method || e.method;
    const chequeNo = txt(input.chequeNo) ?? e.chequeNo;
    if (method === "CHEQUE" && !chequeNo) throw new DomainError("أدخل رقم الشيك");
    if (input.accountId && !byId(S.accounts, input.accountId)) throw new DomainError("اختر الحساب");
    Object.assign(e, { amount, method, chequeNo: method === "CHEQUE" ? chequeNo : "", cat: input.cat || e.cat, accountId: input.accountId || e.accountId });
    const ap = S.approvals.find((a) => a.type === "EXPENSE" && a.entityId === e.id && a.status === "PENDING");
    if (ap) Object.assign(ap, { amount, summary: `مصروف ${e.cat} بمبلغ ${(amount / 100).toLocaleString("en-US")} ر.س` });
  } else if (e.status === "APPROVED") {
    if (!fin) throw new DomainError("تعديل السند المرحّل للمالية");
    if (input.amount !== undefined && Math.round(input.amount) !== e.amount) throw new DomainError("المبلغ لا يتغير بعد الترحيل — ألغِ السند بقيد عكسي إن لزم");
    if (input.chequeNo !== undefined && e.method === "CHEQUE") {
      if (!txt(input.chequeNo)) throw new DomainError("أدخل رقم الشيك");
      e.chequeNo = txt(input.chequeNo);
    }
  } else throw new DomainError("السند مرفوض — لا يُعدّل");
  if (input.payee !== undefined) e.payee = txt(input.payee);
  if (input.desc !== undefined) e.desc = input.desc || "";
  if (input.projectId !== undefined) e.projectId = input.projectId || null;
  if (input.attachment !== undefined) e.attachment = input.attachment;
  audit(actor, "EXPENSE_EDIT", "Expense", e.id, before, { amount: e.amount, cat: e.cat, accountId: e.accountId, method: e.method, chequeNo: e.chequeNo, payee: e.payee, desc: e.desc, projectId: e.projectId });
  touch();
  return e;
}

function decideApproval(apId, decision, reason, actor, at) {
  at = at || Date.now();
  assertOpenPeriod(at);
  const ap = byId(S.approvals, apId);
  if (!ap) throw new DomainError("الطلب غير موجود");
  if (ap.status !== "PENDING") throw new DomainError("تم البت في هذا الطلب مسبقًا — لا يتكرر الأثر");
  if (decision === "REJECTED" && !reason) throw new DomainError("اكتب سبب الرفض");
  const before = { status: ap.status };
  if (ap.type === "EXPENSE") {
    const e = byId(S.expenses, ap.entityId);
    if (e.status !== "PENDING") throw new DomainError("تم البت في المصروف مسبقًا");
    if (decision === "APPROVED") assertCash(e.accountId, e.amount);
    e.status = decision;
    e.reviewedBy = actor.id;
    e.reviewedAt = at;
    e.reason = reason || "";
    if (decision === "APPROVED") {
      e.postedAt = at;
      e.pvNo = nextNo("PV", at);
    }
  } else if (ap.type === "JOURNAL") {
    decideJournal(ap, decision, actor, at);
  } else if (ap.type === "SALE_DISCOUNT") {
    const s = byId(S.sales, ap.entityId);
    if (decision === "APPROVED") {
      const pp = s.pendingPayment;
      confirmSale(s, actor, { paidNow: pp?.amount || 0, accountId: pp?.accountId, method: pp?.method, at });
    } else {
      s.status = "CANCELLED";
      s.cancelReason = reason;
    }
  }
  ap.status = decision;
  ap.decidedBy = actor.id;
  ap.decidedAt = at;
  ap.reason = reason || "";
  audit(actor, "APPROVAL_" + decision, ap.entity, ap.entityId, before, { status: decision, reason }, at);
  touch();
  return ap;
}

/* ─── العملاء والمشاريع ─── */
function addCustomer(input, actor) {
  const type = input.type;
  if (!input.name?.trim()) throw new DomainError("اسم العميل مطلوب");
  const mobile = normalizeMobile(input.mobile);
  if (!/^05\d{8}$/.test(mobile)) throw new DomainError("رقم الجوال غير صحيح (05XXXXXXXX)");
  const c = {
    id: uid("cus"),
    code: nextCode("C"),
    type,
    name: input.name.trim(),
    tradeName: type === "COMPANY" ? input.tradeName?.trim() || null : null,
    nationalId: type === "INDIVIDUAL" ? normalizeId(input.nationalId) : null,
    iqama: type === "INDIVIDUAL" ? normalizeId(input.iqama) : null,
    cr: type === "COMPANY" ? normalizeId(input.cr) : null,
    vat: type === "COMPANY" ? normalizeId(input.vat) : null,
    // CR-013: العنوان الوطني للمنشأة (شرط الفاتورة الضريبية)؛ يمكن إكماله لاحقًا وتبقى فواتيرها معلّقة حتى ذلك
    nationalAddress: type === "COMPANY" && input.building ? { building: toLatin(input.building).replace(/\D/g, ""), street: (input.street || "").trim(), district: (input.district || "").trim(), postal: toLatin(input.postal || "").replace(/\D/g, ""), extra: toLatin(input.extra || "").replace(/\D/g, "") } : null,
    mobile,
    city: input.city || "المدينة المنورة",
    address: input.address || "",
    fileNo: input.fileNo || "",
    ...guarantorFields(input),
    repId: input.repId || actor.repId || null,
    createdBy: actor.id,
    at: input.at || Date.now(),
  };
  if (type === "INDIVIDUAL" && !c.nationalId && !c.iqama) throw new DomainError("أدخل رقم الهوية الوطنية أو الإقامة");
  if (type === "COMPANY" && !c.cr) throw new DomainError("أدخل رقم السجل التجاري");
  if (c.nationalAddress && !/^\d{4}$/.test(c.nationalAddress.building)) throw new DomainError("رقم المبنى في العنوان الوطني 4 أرقام");
  if (c.nationalAddress && c.nationalAddress.postal && !/^\d{5}$/.test(c.nationalAddress.postal)) throw new DomainError("الرمز البريدي 5 أرقام");
  const dupKey = S.customers.find((x) => (c.nationalId && x.nationalId === c.nationalId) || (c.iqama && x.iqama === c.iqama) || (c.cr && x.cr === c.cr));
  if (dupKey) throw new DomainError(`يوجد عميل مسجل بنفس رقم التعريف: ${dupKey.code}`);
  S.customers.push(c);
  audit(actor, "CUSTOMER_CREATE", "Customer", c.id, null, { code: c.code, name: c.name }, c.at);
  if (input.projectName) addProject({ customerId: c.id, name: input.projectName, location: input.projectLocation, at: c.at }, actor, true);
  touch();
  return c;
}
function addProject(input, actor, silent) {
  if (!input.name?.trim()) throw new DomainError("اسم المشروع مطلوب");
  const p = { id: uid("prj"), code: nextCode("P"), customerId: input.customerId, name: input.name.trim(), location: input.location || "", details: input.details || "", at: input.at || Date.now() };
  S.projects.push(p);
  audit(actor, "PROJECT_CREATE", "Project", p.id, null, { code: p.code, name: p.name }, p.at);
  if (!silent) touch();
  return p;
}

/* ─── CR-016 (BR-059): تعديل كرت العميل والمشروع من المالية/المالك — كل تعديل في سجل التدقيق قبل/بعد ─── */
const CARD_EDITORS = ["OWNER", "FINANCE"];
function updateCustomer(cid, input, actor) {
  if (!CARD_EDITORS.includes(actor.role)) throw new DomainError("تعديل كرت العميل للمالية والمالك");
  const c = byId(S.customers, cid);
  if (!c) throw new DomainError("العميل غير موجود");
  if (!input.name?.trim()) throw new DomainError("اسم العميل مطلوب");
  const mobile = normalizeMobile(input.mobile);
  if (!/^05\d{8}$/.test(mobile)) throw new DomainError("رقم الجوال غير صحيح (05XXXXXXXX)");
  const next = {
    name: input.name.trim(),
    tradeName: c.type === "COMPANY" ? input.tradeName?.trim() || null : null,
    nationalId: c.type === "INDIVIDUAL" ? normalizeId(input.nationalId) : null,
    iqama: c.type === "INDIVIDUAL" ? normalizeId(input.iqama) : null,
    cr: c.type === "COMPANY" ? normalizeId(input.cr) : null,
    vat: c.type === "COMPANY" ? normalizeId(input.vat) : null,
    mobile,
    city: (input.city || "").trim() || c.city,
    fileNo: (input.fileNo || "").trim(),
    repId: input.repId || null,
    creditLimit: input.creditLimit ? Math.max(0, Math.round(input.creditLimit)) : 0,
  };
  if (c.type === "INDIVIDUAL" && !next.nationalId && !next.iqama) throw new DomainError("أدخل رقم الهوية الوطنية أو الإقامة");
  if (c.type === "COMPANY" && !next.cr) throw new DomainError("أدخل رقم السجل التجاري");
  if (next.vat && next.vat !== c.vat && !/^3\d{13}3$/.test(next.vat)) throw new DomainError("الرقم الضريبي 15 رقمًا يبدأ وينتهي بـ 3");
  if (next.repId && !byId(S.reps, next.repId)) throw new DomainError("المندوب غير موجود");
  const dup = S.customers.find((x) => x.id !== c.id && ((next.nationalId && x.nationalId === next.nationalId) || (next.iqama && x.iqama === next.iqama) || (next.cr && x.cr === next.cr)));
  if (dup) throw new DomainError(`يوجد عميل مسجل بنفس رقم التعريف: ${dup.code}`);
  const before = {};
  for (const k in next) before[k] = c[k] ?? null;
  const changed = Object.keys(next).filter((k) => (before[k] ?? null) !== (next[k] ?? null));
  if (!changed.length) throw new DomainError("لا تغيير");
  Object.assign(c, next);
  audit(actor, "CUSTOMER_UPDATE", "Customer", c.id, Object.fromEntries(changed.map((k) => [k, before[k]])), Object.fromEntries(changed.map((k) => [k, next[k]])));
  touch();
  return c;
}
function updateProject(projectId, input, actor) {
  if (!CARD_EDITORS.includes(actor.role)) throw new DomainError("تعديل المشروع للمالية والمالك");
  const p = byId(S.projects, projectId);
  if (!p) throw new DomainError("المشروع غير موجود");
  if (!input.name?.trim()) throw new DomainError("اسم المشروع مطلوب");
  if (S.projects.some((x) => x.id !== p.id && x.customerId === p.customerId && x.name === input.name.trim())) throw new DomainError("للعميل مشروع بنفس الاسم");
  const before = { name: p.name, location: p.location, details: p.details || "", contact: p.contact || "", contactMobile: p.contactMobile || "" };
  const mob = input.contactMobile ? normalizeMobile(input.contactMobile) : "";
  if (mob && !/^05\d{8}$/.test(mob)) throw new DomainError("جوال مسؤول الموقع غير صحيح");
  Object.assign(p, { name: input.name.trim(), location: (input.location || "").trim(), details: (input.details || "").trim(), contact: (input.contact || "").trim(), contactMobile: mob });
  audit(actor, "PROJECT_UPDATE", "Project", p.id, before, { name: p.name, location: p.location, details: p.details, contact: p.contact, contactMobile: p.contactMobile });
  touch();
  return p;
}
/** الإيجار المستحق من كشف الحساب (CR-016): المتبقي على فواتير الإيجار الظاهرة في الكشف — وما لم يُفوتر يظهر منفصلًا ويُفوتر آليًا */
function rentDueFromStatement(cid, pid) {
  return S.invoices.filter((i) => i.customerId === cid && (!pid || i.projectId === pid) && i.kind === "RENTAL" && i.status !== "CANCELLED").reduce((a, i) => a + invRemaining(i), 0);
}
/** بداية الشهر الحالي (رقم اليوم) بتوقيت الرياض */
function monthStartDay(at) {
  const d = new Date(at + RIYADH);
  return dayNo(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - RIYADH);
}
/** الفوترة الشهرية الآلية (CR-016 — بديل «فاتورة إيجارات الفترة» اليدوية): كل عقد قائم يُفوتر حتى نهاية الشهر الماضي مرة واحدة.
 *  آمنة للتكرار: لا تُفوتر يومًا مرتين (billedThrough)، وتُسجّل الشهر المنفَّذ. */
function autoBillRentals(actor, at = Date.now()) {
  const untilDay = monthStartDay(at);
  const key = isoDay(dayStart(untilDay)).slice(0, 7);
  const out = [];
  for (const r of S.rentals) {
    if (["CANCELLED", "CLOSED"].includes(r.status) || r.status === "PENDING_APPROVAL") continue;
    if (rentalUnbilled(r, untilDay).gross <= 0) continue;
    try {
      out.push(billRental(r.id, actor, untilDay, at));
    } catch (e) {
      if (!(e instanceof DomainError)) throw e;
    }
  }
  S.autoBill = { month: key, at, by: actor.id, count: out.length };
  if (out.length) audit(actor, "RENTAL_AUTO_BILL", "Rental", null, null, { month: key, invoices: out.map((i) => i.no) }, at);
  touch();
  return out;
}

/** الإيجار المستحق ولم تصدر فاتورته حتى تاريخ الكشف — لكل عقد قائم للعميل (والمشروع) */
function statementUnbilled(cid, pid, toDay) {
  const until = Math.min(toDay + 1, dayNo(Date.now()) + 1);
  return S.rentals
    .filter((r) => r.customerId === cid && (!pid || r.projectId === pid) && !["CANCELLED", "CLOSED", "PENDING_APPROVAL"].includes(r.status))
    .map((r) => { const g = rentalUnbilled(r, until).gross; return { r, gross: g, total: g + Math.round((g * S.settings.vatRate) / 100) }; })
    .filter((x) => x.gross > 0);
}
/** إصدار فاتورة الإيجار من كشف الحساب (طلب خالد 2026-12-09): فاتورة لكل عقد بما لم يُفوتر حتى تاريخ الكشف — للمالية والمالك */
function billFromStatement(cid, pid, toDay, actor) {
  if (!CARD_EDITORS.includes(actor.role)) throw new DomainError("إصدار الفاتورة للمالية");
  const until = Math.min(toDay + 1, dayNo(Date.now()) + 1);
  const list = statementUnbilled(cid, pid, toDay);
  if (!list.length) throw new DomainError("لا يوجد إيجار غير مفوتر حتى تاريخ الكشف");
  return list.map((x) => billRental(x.r.id, actor, until));
}
/** كشف حساب يدوي (خالد 2026-12-09: «تعبئة تلقائية أو تعبئة يدوية»): مستند تُعدّه المالية سطرًا سطرًا ويُطبع بشكل كشف «ك».
 *  BR-068 (خالد: «اكيد تغير»): السطر الجديد يُرحّل عند الحفظ — المدين فاتورة رسوم على العميل (المبلغ شامل الضريبة)،
 *  والدائن سند قبض في الصندوق/البنك يُخصص للفواتير الأقدم (والباقي رصيد للعميل). السطر الذي رقمه مستند موجود في النظام للعرض فقط،
 *  والسطر المُرحّل يُقفل (لا يتغير مبلغه ولا يُحذف — التصحيح من المستند نفسه). «رصيد الكشف السابق» للعرض فقط. */
const msRefDoc = (cid, no) => !!no && (S.invoices.some((i) => i.customerId === cid && i.no === no) || S.payments.some((p) => p.customerId === cid && p.no === no));
/** الأسطر التي ستُرحّل عند الحفظ (للتنبيه قبل الحفظ) */
const msToPost = (cid, rows) => (rows || []).filter((r) => !r.docId && !msRefDoc(cid, (r.no || "").trim()) && (r.debit || r.credit));
function saveManualStatement(input, actor) {
  if (!CARD_EDITORS.includes(actor.role)) throw new DomainError("كشف الحساب تُعدّه المالية");
  const c = byId(S.customers, input.customerId);
  if (!c) throw new DomainError("اختر العميل");
  if (input.projectId && byId(S.projects, input.projectId)?.customerId !== c.id) throw new DomainError("المشروع لا يتبع العميل");
  const opening = Math.round(input.opening || 0);
  if (!Number.isFinite(opening)) throw new DomainError("الرصيد السابق غير صالح");
  const rows = (input.rows || []).filter((r) => (r.desc || "").trim() || r.debit || r.credit || (r.no || "").trim());
  if (!rows.length) throw new DomainError("اكتب سطرًا واحدًا على الأقل في الكشف");
  rows.forEach((r, i) => {
    if (!(r.desc || "").trim()) throw new DomainError(`اكتب البيان في السطر ${i + 1}`);
    if (!r.day) throw new DomainError(`اكتب التاريخ في السطر ${i + 1}`);
    for (const k of ["debit", "credit"]) if (!Number.isInteger(r[k] || 0) || (r[k] || 0) < 0) throw new DomainError(`المبلغ غير صالح في السطر ${i + 1}`);
    if (!r.debit && !r.credit) throw new DomainError(`اكتب مدين أو دائن في السطر ${i + 1}`);
    if (r.debit && r.credit) throw new DomainError(`السطر ${i + 1}: مدين أو دائن — ليس الاثنين`);
  });
  const at = Date.now();
  S.manualStatements ||= [];
  let ms = input.id ? byId(S.manualStatements, input.id) : null;
  if (input.id && !ms) throw new DomainError("الكشف غير موجود");
  // الأسطر المُرحّلة تبقى كما حُفظت (مقفلة)، ولا تُحذف
  const postedOld = (ms?.rows || []).filter((r) => r.docId);
  const keep = rows.filter((r) => !r.docId);
  const clean = [...postedOld.map((r) => ({ ...r })), ...keep.map((r) => ({ day: r.day, desc: r.desc.trim(), no: (r.no || "").trim(), debit: r.debit || 0, credit: r.credit || 0, accountId: r.accountId || null }))].sort((a, b) => a.day - b.day || (b.debit ? 1 : 0) - (a.debit ? 1 : 0));
  const pend = msToPost(c.id, clean);
  const pid = input.projectId || null;
  const projOf = () => pid || ((ps) => (ps.length === 1 ? ps[0].id : null))(S.projects.filter((p) => p.customerId === c.id));
  if (pend.some((r) => r.debit) && !projOf()) throw new DomainError("اختر مشروع الكشف — السطر المدين يُرحّل فاتورة على مشروع محدد");
  for (const r of pend) {
    if (r.credit) {
      const acc = byId(S.accounts, r.accountId || S.accounts.find((a) => a.type === "CASH").id);
      if (!acc || !["CASH", "BANK"].includes(acc.type)) throw new DomainError(`اختر الصندوق أو البنك للسطر «${r.desc}»`);
    }
    assertOpenPeriod(dayStart(r.day) + 12 * 3600000);
  }
  // فحص قبل أي ترحيل (حتى لا يُرحّل جزء ويفشل الباقي): الدائن الزائد عن المستحق يحتاج مشروعًا يُسجَّل عليه رصيدًا للعميل
  if (!projOf()) {
    let open = S.invoices.filter((i) => i.customerId === c.id && i.status !== "CANCELLED").reduce((a, i) => a + invRemaining(i), 0);
    for (const r of pend) if ((open += r.debit - r.credit) < 0) throw new DomainError(`السطر «${r.desc}» أكبر من المستحق على العميل — اختر مشروع الكشف ليُسجَّل الباقي رصيدًا للعميل`);
  }
  if (!(input.from <= input.to)) throw new DomainError("تاريخ بداية الكشف بعد نهايته");
  // الاستهلاك الفعلي (خالد 2026-12-09): بعد إصدار الفاتورة منه يُقفل ولا يتغير هو ولا الفترة
  const billed = !!ms?.invoiceIds?.length;
  if (billed && (input.from !== ms.from || input.to !== ms.to || (input.projectId || null) !== ms.projectId)) throw new DomainError("صدرت فاتورة من هذا الكشف — لا تتغير فترته ولا مشروعه");
  const consumption = billed ? ms.consumption : msConsumptionClean(input.consumption, c.id, input.projectId || null, input.from, input.to);
  const data = { customerId: c.id, projectId: input.projectId || null, from: input.from, to: input.to, opening, rows: clean, notes: (input.notes || "").trim(), consumption };
  const posted = msPostRows(c, pid, projOf, pend, actor);
  data.posted = (ms?.posted || 0) + posted.length;
  if (ms) {
    const before = { opening: ms.opening, rows: ms.rows.length, closing: msClosing(ms) };
    Object.assign(ms, data, { updatedAt: at, updatedBy: actor.id });
    audit(actor, "MANUAL_STATEMENT_EDIT", "Customer", c.id, before, { no: ms.no, opening, rows: clean.length, closing: msClosing(ms) }, at);
  } else {
    ms = { id: uid("ks"), no: nextNo("KS", at), ...data, at, by: actor.id };
    S.manualStatements.push(ms);
    audit(actor, "MANUAL_STATEMENT_CREATE", "Customer", c.id, null, { no: ms.no, opening, rows: clean.length, closing: msClosing(ms) }, at);
  }
  if (posted.length) audit(actor, "MANUAL_STATEMENT_POST", "Customer", c.id, null, { no: ms.no, docs: posted.map((d) => d.no) }, at);
  touch();
  return Object.assign(ms, { lastPosted: posted.map((d) => d.no) });
}
/** ترحيل أسطر الكشف اليدوي الجديدة: المدين فاتورة رسوم، والدائن سند قبض — بالترتيب حتى تُسدَّد الفاتورة من الدفعة التي بعدها */
function msPostRows(c, pid, projOf, pend, actor) {
  const out = [];
  for (const r of pend) {
    const at = dayStart(r.day) + 12 * 3600000;
    const ref = r.no;
    if (r.debit) {
      const rate = S.settings.vatRate;
      const taxable = Math.round((r.debit * 100) / (100 + rate));
      const inv = createInvoice({ kind: "FEES", refId: null, customerId: c.id, projectId: projOf(), sellerId: null, at, due: at + 7 * DAY, gross: taxable, disc: 0, taxable, rate, items: [{ desc: r.desc, qty: 1, price: taxable, disc: 0, net: taxable }], actor, notes: `من كشف الحساب اليدوي${ref ? " — مرجع " + ref : ""}` });
      Object.assign(r, { debit: inv.total, no: inv.no, docId: inv.id, ref });
      out.push(inv);
    } else {
      const acc = byId(S.accounts, r.accountId || S.accounts.find((a) => a.type === "CASH").id);
      let left = r.credit;
      const allocations = [];
      for (const i of S.invoices.filter((i) => i.customerId === c.id && (!pid || i.projectId === pid) && i.status !== "CANCELLED" && invRemaining(i) > 0).sort((a, b) => a.due - b.due || a.at - b.at)) {
        if (left <= 0) break;
        const a = Math.min(left, invRemaining(i));
        allocations.push({ invoiceId: i.id, amount: a });
        left -= a;
      }
      const proj = pid || (allocations.length ? null : projOf());
      if (left > 0 && !(pid || projOf())) throw new DomainError(`السطر «${r.desc}» أكبر من المستحق على العميل — اختر مشروع الكشف ليُسجَّل الباقي رصيدًا للعميل`);
      const p = recordPaymentRaw({ customerId: c.id, projectId: left > 0 ? pid || projOf() : proj, allocations, advance: left, purpose: left > 0 ? "RENT" : "INV", method: acc.type === "CASH" ? "CASH" : "TRANSFER", accountId: acc.id, ref: ref || "", repId: c.repId, notes: `من كشف الحساب اليدوي — ${r.desc}`, at }, actor);
      Object.assign(r, { no: p.no, docId: p.id, ref, accountId: acc.id });
      out.push(p);
    }
  }
  if (out.length) VER++;
  return out;
}
const msClosing = (ms) => ms.rows.reduce((b, r) => b + r.debit - r.credit, ms.opening);
/** أسطر «الاستهلاك الفعلي» بنفس أعمدة «فاتورة الحساب» في شيت المؤسسة:
 *  البيان، العدد، من، إلى، الأيام، الإيجار الشهري، المبلغ = العدد × الشهري ÷ 30 × الأيام، ملاحظات — ولكل سطر عقده */
const msLineAmount = (l) => Math.round(((l.qty || 0) * (l.monthly || 0) * (l.days || 0)) / 30);
function msConsumptionClean(lines, cid, pid, from, to) {
  const out = (lines || []).filter((l) => l.rentalId || (l.desc || "").trim() || l.qty || l.monthly);
  return out.map((l, i) => {
    const n = `فاتورة الحساب — السطر ${i + 1}`;
    const r = byId(S.rentals, l.rentalId);
    if (!r || r.customerId !== cid || (pid && r.projectId !== pid)) throw new DomainError(`${n}: اختر عقد الإيجار`);
    if (!(l.desc || "").trim()) throw new DomainError(`${n}: اكتب البيان (الصنف)`);
    for (const k of ["qty", "days", "monthly"]) if (!Number.isInteger(l[k] || 0) || (l[k] || 0) < 0) throw new DomainError(`${n}: رقم غير صالح`);
    if (!(l.qty > 0)) throw new DomainError(`${n}: اكتب العدد`);
    if (!(l.days > 0)) throw new DomainError(`${n}: اكتب الأيام`);
    if (!(l.fromDay <= l.toDay)) throw new DomainError(`${n}: تاريخ «من» بعد «إلى»`);
    if (l.fromDay < from || l.toDay > to) throw new DomainError(`${n}: التاريخ خارج فترة الكشف`);
    const x = { rentalId: r.id, desc: l.desc.trim(), qty: l.qty, fromDay: l.fromDay, toDay: l.toDay, days: l.days, monthly: l.monthly || 0, note: (l.note || "").trim() };
    return { ...x, amount: msLineAmount(x) };
  });
}
const msConsTotal = (ms) => (ms.consumption || []).reduce((a, l) => a + l.amount, 0);
/** الاستهلاك المقترح من النظام لفترة الكشف = أسطر «فاتورة إيجارات الفترة» (بعد آخر فوترة)، والمحاسب يعدّلها بالفعلي */
function msConsumptionSuggest(cid, pid, from, to) {
  return rentalPeriodRows(cid, pid, from, to)
    .filter((x) => !["CANCELLED", "PENDING_APPROVAL"].includes(byId(S.rentals, x.rentalId)?.status))
    .map((x) => ({ rentalId: x.rentalId, desc: x.name, qty: x.qty, fromDay: x.fromDay, toDay: x.toDay, days: x.days, monthly: x.monthly, amount: msLineAmount(x), note: x.ref ? "س رقم " + x.ref : "" }));
}
/** إصدار فاتورة الإيجار من الاستهلاك الفعلي في الكشف اليدوي (خالد 2026-12-09: «الكشف يتعبّى من المحاسب بالاستهلاك الفعلي للعميل»).
 *  فاتورة ضريبية لكل عقد بمبالغ المحاسب، وتُعلَّم أسطر العقد مفوترة حتى نهاية الكشف حتى لا يُفوتر النظام نفس الفترة مرة ثانية. */
function billManualStatement(msId, actor, at = Date.now()) {
  if (!CARD_EDITORS.includes(actor.role)) throw new DomainError("إصدار الفاتورة للمالية");
  const ms = byId(S.manualStatements || [], msId);
  if (!ms) throw new DomainError("الكشف غير موجود");
  if (ms.invoiceIds?.length) throw new DomainError("صدرت فاتورة هذا الكشف من قبل");
  if (!msConsTotal(ms)) throw new DomainError("اكتب الاستهلاك الفعلي (فاتورة الحساب) في الكشف أولًا");
  if (ms.to > dayNo(at)) throw new DomainError("نهاية الكشف بعد اليوم — لا تُفوتر أيام لم تأتِ");
  assertOpenPeriod(at);
  const until = ms.to + 1;
  const byR = new Map();
  for (const l of ms.consumption) byR.set(l.rentalId, [...(byR.get(l.rentalId) || []), l]);
  for (const rid of byR.keys()) {
    const r = byId(S.rentals, rid);
    if (!r || ["CANCELLED", "PENDING_APPROVAL"].includes(r.status)) throw new DomainError(`العقد ${r?.no || ""} لا يُفوتر`);
    const hit = r.lines.find((l) => l.billedThrough && l.billedThrough > ms.from);
    if (hit) throw new DomainError(`العقد ${r.no} مفوتر حتى ${fmtDate(dayStart(hit.billedThrough - 1))} — يتداخل مع فترة الكشف`);
  }
  const invs = [];
  for (const [rid, lines] of byR) {
    const r = byId(S.rentals, rid);
    const gross = lines.reduce((a, l) => a + l.amount, 0);
    if (!gross) continue; // عقد كل أصنافه بسعر صفر (للمطابقة الكمية فقط) لا تصدر له فاتورة
    const inv = createInvoice({
      kind: "RENTAL",
      refId: r.id,
      customerId: r.customerId,
      projectId: r.projectId,
      sellerId: r.sellerId,
      at,
      due: at + 7 * DAY,
      gross,
      disc: 0,
      taxable: gross,
      rate: S.settings.vatRate,
      periodFrom: dayStart(ms.from),
      periodTo: dayStart(until),
      items: lines.map((l) => ({ desc: `إيجار ${l.desc}: ${l.qty} × ${l.days} يوم (${fmtDate(dayStart(l.fromDay))} — ${fmtDate(dayStart(l.toDay))}) بإيجار شهري ${(l.monthly / 100).toFixed(2)}`, qty: l.qty, price: Math.round((l.monthly * l.days) / 30), disc: 0, net: l.amount })),
      actor,
      notes: `من كشف الحساب ${ms.no} — الاستهلاك الفعلي`,
    });
    r.lines.forEach((l, i) => {
      if (lineEvents(r.id, i).some((e) => e.day < until)) l.billedThrough = Math.max(l.billedThrough || 0, until);
    });
    audit(actor, "RENTAL_BILL", "Rental", r.id, null, { invoice: inv.no, total: inv.total, statement: ms.no }, at);
    invs.push(inv);
  }
  VER++;
  const seen = new Set();
  for (const i of invs) if (!seen.has(i.projectId)) (seen.add(i.projectId), applyAdvances(i.customerId, i.projectId, actor, at));
  ms.invoiceIds = invs.map((i) => i.id);
  ms.billedAt = at;
  ms.billedBy = actor.id;
  for (const i of invs) ms.rows.push({ day: dayNo(at), desc: `إيجارات الفترة من ${fmtDate(dayStart(ms.from))} إلى ${fmtDate(dayStart(ms.to))}`, no: i.no, debit: i.total, credit: 0 });
  ms.rows.sort((a, b) => a.day - b.day);
  audit(actor, "MANUAL_STATEMENT_BILL", "Customer", ms.customerId, null, { no: ms.no, invoices: invs.map((i) => i.no), total: invs.reduce((a, i) => a + i.total, 0) }, at);
  touch();
  return invs;
}
/** تُستدعى عند دخول المالية/المالك: تنفّذ فوترة الشهر المنتهي مرة واحدة فقط */
function maybeAutoBill(actor, at = Date.now()) {
  if (S.settings.autoBill === false || !CARD_EDITORS.includes(actor?.role)) return [];
  const key = isoDay(dayStart(monthStartDay(at))).slice(0, 7);
  if (S.autoBill?.month === key) return [];
  return autoBillRentals(actor, at);
}
/** رصيد المعدات في الكرت = مجموع عمود القطع في كشف الحساب (تسليم + / رد −) */
function cardPieces(cid, pid) {
  return statementRows(cid, pid).reduce((a, r) => a + (r.pieces || 0), 0);
}

/** الكفيل الغارم (اختياري): إن أُدخل أي حقل فالاسم مطلوب، والجوال والهوية بصيغة صحيحة */
function guarantorFields(input) {
  const name = (input.guarantor || "").trim();
  const idNo = normalizeId(input.guarantorId) || "";
  const mob = normalizeMobile(input.guarantorMobile || "");
  if ((idNo || mob) && !name) throw new DomainError("أدخل اسم الكفيل الغارم");
  if (mob && !/^05\d{8}$/.test(mob)) throw new DomainError("جوال الكفيل غير صحيح (05XXXXXXXX)");
  if (idNo && !/^[12]\d{9}$/.test(idNo)) throw new DomainError("رقم هوية/إقامة الكفيل يجب أن يكون 10 أرقام يبدأ بـ 1 أو 2");
  return { guarantor: name, guarantorId: idNo, guarantorMobile: mob };
}
function updateGuarantor(cid, input, actor) {
  const c = byId(S.customers, cid);
  const before = { guarantor: c.guarantor, guarantorId: c.guarantorId, guarantorMobile: c.guarantorMobile };
  Object.assign(c, guarantorFields(input));
  audit(actor, "GUARANTOR_UPDATE", "Customer", c.id, before, { guarantor: c.guarantor, guarantorId: c.guarantorId, guarantorMobile: c.guarantorMobile });
  touch();
  return c;
}

/* ─── البحث: خمسة مفاتيح + أرقام عربية + صيغ الجوال ─── */
function toLatin(s) {
  return String(s || "").replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d));
}
function normalizeId(s) {
  const v = toLatin(s).replace(/[^0-9A-Za-z]/g, "");
  return v || null;
}
function normalizeMobile(s) {
  let v = toLatin(s).replace(/[^0-9]/g, "");
  if (v.startsWith("00966")) v = v.slice(5);
  else if (v.startsWith("966")) v = v.slice(3);
  if (v.length === 9 && v.startsWith("5")) v = "0" + v;
  return v;
}
function normText(s) {
  return toLatin(s).replace(/[ً-ٟ]/g, "").replace(/[إأآا]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").toLowerCase().trim();
}
/** يعيد [{customer, key}] حيث key هو المفتاح الذي طابق */
function searchCustomers(q) {
  const raw = String(q || "").trim();
  if (!raw) return [];
  const digits = normalizeId(raw);
  const mob = normalizeMobile(raw);
  const t = normText(raw);
  const out = [];
  for (const c of S.customers) {
    let key = null;
    if (digits && digits.length >= 4) {
      if (c.nationalId && c.nationalId.includes(digits)) key = "الهوية الوطنية";
      else if (c.iqama && c.iqama.includes(digits)) key = "الإقامة";
      else if (c.cr && c.cr.includes(digits)) key = "السجل التجاري";
      else if (mob && c.mobile.includes(mob.replace(/^0/, ""))) key = "الجوال";
      else if (c.fileNo && c.fileNo === digits) key = "رقم الملف";
    }
    if (!key && t.length >= 2) {
      if (c.tradeName && normText(c.tradeName).includes(t)) key = "العلامة التجارية";
      else if (normText(c.name).includes(t)) key = "الاسم";
      else if (normText(c.code).includes(t)) key = "الكود";
    }
    if (key) out.push({ customer: c, key });
  }
  return out;
}

/* ─── ملخص العميل/المشروع ─── */
function customerSummary(cid, pid) {
  return cached(`cs|${cid}|${pid || ""}`, () => {
    const inP = (x) => x.customerId === cid && (!pid || x.projectId === pid);
    const invs = S.invoices.filter((i) => inP(i) && i.status !== "CANCELLED");
    const sales = S.sales.filter((s) => inP(s) && s.status !== "CANCELLED");
    const rentals = S.rentals.filter((r) => inP(r) && r.status !== "CANCELLED");
    const pays = S.payments.filter((p) => p.customerId === cid && payLive(p));
    const invoiced = invs.reduce((a, i) => a + i.total, 0);
    const paid = invs.reduce((a, i) => a + invPaid(i), 0);
    const salesTotal = invs.filter((i) => i.kind === "SALE").reduce((a, i) => a + i.total, 0);
    const rentalInvoiced = invs.filter((i) => i.kind !== "SALE").reduce((a, i) => a + i.total, 0);
    const overdue = invs.filter((i) => invStatus(i) === "OVERDUE");
    let onSite = 0,
      delivered = 0,
      returned = 0,
      accrued = 0,
      unbilled = 0,
      damaged = 0,
      lost = 0;
    for (const r of rentals) {
      for (const l of r.lines) {
        delivered += l.delivered;
        returned += l.returned;
        onSite += l.delivered - l.returned;
      }
      accrued += rentalAccruedToDate(r);
      unbilled += rentalUnbilled(r).gross;
    }
    for (const rn of S.returns.filter(inP)) for (const l of rn.lines) {
      if (l.cond === "DAMAGED") damaged += l.qty;
      if (l.cond === "LOST") lost += l.qty;
    }
    const soldPieces = sales.filter((s) => s.status === "CONFIRMED").reduce((a, s) => a + s.lines.reduce((b, l) => b + l.count, 0), 0);
    const activeRentals = rentals.filter((r) => ["ACTIVE", "PARTIALLY_RETURNED", "RESERVED"].includes(rentalStatusCalc(r)));
    const lastOp = [...sales, ...rentals].sort((a, b) => b.at - a.at)[0];
    const unbilledVat = vatOf(unbilled, S.settings.vatRate);
    return {
      invoiced,
      paid: pid ? paid : pays.reduce((a, p) => a + p.amount, 0),
      allocatedPaid: paid,
      balance: invoiced - paid,
      salesTotal,
      rentalInvoiced,
      overdue,
      overdueAmount: overdue.reduce((a, i) => a + invRemaining(i), 0),
      onSite,
      delivered,
      returned,
      damaged,
      lost,
      soldPieces,
      accrued,
      unbilled,
      unbilledWithVat: unbilled + unbilledVat,
      activeRentals,
      salesCount: sales.length,
      rentalsCount: rentals.length,
      lastOp,
    };
  });
}

/** عهدة العميل: صنف × مشروع (مسلم / مرتجع / بالموقع) — من الحركات مباشرة */
function custodyRows(cid, pid) {
  const m = {};
  for (const mv of S.movements) {
    if (mv.customerId !== cid || (pid && mv.projectId !== pid)) continue;
    if (mv.type !== "RENTAL_OUT" && mv.type !== "RENTAL_RETURN") continue;
    const k = mv.projectId + "|" + mv.pid;
    const row = (m[k] ||= { projectId: mv.projectId, pid: mv.pid, delivered: 0, returned: 0, good: 0, maint: 0, damaged: 0, lost: 0 });
    if (mv.type === "RENTAL_OUT") row.delivered += mv.qty;
    else {
      row.returned += mv.qty;
      if (mv.cond === "GOOD") row.good += mv.qty;
      else if (mv.cond === "MAINTENANCE") row.maint += mv.qty;
      else if (mv.cond === "DAMAGED") row.damaged += mv.qty;
      else if (mv.cond === "LOST") row.lost += mv.qty;
    }
  }
  return Object.values(m).map((r) => ({ ...r, onSite: r.delivered - r.returned }));
}

/** كل سندات العميل في سجل واحد */
function customerDocuments(cid, pid) {
  const inP = (x) => x.customerId === cid && (!pid || x.projectId === pid);
  const docs = [];
  for (const s of S.sales.filter(inP)) docs.push({ type: "بيع", kind: "sale", id: s.id, no: s.no, at: s.at, amount: s.total, projectId: s.projectId, status: s.status });
  for (const r of S.rentals.filter(inP)) docs.push({ type: "عقد إيجار", kind: "rental", id: r.id, no: r.no, at: r.at, amount: r.est.total, projectId: r.projectId, status: rentalStatusCalc(r) });
  for (const i of S.invoices.filter(inP)) docs.push({ type: "فاتورة", kind: "invoice", id: i.id, no: i.no, at: i.at, amount: i.total, projectId: i.projectId, status: invStatus(i) });
  for (const d of S.deliveries.filter(inP)) docs.push({ type: d.kind === "SALE" ? "سند استلام مواد — بيع" : "سند استلام مواد — تأجير", kind: "dn", id: d.id, no: d.no, at: d.at, qty: d.lines.reduce((a, l) => a + l.count, 0), projectId: d.projectId, status: "ISSUED" });
  for (const r of S.returns.filter(inP)) docs.push({ type: "كشف دخول (مرتجع)", kind: "rn", id: r.id, no: r.no, at: r.at, qty: r.lines.reduce((a, l) => a + l.qty, 0), projectId: r.projectId, status: "ISSUED" });
  for (const p of S.payments.filter((x) => x.customerId === cid && (!pid || x.projectId === pid))) docs.push({ type: "سند قبض", kind: "payment", id: p.id, no: p.no, at: p.at, amount: p.amount, projectId: p.projectId, status: p.status, rep: p.repName });
  for (const n of S.promissory.filter(inP)) docs.push({ type: "سند لأمر", kind: "promissory", id: n.id, no: n.no, at: n.at, amount: n.amount, projectId: n.projectId, status: n.status });
  return docs.sort((a, b) => b.at - a.at);
}

/* ─── التنبيهات (تُشتق من البيانات وتصل للمستخدم المختص) ─── */
function notificationsFor(user) {
  return cached("notif|" + user.id, () => {
    const out = [];
    const now = Date.now();
    const seeAll = user.role === "OWNER" || user.role === "FINANCE";
    if (user.role !== "WAREHOUSE")
      for (const i of S.invoices) {
        if (!seeAll && i.sellerId !== user.id) continue;
        const st = invStatus(i);
        if (st === "OVERDUE") out.push({ key: "od-" + i.id, type: "red", title: `فاتورة متأخرة ${i.no}`, body: `${byId(S.customers, i.customerId).name} — متبقي ${(invRemaining(i) / 100).toLocaleString("en-US")} ر.س`, link: "#/invoices/" + i.id, at: i.due });
        else if ((st === "UNPAID" || st === "PARTIAL") && dayNo(i.due) - dayNo(now) <= S.settings.dueSoonDays && dayNo(i.due) >= dayNo(now))
          out.push({ key: "ds-" + i.id, type: "amber", title: `استحقاق قريب ${i.no}`, body: `يستحق ${fmtDate(i.due)}`, link: "#/invoices/" + i.id, at: i.due });
      }
    // CR-013: فواتير معلّقة عند الهيئة (بيانات ناقصة، أو مبسطة تقترب من مهلة الإبلاغ 24 ساعة)
    if (seeAll)
      for (const i of S.invoices) {
        const z = i.zatca;
        if (z?.status === "HELD") out.push({ key: "zh-" + i.id, type: "red", title: `فاتورة معلّقة عند الهيئة ${i.no}`, body: z.reason, link: "#/zatca", at: i.at });
        else if (z?.status === "PENDING" && i.form === "SIMPLIFIED" && now - (z.queuedAt || i.at) >= 20 * 3600000)
          out.push({ key: "zl-" + i.id, type: "red", title: `مبسطة لم تُبلّغ منذ ${Math.floor((now - (z.queuedAt || i.at)) / 3600000)} ساعة ${i.no}`, body: "المهلة النظامية 24 ساعة", link: "#/zatca", at: i.at });
      }
    for (const r of S.rentals) {
      if (!seeAll && user.role === "SELLER" && r.sellerId !== user.id) continue;
      if (isRentalOverdue(r)) out.push({ key: "ro-" + r.id, type: "red", title: `عقد إيجار تجاوز مدته ${r.no}`, body: byId(S.customers, r.customerId).name, link: "#/rentals/" + r.id, at: dayStart(r.endDay) });
    }
    if (user.role !== "SELLER")
      for (const p of S.products) {
        const b = balAll(p.id);
        if (p.status === "ACTIVE" && b.AVAILABLE <= p.min) out.push({ key: "ls-" + p.id, type: "amber", title: `مخزون منخفض: ${p.name}`, body: `المتاح ${b.AVAILABLE} — الحد الأدنى ${p.min}`, link: "#/inventory/" + p.id, at: now - 1 });
      }
    if (user.role === "OWNER") for (const a of S.approvals.filter((a) => a.status === "PENDING")) out.push({ key: "ap-" + a.id, type: "blue", title: "طلب موافقة", body: a.summary, link: "#/approvals", at: a.at });
    if (user.role === "SELLER") for (const a of S.approvals.filter((a) => a.requestedBy === user.id && a.status !== "PENDING" && now - a.decidedAt < 7 * DAY)) out.push({ key: "apd-" + a.id, type: a.status === "APPROVED" ? "green" : "red", title: a.status === "APPROVED" ? "تم اعتماد طلبك" : "تم رفض طلبك", body: a.summary, link: "#/sales", at: a.decidedAt });
    for (const r of (S.reminders || []).filter((r) => r.userId === user.id && !r.done && r.due && dayNo(r.due) <= dayNo(now))) out.push({ key: "rm-" + r.id, type: dayNo(r.due) < dayNo(now) ? "red" : "blue", title: "تذكير", body: r.text, link: r.customerId ? "#/customers/" + r.customerId : "#" + ROLE_HOME[user.role], at: r.due });
    // CR-017 (BR-069): وثائق الموظفين والسيارات المنتهية والقريبة — للمالك والمالية
    if (typeof hrNotifications === "function") out.push(...hrNotifications(user));
    for (const f of S.followups.filter((f) => f.userId === user.id && f.next && dayNo(f.next) <= dayNo(now) && !f.done)) out.push({ key: "fu-" + f.id, type: "blue", title: "متابعة مستحقة", body: `${byId(S.customers, f.customerId).name} — ${f.outcome}`, link: "#/customers/" + f.customerId, at: f.next });
    return out.sort((a, b) => b.at - a.at);
  });
}


/* ─── إغلاق عقد الإيجار: بعد رد كل المعدات — يفك حجز غير المسلَّم ويفوتر المتبقي ─── */
function closeRental(rentalId, actor) {
  const r = byId(S.rentals, rentalId);
  if (["CLOSED", "CANCELLED"].includes(r.status)) throw new DomainError("العقد مغلق مسبقًا");
  const onSite = r.lines.reduce((a, l) => a + l.delivered - l.returned, 0);
  if (onSite > 0) throw new DomainError(`لا يمكن الإغلاق: ما زالت ${onSite} قطعة لدى العميل`);
  if (!r.lines.some((l) => l.delivered > 0)) throw new DomainError("لم يُسلَّم شيء — استخدم إلغاء العقد");
  const at = Date.now();
  assertOpenPeriod(at);
  let bill = null;
  if (rentalUnbilled(r).gross > 0) bill = billRental(r.id, actor);
  r.lines.forEach((l, i) => {
    const rest = l.qty - l.delivered;
    if (rest > 0) move({ type: "UNRESERVE", pid: l.pid, wh: r.wh, qty: rest, from: "RESERVED", to: "AVAILABLE", at, rentalId: r.id, lineIdx: i, customerId: r.customerId, projectId: r.projectId, by: actor.id, reason: "إغلاق العقد — كمية لم تُسلَّم" });
  });
  r.status = "CLOSED";
  r.closedAt = at;
  audit(actor, "RENTAL_CLOSE", "Rental", r.id, null, { bill: bill?.no || null }, at);
  touch();
  return { rental: r, bill };
}

/* ─── إلغاء عقد قبل أي تسليم: يفك الحجز ويلغي فاتورته بإشعار دائن إن لم يُدفع منها شيء ─── */
function cancelRental(rentalId, reason, actor) {
  const r = byId(S.rentals, rentalId);
  if (["CLOSED", "CANCELLED"].includes(r.status)) throw new DomainError("العقد مغلق مسبقًا");
  if (r.lines.some((l) => l.delivered > 0)) throw new DomainError("سُلّمت معدات من هذا العقد — سجّل المرتجع ثم أغلق العقد");
  if (!reason) throw new DomainError("اكتب سبب الإلغاء");
  const invs = S.invoices.filter((i) => i.refId === r.id && i.status !== "CANCELLED");
  if (invs.some((i) => invPaid(i) > 0)) throw new DomainError("على فاتورة العقد دفعات — يلزم استرداد قبل الإلغاء");
  if (depositHeld(r.id) > 0) throw new DomainError("رد التأمين المقبوض أولًا");
  const at = Date.now();
  assertOpenPeriod(at);
  r.lines.forEach((l, i) => move({ type: "UNRESERVE", pid: l.pid, wh: r.wh, qty: l.qty, from: "RESERVED", to: "AVAILABLE", at, rentalId: r.id, lineIdx: i, customerId: r.customerId, projectId: r.projectId, by: actor.id, reason: "إلغاء العقد" }));
  invs.forEach((i) => {
    i.status = "CANCELLED";
    const cn = createCreditNote(i, reason, actor, at);
    i.cancelNote = `أُلغيت بالإشعار الدائن ${cn.no} — ${reason}`;
  });
  r.status = "CANCELLED";
  r.cancelledAt = at;
  r.cancelReason = reason;
  audit(actor, "RENTAL_CANCEL", "Rental", r.id, { status: "RESERVED" }, { status: "CANCELLED", reason, invoices: invs.map((i) => i.no) }, at);
  touch();
  return r;
}

/* ─── إلغاء بيع مؤكد (المالك): يعيد الكمية للمستودع ويلغي الفاتورة بإشعار دائن ─── */
function cancelSale(saleId, reason, actor) {
  const s = byId(S.sales, saleId);
  if (actor.role !== "OWNER") throw new DomainError("إلغاء البيع صلاحية المالك");
  if (s.status !== "CONFIRMED") throw new DomainError("البيع ليس مؤكدًا");
  if (!reason) throw new DomainError("اكتب سبب الإلغاء");
  const inv = byId(S.invoices, s.invoiceId);
  if (inv && invPaid(inv) > 0) throw new DomainError("على الفاتورة دفعات — يلزم استرداد المبلغ قبل الإلغاء");
  const at = Date.now();
  assertOpenPeriod(at);
  for (const l of s.lines) move({ type: "SALE_RETURN", pid: l.pid, wh: s.wh, qty: l.count, from: null, to: "AVAILABLE", at, saleId: s.id, customerId: s.customerId, projectId: s.projectId, by: actor.id, reason: "إلغاء البيع " + s.no });
  if (inv) {
    inv.status = "CANCELLED";
    const cn = createCreditNote(inv, reason, actor, at);
    inv.cancelNote = `أُلغيت بالإشعار الدائن ${cn.no} — ${reason}`;
  }
  s.status = "CANCELLED";
  s.cancelReason = reason;
  s.cancelledAt = at;
  audit(actor, "SALE_CANCEL", "Sale", s.id, { status: "CONFIRMED" }, { status: "CANCELLED", reason }, at);
  touch();
  return s;
}
