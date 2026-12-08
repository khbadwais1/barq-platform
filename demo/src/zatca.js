/* ═══════════ CR-013 الفوترة الإلكترونية (المرحلة الثانية) — في نسخة العرض محاكاة لمحرك 3 TECH ═══════════
   في النظام الفعلي ترسل المنصة الفاتورة لمحرك الربط (khbadwais1/zatca-engine) فيوقّعها ويعتمدها أو يبلّغ عنها لدى الهيئة.
   هنا يُحاكى رد المحرك فورًا (أو يتأخر عند «محاكاة انقطاع الهيئة») حتى يراجع العميل سير العمل والشاشات والمطبوعات. */
"use strict";

const ZATCA_BADGE = {
  CLEARED: ["معتمدة من الهيئة", "b-green"],
  REPORTED: ["مُبلّغ عنها", "b-green"],
  PENDING: ["بانتظار الهيئة", "b-amber"],
  HELD: ["معلّقة: بيانات ناقصة", "b-red"],
  PRE: ["قبل الربط", "b-gray"],
  READY: ["جاهزة — الربط غير مفعّل", "b-gray"],
};
/** CR-016 (BR-060): النظام جاهز للربط لكنه غير مفعّل في الفترة الحالية — يُفعَّل بقرار المالك من صفحة الفوترة الإلكترونية */
const zatcaLinked = () => S.settings.zatcaLinked === true;
const zBadge = (z) => {
  const [t, cls] = ZATCA_BADGE[z?.status] || ZATCA_BADGE.PRE;
  return `<span class="badge ${cls}">${t}</span>`;
};
const FORM_LABEL = { STANDARD: "فاتورة ضريبية (منشأة)", SIMPLIFIED: "فاتورة ضريبية مبسطة (فرد)" };
const ADDR_FIELDS = [
  ["building", "رقم المبنى", "4 أرقام"],
  ["street", "اسم الشارع", ""],
  ["district", "الحي", ""],
  ["postal", "الرمز البريدي", "5 أرقام"],
  ["extra", "الرقم الإضافي", "اختياري — 4 أرقام"],
];

/** الشكل يُحدد من نوع العميل: المنشأة فاتورة ضريبية (اعتماد قبل التسليم)، والفرد مبسطة (تُسلّم ثم تُبلّغ) */
const invForm = (customer) => (customer?.type === "COMPANY" ? "STANDARD" : "SIMPLIFIED");

/** نواقص العنوان الوطني للمشتري المنشأة (شرط الهيئة للفاتورة الضريبية) */
function addrMissing(c) {
  if (!c || c.type !== "COMPANY") return [];
  const a = c.nationalAddress || {};
  const miss = [];
  if (!/^\d{4}$/.test(a.building || "")) miss.push("رقم المبنى");
  if (!a.street) miss.push("الشارع");
  if (!a.district) miss.push("الحي");
  if (!c.city) miss.push("المدينة");
  if (!/^\d{5}$/.test(a.postal || "")) miss.push("الرمز البريدي");
  if (!c.vat && !c.cr) miss.push("الرقم الضريبي أو السجل التجاري");
  return miss;
}

/** محاكاة المحرك: يرسل المستند (فاتورة أو إشعار) ويحدّث حالته */
function zatcaSubmit(doc, at = Date.now()) {
  const z = doc.zatca;
  if (!z || ["CLEARED", "REPORTED", "PRE", "READY"].includes(z.status) || !zatcaLinked()) return z;
  const c = byId(S.customers, doc.customerId);
  const miss = doc.form === "STANDARD" ? addrMissing(c) : [];
  if (miss.length) {
    Object.assign(z, { status: "HELD", reason: "ينقص في بيانات العميل: " + miss.join("، ") });
    return z;
  }
  z.attempts = (z.attempts || 0) + 1;
  if (S.settings.zatcaOffline) {
    Object.assign(z, { status: "PENDING", reason: "تعذّر الاتصال بالهيئة — يُعاد الإرسال تلقائيًا", lastTry: at });
    return z;
  }
  Object.assign(z, { status: doc.form === "STANDARD" ? "CLEARED" : "REPORTED", reason: "", doneAt: at });
  return z;
}
function newZatca(doc, at) {
  // الربط غير مفعّل: يُحفظ المستند بشكله الضريبي (منشأة/مبسطة) وبيانات QR، ولا يُرسل ولا يُعلَّق
  if (!zatcaLinked()) {
    doc.zatca = { status: "READY", queuedAt: at };
    return;
  }
  doc.zatca = { status: "PENDING", queuedAt: at, attempts: 0 };
  zatcaSubmit(doc, at);
}
/** كل المستندات المعلّقة (فواتير وإشعارات) */
const zatcaDocs = () => [...S.invoices.map((d) => ({ d, type: "INV" })), ...(S.creditNotes || []).map((d) => ({ d, type: "CN" }))];
function zatcaRetryAll(filter = () => true) {
  let n = 0;
  for (const { d } of zatcaDocs()) {
    if (!d.zatca || !["PENDING", "HELD"].includes(d.zatca.status) || !filter(d)) continue;
    zatcaSubmit(d);
    if (["CLEARED", "REPORTED"].includes(d.zatca.status)) n++;
  }
  touch();
  return n;
}

