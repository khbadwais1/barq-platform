/* ═══════════ تقارير بنفس نماذج المؤسسة: فاتورة إيجارات الفترة، كشف الحساب، الحركة الشهرية، دفتر الصندوق ═══════════ */
"use strict";

const dayToISO = (d) => isoDay(dayStart(d));
const isoToDay = (s) => dayNo(parseDay(s));

/**
 * بنود «فاتورة إيجارات الفترة» كما في كشف المؤسسة:
 * لكل صنف فترات ثابتة الكمية: الكمية، من، إلى، الأيام (شاملة)، الإيجار الشهري، المبلغ = الكمية × الشهري ÷ 30 × الأيام.
 * تبدأ من آخر يوم مفوتر لكل بند حتى لا يُفوتر اليوم مرتين.
 */
function rentalPeriodRows(cid, pid, fromDay, toDay) {
  const rows = [];
  for (const r of S.rentals.filter((r) => r.customerId === cid && (!pid || r.projectId === pid) && r.status !== "CANCELLED")) {
    r.lines.forEach((l, i) => {
      const ev = lineEvents(r.id, i).sort((a, b) => a.day - b.day);
      if (!ev.length) return;
      const start = Math.max(fromDay, l.billedThrough ?? -Infinity, Math.min(...ev.map((e) => e.day)));
      const endEx = toDay + 1;
      if (endEx <= start) return;
      // نقاط التغيّر داخل الفترة
      const cuts = [...new Set([start, ...ev.map((e) => e.day).filter((d) => d > start && d < endEx), endEx])].sort((a, b) => a - b);
      for (let k = 0; k < cuts.length - 1; k++) {
        const a = cuts[k],
          b = cuts[k + 1];
        const qty = ev.filter((e) => e.day <= a).reduce((s, e) => s + e.delta, 0);
        if (qty <= 0) continue;
        const days = b - a;
        const dn = S.movements.find((m) => m.rentalId === r.id && m.lineIdx === i && m.type === "RENTAL_OUT" && dayNo(m.at) === a);
        rows.push({
          rentalId: r.id,
          rentalNo: r.no,
          projectId: r.projectId,
          name: l.name,
          qty,
          fromDay: a,
          toDay: b - 1,
          days,
          monthly: Math.round((l.rate * 30) / lineDays(r, l)),
          amount: Math.round((qty * days * l.rate) / lineDays(r, l)),
          ref: dn ? byId(S.deliveries, dn.dnId)?.no : "",
        });
      }
    });
  }
  return rows.sort((x, y) => x.fromDay - y.fromDay || x.rentalNo.localeCompare(y.rentalNo));
}

function statementPeriod(query) {
  const today = dayNo(Date.now());
  return { from: query.from ? isoToDay(query.from) : today - 120, to: query.to ? isoToDay(query.to) : today };
}
function periodPicker(base, cid, pid, from, to) {
  return `<div class="row wrap"><span class="muted small">الفترة من</span><input type="date" class="input" style="width:155px;height:36px" value="${dayToISO(from)}" data-act-change="stmtFrom" data-base="${base}" data-c="${cid}" data-p="${pid || ""}" data-other="${dayToISO(to)}"><span class="muted small">إلى</span><input type="date" class="input" style="width:155px;height:36px" value="${dayToISO(to)}" max="${isoDay(Date.now())}" data-act-change="stmtTo" data-base="${base}" data-c="${cid}" data-p="${pid || ""}" data-other="${dayToISO(from)}"></div>`;
}
Object.assign(ACTIONS, {
  stmtBill: (el) => {
    const { c, p, to } = el.dataset;
    const n = statementUnbilled(c, p || null, +to).length;
    confirmDialog("إصدار فاتورة الإيجار من الكشف", `ستصدر <b class="num">${n}</b> فاتورة إيجار (فاتورة لكل عقد) عن الأيام غير المفوترة حتى <b class="num">${fmtDate(dayStart(+to))}</b>، وتظهر في الكشف. لا يُفوتر أي يوم مرتين.`, () =>
      runAction(null, () => { closeModal(); return billFromStatement(c, p || null, +to, ME); }, (out) => `صدرت ${out.length} فاتورة إيجار: ${out.map((i) => i.no).join("، ")}`), { danger: false, yes: "إصدار الفاتورة" });
  },
  stmtFrom: (el) => go(`${el.dataset.base}/${el.dataset.c}?from=${el.value}&to=${el.dataset.other}${el.dataset.p ? "&project=" + el.dataset.p : ""}`),
  stmtTo: (el) => go(`${el.dataset.base}/${el.dataset.c}?from=${el.dataset.other}&to=${el.value}${el.dataset.p ? "&project=" + el.dataset.p : ""}`),
});

