/* ═══════════ المالية: الفواتير، سندات القبض، الحسابات، المصروفات، الموافقات، اليومية ═══════════ */
"use strict";

function invoicesTable(id, rows, opts = {}) {
  const today = dayNo(Date.now());
  return table(
    id,
    [
      { key: "no", label: "رقم الفاتورة", text: (i) => i.no, render: (i) => `<a class="link num" href="#/invoices/${i.id}">${i.no}</a>` },
      { key: "kind", label: "النوع", text: (i) => ({ SALE: "بيع", RENTAL: "إيجار", FEES: "صيانة/تعويض" })[i.kind] },
      { key: "at", label: "التاريخ", value: (i) => i.at, text: (i) => fmtDate(i.at), render: (i) => dateNum(i.at) },
      { key: "c", label: "العميل", text: (i) => custName(i.customerId), render: (i) => esc(custName(i.customerId)) + blMark(i.customerId) },
      { key: "p", label: "المشروع", text: (i) => projName(i.projectId) },
      { key: "t", label: "الإجمالي", value: (i) => i.total, render: (i) => sar(i.total) },
      { key: "paid", label: "المدفوع", value: invPaid, render: (i) => sar(invPaid(i)) },
      { key: "rem", label: "المتبقي", value: invRemaining, render: (i) => (invRemaining(i) ? `<b>${sar(invRemaining(i))}</b>` : '<span class="faint">0.00</span>') },
      { key: "due", label: "الاستحقاق", value: (i) => i.due, text: (i) => fmtDate(i.due), render: (i) => dateNum(i.due) },
      { key: "late", label: "التأخير", value: (i) => (invStatus(i) === "OVERDUE" ? today - dayNo(i.due) : 0), render: (i) => (invStatus(i) === "OVERDUE" ? `<span class="badge b-red">${today - dayNo(i.due)} يوم</span>` : "—") },
      { key: "seller", label: "البائع", text: (i) => userName(i.sellerId) },
      { key: "st", label: "الحالة", text: (i) => BADGES[invStatus(i)][0], render: (i) => badge(invStatus(i)) },
      { key: "z", label: "الهيئة", text: (i) => ZATCA_BADGE[i.zatca?.status]?.[0] || "", render: (i) => zBadge(i.zatca) },
      { key: "act", label: "", search: false, text: () => "", render: (i) => (can(ME, "payments.create") && invRemaining(i) > 0 ? `<button class="btn sm" data-act="pay" data-inv="${i.id}">${ic("cash")}تحصيل</button>` : "") },
    ],
    rows,
    {
      sort: "at",
      rowLink: (i) => "/invoices/" + i.id,
      hidden: ["seller", "p"],
      filters: [
        { key: "st", label: "الحالة", options: [["PAID", "مدفوعة"], ["PARTIAL", "جزئي"], ["UNPAID", "غير مدفوعة"], ["OVERDUE", "متأخرة"]], match: (i, v) => invStatus(i) === v },
        { key: "z", label: "الهيئة", options: Object.entries(ZATCA_BADGE).map(([k, v]) => [k, v[0]]), match: (i, v) => i.zatca?.status === v },
        { key: "kind", label: "النوع", options: [["SALE", "بيع"], ["RENTAL", "إيجار"], ["FEES", "صيانة"]], match: (i, v) => i.kind === v },
      ],
      footer: (c, data) => (c.key === "t" ? sar(data.reduce((a, i) => a + i.total, 0)) : c.key === "paid" ? sar(data.reduce((a, i) => a + invPaid(i), 0)) : c.key === "rem" ? sar(data.reduce((a, i) => a + invRemaining(i), 0)) : c.key === "no" ? "الإجمالي (كل النتائج)" : ""),
      ...opts,
    },
  );
}
function paymentsTable(id, rows) {
  return table(
    id,
    [
      { key: "no", label: "رقم السند", text: (p) => p.no, render: (p) => `<a class="link num" href="#/payments/${p.id}">${p.no}</a>` },
      { key: "at", label: "التاريخ", value: (p) => p.at, text: (p) => fmtDate(p.at), render: (p) => `<span class="num">${fmtDT(p.at)}</span>` },
      { key: "rep", label: "المندوب", text: (p) => p.repName || "—", render: (p) => (p.repName ? `<b>${esc(p.repName)}</b>` : "—") },
      { key: "c", label: "العميل", text: (p) => custName(p.customerId), render: (p) => esc(custName(p.customerId)) + blMark(p.customerId) },
      { key: "p", label: "المشروع", text: (p) => projName(p.projectId) },
      { key: "amt", label: "المبلغ", value: (p) => p.amount, render: (p) => `<b>${sar(p.amount)}</b>` },
      { key: "m", label: "الطريقة", text: (p) => METHOD[p.method] },
      { key: "acc", label: "الحساب", text: (p) => accName(p.accountId) },
      { key: "inv", label: "الفواتير", text: (p) => p.allocations.map((a) => byId(S.invoices, a.invoiceId).no).join("، "), render: (p) => `<span class="num small">${p.allocations.map((a) => byId(S.invoices, a.invoiceId).no).join("، ")}</span>` },
      { key: "ref", label: "المرجع", text: (p) => p.ref || "" },
      { key: "by", label: "سجّله", text: (p) => userName(p.recordedBy) },
      { key: "st", label: "الحالة", text: (p) => PAY_BADGE[p.status || "POSTED"][0], render: payBadge },
    ],
    rows,
    {
      sort: "at",
      rowLink: (p) => "/payments/" + p.id,
      hidden: ["ref", "inv"],
      filters: [
        { key: "rep", label: "المندوب", options: S.reps.map((r) => [r.id, r.name]), match: (p, v) => p.repId === v },
        { key: "acc", label: "الحساب", options: S.accounts.map((a) => [a.id, a.name]), match: (p, v) => p.accountId === v },
        { key: "m", label: "الطريقة", options: Object.entries(METHOD), match: (p, v) => p.method === v },
        { key: "st", label: "الحالة", options: Object.entries(PAY_BADGE).map(([k, v]) => [k, v[0]]), match: (p, v) => (p.status || "POSTED") === v },
        { key: "d", label: "الفترة", options: [["today", "اليوم"], ["7", "آخر 7 أيام"], ["30", "آخر 30 يومًا"]], match: (p, v) => (v === "today" ? dayNo(p.at) === dayNo(Date.now()) : Date.now() - p.at < +v * DAY) },
      ],
      footer: (c, data) => (c.key === "amt" ? sar(data.filter(payLive).reduce((a, p) => a + p.amount, 0)) : c.key === "no" ? "الإجمالي المرحّل" : ""),
    },
  );
}

route("/invoices", ["invoices", "invoices.own"], (_, query) => {
  const rows = S.invoices.filter((i) => canSeeInvoice(ME, i));
  if (query.f && query.f !== "open") {
    TBL.invoices ||= { q: "", sort: "at", dir: "desc", page: 0, size: 12, hidden: new Set(["seller", "p"]), filters: {} };
    TBL.invoices.filters.st = query.f;
  }
  const list = query.f === "open" ? rows.filter((i) => invRemaining(i) > 0) : rows;
  return `${pageHead(ME.role === "SELLER" ? "فواتير عملياتي" : "الفواتير", `${list.length} فاتورة — كل عملية مؤكدة تصدر لها فاتورة ضريبية تلقائيًا${query.f === "open" ? ' · <a class="link" href="#/invoices">عرض الكل</a>' : ""}`)}${invoicesTable("invoices", list)}`;
});

route("/invoices/:id", ["invoices", "invoices.own"], ({ id }) => {
  const i = byId(S.invoices, id);
  if (!i) return emptyBox("غير موجودة");
  if (!canSeeInvoice(ME, i)) throw new DomainError("الفاتورة خارج نطاق صلاحيتك");
  const pays = S.payments.filter((p) => p.allocations.some((a) => a.invoiceId === i.id));
  const ref = i.kind === "SALE" ? byId(S.sales, i.refId) : byId(S.rentals, i.refId);
  const refLink = i.kind === "SALE" ? `#/sales/${i.refId}` : `#/rentals/${i.refId}`;
  return `${pageHead(`فاتورة ${i.no}`, `${esc(custName(i.customerId))} · ${esc(projName(i.projectId))}`, `${badge(invStatus(i))}${can(ME, "payments.create") && invRemaining(i) > 0 ? `<button class="btn primary" data-act="pay" data-inv="${i.id}">${ic("cash")}تسجيل تحصيل</button>` : ""}<a class="btn" href="#/print/invoice/${i.id}">${ic("print")}طباعة</a>${i.status !== "CANCELLED" && canDeliver(i) ? waButton(byId(S.customers, i.customerId).mobile, msgInvoice(i)) : ""}`, `<a href="#/invoices">الفواتير</a> / ${i.no}`)}
  ${i.status === "CANCELLED" ? `<div class="alert danger" style="margin-bottom:14px">${ic("ban")}<div><b>فاتورة ملغاة</b> — ${esc(i.cancelNote || "")}${i.creditNoteId ? ` · <a class="link" href="#/print/cn/${i.creditNoteId}">عرض الإشعار الدائن</a>` : ""}</div></div>` : ""}
  ${!canDeliver(i) ? `<div class="alert ${i.zatca?.status === "HELD" ? "danger" : "warn"}" style="margin-bottom:14px">${ic("alert")}<div><b>فاتورة ضريبية لم تعتمدها الهيئة بعد — لا تُطبع ولا تُرسل للعميل.</b> ${esc(i.zatca?.reason || "")}${i.zatca?.status === "HELD" ? ` <button class="btn sm" data-act="editAddress" data-c="${i.customerId}">${ic("edit")}إكمال العنوان الوطني</button>` : can(ME, "invoices") ? ` <button class="btn sm" data-act="zRetry" data-id="${i.id}" data-t="INV">${ic("repeat")}إرسال الآن</button>` : ""}</div></div>` : ""}<div class="grid g4">${kpi({ label: "الإجمالي", value: sar(i.total), icon: "file" })}${kpi({ label: "المدفوع", value: sar(invPaid(i)), icon: "cash", color: "#047857" })}${kpi({ label: "المتبقي", value: sar(invRemaining(i)), icon: "alert", color: "#d1495b" })}${kpi({ label: "الاستحقاق", value: dateNum(i.due), icon: "calendar", sub: invStatus(i) === "OVERDUE" ? `متأخرة ${dayNo(Date.now()) - dayNo(i.due)} يوم` : "" })}</div>
  <div class="grid g3" style="margin-top:14px">
    <div class="card span2"><div class="card-h"><h3>البنود</h3><span class="chip">ضريبة ${i.rate}% محفوظة في المستند</span></div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>البيان</th><th>الكمية</th><th>السعر</th><th>الخصم</th><th>الصافي</th></tr></thead><tbody>${i.items.map((it) => `<tr><td>${esc(it.desc)}</td><td>${int(it.qty)}</td><td>${money(it.price)}</td><td>${money(it.disc)}</td><td>${money(it.net)}</td></tr>`).join("")}</tbody><tfoot><tr><td colspan="3">الإجمالي ${money(i.gross)} − خصم ${money(i.disc)} = وعاء ${money(i.taxable)} + ضريبة ${money(i.vat)}</td><td colspan="2">${sar(i.total)}</td></tr></tfoot></table></div></div>
    <div class="card"><div class="card-h"><h3>المرجع</h3></div><div class="card-b col" style="gap:6px">${ref ? `<div class="row between"><span class="muted">${i.kind === "SALE" ? "البيع" : "عقد الإيجار"}</span><a class="link num" href="${refLink}">${ref.no}</a></div>` : `<div class="row between"><span class="muted">المصدر</span><span class="small">${esc(i.notes || "—")}</span></div>`}<div class="row between"><span class="muted">العميل</span><a class="link" href="#/customers/${i.customerId}?project=${i.projectId}">${esc(custName(i.customerId))}</a></div><div class="row between"><span class="muted">البائع</span><b>${esc(userName(i.sellerId))}</b></div>${i.periodFrom ? `<div class="row between"><span class="muted">فترة الإيجار</span><b class="num">${fmtDate(i.periodFrom)} ← ${fmtDate(i.periodTo)}</b></div>` : ""}<div class="row between"><span class="muted">UUID</span><span class="xs num faint">${i.uuid.slice(0, 18)}…</span></div><div class="row between"><span class="muted">نوع الفاتورة</span><b class="small">${FORM_LABEL[i.form] || "—"}</b></div><div class="row between"><span class="muted">الهيئة</span>${zBadge(i.zatca)}</div></div></div>
    <div class="card span3"><div class="card-h"><h3>الدفعات المخصصة لهذه الفاتورة</h3></div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>السند</th><th>التاريخ</th><th>المبلغ المخصص</th><th>الطريقة</th><th>الحساب</th><th>المندوب</th><th>سجّله</th></tr></thead><tbody>${pays.map((p) => `<tr class="click" data-go="/payments/${p.id}"><td class="num link">${p.no}</td><td class="num">${fmtDT(p.at)}</td><td>${sar(p.allocations.filter((a) => a.invoiceId === i.id).reduce((q, a) => q + a.amount, 0))}${p.allocations.some((a) => a.adv && a.invoiceId === i.id) ? ` <span class="badge b-blue">من رصيد العميل</span>` : ""}</td><td>${METHOD[p.method]}</td><td>${esc(accName(p.accountId))}</td><td>${esc(p.repName || "—")}</td><td>${esc(userName(p.recordedBy))}</td></tr>`).join("") || `<tr><td colspan="7">${emptyBox("لا دفعات بعد", "cash")}</td></tr>`}</tbody></table></div></div>
  </div>`;
});

