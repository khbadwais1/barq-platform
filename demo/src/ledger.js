/* ═══════════ المحاسبة: دليل الحسابات، القيود التلقائية واليدوية، دفتر الأستاذ، ميزان المراجعة (CR-008) ═══════════
   قواعد الأعمال: BR-046 (كل قيد متوازن) · BR-047 (القيود التلقائية تطابق الدفاتر) · BR-048 (القيد اليدوي)
   القيود التلقائية تُشتق من المستندات نفسها في كل مرة (لا تُخزّن) فلا يمكن أن تختلف عنها ولا تتكرر.
   القيود اليدوية فقط تُخزّن في S.ledger.entries. */
"use strict";

const ACC_TYPE = { ASSET: "الأصول", LIABILITY: "الخصوم", EQUITY: "حقوق الملكية", REVENUE: "الإيرادات", EXPENSE: "المصروفات" };
const ACC_TYPE_DIGIT = { ASSET: "1", LIABILITY: "2", EQUITY: "3", REVENUE: "4", EXPENSE: "5" };
const DEBIT_NATURE = new Set(["ASSET", "EXPENSE"]);
/** أقسام الشجرة المحاسبية: المستوى الأول رقم واحد، والثاني رقمان (والحسابات تحتها بأربعة) */
const COA_GROUPS = {
  11: "النقدية وما في حكمها", 12: "الذمم المدينة", 13: "المخزون", 14: "الأصول الثابتة", 19: "أصول أخرى",
  21: "تأمينات العملاء", 22: "الضرائب المستحقة", 23: "الدائنون والمستحقات", 24: "القروض", 29: "خصوم أخرى",
  31: "رأس المال", 32: "جاري المالك", 39: "حقوق ملكية أخرى",
  41: "إيرادات المبيعات", 42: "إيرادات التأجير", 43: "إيرادات الرسوم والأخرى", 49: "إيرادات أخرى",
  51: "تكلفة المبيعات", 52: "المصروفات التشغيلية", 53: "المصروفات الإدارية", 59: "الفروقات والتسويات",
};
const COA_SUB = { 1101: "الصناديق", 1102: "البنوك" };
/* حسابات رقابية: لا تتحرك إلا من العمليات نفسها، والقيد اليدوي عليها ممنوع حتى تبقى مطابقة للدفاتر */
const CONTROL_CODES = new Set(["1201", "1301", "2101", "2102", "2201"]);
const isControl = (code) => CONTROL_CODES.has(code) || code.startsWith("1101-") || code.startsWith("1102-");

const COA_FIXED = [
  ["1201", "ذمم العملاء", "ASSET"],
  ["1301", "المخزون والمعدات", "ASSET"],
  ["1401", "الأصول الثابتة", "ASSET"],
  ["2101", "تأمينات العملاء المستردة", "LIABILITY"],
  ["2102", "دفعات مقدمة من العملاء", "LIABILITY"],
  ["2201", "ضريبة القيمة المضافة المستحقة", "LIABILITY"],
  ["3101", "رأس المال والأرصدة الافتتاحية", "EQUITY"],
  ["3201", "جاري المالك (المسحوبات)", "EQUITY"],
  ["4101", "إيرادات المبيعات", "REVENUE"],
  ["4201", "إيرادات التأجير", "REVENUE"],
  ["4301", "إيرادات الرسوم (نقل وصيانة وتلف)", "REVENUE"],
  ["4302", "تأمينات مصادرة", "REVENUE"],
  ["5101", "تكلفة المبيعات", "EXPENSE"],
  ["5901", "فروقات الجرد والتسويات", "EXPENSE"],
];
/* بنود المصروفات من «الحركة الشهرية»: التشغيلية 52xx والإدارية 53xx، و«الجاري» مسحوبات مالك، و«أصول» أصول ثابتة */
const EXP_ACC = (() => {
  const m = {};
  let op = 0,
    ad = 0;
  for (const [cat, group] of EXPENSE_META) {
    if (cat === "الجاري") m[cat] = "3201";
    else if (cat === "أصول") m[cat] = "1401";
    else if (group === "تشغيلية") m[cat] = "52" + String(++op).padStart(2, "0");
    else m[cat] = "53" + String(++ad).padStart(2, "0");
  }
  return m;
})();
const expAccount = (cat) => EXP_ACC[cat] || "5399";

function ensureLedgerState() {
  if (!S) return;
  S.ledger ||= { accounts: [], entries: [] };
}

/** دليل الحسابات = الثابت + حساب لكل صندوق وبنك + حساب لكل بند مصروف + ما أضافه المالك */
function chartOfAccounts() {
  return cached("coa", () => {
    ensureLedgerState();
    const out = [];
    const nCash = { CASH: 0, BANK: 0 };
    for (const a of S.accounts) {
      const t = a.type === "CASH" ? "CASH" : "BANK";
      out.push({ code: (t === "CASH" ? "1101-" : "1102-") + String(++nCash[t]).padStart(2, "0"), name: a.name, type: "ASSET", cashAccountId: a.id, control: true });
    }
    for (const [code, name, type] of COA_FIXED) out.push({ code, name, type, control: CONTROL_CODES.has(code) });
    for (const [cat] of EXPENSE_META) if (!["3201", "1401"].includes(EXP_ACC[cat])) out.push({ code: EXP_ACC[cat], name: cat, type: "EXPENSE" });
    out.push({ code: "5399", name: "مصروفات أخرى", type: "EXPENSE" });
    for (const a of S.ledger.accounts) out.push({ ...a, custom: true });
    return out.sort((a, b) => a.code.localeCompare(b.code));
  });
}
const accByCode = (code) => chartOfAccounts().find((a) => a.code === code);
const glCash = (accountId) => chartOfAccounts().find((a) => a.cashAccountId === accountId)?.code;
const accLabel = (code) => `${code} ${accByCode(code)?.name || "؟"}`;

/* سطر قيد: المبلغ الموجب مدين والسالب دائن */
const L = (acc, amount) => (amount >= 0 ? { acc, dr: amount, cr: 0 } : { acc, dr: 0, cr: -amount });
const REV_ACC = { SALE: "4101", RENTAL: "4201", FEES: "4301" };
const SRC_LABEL = { OPENING: "رصيد افتتاحي", INVOICE: "فاتورة", CREDIT: "إشعار دائن", PAYMENT: "سند قبض", ADVANCE: "خصم دفعة مقدمة", EXPENSE: "سند صرف", DEPOSIT: "تأمين", COGS: "تكلفة مبيعات", STOCK: "تسوية مخزون", MANUAL: "قيد يدوي", REVERSAL: "قيد عكسي" };