route("/print/rentbill/:id", [], ({ id }, query) => {
  const c = byId(S.customers, id);
  if (!canSeeCustomer(ME, c)) throw new DomainError("خارج نطاق صلاحيتك");
  const pid = query.project || null;
  const { from, to } = statementPeriod(query);
  const rows = rentalPeriodRows(id, pid, from, to);
  const total = rows.reduce((a, r) => a + r.amount, 0);
  const vat = vatOf(total, S.settings.vatRate);
  const canBill = can(ME, "rentals.bill") && total > 0;
  const blank = Math.max(0, 14 - rows.length);
  const sheet = `<div class="print-sheet">${sheetHead(c.fileNo ? "ملف " + c.fileNo : c.code, "فاتورة إيجارات الفترة")}
    <div class="ps-fields"><div>اسم العميل: <b>${esc(c.name)}</b></div><div>الفترة من <b class="num">${fmtDate(dayStart(from))}</b> إلى <b class="num">${fmtDate(dayStart(to))}</b></div><div>المشروع: <b>${pid ? esc(projName(pid)) : "كل المشاريع"}</b></div><div>المندوب: <b>${esc(byId(S.reps, c.repId)?.name || "—")}</b></div></div>
    <table class="ps-table"><thead><tr><th rowspan="2">م</th><th rowspan="2" style="width:22%">البيان</th><th rowspan="2">العدد</th><th colspan="2">التاريخ</th><th rowspan="2">الأيام</th><th rowspan="2">الإيجار الشهري</th><th rowspan="2">المبلغ</th><th rowspan="2">ملاحظات</th></tr><tr><th>من</th><th>إلى</th></tr></thead>
    <tbody>${rows.map((r, k) => `<tr><td>${k + 1}</td><td style="text-align:right">${esc(r.name)}</td><td class="num">${nf0.format(r.qty)}</td><td class="num">${fmtDate(dayStart(r.fromDay))}</td><td class="num">${fmtDate(dayStart(r.toDay))}</td><td class="num">${r.days}</td><td class="num">${nf2.format(r.monthly / 100)}</td><td class="num">${nf2.format(r.amount / 100)}</td><td class="small">${r.ref ? "س رقم " + r.ref : ""}</td></tr>`).join("")}${Array.from({ length: blank }, () => "<tr>" + "<td></td>".repeat(9) + "</tr>").join("")}</tbody>
    <tfoot><tr><th colspan="7" style="text-align:right">الإجمالي قبل الضريبة</th><th class="num">${nf2.format(total / 100)}</th><th></th></tr><tr><td colspan="7" style="text-align:right">ضريبة القيمة المضافة ${S.settings.vatRate}%</td><td class="num">${nf2.format(vat / 100)}</td><td></td></tr><tr><th colspan="7" style="text-align:right">الإجمالي :- ${tafqeet(total + vat)}</th><th class="num">${nf2.format((total + vat) / 100)}</th><th></th></tr></tfoot></table>
    <div class="xs" style="margin-top:8px;color:#475569">طريقة الحساب: العدد × الإيجار الشهري ÷ 30 × عدد الأيام (شاملة يوم التسليم ويوم الرد). الأصناف المرافقة بسعر صفر تظهر للمطابقة الكمية.</div>
    <div class="ps-sign"><div>المستلم</div><div>${COMPANY.name}</div></div>${tplStamp(Date.now())}${sheetFoot()}</div>`;
  return `<div class="content" style="max-width:1150px">${pageHead("فاتورة إيجارات الفترة", `${esc(c.name)} — بنفس شكل كشف «ف» المعتمد في المؤسسة`, `${CARD_EDITORS.includes(ME.role) ? `<div class="seg" role="tablist" aria-label="طريقة التعبئة"><button class="on">${ic("refresh")} تعبئة تلقائية</button><button data-act="goHref" data-h="${msUrl(id, pid)}" title="يفتح الكشف اليدوي: المحاسب يكتب «فاتورة الحساب» بالاستهلاك الفعلي">${ic("edit")} تعبئة يدوية</button></div>` : ""}${periodPicker("/print/rentbill", id, pid, from, to)}${canBill ? `<button class="btn success" data-act="issuePeriod" data-c="${id}" data-p="${pid || ""}" data-to="${to}">${ic("file")}إصدار الفاتورة (${nf2.format((total + vat) / 100)})</button>` : ""}${pdfBtn()}<button class="btn primary" onclick="window.print()">${ic("print")}طباعة</button><a class="btn" href="#/customers/${id}${pid ? "?project=" + pid : ""}">رجوع</a>`)}
  ${rows.length ? "" : `<div class="alert info" style="margin-bottom:12px">${ic("info")}<div>لا توجد أيام إيجار غير مفوترة في هذه الفترة.</div></div>`}
  ${canBill ? balWarn(`«إصدار الفاتورة» يزيد المستحق على العميل بمبلغ <b>${sar(total + vat)}</b> ويُعلّم الأيام مفوترة.`) : ""}
  <div class="print-wrap">${sheet}</div></div>`;
});
ACTIONS.issuePeriod = (el) => {
  const cid = el.dataset.c,
    pid = el.dataset.p || null,
    to = +el.dataset.to;
  confirmDialog("إصدار فاتورة إيجارات الفترة", "تصدر فاتورة إيجار لكل عقد بالأيام غير المفوترة حتى نهاية الفترة، ولا يُفوتر اليوم نفسه مرة ثانية.", () =>
    runAction(
      null,
      () => {
        const out = [];
        for (const r of S.rentals.filter((r) => r.customerId === cid && (!pid || r.projectId === pid))) {
          if (rentalUnbilled(r, to + 1).gross > 0) out.push(billRental(r.id, ME, to + 1));
        }
        if (!out.length) throw new DomainError("لا توجد قيمة غير مفوترة");
        go(`/print/acct/${cid}${pid ? "?project=" + pid : ""}`);
        return out;
      },
      (out) => `صدرت ${out.length} فاتورة: ${out.map((i) => i.no).join("، ")}`,
    ),
  { danger: false, yes: "إصدار" });
};

/* كشف حساب العميل (نموذج «ك»): رصيد سابق، مدين/دائن بالفترة، رصيد، وملحوظة المطابقة */
/** حركات الكشف التلقائي من النظام: الرصيد السابق وحركات الفترة (فواتير مدين، سندات قبض دائن) */
function acctAutoRows(id, pid, fromT, toT) {
  const inP = (x) => x.customerId === id && (!pid || x.projectId === pid);
  const ent = [];
  for (const i of S.invoices.filter((i) => inP(i) && i.status !== "CANCELLED"))
    ent.push({ at: i.at, desc: i.kind === "RENTAL" ? (i.periodFrom ? `إيجارات الفترة من ${fmtDate(i.periodFrom)} إلى ${fmtDate(i.periodTo - DAY)}` : "إيجار — قيمة العقد") : i.kind === "SALE" ? "مبيعات" : i.items[0].desc.split(" — ")[0], no: i.no, debit: i.total, credit: 0 });
  for (const p of S.payments.filter((p) => p.customerId === id && payLive(p))) {
    const amt = payCredit(p, pid);
    if (amt) ent.push({ at: p.at, desc: `دفعة — ${METHOD[p.method]}${p.repName ? " (المندوب " + p.repName + ")" : ""}${p.advanceTotal ? " — منها رصيد للعميل (دفعة مقدمة)" : ""}`, no: p.no, debit: 0, credit: amt });
  }
  ent.sort((a, b) => a.at - b.at);
  const opening = ent.filter((e) => e.at < fromT).reduce((s, e) => s + e.debit - e.credit, 0);
  const rows = ent.filter((e) => e.at >= fromT && e.at < toT);
  return { opening, rows };
}
route("/print/acct/:id", [], ({ id }, query) => {
  const c = byId(S.customers, id);
  if (!canSeeCustomer(ME, c)) throw new DomainError("خارج نطاق صلاحيتك");
  const pid = query.project || null;
  const { from, to } = statementPeriod(query);
  const fromT = dayStart(from),
    toT = dayStart(to + 1);
  if (query.mode === "manual") return manualStatementPage(c, pid, from, to, query);
  const { opening, rows } = acctAutoRows(id, pid, fromT, toT);
  let bal = opening;
  rows.forEach((r) => (r.bal = bal += r.debit - r.credit));
  const dSum = rows.reduce((s, r) => s + r.debit, 0),
    cSum = rows.reduce((s, r) => s + r.credit, 0);
  const unb = statementUnbilled(id, pid, to);
  const unbT = unb.reduce((s, x) => s + x.total, 0);
  const sheet = `<div class="print-sheet">${sheetHead(c.fileNo ? "ملف " + c.fileNo : c.code, `كشف حساب الفترة من ${fmtDate(fromT)} إلى ${fmtDate(toT - DAY)}`)}
    <div class="ps-fields"><div>اسم العميل: <b>${esc(c.name)}</b></div><div>المشروع: <b>${pid ? esc(projName(pid)) : "كل المشاريع"}</b></div></div>
    <table class="ps-table"><thead><tr><th>التاريخ</th><th style="width:40%">البيان</th><th>رقم المستند</th><th>مدين</th><th>دائن</th><th>الرصيد</th></tr></thead>
    <tbody><tr><td></td><td style="text-align:right"><b>رصيد الكشف السابق</b></td><td></td><td></td><td></td><td class="num"><b>${nf2.format(opening / 100)}</b></td></tr>${rows.map((r) => `<tr><td class="num">${fmtDate(r.at)}</td><td style="text-align:right">${esc(r.desc)}</td><td class="num">${r.no}</td><td class="num">${r.debit ? nf2.format(r.debit / 100) : ""}</td><td class="num">${r.credit ? nf2.format(r.credit / 100) : ""}</td><td class="num">${nf2.format(r.bal / 100)}</td></tr>`).join("")}${Array.from({ length: Math.max(0, 10 - rows.length) }, () => "<tr>" + "<td></td>".repeat(6) + "</tr>").join("")}</tbody>
    <tfoot><tr><th colspan="3" style="text-align:right">الإجمالي ( ${tafqeet(Math.max(0, bal)).replace("فقط ", "")} )</th><th class="num">${nf2.format(dSum / 100)}</th><th class="num">${nf2.format(cSum / 100)}</th><th class="num">${nf2.format(bal / 100)}</th></tr></tfoot></table>
    ${unb.length ? `<div style="margin-top:10px;font-weight:800;color:#1e3a8a">إيجار مستحق لم تصدر فاتورته حتى ${fmtDate(toT - DAY)}</div>
    <table class="ps-table" style="margin-top:4px"><thead><tr><th>العقد</th><th>المشروع</th><th>قبل الضريبة</th><th>شامل الضريبة</th></tr></thead><tbody>${unb.map((x) => `<tr><td class="num">${x.r.no}</td><td>${esc(projName(x.r.projectId))}</td><td class="num">${nf2.format(x.gross / 100)}</td><td class="num">${nf2.format(x.total / 100)}</td></tr>`).join("")}</tbody>
    <tfoot><tr><th colspan="3" style="text-align:right">الرصيد شاملًا الإيجار غير المفوتر</th><th class="num">${nf2.format((bal + unbT) / 100)}</th></tr></tfoot></table>` : ""}
    <div class="small" style="margin-top:12px;color:#0f172a"><b>ملحوظة:</b> كشف الحساب المقدم مطابق ماليًا وكميًا في حالة عدم الاعتراض عليه خلال ثلاثة أيام من توقيعكم بالاستلام.</div>
    <div class="ps-sign"><div>المستلم</div><div>${COMPANY.name}</div></div>${tplStamp(Date.now())}${sheetFoot()}</div>`;
  return `<div class="content" style="max-width:1150px">${pageHead("كشف حساب العميل", `${esc(c.name)} — بنفس شكل كشف «ك» المعتمد في المؤسسة`, `${acctModeSeg(id, pid, from, to, "auto")}${periodPicker("/print/acct", id, pid, from, to)}${unb.length && CARD_EDITORS.includes(ME.role) ? `<button class="btn primary" data-act="stmtBill" data-c="${id}" data-p="${pid || ""}" data-to="${to}" data-label="إصدار فاتورة الإيجار">${ic("file")}إصدار فاتورة الإيجار (${nf2.format(unbT / 100)})</button>` : ""}${bal > 0 ? waButton(c.mobile, msgStatement(c, bal), "واتساب الرصيد") : ""}${pdfBtn()}<button class="btn primary" onclick="window.print()">${ic("print")}طباعة</button><a class="btn" href="#/customers/${id}${pid ? "?project=" + pid : ""}">رجوع</a>`)}${unb.length && CARD_EDITORS.includes(ME.role) ? balWarn(`«إصدار فاتورة الإيجار» يزيد المستحق على العميل بمبلغ <b>${sar(unbT)}</b>.`) : ""}<div class="print-wrap">${sheet}</div></div>`;
});