/* ─── سند القبض (CR-016 — طلب العميل 2026-12-08) ───
   يعبّئه المندوب/البائع أو المالية يدويًا كسند ورقي: العميل بالبحث، المبلغ رقمًا وتفقيطه آليًا، مقابل فواتير محددة
   أو «دفعة من الإيجارات»، طريقة السداد (نقدًا/شيك/حوالة/مدى) والبنك، وإرفاق سند التحويل اختياريًا.
   سند البائع يبقى «بانتظار المالية» حتى تؤكد الاستلام (BR-057). */
const PAY_METHODS = [["CASH", "نقدًا"], ["CHEQUE", "شيك"], ["TRANSFER", "حوالة بنكية"], ["CARD", "مدى"]];
const canReceipt = (u) => can(u, "payments.create") || can(u, "payments.request");
function payDefaults(opts = {}) {
  const c = opts.customerId ? byId(S.customers, opts.customerId) : null;
  return { customerId: c?.id || null, cq: "", projectId: opts.projectId || null, repId: c?.repId || ME.repId || S.reps[0].id, method: "CASH", accountId: S.accounts.find((a) => a.type === "CASH").id, ref: "", notes: "", date: isoDay(Date.now()), alloc: {}, amount: 0, purpose: "INV", fill: "manual", attachment: null, key: newKey("pay"), editId: opts.editId || null };
}
function openPayModal(customerId, opts = {}) {
  UI.payf = payDefaults({ customerId, ...opts });
  if (opts.invoiceId) {
    const inv = byId(S.invoices, opts.invoiceId);
    UI.payf.alloc[inv.id] = invRemaining(inv);
    UI.payf.amount = invRemaining(inv);
    UI.payf.projectId ||= inv.projectId;
  }
  closeModal();
  location.hash = "#/payments/new";
  render();
}
function openPaymentPicker() {
  openPayModal(null);
}
const payOpen = (f) => (f.customerId ? S.invoices.filter((i) => i.customerId === f.customerId && i.status !== "CANCELLED" && invRemaining(i) > 0 && (!f.projectId || i.projectId === f.projectId) && (f.purpose !== "RENT" || i.kind === "RENTAL")).sort((a, b) => a.due - b.due) : []);
/** مشروع الدفعة المقدمة: المختار، أو مشروع العميل الوحيد (BR-063) */
const payAdvProject = (f) => f.projectId || ((ps) => (ps.length === 1 ? ps[0].id : ""))(S.projects.filter((p) => p.customerId === f.customerId));
function payAllocs(f) {
  if (f.purpose === "RENT") {
    try {
      return f.amount > 0 ? rentSplit(f.customerId, f.projectId, f.amount).allocations : [];
    } catch (e) {
      return [];
    }
  }
  return Object.entries(f.alloc).filter(([, a]) => a > 0).map(([invoiceId, amount]) => ({ invoiceId, amount }));
}
const payEditState = (p) => ({ ...payDefaults({ customerId: p.customerId, editId: p.id }), status: p.status, projectId: p.projectId, repId: p.repId, method: p.method, accountId: p.accountId, ref: p.ref, notes: p.notes, purpose: p.purpose || "INV", attachment: p.attachment, amount: p.amount, alloc: Object.fromEntries(p.allocations.map((a) => [a.invoiceId, a.amount])), date: isoDay(p.receivedAt || p.at) });

/* ─── السند الورقي على الشاشة (CR-016): السند يظهر بشكل ورقة المؤسسة نفسها، والتعديل في خاناته مباشرة ─── */
const vpHead = (ar, en, no) => `<div class="vp-head"><div class="ar"><b>سقــالات البـــرق</b><span>${COMPANY.tagline}</span></div><div class="vp-logo"><img src="${LOGO}" alt="شعار البرق"></div><div class="en"><b>Al-Barq Scaffolding</b><span>Sale - Rent - Buy</span></div></div><div class="vp-title"><b>${ar}</b><small>${en}</small>${no ? `<span class="vp-no num">${no}</span>` : '<span class="vp-new">جديد</span>'}</div>`;
const vpLabel = (ar, en, req) => `<label>${ar}${req ? " *" : ""}<small>${en}</small></label>`;
const vpTop = (f, act, dis, amtId, amtAct, amtDis) => `<div class="vp-top"><div class="vp-date"><div><span>التاريخ</span><b class="num">${fmtHijri(parseDay(f.date))}</b> هـ</div><div><span>الموافق</span><input type="date" class="input" value="${f.date}" max="${isoDay(Date.now())}" data-act-change="${act}" ${dis}> م</div></div><div class="vp-amt"><input class="num" id="${amtId}" value="${f.amount ? (f.amount / 100).toFixed(2) : ""}" placeholder="0.00" inputmode="decimal" data-act-input="${amtAct}" ${amtDis}><span>ريال<small dir="ltr">S.R.</small></span></div></div>`;
const vpSign = (cells) => `<div class="vp-sign">${cells.map(([ar, en, v]) => `<div><span>${ar} <small>${en}</small></span><b>${v ? esc(v) : "&nbsp;"}</b></div>`).join("")}</div>`;