/** BR-054: الفاتورة الضريبية لا تُطبع ولا تُرسل للعميل قبل اعتماد الهيئة؛ المبسطة تُسلّم فورًا */
const canDeliver = (doc) => !zatcaLinked() || doc.form !== "STANDARD" || ["CLEARED", "PRE", "READY"].includes(doc.zatca?.status);
/** تفعيل/إيقاف الربط (المالك فقط). عند التفعيل: المستندات «الجاهزة» صدرت قبل بدء الربط فتصبح «قبل الربط» ولا تُرسل بأثر رجعي */
function setZatcaLink(on, actor, at = Date.now()) {
  if (actor.role !== "OWNER") throw new DomainError("تفعيل الربط مع الهيئة قرار المالك");
  if (!!on === zatcaLinked()) return 0;
  let n = 0;
  if (on) for (const { d } of zatcaDocs()) if (d.zatca?.status === "READY") (d.zatca = { status: "PRE", readyAt: d.zatca.queuedAt }), n++;
  S.settings.zatcaLinked = !!on;
  if (on) S.settings.zatcaLinkedAt = at;
  audit(actor, on ? "ZATCA_LINK_ON" : "ZATCA_LINK_OFF", "Settings", "zatca", null, { linked: !!on, preDocs: n }, at);
  touch();
  return n;
}

/** إشعار دائن مستقل يحل محل علامة «ملغاة» — يشير للفاتورة الأصلية بسبب إلزامي */
function createCreditNote(inv, reason, actor, at = Date.now()) {
  if (!reason) throw new DomainError("سبب الإشعار الدائن مطلوب");
  S.creditNotes ||= [];
  const cn = {
    id: uid("cn"),
    no: nextNo("CN", at),
    invoiceId: inv.id,
    customerId: inv.customerId,
    projectId: inv.projectId,
    at,
    reason,
    form: inv.form,
    taxable: inv.taxable,
    rate: inv.rate,
    vat: inv.vat,
    total: inv.total,
    by: actor.id,
  };
  S.creditNotes.push(cn);
  inv.creditNoteId = cn.id;
  newZatca(cn, at);
  audit(actor, "CREDIT_NOTE", "Invoice", inv.id, null, { creditNote: cn.no, reason, zatca: cn.zatca.status }, at);
  return cn;
}

/** تحديث العنوان الوطني (المالية/المالك/البائع المنشئ) ثم إعادة إرسال المعلّق للعميل */
function updateNationalAddress(cid, input, actor) {
  const c = byId(S.customers, cid);
  if (c.type !== "COMPANY") throw new DomainError("العنوان الوطني مطلوب للمنشآت فقط");
  const a = {
    building: toLatin(input.building || "").replace(/\D/g, ""),
    street: (input.street || "").trim(),
    district: (input.district || "").trim(),
    postal: toLatin(input.postal || "").replace(/\D/g, ""),
    extra: toLatin(input.extra || "").replace(/\D/g, ""),
  };
  if (a.building && !/^\d{4}$/.test(a.building)) throw new DomainError("رقم المبنى 4 أرقام");
  if (a.postal && !/^\d{5}$/.test(a.postal)) throw new DomainError("الرمز البريدي 5 أرقام");
  if (a.extra && !/^\d{4}$/.test(a.extra)) throw new DomainError("الرقم الإضافي 4 أرقام");
  const before = c.nationalAddress || null;
  c.nationalAddress = a;
  if (input.city) c.city = input.city.trim();
  audit(actor, "ADDRESS_UPDATE", "Customer", c.id, before, a);
  const sent = zatcaRetryAll((d) => d.customerId === c.id);
  touch();
  return { c, sent };
}