/* ─── كشف الحساب: «تعبئة تلقائية» من النظام أو «تعبئة يدوية» تكتبها المالية على الكشف نفسه (خالد 2026-12-09) ─── */
const msUrl = (cid, pid, msId) => `/print/acct/${cid}?mode=manual${pid ? "&project=" + pid : ""}${msId ? "&ms=" + msId : ""}`;
function acctModeSeg(cid, pid, from, to, mode) {
  if (!CARD_EDITORS.includes(ME.role)) return "";
  const auto = `/print/acct/${cid}?from=${dayToISO(from)}&to=${dayToISO(to)}${pid ? "&project=" + pid : ""}`;
  return `<div class="seg" role="tablist" aria-label="طريقة تعبئة الكشف"><button class="${mode === "auto" ? "on" : ""}" data-go="${auto}" data-act="msReset">${ic("refresh")} تعبئة تلقائية</button><button class="${mode === "manual" ? "on" : ""}" data-go="${msUrl(cid, pid)}" data-act="msReset">${ic("edit")} تعبئة يدوية</button></div>`;
}
const msBlank = () => ({ day: dayNo(Date.now()), desc: "", no: "", debit: 0, credit: 0 });
function manualStatementPage(c, pid, from, to, query) {
  if (!CARD_EDITORS.includes(ME.role)) throw new DomainError("الكشف اليدوي تُعدّه المالية");
  const saved = query.ms ? byId(S.manualStatements || [], query.ms) : null;
  if (query.ms && (!saved || saved.customerId !== c.id)) throw new DomainError("الكشف اليدوي غير موجود");
  if (saved) {
    if (UI.ms?.id !== saved.id) UI.ms = { id: saved.id, cid: c.id, pid: saved.projectId, from: saved.from, to: saved.to, opening: saved.opening, rows: saved.rows.map((r) => ({ ...r })), cons: (saved.consumption || []).map((l) => ({ ...l })), notes: saved.notes || "", editing: false };
  } else if (!UI.ms || UI.ms.id || UI.ms.cid !== c.id || UI.ms.pid !== pid) {
    UI.ms = { id: null, cid: c.id, pid, from, to, opening: 0, rows: [msBlank(), msBlank(), msBlank()], cons: [], notes: "", editing: true };
  }
  const m = UI.ms;
  const ed = m.editing;
  const money = (v) => (v ? nf2.format(v / 100) : "");
  const mIn = (i, k, v) => `<input class="ps-in num" style="width:100%;min-width:70px;text-align:center" id="ms-${k}-${i}" value="${v ? (v / 100).toFixed(2) : ""}" placeholder="0.00" inputmode="decimal" data-act-change="msNum" data-i="${i}" data-k="${k}">`;
  let bal = m.opening;
  const body = m.rows
    .map((r, i) => {
      bal += (r.debit || 0) - (r.credit || 0);
      const st = r.docId ? `<span class="badge b-green no-print" title="مُرحّل — يُصحّح من المستند نفسه">${ic("check")}مُرحّل</span>` : msRefDoc(m.cid, (r.no || "").trim()) ? `<span class="badge no-print" title="مستند موجود في النظام — للعرض فقط">من النظام</span>` : r.debit || r.credit ? `<span class="badge b-amber no-print" title="يُرحّل عند الحفظ">${r.debit ? "فاتورة" : "سند قبض"} عند الحفظ</span>` : "";
      const accSel = !r.docId && r.credit && !msRefDoc(m.cid, (r.no || "").trim()) ? `<select class="ps-in no-print" style="width:100%;min-width:0;font-size:11px;margin-top:2px" data-act-change="msAcc" data-i="${i}">${S.accounts.filter((a) => ["CASH", "BANK"].includes(a.type)).map((a) => `<option value="${a.id}"${(r.accountId || S.accounts.find((x) => x.type === "CASH").id) === a.id ? " selected" : ""}>${esc(a.name)}</option>`).join("")}</select>` : "";
      if (ed && r.docId)
        return `<tr><td class="num">${fmtDate(dayStart(r.day))}</td><td style="text-align:right">${esc(r.desc)} ${st}</td><td class="num"><a class="link" href="#/${r.debit ? "invoices" : "payments"}/${r.docId}">${esc(r.no)}</a></td><td class="num">${money(r.debit)}</td><td class="num">${money(r.credit)}</td><td class="num">${nf2.format(bal / 100)}</td><td class="no-print" title="مُرحّل — مقفل">${ic("check")}</td></tr>`;
      return ed
        ? `<tr><td><input type="date" class="ps-in" style="width:132px;min-width:0" value="${dayToISO(r.day)}" data-act-change="msDay" data-i="${i}"></td><td><input class="ps-in" style="width:100%" id="ms-desc-${i}" value="${esc(r.desc)}" placeholder="البيان" data-act-input="msTxt" data-i="${i}" data-k="desc">${st}</td><td><input class="ps-in num" style="width:100%;min-width:80px" value="${esc(r.no)}" placeholder="رقم المستند" data-act-change="msNo" data-i="${i}"></td><td>${mIn(i, "debit", r.debit)}</td><td>${mIn(i, "credit", r.credit)}${accSel}</td><td class="num">${nf2.format(bal / 100)}</td><td class="no-print"><button class="btn sm ghost danger" data-act="msDel" data-i="${i}" title="حذف السطر">${ic("x")}</button></td></tr>`
        : `<tr><td class="num">${fmtDate(dayStart(r.day))}</td><td style="text-align:right">${esc(r.desc)} ${r.docId ? st : ""}</td><td class="num">${esc(r.no)}</td><td class="num">${money(r.debit)}</td><td class="num">${money(r.credit)}</td><td class="num">${nf2.format(bal / 100)}</td></tr>`;
    })
    .join("");
  const dSum = m.rows.reduce((a, r) => a + (r.debit || 0), 0),
    cSum = m.rows.reduce((a, r) => a + (r.credit || 0), 0);
  const sys = acctAutoRows(c.id, m.pid, dayStart(m.from), dayStart(m.to + 1));
  // فواتير صدرت من هذا الكشف بتاريخ بعد نهاية فترته تُحسب في المقارنة حتى لا يظهر فرق وهمي
  const msInvLate = (saved?.invoiceIds || []).map((iid) => byId(S.invoices, iid)).filter((i) => i && i.status !== "CANCELLED" && i.at >= dayStart(m.to + 1)).reduce((a, i) => a + i.total, 0);
  const sysBal = sys.rows.reduce((b, r) => b + r.debit - r.credit, sys.opening) + msInvLate;
  const diff = bal - sysBal;
  const periodTxt = ed
    ? `كشف حساب الفترة من <input type="date" class="ps-in" style="width:175px;min-width:0;font-size:16px" value="${dayToISO(m.from)}" data-act-change="msFrom"> إلى <input type="date" class="ps-in" style="width:175px;min-width:0;font-size:16px" value="${dayToISO(m.to)}" data-act-change="msTo">`
    : `كشف حساب الفترة من ${fmtDate(dayStart(m.from))} إلى ${fmtDate(dayStart(m.to))}`;
  const sheet = `<div class="print-sheet${ed ? " ps-editing" : ""}">${sheetHead(saved ? saved.no : "جديد", periodTxt)}
    <div class="ps-fields"><div>اسم العميل: <b>${esc(c.name)}</b></div><div>المشروع: <b>${ed && !saved?.invoiceIds?.length ? `<select class="ps-in" style="width:auto;min-width:160px" data-act-change="msProj"><option value="">كل المشاريع</option>${S.projects.filter((p) => p.customerId === c.id).map((p) => `<option value="${p.id}"${m.pid === p.id ? " selected" : ""}>${esc(p.name)}</option>`).join("")}</select>` : m.pid ? esc(projName(m.pid)) : "كل المشاريع"}</b></div></div>
    <table class="ps-table"><thead><tr><th>التاريخ</th><th style="width:36%">البيان</th><th>رقم المستند</th><th>مدين</th><th>دائن</th><th>الرصيد</th>${ed ? '<th class="no-print"></th>' : ""}</tr></thead>
    <tbody><tr><td></td><td style="text-align:right"><b>رصيد الكشف السابق</b></td><td></td><td></td><td></td><td class="num">${ed ? `<input class="ps-in num" style="width:110px;min-width:0;text-align:center" id="ms-opening" value="${m.opening ? (m.opening / 100).toFixed(2) : ""}" placeholder="0.00" inputmode="decimal" data-act-change="msOpen">` : `<b>${nf2.format(m.opening / 100)}</b>`}</td>${ed ? "<td class=\"no-print\"></td>" : ""}</tr>${body}
    ${ed ? `<tr class="no-print"><td colspan="7" style="text-align:right"><button class="btn sm" data-act="msAdd">${ic("plus")}إضافة سطر</button></td></tr>` : ""}</tbody>
    <tfoot><tr><th colspan="3" style="text-align:right">الإجمالي ( ${tafqeet(Math.max(0, bal)).replace("فقط ", "")} )</th><th class="num">${nf2.format(dSum / 100)}</th><th class="num">${nf2.format(cSum / 100)}</th><th class="num">${nf2.format(bal / 100)}</th>${ed ? '<th class="no-print"></th>' : ""}</tr></tfoot></table>
    ${msConsSection(c, m, saved, ed)}
    <div class="ps-line" style="margin-top:8px"><span>ملاحظات :</span><b>${ed ? `<input class="ps-in" id="ms-notes" value="${esc(m.notes)}" placeholder="اختياري" data-act-input="msNotes">` : esc(m.notes || "")}</b></div>
    <div class="small" style="margin-top:12px;color:#0f172a"><b>ملحوظة:</b> كشف الحساب المقدم مطابق ماليًا وكميًا في حالة عدم الاعتراض عليه خلال ثلاثة أيام من توقيعكم بالاستلام.</div>
    <div class="ps-sign"><div>المستلم</div><div>${COMPANY.name}</div></div>${saved && !ed ? tplStamp(saved.updatedAt || saved.at) : ""}${sheetFoot()}</div>`;
  const list = (S.manualStatements || []).filter((x) => x.customerId === c.id).sort((a, b) => b.at - a.at);
  const acts = ed
    ? `<button class="btn" data-act="msFill" title="يملأ الأسطر من حركات النظام للفترة ثم تعدّلها">${ic("refresh")}تعبئة من النظام</button><button class="btn success" data-act="msSave" data-label="حفظ الكشف">${ic("check")}حفظ الكشف</button>${saved ? `<button class="btn" data-act="msCancel">إلغاء</button>` : ""}`
    : `${saved && msConsTotal(saved) > 0 && !saved.invoiceIds?.length ? `<button class="btn primary" data-act="msBill" data-id="${saved.id}" data-label="إصدار فاتورة الإيجار">${ic("file")}إصدار فاتورة الإيجار من الكشف (${nf2.format(msVat(msConsTotal(saved)).total / 100)})</button>` : ""}<button class="btn" data-act="msEdit">${ic("edit")}تعديل الكشف</button><button class="btn" data-go="${msUrl(c.id, m.pid)}" data-act="msReset">${ic("plus")}كشف يدوي جديد</button>${pdfBtn()}<button class="btn primary" onclick="window.print()">${ic("print")}طباعة</button>`;
  return `<div class="content" style="max-width:1150px">${pageHead("كشف حساب العميل — تعبئة يدوية", `${esc(c.name)} — المالية تكتب الأسطر على الكشف نفسه، والرصيد يُحسب تلقائيًا`, `${acctModeSeg(c.id, m.pid, m.from, m.to, "manual")}${acts}<a class="btn" href="#/customers/${c.id}${m.pid ? "?project=" + m.pid : ""}">رجوع</a>`)}
  <div class="alert info" style="margin-bottom:14px">${ic("info")}<div><b>كشف يدوي:</b> تكتبه المالية سطرًا سطرًا ويُحفظ ويُطبع بشكل كشف «ك». <b>السطر الجديد يُرحّل عند الحفظ ويغيّر رصيد العميل:</b> المدين فاتورة رسوم (شامل الضريبة)، والدائن سند قبض في الصندوق/البنك. السطر الذي رقمه مستند موجود في النظام للعرض فقط، و«رصيد الكشف السابق» للعرض فقط.${ed ? " «تعبئة من النظام» تملأ الأسطر من حركات الفترة ثم تعدّلها." : ""}<br><b>الاستهلاك الفعلي:</b> يكتبه المحاسب في «فاتورة الحساب» أسفل الكشف بنفس شيت المؤسسة (أو يعبّيها من النظام ويعدّلها)، وبعد الحفظ يضغط «إصدار فاتورة الإيجار من الكشف» فتصدر فاتورة ضريبية بنفس المبالغ ويُضاف سطرها للكشف.</div></div>
  ${(ed && !saved?.invoiceIds?.length) || (saved && msConsTotal(saved) > 0 && !saved.invoiceIds?.length) ? balWarn(`«فاتورة الحساب» في هذا الكشف تصدر منها فاتورة ضريبية تزيد المستحق على العميل${m.cons.length ? ` بمبلغ <b>${sar(msVat(m.cons.reduce((a, l) => a + msLineAmount(l), 0)).total)}</b>` : ""} عند الضغط على «إصدار فاتورة الإيجار من الكشف».`) : ""}
  ${saved?.invoiceIds?.length ? `<div class="alert ok" style="margin-bottom:14px">${ic("check")}<div>صدرت من هذا الكشف: ${saved.invoiceIds.map((iid) => { const i = byId(S.invoices, iid); return i ? `<a class="link" href="#/invoices/${i.id}">${i.no}</a> (${sar(i.total)})` : ""; }).join("، ")} — الاستهلاك مقفل.</div></div>` : ""}
  ${diff ? `<div class="alert warn" style="margin-bottom:14px">${ic("alert")}<div>رصيد هذا الكشف <b>${sar(bal)}</b> يختلف عن رصيد النظام لنفس الفترة <b>${sar(sysBal)}</b> — الفرق <b>${sar(diff)}</b>.</div></div>` : ""}
  <div class="print-wrap">${sheet}</div>
  ${list.length ? `<div class="section-title">الكشوف اليدوية المحفوظة لهذا العميل</div><div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>الرقم</th><th>المشروع</th><th>الفترة</th><th>الأسطر</th><th>الرصيد</th><th>أعدّه</th><th>آخر تعديل</th></tr></thead><tbody>${list.map((x) => `<tr class="click${saved?.id === x.id ? " sel" : ""}" data-go="${msUrl(c.id, x.projectId, x.id)}"><td class="num link">${x.no}</td><td>${x.projectId ? esc(projName(x.projectId)) : "كل المشاريع"}</td><td class="num">${dateNum(dayStart(x.from))} — ${dateNum(dayStart(x.to))}</td><td class="num">${x.rows.length}</td><td>${sar(msClosing(x))}</td><td>${esc(userName(x.by))}</td><td class="num">${fmtDT(x.updatedAt || x.at)}</td></tr>`).join("")}</tbody></table></div></div>` : ""}</div>`;
}
const msVat = (g) => { const vat = Math.round((g * S.settings.vatRate) / 100); return { vat, total: g + vat }; };
/** جدول «الاستهلاك الفعلي للعميل» على الكشف اليدوي — بنفس أعمدة «فاتورة الحساب» في شيت المؤسسة، وهو أساس فاتورة الإيجار */
function msConsSection(c, m, saved, ed) {
  const locked = !!saved?.invoiceIds?.length;
  const edit = ed && !locked;
  if (!edit && !m.cons.length) return "";
  const rentals = S.rentals.filter((r) => r.customerId === c.id && (!m.pid || r.projectId === m.pid) && !["CANCELLED", "PENDING_APPROVAL"].includes(r.status));
  const w = "width:100%;min-width:0;text-align:center";
  const num = (i, k, v, money) => `<input class="ps-in num" style="${w};min-width:${money ? 78 : k === "days" ? 44 : 56}px" id="msc-${k}-${i}" value="${v ? (money ? (v / 100).toFixed(2) : v) : ""}" placeholder="${money ? "0.00" : "0"}" inputmode="decimal" data-act-change="msCNum" data-i="${i}" data-k="${k}">`;
  const dIn = (i, k, v) => `<input type="date" class="ps-in" style="width:122px;min-width:0;font-size:12px" value="${v != null ? dayToISO(v) : ""}" data-act-change="msCDay" data-i="${i}" data-k="${k}">`;
  const rows = m.cons
    .map((l, i) =>
      edit
        ? `<tr><td>${i + 1}</td><td><select class="ps-in" style="width:100%;min-width:0;font-size:12px" data-act-change="msCRental" data-i="${i}"><option value="">— العقد —</option>${rentals.map((r) => `<option value="${r.id}"${r.id === l.rentalId ? " selected" : ""}>${r.no}</option>`).join("")}</select><input class="ps-in" style="width:100%" id="msc-desc-${i}" value="${esc(l.desc)}" placeholder="البيان (الصنف)" data-act-input="msCTxt" data-i="${i}" data-k="desc"></td><td>${num(i, "qty", l.qty)}</td><td>${dIn(i, "fromDay", l.fromDay)}</td><td>${dIn(i, "toDay", l.toDay)}</td><td>${num(i, "days", l.days)}</td><td>${num(i, "monthly", l.monthly, true)}</td><td class="num">${nf2.format(msLineAmount(l) / 100)}</td><td><input class="ps-in" style="width:100%;min-width:0" value="${esc(l.note || "")}" data-act-input="msCTxt" data-i="${i}" data-k="note"></td><td class="no-print"><button class="btn sm ghost danger" data-act="msCDel" data-i="${i}" title="حذف السطر">${ic("x")}</button></td></tr>`
        : `<tr><td>${i + 1}</td><td style="text-align:right">${esc(l.desc)}<div class="xs" style="color:#64748b">${byId(S.rentals, l.rentalId)?.no || ""}</div></td><td class="num">${nf0.format(l.qty)}</td><td class="num">${fmtDate(dayStart(l.fromDay))}</td><td class="num">${fmtDate(dayStart(l.toDay))}</td><td class="num">${l.days}</td><td class="num">${nf2.format(l.monthly / 100)}</td><td class="num">${nf2.format(l.amount / 100)}</td><td class="small">${esc(l.note || "")}</td></tr>`,
    )
    .join("");
  const g = m.cons.reduce((a, l) => a + msLineAmount(l), 0);
  const v = msVat(g);
  const span = edit ? 10 : 9;
  const tail = edit ? '<th class="no-print"></th>' : "";
  return `<div style="margin-top:14px;font-weight:800;color:#1e3a8a;text-align:center;font-size:16px">فاتورة الحساب — إيجارات الفترة من ${fmtDate(dayStart(m.from))} إلى ${fmtDate(dayStart(m.to))}${locked ? " (صدرت فاتورتها)" : ""}</div>
    <table class="ps-table" style="margin-top:4px"><thead><tr><th rowspan="2">م</th><th rowspan="2" style="width:24%">البيان</th><th rowspan="2">العدد</th><th colspan="2">التاريخ</th><th rowspan="2">الأيام</th><th rowspan="2">الإيجار الشهري</th><th rowspan="2">المبلغ</th><th rowspan="2">ملاحظات</th>${edit ? '<th rowspan="2" class="no-print"></th>' : ""}</tr><tr><th>من</th><th>إلى</th></tr></thead>
    <tbody>${rows || (edit ? `<tr><td colspan="${span}" class="small" style="text-align:center">لا يوجد استهلاك — أضف صنفًا أو عبّئ من النظام</td></tr>` : "")}
    ${edit ? `<tr class="no-print"><td colspan="${span}" style="text-align:right"><button class="btn sm" data-act="msCAdd">${ic("plus")}إضافة صنف</button> <button class="btn sm" data-act="msCFill" title="يقترح الأسطر من حركات التسليم والرد بعد آخر فوترة ثم تعدّلها بالفعلي">${ic("refresh")}تعبئة الاستهلاك من النظام</button></td></tr>` : ""}</tbody>
    <tfoot><tr><th colspan="7" style="text-align:right">الإجمالي قبل الضريبة</th><th class="num">${nf2.format(g / 100)}</th><th></th>${tail}</tr><tr><th colspan="7" style="text-align:right">ضريبة القيمة المضافة ${S.settings.vatRate}%</th><th class="num">${nf2.format(v.vat / 100)}</th><th></th>${tail}</tr><tr><th colspan="7" style="text-align:right">الإجمالي :- ${tafqeet(v.total)}</th><th class="num">${nf2.format(v.total / 100)}</th><th></th>${tail}</tr></tfoot></table>
    <div class="xs" style="margin-top:4px;color:#475569">المبلغ = العدد × الإيجار الشهري ÷ 30 × الأيام — كما في شيت المؤسسة.</div>`;
}
const msCBlank = () => ({ rentalId: "", desc: "", qty: 0, fromDay: UI.ms.from, toDay: UI.ms.to, days: UI.ms.to - UI.ms.from + 1, monthly: 0, note: "" });
Object.assign(ACTIONS, {
  msCAdd: () => (UI.ms.cons.push(msCBlank()), render()),
  msCDel: (el) => (UI.ms.cons.splice(+el.dataset.i, 1), render()),
  msCTxt: (el) => (UI.ms.cons[+el.dataset.i][el.dataset.k] = el.value),
  msCRental: (el) => ((UI.ms.cons[+el.dataset.i].rentalId = el.value), render()),
  msCNum: (el) => {
    const l = UI.ms.cons[+el.dataset.i];
    const k = el.dataset.k;
    l[k] = k === "monthly" ? parseMoney(el.value) : Math.max(0, Math.round(+toLatin(String(el.value)).replace(/[^\d.]/g, "") || 0));
    render();
  },
  // تغيير «من/إلى» يعيد حساب الأيام (شاملة يوم البداية والنهاية)، والمحاسب يقدر يعدّل الأيام بيده
  msCDay: (el) => {
    if (!el.value) return;
    const l = UI.ms.cons[+el.dataset.i];
    l[el.dataset.k] = isoToDay(el.value);
    if (l.toDay >= l.fromDay) l.days = l.toDay - l.fromDay + 1;
    render();
  },
  msCFill: () => {
    const m = UI.ms;
    const x = msConsumptionSuggest(m.cid, m.pid, m.from, m.to);
    const go2 = () => {
      m.cons = x;
      closeModal();
      render();
      toast(x.length ? `عُبّئت فاتورة الحساب من النظام: ${x.length} سطر — عدّلها بالفعلي ثم احفظ` : "لا يوجد إيجار غير مفوتر في فترة الكشف");
    };
    if (m.cons.some((l) => l.desc || l.qty)) confirmDialog("تعبئة الاستهلاك من النظام", "سيُستبدل المكتوب باقتراح النظام للفترة. متابعة؟", go2, { danger: false, yes: "تعبئة" });
    else go2();
  },
  msBill: (el) => {
    const ms = byId(S.manualStatements, el.dataset.id);
    const v = msVat(msConsTotal(ms));
    confirmDialog(
      "إصدار فاتورة الإيجار من الكشف",
      `ستصدر فاتورة ضريبية بالاستهلاك الفعلي المكتوب في الكشف ${ms.no}: ${sar(msConsTotal(ms))} + ضريبة ${sar(v.vat)} = <b>${sar(v.total)}</b>، ويُضاف للكشف سطر «إيجارات الفترة» مدينًا، وتُعلَّم الفترة مفوترة فلا تتكرر. متابعة؟`,
      () =>
        runAction(el, () => billManualStatement(ms.id, ME), (out) => {
          UI.ms = null;
          return `صدرت ${out.length} فاتورة: ${out.map((i) => i.no).join("، ")}`;
        }),
      { danger: false, yes: "إصدار" },
    );
  },
});
Object.assign(ACTIONS, {
  msReset: (el) => ((UI.ms = null), el.dataset.go && go(el.dataset.go)),
  msTxt: (el) => (UI.ms.rows[+el.dataset.i][el.dataset.k] = el.value),
  msNo: (el) => ((UI.ms.rows[+el.dataset.i].no = el.value), render()),
  msProj: (el) => ((UI.ms.pid = el.value || null), (UI.ms.cons = UI.ms.cons.filter((l) => !UI.ms.pid || byId(S.rentals, l.rentalId)?.projectId === UI.ms.pid)), go(msUrl(UI.ms.cid, UI.ms.pid))),
  msAcc: (el) => (UI.ms.rows[+el.dataset.i].accountId = el.value),
  msNotes: (el) => (UI.ms.notes = el.value),
  msNum: (el) => {
    const r = UI.ms.rows[+el.dataset.i];
    r[el.dataset.k] = parseMoney(el.value);
    if (r[el.dataset.k]) r[el.dataset.k === "debit" ? "credit" : "debit"] = 0; // السطر مدين أو دائن
    render();
  },
  msOpen: (el) => ((UI.ms.opening = (/^\s*-/.test(el.value) ? -1 : 1) * parseMoney(el.value)), render()),
  msDay: (el) => el.value && ((UI.ms.rows[+el.dataset.i].day = isoToDay(el.value)), render()),
  msFrom: (el) => el.value && ((UI.ms.from = isoToDay(el.value)), render()),
  msTo: (el) => el.value && ((UI.ms.to = isoToDay(el.value)), render()),
  msAdd: () => (UI.ms.rows.push(msBlank()), render()),
  msDel: (el) => (UI.ms.rows[+el.dataset.i]?.docId ? toast("السطر مُرحّل — لا يُحذف؛ صحّحه من المستند نفسه", "warn") : (UI.ms.rows.splice(+el.dataset.i, 1), UI.ms.rows.length || UI.ms.rows.push(msBlank()), render())),
  msEdit: () => ((UI.ms.editing = true), render()),
  msCancel: () => ((UI.ms = null), render()),
  msFill: () => {
    const m = UI.ms;
    const x = acctAutoRows(m.cid, m.pid, dayStart(m.from), dayStart(m.to + 1));
    const go2 = () => {
      m.opening = x.opening;
      m.rows = x.rows.map((r) => ({ day: dayNo(r.at), desc: r.desc, no: r.no, debit: r.debit, credit: r.credit }));
      if (!m.rows.length) m.rows.push(msBlank());
      closeModal();
      render();
      toast(`عُبّئ الكشف من النظام: ${x.rows.length} سطر — عدّل ما تريد ثم احفظ`);
    };
    if (m.rows.some((r) => r.desc || r.debit || r.credit)) confirmDialog("تعبئة من النظام", "سيُستبدل ما كتبته بحركات النظام للفترة المختارة. متابعة؟", go2, { danger: false, yes: "تعبئة" });
    else go2();
  },
  msSave: (el) => {
    const m = UI.ms;
    const pend = msToPost(m.cid, m.rows.filter((r) => (r.desc || "").trim()));
    if (pend.length && !el.dataset.ok) {
      const d = pend.filter((r) => r.debit), cr = pend.filter((r) => r.credit);
      return confirmDialog(
        "حفظ الكشف وترحيل أسطره",
        `<b>سيتغيّر رصيد العميل:</b><br>${d.length ? `• ${d.length} سطر مدين ← فاتورة رسوم على العميل بمجموع <b>${sar(d.reduce((a, r) => a + r.debit, 0))}</b> شامل الضريبة.<br>` : ""}${cr.length ? `• ${cr.length} سطر دائن ← سند قبض يدخل الصندوق/البنك بمجموع <b>${sar(cr.reduce((a, r) => a + r.credit, 0))}</b> ويُخصم من المستحق.<br>` : ""}الأسطر التي رقمها مستند موجود في النظام لا تُرحّل مرة ثانية. بعد الترحيل يُقفل السطر.`,
        () => (closeModal(), (el.dataset.ok = "1"), ACTIONS.msSave(el), delete el.dataset.ok),
        { danger: true, yes: "حفظ وترحيل" },
      );
    }
    runAction(
      el,
      () => saveManualStatement({ id: m.id, customerId: m.cid, projectId: m.pid, from: m.from, to: m.to, opening: m.opening, rows: m.rows, notes: m.notes, consumption: m.cons }, ME),
      (ms) => {
        UI.ms = null;
        setTimeout(() => go(msUrl(ms.customerId, ms.projectId, ms.id)));
        return `تم حفظ الكشف اليدوي ${ms.no}${ms.lastPosted?.length ? ` — رُحّل: ${ms.lastPosted.join("، ")}` : ""}`;
      },
    );
  },
});