/** كل القيود المرحّلة (تلقائية + يدوية معتمدة) مرتبة بالتاريخ */
function journal() {
  return cached("journal", () => {
    ensureLedgerState();
    const E = [];
    const add = (src, key, at, memo, lines, extra = {}) => {
      // كل سطر يحمل المشروع (مركز التكلفة) والعميل (الأستاذ المساعد) من المستند نفسه
      const ls = lines.filter((l) => l.dr || l.cr).map((l) => ({ ...l, pj: extra.pj || null, cu: extra.cu || null }));
      if (ls.length) E.push({ id: "je-" + key, no: "JE-" + key, src, at, memo, lines: ls, auto: true, ...extra });
    };
    const opening = S.movements.filter((m) => m.type === "OPENING");
    const openAt = opening.length ? Math.min(...opening.map((m) => m.at)) : S.seededAt;
    for (const a of S.accounts) if (a.opening) add("OPENING", "OPEN-" + a.id, a.at || openAt, `رصيد افتتاحي — ${a.name}`, [L(glCash(a.id), a.opening), L("3101", -a.opening)]);
    const invOpen = opening.reduce((s, m) => s + m.qty * (byId(S.products, m.pid)?.cost || 0), 0);
    if (invOpen) add("OPENING", "OPEN-STOCK", openAt, "رصيد افتتاحي — المخزون والمعدات بالتكلفة", [L("1301", invOpen), L("3101", -invOpen)]);

    for (const i of S.invoices) {
      const rev = REV_ACC[i.kind] || "4301";
      const lines = [L("1201", i.total), L(rev, -i.taxable), L("2201", -i.vat)];
      const tag = { pj: i.projectId, cu: i.customerId };
      add("INVOICE", i.no, i.at, `فاتورة ${i.no} — ${custName(i.customerId)}`, lines, { link: "/invoices/" + i.id, ...tag });
      if (i.status === "CANCELLED") {
        const src = byId(S.sales, i.refId) || byId(S.rentals, i.refId);
        add("CREDIT", "CN-" + i.no, src?.cancelledAt || i.at, `إشعار دائن — إلغاء ${i.no}`, lines.map((l) => ({ acc: l.acc, dr: l.cr, cr: l.dr })), { link: "/invoices/" + i.id, ...tag });
      }
    }
    for (const p of S.payments) {
      if (!payLive(p)) continue;
      // BR-063: ما زاد عن المستحق يدخل «دفعات مقدمة من العملاء» ثم يُنقل للذمم عند خصمه من فاتورة إيجار
      const tag = { link: "/payments/" + p.id, pj: p.projectId, cu: p.customerId };
      const adv = p.advanceTotal || 0;
      add("PAYMENT", p.no, p.at, `سند قبض ${p.no} — ${custName(p.customerId)}`, [L(glCash(p.accountId), p.amount), L("1201", -(p.amount - adv)), ...(adv ? [L("2102", -adv)] : [])], tag);
      p.allocations.filter((a) => a.adv).forEach((a, k) => add("ADVANCE", `${p.no}-A${k + 1}`, a.at || p.at, `خصم دفعة مقدمة ${p.no} من الفاتورة ${byId(S.invoices, a.invoiceId)?.no || ""}`, [L("2102", a.amount), L("1201", -a.amount)], tag));
    }
    for (const e of S.expenses) if (e.status === "APPROVED") add("EXPENSE", e.pvNo || e.no, e.postedAt || e.at, `${e.cat}${e.payee ? " — " + e.payee : ""}${e.desc ? " — " + e.desc : ""}`, [L(expAccount(e.cat), e.amount), L(glCash(e.accountId), -e.amount)], { link: "/vouchers", pj: e.projectId });
    for (const d of S.deposits) {
      const r = byId(S.rentals, d.rentalId);
      const lines = d.kind === "RECEIVED" ? [L(glCash(d.accountId), d.amount), L("2101", -d.amount)] : d.kind === "REFUNDED" ? [L("2101", d.amount), L(glCash(d.accountId), -d.amount)] : [L("2101", d.amount), L("4302", -d.amount)];
      const depN = S.deposits.filter((x) => x.rentalId === d.rentalId).indexOf(d) + 1;
      add("DEPOSIT", `DEP-${r?.no || "R"}-${depN}`, d.at, `${({ RECEIVED: "تأمين مقبوض", REFUNDED: "رد تأمين", FORFEITED: "مصادرة تأمين" })[d.kind]} — عقد ${r?.no || ""}`, lines, { link: r ? "/rentals/" + r.id : null, pj: r?.projectId });
    }
    // حركات تغيّر كمية المخزون الكلية (بالتكلفة): تكلفة المبيعات، مرتجع البيع، التسويات
    const groups = new Map();
    for (const m of S.movements) {
      if (m.type === "OPENING" || m.type === "TRANSFER" || (m.from && m.to)) continue;
      const v = m.qty * (byId(S.products, m.pid)?.cost || 0) * (m.to ? 1 : -1);
      const key = m.saleId ? m.type + "-" + m.saleId : m.id;
      const g = groups.get(key) || { m, v: 0 };
      g.v += v;
      groups.set(key, g);
    }
    let adjN = 0;
    for (const [, { m, v }] of groups) {
      const s = m.saleId ? byId(S.sales, m.saleId) : null;
      const counter = m.type === "SALE_OUT" || m.type === "SALE_RETURN" ? "5101" : "5901";
      const key = s ? `COGS-${m.type === "SALE_RETURN" ? "RET-" : ""}${s.no}` : `ADJ-${isoDay(m.at)}-${++adjN}`;
      add(counter === "5101" ? "COGS" : "STOCK", key, m.at, s ? `${m.type === "SALE_RETURN" ? "مرتجع تكلفة" : "تكلفة"} البيع ${s.no}` : `تسوية مخزون — ${prodName(m.pid)}${m.reason ? " — " + m.reason : ""}`, [L("1301", v), L(counter, -v)], { link: s ? "/sales/" + s.id : "/inventory/" + m.pid, pj: s?.projectId });
    }
    for (const e of S.ledger.entries) if (e.status === "POSTED") E.push({ ...e, lines: e.lines.map((l) => ({ ...l, pj: l.pj || null, cu: null })), src: e.reverses ? "REVERSAL" : "MANUAL", link: "/ledger/" + e.id });
    return E.sort((a, b) => a.at - b.at || a.no.localeCompare(b.no));
  });
}
const entryTotal = (e) => e.lines.reduce((s, l) => s + l.dr, 0);
const isBalanced = (e) => e.lines.reduce((s, l) => s + l.dr - l.cr, 0) === 0 && entryTotal(e) > 0;

