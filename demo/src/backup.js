/* ═══════════ النسخ الاحتياطي والاستعادة (CR-005) — قاعدة الأعمال BR-045 ═══════════ */
"use strict";

const BACKUP_FORMAT = "barq-backup";

/* بصمة سلامة الملف (FNV-1a 32bit): تكشف أي تعديل أو تلف في الملف — ليست تشفيرًا */
function backupSum(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

const BACKUP_TABLES = ["customers", "projects", "products", "sales", "rentals", "invoices", "payments", "deposits", "expenses", "movements"];
const BACKUP_REQUIRED = ["settings", "users", "accounts", "warehouses", "seq", "audit", ...BACKUP_TABLES];

/** النسخة الكاملة: كل البيانات ما عدا كلمات المرور */
function backupPayload(at = Date.now()) {
  const data = JSON.parse(JSON.stringify(S));
  for (const u of data.users) delete u.password;
  const body = JSON.stringify(data);
  const counts = Object.fromEntries(BACKUP_TABLES.map((k) => [k, (data[k] || []).length]));
  return { format: BACKUP_FORMAT, version: data.version, createdAt: at, counts, sum: backupSum(body), data };
}
function backupFileText(at) {
  return JSON.stringify(backupPayload(at));
}

/** يتحقق من الملف قبل أي تغيير: الصيغة، الإصدار، البصمة، والجداول الأساسية */
function parseBackup(text) {
  let f;
  try {
    f = JSON.parse(text);
  } catch (e) {
    throw new DomainError("الملف ليس نسخة احتياطية صالحة (تالف أو بصيغة أخرى)");
  }
  if (!f || f.format !== BACKUP_FORMAT || !f.data) throw new DomainError("الملف ليس نسخة احتياطية من نظام سقالات البرق");
  if (![6, 7, 8].includes(f.version) || f.data.version !== f.version) throw new DomainError(`إصدار النسخة (${f.version}) لا يطابق إصدار النظام (8)`);
  if (backupSum(JSON.stringify(f.data)) !== f.sum) throw new DomainError("بصمة الملف لا تطابق محتواه — الملف معدّل أو تالف ولن يُستعاد");
  for (const k of BACKUP_REQUIRED) if (f.data[k] == null) throw new DomainError(`النسخة ناقصة: لا يوجد جدول ${k}`);
  if (!f.data.users.some((u) => u.role === "OWNER" && u.active)) throw new DomainError("النسخة لا تحتوي مالكًا نشطًا");
  return f;
}

/** الاستعادة: للمالك فقط، تستبدل البيانات كاملة، وتبقي كلمات المرور الحالية */
function restoreBackup(text, actor) {
  if (!actor || actor.role !== "OWNER") throw new DomainError("الاستعادة للمالك فقط");
  const f = parseBackup(text);
  const pw = Object.fromEntries(S.users.map((u) => [u.id, u.password]));
  const data = migrateState(f.data);
  for (const u of data.users) if (pw[u.id] !== undefined) u.password = pw[u.id];
  const auditBefore = S.audit;
  S = data;
  // سجل التدقيق لا يُفقد: يُدمج ما حدث بعد تاريخ النسخة مع سجل النسخة
  const seen = new Set(S.audit.map((a) => a.id));
  for (const a of auditBefore) if (!seen.has(a.id)) S.audit.push(a);
  VER++;
  audit(actor, "BACKUP_RESTORE", "Backup", String(f.createdAt), null, { createdAt: f.createdAt, counts: f.counts });
  touch();
  return f;
}

/* ─── ملف Excel مقروء للمحاسب: ورقة لكل جدول ─── */
const h2 = (x) => (x == null ? "" : Math.round(x) / 100);
const dt = (t) => (t ? isoDay(t) : "");
const stLabel = (s) => BADGES[s]?.[0] || s || "";
function backupSheets() {
  const whs = S.warehouses;
  return [
    { name: "العملاء", rows: [["الكود", "الاسم", "النوع", "الهوية/الإقامة", "السجل التجاري", "الرقم الضريبي", "الجوال", "المدينة", "الكفيل الغارم", "هوية الكفيل", "جوال الكفيل", "الرصيد المستحق"], ...S.customers.map((c) => [c.code, c.name, c.type === "COMPANY" ? "منشأة" : "فرد", c.nationalId || c.iqama || "", c.cr || "", c.vat || "", c.mobile, c.city || "", c.guarantor || "", c.guarantorId || "", c.guarantorMobile || "", h2(customerSummary(c.id).balance)])] },
    { name: "المشاريع", rows: [["الكود", "المشروع", "العميل", "الموقع"], ...S.projects.map((p) => [p.code, p.name, custName(p.customerId), p.location || ""])] },
    { name: "الأصناف والمخزون", rows: [["الرمز", "الصنف", "سعر البيع", "الإيجار الشهري", ...whs.map((w) => "متاح " + w.name), "مؤجر", "تالف"], ...S.products.map((p) => [p.sku, p.name, h2(p.price), h2(p.rentM), ...whs.map((w) => bal(p.id, w.id).AVAILABLE), whs.reduce((a, w) => a + bal(p.id, w.id).RENTED, 0), whs.reduce((a, w) => a + bal(p.id, w.id).DAMAGED, 0)])] },
    { name: "المبيعات", rows: [["الرقم", "التاريخ", "العميل", "المشروع", "البائع", "الدفع", "قبل الضريبة", "الضريبة", "الإجمالي", "الحالة"], ...S.sales.map((s) => [s.no, dt(s.at), custName(s.customerId), projName(s.projectId), userName(s.sellerId), TERM[s.term] || s.term, h2(s.taxable), h2(s.vat), h2(s.total), stLabel(s.status)])] },
    { name: "عقود الإيجار", rows: [["العقد", "التاريخ", "العميل", "المشروع", "الصنف", "المطلوب", "المسلّم", "المرتجع", "العهدة الحالية", "السعر", "الحالة"], ...S.rentals.flatMap((r) => r.lines.map((l) => [r.no, dt(r.at), custName(r.customerId), projName(r.projectId), l.name, l.qty, l.delivered, l.returned, l.delivered - l.returned, h2(l.rate), stLabel(r.status)]))] },
    { name: "الفواتير", rows: [["الرقم", "التاريخ", "الاستحقاق", "العميل", "المشروع", "قبل الضريبة", "الضريبة", "الإجمالي", "المدفوع", "المتبقي", "الحالة"], ...S.invoices.map((i) => [i.no, dt(i.at), dt(i.due), custName(i.customerId), projName(i.projectId), h2(i.taxable), h2(i.vat), h2(i.total), h2(invPaid(i)), h2(invRemaining(i)), stLabel(invStatus(i))])] },
    { name: "سندات القبض", rows: [["الرقم", "التاريخ", "العميل", "المبلغ", "الطريقة", "الحساب", "المرجع", "المندوب", "الفواتير"], ...S.payments.map((p) => [p.no, dt(p.at), custName(p.customerId), h2(p.amount), METHOD[p.method] || p.method, accName(p.accountId), p.ref || "", p.repName || "", p.allocations.map((a) => byId(S.invoices, a.invoiceId)?.no).join("، ")])] },
    { name: "المصروفات وسندات الصرف", rows: [["الرقم", "سند الصرف", "التاريخ", "النوع", "المستفيد", "المبلغ", "الحساب", "الطريقة", "رقم الشيك", "البيان", "الحالة"], ...S.expenses.map((e) => [e.no, e.pvNo || "", dt(e.at), e.cat, e.payee || "", h2(e.amount), accName(e.accountId), METHOD[e.method] || e.method || "", e.chequeNo || "", e.desc || "", stLabel(e.status)])] },
    { name: "التأمينات", rows: [["العقد", "العميل", "المبلغ", "الحالة", "التاريخ"], ...S.deposits.map((d) => [byId(S.rentals, d.rentalId)?.no || "", custName(byId(S.rentals, d.rentalId)?.customerId), h2(d.amount), ({ RECEIVED: "مستلم", REFUNDED: "مسترد للعميل", FORFEITED: "مصادر" })[d.kind] || d.kind || "", dt(d.at)])] },
    { name: "الصندوق والبنوك", rows: [["الحساب", "النوع", "الافتتاحي", "الرصيد الحالي"], ...S.accounts.map((a) => [a.name, a.type === "CASH" ? "صندوق" : "بنك", h2(a.opening), h2(accountBalance(a.id))])] },
  ];
}

const xmlEsc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
function colName(i) {
  let s = "";
  for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}
function sheetXml(rows) {
  const body = rows
    .map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
      const ref = colName(ci) + (ri + 1);
      const st = ri === 0 ? ' s="1"' : "";
      return typeof v === "number" && isFinite(v) ? `<c r="${ref}"${st}><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"${st}><is><t xml:space="preserve">${xmlEsc(v ?? "")}</t></is></c>`;
    }).join("")}</row>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0" rightToLeft="1"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols><col min="1" max="${Math.max(1, rows[0]?.length || 1)}" width="18" customWidth="1"/></cols><sheetData>${body}</sheetData></worksheet>`;
}
/** يبني ملف xlsx حقيقي يفتح في Excel مع ورقة لكل جدول */
function buildXlsx(sheets) {
  const enc = window.fflate.strToU8;
  const names = sheets.map((s) => s.name.replace(/[\[\]:*?\/\\]/g, " ").slice(0, 31));
  const files = {
    "[Content_Types].xml": enc(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`),
    "_rels/.rels": enc(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": enc(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView rightToLeft="1"/></bookViews><sheets>${names.map((n, i) => `<sheet name="${xmlEsc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": enc(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${names.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    "xl/styles.xml": enc(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF14266B"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf fontId="0" fillId="0" borderId="0"/><xf fontId="1" fillId="2" borderId="0" applyFont="1" applyFill="1"/></cellXfs></styleSheet>`),
  };
  sheets.forEach((s, i) => (files[`xl/worksheets/sheet${i + 1}.xml`] = enc(sheetXml(s.rows))));
  return window.fflate.zipSync(files, { level: 6 });
}

function saveBlob(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const backupStamp = () => new Date(Date.now() + RIYADH).toISOString().slice(0, 16).replace("T", "-").replace(":", "");

/* ─── الصفحة ─── */
route("/backup", ["*"], () => {
  const hist = S.audit.filter((a) => a.action.startsWith("BACKUP_")).sort((a, b) => b.at - a.at).slice(0, 15);
  const counts = BACKUP_TABLES.filter((k) => k !== "movements").map((k) => [k, S[k].length]);
  const LABEL = { customers: "عميل", projects: "مشروع", products: "صنف", sales: "بيع", rentals: "عقد إيجار", invoices: "فاتورة", payments: "سند قبض", deposits: "تأمين", expenses: "مصروف" };
  const ACT = { BACKUP_EXCEL: "تنزيل Excel", BACKUP_FULL: "نسخة كاملة", BACKUP_RESTORE: "استعادة" };
  return `${pageHead("النسخ الاحتياطي", "نزّل نسخة من بيانات المؤسسة متى شئت، واحفظها في مكان آمن")}
  <div class="alert" style="margin-bottom:14px">${ic("shield")}<div>في النظام الفعلي تُؤخذ <b>نسخة تلقائية يوميًا</b> على خادم منفصل. هذه الأزرار نسخة إضافية بيدك. الملفات فيها بيانات العملاء الشخصية، فلا ترسلها لأحد.</div></div>
  <div class="grid g3">
    <div class="card card-b col" style="gap:10px"><b>${ic("file")} نسخة Excel للقراءة</b><div class="small muted">ملف واحد فيه ورقة لكل جدول: العملاء، المشاريع، المخزون، المبيعات، العقود والعهد، الفواتير، السندات، المصروفات، التأمينات، والحسابات. يفتحه المحاسب ويطبعه.</div><button class="btn primary" data-act="bkExcel">${ic("download")}تنزيل Excel</button></div>
    <div class="card card-b col" style="gap:10px"><b>${ic("layers")} نسخة كاملة للاستعادة</b><div class="small muted">كل بيانات النظام في ملف واحد مع بصمة سلامة. يُستعاد منه النظام كما كان بالضبط. لا يحتوي كلمات المرور.</div><button class="btn primary" data-act="bkFull">${ic("download")}تنزيل النسخة الكاملة</button></div>
    <div class="card card-b col" style="gap:10px"><b>${ic("repeat")} استعادة من نسخة</b><div class="small muted">تستبدل كل البيانات الحالية بالنسخة المختارة. قبلها تُنزَّل تلقائيًا نسخة من البيانات الحالية احتياطًا.</div><label class="btn danger" style="justify-content:center">${ic("upload")}اختيار ملف النسخة<input type="file" accept=".json,application/json" id="bk-file" data-act-change="bkPick" hidden></label></div>
  </div>
  <div class="grid g2" style="margin-top:14px">
    <div class="card"><div class="card-h"><h3>محتوى النسخة الآن</h3></div><div class="card-b col" style="gap:6px">${counts.map(([k, n]) => `<div class="row between small"><span class="muted">${LABEL[k]}</span><b class="num">${n.toLocaleString("en-US")}</b></div>`).join("")}</div></div>
    <div class="card"><div class="card-h"><h3>سجل النسخ</h3></div>${hist.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>الوقت</th><th>العملية</th><th>المستخدم</th></tr></thead><tbody>${hist.map((a) => `<tr><td class="num">${fmtDT(a.at)}</td><td>${ACT[a.action] || a.action}</td><td>${esc(userName(a.userId))}</td></tr>`).join("")}</tbody></table></div>` : emptyBox("لم تُنزَّل أي نسخة بعد", "history")}</div>
  </div>`;
});
ACTIONS.bkExcel = () => {
  saveBlob(new Blob([buildXlsx(backupSheets())], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `سقالات-البرق-بيانات-${backupStamp()}.xlsx`);
  audit(ME, "BACKUP_EXCEL", "Backup", "xlsx");
  touch();
  toast("تم تنزيل ملف Excel");
  render();
};
ACTIONS.bkFull = () => {
  saveBlob(new Blob([backupFileText()], { type: "application/json" }), `سقالات-البرق-نسخة-كاملة-${backupStamp()}.json`);
  audit(ME, "BACKUP_FULL", "Backup", "json");
  touch();
  toast("تم تنزيل النسخة الكاملة — احفظها في مكان آمن");
  render();
};
ACTIONS.bkPick = async (el) => {
  const file = el.files && el.files[0];
  el.value = "";
  if (!file) return;
  let f;
  try {
    const text = await file.text();
    f = parseBackup(text);
    f._text = text;
  } catch (e) {
    return toast(e.message, "err");
  }
  const n = f.counts || {};
  confirmDialog(
    "استعادة النسخة الاحتياطية",
    `نسخة بتاريخ <b class="num">${fmtDT(f.createdAt)}</b> فيها ${n.customers ?? 0} عميل و${n.invoices ?? 0} فاتورة و${n.payments ?? 0} سند قبض.<br>ستُستبدل كل البيانات الحالية بها. تُنزَّل أولًا نسخة من البيانات الحالية احتياطًا.`,
    () => {
      saveBlob(new Blob([backupFileText()], { type: "application/json" }), `سقالات-البرق-قبل-الاستعادة-${backupStamp()}.json`);
      try {
        restoreBackup(f._text, ME);
      } catch (e) {
        return toast(e.message, "err");
      }
      toast("تمت الاستعادة بنجاح");
      render();
    },
    { yes: "استعادة" },
  );
};