/* ─── الحركة الشهرية للصندوق — فرع المدينة ─── */
function monthBounds(m) {
  const [y, mo] = (m || isoDay(Date.now()).slice(0, 7)).split("-").map(Number);
  const from = Date.UTC(y, mo - 1, 1) - RIYADH,
    to = Date.UTC(y, mo, 1) - RIYADH;
  return { y, mo, from, to, key: `${y}-${String(mo).padStart(2, "0")}`, days: Math.round((to - from) / DAY) };
}
const WEEKDAY = new Intl.DateTimeFormat("ar-SA", { weekday: "long", timeZone: "Asia/Riyadh" });
function monthPicker(path, key) {
  const opts = [];
  const now = new Date(Date.now() + RIYADH);
  for (let k = 0; k < 6; k++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - k, 1));
    const v = d.toISOString().slice(0, 7);
    opts.push(`<option value="${v}" ${v === key ? "selected" : ""}>${v.replace("-", " / ")}</option>`);
  }
  return `<select class="select" style="width:150px" data-act-change="monthGo" data-path="${path}">${opts.join("")}</select>`;
}
ACTIONS.monthGo = (el) => go(`${el.dataset.path}?m=${el.value}`);

route("/monthly", ["daily"], (_, query) => {
  const M = monthBounds(query.m);
  const inM = (t) => t >= M.from && t < M.to;
  const day = (t) => dayNo(t) - dayNo(M.from);
  const reps = S.reps;
  const rows = Array.from({ length: M.days }, (_, i) => ({ t: M.from + i * DAY, sales: 0, rent: 0, fees: 0, rep: {}, pay: Object.fromEntries(PAY_COLS.map((c) => [c, 0])), cheque: 0, cash: 0 }));
  for (const p of S.payments.filter((p) => payLive(p) && inM(p.at))) {
    const r = rows[day(p.at)];
    for (const a of p.allocations) {
      const k = byId(S.invoices, a.invoiceId).kind;
      if (k === "SALE") r.sales += a.amount;
      else if (k === "RENTAL") r.rent += a.amount;
      else r.fees += a.amount;
    }
    if (p.repId) r.rep[p.repId] = (r.rep[p.repId] || 0) + p.amount;
  }
  for (const e of S.expenses.filter((e) => e.status === "APPROVED" && inM(e.postedAt))) {
    const r = rows[day(e.postedAt)];
    r.pay[expenseCol(e.cat)] += e.amount;
    if (e.accountId === "a-cash") r.cash += e.amount;
    else r.cheque += e.amount;
  }
  for (const dpt of S.deposits.filter((x) => x.kind === "REFUNDED" && inM(x.at))) {
    const r = rows[day(dpt.at)];
    r.pay["مردود إيجارات"] += dpt.amount;
    if (dpt.accountId === "a-cash") r.cash += dpt.amount;
    else r.cheque += dpt.amount;
  }
  const sum = (f) => rows.reduce((a, r) => a + f(r), 0);
  const inTotal = sum((r) => r.sales + r.rent + r.fees);
  const outTotal = sum((r) => PAY_COLS.reduce((a, c) => a + r.pay[c], 0));
  const cell = (v) => (v ? money(v) : '<span class="faint">—</span>');
  const usedReps = reps.filter((rp) => rows.some((r) => r.rep[rp.id]));
  const cats = EXPENSE_CATS.filter((c) => S.expenses.some((e) => e.status === "APPROVED" && e.cat === c && inM(e.postedAt)));
  const catTotal = (c) => S.expenses.filter((e) => e.status === "APPROVED" && e.cat === c && inM(e.postedAt)).reduce((a, e) => a + e.amount, 0);
  return `${pageHead(`الحركة الشهرية للصندوق — فرع المدينة`, `شهر ${M.key.replace("-", " / ")} — تُولَّد تلقائيًا من سندات القبض والمصروفات بنفس أعمدة ملف المؤسسة`, `${monthPicker("/monthly", M.key)}${pdfBtn("#content", "الحركة الشهرية " + M.key, true)}<button class="btn" onclick="window.print()">${ic("print")}طباعة</button>`)}
  <div class="grid g4">${kpi({ label: "إجمالي المقبوضات", value: sar(inTotal), icon: "trend", color: "#047857" })}${kpi({ label: "إجمالي المدفوعات", value: sar(outTotal), icon: "down", color: "#d1495b" })}${kpi({ label: "منها نقدًا / من البنوك", value: `${money(sum((r) => r.cash))} <small>/ ${nf2.format(sum((r) => r.cheque) / 100)}</small>`, icon: "cash" })}${kpi({ label: "صافي المبلغ", value: sar(inTotal - outTotal), icon: "wallet" })}</div>
  <div class="card" style="margin-top:14px"><div class="card-h"><h3>المقبوضات والمدفوعات اليومية</h3><span class="chip">تحصيل المندوبين تفصيل من المقبوضات وليس إضافة عليها</span></div><div class="tbl-wrap" style="max-height:640px"><table class="tbl"><thead><tr><th>اليوم</th><th>التاريخ</th><th>مبيعات</th><th>إيجارات</th><th>رسوم ونقل</th>${usedReps.map((rp) => `<th style="background:#f5f3ff">${esc(rp.name)}</th>`).join("")}${PAY_COLS.map((c) => `<th style="background:#fef2f2">${c}</th>`).join("")}</tr></thead>
  <tbody>${rows.map((r) => `<tr><td class="small">${WEEKDAY.format(new Date(r.t))}</td><td class="num">${fmtDate(r.t).slice(0, 5)}</td><td>${cell(r.sales)}</td><td>${cell(r.rent)}</td><td>${cell(r.fees)}</td>${usedReps.map((rp) => `<td>${cell(r.rep[rp.id])}</td>`).join("")}${PAY_COLS.map((c) => `<td>${cell(r.pay[c])}</td>`).join("")}</tr>`).join("")}</tbody>
  <tfoot><tr><td colspan="2">الإجمالي</td><td>${money(sum((r) => r.sales))}</td><td>${money(sum((r) => r.rent))}</td><td>${money(sum((r) => r.fees))}</td>${usedReps.map((rp) => `<td>${money(sum((r) => r.rep[rp.id] || 0))}</td>`).join("")}${PAY_COLS.map((c) => `<td>${money(sum((r) => r.pay[c]))}</td>`).join("")}</tr></tfoot></table></div>
  <div class="card-b row between small muted"><span>المحاسب: ${esc(userName("u-fin"))}</span><span>مدير الفرع: —</span><span>إيرادات ${money(inTotal)} − مصروفات ${money(outTotal)} = صافي ${money(inTotal - outTotal)}</span></div></div>
  <div class="card" style="margin-top:14px"><div class="card-h"><h3>تحليل المصروفات — شهر ${M.key.replace("-", " / ")}</h3><span class="chip">بنود المؤسسة</span></div><div class="tbl-wrap" style="max-height:520px"><table class="tbl"><thead><tr><th>اليوم</th><th>التاريخ</th>${cats.map((c) => `<th>${c}</th>`).join("")}<th>الإجمالي</th></tr></thead><tbody>${rows
    .map((r) => {
      const es = S.expenses.filter((e) => e.status === "APPROVED" && dayNo(e.postedAt) === dayNo(r.t));
      if (!es.length) return "";
      const by = (c) => es.filter((e) => e.cat === c).reduce((a, e) => a + e.amount, 0);
      return `<tr><td class="small">${WEEKDAY.format(new Date(r.t))}</td><td class="num">${fmtDate(r.t).slice(0, 5)}</td>${cats.map((c) => `<td>${cell(by(c))}</td>`).join("")}<td><b>${money(es.reduce((a, e) => a + e.amount, 0))}</b></td></tr>`;
    })
    .join("") || `<tr><td colspan="${cats.length + 3}">${emptyBox("لا مصروفات معتمدة في هذا الشهر")}</td></tr>`}</tbody><tfoot><tr><td colspan="2">الإجمالي</td>${cats.map((c) => `<td>${money(catTotal(c))}</td>`).join("")}<td>${money(cats.reduce((a, c) => a + catTotal(c), 0))}</td></tr></tfoot></table></div></div>`;
});