// نموذج سند القبض — نفس الورقة للسند الجديد والمعلّق والمرحّل: mode = new | edit | view
function payFifo(f) {
  let left = f.amount || 0;
  const out = {};
  for (const i of payOpen(f)) {
    if (left <= 0) break;
    out[i.id] = Math.min(left, invRemaining(i));
    left -= out[i.id];
  }
  return out;
}
function payForm(mode) {
  const f = (UI.payf ||= payDefaults());
  const fin = can(ME, "payments.create");
  const edit = f.editId ? byId(S.payments, f.editId) : null;
  const view = mode === "view";
  const posted = !!edit && edit.status !== "PENDING";
  const L = posted || view ? "disabled" : ""; // يُقفل بعد الترحيل
  const E = view ? "disabled" : ""; // تعدّله المالية حتى بعد الترحيل: المندوب والمرجع والملاحظات والمرفق
  const open = payOpen(f);
  // تعبئة تلقائية: المبلغ يُوزّع على الفواتير الأقدم أولًا ويُحدَّث مع كل تغيير — يدوية: الموظف يكتب المسدد لكل فاتورة
  if (f.fill === "auto" && f.purpose === "INV" && !L) f.alloc = payFifo(f);
  const allocs = payAllocs(f);
  const allocTotal = allocs.reduce((a, x) => a + x.amount, 0);
  const rentAvail = f.customerId ? S.invoices.filter((i) => i.customerId === f.customerId && i.kind === "RENTAL" && i.status !== "CANCELLED" && (!f.projectId || i.projectId === f.projectId)).reduce((s, i) => s + invRemaining(i), 0) : 0;
  const unbilled = f.customerId ? S.rentals.filter((r) => r.customerId === f.customerId && (!f.projectId || r.projectId === f.projectId) && !["CLOSED", "CANCELLED"].includes(r.status)).reduce((s, r) => s + rentalUnbilled(r).gross, 0) : 0;
  const accs = S.accounts.filter((a) => (f.method === "CASH" ? a.type === "CASH" : a.type === "BANK"));
  const projects = f.customerId ? S.projects.filter((p) => p.customerId === f.customerId) : [];
  const mismatch = f.purpose === "INV" && f.amount !== allocTotal;
  const c = f.customerId ? byId(S.customers, f.customerId) : null;
  const custCell = L && c ? `<span class="input ro grow"><b>${esc(c.name)}</b>${blMark(c.id)} <span class="xs muted">${c.code} · <span class="num">${c.mobile}</span></span></span>` : custCompact(f, "pf");
  const roAlloc = (list) => `<div class="rv-sub"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>الفاتورة</th><th>المشروع</th><th>المسدد بهذا السند</th><th>المتبقي الآن</th></tr></thead><tbody>${list.map((a) => { const i = byId(S.invoices, a.invoiceId); return `<tr class="click" data-go="/invoices/${i.id}"><td class="num link">${i.no}</td><td class="small">${esc(projName(i.projectId))}</td><td>${sar(a.amount)}${a.adv ? ` <span class="badge b-blue">خُصم من رصيد العميل ${fmtDate(a.at)}</span>` : ""}</td><td>${sar(invRemaining(i))}</td></tr>`; }).join("")}${edit?.advanceTotal ? `<tr><td colspan="2"><b>رصيد للعميل (دفعة مقدمة)</b> <span class="xs muted">— يُخصم تلقائيًا من فواتير الإيجار القادمة</span></td><td>${sar(edit.advanceTotal)}</td><td>الباقي منها <b>${sar(edit.advance || 0)}</b></td></tr>` : ""}</tbody></table></div></div>`;
  const allocBlock = !f.customerId
    ? ""
    : posted || view
      ? roAlloc(edit ? edit.allocations : allocs)
      : f.purpose === "RENT"
        ? `<div class="rv-sub"><div class="row wrap" style="gap:18px"><span class="small">مستحق فواتير الإيجار: <b>${sar(rentAvail)}</b></span>${unbilled ? `<span class="small muted">+ إيجار جارٍ لم يُفوتر بعد: ${sar(unbilled)}</span>` : ""}</div>
            ${f.amount > rentAvail ? (payAdvProject(f) ? `<div class="alert info" style="margin-top:8px">${ic("info")}<div>${rentAvail ? `يُسدَّد مستحق فواتير الإيجار ${sar(rentAvail)}، و` : ""}<b>الباقي ${sar(f.amount - rentAvail)} يُسجَّل رصيدًا للعميل (دفعة مقدمة)</b> على مشروع ${esc(projName(payAdvProject(f)))}، ويُخصم تلقائيًا من فاتورة الإيجار القادمة.</div></div>` : `<div class="alert warn" style="margin-top:8px">${ic("alert")}<div>المبلغ أكبر من مستحق فواتير الإيجار — اختر المشروع حتى يُسجَّل الباقي رصيدًا للعميل عليه.</div></div>`) : ""}
            ${allocs.length ? `<div class="xs muted" style="margin-top:8px">يُوزّع تلقائيًا على الأقدم أولًا: ${allocs.map((a) => `<span class="num">${byId(S.invoices, a.invoiceId).no}</span> (${money(a.amount)})`).join("، ")}</div>` : ""}</div>`
        : `<div class="rv-sub"><div class="row between wrap" style="margin-bottom:8px"><span class="small muted">${f.fill === "auto" ? "تعبئة تلقائية: المبلغ يُوزّع على الأقدم استحقاقًا أولًا" : "تعبئة يدوية: اكتب المسدد لكل فاتورة"}</span>${fillSeg("pfFill", f.fill)}</div>${open.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>الفاتورة</th><th>النوع</th><th>المشروع</th><th>الاستحقاق</th><th>المتبقي</th><th>المسدد بهذا السند</th></tr></thead><tbody>${open
            .map((i) => `<tr><td class="num">${i.no} ${invStatus(i) === "OVERDUE" ? badge("OVERDUE") : ""}</td><td class="small">${{ SALE: "بيع", RENTAL: "إيجار", FEES: "رسوم" }[i.kind]}</td><td class="small">${esc(projName(i.projectId))}</td><td class="num">${fmtDate(i.due)}</td><td>${money(invRemaining(i))}</td><td><div class="row" style="gap:6px"><input class="input" style="width:120px;height:32px" id="pfa-${i.id}" value="${f.alloc[i.id] ? (f.alloc[i.id] / 100).toFixed(2) : ""}" placeholder="0.00" inputmode="decimal" data-act-input="pfAlloc" data-i="${i.id}"${f.fill === "auto" ? " disabled" : ""}>${f.fill === "auto" ? "" : `<button class="btn sm ghost" data-act="pfFull" data-i="${i.id}" title="كامل المتبقي">كامل</button>`}</div></td></tr>`)
            .join("")}</tbody><tfoot><tr><td colspan="5">مجموع التخصيص</td><td>${sar(allocTotal)}</td></tr></tfoot></table></div>${open.length > 1 && f.fill !== "auto" ? `<button class="btn sm" style="margin-top:8px" data-act="pfAuto">وزّع المبلغ على الأقدم أولًا</button>` : ""}` : emptyBox("لا توجد فواتير مفتوحة لهذا العميل", "checkc")}
          ${mismatch && allocTotal ? `<div class="alert warn" style="margin-top:8px">${ic("alert")}<div>المبلغ (${money(f.amount)}) لا يساوي مجموع التخصيص (${money(allocTotal)}).</div></div>` : ""}</div>`;
  const rep = byId(S.reps, f.repId);
  return `<div class="rv-form vpaper${view ? " vp-view" : ""}">
    ${vpHead("سنـد قبـض", "Receipt Voucher", edit ? edit.no : "")}
    ${vpTop(f, "pfDate", L, "pf-amount", "pfAmount", L)}
    <div class="rv-line">${vpLabel("استلمنا من المكرم", "Received From Mr.", !L)}<div>${custCell}</div></div>
    <div class="rv-line">${vpLabel("مبلغًا وقدره", "The Amount of")}<div class="rv-words">${f.amount ? tafqeet(f.amount) : '<span class="faint">يُكتب تلقائيًا من المبلغ</span>'}</div></div>
    ${f.customerId ? `<div class="rv-line">${vpLabel("المشروع", "Project")}<div><select class="select" data-act-change="pfProject" ${L}><option value="">كل المشاريع</option>${projects.map((p) => `<option value="${p.id}" ${f.projectId === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></div></div>` : ""}
    <div class="rv-line">${vpLabel("وذلك مقابل", "Being Payment For")}<div><div class="seg"><button class="${f.purpose === "INV" ? "on" : ""}" data-act="pfPurpose" data-k="INV" ${L}>سداد فواتير محددة</button><button class="${f.purpose === "RENT" ? "on" : ""}" data-act="pfPurpose" data-k="RENT" ${L}>دفعة من الإيجارات</button></div></div></div>
    ${allocBlock}
    <div class="rv-line">${vpLabel("نقدًا / شيك", "Cash / Cheque")}<div><div class="seg">${PAY_METHODS.map(([k, v]) => `<button class="${f.method === k ? "on" : ""}" data-act="pfMethodBtn" data-k="${k}" ${L}>${v}</button>`).join("")}</div></div></div>
    ${f.method !== "CASH" ? `<div class="rv-line">${vpLabel(f.method === "CHEQUE" ? "شيك رقم" : f.method === "CARD" ? "رقم عملية مدى" : "رقم الحوالة", "Cheque / Ref No.", f.method === "CHEQUE")}<div><input class="input" id="pf-ref" value="${esc(f.ref)}" data-act-input="pfRef" ${E}></div></div>` : ""}
    <div class="rv-line">${vpLabel("قيدت لحساب", "For Account", f.method !== "CASH")}<div><select class="select" data-act-change="pfAcc" ${L}>${accs.map((a) => `<option value="${a.id}" ${f.accountId === a.id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select></div></div>
    <div class="rv-line">${vpLabel("اسم المندوب", "Sales Rep", true)}<div><select class="select" data-act-change="pfRep" ${E}>${S.reps.map((r) => `<option value="${r.id}" ${f.repId === r.id ? "selected" : ""}>${esc(r.name)} — ${r.code}</option>`).join("")}</select></div></div>
    <div class="rv-line">${vpLabel("ملاحظات", "Notes")}<div><input class="input" id="pf-notes" value="${esc(f.notes)}" data-act-input="pfNotes" placeholder="${view ? "" : "اختياري"}" ${E}></div></div>
    <div class="rv-line">${vpLabel("سند التحويل", "Attachment")}<div class="row wrap" style="gap:8px">${view ? "" : `<label class="btn sm">${ic("plus")}إرفاق صورة أو PDF<input type="file" accept="image/*,application/pdf" style="display:none" data-act-change="pfFile"></label>`}${f.attachment ? `<span class="chip">${esc(f.attachment.name)}</span>${view ? "" : `<button class="btn sm ghost danger" data-act="pfFileDel">${ic("x")}</button>`}` : view ? '<span class="faint">—</span>' : ""}</div></div>
    ${vpSign([["المدير", "Manager", ""], ["المحاسب", "Accountant", edit?.confirmedBy ? userName(edit.confirmedBy) : ""], ["أمين الصندوق", "Cashier", ""], ["المستلم", "Receiver", rep?.name || ""]])}
    ${view || posted ? "" : balWarn(fin ? `حفظ السند يزيد رصيد ${f.method === "CASH" ? "الصندوق" : "البنك"} وينقص المستحق على العميل${f.amount ? ` بمبلغ <b>${sar(f.amount)}</b>` : ""}.` : "بعد تأكيد المالية يزيد رصيد الصندوق/البنك وينقص المستحق على العميل.")}
    ${view ? "" : `<div class="row vp-acts"><button class="btn" data-act="${mode === "edit" ? "pfCancel" : "goBack"}">${mode === "edit" ? "تراجع عن التعديلات" : "إلغاء"}</button><button class="btn ${fin ? "success" : "primary"}" data-act="pfSave" data-label="حفظ">${ic("check")}${edit ? "حفظ التعديل" : fin ? "حفظ وترحيل السند" : "إرسال للمالية"}</button></div>`}
  </div>`;
}
route("/payments/new", ["payments.create", "payments.request"], () => {
  if (UI.payf?.editId) UI.payf = null; // تعديل سند قائم يتم داخل السند نفسه، لا هنا
  UI.payf ||= payDefaults();
  const fin = can(ME, "payments.create");
  return `${pageHead("سند قبض جديد", fin ? "يُرحّل فور الحفظ إلى الصندوق أو البنك" : "يُرسل للمالية — لا يدخل الصندوق أو البنك حتى تؤكد المالية استلام المبلغ")}
  ${payForm("new")}`;
});
Object.assign(ACTIONS, {
  pay: (el) => {
    const inv = byId(S.invoices, el.dataset.inv);
    openPayModal(inv.customerId, { invoiceId: inv.id });
  },
  payCustomer: (el) => openPayModal(el.dataset.c, { projectId: el.dataset.p || null }),
  goBack: () => (history.length > 1 ? history.back() : go("/")),
  pfCq: (el) => ((UI.payf.cq = el.value), render()),
  pfPickCustomer: (el) => {
    const f = UI.payf;
    const c = byId(S.customers, el.dataset.c);
    Object.assign(f, { customerId: c.id, cq: "", projectId: null, alloc: {}, repId: c.repId || f.repId });
    render();
  },
  pfClearCustomer: () => (Object.assign(UI.payf, { customerId: null, projectId: null, alloc: {} }), render()),
  pfProject: (el) => ((UI.payf.projectId = el.value || null), (UI.payf.alloc = {}), render()),
  pfPurpose: (el) => ((UI.payf.purpose = el.dataset.k), render()),
  pfFill: (el) => ((UI.payf.fill = el.dataset.k), el.dataset.k === "manual" || (UI.payf.alloc = {}), render()),
  pfAmount: (el) => {
    const f = UI.payf;
    f.amount = parseMoney(el.value);
    if (f.purpose === "INV" && payOpen(f).length === 1) f.alloc = { [payOpen(f)[0].id]: Math.min(f.amount, invRemaining(payOpen(f)[0])) };
    render();
  },
  pfRep: (el) => (UI.payf.repId = el.value),
  pfMethodBtn: (el) => {
    const f = UI.payf;
    f.method = el.dataset.k;
    const cur = byId(S.accounts, f.accountId);
    const want = f.method === "CASH" ? "CASH" : "BANK";
    if (!cur || cur.type !== want) f.accountId = S.accounts.find((a) => a.type === want).id;
    render();
  },
  pfMethod: (el) => ACTIONS.pfMethodBtn({ dataset: { k: el.value } }),
  pfAcc: (el) => ((UI.payf.accountId = el.value), render()),
  pfRef: (el) => (UI.payf.ref = el.value),
  pfNotes: (el) => (UI.payf.notes = el.value),
  pfDate: (el) => (UI.payf.date = el.value),
  pfAlloc: (el) => {
    const f = UI.payf;
    f.alloc[el.dataset.i] = parseMoney(el.value);
    f.amount = Object.values(f.alloc).reduce((a, b) => a + (b || 0), 0);
    render();
  },
  pfFull: (el) => {
    const f = UI.payf;
    f.alloc[el.dataset.i] = invRemaining(byId(S.invoices, el.dataset.i));
    f.amount = Object.values(f.alloc).reduce((a, b) => a + (b || 0), 0);
    render();
  },
  pfAuto: () => {
    const f = UI.payf;
    let left = f.amount || 0;
    f.alloc = {};
    for (const i of payOpen(f)) {
      if (left <= 0) break;
      const a = Math.min(left, invRemaining(i));
      f.alloc[i.id] = a;
      left -= a;
    }
    render();
  },
  pfFile: (el) => {
    const file = el.files && el.files[0];
    if (!file) return;
    const meta = { name: file.name, size: file.size, type: file.type };
    if (file.size > 400 * 1024) {
      UI.payf.attachment = meta;
      toast("الملف كبير — حُفظ اسمه فقط في نسخة العرض", "warn");
      return render();
    }
    const rd = new FileReader();
    rd.onload = () => ((UI.payf.attachment = { ...meta, data: rd.result }), render());
    rd.readAsDataURL(file);
  },
  pfFileDel: () => ((UI.payf.attachment = null), render()),
  pfSave: (el) =>
    runAction(
      el,
      () => {
        const f = UI.payf;
        const was = f.editId ? byId(S.payments, f.editId) : null;
        if (was && was.status === "POSTED") {
          // المرحّل: يُحفظ ما يجوز تعديله فقط، والمبلغ والتخصيص ثابتان
          UI.pfEdited = true;
          const p = updateReceipt(was.id, { notes: f.notes, ref: f.ref.trim(), repId: f.repId, attachment: f.attachment }, ME);
          UI.payf = null;
          return p;
        }
        if (!f.customerId) throw new DomainError("اختر العميل");
        if (!(f.amount > 0)) throw new DomainError("اكتب المبلغ");
        const rs = f.purpose === "RENT" ? rentSplit(f.customerId, f.projectId, f.amount) : null;
        const allocations = rs ? rs.allocations : payAllocs(f);
        const advance = rs ? rs.advance : 0;
        if (!allocations.length && !advance) throw new DomainError("حدد الفاتورة المراد سدادها أو اختر «دفعة من الإيجارات»");
        if (advance && !payAdvProject(f)) throw new DomainError("اختر المشروع حتى يُسجَّل الباقي رصيدًا للعميل عليه");
        const sum = allocations.reduce((a, x) => a + x.amount, 0) + advance;
        if (sum !== f.amount) throw new DomainError(`المبلغ ${(f.amount / 100).toFixed(2)} لا يساوي مجموع التخصيص ${(sum / 100).toFixed(2)}`);
        const today = isoDay(Date.now()) === f.date;
        const input = { customerId: f.customerId, projectId: advance ? payAdvProject(f) : f.projectId, allocations, advance, method: f.method, accountId: f.accountId, ref: f.ref.trim(), repId: f.repId, notes: f.notes, purpose: f.purpose, attachment: f.attachment, at: today ? Date.now() : parseDay(f.date) + 12 * 3600000, idemKey: f.key };
        UI.pfEdited = !!f.editId;
        const p = f.editId ? updateReceipt(f.editId, input, ME) : submitReceipt(input, ME);
        UI.payf = null;
        if (location.hash === "#/payments/" + p.id) render();
        else location.hash = "#/payments/" + p.id;
        return p;
      },
      (p) => (UI.pfEdited ? `تم حفظ التعديل على السند ${p.no}` : p.duplicate ? "هذا السند سُجل مسبقًا — لم يتكرر القيد" : p.status === "PENDING" ? `أُرسل السند ${p.no} للمالية — يُرحّل بعد تأكيد الاستلام` : `تم حفظ سند القبض ${p.no}`),
    ),
  rvConfirm: (el) => runAction(el, () => confirmReceipt(el.dataset.id, ME), (p) => `تم تأكيد الاستلام — سند القبض ${p.no}`),
  rvReject: (el) => {
    UI.rvr = { id: el.dataset.id, reason: "" };
    openModal("رفض سند القبض", () => `<div class="field"><label>سبب الرفض *</label><input class="input" id="rvr-r" data-act-input="rvrR" value="${esc(UI.rvr.reason)}" placeholder="مثال: المبلغ لم يصل"></div>`, `<button class="btn danger" data-act="rvrSave" data-label="رفض">رفض السند</button><button class="btn" data-act="closeModal">إلغاء</button>`);
  },
  rvrR: (el) => (UI.rvr.reason = el.value),
  rvrSave: (el) => runAction(el, () => { const p = rejectReceipt(UI.rvr.id, UI.rvr.reason, ME); closeModal(); return p; }, "تم رفض السند"),
  pfCancel: () => ((UI.payf = UI.payf?.editId ? payEditState(byId(S.payments, UI.payf.editId)) : null), render()),
});

route("/payments", ["payments", "payments.own", "payments.request"], (_, query) => {
  const rows = S.payments.filter((p) => canSeePayment(ME, p));
  if (query.rep) {
    TBL.payments ||= { q: "", sort: "at", dir: "desc", page: 0, size: 12, hidden: new Set(["ref", "inv"]), filters: {} };
    TBL.payments.filters.rep = query.rep;
  }
  if (query.d === "today") {
    TBL.payments ||= { q: "", sort: "at", dir: "desc", page: 0, size: 12, hidden: new Set(["ref", "inv"]), filters: {} };
    TBL.payments.filters.d = "today";
  }
  return `${pageHead("سندات القبض", "ابحث باسم المندوب، وادمجه مع العميل والمشروع والفترة ورقم السند والحساب", canReceipt(ME) ? `<button class="btn primary" data-act="quick" data-h="@payment">${ic("plus")}سند قبض جديد</button>` : "")}${(() => { const n = S.payments.filter((p) => p.status === "PENDING" && canSeePayment(ME, p)).length; return n ? `<div class="alert warn" style="margin-bottom:12px">${ic("clock")}<div><b>${n} سند بانتظار المالية</b> — ${can(ME, "payments.create") ? "افتح السند وأكّد استلام المبلغ أو ارفضه." : "يُرحّل بعد تأكيد المالية."}</div></div>` : ""; })()}${paymentsTable("payments", rows)}`;
});
const PAY_BADGE = { PENDING: ["بانتظار المالية", "b-amber"], POSTED: ["مرحّل", "b-green"], REJECTED: ["مرفوض", "b-red"], VOID: ["ملغى", "b-red"] };
const payBadge = (p) => { const [t, c] = PAY_BADGE[p.status || "POSTED"]; return `<span class="badge ${c}">${t}</span>`; };
route("/payments/:id", ["payments", "payments.own", "payments.request"], ({ id }) => {
  const p = byId(S.payments, id);
  if (!p) return emptyBox("غير موجود");
  if (!canSeePayment(ME, p)) throw new DomainError("السند خارج نطاق صلاحيتك");
  const fin = can(ME, "payments.create");
  const pending = p.status === "PENDING";
  const canEdit = (pending && (fin || p.recordedBy === ME.id)) || (p.status === "POSTED" && fin);
  // السند يُفتح بورقته نفسها، والتعديل في خاناته مباشرة (طلب العميل: التعديل على نفس السند)
  if (UI.payf?.editId !== p.id || UI.payf.status !== p.status) UI.payf = payEditState(p);
  const acts = [
    pending && fin ? `<button class="btn success" data-act="rvConfirm" data-id="${p.id}" data-label="تأكيد الاستلام">${ic("check")}تأكيد استلام المبلغ</button><button class="btn danger" data-act="rvReject" data-id="${p.id}">رفض</button>` : "",
    payLive(p) ? `<a class="btn primary" href="#/print/rv/${p.id}">${ic("print")}طباعة السند</a>${waButton(byId(S.customers, p.customerId).mobile, msgPayment(p))}` : "",
  ].join("");
  const att = p.attachment;
  return `${pageHead(`سند قبض ${p.no}`, `${esc(custName(p.customerId))} · ${fmtDT(p.at)}${canEdit ? " · عدّل في السند نفسه ثم «حفظ التعديل»" : ""}`, `${payBadge(p)}${acts}`, `<a href="#/payments">سندات القبض</a> / ${p.no}`)}
  ${pending ? `<div class="alert warn" style="margin-bottom:14px">${ic("clock")}<div><b>بانتظار المالية</b> — أرسله ${esc(userName(p.recordedBy))}. لا يدخل ${esc(accName(p.accountId))} ولا ينقص من ذمة العميل حتى تؤكد المالية استلام المبلغ.${fin ? " احفظ أي تعديل قبل التأكيد." : ""}</div></div>` : ""}
  ${p.status === "REJECTED" ? `<div class="alert danger" style="margin-bottom:14px">${ic("ban")}<div><b>مرفوض</b> — ${esc(p.rejectReason || "")} (${esc(userName(p.decidedBy))})</div></div>` : ""}
  ${p.status === "POSTED" && canEdit ? `<div class="alert info" style="margin-bottom:14px">${ic("info")}<div>السند مرحّل${p.confirmedBy ? " — أكّدته " + esc(userName(p.confirmedBy)) : ""}: يُعدّل المندوب والمرجع والملاحظات والمرفق فقط، والمبلغ لا يتغير بعد الترحيل. كل تعديل يُسجّل باسمك.</div></div>` : ""}
  ${payForm(canEdit ? "edit" : "view")}
  ${att?.data && /^data:image/.test(att.data) ? `<div class="card card-b" style="margin-top:14px;max-width:980px"><b>صورة سند التحويل</b><div style="margin-top:10px"><img src="${att.data}" alt="سند التحويل" style="max-width:100%;max-height:420px;border-radius:10px;border:1px solid var(--border)"></div></div>` : ""}`;
});

/* ─── الحسابات ─── */
route("/accounts", ["accounts"], () => {
  const txs = transactions();
  return `${pageHead("الصندوق والبنوك", "رصيد كل حساب = الرصيد الافتتاحي (مرة واحدة) + المقبوضات − المدفوعات — قابل للمراجعة حركة بحركة", ME.role === "OWNER" ? `<button class="btn" data-act="addBank">${ic("plus")}حساب بنكي</button>` : "")}
  <div class="grid g3">${S.accounts
    .map((a) => {
      const t = txs.filter((x) => x.accountId === a.id);
      const inn = t.filter((x) => x.dir === "IN").reduce((s, x) => s + x.amount, 0);
      const out = t.filter((x) => x.dir === "OUT").reduce((s, x) => s + x.amount, 0);
      return `<div class="card kpi" data-go="/accounts/${a.id}"><div class="top"><div class="col" style="gap:0"><b>${esc(a.name)}</b><span class="xs muted">${a.type === "CASH" ? "صندوق" : esc(a.bank)}</span></div><div class="ic">${ic(a.type === "CASH" ? "cash" : "bank")}</div></div><div class="val">${sar(accountBalance(a.id))}</div>
      ${a.iban ? `<div class="row between xs" style="margin-top:6px"><span class="num muted">${esc(a.iban)}</span><button class="btn sm ghost icon-only" data-act="copy" data-v="${esc(a.iban)}" title="نسخ الآيبان">${ic("copy")}</button></div>` : ""}<div class="col small" style="margin-top:8px;gap:2px"><div class="row between"><span class="muted">الافتتاحي</span><span>${money(a.opening)}</span></div><div class="row between"><span class="muted">المقبوضات</span><span style="color:var(--green)">+${money(inn)}</span></div><div class="row between"><span class="muted">المدفوعات</span><span style="color:var(--red)">−${money(out)}</span></div><div class="row between" style="border-top:1px solid var(--border);padding-top:4px"><b>الحالي</b><b>${money(a.opening + inn - out)}</b></div></div></div>`;
    })
    .join("")}</div>
  <div class="section-title">آخر الحركات</div>${txTable("tx-all", txs)}`;
});
function txTable(id, rows) {
  return table(
    id,
    [
      { key: "at", label: "التاريخ", value: (t) => t.at, text: (t) => fmtDate(t.at), render: (t) => `<span class="num">${fmtDT(t.at)}</span>` },
      { key: "acc", label: "الحساب", text: (t) => accName(t.accountId) },
      { key: "desc", label: "البيان", text: (t) => t.desc },
      { key: "src", label: "المصدر", text: (t) => ({ PAYMENT: "سند قبض", EXPENSE: "مصروف", DEPOSIT: "تأمين" })[t.src] },
      { key: "in", label: "مدين", value: (t) => (t.dir === "IN" ? t.amount : 0), render: (t) => (t.dir === "IN" ? `<span style="color:var(--green)">${money(t.amount)}</span>` : "") },
      { key: "out", label: "دائن", value: (t) => (t.dir === "OUT" ? t.amount : 0), render: (t) => (t.dir === "OUT" ? `<span style="color:var(--red)">${money(t.amount)}</span>` : "") },
    ],
    rows,
    { sort: "at", rowLink: (t) => (t.src === "PAYMENT" ? "/payments/" + t.ref : t.src === "EXPENSE" ? "/expenses" : "/rentals/" + t.ref), filters: [{ key: "acc", label: "الحساب", options: S.accounts.map((a) => [a.id, a.name]), match: (t, v) => t.accountId === v }, { key: "src", label: "المصدر", options: [["PAYMENT", "قبض"], ["EXPENSE", "مصروف"], ["DEPOSIT", "تأمين"]], match: (t, v) => t.src === v }], footer: (c, data) => (c.key === "in" ? money(data.filter((t) => t.dir === "IN").reduce((a, t) => a + t.amount, 0)) : c.key === "out" ? money(data.filter((t) => t.dir === "OUT").reduce((a, t) => a + t.amount, 0)) : "") },
  );
}
route("/accounts/:id", ["accounts"], ({ id }) => {
  const a = byId(S.accounts, id);
  const rows = transactions().filter((t) => t.accountId === id);
  let b = a.opening;
  const withBal = rows.map((t) => ({ ...t, bal: (b += t.dir === "IN" ? t.amount : -t.amount) }));
  return `${pageHead(esc(a.name), `${a.type === "CASH" ? "صندوق" : esc(a.bank) + " · <span class='num'>" + a.iban + "</span>"}`, "", `<a href="#/accounts">الحسابات</a> / ${esc(a.name)}`)}
  <div class="grid g4">${kpi({ label: "الرصيد الافتتاحي", value: sar(a.opening), icon: "wallet" })}${kpi({ label: "المقبوضات", value: sar(rows.filter((t) => t.dir === "IN").reduce((s, t) => s + t.amount, 0)), icon: "trend", color: "#047857" })}${kpi({ label: "المدفوعات", value: sar(rows.filter((t) => t.dir === "OUT").reduce((s, t) => s + t.amount, 0)), icon: "down", color: "#d1495b" })}${kpi({ label: "الرصيد الحالي", value: sar(accountBalance(a.id)), icon: "bank" })}</div>
  <div class="section-title">دفتر الحساب</div>${table("acc-" + id, [
    { key: "at", label: "التاريخ", value: (t) => t.at, render: (t) => `<span class="num">${fmtDT(t.at)}</span>` },
    { key: "desc", label: "البيان", text: (t) => t.desc },
    { key: "in", label: "مدين", value: (t) => (t.dir === "IN" ? t.amount : 0), render: (t) => (t.dir === "IN" ? money(t.amount) : "") },
    { key: "out", label: "دائن", value: (t) => (t.dir === "OUT" ? t.amount : 0), render: (t) => (t.dir === "OUT" ? money(t.amount) : "") },
    { key: "bal", label: "الرصيد بعد الحركة", value: (t) => t.bal, render: (t) => `<b>${money(t.bal)}</b>` },
  ], withBal, { sort: "at", rowLink: (t) => (t.src === "PAYMENT" ? "/payments/" + t.ref : t.src === "EXPENSE" ? "/expenses" : "/rentals/" + t.ref) })}`;
});
ACTIONS.addBank = () => {
  UI.bk = { name: "", bank: "", iban: "", opening: 0 };
  openModal("حساب بنكي جديد", () => `<div class="form-grid"><div class="field"><label>اسم الحساب</label><input class="input" id="bk-n" data-act-input="bkSet" data-k="name"></div><div class="field"><label>البنك</label><input class="input" id="bk-b" data-act-input="bkSet" data-k="bank"></div><div class="field"><label>IBAN</label><input class="input" id="bk-i" data-act-input="bkSet" data-k="iban" dir="ltr"></div><div class="field"><label>الرصيد الافتتاحي</label><input class="input" id="bk-o" data-act-input="bkOpen"></div></div>`, `<button class="btn primary" data-act="bkSave" data-label="حفظ">حفظ</button>`);
};
ACTIONS.bkSet = (el) => (UI.bk[el.dataset.k] = el.value);
ACTIONS.bkOpen = (el) => (UI.bk.opening = parseMoney(el.value));
ACTIONS.bkSave = (el) =>
  runAction(el, () => {
    if (!UI.bk.name) throw new DomainError("اسم الحساب مطلوب");
    const a = { id: uid("acc"), type: "BANK", ...UI.bk };
    S.accounts.push(a);
    audit(ME, "ACCOUNT_CREATE", "Account", a.id, null, a);
    touch();
    closeModal();
  }, "تم إضافة الحساب البنكي");

/* ─── المصروفات ─── */
route("/expenses", ["expenses"], (_, query) => {
  if (query.f) {
    TBL.expenses ||= { q: "", sort: "at", dir: "desc", page: 0, size: 12, hidden: new Set(), filters: {} };
    TBL.expenses.filters.st = query.f;
  }
  const rows = S.expenses;
  const th = S.settings.expenseThreshold;
  return `${pageHead("المصروفات", `أقل من ${nf0.format(th / 100)} ر.س يُرحّل مباشرة · من ${nf0.format(th / 100)} فأكثر ينتظر قرار المالك ولا يُخصم قبله`, `<button class="btn primary" data-act="quick" data-h="@expense">${ic("plus")}مصروف جديد</button>`)}
  ${table(
    "expenses",
    [
      { key: "no", label: "الرقم", text: (e) => e.no, render: (e) => `<span class="num">${e.no}</span>` },
      { key: "at", label: "التاريخ", value: (e) => e.at, text: (e) => fmtDate(e.at), render: (e) => dateNum(e.at) },
      { key: "cat", label: "النوع", text: (e) => e.cat },
      { key: "desc", label: "الوصف", text: (e) => e.desc },
      { key: "amt", label: "المبلغ", value: (e) => e.amount, render: (e) => sar(e.amount) },
      { key: "acc", label: "الحساب", text: (e) => accName(e.accountId) },
      { key: "proj", label: "المشروع", text: (e) => (e.projectId ? projName(e.projectId) : "—") },
      { key: "req", label: "الطالب", text: (e) => userName(e.requestedBy) },
      { key: "rev", label: "المراجع", text: (e) => (e.reviewedBy ? userName(e.reviewedBy) : "—") },
      { key: "st", label: "الحالة", text: (e) => BADGES[e.status][0], render: (e) => badge(e.status) + (e.reason && e.status === "REJECTED" ? ` <span class="xs muted">${esc(e.reason)}</span>` : "") },
      { key: "act", label: "", search: false, text: () => "", render: (e) => (e.status === "PENDING" && ME.role === "OWNER" ? `<a class="btn sm" href="#/expenses/${e.id}">قرار</a>` : "") },
    ],
    rows,
    {
      sort: "at",
      rowLink: (e) => "/expenses/" + e.id,
      filters: [
        { key: "st", label: "الحالة", options: [["APPROVED", "معتمد"], ["PENDING", "معلق"], ["REJECTED", "مرفوض"]], match: (e, v) => e.status === v },
        { key: "cat", label: "النوع", options: EXPENSE_CATS.map((c) => [c, c]), match: (e, v) => e.cat === v },
      ],
      footer: (c, data) => (c.key === "amt" ? `معتمد: ${money(data.filter((e) => e.status === "APPROVED").reduce((a, e) => a + e.amount, 0))}` : ""),
    },
  )}`;
});
// سند الصرف يُعبّأ يدويًا كسند كامل، وكل إجراءاته (تعديل/اعتماد/رفض/طباعة) داخل السند نفسه — CR-016
const EXP_METHODS = [["CASH", "نقدًا"], ["CHEQUE", "شيك"], ["TRANSFER", "تحويل بنكي"]];
const expDefaults = () => ({ cat: EXPENSE_CATS[0], amount: 0, accountId: "a-cash", method: "CASH", chequeNo: "", payee: "", date: isoDay(Date.now()), desc: "", projectId: "", attachment: null, key: newKey("exp"), editId: null });
function openExpenseModal() {
  UI.ef = expDefaults();
  go("/expenses/new");
}
const expEditState = (e) => ({ ...expDefaults(), editId: e.id, status: e.status, cat: e.cat, amount: e.amount, accountId: e.accountId, method: e.method || "CASH", chequeNo: e.chequeNo || "", payee: e.payee || e.cat, pq: e.payee || e.cat, date: isoDay(e.at), desc: e.desc || "", projectId: e.projectId || "", attachment: typeof e.attachment === "object" ? e.attachment : e.attachment ? { name: "فاتورة المورد" } : null });
const expPayees = () => [...new Set([...S.expenses.map((e) => e.payee).filter(Boolean), ...EXPENSE_CATS])];
function expForm(mode) {
  const f = (UI.ef ||= expDefaults());
  const edit = f.editId ? byId(S.expenses, f.editId) : null;
  const view = mode === "view";
  const posted = !!edit && edit.status === "APPROVED";
  const L = posted || view ? "disabled" : ""; // يُقفل بعد الترحيل
  const E = view ? "disabled" : ""; // يبقى للمالية بعد الترحيل: المستفيد والبيان والمشروع ورقم الشيك والمرفق
  const th = S.settings.expenseThreshold;
  const needs = !edit && f.amount >= th;
  const accs = S.accounts.filter((a) => (f.method === "CASH" ? a.type === "CASH" : a.type === "BANK"));
  const q = (f.pq || "").trim();
  const hits = q && !view ? expPayees().filter((n) => n.includes(q) && n !== f.payee).slice(0, 6) : [];
  return `<div class="rv-form vpaper${view ? " vp-view" : ""}">
    ${vpHead("سنـد صـرف", "Payment Voucher", edit ? edit.pvNo || edit.no : "")}
    ${mode === "new" ? `<div class="row between wrap no-print" style="margin:6px 0"><span class="small muted">${f.fill === "auto" ? "تعبئة تلقائية: اختيار المستفيد يملأ البند والبيان والحساب والمبلغ من آخر سند صرف له، ثم تعدّلها" : "تعبئة يدوية: اكتب خانات السند كلها"}</span>${fillSeg("efFill", f.fill || "manual")}</div>` : ""}
    ${vpTop(f, "efDate", edit ? "disabled" : "", "ef-amt", "efAmt", L)}
    <div class="rv-line">${vpLabel("اصرفوا للمكرم", "Pay To Mr.", !view)}<div class="col" style="gap:6px"><input class="input" id="ef-payee" value="${esc(f.pq ?? f.payee)}" placeholder="ابحث أو اكتب اسم المستفيد — مثال: ورشة الصيانة" data-act-input="efPayee" autocomplete="off" ${E}>${hits.length ? `<div class="row wrap" style="gap:6px">${hits.map((n) => `<button class="chip click" data-act="efPickPayee" data-v="${esc(n)}">${ic("user")}${esc(n)}</button>`).join("")}</div>` : ""}</div></div>
    <div class="rv-line">${vpLabel("مبلغًا وقدره", "Amount of S.R")}<div class="rv-words">${f.amount ? tafqeet(f.amount) : '<span class="faint">يُكتب تلقائيًا من المبلغ</span>'}</div></div>
    <div class="rv-line">${vpLabel("نقدًا / شيك", "Cash / Cheque")}<div><div class="seg">${EXP_METHODS.map(([k, v]) => `<button class="${f.method === k ? "on" : ""}" data-act="efMethodBtn" data-k="${k}" ${L}>${v}</button>`).join("")}</div></div></div>
    ${f.method === "CHEQUE" ? `<div class="rv-line">${vpLabel("شيك رقم", "Cheque No.", true)}<div><input class="input" id="ef-chq" value="${esc(f.chequeNo)}" data-act-input="efChq" ${E}></div></div>` : ""}
    <div class="rv-line">${vpLabel(f.method === "CASH" ? "من الصندوق" : "على بنك", f.method === "CASH" ? "Cash Box" : "Bank", f.method !== "CASH")}<div><select class="select" data-act-change="efAcc" ${L}>${accs.map((a) => `<option value="${a.id}" ${f.accountId === a.id ? "selected" : ""}>${esc(a.name)} — الرصيد ${money(accountBalance(a.id))}</option>`).join("")}</select></div></div>
    <div class="rv-line">${vpLabel("وذلك مقابل", "On Account of")}<div><input class="input" id="ef-desc" value="${esc(f.desc)}" placeholder="${view ? "" : "البيان — مثال: صيانة رافعة المستودع"}" data-act-input="efDesc" ${E}></div></div>
    <div class="rv-line">${vpLabel("نوع المصروف", "Expense Type")}<div><select class="select" data-act-change="efCat" ${L}>${EXPENSE_CATS.map((c) => `<option ${f.cat === c ? "selected" : ""}>${c}</option>`).join("")}</select></div></div>
    <div class="rv-line">${vpLabel("المشروع", "Project")}<div><select class="select" data-act-change="efProj" ${E}><option value="">— عام —</option>${S.projects.map((p) => `<option value="${p.id}" ${f.projectId === p.id ? "selected" : ""}>${esc(p.name)} — ${esc(custName(p.customerId))}</option>`).join("")}</select></div></div>
    <div class="rv-line">${vpLabel("فاتورة المورد", "Attachment")}<div class="row wrap" style="gap:8px">${view ? "" : `<label class="btn sm">${ic("plus")}إرفاق صورة أو PDF<input type="file" accept="image/*,application/pdf" style="display:none" data-act-change="efFile"></label>`}${f.attachment ? `<span class="chip">${esc(f.attachment.name || "مرفق")}</span>${view ? "" : `<button class="btn sm ghost" data-act="efFileDel">${ic("x")}</button>`}` : view ? '<span class="faint">—</span>' : ""}</div></div>
    ${edit || view ? "" : `<div class="alert ${needs ? "warn" : "ok"}" style="margin-top:12px">${ic(needs ? "clock" : "check")}<div>${needs ? `المبلغ ${nf0.format(th / 100)} ر.س أو أكثر: <b>يُرسل للمالك للاعتماد</b> ولا يُخصم من الحساب قبل القرار.` : "أقل من حد الاعتماد: يُرحّل مباشرة ويصدر رقم سند الصرف."}</div></div>`}
    ${vpSign([["المستلم", "Receiver", ""], ["المحاسب", "Accountant", edit ? userName(edit.requestedBy) : ME.name], ["المعتمد", "Approved by", edit?.reviewedBy ? userName(edit.reviewedBy) : ""]])}
    ${view ? "" : balWarn(`حفظ السند ينقص رصيد ${f.method === "CASH" ? "الصندوق" : "البنك"}${f.amount ? ` بمبلغ <b>${sar(f.amount)}</b>` : ""}${needs ? " بعد اعتماد المالك" : ""}، ويُسجَّل مصروفًا.`)}
    ${view ? "" : `<div class="row vp-acts"><button class="btn" data-act="${mode === "edit" ? "efCancel" : "goBack"}">${mode === "edit" ? "تراجع عن التعديلات" : "إلغاء"}</button><button class="btn primary" data-act="efSave" data-label="حفظ">${ic("check")}${edit ? "حفظ التعديل" : needs ? "إرسال للاعتماد" : "حفظ وترحيل السند"}</button></div>`}
  </div>`;
}
/** التعبئة التلقائية لسند الصرف: من آخر سند لنفس المستفيد */
function efAutoFill(f) {
  const last = S.expenses.filter((e) => e.payee === (f.payee || "").trim() && e.status !== "REJECTED").sort((a, b) => b.at - a.at)[0];
  if (!last) return false;
  Object.assign(f, { cat: last.cat, desc: last.desc || "", method: last.method || f.method, accountId: last.accountId, projectId: last.projectId || "", amount: last.amount, chequeNo: "" });
  return true;
}
route("/expenses/new", ["expenses"], () => {
  if (UI.ef?.editId) UI.ef = null; // تعديل سند قائم يتم داخل السند نفسه، لا هنا
  UI.ef ||= expDefaults();
  const th = S.settings.expenseThreshold;
  return `${pageHead("سند صرف جديد", `أقل من ${nf0.format(th / 100)} ر.س يُرحّل فور الحفظ · ${nf0.format(th / 100)} فأكثر ينتظر اعتماد المالك`)}
  ${expForm("new")}`;
});
Object.assign(ACTIONS, {
  efCat: (el) => (UI.ef.cat = el.value),
  efAmt: (el) => ((UI.ef.amount = parseMoney(el.value)), render()),
  efAcc: (el) => (UI.ef.accountId = el.value),
  efDate: (el) => (UI.ef.date = el.value),
  efProj: (el) => (UI.ef.projectId = el.value),
  efDesc: (el) => (UI.ef.desc = el.value),
  efPayee: (el) => {
    UI.ef.pq = el.value;
    UI.ef.payee = el.value;
    render();
  },
  efPickPayee: (el) => {
    UI.ef.payee = el.dataset.v;
    UI.ef.pq = el.dataset.v;
    if (UI.ef.fill === "auto") efAutoFill(UI.ef);
    render();
  },
  efFill: (el) => {
    UI.ef.fill = el.dataset.k;
    if (UI.ef.fill === "auto" && !efAutoFill(UI.ef) && UI.ef.payee) toast("لا يوجد سند صرف سابق لهذا المستفيد — اكتب الخانات", "warn");
    render();
  },
  efChq: (el) => (UI.ef.chequeNo = el.value),
  efMethodBtn: (el) => {
    const f = UI.ef;
    f.method = el.dataset.k;
    const want = f.method === "CASH" ? "CASH" : "BANK";
    if (byId(S.accounts, f.accountId)?.type !== want) f.accountId = S.accounts.find((a) => a.type === want).id;
    render();
  },
  efMethod: (el) => ACTIONS.efMethodBtn({ dataset: { k: el.value } }),
  efFile: (el) => {
    const file = el.files && el.files[0];
    if (!file) return;
    const meta = { name: file.name, size: file.size, type: file.type };
    if (file.size > 400 * 1024) {
      UI.ef.attachment = meta;
      toast("الملف كبير — حُفظ اسمه فقط في نسخة العرض", "warn");
      return render();
    }
    const rd = new FileReader();
    rd.onload = () => ((UI.ef.attachment = { ...meta, data: rd.result }), render());
    rd.readAsDataURL(file);
  },
  efFileDel: () => ((UI.ef.attachment = null), render()),
  efSave: (el) =>
    runAction(
      el,
      () => {
        const f = UI.ef;
        if (!(f.payee || "").trim()) throw new DomainError("اكتب اسم المستفيد (اصرفوا للمكرم)");
        if (!(f.amount > 0)) throw new DomainError("اكتب المبلغ");
        const input = { cat: f.cat, amount: f.amount, accountId: f.accountId, desc: f.desc, payee: f.payee, method: f.method, chequeNo: f.chequeNo, projectId: f.projectId, attachment: f.attachment };
        const r = f.editId ? { expense: updateExpense(f.editId, input, ME), edited: true } : createExpense({ ...input, at: isoDay(Date.now()) === f.date ? Date.now() : parseDay(f.date) + 12 * 3600000, idemKey: f.key }, ME);
        UI.ef = null;
        if (location.hash === "#/expenses/" + r.expense.id) render();
        else location.hash = "#/expenses/" + r.expense.id;
        return r;
      },
      (r) => (r.edited ? "تم تعديل السند — سُجّل في التدقيق" : r.duplicate ? "المصروف مسجل مسبقًا" : r.expense.status === "PENDING" ? "أُرسل السند لاعتماد المالك — يصدر رقم سند الصرف بعد الاعتماد" : `تم حفظ سند الصرف ${r.expense.pvNo}`),
    ),
  exDecide: (el) => {
    const ap = S.approvals.find((a) => a.type === "EXPENSE" && a.entityId === el.dataset.id && a.status === "PENDING");
    if (!ap) return toast("لا يوجد طلب اعتماد لهذا السند", "warn");
    if (el.dataset.d === "APPROVED") return runAction(el, () => decideApproval(ap.id, "APPROVED", "", ME), "تم اعتماد السند وترحيله");
    UI.exr = { ap: ap.id, reason: "" };
    openModal("رفض سند الصرف", () => `<div class="field"><label>سبب الرفض *</label><input class="input" id="exr-r" data-act-input="exrR" value="${esc(UI.exr.reason)}" placeholder="مثال: لا توجد فاتورة مورد"></div>`, `<button class="btn danger" data-act="exrSave" data-label="رفض">رفض السند</button><button class="btn" data-act="closeModal">إلغاء</button>`);
  },
  efCancel: () => ((UI.ef = UI.ef?.editId ? expEditState(byId(S.expenses, UI.ef.editId)) : null), render()),
  exrR: (el) => (UI.exr.reason = el.value),
  exrSave: (el) => runAction(el, () => { const a = decideApproval(UI.exr.ap, "REJECTED", UI.exr.reason, ME); closeModal(); return a; }, "تم رفض السند"),
});
const EXP_BADGE = { PENDING: ["بانتظار اعتماد المالك", "b-amber"], APPROVED: ["مرحّل", "b-green"], REJECTED: ["مرفوض", "b-red"] };
route("/expenses/:id", ["expenses"], ({ id }) => {
  const e = byId(S.expenses, id);
  if (!e) return emptyBox("غير موجود");
  const fin = ["OWNER", "FINANCE"].includes(ME.role);
  const pending = e.status === "PENDING";
  const [bt, bc] = EXP_BADGE[e.status];
  const canEdit = (pending && (fin || e.requestedBy === ME.id)) || (e.status === "APPROVED" && fin);
  // السند يُفتح بورقته نفسها، والتعديل في خاناته مباشرة (طلب العميل: التعديل على نفس السند)
  if (UI.ef?.editId !== e.id || UI.ef.status !== e.status) UI.ef = expEditState(e);
  const acts = [
    pending && ME.role === "OWNER" ? `<button class="btn success" data-act="exDecide" data-id="${e.id}" data-d="APPROVED" data-label="اعتماد">${ic("check")}اعتماد وترحيل</button><button class="btn danger" data-act="exDecide" data-id="${e.id}" data-d="REJECTED">رفض</button>` : "",
    e.status === "APPROVED" && e.pvNo ? `<a class="btn primary" href="#/print/pv/exp/${e.id}">${ic("print")}طباعة السند</a>` : "",
  ].join("");
  const att = e.attachment && typeof e.attachment === "object" ? e.attachment : null;
  return `${pageHead(`سند صرف ${e.pvNo || e.no}`, `${esc(e.payee || e.cat)} · ${fmtDT(e.at)}${canEdit ? " · عدّل في السند نفسه ثم «حفظ التعديل»" : ""}`, `<span class="badge ${bc}">${bt}</span>${acts}`, `<a href="#/vouchers">سندات الصرف</a> / ${e.pvNo || e.no}`)}
  ${pending ? `<div class="alert warn" style="margin-bottom:14px">${ic("clock")}<div><b>بانتظار اعتماد المالك</b> — طلبه ${esc(userName(e.requestedBy))}. لا يُخصم من ${esc(accName(e.accountId))} ولا يصدر رقم سند الصرف قبل الاعتماد.${ME.role === "OWNER" ? " احفظ أي تعديل قبل الاعتماد." : ""}</div></div>` : ""}
  ${e.status === "REJECTED" ? `<div class="alert danger" style="margin-bottom:14px">${ic("ban")}<div><b>مرفوض</b> — ${esc(e.reason || "")} (${esc(userName(e.reviewedBy))})</div></div>` : ""}
  ${e.status === "APPROVED" && canEdit ? `<div class="alert info" style="margin-bottom:14px">${ic("info")}<div>السند مرحّل برقم <b class="num">${e.pvNo}</b> (مصروف <span class="num">${e.no}</span>): يُعدّل المستفيد والبيان والمشروع ورقم الشيك والمرفق فقط، والمبلغ لا يتغير بعد الترحيل. كل تعديل يُسجّل باسمك.</div></div>` : ""}
  ${expForm(canEdit ? "edit" : "view")}
  ${att?.data && /^data:image/.test(att.data) ? `<div class="card card-b" style="margin-top:14px;max-width:980px"><b>صورة فاتورة المورد</b><div style="margin-top:10px"><img src="${att.data}" alt="فاتورة المورد" style="max-width:100%;max-height:420px;border-radius:10px;border:1px solid var(--border)"></div></div>` : ""}`;
});

/* ─── مركز الموافقات ─── */
route("/approvals", ["*"], () => {
  const pending = S.approvals.filter((a) => a.status === "PENDING").sort((a, b) => b.at - a.at);
  const done = S.approvals.filter((a) => a.status !== "PENDING").sort((a, b) => b.decidedAt - a.decidedAt);
  const TYPE = { EXPENSE: "مصروف فوق الحد", SALE_DISCOUNT: "خصم فوق صلاحية البائع", JOURNAL: "قيد يومية يدوي" };
  const impact = (a) => {
    if (a.type === "EXPENSE") {
      const e = byId(S.expenses, a.entityId);
      return `عند الاعتماد: يُخصم ${money(e.amount)} مرة واحدة من <b>${esc(accName(e.accountId))}</b> (الرصيد الآن ${money(accountBalance(e.accountId))}). عند الرفض: لا أثر.`;
    }
    if (a.type === "JOURNAL") {
      const e = byId(S.ledger.entries, a.entityId);
      return `عند الاعتماد: يُرحّل القيد ${esc(e.no)} (${e.lines.map((l) => esc(accLabel(l.acc)) + " " + (l.dr ? "مدين " + money(l.dr) : "دائن " + money(l.cr))).join("، ")}). عند الرفض: لا أثر.`;
    }
    const s = byId(S.sales, a.entityId);
    return `عند الاعتماد: يُخصم المخزون وتصدر فاتورة ${money(s.total)} على ${esc(custName(s.customerId))}. عند الرفض: يُلغى البيع دون أثر.`;
  };
  return `${pageHead("مركز الموافقات", "كل قرار يحفظ الأثر قبل/بعد ومن نفّذه ومتى — ولا يتكرر أثره لو أُرسل مرتين")}
  <div class="grid g2">${pending.map((a) => `<div class="card card-b"><div class="row between"><span class="chip">${TYPE[a.type]}</span><span class="xs muted num">${fmtDT(a.at)}</span></div><div class="bold" style="margin:8px 0">${esc(a.summary)}</div><div class="small muted">طلبه: ${esc(userName(a.requestedBy))} · <a class="link" href="#/${a.type === "EXPENSE" ? "expenses/" + a.entityId : a.type === "JOURNAL" ? "ledger/" + a.entityId : "sales/" + a.entityId}">فتح المستند</a></div><div class="alert info" style="margin-top:8px">${ic("info")}<div>${impact(a)}</div></div><div class="field" style="margin-top:10px"><input class="input" id="apr-${a.id}" placeholder="سبب القرار (إلزامي عند الرفض)"></div><div class="row" style="margin-top:10px"><button class="btn success" data-act="decide" data-a="${a.id}" data-d="APPROVED" data-label="اعتماد">${ic("check")}اعتماد</button><button class="btn danger" data-act="decide" data-a="${a.id}" data-d="REJECTED" data-label="رفض">${ic("x")}رفض</button></div></div>`).join("") || `<div class="card span2">${emptyBox("لا طلبات معلقة", "approve")}</div>`}</div>
  <div class="section-title">القرارات السابقة</div>
  ${table("approvals-done", [
    { key: "at", label: "تاريخ القرار", value: (a) => a.decidedAt, render: (a) => `<span class="num">${fmtDT(a.decidedAt)}</span>` },
    { key: "t", label: "النوع", text: (a) => TYPE[a.type] },
    { key: "s", label: "الطلب", text: (a) => a.summary },
    { key: "req", label: "الطالب", text: (a) => userName(a.requestedBy) },
    { key: "by", label: "صاحب القرار", text: (a) => userName(a.decidedBy) },
    { key: "st", label: "القرار", text: (a) => a.status, render: (a) => badge(a.status) },
    { key: "r", label: "السبب", text: (a) => a.reason || "—" },
  ], done, { sort: "at" })}`;
});
ACTIONS.decide = (el) => {
  const reason = document.getElementById("apr-" + el.dataset.a)?.value || "";
  runAction(el, () => decideApproval(el.dataset.a, el.dataset.d, reason, ME), el.dataset.d === "APPROVED" ? "تم اعتماد العملية" : "تم رفض الطلب");
};

/* ─── يومية الصندوق (بنفس تبويب ملف Excel الحالي) ─── */
route("/daily", ["daily"], (_, query) => {
  const day = query.d || isoDay(Date.now());
  const from = parseDay(day),
    to = from + DAY;
  const txs = transactions().filter((t) => t.at >= from && t.at < to);
  const pays = S.payments.filter((p) => p.at >= from && p.at < to);
  const cashSalesIds = new Set(S.sales.filter((s) => s.term === "CASH").map((s) => s.invoiceId));
  const isCashSale = (p) => p.allocations.every((a) => cashSalesIds.has(a.invoiceId)) && p.notes?.startsWith("دفعة عند البيع");
  const rowsFor = (pred) => pays.filter(pred);
  const cashSales = rowsFor(isCashSale);
  const receipts = rowsFor((p) => !isCashSale(p));
  const deps = S.deposits.filter((d) => d.at >= from && d.at < to);
  const exps = S.expenses.filter((e) => e.status === "APPROVED" && e.postedAt >= from && e.postedAt < to);
  const col = (arr, f) => ({ cheque: arr.filter((x) => f(x) === "CHEQUE").reduce((a, x) => a + x.amount, 0), cash: arr.filter((x) => f(x) !== "CHEQUE").reduce((a, x) => a + x.amount, 0) });
  const cs = col(cashSales, (p) => p.method),
    rc = col(receipts, (p) => p.method),
    dp = col(deps.filter((d) => d.kind === "RECEIVED"), () => "CASH"),
    ex = col(exps, () => "CASH");
  const tbl = (title, list, cols) => `<div class="card"><div class="card-h"><h3>${title}</h3></div><div class="tbl-wrap"><table class="tbl"><thead><tr>${cols.map((c) => `<th>${c[0]}</th>`).join("")}</tr></thead><tbody>${list.map((x) => `<tr>${cols.map((c) => `<td>${c[1](x)}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${cols.length}" class="faint" style="text-align:center">لا حركات</td></tr>`}</tbody></table></div></div>`;
  return `${pageHead("الحركة اليومية للصندوق — فرع المدينة", "تُولَّد تلقائيًا من السندات بنفس تبويب اليومية الحالية — بلا إدخال يدوي", `<input type="date" class="input" style="width:170px" value="${day}" max="${isoDay(Date.now())}" data-act-change="dailyDay"><a class="btn" href="#/print/daily/${day}">${ic("print")}طباعة اليومية</a>`)}
  <div class="grid g4">${kpi({ label: "المبيعات النقدية", value: sar(cs.cash + cs.cheque), icon: "cart" })}${kpi({ label: "مقبوضات العملاء", value: sar(rc.cash + rc.cheque), icon: "cash", color: "#047857" })}${kpi({ label: "المصروفات", value: sar(ex.cash), icon: "wallet", color: "#d1495b" })}${kpi({ label: "صافي اليوم", value: sar(cs.cash + cs.cheque + rc.cash + rc.cheque + dp.cash - ex.cash - deps.filter((d) => d.kind === "REFUNDED").reduce((a, d) => a + d.amount, 0)), icon: "repeat" })}</div>
  <div class="grid g2" style="margin-top:14px">
    ${tbl("المبيعات النقدية", cashSales, [["رقم السند", (p) => `<a class="link num" href="#/payments/${p.id}">${p.no}</a>`], ["المندوب", (p) => esc(p.repName)], ["نقدية", (p) => (p.method !== "CHEQUE" ? money(p.amount) : "")], ["شيك", (p) => (p.method === "CHEQUE" ? money(p.amount) : "")]])}
    ${tbl("مقبوضات العملاء", receipts, [["رقم السند", (p) => `<a class="link num" href="#/payments/${p.id}">${p.no}</a>`], ["العميل", (p) => esc(custName(p.customerId))], ["المندوب", (p) => esc(p.repName)], ["الحساب", (p) => esc(accName(p.accountId))], ["نقدية", (p) => (p.method !== "CHEQUE" ? money(p.amount) : "")], ["شيك", (p) => (p.method === "CHEQUE" ? money(p.amount) : "")]])}
    ${tbl("المصروفات", exps, [["السند", (e) => `<span class="num">${e.no}</span>`], ["التبويب", (e) => esc(e.cat)], ["البيان", (e) => esc(e.desc)], ["الحساب", (e) => esc(accName(e.accountId))], ["المبلغ", (e) => money(e.amount)]])}
    ${tbl("التأمينات (ليست إيرادًا)", deps, [["العقد", (d) => `<a class="link num" href="#/rentals/${d.rentalId}">${byId(S.rentals, d.rentalId).no}</a>`], ["النوع", (d) => ({ RECEIVED: "قبض", REFUNDED: "رد", FORFEITED: "حسم" })[d.kind]], ["الحساب", (d) => esc(accName(d.accountId))], ["المبلغ", (d) => money(d.amount)]])}
  </div>
  <div class="card" style="margin-top:14px"><div class="card-h"><h3>أرصدة الحسابات (عهدة مدير الفرع)</h3></div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>الحساب</th><th>الرصيد السابق</th><th>قبض</th><th>صرف</th><th>الرصيد الحالي</th></tr></thead><tbody>${S.accounts
    .map((a) => {
      const t = txs.filter((x) => x.accountId === a.id);
      const inn = t.filter((x) => x.dir === "IN").reduce((s, x) => s + x.amount, 0);
      const out = t.filter((x) => x.dir === "OUT").reduce((s, x) => s + x.amount, 0);
      return `<tr class="click" data-go="/accounts/${a.id}"><td class="bold">${esc(a.name)}</td><td>${money(accountBalance(a.id, from))}</td><td style="color:var(--green)">${money(inn)}</td><td style="color:var(--red)">${money(out)}</td><td><b>${money(accountBalance(a.id, to))}</b></td></tr>`;
    })
    .join("")}</tbody></table></div><div class="card-b row between small muted"><span>محاسب الفرع: ${esc(userName("u-fin"))}</span><span>مدير الفرع: —</span><span>المدير العام: أ/ سليمان الجربوع</span></div></div>`;
});
ACTIONS.dailyDay = (el) => go("/daily?d=" + el.value);

/* ─── سندات الصرف: كل مبلغ يخرج من الصندوق أو البنك له سند برقم ─── */
route("/vouchers", ["expenses"], () => {
  const rows = paymentVouchers();
  return `${pageHead("سندات الصرف", "يُعبّأ السند يدويًا ويُعدّل ويُعتمد من داخله — المعلّق لا يصدر له رقم قبل اعتماد المالك", `<button class="btn primary" data-act="quick" data-h="@expense">${ic("plus")}سند صرف جديد</button>`)}
  ${table(
    "vouchers",
    [
      { key: "no", label: "رقم السند", text: (v) => v.no, render: (v) => `<a class="link num" href="#/${v.kind === "exp" ? "expenses/" + v.id : `print/pv/${v.kind}/${v.id}`}">${v.no}</a>` },
      { key: "at", label: "التاريخ", value: (v) => v.at, text: (v) => fmtDate(v.at), render: (v) => dateNum(v.at) },
      { key: "payee", label: "اصرفوا للمكرم", text: (v) => v.payee },
      { key: "amt", label: "المبلغ", value: (v) => v.amount, render: (v) => `<b>${sar(v.amount)}</b>` },
      { key: "for", label: "وذلك مقابل", text: (v) => v.forWhat },
      { key: "m", label: "الطريقة", text: (v) => METHOD[v.method] + (v.chequeNo ? " " + v.chequeNo : "") },
      { key: "acc", label: "الحساب", text: (v) => accName(v.accountId) },
      { key: "proj", label: "المشروع", text: (v) => (v.projectId ? projName(v.projectId) : "—") },
      { key: "by", label: "المحاسب", text: (v) => userName(v.by) },
      { key: "ap", label: "المعتمد", text: (v) => userName(v.approvedBy) },
      { key: "src", label: "المصدر", text: (v) => (v.kind === "exp" ? "مصروف " + v.ref : "رد تأمين"), render: (v) => `<span class="chip">${v.kind === "exp" ? "مصروف" : "رد تأمين"}</span>` },
    ],
    rows,
    {
      sort: "at",
      rowLink: (v) => (v.kind === "exp" ? "/expenses/" + v.id : `/print/pv/${v.kind}/${v.id}`),
      hidden: ["proj", "ap"],
      filters: [
        { key: "acc", label: "الحساب", options: S.accounts.map((a) => [a.id, a.name]), match: (v, x) => v.accountId === x },
        { key: "src", label: "المصدر", options: [["exp", "مصروفات"], ["dep", "رد تأمين"]], match: (v, x) => v.kind === x },
        { key: "m", label: "الطريقة", options: [["CASH", "نقدًا"], ["CHEQUE", "شيك"], ["TRANSFER", "تحويل"]], match: (v, x) => v.method === x },
      ],
      footer: (c, data) => (c.key === "amt" ? sar(data.reduce((a, v) => a + v.amount, 0)) : c.key === "no" ? "الإجمالي" : ""),
    },
  )}`;
});

route("/print/pv/:kind/:id", ["expenses"], ({ kind, id }) => {
  const v = paymentVouchers().find((x) => x.kind === kind && x.id === id);
  if (!v) throw new DomainError("لا يوجد سند صرف لهذا المستند — المصروف لم يُعتمد بعد");
  const acc = byId(S.accounts, v.accountId);
  return printWrap(
    `<div class="print-sheet" style="min-height:640px" data-doc="${v.no}">${sheetHead(v.no, "سنـد صـرف — Payment Voucher")}
    <div class="row between" style="margin-top:6px"><div class="small">التاريخ: <b class="num">${fmtHijri(v.at)}</b><br>الموافق: <b class="num">${fmtDate(v.at)}</b> م</div><div class="ps-amount"><span class="num">${nf2.format(v.amount / 100)}</span><span>ريال S.R.</span></div></div>
    <div class="ps-box">
      <div class="ps-line"><span>اصرفوا للمكرم / Pay To Mr.</span><b>${esc(v.payee)}</b></div>
      <div class="ps-line"><span>مبلغًا وقدره / Amount of S.R</span><b>${tafqeet(v.amount)}</b></div>
      <div class="ps-line"><span>نقدًا / شيك رقم</span><b>${v.method === "CHEQUE" ? "شيك رقم " + esc(v.chequeNo) : METHOD[v.method]}</b></div>
      <div class="ps-line"><span>على بنك / Bank</span><b>${acc.type === "BANK" ? esc(acc.bank || acc.name) : "—"}</b><span style="min-width:auto;color:#1e3a8a">تاريخ</span><b class="num" style="flex:0 0 auto">${fmtDate(v.at)}</b></div>
      <div class="ps-line"><span>وذلك مقابل / On Account of</span><b>${esc(v.forWhat)}${v.projectId ? " — مشروع " + esc(projName(v.projectId)) : ""}</b></div>
      <div class="ps-line"><span>من حساب</span><b>${esc(acc.name)} <span style="color:#64748b">· مرجع ${esc(v.ref)}</span></b></div>
    </div>
    <div class="ps-sign"><div>المحاسب Accountant: ${esc(userName(v.by))}</div><div>المعتمد: ${esc(userName(v.approvedBy))}</div><div>المستلم Receiver</div></div>${tplStamp(v.at)}${sheetFoot()}</div>`,
    "#/vouchers",
  );
});
