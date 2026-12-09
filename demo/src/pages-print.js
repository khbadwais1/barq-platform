/* ═══════════ المطبوعات (بتصميم أوراق المؤسسة الحالية) ═══════════ */
"use strict";

/* تفقيط عربي مبسط: ريال وهللة */
function tafqeet(halalas) {
  const ones = ["", "واحد", "اثنان", "ثلاثة", "أربعة", "خمسة", "ستة", "سبعة", "ثمانية", "تسعة", "عشرة", "أحد عشر", "اثنا عشر", "ثلاثة عشر", "أربعة عشر", "خمسة عشر", "ستة عشر", "سبعة عشر", "ثمانية عشر", "تسعة عشر"];
  const tens = ["", "", "عشرون", "ثلاثون", "أربعون", "خمسون", "ستون", "سبعون", "ثمانون", "تسعون"];
  const hundreds = ["", "مائة", "مائتان", "ثلاثمائة", "أربعمائة", "خمسمائة", "ستمائة", "سبعمائة", "ثمانمائة", "تسعمائة"];
  const below1000 = (n) => {
    const parts = [];
    const h = Math.floor(n / 100),
      r = n % 100;
    if (h) parts.push(hundreds[h]);
    if (r) {
      if (r < 20) parts.push(ones[r]);
      else {
        const o = r % 10,
          t = Math.floor(r / 10);
        parts.push(o ? `${ones[o]} و${tens[t]}` : tens[t]);
      }
    }
    return parts.join(" و");
  };
  const scale = (n, one, two, few, many) => (n === 1 ? one : n === 2 ? two : n >= 3 && n <= 10 ? `${below1000(n)} ${few}` : `${below1000(n)} ${many}`);
  const words = (n) => {
    if (n === 0) return "صفر";
    const parts = [];
    const m = Math.floor(n / 1e6),
      th = Math.floor((n % 1e6) / 1000),
      rest = n % 1000;
    if (m) parts.push(scale(m, "مليون", "مليونان", "ملايين", "مليون"));
    if (th) parts.push(scale(th, "ألف", "ألفان", "آلاف", "ألف"));
    if (rest) parts.push(below1000(rest));
    return parts.join(" و");
  };
  const sarPart = Math.floor(halalas / 100),
    hl = halalas % 100;
  return `فقط ${words(sarPart)} ريال${hl ? ` و${words(hl)} هللة` : ""} لا غير`;
}

/* رمز QR لفاتورة ZATCA (المرحلة الأولى): TLV بترميز Base64 */
function zatcaTLV(inv) {
  const enc = new TextEncoder();
  const fields = [COMPANY.name, COMPANY.vat, new Date(inv.at).toISOString(), (inv.total / 100).toFixed(2), (inv.vat / 100).toFixed(2)];
  const bytes = [];
  fields.forEach((v, i) => {
    const b = enc.encode(v);
    bytes.push(i + 1, b.length, ...b);
  });
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin);
}