/* ─── دفتر الصندوق والبنوك الشهري (الحسابات الثلاثة جنبًا إلى جنب كما في ملف «الصندوق») ─── */
function ledgerDesc(t) {
  if (t.src === "PAYMENT") {
    const p = byId(S.payments, t.ref);
    const kinds = [...new Set(p.allocations.map((a) => byId(S.invoices, a.invoiceId).kind))];
    return (kinds.length === 1 ? { SALE: "إيرادات مبيعات", RENTAL: "إيرادات إيجارات", FEES: "رسوم ونقل" }[kinds[0]] : "إيرادات متنوعة") + " — " + custName(p.customerId);
  }
  if (t.src === "EXPENSE") {
    const e = byId(S.expenses, t.ref);
    return `مصروفات ${expenseGroup(e.cat)} — ${e.cat}`;
  }
  return t.desc;
}
const ledgerNo = (t) => (t.src === "PAYMENT" ? byId(S.payments, t.ref).no : t.src === "EXPENSE" ? byId(S.expenses, t.ref).no : "");
route("/cashbook", ["daily"], (_, query) => {
  const M = monthBounds(query.m);
  const accs = S.accounts;
  const blocks = accs.map((a) => {
    const open = accountBalance(a.id, M.from);
    let bal = open;
    const rows = transactions()
      .filter((t) => t.accountId === a.id && t.at >= M.from && t.at < M.to)
      .map((t) => ({ t, bal: (bal += t.dir === "IN" ? t.amount : -t.amount) }));
    return { a, open, rows, close: bal, inn: rows.filter((r) => r.t.dir === "IN").reduce((s, r) => s + r.t.amount, 0), out: rows.filter((r) => r.t.dir === "OUT").reduce((s, r) => s + r.t.amount, 0) };
  });
  // حساب واحد في جدول بعرض الصفحة (تبويبات)، بدل ثلاثة جداول ضيقة جنبًا إلى جنب يُقص فيها البيان
  const sel = blocks.find((b) => b.a.id === query.a) || (query.a === "all" ? null : blocks[0]);
  const label = (a) => (a.type === "CASH" ? a.name : "البنك — " + a.name);
  const href = (k) => `#/cashbook?m=${M.key}&a=${k}`;
  const go = (t) => (t.src === "PAYMENT" ? "/payments/" + t.ref : t.src === "EXPENSE" ? "/expenses" : "/rentals/" + t.ref);
  const tableOf = (b) => {
    const cash = b.a.type === "CASH";
    return `<div class="card" style="margin-bottom:14px"><div class="card-h"><h3>${esc(label(b.a))}</h3><span class="chip">${M.key.replace("-", "/")}</span></div>
    <div class="tbl-wrap"><table class="tbl cashbook"><thead><tr><th style="width:92px">التاريخ</th><th style="width:150px">رقم السند</th><th>البيان</th><th style="width:130px">مدين</th><th style="width:130px">دائن</th><th style="width:140px">الرصيد</th></tr></thead>
    <tbody><tr style="background:var(--bg-2,#f8fafc)"><td class="num">${fmtDate(M.from)}</td><td></td><td class="bold">رصيد أول الشهر</td><td></td><td></td><td><b>${money(b.open)}</b></td></tr>${b.rows.map((r) => `<tr class="click" data-go="${go(r.t)}"><td class="num">${fmtDate(r.t.at)}</td><td class="num small">${ledgerNo(r.t)}</td><td style="white-space:normal">${esc(ledgerDesc(r.t))}</td><td style="color:var(--green)">${r.t.dir === "IN" ? money(r.t.amount) : ""}</td><td style="color:var(--red)">${r.t.dir === "OUT" ? money(r.t.amount) : ""}</td><td><b>${money(r.bal)}</b></td></tr>`).join("") || `<tr><td colspan="6" class="muted center">لا حركة في هذا الشهر</td></tr>`}</tbody>
    <tfoot><tr><td colspan="3" class="bold">الإجمالي ورصيد آخر الشهر</td><td style="color:var(--green)"><b>${money(b.inn)}</b></td><td style="color:var(--red)"><b>${money(b.out)}</b></td><td><b>${money(b.close)}</b></td></tr></tfoot></table></div></div>`;
  };
  const tot = blocks.reduce((t, b) => ((t.open += b.open), (t.inn += b.inn), (t.out += b.out), (t.close += b.close), t), { open: 0, inn: 0, out: 0, close: 0 });
  return `${pageHead("دفتر الصندوق والبنوك", `شهر ${M.key.replace("-", " / ")} — رصيد أول الشهر ثم كل حركة برصيدها`, `${monthPicker("/cashbook", M.key)}${pdfBtn("#cb-sheet", "دفتر الصندوق والبنوك " + M.key, true)}<button class="btn" onclick="window.print()">${ic("print")}طباعة</button>`)}
  <div class="grid g4" style="margin-bottom:14px">${blocks.map((b) => `<a class="card card-b cb-acc${sel && sel.a.id === b.a.id ? " on" : ""}" href="${href(b.a.id)}" style="text-decoration:none;color:inherit"><div class="small muted">${esc(label(b.a))}</div><div class="bold" style="font-size:20px">${money(b.close)}</div><div class="xs muted">أول الشهر ${money(b.open)} · <span style="color:var(--green)">+${money(b.inn)}</span> · <span style="color:var(--red)">−${money(b.out)}</span></div></a>`).join("")}
  <a class="card card-b cb-acc${!sel ? " on" : ""}" href="${href("all")}" style="text-decoration:none;color:inherit"><div class="small muted">الإجمالي (كل الحسابات)</div><div class="bold" style="font-size:20px">${money(tot.close)}</div><div class="xs muted">أول الشهر ${money(tot.open)} · <span style="color:var(--green)">+${money(tot.inn)}</span> · <span style="color:var(--red)">−${money(tot.out)}</span></div></a></div>
  <div class="seg" style="margin-bottom:12px">${blocks.map((b) => `<a class="${sel && sel.a.id === b.a.id ? "on" : ""}" href="${href(b.a.id)}">${esc(label(b.a))}</a>`).join("")}<a class="${!sel ? "on" : ""}" href="${href("all")}">كل الحسابات</a></div>
  <div id="cb-sheet">${sel ? tableOf(sel) : blocks.map(tableOf).join("")}</div>`;
});