/** ترقية البيانات المحفوظة من الإصدار 7: الفواتير السابقة «قبل الربط»، والملغاة تأخذ إشعارًا دائنًا مستقلًا */
function migrateZatca(st) {
  st.creditNotes ||= [];
  const custs = Object.fromEntries(st.customers.map((c) => [c.id, c]));
  for (const inv of st.invoices) {
    inv.form ||= invForm(custs[inv.customerId]);
    inv.zatca ||= { status: "PRE" };
    if (inv.status === "CANCELLED" && !inv.creditNoteId) {
      const key = "CN-" + new Date(inv.at + 3 * 3600000).getUTCFullYear();
      st.seq[key] = (st.seq[key] || 0) + 1;
      const cn = { id: "cn-m-" + inv.id, no: `${key}-${String(st.seq[key]).padStart(5, "0")}`, invoiceId: inv.id, customerId: inv.customerId, projectId: inv.projectId, at: inv.at, reason: (inv.cancelNote || "").replace(/^أُلغيت بإشعار دائن — /, "") || "إلغاء", form: inv.form, taxable: inv.taxable, rate: inv.rate, vat: inv.vat, total: inv.total, by: inv.createdBy, zatca: { status: "PRE" } };
      st.creditNotes.push(cn);
      inv.creditNoteId = cn.id;
    }
  }
  st.settings.zatcaOffline ??= false;
  st.settings.zatcaLinked ??= true; // بيانات الإصدار 7 كانت تحاكي الربط المفعّل
  // بيانات من نسخة سابقة: كل فواتيرها «قبل الربط»، فتعرض صفحة الفوترة الإلكترونية تنبيهًا لتحميل بيانات فيها أمثلة
  st.zatcaLegacy = true;
}