/** رصيد حساب (مدين موجب) حتى تاريخ، أو حركته بين تاريخين */
function glMoves(from = -Infinity, to = Infinity) {
  return cached(`glm-${from}-${to}`, () => {
    const m = {};
    for (const e of journal()) {
      if (e.at < from || e.at >= to) continue;
      for (const l of e.lines) {
        const x = (m[l.acc] ||= { dr: 0, cr: 0 });
        x.dr += l.dr;
        x.cr += l.cr;
      }
    }
    return m;
  });
}
function glBalance(code, until = Infinity) {
  const x = glMoves(-Infinity, until)[code];
  return x ? x.dr - x.cr : 0;
}
function trialBalance(from, to) {
  const before = glMoves(-Infinity, from),
    during = glMoves(from, to);
  const rows = chartOfAccounts().map((a) => {
    const o = before[a.code] ? before[a.code].dr - before[a.code].cr : 0;
    const d = during[a.code] || { dr: 0, cr: 0 };
    return { ...a, open: o, dr: d.dr, cr: d.cr, close: o + d.dr - d.cr };
  });
  const tot = rows.reduce((t, r) => ((t.dr += r.dr), (t.cr += r.cr), (t.closeDr += Math.max(0, r.close)), (t.closeCr += Math.max(0, -r.close)), t), { dr: 0, cr: 0, closeDr: 0, closeCr: 0 });
  const net = rows.filter((r) => r.type === "REVENUE").reduce((s, r) => s + r.cr - r.dr, 0) - rows.filter((r) => r.type === "EXPENSE").reduce((s, r) => s + r.dr - r.cr, 0);
  return { rows, tot, net };
}

/** مطابقة الدفاتر (BR-047): ترجع قائمة الفروقات — فارغة = مطابق */
function ledgerReconcile() {
  const diffs = [];
  const chk = (name, gl, book) => gl !== book && diffs.push(`${name}: القيود ${(gl / 100).toFixed(2)} ≠ الدفاتر ${(book / 100).toFixed(2)}`);
  for (const a of S.accounts) chk(a.name, glBalance(glCash(a.id)), accountBalance(a.id));
  chk("ذمم العملاء", glBalance("1201"), S.invoices.reduce((s, i) => s + invRemaining(i), 0));
  chk("ضريبة القيمة المضافة", -glBalance("2201"), S.invoices.filter((i) => i.status !== "CANCELLED").reduce((s, i) => s + i.vat, 0));
  chk("التأمينات", -glBalance("2101"), S.rentals.reduce((s, r) => s + depositHeld(r.id), 0));
  chk("الدفعات المقدمة", -glBalance("2102"), S.payments.filter(payLive).reduce((s, p) => s + (p.advance || 0), 0));
  chk("المخزون بالتكلفة", glBalance("1301"), S.products.reduce((s, p) => { const b = balAll(p.id); return s + STATES.reduce((q, k) => q + b[k], 0) * p.cost; }, 0));
  const tb = journal().reduce((t, e) => t + e.lines.reduce((s, l) => s + l.dr - l.cr, 0), 0);
  if (tb !== 0) diffs.push("مجموع المدين لا يساوي مجموع الدائن");
  return diffs;
}

/* ─── القيد اليدوي (BR-048) ─── */
function createJournalEntry(input, actor) {
  ensureLedgerState();
  if (!["OWNER", "FINANCE"].includes(actor.role)) throw new DomainError("القيود اليدوية للمالية والمالك فقط");
  const done = idem(input.idemKey);
  if (done) return byId(S.ledger.entries, done);
  const at = input.at || Date.now();
  if (dayNo(at) > dayNo(Date.now())) throw new DomainError("لا يُسجَّل قيد بتاريخ مستقبلي");
  assertOpenPeriod(at);
  const memo = (input.memo || "").trim();
  if (!memo) throw new DomainError("اكتب بيان القيد");
  const lines = (input.lines || []).filter((l) => l.acc || l.dr || l.cr).map((l) => ({ acc: l.acc, dr: Math.round(l.dr || 0), cr: Math.round(l.cr || 0), note: (l.note || "").trim(), pj: l.pj || null }));
  if (lines.length < 2) throw new DomainError("القيد يحتاج سطرين على الأقل");
  for (const l of lines) {
    const a = accByCode(l.acc);
    if (!a) throw new DomainError("اختر الحساب في كل سطر");
    if (isControl(l.acc)) throw new DomainError(`«${a.name}» حساب رقابي يتحرك من العمليات فقط (فواتير وسندات ومخزون) — سجّل العملية نفسها بدل القيد`);
    if (l.dr < 0 || l.cr < 0 || (l.dr > 0) === (l.cr > 0)) throw new DomainError("كل سطر إما مدين أو دائن بمبلغ موجب");
  }
  const dr = lines.reduce((s, l) => s + l.dr, 0),
    cr = lines.reduce((s, l) => s + l.cr, 0);
  if (dr !== cr) throw new DomainError(`القيد غير متوازن: المدين ${(dr / 100).toFixed(2)} والدائن ${(cr / 100).toFixed(2)}`);
  const e = { id: uid("jv"), no: nextNo("JV", at), at, memo, lines, status: actor.role === "OWNER" ? "POSTED" : "PENDING", createdBy: actor.id, decidedBy: actor.role === "OWNER" ? actor.id : null, decidedAt: actor.role === "OWNER" ? Date.now() : null, reverses: input.reverses || null };
  S.ledger.entries.push(e);
  if (e.status === "PENDING") S.approvals.push({ id: uid("ap"), type: "JOURNAL", entity: "JournalEntry", entityId: e.id, status: "PENDING", at: Date.now(), requestedBy: actor.id, amount: dr, summary: `قيد يدوي ${e.no} بمبلغ ${(dr / 100).toLocaleString("en-US")} ر.س — ${memo}` });
  remember(input.idemKey, e.id);
  audit(actor, "JOURNAL_CREATE", "JournalEntry", e.id, null, { no: e.no, amount: dr, status: e.status });
  touch();
  return e;
}
/** يُستدعى من مركز الموافقات */
function decideJournal(ap, decision, actor, at) {
  const e = byId(S.ledger.entries, ap.entityId);
  if (e.status !== "PENDING") throw new DomainError("تم البت في القيد مسبقًا");
  if (decision === "APPROVED") assertOpenPeriod(e.at);
  e.status = decision === "APPROVED" ? "POSTED" : "REJECTED";
  e.decidedBy = actor.id;
  e.decidedAt = at;
}
/** القيد المرحّل لا يُعدّل ولا يُحذف — يُعكس بقيد مقابل (المالك) */
function reverseJournalEntry(id, actor) {
  ensureLedgerState();
  if (actor.role !== "OWNER") throw new DomainError("عكس القيد صلاحية المالك");
  const e = byId(S.ledger.entries, id);
  if (!e || e.status !== "POSTED") throw new DomainError("يُعكس القيد المرحّل فقط");
  if (e.reversedBy) throw new DomainError("القيد معكوس مسبقًا");
  if (e.reverses) throw new DomainError("هذا قيد عكسي — لا يُعكس");
  const r = createJournalEntry({ memo: `عكس القيد ${e.no} — ${e.memo}`, lines: e.lines.map((l) => ({ acc: l.acc, dr: l.cr, cr: l.dr, note: l.note, pj: l.pj })), reverses: e.id, idemKey: "rev-" + e.id }, actor);
  e.reversedBy = r.id;
  touch();
  return r;
}
function addLedgerAccount(input, actor) {
  ensureLedgerState();
  if (actor.role !== "OWNER") throw new DomainError("إضافة الحسابات للمالك فقط");
  const name = (input.name || "").trim();
  if (!name) throw new DomainError("اكتب اسم الحساب");
  // إضافة تحت قسم فرعي في الشجرة: النوع من رقم القسم، والرقم = القسم + 51..99
  if (input.group) {
    if (!COA_GROUPS[input.group] || input.group.length !== 2) throw new DomainError("القسم غير موجود");
    input.type = Object.keys(ACC_TYPE_DIGIT).find((t) => ACC_TYPE_DIGIT[t] === input.group[0]);
  }
  if (!ACC_TYPE[input.type]) throw new DomainError("اختر نوع الحساب");
  if (chartOfAccounts().some((a) => a.name === name)) throw new DomainError("يوجد حساب بنفس الاسم");
  let code;
  if (input.group) {
    const used = new Set(chartOfAccounts().map((a) => a.code));
    let k = 51;
    while (used.has(input.group + k) && k < 99) k++;
    if (used.has(input.group + k)) throw new DomainError("امتلأ هذا القسم — أضف الحساب في قسم آخر");
    code = input.group + k;
  } else {
    const prefix = ACC_TYPE_DIGIT[input.type] + "9";
    const n = S.ledger.accounts.filter((a) => a.code.startsWith(prefix)).length + 1;
    code = prefix + String(n).padStart(2, "0");
  }
  const a = { code, name, type: input.type };
  S.ledger.accounts.push(a);
  audit(actor, "ACCOUNT_CREATE", "LedgerAccount", a.code, null, a);
  touch();
  return a;
}