function sheetHead(no, title, extra = "") {
  return `<div class="ps-watermark img"><img src="${LOGO_MARK}" alt=""></div><div class="ps-head"><div class="ar"><b>سقــالات البـــرق</b><span>${COMPANY.tagline}</span></div><div class="ps-logo img"><img src="${LOGO}" alt="شعار البرق"></div><div class="en"><b>Al-Barq Scaffolding</b><span>Sale - Rent - Buy</span><div class="ps-no">${no}</div></div></div>${title ? `<div class="ps-title">${title}</div>` : ""}${extra}`;
}
const sheetFoot = () => `<div class="ps-foot">${COMPANY.address} - س.ت / ${COMPANY.cr} — الرقم الضريبي ${COMPANY.vat}<br>جوال: ${COMPANY.phones}</div>`;
const tplStamp = (at) => `<div class="xs" style="margin-top:22px;color:#94a3b8">نموذج v1 · أُصدر ${fmtDT(at)} · أعيدت طباعته ${fmtDT(Date.now())} — الأرقام مطابقة للأصل</div>`;
/* تعديل بيانات السند على الورقة نفسها: الخانة تصير حقلًا في مكانها (CR-016) */
const docEditing = (id) => UI.de?.id === id;
const dEd = (d, k, ph = "") => (docEditing(d.id) ? `<input class="ps-in" id="de-${k}" data-act-input="deSet" data-k="${k}" value="${esc(UI.de.v[k] ?? "")}" placeholder="${ph}">` : esc(d[k] || ""));
/** خانة الكمية (وحالة المرتجع) على الورقة نفسها أثناء التعديل — i ترتيب السطر في السند */
const qEditing = (d) => docEditing(d.id) && UI.de.qe;
function qCell(d, i, withCond) {
  const v = UI.de.isNew && !UI.de.q[i] ? "" : UI.de.q[i];
  const c = UI.de.c[i];
  return `<span class="ps-qw"><input class="ps-in ps-q" id="deq-${i}" data-act-input="deQty" data-i="${i}" value="${v}" inputmode="numeric" placeholder="${UI.de.isNew ? "0" : ""}" title="${esc(d.lines[i].name)}${d.lines[i].max != null ? " — بالموقع " + d.lines[i].max : ""}">${withCond ? `<select class="ps-in ps-c" data-act-change="deCond" data-i="${i}">${Object.entries(COND_LABEL).map(([k, t]) => `<option value="${k}" ${c === k ? "selected" : ""}>${t}</option>`).join("")}</select>` : ""}${UI.de.isNew && withCond ? `<button class="ps-add" data-act="neSplit" data-i="${i}" title="جزء من نفس الصنف بحالة أخرى">+</button>` : ""}</span>`;
}
function docEditActs(kind, d) {
  if (docEditing(d.id)) return `<button class="btn success" data-act="deSave" data-label="حفظ">${ic("check")}حفظ التعديل</button><button class="btn" data-act="deCancel">إلغاء</button>`;
  return canEditDoc(ME, d) ? `<button class="btn" data-act="deEdit" data-k="${kind}" data-id="${d.id}">${ic("doc")}تعديل السند</button>` : "";
}
Object.assign(ACTIONS, {
  deEdit: (el) => {
    const k = el.dataset.k;
    const d = byId(k === "dn" ? S.deliveries : S.returns, el.dataset.id);
    const r = byId(S.rentals, k === "dn" ? d.refId : d.rentalId);
    // الكميات تُعدّل في الإيجار فقط وما دام العقد مفتوحًا (موافقة خالد) — البيع مرتبط بفاتورة ضريبية
    const qe = (k === "rn" || d.kind === "RENTAL") && r && !["CLOSED", "CANCELLED"].includes(r.status);
    UI.de = { kind: k, id: d.id, qe, v: Object.fromEntries(DOC_FIELDS[k].map((f) => [f, d[f] || ""])), q: d.lines.map((l) => (k === "dn" ? l.count : l.qty)), c: d.lines.map((l) => l.cond || null) };
    render();
  },
  deSet: (el) => (UI.de.v[el.dataset.k] = el.value),
  deQty: (el) => (UI.de.q[+el.dataset.i] = el.value === "" ? 0 : Number(toLatin(el.value))),
  deCond: (el) => (UI.de.c[+el.dataset.i] = el.value),
  deCancel: () => ((UI.de = null), render()),
  deSave: (el) => {
    const de = UI.de; // نلتقط التعديل لحظة الضغط حتى لو أُلغي قبل انتهاء الحفظ
    if (!de) return;
    runAction(
      el,
      () => {
        const d = byId(de.kind === "dn" ? S.deliveries : S.returns, de.id);
        const changes = {};
        if (de.qe) d.lines.forEach((l, i) => { const q0 = de.kind === "dn" ? l.count : l.qty; if (de.q[i] !== q0 || (de.kind === "rn" && de.c[i] !== l.cond)) changes[i] = { qty: de.q[i], cond: de.c[i] }; });
        const qr = Object.keys(changes).length ? correctDocQty(de.kind, de.id, changes, ME) : null;
        updateDocInfo(de.kind, de.id, de.v, ME);
        if (UI.de === de) UI.de = null;
        return { d, qr };
      },
      ({ d, qr }) => (qr?.changed ? `تم تصحيح الكميات في ${d.no} — المخزون والعقد تصحّحا${qr.rebill ? `، وأُعيدت فوترة الإيجار${qr.rebill.invoice ? " بالفاتورة " + qr.rebill.invoice.no : ""} بدل ${qr.rebill.cancelled.map((i) => i.no).join("، ")}` : ""}` : `تم حفظ التعديل على السند ${d.no}`),
    );
  },
});
function printWrap(sheet, back, note = "", acts = "") {
  const multi = (sheet.match(/class="print-sheet/g) || []).length > 1;
  if (multi) sheet = `<div id="ps-all">${sheet}</div>`;
  return `<div class="content" style="max-width:1150px">${pageHead("معاينة الطباعة", note || "قالب RTL مطابق لأوراق المؤسسة الحالية — يُعتمد شكله النهائي بعد مراجعة العميل", `${acts}${multi ? pdfBtn("#ps-all") : pdfBtn()}<button class="btn primary" onclick="window.print()">${ic("print")}طباعة</button><a class="btn" href="${back}">رجوع</a>`)}<div class="alert warn" style="margin-bottom:14px">${ic("info")}<div>بند اعتماد: «تعديل وتغير على الورق المرابيع الخ» — هذه نسخة رقمية من النموذج الحالي، والمطلوب من المؤسسة تحديد التعديلات على كل ورقة.</div></div><div class="print-wrap">${sheet}</div></div>`;
}
/** «تعبئة تلقائية / تعبئة يدوية» في الكشوفات والسندات والكروت (خالد 2026-12-09)، مع تنبيه أن الحفظ يغيّر الرصيد */
const fillSeg = (act, mode, attrs = "") => `<div class="seg" role="tablist" aria-label="طريقة التعبئة"><button class="${mode === "auto" ? "on" : ""}" data-act="${act}" data-k="auto"${attrs}>${ic("refresh")} تعبئة تلقائية</button><button class="${mode === "manual" ? "on" : ""}" data-act="${act}" data-k="manual"${attrs}>${ic("edit")} تعبئة يدوية</button></div>`;
const balWarn = (txt) => `<div class="alert danger no-print" role="alert" style="margin-bottom:14px">${ic("alert")}<div><b>تنبيه — سيتغيّر الرصيد:</b> ${txt}</div></div>`;
const box = (on) => `<span style="display:inline-block;width:16px;height:16px;border:1.5px solid #1e3a8a;vertical-align:-3px;text-align:center;line-height:14px;font-weight:800">${on ? "✓" : ""}</span>`;

route("/print/invoice/:id", ["invoices", "invoices.own"], ({ id }) => {
  const i = byId(S.invoices, id);
  if (!canSeeInvoice(ME, i)) throw new DomainError("خارج نطاق صلاحيتك");
  const c = byId(S.customers, i.customerId);
  // CR-013 / BR-054: الضريبية لا تُطبع قبل اعتماد الهيئة
  if (!canDeliver(i)) return printBlocked(i, "#/invoices/" + id);
  const qr = typeof qrSvg === "function" ? qrSvg(zatcaTLV(i)) : "";
  const simplified = i.form ? i.form === "SIMPLIFIED" : !c.vat;
  const na = c.nationalAddress;
  return printWrap(
    `<div class="print-sheet">${sheetHead(i.no, simplified ? "فاتورة ضريبية مبسطة — Simplified Tax Invoice" : "فاتورة ضريبية — Tax Invoice")}
    <div class="row between" style="align-items:flex-start;margin-top:10px"><div class="ps-fields" style="flex:1;grid-template-columns:1fr 1fr">
      <div>العميل: <b>${esc(c.name)}</b></div><div>تاريخ الإصدار: <b class="num">${fmtDate(i.at)}</b> — <b class="num">${fmtHijri(i.at)}</b></div>
      <div>المشروع: <b>${esc(projName(i.projectId))}</b></div><div>تاريخ الاستحقاق: <b class="num">${fmtDate(i.due)}</b></div>
      ${c.vat ? `<div>الرقم الضريبي للعميل: <b class="num">${c.vat}</b></div>` : !simplified && c.cr ? `<div>السجل التجاري للعميل: <b class="num">${c.cr}</b></div>` : `<div>جوال العميل: <b class="num">${c.mobile}</b></div>`}
      ${!simplified && na ? `<div style="grid-column:1/-1">العنوان الوطني للعميل: <b>${na.building ? "مبنى " + na.building + "، " : ""}${esc(na.street || "")}، حي ${esc(na.district || "")}، ${esc(c.city || "")} ${na.postal || ""}${na.extra ? " — الرقم الإضافي " + na.extra : ""}</b></div>` : ""}<div>${i.kind === "SALE" ? "رقم البيع" : "رقم العقد"}: <b class="num">${(i.kind === "SALE" ? byId(S.sales, i.refId) : byId(S.rentals, i.refId))?.no}</b></div>
      ${i.periodFrom ? `<div>فترة التوريد (الإيجار): <b class="num">${fmtDate(i.periodFrom)} ← ${fmtDate(i.periodTo)}</b></div>` : ""}<div>البائع: <b>${esc(userName(i.sellerId))}</b></div>
    </div><div style="width:130px;text-align:center">${qr}<div class="xs" style="color:#64748b">${i.zatca?.status === "CLEARED" ? "معتمدة من الهيئة" : i.zatca?.status === "REPORTED" ? "مُبلّغ عنها للهيئة" : i.zatca?.status === "PRE" || i.zatca?.status === "READY" || !i.zatca ? "رمز ZATCA" : "بانتظار الإبلاغ"}</div></div></div>
    <table class="ps-table"><thead><tr><th>#</th><th style="width:45%">البيان</th><th>الكمية</th><th>سعر الوحدة</th><th>الخصم</th><th>الصافي</th></tr></thead><tbody>${i.items.map((it, k) => `<tr><td>${k + 1}</td><td style="text-align:right">${esc(it.desc)}</td><td class="num">${nf0.format(it.qty)}</td><td class="num">${nf2.format(it.price / 100)}</td><td class="num">${nf2.format(it.disc / 100)}</td><td class="num">${nf2.format(it.net / 100)}</td></tr>`).join("")}</tbody></table>
    <div class="row" style="justify-content:flex-end;margin-top:10px"><table class="ps-table" style="width:340px"><tr><td>الإجمالي قبل الخصم</td><td class="num">${nf2.format(i.gross / 100)}</td></tr><tr><td>الخصم</td><td class="num">${nf2.format(i.disc / 100)}</td></tr><tr><td>الإجمالي الخاضع للضريبة</td><td class="num">${nf2.format(i.taxable / 100)}</td></tr><tr><td>ضريبة القيمة المضافة ${i.rate}%</td><td class="num">${nf2.format(i.vat / 100)}</td></tr><tr><th>الإجمالي المستحق</th><th class="num">${nf2.format(i.total / 100)} ر.س</th></tr><tr><td>المدفوع</td><td class="num">${nf2.format(invPaid(i) / 100)}</td></tr>${invAdvancePaid(i) ? `<tr><td style="font-size:12px">منه خُصم من رصيد العميل (دفعة مقدمة)</td><td class="num">${nf2.format(invAdvancePaid(i) / 100)}</td></tr>` : ""}<tr><td>المتبقي</td><td class="num">${nf2.format(invRemaining(i) / 100)}</td></tr></table></div>
    <div class="small" style="margin-top:8px;color:#0f172a">${tafqeet(i.total)}</div>
    ${invStatus(i) === "PAID" ? '<div class="ps-stamp">مدفوعة</div>' : ""}${tplStamp(i.at)}${sheetFoot()}</div>`,
    "#/invoices/" + id,
  );
});

/** المبالغ على سند الاستلام (طلب العميل 2026-12-08): المستحق والمدفوع والمتبقي */
function dnMoney(d) {
  const invs = d.kind === "SALE" ? [byId(S.invoices, byId(S.sales, d.refId)?.invoiceId)].filter(Boolean) : S.invoices.filter((i) => i.refId === d.refId && i.status !== "CANCELLED");
  const live = invs.filter((i) => i.status !== "CANCELLED");
  const total = live.reduce((a, i) => a + i.total, 0);
  const paid = live.reduce((a, i) => a + invPaid(i), 0);
  return { total, paid, rem: total - paid, label: d.kind === "SALE" ? "قيمة الفاتورة شاملة الضريبة" : "فواتير العقد حتى الآن (شاملة الضريبة)" };
}
function dnMoneyBox(d) {
  const m = dnMoney(d);
  return `<table class="ps-table" style="margin-top:8px"><tr><td>${m.label}</td><td class="num">${nf2.format(m.total / 100)}</td><td>المدفوع</td><td class="num">${nf2.format(m.paid / 100)}</td><td><b>المتبقي</b></td><td class="num"><b>${nf2.format(m.rem / 100)}</b></td></tr></table>`;
}
route("/print/dn/:id", [], ({ id }) => {
  const d = byId(S.deliveries, id);
  const ref = d.kind === "SALE" ? byId(S.sales, d.refId) : byId(S.rentals, d.refId);
  if (d.kind === "SALE" ? !canSeeSale(ME, ref) : !canSeeRental(ME, ref)) throw new DomainError("خارج نطاق صلاحيتك");
  return printWrap(
    dnSheet(d, ref),
    d.kind === "SALE" ? "#/sales/" + d.refId : "#/rentals/" + d.refId,
    docEditing(d.id) ? (UI.de.qe ? "عدّل الخانات المظللة على السند نفسه — ومنها «العدد»: المخزون والعقد يتصحّحان، والإيجار المفوتر يُعاد فوترته تلقائيًا" : "عدّل الخانات المظللة على السند نفسه — كميات البيع مرتبطة بفاتورة ضريبية فتُصحّح بمرتجع أو إلغاء") : "",
    docEditActs("dn", d),
  );
});
/** ورقة سند استلام المواد — تُستعمل للعرض والتعديل والإدخال الجديد (CR-016) */
function dnSheet(d, ref, extra = "") {
  const total = d.lines.reduce((a, l) => a + (l.price || 0) * (d.kind === "SALE" ? (byId(S.products, l.pid).pricing === "METER" ? l.meters : l.count) : l.count), 0);
  return `<div class="print-sheet${docEditing(d.id) ? " ps-editing" : ""}">${sheetHead(d.no, "سنـد إستلام مـواد")}
    <div class="ps-fields"><div>التاريخ: <b class="num">${fmtDate(d.at)}</b> م — <b class="num">${fmtHijri(d.at)}</b></div><div>نوع العملية: بيع ${box(d.kind === "SALE")} &nbsp; إيجار Rent ${box(d.kind === "RENTAL")}</div>
    <div>اسم العميل: <b>${esc(custName(d.customerId))}</b></div><div>اسم المندوب: <b>${esc(d.repName || "—")}</b></div>
    <div>اسم المشروع: <b>${esc(projName(d.projectId))}</b></div><div>المرجع: <b class="num">${ref.no}</b> (${d.kind === "SALE" ? "بيع" : "عقد إيجار"}) · ${esc(whName(d.wh))}</div></div>
    <table class="ps-table"><thead><tr><th>العدد<br><small>QUAT.</small></th><th>الكمية (م)<br><small>Qty</small></th><th>السعر<br><small>Price</small></th><th style="width:50%">البيـــــان<br><small>Description</small></th></tr></thead><tbody>${d.lines.map((l, i) => `<tr><td class="num">${qEditing(d) ? qCell(d, i) : nf0.format(l.count)}</td><td class="num">${l.meters ? nf2.format(l.meters) : ""}</td><td class="num">${l.price ? nf2.format(l.price / 100) + (d.kind === "RENTAL" ? ` / ${BASIS_UNIT[ref.basis]}` : "") : ""}</td><td style="text-align:right">${esc(l.name)}</td></tr>`).join("")}${Array.from({ length: Math.max(0, 12 - d.lines.length) }, () => "<tr><td></td><td></td><td></td><td></td></tr>").join("")}</tbody></table>
    <div class="ps-line"><span>الإجمالي Total</span><b>${d.kind === "SALE" ? nf2.format(total / 100) + " ر.س (قبل الضريبة)" : `${nf0.format(d.lines.reduce((a, l) => a + l.count, 0))} قطعة`}</b></div>
    ${dnMoneyBox(d, ref)}
    <div class="ps-line"><span>ملاحظات Notes</span><b>${docEditing(d.id) ? dEd(d, "notes", "ملاحظات السند") : esc(d.notes || "—")}</b></div>
    ${extra}<div class="ps-sign"><div>المستلم: ${dEd(d, "receiver", "اسم المستلم")}</div><div>محرر الفاتورة: ${esc(userName(d.createdBy))}</div><div>اسم السائق: ${dEd(d, "driver", "اسم السائق")}</div></div>
    <div style="text-align:center;margin-top:16px;font-weight:700">استلمت البضاعة الموضحة أعلاه وبحالة جيدة على سبيل الأمانة</div>${d.isNew ? "" : tplStamp(d.at)}${sheetFoot()}</div>`;
}

route("/print/rv/:id", ["payments", "payments.own", "payments.request"], ({ id }) => {
  const p = byId(S.payments, id);
  if (!canSeePayment(ME, p)) throw new DomainError("خارج نطاق صلاحيتك");
  if (!payLive(p)) throw new DomainError("السند بانتظار المالية — يُطبع بعد تأكيد الاستلام");
  const bank = byId(S.accounts, p.accountId);
  return printWrap(
    `<div class="print-sheet" style="min-height:640px">${sheetHead(p.no, "سنـد قبـض — Receipt Voucher")}
    <div class="row between" style="margin-top:6px"><div class="small">التاريخ: <b class="num">${fmtHijri(p.at)}</b><br>الموافق: <b class="num">${fmtDate(p.at)}</b> م</div><div class="ps-amount"><span class="num">${nf2.format(p.amount / 100)}</span><span>ريال S.R.</span></div></div>
    <div class="ps-box">
      <div class="ps-line"><span>استلمنا من المكرم /</span><b>${esc(custName(p.customerId))}</b></div>
      <div class="ps-line"><span>مبلغًا وقدره</span><b>${tafqeet(p.amount)}</b></div>
      <div class="ps-line"><span>وذلك مقابل</span><b>${p.purpose === "RENT" ? "دفعة من الإيجارات — " : "سداد "}${p.allocations.filter((a) => !a.adv).map((a) => "الفاتورة " + byId(S.invoices, a.invoiceId).no).join(" و")}${p.advanceTotal ? `${p.allocations.some((a) => !a.adv) ? " و" : ""}رصيد للعميل (دفعة مقدمة) ${nf2.format(p.advanceTotal / 100)} ريال يُخصم من فواتير الإيجار القادمة` : ""} — مشروع ${esc(projName(p.projectId))}${p.notes ? " — " + esc(p.notes) : ""}</b></div>
      <div class="ps-line"><span>نقدًا / شيك رقم</span><b>${p.method === "CHEQUE" ? "شيك رقم " + esc(p.ref) : METHOD[p.method]}${p.method !== "CASH" && p.ref && p.method !== "CHEQUE" ? " — مرجع " + esc(p.ref) : ""}</b></div>
      <div class="ps-line"><span>على بنك / الحساب</span><b>${esc(bank.name)}</b></div>
      <div class="ps-line" style="background:#eef2ff;border-radius:6px;padding:7px 8px"><span>اسم المندوب</span><b style="font-size:17px">${esc(p.repName || "—")}</b></div>
    </div>
    <div class="ps-sign"><div>المدير</div><div>المحاسب: ${esc(userName(p.recordedBy))}</div><div>أمين الصندوق</div><div>المستلم</div></div>${tplStamp(p.at)}${sheetFoot()}</div>`,
    "#/payments/" + id,
  );
});

route("/print/pn/:id", ["promissory", "dash.seller", "customers.viewAll"], ({ id }) => {
  const n = byId(S.promissory, id);
  const c = byId(S.customers, n.customerId);
  if (!canSeeCustomer(ME, c)) throw new DomainError("خارج نطاق صلاحيتك");
  return `${pageHead(`سند لأمر ${esc(n.no)}`, `${esc(c.name)}${n.projectId ? " · مشروع " + esc(projName(n.projectId)) : ""}`, `${pdfBtn("#content", "سند لأمر " + n.no)}<a class="btn" href="#/customers/${c.id}${n.projectId ? "?project=" + n.projectId : ""}">العودة للمشروع</a>`, `<a href="#/customers/${c.id}">${esc(c.name)}</a> / سند لأمر`)}
  <div class="grid g4">${kpi({ label: "المبلغ", value: sar(n.amount), icon: "doc" })}${kpi({ label: "تاريخ السند", value: dateNum(n.at), icon: "calendar", sub: fmtHijri(n.at) })}${kpi({ label: "تاريخ الاستحقاق", value: n.due ? dateNum(n.due) : "—", icon: "clock", color: "#e0902a" })}${kpi({ label: "الحالة", value: n.status === "ACTIVE" ? "قائم" : "مسدد", icon: "checkc" })}</div>
  <div class="grid g2" style="margin-top:14px"><div class="card card-b"><b>بيانات الفهرسة</b><div class="col small" style="gap:6px;margin-top:10px"><div class="row between"><span class="muted">الرقم</span><b class="num">${esc(n.no)}</b></div><div class="row between"><span class="muted">العميل</span><b>${esc(c.name)}</b></div><div class="row between"><span class="muted">المشروع</span><b>${n.projectId ? esc(projName(n.projectId)) : "—"}</b></div><div class="row between"><span class="muted">سجّله</span><b>${esc(userName(n.by))}</b></div><div class="row between"><span class="muted">ملاحظات</span><b>${esc(n.notes || "—")}</b></div></div><div class="alert info" style="margin-top:10px">${ic("info")}<div>وجود السند لأمر لا يغيّر رصيد الصندوق ولا يُحسب قبضًا. أي سداد مرتبط به يُسجّل بسند قبض على الفاتورة.</div></div></div>
  <div class="card card-b"><b>النسخة المرفقة</b>${n.attachment ? `<div class="print-wrap" style="margin-top:10px;padding:12px"><div style="background:#fff;border:2px dashed #94a3b8;border-radius:10px;padding:28px;text-align:center;color:#475569">${ic("doc").replace("<svg", '<svg style="width:40px;height:40px"')}<div>صورة السند لأمر ${esc(n.no)}.pdf</div><div class="xs">يُعرض بعد التحقق من صلاحية المستخدم</div></div></div>` : `<div class="alert warn" style="margin-top:10px">${ic("alert")}<div>لا يوجد مرفق لهذا السند.</div></div>`}</div></div>`;
});

route("/print/daily/:d", ["daily"], ({ d }) => {
  const html = ROUTES.find((r) => r.re.test("/daily")).fn({}, { d });
  return `<div class="content">${pageHead("طباعة اليومية", "", `${pdfBtn()}<button class="btn primary" onclick="window.print()">${ic("print")}طباعة</button><a class="btn" href="#/daily?d=${d}">رجوع</a>`)}<div class="print-wrap"><div class="print-sheet land" style="color:var(--text)">${sheetHead(d, "الحركة اليومية للصندوق — فرع المدينة")}<style>.print-sheet .page-head{display:none}</style>${html}</div></div></div>`;
});