/* ─── صفحة الفوترة الإلكترونية ─── */
/** الصفحة عند عدم تفعيل الربط (CR-016، BR-060): جاهزية بلا إرسال */
function zatcaOffPage() {
  const docs = zatcaDocs().filter(({ d }) => d.zatca?.status === "READY");
  const std = docs.filter(({ d }) => d.form === "STANDARD");
  const willHold = std.filter(({ d }) => addrMissing(byId(S.customers, d.customerId)).length).sort((a, b) => b.d.at - a.d.at);
  const holdCust = new Set(willHold.map(({ d }) => d.customerId));
  const sellerAddr = COMPANY.nationalAddress;
  const check = (ok, t, note) => `<div class="row between small"><span class="row" style="gap:6px"><span style="color:var(${ok ? "--green" : "--red"})">${ic(ok ? "checkc" : "alert")}</span>${t}</span><span class="xs muted">${note || ""}</span></div>`;
  return `${pageHead("الفوترة الإلكترونية — الربط غير مفعّل", "النظام جاهز للربط مع الهيئة، والربط موقوف في الفترة الحالية بقرار المؤسسة", ME.role === "OWNER" ? `<button class="btn primary" data-act="zLink" data-on="1">${ic("shield")}تفعيل الربط مع الهيئة</button>` : "")}
  <div class="alert info" style="margin-bottom:14px">${ic("info")}<div><b>الربط غير مفعّل.</b> كل فاتورة وإشعار دائن يُحفظ الآن بشكله الضريبي الصحيح (ضريبية للمنشأة / مبسطة للفرد) مع رمز QR والرقم التسلسلي، ويُطبع ويُسلَّم فورًا بلا انتظار ولا تعليق. لا يُرسل شيء للهيئة. عند تفعيل الربط تبدأ المنصة الإرسال من لحظة التفعيل، وما صدر قبله يبقى «قبل الربط».</div></div>
  <div class="grid g4">${kpi({ label: "مستندات جاهزة (غير مرسلة)", value: nf0.format(docs.length), icon: "file" })}${kpi({ label: "ضريبية (منشأة)", value: nf0.format(std.length), icon: "doc" })}${kpi({ label: "مبسطة (فرد)", value: nf0.format(docs.length - std.length), icon: "doc" })}${kpi({ label: "عملاء ينقصهم العنوان الوطني", value: nf0.format(holdCust.size), icon: "alert", color: holdCust.size ? "#b91c1c" : "#047857" })}</div>
  <div class="grid g3" style="margin-top:14px">
    <div class="card span2"><div class="card-h"><h3>فواتير ستتعلّق عند تفعيل الربط</h3><span class="chip">${willHold.length}</span></div><div class="card-b xs muted" style="padding-bottom:0">أكمل بيانات هؤلاء العملاء الآن حتى لا تتعلّق فواتيرهم بعد التفعيل.</div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>الفاتورة</th><th>العميل</th><th>المبلغ</th><th>الحالة</th><th>الناقص</th><th></th></tr></thead><tbody>${
      willHold.slice(0, 40).map(({ d }) => `<tr><td class="num"><a class="link" href="#/invoices/${d.id}">${d.no}</a></td><td class="small">${esc(custName(d.customerId))}</td><td>${sar(d.total)}</td><td><span class="badge b-red">بيانات ناقصة</span></td><td class="xs">${esc(addrMissing(byId(S.customers, d.customerId)).join("، "))}</td><td><a class="btn sm" href="#/customers/${d.customerId}">${ic("edit")}إكمال البيانات</a></td></tr>`).join("") || `<tr><td colspan="6">${emptyBox("بيانات كل العملاء المنشآت مكتملة للفاتورة الضريبية", "checkc")}</td></tr>`
    }</tbody></table></div></div>
    <div class="card"><div class="card-h"><h3>جاهزية المؤسسة للربط</h3></div><div class="card-b col" style="gap:8px">
      ${check(false, "الرقم الضريبي الحقيقي", `المسجّل تجريبي ${COMPANY.vat}`)}
      ${check(!!sellerAddr, "العنوان الوطني الكامل للمؤسسة", sellerAddr ? "" : "رقم المبنى، الشارع، الحي، الرمز البريدي")}
      ${check(false, "تسجيل جهاز الإصدار لدى الهيئة", "يحتاج OTP من بوابة فاتورة يوم التفعيل")}
      ${check(true, "محرك الربط (3 TECH)", "اجتاز الاعتماد والإبلاغ في بيئة الهيئة التجريبية")}
      ${check(true, "شكل الفاتورة وQR والتسلسل", "يعمل الآن على كل فاتورة")}
      <div class="xs faint" style="margin-top:4px">البنود الحمراء تُستكمل من المؤسسة قبل التفعيل.</div>
    </div></div>
  </div>`;
}
route("/zatca", ["invoices"], () => {
  if (!zatcaLinked()) return zatcaOffPage();
  const docs = zatcaDocs();
  const count = (s) => docs.filter(({ d }) => d.zatca?.status === s).length;
  const open = docs.filter(({ d }) => ["PENDING", "HELD"].includes(d.zatca?.status)).sort((a, b) => a.d.at - b.d.at);
  const hrs = (d) => Math.floor((Date.now() - (d.zatca.queuedAt || d.at)) / 3600000);
  const late = open.filter(({ d }) => d.form === "SIMPLIFIED" && hrs(d) >= 20);
  const sellerAddr = COMPANY.nationalAddress;
  const check = (ok, t, note) => `<div class="row between small"><span class="row" style="gap:6px"><span style="color:var(${ok ? "--green" : "--red"})">${ic(ok ? "checkc" : "alert").replace("<svg", '<svg style="width:16px;height:16px"')}</span>${t}</span><span class="xs muted">${note}</span></div>`;
  return `${pageHead("الفوترة الإلكترونية — الربط مع الهيئة", "المرحلة الثانية: الفاتورة الضريبية تُعتمد قبل تسليمها، والمبسطة تُسلّم فورًا ثم تُبلّغ خلال 24 ساعة", `${open.length ? `<button class="btn primary" data-act="zRetryAll" data-label="إرسال المعلّق الآن">${ic("repeat")}إرسال المعلّق الآن (${open.length})</button>` : ""}${ME.role === "OWNER" ? `<button class="btn" data-act="zLink" data-on="">إيقاف الربط</button>` : ""}${ME.role === "OWNER" ? `<button class="btn ${S.settings.zatcaOffline ? "danger" : ""}" data-act="zOffline">${ic(S.settings.zatcaOffline ? "ban" : "shield")}${S.settings.zatcaOffline ? "إيقاف محاكاة الانقطاع" : "محاكاة انقطاع الهيئة"}</button>` : ""}`)}
  <div class="alert info" style="margin-bottom:14px">${ic("info")}<div><b>نسخة العرض تحاكي رد الهيئة.</b> في النظام الفعلي ترسل المنصة كل فاتورة وإشعار لمحرك الربط (3 TECH) فيوقّعه ويرسله للهيئة. ${S.settings.zatcaOffline ? "<b>محاكاة الانقطاع مفعّلة الآن:</b> الفواتير الجديدة تبقى «بانتظار الهيئة»؛ المبسطة تُطبع وتُسلّم، والضريبية لا تُطبع حتى الاعتماد." : ""}</div></div>
  ${S.zatcaLegacy && !docs.some(({ d }) => ["CLEARED", "REPORTED", "PENDING", "HELD"].includes(d.zatca?.status)) ? `<div class="alert warn" style="margin-bottom:14px">${ic("info")}<div class="grow"><b>البيانات المحفوظة في هذا المتصفح من نسخة سابقة</b> — فكل فواتيرها «قبل الربط» ولا تظهر أمثلة الاعتماد والإبلاغ والتعليق. لرؤية الأمثلة حمّل بيانات العرض الجديدة (تُحذف العمليات التجريبية التي أجريتها في هذا المتصفح فقط).</div><button class="btn primary" data-act="reset">${ic("repeat")}تحميل بيانات العرض الجديدة</button></div>` : ""}
  ${late.length ? `<div class="alert danger" style="margin-bottom:14px">${ic("alert")}<div><b>${late.length} فاتورة مبسطة لم تُبلّغ منذ 20 ساعة أو أكثر</b> — المهلة النظامية 24 ساعة.</div></div>` : ""}
  <div class="grid g5">${kpi({ label: "معتمدة (ضريبية)", value: nf0.format(count("CLEARED")), icon: "checkc", color: "#047857" })}${kpi({ label: "مُبلّغ عنها (مبسطة)", value: nf0.format(count("REPORTED")), icon: "checkc", color: "#047857" })}${kpi({ label: "بانتظار الهيئة", value: nf0.format(count("PENDING")), icon: "clock", color: "#b45309" })}${kpi({ label: "معلّقة لبيانات ناقصة", value: nf0.format(count("HELD")), icon: "alert", color: "#d1495b" })}${kpi({ label: "قبل الربط", value: nf0.format(count("PRE")), icon: "file" })}</div>
  <div class="grid g3" style="margin-top:14px">
    <div class="card span2"><div class="card-h"><h3>المستندات المعلّقة</h3><span class="chip">${open.length}</span></div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>المستند</th><th>النوع</th><th>العميل</th><th>المبلغ</th><th>منذ</th><th>الحالة</th><th>السبب</th><th></th></tr></thead><tbody>${
      open
        .map(({ d, type }) => `<tr><td class="num"><a class="link" href="${type === "INV" ? "#/invoices/" + d.id : "#/print/cn/" + d.id}">${d.no}</a></td><td class="small">${type === "CN" ? "إشعار دائن" : d.form === "STANDARD" ? "ضريبية" : "مبسطة"}</td><td class="small">${esc(custName(d.customerId))}</td><td>${sar(d.total)}</td><td class="num small">${hrs(d) < 48 ? hrs(d) + " ساعة" : Math.floor(hrs(d) / 24) + " يوم"}</td><td>${zBadge(d.zatca)}</td><td class="xs">${esc(d.zatca.reason || "")}</td><td>${d.zatca.status === "HELD" ? `<a class="btn sm" href="#/customers/${d.customerId}">${ic("edit")}إكمال البيانات</a>` : `<button class="btn sm" data-act="zRetry" data-id="${d.id}" data-t="${type}">${ic("repeat")}إرسال</button>`}</td></tr>`)
        .join("") || `<tr><td colspan="8">${emptyBox("لا مستندات معلّقة — كل شيء معتمد أو مُبلّغ عنه", "checkc")}</td></tr>`
    }</tbody></table></div></div>
    <div class="card"><div class="card-h"><h3>جاهزية المؤسسة للربط</h3></div><div class="card-b col" style="gap:8px">
      ${check(false, "الرقم الضريبي الحقيقي", `المسجّل تجريبي ${COMPANY.vat}`)}
      ${check(!!sellerAddr, "العنوان الوطني الكامل للمؤسسة", sellerAddr ? "" : "رقم المبنى، الشارع، الحي، الرمز البريدي")}
      ${check(false, "تسجيل جهاز الإصدار لدى الهيئة", "يحتاج OTP من بوابة فاتورة")}
      ${check(true, "محرك الربط (3 TECH)", "اجتاز الاعتماد والإبلاغ في بيئة الهيئة التجريبية")}
      <div class="xs faint" style="margin-top:4px">البنود الحمراء تُستكمل من المؤسسة قبل التشغيل الفعلي.</div>
    </div></div>
    <div class="card span3"><div class="card-h"><h3>الإشعارات الدائنة</h3><span class="chip">${(S.creditNotes || []).length}</span></div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>الإشعار</th><th>التاريخ</th><th>الفاتورة الأصلية</th><th>العميل</th><th>المبلغ</th><th>السبب</th><th>الهيئة</th></tr></thead><tbody>${
      [...(S.creditNotes || [])]
        .sort((a, b) => b.at - a.at)
        .map((n) => `<tr class="click" data-go="/print/cn/${n.id}"><td class="num link">${n.no}</td><td class="num">${fmtDate(n.at)}</td><td class="num">${byId(S.invoices, n.invoiceId)?.no || "—"}</td><td class="small">${esc(custName(n.customerId))}</td><td>${sar(n.total)}</td><td class="small">${esc(n.reason)}</td><td>${zBadge(n.zatca)}</td></tr>`)
        .join("") || `<tr><td colspan="7">${emptyBox("لا إشعارات دائنة", "file")}</td></tr>`
    }</tbody></table></div></div>
  </div>`;
});

/* ─── طباعة الإشعار الدائن ─── */
route("/print/cn/:id", ["invoices", "invoices.own"], ({ id }) => {
  const n = (S.creditNotes || []).find((x) => x.id === id);
  if (!n) return emptyBox("غير موجود");
  const inv = byId(S.invoices, n.invoiceId);
  if (!canSeeInvoice(ME, inv)) throw new DomainError("خارج نطاق صلاحيتك");
  if (!canDeliver(n)) return printBlocked(n, "#/invoices/" + inv.id);
  const c = byId(S.customers, n.customerId);
  return printWrap(
    `<div class="print-sheet">${sheetHead(n.no, n.form === "STANDARD" ? "إشعار دائن — Credit Note" : "إشعار دائن مبسط — Simplified Credit Note")}
    <div class="ps-fields" style="grid-template-columns:1fr 1fr;margin-top:10px">
      <div>العميل: <b>${esc(c.name)}</b></div><div>التاريخ: <b class="num">${fmtDate(n.at)}</b> — <b class="num">${fmtHijri(n.at)}</b></div>
      <div>الفاتورة الأصلية: <b class="num">${inv.no}</b> بتاريخ <b class="num">${fmtDate(inv.at)}</b></div><div>المشروع: <b>${esc(projName(n.projectId))}</b></div>
      <div style="grid-column:1/-1">سبب الإشعار: <b>${esc(n.reason)}</b></div>
    </div>
    <div class="row" style="justify-content:flex-end;margin-top:10px"><table class="ps-table" style="width:340px"><tr><td>المبلغ الخاضع للضريبة</td><td class="num">${nf2.format(n.taxable / 100)}</td></tr><tr><td>ضريبة القيمة المضافة ${n.rate}%</td><td class="num">${nf2.format(n.vat / 100)}</td></tr><tr><th>إجمالي الإشعار</th><th class="num">${nf2.format(n.total / 100)} ر.س</th></tr></table></div>
    <div class="small" style="margin-top:8px">${tafqeet(n.total)}</div>
    <div class="xs" style="margin-top:6px;color:#64748b">حالة الهيئة: ${ZATCA_BADGE[n.zatca?.status]?.[0] || "قبل الربط"}</div>${tplStamp(n.at)}${sheetFoot()}</div>`,
    "#/invoices/" + inv.id,
  );
});

function printBlocked(doc, back) {
  return `<div class="content" style="max-width:760px">${pageHead("لا يمكن الطباعة بعد", doc.no, `<a class="btn" href="${back}">رجوع</a>`)}<div class="alert danger">${ic("ban")}<div><b>الفاتورة الضريبية لا تُطبع ولا تُرسل للعميل قبل اعتماد الهيئة.</b><br>الحالة الآن: ${ZATCA_BADGE[doc.zatca?.status]?.[0]}${doc.zatca?.reason ? " — " + esc(doc.zatca.reason) : ""}.${doc.zatca?.status === "HELD" ? ` <a class="link" href="#/customers/${doc.customerId}">أكمل بيانات العميل</a> فتُرسل تلقائيًا.` : ' <a class="link" href="#/zatca">صفحة الفوترة الإلكترونية</a>.'}</div></div></div>`;
}

/* ─── نافذة العنوان الوطني ─── */
function openAddressModal(cid) {
  const c = byId(S.customers, cid);
  UI.af = { c: c.id, city: c.city || "", ...(c.nationalAddress || {}) };
  openModal(
    "العنوان الوطني — " + esc(c.name),
    () => `<div class="form-grid">${ADDR_FIELDS.map(([k, l, h]) => `<div class="field"><label>${l}</label><input class="input" id="af-${k}" value="${esc(UI.af[k] || "")}" ${["building", "postal", "extra"].includes(k) ? 'inputmode="numeric"' : ""} data-act-input="afSet" data-k="${k}">${h ? `<span class="hint">${h}</span>` : ""}</div>`).join("")}<div class="field"><label>المدينة</label><input class="input" id="af-city" value="${esc(UI.af.city)}" data-act-input="afSet" data-k="city"></div></div><div class="hint" style="margin-top:8px">مطلوب للفاتورة الضريبية للمنشآت (شرط الهيئة). بعد الحفظ تُرسل فواتير العميل المعلّقة تلقائيًا. يُسجّل التعديل في التدقيق.</div>`,
    `<button class="btn primary" data-act="afSave" data-label="حفظ">${ic("check")}حفظ</button><button class="btn" data-act="closeModal">إلغاء</button>`,
  );
}

Object.assign(ACTIONS, {
  zRetryAll: (el) => runAction(el, () => zatcaRetryAll(), (n) => (S.settings.zatcaOffline ? "الهيئة غير متاحة (محاكاة) — ستُعاد المحاولة" : `أُرسل ${n} مستند`)),
  zRetry: (el) =>
    runAction(
      el,
      () => {
        const d = el.dataset.t === "CN" ? S.creditNotes.find((x) => x.id === el.dataset.id) : byId(S.invoices, el.dataset.id);
        zatcaSubmit(d);
        touch();
        return d;
      },
      (d) => (["CLEARED", "REPORTED"].includes(d.zatca.status) ? `${d.no}: ${ZATCA_BADGE[d.zatca.status][0]}` : `${d.no}: ${ZATCA_BADGE[d.zatca.status][0]}`),
    ),
  zLink: (el) => {
    const on = !!el.dataset.on;
    confirmDialog(on ? "تفعيل الربط مع الهيئة" : "إيقاف الربط مع الهيئة", on ? "من الآن تُرسل كل فاتورة وإشعار دائن للهيئة: الضريبية تُعتمد قبل تسليمها، والمبسطة تُبلّغ خلال 24 ساعة، وتتعلّق فواتير المنشآت الناقصة البيانات. ما صدر قبل التفعيل يبقى «قبل الربط» ولا يُرسل. يُسجّل القرار باسمك في سجل التدقيق." : "ستُحفظ المستندات الجديدة «جاهزة» ولا تُرسل للهيئة. استخدمه فقط بقرار من المؤسسة.", () => {
      const n = setZatcaLink(on, ME);
      closeModal();
      toast(on ? `تم تفعيل الربط — ${n} مستند صدر قبله بقي «قبل الربط»` : "تم إيقاف الربط");
      render();
    }, { danger: !on, yes: on ? "تفعيل الربط" : "إيقاف الربط" });
  },
  zOffline: () => {
    S.settings.zatcaOffline = !S.settings.zatcaOffline;
    audit(ME, "ZATCA_SIMULATION", "Settings", "zatca", null, { offline: S.settings.zatcaOffline });
    touch();
    toast(S.settings.zatcaOffline ? "محاكاة انقطاع الهيئة مفعّلة" : "عاد الاتصال بالهيئة (محاكاة) — اضغط «إرسال المعلّق الآن»");
    render();
  },
  editAddress: (el) => openAddressModal(el.dataset.c),
  afSet: (el) => (UI.af[el.dataset.k] = el.value),
  afSave: (el) =>
    runAction(
      el,
      () => {
        const r = updateNationalAddress(UI.af.c, UI.af, ME);
        closeModal();
        return r;
      },
      (r) => `تم حفظ العنوان الوطني${r.sent ? ` — أُرسلت ${r.sent} فاتورة معلّقة` : ""}`,
    ),
});

/** أمثلة حقيقية لكل حالة في بيانات العرض (تُستدعى في نهاية توليد البيانات، بلا مولد عشوائي حتى لا تتغير بقية البيانات):
 *  الربط بدأ قبل 30 يومًا فما قبله «قبل الربط»، إلغاءان حقيقيان بإشعار دائن، مبسطة متأخرة 21 ساعة، وضريبية بانتظار الهيئة. */
function zatcaSeedExamples(owner, now = Date.now()) {
  const liveFrom = now - 30 * DAY;
  const keepHeld = new Set();
  for (const i of [...S.invoices].sort((a, b) => b.at - a.at)) if (i.zatca?.status === "HELD" && !keepHeld.has(i.customerId)) keepHeld.add(i.customerId), (i.keep = true);
  for (const i of S.invoices) {
    if (i.at < liveFrom && !i.keep) i.zatca = { status: "PRE" };
    delete i.keep;
  }
  const testPids = new Set(S.products.filter((p) => p.testTag).map((p) => p.id));
  const candidates = S.sales
    .filter((s) => s.status === "CONFIRMED" && s.at >= liveFrom && !s.lines.some((l) => testPids.has(l.pid)))
    .map((s) => ({ s, inv: byId(S.invoices, s.invoiceId) }))
    .filter(({ inv }) => inv && invPaid(inv) === 0 && ["CLEARED", "REPORTED"].includes(inv.zatca?.status))
    .sort((a, b) => b.s.at - a.s.at);
  const std = candidates.find((x) => x.inv.form === "STANDARD");
  const smp = candidates.find((x) => x.inv.form === "SIMPLIFIED");
  if (std) cancelSale(std.s.id, "مرتجع كامل بطلب العميل", owner);
  let smpSale = smp?.s;
  if (!smpSale) {
    // لا يوجد بيع فرد غير مدفوع حديث: بيع صغير حقيقي لفرد ثم إلغاؤه (من صنف غير تجريبي متوفر)
    const c = S.customers.find((x) => x.type === "INDIVIDUAL" && S.projects.some((p) => p.customerId === x.id));
    const prod = S.products.find((x) => !x.testTag && bal(x.id, "w1").AVAILABLE >= 2);
    if (c && prod) smpSale = createSale({ customerId: c.id, projectId: S.projects.find((p) => p.customerId === c.id).id, wh: "w1", lines: [{ pid: prod.id, count: 2, price: prod.price || 5000 }], docDisc: 0, term: "CREDIT", idemKey: "seed-cn-smp" }, owner).sale;
  }
  if (smpSale) cancelSale(smpSale.id, "خطأ في الكمية — أُعيد البيع بفاتورة جديدة", owner);
  const live = S.invoices.filter((i) => i.status !== "CANCELLED").sort((a, b) => b.at - a.at);
  const lateSmp = live.find((i) => i.form === "SIMPLIFIED" && i.zatca?.status === "REPORTED");
  if (lateSmp) lateSmp.zatca = { status: "PENDING", queuedAt: now - 21 * 3600000, attempts: 9, reason: "تعذّر الاتصال بالهيئة — يُعاد الإرسال تلقائيًا", lastTry: now - 3600000 };
  const waitStd = live.find((i) => i.form === "STANDARD" && i.zatca?.status === "CLEARED");
  if (waitStd) waitStd.zatca = { status: "PENDING", queuedAt: now - 40 * 60000, attempts: 1, reason: "تعذّر الاتصال بالهيئة — يُعاد الإرسال تلقائيًا", lastTry: now - 40 * 60000 };
}