/* ─── الصفحات ─── */
const drcr = (v) => (v > 0 ? `${money(v)} <span class="xs muted">مدين</span>` : v < 0 ? `${money(-v)} <span class="xs muted">دائن</span>` : `<span class="faint">—</span>`);
const accLink = (code) => `<a class="link" href="#/gl?acc=${code}"><span class="num">${code}</span> ${esc(accByCode(code)?.name || "؟")}</a>`;
function ledgerXlsx(name, rows) {
  saveBlob(new Blob([buildXlsx([{ name, rows }])], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${name}-${backupStamp()}.xlsx`);
  audit(ME, "EXPORT", "Ledger", name);
  touch();
  toast("تم تصدير الملف");
}

route("/ledger", ["ledger"], () => {
  const p = period();
  const all = journal().filter((e) => inRange(e.at, p.from, p.to));
  const pending = S.ledger.entries.filter((e) => e.status === "PENDING");
  const diffs = ledgerReconcile();
  const tot = all.reduce((s, e) => s + entryTotal(e), 0);
  UI.ledgerRows = all;
  return `${pageHead("القيود اليومية", `كل عملية في النظام تولّد قيدها تلقائيًا — ${p.label}`, `${periodBar()}<a class="btn primary" href="#/ledger/new">${ic("plus")}قيد يدوي</a><button class="btn" data-act="ledgerXlsx">${ic("download")}Excel</button>`)}
  <div class="alert ${diffs.length ? "danger" : "ok"}" style="margin-bottom:14px">${ic(diffs.length ? "alert" : "checkc")}<div>${diffs.length ? `<b>فروقات بين القيود والدفاتر:</b> ${diffs.map(esc).join(" · ")}` : `<b>القيود متوازنة ومطابقة للدفاتر:</b> الصندوق والبنوك، ذمم العملاء، الضريبة، التأمينات، والمخزون. ${all.length} قيد في الفترة بإجمالي ${money(tot)}.`}</div></div>
  ${pending.length ? `<div class="card card-b" style="margin-bottom:14px"><b>${ic("approve")} قيود يدوية بانتظار اعتماد المالك (${pending.length})</b><div class="col" style="gap:6px;margin-top:8px">${pending.map((e) => `<div class="row between small"><a class="link" href="#/ledger/${e.id}"><span class="num">${e.no}</span> — ${esc(e.memo)}</a><span>${money(entryTotal(e))}</span></div>`).join("")}</div></div>` : ""}
  ${table("ledger", [
    { key: "at", label: "التاريخ", value: (e) => e.at, render: (e) => `<span class="num">${fmtDate(e.at)}</span>` },
    { key: "no", label: "رقم القيد", text: (e) => e.no, render: (e) => `<a class="link num" href="#/ledger/${e.id}">${e.no}</a>` },
    { key: "src", label: "المصدر", text: (e) => SRC_LABEL[e.src] },
    { key: "m", label: "البيان", text: (e) => e.memo },
    { key: "acc", label: "الحسابات", text: (e) => e.lines.map((l) => accByCode(l.acc)?.name).join("، "), render: (e) => `<span class="xs muted">${esc(e.lines.map((l) => accByCode(l.acc)?.name).join(" ← "))}</span>` },
    { key: "amt", label: "المبلغ", value: entryTotal, render: (e) => money(entryTotal(e)) },
  ], all, { sort: "at", size: 20, filters: [{ key: "src", label: "المصدر", options: Object.entries(SRC_LABEL), match: (e, v) => e.src === v }] })}`;
});
ACTIONS.ledgerXlsx = () => ledgerXlsx("القيود اليومية", [["التاريخ", "رقم القيد", "المصدر", "البيان", "الحساب", "مدين", "دائن"], ...(UI.ledgerRows || []).flatMap((e) => e.lines.map((l) => [isoDay(e.at), e.no, SRC_LABEL[e.src], e.memo, accLabel(l.acc), l.dr / 100, l.cr / 100]))]);

route("/ledger/new", ["ledger"], () => {
  const f = (UI.jv ||= { at: isoDay(Date.now()), memo: "", lines: [{ acc: "", dr: 0, cr: 0 }, { acc: "", dr: 0, cr: 0 }], key: uid("jvk") });
  const dr = f.lines.reduce((s, l) => s + (l.dr || 0), 0),
    cr = f.lines.reduce((s, l) => s + (l.cr || 0), 0);
  const opts = (sel) => jvAccOptions(sel, "");
  return `${pageHead("قيد يومية يدوي", ME.role === "OWNER" ? "يُرحّل مباشرة باعتمادك" : "يُرسل لاعتماد المالك قبل الترحيل", "", `<a href="#/ledger">القيود اليومية</a>`)}
  <div class="card card-b"><div class="form-grid"><div class="field"><label>التاريخ</label><input type="date" class="input" value="${f.at}" max="${isoDay(Date.now())}" data-act-change="jvSet" data-k="at"></div><div class="field" style="grid-column:span 2"><label>البيان</label><input class="input" id="jv-memo" value="${esc(f.memo)}" placeholder="مثال: إهلاك المعدات لشهر نوفمبر" data-act-input="jvSet" data-k="memo"></div></div>
  <div class="tbl-wrap" style="margin-top:12px"><table class="tbl"><thead><tr><th>الحساب</th><th>مدين</th><th>دائن</th><th>المشروع (اختياري)</th><th>ملاحظة</th><th></th></tr></thead><tbody>${f.lines.map((l, i) => `<tr><td><input class="input jv-find" id="jv-find-${i}" placeholder="ابحث باسم الحساب أو رقمه…" autocomplete="off" data-act-input="jvFind" data-i="${i}" style="height:32px;margin-bottom:6px"><select class="select" data-act-change="jvLine" data-i="${i}" data-k="acc">${opts(l.acc)}</select></td><td><input class="input num" id="jv-dr-${i}" value="${l.dr ? l.dr / 100 : ""}" placeholder="0.00" data-act-input="jvLine" data-i="${i}" data-k="dr"></td><td><input class="input num" id="jv-cr-${i}" value="${l.cr ? l.cr / 100 : ""}" placeholder="0.00" data-act-input="jvLine" data-i="${i}" data-k="cr"></td><td><select class="select" data-act-change="jvLine" data-i="${i}" data-k="pj"><option value="">— بلا مشروع —</option>${S.customers.filter((c) => S.projects.some((p) => p.customerId === c.id)).map((c) => `<optgroup label="${esc(c.name)}">${S.projects.filter((p) => p.customerId === c.id).map((p) => `<option value="${p.id}" ${p.id === l.pj ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</optgroup>`).join("")}</select></td><td><input class="input" value="${esc(l.note || "")}" data-act-input="jvLine" data-i="${i}" data-k="note"></td><td>${f.lines.length > 2 ? `<button class="icon-btn" data-act="jvDel" data-i="${i}" aria-label="حذف السطر">${ic("x")}</button>` : ""}</td></tr>`).join("")}</tbody>
  <tfoot><tr><td class="bold">الإجمالي</td><td class="bold" id="jv-tdr">${money(dr)}</td><td class="bold" id="jv-tcr">${money(cr)}</td><td colspan="3" id="jv-bal">${dr === cr && dr > 0 ? badge("APPROVED", "متوازن") : badge("REJECTED", `الفرق ${nf2.format(Math.abs(dr - cr) / 100)}`)}</td></tr></tfoot></table></div>
  <div class="row" style="margin-top:12px"><button class="btn" data-act="jvAdd">${ic("plus")}سطر</button><span class="grow"></span><button class="btn primary" data-act="jvSave" data-label="حفظ القيد">${ic("check")}حفظ القيد</button></div>
  <div class="hint" style="margin-top:10px">حسابات الصندوق والبنوك وذمم العملاء والمخزون والتأمينات والضريبة لا تظهر هنا: تتحرك فقط من العمليات نفسها حتى تبقى مطابقة للدفاتر.</div></div>`;
});
/** قائمة حسابات القيد اليدوي (بلا الحسابات الرقابية)، مصفّاة بالبحث بالاسم أو الرقم */
function jvAccOptions(sel, q) {
  const n = normText(q || "");
  const accs = chartOfAccounts().filter((a) => !isControl(a.code) && (!n || a.code.startsWith(q.trim()) || normText(a.name).includes(n) || a.code === sel));
  const groups = Object.keys(ACC_TYPE)
    .map((t) => [t, accs.filter((a) => a.type === t)])
    .filter(([, list]) => list.length);
  return `<option value="">${n ? (accs.length ? `— ${accs.length} حساب مطابق —` : "— لا حساب مطابق —") : "— اختر الحساب —"}</option>${groups
    .map(([t, list]) => `<optgroup label="${ACC_TYPE[t]}">${list.map((a) => `<option value="${a.code}" ${a.code === sel ? "selected" : ""}>${a.code} ${esc(a.name)}</option>`).join("")}</optgroup>`)
    .join("")}`;
}
ACTIONS.jvFind = (el) => {
  const i = +el.dataset.i;
  const l = UI.jv.lines[i];
  const sel = document.querySelector(`select[data-i="${i}"][data-k="acc"]`);
  if (!sel) return;
  sel.innerHTML = jvAccOptions(l.acc, el.value);
  // حساب واحد مطابق يُختار مباشرة
  const real = [...sel.options].filter((o) => o.value);
  if (real.length === 1 && el.value.trim()) {
    sel.value = real[0].value;
    l.acc = real[0].value;
  }
};
ACTIONS.jvSet = (el) => (UI.jv[el.dataset.k] = el.value);
ACTIONS.jvLine = (el) => {
  const l = UI.jv.lines[+el.dataset.i];
  const k = el.dataset.k;
  if (k === "dr" || k === "cr") {
    l[k] = parseMoney(el.value);
    if (l[k]) l[k === "dr" ? "cr" : "dr"] = 0;
    const o = document.getElementById(`jv-${k === "dr" ? "cr" : "dr"}-${el.dataset.i}`);
    if (o && l[k]) o.value = "";
    const dr = UI.jv.lines.reduce((s, x) => s + (x.dr || 0), 0),
      cr = UI.jv.lines.reduce((s, x) => s + (x.cr || 0), 0);
    const set = (id, h) => { const n = document.getElementById(id); if (n) n.innerHTML = h; };
    set("jv-tdr", money(dr));
    set("jv-tcr", money(cr));
    set("jv-bal", dr === cr && dr > 0 ? badge("APPROVED", "متوازن") : badge("REJECTED", `الفرق ${nf2.format(Math.abs(dr - cr) / 100)}`));
  } else l[k] = el.value;
};
ACTIONS.jvAdd = () => (UI.jv.lines.push({ acc: "", dr: 0, cr: 0 }), render());
ACTIONS.jvDel = (el) => (UI.jv.lines.splice(+el.dataset.i, 1), render());
ACTIONS.jvSave = (el) =>
  runAction(el, () => {
    const f = UI.jv;
    const e = createJournalEntry({ at: parseDay(f.at) + 12 * 3600000, memo: f.memo, lines: f.lines, idemKey: f.key }, ME);
    UI.jv = null;
    go("/ledger/" + e.id);
    return e;
  }, ME.role === "OWNER" ? "تم ترحيل القيد" : "أُرسل القيد لاعتماد المالك");

route("/ledger/:id", ["ledger"], ({ id }) => {
  const e = journal().find((x) => x.id === id) || byId(S.ledger.entries, id);
  if (!e) throw new DomainError("القيد غير موجود");
  const tot = entryTotal(e);
  const st = e.auto ? badge("APPROVED", "مرحّل تلقائيًا") : e.status === "POSTED" ? badge("APPROVED", "مرحّل") : e.status === "PENDING" ? badge("PENDING_APPROVAL", "بانتظار الاعتماد") : badge("REJECTED", "مرفوض");
  const canRev = !e.auto && ME.role === "OWNER" && e.status === "POSTED" && !e.reversedBy && !e.reverses;
  return `${pageHead(`قيد ${e.no}`, esc(e.memo), `${pdfBtn("#je-sheet", "قيد " + e.no)}${canRev ? `<button class="btn danger" data-act="jvReverse" data-id="${e.id}">${ic("undo")}عكس القيد</button>` : ""}`, `<a href="#/ledger">القيود اليومية</a>`)}
  <div class="card card-b" id="je-sheet"><div class="row between wrap" style="margin-bottom:10px"><div class="col" style="gap:4px"><b>سقالات البرق — قيد يومية</b><span class="small muted">رقم <span class="num">${e.no}</span> · التاريخ <span class="num">${fmtDate(e.at)}</span> · ${SRC_LABEL[e.src] || "قيد يدوي"}</span></div>${st}</div>
  <div class="tbl-wrap"><table class="tbl"><thead><tr><th>الحساب</th><th>مدين</th><th>دائن</th><th>ملاحظة</th></tr></thead><tbody>${e.lines.map((l) => `<tr><td>${accLink(l.acc)}</td><td>${l.dr ? money(l.dr) : ""}</td><td>${l.cr ? money(l.cr) : ""}</td><td class="small muted">${esc(l.note || "")}</td></tr>`).join("")}</tbody><tfoot><tr><td class="bold">الإجمالي</td><td class="bold">${money(tot)}</td><td class="bold">${money(e.lines.reduce((s, l) => s + l.cr, 0))}</td><td></td></tr></tfoot></table></div>
  <div class="small muted" style="margin-top:10px;line-height:2">${e.auto ? `قيد تلقائي من ${SRC_LABEL[e.src]}${e.link ? ` · <a class="link no-pdf" href="#${e.link}">فتح المستند</a>` : ""}` : `أنشأه: ${esc(userName(e.createdBy))}${e.decidedBy ? ` · ${e.status === "REJECTED" ? "رفضه" : "اعتمده"}: ${esc(userName(e.decidedBy))} <span class="num">${fmtDT(e.decidedAt)}</span>` : ""}${e.reverses ? ` · يعكس القيد <a class="link" href="#/ledger/${e.reverses}">${byId(S.ledger.entries, e.reverses)?.no}</a>` : ""}${e.reversedBy ? ` · عُكس بالقيد <a class="link" href="#/ledger/${e.reversedBy}">${byId(S.ledger.entries, e.reversedBy)?.no}</a>` : ""}`}</div></div>`;
});
ACTIONS.jvReverse = (el) =>
  confirmDialog("عكس القيد", "يُنشأ قيد مقابل بنفس المبالغ بالعكس ويُرحّل فورًا. القيد الأصلي يبقى كما هو في السجل.", () => {
    try {
      const r = reverseJournalEntry(el.dataset.id, ME);
      closeModal();
      toast("تم عكس القيد");
      go("/ledger/" + r.id);
    } catch (e) {
      toast(e.message, "err");
    }
  }, { yes: "عكس القيد" });

route("/coa", ["ledger"], () => {
  const accs = chartOfAccounts();
  return `${pageHead("دليل الحسابات", "الرصيد الحالي لكل حساب من القيود. الحسابات المقفلة تتحرك من العمليات فقط", ME.role === "OWNER" ? `<button class="btn primary" data-act="coaAdd">${ic("plus")}حساب جديد</button>` : "")}
  <div class="grid g2">${Object.keys(ACC_TYPE).map((t) => { const list = accs.filter((a) => a.type === t); const sum = list.reduce((s, a) => s + glBalance(a.code), 0); return `<div class="card"><div class="card-h"><h3>${ACC_TYPE[t]}</h3><span class="chip">${drcr(sum)}</span></div><div class="card-b col" style="gap:6px">${list.map((a) => `<div class="row between small"><span class="row">${a.control ? `<span title="حساب رقابي" style="color:var(--faint)">${ic("shield").replace("<svg", '<svg style="width:14px;height:14px"')}</span>` : ""}${accLink(a.code)}</span><span>${drcr(glBalance(a.code))}</span></div>`).join("")}</div></div>`; }).join("")}</div>`;
});
ACTIONS.coaAdd = (el) => {
  const g = el?.dataset?.g || "";
  UI.coa = { name: "", type: "EXPENSE", group: g };
  openModal(g ? `حساب جديد تحت «${COA_GROUPS[g]}»` : "حساب جديد", () => `<div class="form-grid"><div class="field"><label>اسم الحساب</label><input class="input" id="coa-n" data-act-input="coaSet" data-k="name" placeholder="مثال: إهلاك المعدات"></div>${g ? `<div class="field"><label>القسم</label><input class="input" value="${g} ${esc(COA_GROUPS[g])} — ${ACC_TYPE[Object.keys(ACC_TYPE_DIGIT).find((t) => ACC_TYPE_DIGIT[t] === g[0])]}" disabled></div></div><div class="hint">يُعطى الرقم تلقائيًا داخل القسم.</div>` : `<div class="field"><label>النوع</label><select class="select" data-act-change="coaSet" data-k="type">${Object.entries(ACC_TYPE).map(([k, v]) => `<option value="${k}" ${k === "EXPENSE" ? "selected" : ""}>${v}</option>`).join("")}</select></div></div><div class="hint">يُعطى الرقم تلقائيًا.</div>`}`, `<button class="btn primary" data-act="coaSave" data-label="حفظ">حفظ</button>`);
};
ACTIONS.coaSet = (el) => (UI.coa[el.dataset.k] = el.value);
ACTIONS.coaSave = (el) => runAction(el, () => { const a = addLedgerAccount(UI.coa, ME); closeModal(); render(); return a; }, "تمت إضافة الحساب");

/** دفتر الأستاذ لحساب واحد في فترة: رصيد أول المدة + كل سطر قيد عليه + الرصيد المتحرك */
function accountLedger(code, from, to) {
  const open = glBalance(code, from);
  let run = open;
  const rows = journal()
    .filter((e) => inRange(e.at, from, to))
    .flatMap((e) => e.lines.filter((l) => l.acc === code).map((l) => ({ e, l, bal: (run += l.dr - l.cr) })));
  return { code, open, rows, close: run, dr: rows.reduce((s, r) => s + r.l.dr, 0), cr: rows.reduce((s, r) => s + r.l.cr, 0) };
}
function ledgerTable(g, showName) {
  const a = accByCode(g.code);
  const body = g.rows.map(({ e, l, bal }) => `<tr><td class="num">${fmtDate(e.at)}</td><td><a class="link num" href="#/ledger/${e.id}">${e.no}</a></td><td>${esc(e.memo)}${l.note ? `<div class="xs muted">${esc(l.note)}</div>` : ""}</td><td>${l.dr ? money(l.dr) : ""}</td><td>${l.cr ? money(l.cr) : ""}</td><td>${drcr(bal)}</td></tr>`).join("");
  return `<div class="tbl-wrap"><table class="tbl">${showName ? `<caption style="text-align:right;padding:10px 12px;font-weight:700">${accLink(g.code)} <span class="xs muted">· ${ACC_TYPE[a.type]}</span></caption>` : ""}<thead><tr><th>التاريخ</th><th>القيد</th><th>البيان</th><th>مدين</th><th>دائن</th><th>الرصيد</th></tr></thead><tbody><tr><td colspan="5" class="bold">رصيد أول المدة</td><td>${drcr(g.open)}</td></tr>${body || `<tr><td colspan="6" class="muted center">لا حركة في الفترة</td></tr>`}</tbody><tfoot><tr><td colspan="3" class="bold">رصيد آخر المدة</td><td class="bold">${money(g.dr)}</td><td class="bold">${money(g.cr)}</td><td class="bold">${drcr(g.close)}</td></tr></tfoot></table></div>`;
}
const ledgerXlsxRows = (groups) => [["رمز الحساب", "الحساب", "التاريخ", "القيد", "البيان", "مدين", "دائن", "الرصيد (مدين +)"], ...groups.flatMap((g) => { const n = accByCode(g.code).name; return [[g.code, n, "", "", "رصيد أول المدة", "", "", g.open / 100], ...g.rows.map(({ e, l, bal }) => [g.code, n, isoDay(e.at), e.no, e.memo, l.dr / 100, l.cr / 100, bal / 100]), [g.code, n, "", "", "رصيد آخر المدة", g.dr / 100, g.cr / 100, g.close / 100]]; })];

/** صفحة دفتر الأستاذ: حساب واحد أو كل الحسابات التي لها رصيد أو حركة */
function glPage(q) {
  const p = period();
  const code = q.acc && accByCode(q.acc) ? q.acc : "";
  const groups = code ? [accountLedger(code, p.from, p.to)] : chartOfAccounts().map((a) => accountLedger(a.code, p.from, p.to)).filter((g) => g.open || g.rows.length);
  UI.glExport = groups;
  const accs = chartOfAccounts();
  const picker = `<select class="select" data-act-change="glPick" aria-label="الحساب" style="min-width:240px"><option value="">كل الحسابات</option>${Object.keys(ACC_TYPE).map((t) => `<optgroup label="${ACC_TYPE[t]}">${accs.filter((a) => a.type === t).map((a) => `<option value="${a.code}" ${a.code === code ? "selected" : ""}>${a.code} ${esc(a.name)}</option>`).join("")}</optgroup>`).join("")}</select>`;
  const title = code ? `دفتر الأستاذ — ${esc(accByCode(code).name)}` : "دفتر الأستاذ العام";
  return `${pageHead(title, `${code ? `الحساب <span class="num">${code}</span> · ` : `${groups.length} حساب · `}${p.label}`, `${periodBar()}${picker}${pdfBtn("#gl-sheet", title.replace(/<[^>]+>/g, ""))}<button class="btn" data-act="glXlsx">${ic("download")}Excel</button>`)}
  <div class="card" id="gl-sheet">${groups.length ? groups.map((g) => ledgerTable(g, !code)).join('<div style="height:18px"></div>') : emptyBox("لا أرصدة ولا حركة في الفترة", "doc")}</div>`;
}
route("/gl", ["ledger"], (_, q) => glPage(q));
ACTIONS.glPick = (el) => go("/gl" + (el.value ? "?acc=" + el.value : ""));
ACTIONS.glXlsx = () => ledgerXlsx("دفتر الأستاذ", ledgerXlsxRows(UI.glExport || []));
route("/coa/:code", ["ledger"], ({ code }) => {
  if (!accByCode(code)) throw new DomainError("الحساب غير موجود");
  return glPage({ acc: code });
});

route("/trial", ["ledger"], () => {
  const p = period();
  const tb = trialBalance(p.from, p.to);
  const rows = tb.rows.filter((r) => r.open || r.dr || r.cr || r.close);
  UI.trial = { tb, rows, label: p.label };
  const ok = tb.tot.dr === tb.tot.cr && tb.tot.closeDr === tb.tot.closeCr;
  return `${pageHead("ميزان المراجعة", `أرصدة كل الحسابات وحركتها — ${p.label}`, `${periodBar()}${pdfBtn("#tb-sheet", "ميزان المراجعة", true)}<button class="btn" data-act="trialXlsx">${ic("download")}Excel</button>`)}
  <div class="grid g3" style="margin-bottom:14px"><div class="card card-b"><div class="small muted">الإيرادات − المصروفات للفترة</div><div class="bold" style="font-size:22px">${money(tb.net)}</div><div class="xs muted">${tb.net >= 0 ? "ربح" : "خسارة"} قبل الإهلاك والتسويات اليدوية</div></div><div class="card card-b"><div class="small muted">حركة الفترة</div><div class="bold">${money(tb.tot.dr)} مدين = ${money(tb.tot.cr)} دائن</div></div><div class="card card-b"><div class="small muted">التوازن</div><div>${ok ? badge("APPROVED", "الميزان متوازن") : badge("REJECTED", "غير متوازن")}</div></div></div>
  <div class="card" id="tb-sheet"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>الحساب</th><th>أول المدة</th><th>حركة مدينة</th><th>حركة دائنة</th><th>رصيد مدين</th><th>رصيد دائن</th></tr></thead><tbody>${Object.keys(ACC_TYPE).map((t) => { const g = rows.filter((r) => r.type === t); return g.length ? `<tr><td colspan="6" class="bold" style="background:var(--bg-2)">${ACC_TYPE[t]}</td></tr>${g.map((r) => `<tr><td>${accLink(r.code)}</td><td>${drcr(r.open)}</td><td>${r.dr ? money(r.dr) : ""}</td><td>${r.cr ? money(r.cr) : ""}</td><td>${r.close > 0 ? money(r.close) : ""}</td><td>${r.close < 0 ? money(-r.close) : ""}</td></tr>`).join("")}` : ""; }).join("")}</tbody>
  <tfoot><tr><td class="bold">الإجمالي</td><td></td><td class="bold">${money(tb.tot.dr)}</td><td class="bold">${money(tb.tot.cr)}</td><td class="bold">${money(tb.tot.closeDr)}</td><td class="bold">${money(tb.tot.closeCr)}</td></tr></tfoot></table></div></div>`;
});
ACTIONS.trialXlsx = () => {
  const { rows, tb } = UI.trial;
  ledgerXlsx("ميزان المراجعة", [["الرمز", "الحساب", "النوع", "أول المدة", "حركة مدينة", "حركة دائنة", "رصيد مدين", "رصيد دائن"], ...rows.map((r) => [r.code, r.name, ACC_TYPE[r.type], r.open / 100, r.dr / 100, r.cr / 100, Math.max(0, r.close) / 100, Math.max(0, -r.close) / 100]), ["", "الإجمالي", "", "", tb.tot.dr / 100, tb.tot.cr / 100, tb.tot.closeDr / 100, tb.tot.closeCr / 100]]);
};

/* ─── الشجرة المحاسبية: الأقسام والحسابات بمستوياتها وأرصدتها (من نفس القيود) ─── */
function coaTree() {
  const accs = chartOfAccounts();
  const root = Object.keys(ACC_TYPE).map((t) => ({ key: ACC_TYPE_DIGIT[t], name: ACC_TYPE[t], type: t, level: 1, children: [] }));
  const find = (list, key) => list.find((n) => n.key === key);
  for (const a of accs) {
    const l1 = find(root, a.code[0]);
    const k2 = a.code.slice(0, 2);
    let g = find(l1.children, k2);
    if (!g) l1.children.push((g = { key: k2, name: COA_GROUPS[k2] || "أخرى", type: l1.type, level: 2, children: [] }));
    let parent = g;
    const k3 = a.code.includes("-") ? a.code.split("-")[0] : null;
    if (k3) {
      parent = find(g.children, k3);
      if (!parent) g.children.push((parent = { key: k3, name: COA_SUB[k3] || k3, type: l1.type, level: 3, children: [] }));
    }
    parent.children.push({ key: a.code, name: a.name, type: a.type, level: parent.level + 1, acc: a, bal: glBalance(a.code) });
  }
  const sumUp = (n) => (n.acc ? n.bal : (n.bal = n.children.reduce((s, c) => s + sumUp(c), 0)));
  root.forEach(sumUp);
  // الأقسام الفرعية الفارغة تظهر أيضًا ليضيف المالك تحتها
  for (const [k, name] of Object.entries(COA_GROUPS)) {
    const l1 = find(root, k[0]);
    if (!find(l1.children, k)) l1.children.push({ key: k, name, type: l1.type, level: 2, children: [], bal: 0 });
  }
  for (const r of root) r.children.sort((a, b) => a.key.localeCompare(b.key));
  return root;
}

route("/coa-tree", ["ledger"], () => {
  const st = (UI.tree ||= { open: new Set(["1", "2", "3", "4", "5"]), q: "" });
  const tree = coaTree();
  const q = normText(st.q);
  const match = (n) => !q || (n.acc && (normText(n.name).includes(q) || n.key.startsWith(st.q.trim()))) || (n.children || []).some(match);
  const side = (b) => (b > 0 ? "مدين" : b < 0 ? "دائن" : "—");
  const rows = [];
  const walk = (n) => {
    if (!match(n)) return;
    const hasKids = !n.acc && n.children.length;
    const open = q || st.open.has(n.key);
    const pad = (n.level - 1) * 26;
    const toggle = !n.acc ? `<button class="tree-tg" data-act="treeTg" data-k="${n.key}" aria-expanded="${!!open}" ${hasKids ? "" : "disabled"}>${hasKids ? (open ? "▾" : "◂") : "·"}</button>` : `<span class="tree-tg leaf">•</span>`;
    const add = !n.acc && n.level === 2 && ME.role === "OWNER" ? `<button class="btn sm ghost" data-act="coaAdd" data-g="${n.key}" title="حساب جديد تحت هذا القسم">${ic("plus")}حساب</button>` : "";
    rows.push(
      `<tr class="tree-l${n.level}${n.acc ? " click" : ""}"${n.acc ? ` data-go="/coa/${n.key}"` : ""}><td><div class="row" style="padding-inline-start:${pad}px;gap:6px">${toggle}<span class="num xs muted" style="min-width:58px">${n.key}</span><span>${esc(n.name)}${n.acc?.control ? ` <span class="badge b-gray" title="يتحرك من العمليات فقط">رقابي</span>` : ""}${n.acc?.custom ? ` <span class="badge b-blue">مضاف</span>` : ""}</span></div></td><td class="num">${n.bal ? money(Math.abs(n.bal)) : '<span class="faint">0.00</span>'}</td><td class="small">${side(n.bal)}</td><td>${add}</td></tr>`,
    );
    if (open && !n.acc) n.children.forEach(walk);
  };
  tree.forEach(walk);
  const totDr = tree.reduce((s, n) => s + (n.bal > 0 ? n.bal : 0), 0),
    totCr = tree.reduce((s, n) => s + (n.bal < 0 ? -n.bal : 0), 0);
  return `${pageHead("الشجرة المحاسبية", "الحسابات بمستوياتها: القسم الرئيسي ← القسم الفرعي ← الحساب، ورصيد كل مستوى من القيود", `<button class="btn" data-act="treeAll" data-v="1">${ic("plus")}فتح الكل</button><button class="btn" data-act="treeAll" data-v="0">طي الكل</button>`)}
  <div class="card"><div class="card-h"><div class="search" style="max-width:360px;flex:1"><input class="input" id="tree-q" placeholder="ابحث عن حساب بالاسم أو الرقم…" value="${esc(st.q)}" data-act-input="treeQ" autocomplete="off">${ic("search")}</div><span class="chip">${totDr === totCr ? "المدين = الدائن" : "غير متوازن"}</span></div>
  <div class="tbl-wrap"><table class="tbl tree"><thead><tr><th>الحساب</th><th>الرصيد</th><th>طبيعته</th><th></th></tr></thead><tbody>${rows.join("") || `<tr><td colspan="4">${emptyBox("لا حساب مطابق", "search")}</td></tr>`}</tbody>
  <tfoot><tr><td>إجمالي الأرصدة المدينة / الدائنة</td><td class="num">${money(totDr)} / ${money(totCr)}</td><td colspan="2"></td></tr></tfoot></table></div></div>
  <div class="hint" style="margin-top:10px">الحسابات «الرقابية» (الصندوق والبنوك والذمم والمخزون والتأمينات والضريبة) تتحرك من العمليات فقط. اضغط أي حساب لفتح تفاصيله وحركته.${ME.role === "OWNER" ? " زر «حساب» بجانب القسم الفرعي يضيف حسابًا تحته برقم تلقائي." : ""}</div>`;
});
Object.assign(ACTIONS, {
  treeTg: (el) => {
    const o = UI.tree.open;
    o.has(el.dataset.k) ? o.delete(el.dataset.k) : o.add(el.dataset.k);
    render();
  },
  treeAll: (el) => {
    UI.tree.open = el.dataset.v === "1" ? new Set(coaTree().flatMap((n) => [n.key, ...n.children.map((c) => c.key), ...n.children.flatMap((c) => c.children.filter((x) => !x.acc).map((x) => x.key))])) : new Set();
    render();
  },
  treeQ: (el) => {
    UI.tree.q = el.value;
    render();
    setTimeout(() => {
      const i = document.getElementById("tree-q");
      if (i) (i.focus(), i.setSelectionRange(i.value.length, i.value.length));
    });
  },
});
