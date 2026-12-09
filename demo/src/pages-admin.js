/* ═══════════ المخزون، المناديب، المستخدمون، الإعدادات، التدقيق، الملف الشخصي ═══════════ */
"use strict";

/** رصيد كل صنف كما كان في نهاية يوم معيّن (BR-052): يُعاد بناؤه من دفتر الحركات حتى ذلك اليوم.
    wh اختياري لمستودع واحد. داخل = متاح + محجوز + صيانة + تالف (في المستودع)، بره = مؤجر عند العملاء. */
function balancesAsOf(until, wh) {
  return cached(`bao-${until}-${wh || ""}`, () => {
    const m = {};
    for (const mv of S.movements) {
      if (mv.at >= until || (wh && mv.wh !== wh)) continue;
      const b = (m[mv.pid] ||= { AVAILABLE: 0, RESERVED: 0, RENTED: 0, DAMAGED: 0, LOST: 0, MAINTENANCE: 0, SOLD: 0 });
      if (mv.from) b[mv.from] -= mv.qty;
      if (mv.to) b[mv.to] += mv.qty;
      if (mv.type === "SALE_OUT") b.SOLD += mv.qty;
      if (mv.type === "SALE_RETURN") b.SOLD -= mv.qty;
    }
    return m;
  });
}
const EMPTY_BAL = { AVAILABLE: 0, RESERVED: 0, RENTED: 0, DAMAGED: 0, LOST: 0, MAINTENANCE: 0, SOLD: 0 };
const insideOf = (b) => b.AVAILABLE + b.RESERVED + b.MAINTENANCE + b.DAMAGED;

route("/inventory", ["inventory"], (_, query) => {
  const u = ME;
  const seller = u.role === "SELLER";
  // العدد الكلي والمؤجر وعرض «كما في تاريخ» للمالك والمالية فقط (قرار خالد 2026-11-29)
  const full = can(u, "stock.report");
  const asOf = full && /^\d{4}-\d{2}-\d{2}$/.test(query.d || "") ? query.d : "";
  const wh = full && S.warehouses.some((w) => w.id === query.w) ? query.w : "";
  const until = asOf ? parseDay(asOf) + DAY : Infinity;
  const hist = asOf || wh ? balancesAsOf(until, wh) : null;
  let rows = S.products.map((p) => {
    const b = hist ? { ...EMPTY_BAL, ...(hist[p.id] || {}) } : balAll(p.id);
    const inside = insideOf(b),
      outside = b.RENTED;
    return { p, b, inside, outside, total: inside + outside, meters: p.len ? (inside + outside) * p.len : null };
  });
  if (query.f === "low") rows = rows.filter((r) => r.b.AVAILABLE <= r.p.min);
  if (query.f === "damaged") rows = rows.filter((r) => r.b.DAMAGED + r.b.LOST > 0);
  if (query.f === "maint") rows = rows.filter((r) => r.b.MAINTENANCE > 0);
  const stCls = (r) => (r.b.AVAILABLE === 0 ? "b-red" : r.b.AVAILABLE <= r.p.min ? "b-amber" : "b-green");
  const stLbl = (r) => (r.b.AVAILABLE === 0 ? "نفد" : r.b.AVAILABLE <= r.p.min ? "منخفض" : "متوفر");
  const low = S.products.filter((p) => balAll(p.id).AVAILABLE <= p.min);
  const T = rows.reduce((t, r) => ((t.in += r.inside), (t.out += r.outside), (t.lost += r.b.LOST), t), { in: 0, out: 0, lost: 0 });
  const util = T.in + T.out ? Math.round((T.out / (T.in + T.out)) * 1000) / 10 : 0;
  const today = isoDay(Date.now());
  const qs = (o) => { const x = new URLSearchParams({ ...(asOf ? { d: asOf } : {}), ...(wh ? { w: wh } : {}), ...(query.f ? { f: query.f } : {}), ...o }); for (const [k, v] of [...x]) if (!v) x.delete(k); const s = x.toString(); return "/inventory" + (s ? "?" + s : ""); };
  UI.invQs = qs;
  const dateBar = `<div class="row" style="gap:8px;flex-wrap:nowrap"><span class="muted small" style="white-space:nowrap">كما في تاريخ</span><input type="date" class="input" style="width:160px" id="inv-date" value="${asOf || today}" max="${today}" data-act-change="invDate" aria-label="الرصيد كما في تاريخ"><select class="select" style="width:170px" data-act-change="invWh" aria-label="المستودع"><option value="">كل المستودعات</option>${S.warehouses.map((w) => `<option value="${w.id}" ${w.id === wh ? "selected" : ""}>${esc(w.name)}</option>`).join("")}</select>${asOf ? `<a class="btn sm" href="#${qs({ d: "" })}">اليوم</a>` : ""}</div>`;
  return `${pageHead("المخزون", `${seller ? "المتاح للبيع والتأجير" : asOf ? `الرصيد كما كان في نهاية يوم <b class="num">${fmtDate(parseDay(asOf))}</b> — من دفتر الحركات` : "الرصيد لكل حالة — مشتق من دفتر الحركات ويطابقه دائمًا"}${query.f ? ' · <a class="link" href="#/inventory">إزالة الفلتر</a>' : ""}`, `${full ? dateBar : ""}${u.role === "OWNER" && !asOf ? `<button class="btn" data-act="adjust">${ic("edit")}تسوية مخزون</button><button class="btn primary" data-act="productForm">${ic("plus")}صنف جديد</button>` : ""}`)}
  ${full ? `<div class="grid g4" style="margin-bottom:14px">
    <div class="card card-b"><div class="small muted">العدد الكلي عندي</div><div class="bold" style="font-size:22px">${int(T.in + T.out)}</div><div class="xs muted">في المستودع + المؤجر${T.lost ? ` · غير شامل ${int(T.lost)} مفقود` : ""}</div></div>
    <div class="card card-b"><div class="small muted">المؤجر عند العملاء</div><div class="bold" style="font-size:22px;color:var(--blue)">${int(T.out)}</div><div class="xs muted"><a class="link" href="#/inventory/custody${asOf ? "?d=" + asOf : ""}">حسب العميل والمشروع</a></div></div>
    <div class="card card-b"><div class="small muted">في المستودع</div><div class="bold" style="font-size:22px">${int(T.in)}</div><div class="xs muted">متاح + محجوز + صيانة + تالف</div></div>
    <div class="card card-b"><div class="small muted">نسبة التأجير</div><div class="bold" style="font-size:22px">${util}%</div><div class="xs muted">من الإجمالي عند العملاء</div></div>
  </div>` : ""}
  ${low.length && !seller && !asOf ? `<div class="alert warn" style="margin-bottom:14px">${ic("alert")}<div><b>تنبيه مخزون منخفض:</b> ${low.slice(0, 6).map((p) => esc(p.name)).join("، ")}${low.length > 6 ? ` و${low.length - 6} أخرى` : ""} — <a class="link" href="#/inventory?f=low">عرضها</a></div></div>` : ""}
  ${table(
    "inventory",
    [
      { key: "sku", label: "الكود", text: (r) => r.p.sku, render: (r) => `<span class="num">${r.p.sku}</span>` },
      { key: "name", label: "الصنف", text: (r) => r.p.name, render: (r) => `<a class="link" href="#/inventory/${r.p.id}">${esc(r.p.name)}</a>` },
      { key: "cat", label: "الفئة", text: (r) => byId(S.categories, r.p.cat).name },
      { key: "tot", label: "العدد الكلي عندي", value: (r) => r.total, render: (r) => `<b>${int(r.total)}</b>` },
      { key: "out", label: "المؤجر", value: (r) => r.outside, render: (r) => `<b style="color:var(--blue)">${int(r.outside)}</b>` },
      { key: "in", label: "في المستودع", value: (r) => r.inside, render: (r) => `<b>${int(r.inside)}</b>` },
      { key: "mtr", label: "الإجمالي بالمتر", value: (r) => r.meters || 0, render: (r) => (r.meters ? `<span class="num">${nf2.format(r.meters)}</span>` : "—") },
      { key: "av", label: "المتاح", value: (r) => r.b.AVAILABLE, render: (r) => `<b>${int(r.b.AVAILABLE)}</b>` },
      { key: "res", label: "المحجوز", value: (r) => r.b.RESERVED, render: (r) => int(r.b.RESERVED) },
      { key: "rent", label: "المؤجر", value: (r) => r.b.RENTED, render: (r) => `<span style="color:var(--blue)">${int(r.b.RENTED)}</span>` },
      { key: "sold", label: "المباع", value: (r) => r.b.SOLD, render: (r) => int(r.b.SOLD) },
      { key: "dmg", label: "التالف", value: (r) => r.b.DAMAGED, render: (r) => (r.b.DAMAGED ? `<span style="color:var(--red)">${int(r.b.DAMAGED)}</span>` : "—") },
      { key: "lost", label: "المفقود", value: (r) => r.b.LOST, render: (r) => (r.b.LOST ? `<span style="color:var(--red)">${int(r.b.LOST)}</span>` : "—") },
      { key: "mnt", label: "تحت الصيانة", value: (r) => r.b.MAINTENANCE, render: (r) => (r.b.MAINTENANCE ? `<span style="color:var(--amber)">${int(r.b.MAINTENANCE)}</span>` : "—") },
      { key: "min", label: "الحد الأدنى", value: (r) => r.p.min, render: (r) => int(r.p.min) },
      { key: "price", label: "سعر البيع", value: (r) => r.p.price, render: (r) => money(r.p.price) + (r.p.pricing === "METER" ? " /م" : "") },
      { key: "rd", label: "إيجار يومي/شهري", value: (r) => r.p.rentD, render: (r) => `${money(r.p.rentD)} / ${money(r.p.rentM)}` },
      { key: "st", label: "الحالة", text: stLbl, render: (r) => `<span class="badge ${stCls(r)}">${stLbl(r)}</span>` },
    ].filter((c) => full || !["tot", "out", "in", "mtr"].includes(c.key)),
    rows,
    { sort: full ? "tot" : "av", dir: full ? "desc" : "asc", size: 15, rowLink: (r) => "/inventory/" + r.p.id, hidden: seller ? ["dmg", "lost", "mnt", "sold", "min"] : full ? ["rd", "price", "min", "rent"] : ["rd"], filters: [{ key: "cat", label: "الفئة", options: S.categories.map((c) => [c.id, c.name]), match: (r, v) => r.p.cat === v }, { key: "st", label: "الحالة", options: [["متوفر", "متوفر"], ["منخفض", "منخفض"], ["نفد", "نفد"]], match: (r, v) => stLbl(r) === v }], footer: (c, data) => (["av", "res", "rent", "sold", "dmg", "lost", "mnt"].includes(c.key) ? int(data.reduce((a, r) => a + r.b[{ av: "AVAILABLE", res: "RESERVED", rent: "RENTED", sold: "SOLD", dmg: "DAMAGED", lost: "LOST", mnt: "MAINTENANCE" }[c.key]], 0)) : c.key === "in" ? int(data.reduce((a, r) => a + r.inside, 0)) : c.key === "out" ? int(data.reduce((a, r) => a + r.outside, 0)) : c.key === "tot" ? int(data.reduce((a, r) => a + r.total, 0)) : c.key === "mtr" ? nf2.format(data.reduce((a, r) => a + (r.meters || 0), 0)) : c.key === "sku" ? "الإجمالي" : "") },
  )}`;
});
ACTIONS.invDate = (el) => go(UI.invQs({ d: el.value && el.value < isoDay(Date.now()) ? el.value : "" }));
ACTIONS.invWh = (el) => go(UI.invQs({ w: el.value }));

/* ─── بره عند العملاء: العهدة حسب العميل والمشروع كما في تاريخ ─── */
route("/inventory/custody", ["stock.report"], (_, query) => {
  const asOf = /^\d{4}-\d{2}-\d{2}$/.test(query.d || "") ? query.d : "";
  const until = asOf ? parseDay(asOf) + DAY : Infinity;
  const m = {};
  for (const mv of S.movements) {
    if (mv.at >= until || !mv.rentalId || (mv.to !== "RENTED" && mv.from !== "RENTED")) continue;
    const k = mv.rentalId + "|" + mv.pid;
    m[k] = (m[k] || 0) + (mv.to === "RENTED" ? mv.qty : 0) - (mv.from === "RENTED" ? mv.qty : 0);
  }
  const rows = Object.entries(m).filter(([, q]) => q > 0).map(([k, q]) => { const [rid, pid] = k.split("|"); const r = byId(S.rentals, rid); return { r, p: byId(S.products, pid), q }; }).filter((x) => x.r);
  const total = rows.reduce((s, x) => s + x.q, 0);
  return `${pageHead("المعدات عند العملاء", `${asOf ? `كما في نهاية يوم <b class="num">${fmtDate(parseDay(asOf))}</b>` : "الآن"} — ${int(total)} قطعة`, `<input type="date" class="input" value="${asOf || isoDay(Date.now())}" max="${isoDay(Date.now())}" data-act-change="custDate" aria-label="كما في تاريخ">`, `<a href="#/inventory">المخزون</a>`)}
  ${table("custody-asof", [
    { key: "c", label: "العميل", text: (x) => custName(x.r.customerId), render: (x) => `<a class="link" href="#/customers/${x.r.customerId}">${esc(custName(x.r.customerId))}</a>${blMark(x.r.customerId)}` },
    { key: "pj", label: "المشروع", text: (x) => projName(x.r.projectId) },
    { key: "r", label: "العقد", text: (x) => x.r.no, render: (x) => `<a class="link num" href="#/rentals/${x.r.id}">${x.r.no}</a>` },
    { key: "p", label: "الصنف", text: (x) => x.p.name },
    { key: "q", label: "الكمية", value: (x) => x.q, render: (x) => `<b>${int(x.q)}</b>` },
    { key: "m", label: "بالمتر", value: (x) => (x.p.len ? x.q * x.p.len : 0), render: (x) => (x.p.len ? `<span class="num">${nf2.format(x.q * x.p.len)}</span>` : "—") },
  ], rows, { sort: "q", size: 20, footer: (c, data) => (c.key === "q" ? int(data.reduce((a, x) => a + x.q, 0)) : c.key === "c" ? "الإجمالي" : "") })}`;
});
ACTIONS.custDate = (el) => go("/inventory/custody" + (el.value && el.value < isoDay(Date.now()) ? "?d=" + el.value : ""));

const MV_LABEL = { OPENING: "رصيد افتتاحي", PURCHASE_IN: "شراء", SALE_OUT: "بيع", RESERVE: "حجز لعقد", UNRESERVE: "فك حجز", RENTAL_OUT: "تسليم إيجار", RENTAL_RETURN: "مرتجع إيجار", STATE_CHANGE: "تغيير حالة", ADJUSTMENT: "تسوية", SALE_RETURN: "إلغاء بيع (إرجاع للمخزون)", TRANSFER: "تحويل بين المستودعات" };
route("/inventory/:id", ["inventory"], ({ id }, query) => {
  const p = byId(S.products, id);
  if (!p) return emptyBox("الصنف غير موجود");
  let mvs = S.movements.filter((m) => m.pid === id);
  if (query.customer) mvs = mvs.filter((m) => m.customerId === query.customer && (!query.project || m.projectId === query.project));
  const docLinkOf = (m) => (m.saleId ? `<a class="link num" href="#/sales/${m.saleId}">${byId(S.sales, m.saleId)?.no}</a>` : m.rentalId ? `<a class="link num" href="#/rentals/${m.rentalId}">${byId(S.rentals, m.rentalId)?.no}</a>` : "—");
  const noteOf = (m) => (m.dnId ? `<a class="link num" href="#/print/dn/${m.dnId}">${byId(S.deliveries, m.dnId)?.no}</a>` : m.rnId ? `<a class="link num" href="#/print/rn/${m.rnId}">${byId(S.returns, m.rnId)?.no}</a>` : "");
  return `${pageHead(esc(p.name), `<span class="num">${p.sku}</span> · ${esc(byId(S.categories, p.cat).name)} · ${p.len ? "الطول " + p.len + " م · " : ""}${p.pricing === "METER" ? "يُسعّر بالمتر" : "يُسعّر بالقطعة"}${query.customer ? ` · <b>حركات ${esc(custName(query.customer))}${query.project ? " / " + esc(projName(query.project)) : ""} فقط</b> <a class="link" href="#/inventory/${id}">عرض الكل</a>` : ""}`, ME.role === "OWNER" ? `<button class="btn" data-act="productForm" data-p="${p.id}">${ic("edit")}تعديل الصنف والسعر</button>` : "", `<a href="#/inventory">المخزون</a> / ${esc(p.name)}`)}
  <div class="grid g4">${S.warehouses.map((w) => { const b = bal(p.id, w.id); return `<div class="card card-b"><b>${esc(w.name)}</b><div class="grid g3" style="margin-top:8px;gap:8px">${["AVAILABLE", "RESERVED", "RENTED", "MAINTENANCE", "DAMAGED", "LOST"].map((k) => `<div><div class="xs muted">${STATE_LABEL[k]}</div><b class="num">${nf0.format(b[k])}</b></div>`).join("")}</div></div>`; }).join("")}
  <div class="card card-b"><b>الأسعار الحالية</b><div class="col small" style="gap:3px;margin-top:8px"><div class="row between"><span class="muted">بيع</span><b>${money(p.price)}</b></div><div class="row between"><span class="muted">تكلفة</span><b>${money(p.cost)}</b></div><div class="row between"><span class="muted">إيجار يومي/أسبوعي/شهري</span><b>${money(p.rentD)} / ${money(p.rentW)} / ${money(p.rentM)}</b></div><div class="xs faint">تعديل السعر لا يغيّر أسعار الفواتير السابقة</div></div></div></div>
  <div class="section-title">بطاقة الصنف — الحركات</div>
  ${table("mv-" + id + (query.customer || ""), [
    { key: "at", label: "التاريخ", value: (m) => m.at, render: (m) => `<span class="num">${fmtDT(m.at)}</span>` },
    { key: "type", label: "الحركة", text: (m) => MV_LABEL[m.type] },
    { key: "q", label: "الكمية", value: (m) => m.qty, render: (m) => `<b class="num">${m.qty}</b>` },
    { key: "fromto", label: "من ← إلى", text: (m) => (m.type === "TRANSFER" ? (m.from ? `${STATE_LABEL[m.from]} ← تحويل ${m.trNo}` : `تحويل ${m.trNo} ← ${STATE_LABEL[m.to]}`) : `${m.from ? STATE_LABEL[m.from] : "خارج"} ← ${m.to ? STATE_LABEL[m.to] : "العميل (مباع)"}`) },
    { key: "wh", label: "المستودع", text: (m) => whName(m.wh) },
    { key: "c", label: "العميل / المشروع", text: (m) => (m.customerId ? custName(m.customerId) + " / " + projName(m.projectId) : "—") },
    { key: "doc", label: "المستند", search: false, text: () => "", render: docLinkOf },
    { key: "note", label: "السند", search: false, text: () => "", render: noteOf },
    { key: "by", label: "الموظف", text: (m) => userName(m.by) },
    { key: "r", label: "السبب", text: (m) => m.reason || (m.cond ? COND_LABEL[m.cond] : "") },
  ], mvs, { sort: "at" })}`;
});
ACTIONS.productForm = (el) => {
  const p = el.dataset.p ? byId(S.products, el.dataset.p) : null;
  UI.prf = p ? { ...p } : { name: "", family: "", cat: "c1", len: "", pricing: "PIECE", price: 0, cost: 0, rentD: 0, rentW: 0, rentM: 0, min: 0 };
  UI.prf._id = p?.id;
  const mf = (k, label) => `<div class="field"><label>${label}</label><input class="input" id="prf-${k}" value="${UI.prf[k] ? (UI.prf[k] / 100).toFixed(2) : ""}" data-act-input="prfMoney" data-k="${k}"></div>`;
  openModal(p ? "تعديل الصنف — " + esc(p.name) : "صنف جديد", `<div class="form-grid"><div class="field"><label>الاسم *</label><input class="input" id="prf-name" value="${esc(UI.prf.name)}" data-act-input="prfSet" data-k="name"></div><div class="field"><label>العائلة</label><input class="input" id="prf-fam" value="${esc(UI.prf.family)}" data-act-input="prfSet" data-k="family" placeholder="قائم، مرابيع…"></div><div class="field"><label>الفئة</label><select class="select" data-act-change="prfCat">${S.categories.map((c) => `<option value="${c.id}" ${UI.prf.cat === c.id ? "selected" : ""}>${c.name}</option>`).join("")}</select></div><div class="field"><label>الطول (م)</label><input class="input" id="prf-len" value="${UI.prf.len || ""}" data-act-input="prfSet" data-k="len"></div>${mf("price", "سعر البيع")}${mf("cost", "تكلفة الشراء")}${mf("rentD", "إيجار يومي")}${mf("rentW", "إيجار أسبوعي")}${mf("rentM", "إيجار شهري")}<div class="field"><label>الحد الأدنى</label><input class="input" id="prf-min" value="${UI.prf.min}" data-act-input="prfSet" data-k="min"></div></div><div class="alert info" style="margin-top:10px">${ic("info")}<div>صلاحية إضافة/تعديل الأصناف مستقلة عن صلاحية البيع. كود SKU يُولّد فريدًا. الصنف الجديد يبدأ برصيد صفر حتى يُسجَّل له رصيد.</div></div>`, `<button class="btn primary" data-act="prfSave" data-label="حفظ">حفظ</button>`, "wide");
};
ACTIONS.prfSet = (el) => (UI.prf[el.dataset.k] = el.value);
ACTIONS.prfMoney = (el) => (UI.prf[el.dataset.k] = parseMoney(el.value));
ACTIONS.prfCat = (el) => (UI.prf.cat = el.value);
ACTIONS.prfSave = (el) =>
  runAction(el, () => {
    const f = UI.prf;
    if (!f.name.trim()) throw new DomainError("اسم الصنف مطلوب");
    if (f._id) {
      const p = byId(S.products, f._id);
      const before = { price: p.price, rentD: p.rentD, rentM: p.rentM };
      Object.assign(p, { name: f.name, family: f.family || f.name, cat: f.cat, len: f.len ? +f.len : null, price: f.price, cost: f.cost, rentD: f.rentD, rentW: f.rentW, rentM: f.rentM, min: +f.min || 0 });
      audit(ME, "PRODUCT_UPDATE", "Product", p.id, before, { price: p.price, rentD: p.rentD, rentM: p.rentM });
    } else {
      const n = S.products.length + 1;
      const p = { id: uid("p"), sku: `BRQ-${String(n).padStart(3, "0")}`, family: f.family || f.name, cat: f.cat, len: f.len ? +f.len : null, name: f.name, unit: "قطعة", pricing: "PIECE", price: f.price, cost: f.cost, rentD: f.rentD, rentW: f.rentW, rentM: f.rentM, min: +f.min || 0, status: "ACTIVE" };
      S.products.push(p);
      audit(ME, "PRODUCT_CREATE", "Product", p.id, null, { sku: p.sku, name: p.name });
    }
    touch();
    closeModal();
  }, "تم حفظ الصنف");
ACTIONS.adjust = () => {
  UI.adj = { pid: S.products[0].id, wh: "w1", qty: 0, from: "AVAILABLE", to: "", reason: "" };
  openModal("تسوية مخزون", () => `<div class="form-grid"><div class="field"><label>الصنف</label><select class="select" data-act-change="adjSet" data-k="pid">${S.products.map((p) => `<option value="${p.id}" ${UI.adj.pid === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></div><div class="field"><label>المستودع</label><select class="select" data-act-change="adjSet" data-k="wh">${S.warehouses.map((w) => `<option value="${w.id}">${esc(w.name)}</option>`).join("")}</select></div><div class="field"><label>من حالة</label><select class="select" data-act-change="adjSet" data-k="from"><option value="">خارج (زيادة رصيد)</option>${STATES.filter((s) => s !== "RENTED" && s !== "RESERVED").map((s) => `<option value="${s}" ${UI.adj.from === s ? "selected" : ""}>${STATE_LABEL[s]} (${bal(UI.adj.pid, UI.adj.wh)[s]})</option>`).join("")}</select></div><div class="field"><label>إلى حالة</label><select class="select" data-act-change="adjSet" data-k="to"><option value="">خارج (نقص/شطب)</option>${STATES.filter((s) => s !== "RENTED" && s !== "RESERVED").map((s) => `<option value="${s}" ${UI.adj.to === s ? "selected" : ""}>${STATE_LABEL[s]}</option>`).join("")}</select></div><div class="field"><label>الكمية</label><input class="input" id="adj-q" data-act-input="adjSet" data-k="qty"></div><div class="field"><label>السبب *</label><input class="input" id="adj-r" data-act-input="adjSet" data-k="reason"></div></div>`, `<button class="btn primary" data-act="adjConfirm">متابعة</button>`);
};
ACTIONS.adjSet = (el) => {
  UI.adj[el.dataset.k] = el.value;
  if (el.tagName === "SELECT") rerenderModal();
};
ACTIONS.adjConfirm = () => {
  const a = UI.adj;
  const q = parseInt(toLatin(a.qty), 10);
  try {
    if (!(q > 0)) throw new DomainError("الكمية غير صالحة");
    if (!a.reason.trim()) throw new DomainError("السبب مطلوب");
    if (a.from === a.to) throw new DomainError("اختر حالتين مختلفتين");
    if (a.from && bal(a.pid, a.wh)[a.from] < q) throw new DomainError("الكمية أكبر من الرصيد — لا يُسمح بمخزون سالب");
  } catch (e) {
    return toast(e.message, "err");
  }
  confirmDialog("تأكيد تسوية المخزون", `سيتم نقل ${q} من «${a.from ? STATE_LABEL[a.from] : "خارج"}» إلى «${a.to ? STATE_LABEL[a.to] : "خارج"}» للصنف ${esc(prodName(a.pid))}. تُسجّل الحركة في الدفتر والتدقيق ولا تُحذف.`, () => {
    move({ type: a.from && a.to ? "STATE_CHANGE" : "ADJUSTMENT", pid: a.pid, wh: a.wh, qty: q, from: a.from || null, to: a.to || null, at: Date.now(), by: ME.id, reason: a.reason });
    audit(ME, "INVENTORY_ADJUST", "Product", a.pid, null, { qty: q, from: a.from, to: a.to, reason: a.reason });
    touch();
    toast("تمت تسوية المخزون");
    render();
  });
};

/* ─── المناديب والمتابعة ─── */
/** إجماليات المندوب (CR-016 — طلب العميل 2026-12-08): البيع والإيجار كلٌّ في تصنيف، والآجل = المتبقي على فواتيرهم */
function repStats(repId) {
  const sum = (invs) => ({ total: invs.reduce((a, i) => a + i.total, 0), paid: invs.reduce((a, i) => a + invPaid(i), 0), rem: invs.reduce((a, i) => a + invRemaining(i), 0), n: invs.length });
  const live = (i) => i && i.status !== "CANCELLED";
  const sales = S.sales.filter((x) => x.repId === repId && x.status === "CONFIRMED");
  const rentals = S.rentals.filter((x) => x.repId === repId && x.status !== "CANCELLED");
  const rIds = new Set(rentals.map((x) => x.id));
  return {
    sale: { ...sum(sales.map((x) => byId(S.invoices, x.invoiceId)).filter(live)), docs: sales.length },
    rent: { ...sum(S.invoices.filter((i) => live(i) && rIds.has(i.refId))), docs: rentals.length, active: rentals.filter((x) => ["ACTIVE", "PARTIALLY_RETURNED", "RESERVED"].includes(rentalStatusCalc(x))).length },
  };
}
const repBlock = (title, color, x, sub) => `<div class="rep-blk" style="--c:${color}"><div class="row between"><b>${title}</b><span class="xs muted">${sub}</span></div>
  <div class="rep-nums"><div><span class="xs muted">الإجمالي</span><b>${money(x.total)}</b></div><div><span class="xs muted">المحصّل</span><b>${money(x.paid)}</b></div><div><span class="xs muted">الآجل (المتبقي)</span><b style="color:${x.rem ? "var(--red)" : "inherit"}">${money(x.rem)}</b></div></div></div>`;
route("/reps", ["reps"], () => {
  const u = ME;
  const mine = u.role === "SELLER" ? S.reps.filter((r) => r.followers.includes(u.id)) : S.reps;
  return `${pageHead(u.role === "SELLER" ? "مناديبي ومتابعاتي" : "دليل المناديب والمتابعة", "المندوب موظف يجلب العملاء — له معرّف مستقل، ويُسند لموظف أو أكثر للمتابعة. يبقى سجل المتابعات والسندات مرتبطًا بمن سجّلها عند النقل.", u.role === "OWNER" ? `<button class="btn primary" data-act="addRep">${ic("plus")}مندوب</button>` : "")}
  <div class="grid g2">${mine
    .map((r) => {
      const custs = S.customers.filter((c) => c.repId === r.id);
      const fus = S.followups.filter((f) => f.repId === r.id).sort((a, b) => b.at - a.at);
      const last = fus[0];
      const next = fus.filter((f) => f.next && !f.done).sort((a, b) => a.next - b.next)[0];
      const coll = S.payments.filter((p) => p.repId === r.id).reduce((a, p) => a + p.amount, 0);
      const st = repStats(r.id);
      return `<div class="card"><div class="card-h"><div class="row"><div class="avatar">${esc(r.name[0])}</div><div class="col" style="gap:0"><b>${esc(r.name)}</b><span class="xs muted"><span class="num">${r.code}</span> · <span class="num">${r.mobile}</span> · ${r.userId ? "مرتبط بحساب " + esc(byId(S.users, r.userId).username) : "بدون حساب دخول"}</span></div></div><a class="btn sm" href="#/payments?rep=${r.id}">سنداته</a></div><div class="card-b">
      ${repBlock("المبيعات", "var(--c1)", st.sale, `${st.sale.docs} عملية بيع`)}${repBlock("الإيجارات", "var(--c3)", st.rent, `${st.rent.docs} عقد · ${st.rent.active} قائم`)}
      <div class="rep-blk tot"><div class="row between"><b>الإجمالي (بيع + إيجار)</b><span class="row" style="gap:14px"><span class="small">${money(st.sale.total + st.rent.total)}</span><span class="small">آجل <b style="color:var(--red)">${money(st.sale.rem + st.rent.rem)}</b></span></span></div></div>
      <div class="grid g3" style="gap:8px;margin-top:10px"><div><div class="xs muted">العملاء</div><b>${custs.length}</b></div><div><div class="xs muted">تحصيلات باسمه</div><b>${money(coll)}</b></div><div><div class="xs muted">يتابعه</div><b class="small">${r.followers.map((id) => esc(userName(id))).join("، ")}</b></div></div>
      <div class="row between small" style="margin-top:10px"><span class="muted">آخر تواصل</span><b>${last ? `${fmtDate(last.at)} — ${esc(last.outcome)}` : "—"}</b></div>
      <div class="row between small"><span class="muted">الموعد القادم</span><b class="${next && dayNo(next.next) <= dayNo(Date.now()) ? "" : ""}">${next ? `${fmtDate(next.next)} — ${esc(custName(next.customerId))}` : "—"}</b></div>
      <div class="section-title" style="margin:12px 0 6px">العملاء والمشاريع</div>${custs.slice(0, 5).map((c) => `<a class="row between small" style="padding:3px 0" href="#/customers/${c.id}"><span class="link">${esc(c.name)}</span><span class="muted">${S.projects.filter((p) => p.customerId === c.id).map((p) => esc(p.name)).join("، ")}</span></a>`).join("")}${custs.length > 5 ? `<div class="xs muted">و${custs.length - 5} آخرين</div>` : ""}</div></div>`;
    })
    .join("")}</div>`;
});
ACTIONS.addRep = () => {
  UI.rp = { name: "", mobile: "", followers: [] };
  openModal("مندوب جديد", () => `<div class="form-grid"><div class="field"><label>الاسم *</label><input class="input" id="rp-n" data-act-input="rpSet" data-k="name"></div><div class="field"><label>الجوال</label><input class="input" id="rp-m" data-act-input="rpSet" data-k="mobile"></div><div class="field full"><label>موظفو المتابعة</label>${S.users.filter((u) => u.role !== "WAREHOUSE").map((u) => `<label class="row small"><input type="checkbox" data-act-change="rpF" value="${u.id}"> ${esc(u.name)} (${ROLE_LABEL[u.role]})</label>`).join("")}</div></div><div class="hint">لاحظ: يمكن وجود مندوبين بأسماء متشابهة — يُميّزان بالكود والجوال.</div>`, `<button class="btn primary" data-act="rpSave" data-label="حفظ">حفظ</button>`);
};
ACTIONS.rpSet = (el) => (UI.rp[el.dataset.k] = el.value);
ACTIONS.rpF = (el) => (el.checked ? UI.rp.followers.push(el.value) : (UI.rp.followers = UI.rp.followers.filter((x) => x !== el.value)));
ACTIONS.rpSave = (el) =>
  runAction(el, () => {
    if (!UI.rp.name.trim()) throw new DomainError("الاسم مطلوب");
    const r = { id: uid("rep"), code: "REP-" + String(S.reps.length + 1).padStart(2, "0"), name: UI.rp.name.trim(), mobile: normalizeMobile(UI.rp.mobile), userId: null, followers: UI.rp.followers };
    S.reps.push(r);
    audit(ME, "REP_CREATE", "Representative", r.id, null, r);
    touch();
    closeModal();
  }, "تم إضافة المندوب");

/* ─── المستخدمون ─── */
route("/users", ["*"], () => {
  const logins = [...S.logins].sort((a, b) => b.at - a.at).slice(0, 30);
  return `${pageHead("المستخدمون والصلاحيات", "إضافة المستخدمين، إعادة تعيين كلمة المرور، التعطيل، وسجل محاولات الدخول", `<button class="btn primary" data-act="addUser">${ic("plus")}مستخدم</button>`)}
  <div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>الاسم</th><th>اسم المستخدم</th><th>الدور</th><th>آخر دخول</th><th>الحالة</th><th></th></tr></thead><tbody>${S.users.map((u) => `<tr><td class="bold">${esc(u.name)}</td><td class="num">${u.username}</td><td>${ROLE_LABEL[u.role]}</td><td class="num">${fmtDT(u.lastLogin)}</td><td>${u.active ? badge("APPROVED", "نشط") : badge("REJECTED", "معطّل")}</td><td class="row">${u.id !== ME.id ? `<button class="btn sm" data-act="resetPw" data-u="${u.id}">${ic("key")}إعادة تعيين كلمة المرور</button><button class="btn sm ${u.active ? "danger" : ""}" data-act="toggleUser" data-u="${u.id}">${u.active ? "تعطيل" : "تفعيل"}</button>` : '<span class="xs muted">أنت</span>'}</td></tr>`).join("")}</tbody></table></div></div>
  <div class="section-title">سجل محاولات الدخول</div>
  <div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>الوقت</th><th>المستخدم</th><th>النتيجة</th><th>السبب</th><th>IP</th></tr></thead><tbody>${logins.map((l) => `<tr><td class="num">${fmtDT(l.at)}</td><td class="num">${l.username}</td><td>${l.ok ? badge("APPROVED", "ناجح") : badge("REJECTED", "فاشل")}</td><td>${esc(l.reason || "")}</td><td class="num">${l.ip}</td></tr>`).join("")}</tbody></table></div></div>
  <div class="card card-b" style="margin-top:14px"><b>مصفوفة الصلاحيات</b><div class="tbl-wrap" style="margin-top:8px"><table class="tbl"><thead><tr><th>الصلاحية</th>${Object.keys(PERMS).map((r) => `<th>${ROLE_LABEL[r]}</th>`).join("")}</tr></thead><tbody>${[["dash.finance", "لوحة المالية"], ["sales.create", "إنشاء بيع/إيجار"], ["sales.viewAll", "رؤية مبيعات كل البائعين"], ["payments.create", "تسجيل تحصيل"], ["accounts", "أرصدة الصندوق والبنوك"], ["expenses", "المصروفات"], ["rentals.return", "تسجيل كشف دخول"], ["customers.viewAll", "رؤية كل العملاء"], ["stock.report", "المخزون: العدد الكلي والمؤجر وكما في تاريخ"], ["hr", "الموارد البشرية والسيارات وتنبيهات التواريخ"]].map(([p, l]) => `<tr><td>${l}</td>${Object.keys(PERMS).map((r) => `<td>${can({ role: r }, p) ? "✔" : "—"}</td>`).join("")}</tr>`).join("")}${[["سند استلام مواد", (r) => r !== "WAREHOUSE"], ["كشف دخول حديد / أخشاب", () => true], ["تعديل الكميات على سند الإيجار وكشف الدخول", (r) => ["OWNER", "FINANCE", "WAREHOUSE"].includes(r)], ["كرت حساب حديد / أخشاب", (r) => r !== "WAREHOUSE"], ["إنشاء كشف حساب عميل وإصدار فاتورة الإيجار منه", (r) => CARD_EDITORS.includes(r)]].map(([l, f]) => `<tr><td>${l}</td>${Object.keys(PERMS).map((r) => `<td>${f(r) ? (r === "SELLER" && l.startsWith("كرت") ? "✔ عملاؤه" : r === "SELLER" && l.startsWith("تعديل") ? "سنداته" : "✔") : "—"}</td>`).join("")}</tr>`).join("")}<tr><td>إدارة الأصناف والأسعار</td><td>✔</td><td>—</td><td>—</td><td>—</td></tr><tr><td>الموافقات والمستخدمون والإعدادات</td><td>✔</td><td>—</td><td>—</td><td>—</td></tr></tbody></table></div></div>`;
});
ACTIONS.resetPw = (el) => {
  const u = byId(S.users, el.dataset.u);
  const pw = String(Math.floor(100000 + Math.random() * 900000));
  confirmDialog("إعادة تعيين كلمة المرور", `ستُنشأ كلمة مرور مؤقتة لـ ${esc(u.name)} ويُطلب منه تغييرها عند الدخول. تنتهي جلساته الحالية.`, () => {
    u.password = pw;
    audit(ME, "PASSWORD_RESET", "User", u.id);
    touch();
    openModal("كلمة المرور المؤقتة", `<div class="alert ok">${ic("key")}<div>كلمة المرور المؤقتة لـ <b>${esc(u.username)}</b>: <b class="num" style="font-size:18px">${pw}</b><br><span class="xs">تُعرض مرة واحدة — في النظام الفعلي تُرسل للموظف بشكل آمن.</span></div></div>`, `<button class="btn" data-act="closeModal">تم</button>`);
  }, { danger: false });
};
ACTIONS.toggleUser = (el) => {
  const u = byId(S.users, el.dataset.u);
  confirmDialog(u.active ? "تعطيل المستخدم" : "تفعيل المستخدم", u.active ? `لن يتمكن ${esc(u.name)} من الدخول وتنتهي جلساته فورًا. سجلاته تبقى كما هي.` : `سيتمكن ${esc(u.name)} من الدخول مجددًا.`, () => {
    u.active = !u.active;
    audit(ME, u.active ? "USER_ENABLE" : "USER_DISABLE", "User", u.id);
    touch();
    toast(u.active ? "تم تفعيل المستخدم" : "تم تعطيل المستخدم");
    render();
  });
};
ACTIONS.addUser = () => {
  UI.nu = { name: "", username: "", role: "SELLER" };
  openModal("مستخدم جديد", () => `<div class="form-grid"><div class="field"><label>الاسم</label><input class="input" id="nu-n" data-act-input="nuSet" data-k="name"></div><div class="field"><label>اسم المستخدم</label><input class="input" id="nu-u" dir="ltr" data-act-input="nuSet" data-k="username"></div><div class="field"><label>الدور</label><select class="select" data-act-change="nuSet" data-k="role">${Object.entries(ROLE_LABEL).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></div></div><div class="hint">تُولّد كلمة مرور مؤقتة ويُطلب تغييرها عند أول دخول.</div>`, `<button class="btn primary" data-act="nuSave" data-label="حفظ">حفظ</button>`);
};
ACTIONS.nuSet = (el) => (UI.nu[el.dataset.k] = el.value);
ACTIONS.nuSave = (el) =>
  runAction(el, () => {
    const f = UI.nu;
    if (!f.name || !/^[a-z0-9_.]{3,}$/.test(f.username)) throw new DomainError("أدخل الاسم واسم مستخدم إنجليزي (3 أحرف على الأقل)");
    if (S.users.some((u) => u.username === f.username)) throw new DomainError("اسم المستخدم مستخدم مسبقًا");
    const pw = String(Math.floor(100000 + Math.random() * 900000));
    const u = { id: uid("u"), username: f.username, name: f.name, role: f.role, active: true, password: pw, lastLogin: null, maxDisc: 5, commission: 2 };
    S.users.push(u);
    audit(ME, "USER_CREATE", "User", u.id, null, { username: u.username, role: u.role });
    touch();
    closeModal();
    setTimeout(() => openModal("تم إنشاء المستخدم", `<div class="alert ok">${ic("key")}<div>كلمة المرور المؤقتة لـ <b>${esc(u.username)}</b>: <b class="num" style="font-size:18px">${pw}</b></div></div>`), 450);
  }, "تم إنشاء المستخدم");

/* ─── الإعدادات ─── */
route("/settings", ["*"], () => {
  const s = S.settings;
  return `${pageHead("الإعدادات", "قيم بداية قابلة للتعديل — تُحفظ النسبة في كل مستند وقت إصداره")}
  <div class="grid g2"><div class="card card-b"><div class="form-grid">
    <div class="field"><label>نسبة ضريبة القيمة المضافة %</label><input class="input" id="st-vat" value="${s.vatRate}" data-act-input="stSet" data-k="vatRate"></div>
    <div class="field"><label>حد اعتماد المصروف (ر.س)</label><input class="input" id="st-exp" value="${s.expenseThreshold / 100}" data-act-input="stMoney" data-k="expenseThreshold"><span class="hint">قيمة بداية مقترحة 5,000</span></div>
    <div class="field"><label>حد خصم البائع %</label><input class="input" id="st-disc" value="${s.sellerMaxDiscountPct}" data-act-input="stSet" data-k="sellerMaxDiscountPct"></div>
    <div class="field"><label>أيام الاستحقاق الافتراضية للآجل</label><input class="input" id="st-cd" value="${s.creditDays}" data-act-input="stSet" data-k="creditDays"></div>
    <div class="field"><label>التنبيه قبل الاستحقاق (أيام)</label><input class="input" id="st-ds" value="${s.dueSoonDays}" data-act-input="stSet" data-k="dueSoonDays"></div>
    <div class="field"><label>التنبيه قبل انتهاء وثائق الموظفين والسيارات (أيام)</label><input class="input" id="st-hr" value="${s.hrAlertDays ?? 30}" data-act-input="stSet" data-k="hrAlertDays"><span class="hint">الإقامة، كارت العمل، التأمين، الاستمارة، الفحص، بطاقات التشغيل — افتراضي 30</span></div>
    <label class="row small field full" style="gap:8px"><input type="checkbox" data-act-change="stBool" data-k="autoBill" ${(UI.stf || s).autoBill !== false ? "checked" : ""}> الفوترة الشهرية الآلية للإيجارات (موقوفة بطلب المؤسسة — الفاتورة تصدر من كشف الحساب)</label>
    <label class="row small field full" style="gap:8px"><input type="checkbox" data-act-change="stBool" data-k="whRule" ${(UI.stf || s).whRule ? "checked" : ""}> موظف المبيعات يبيع من مستودع المبيعات المخصص له فقط</label>
    <div class="field full xs muted">الربط مع هيئة الزكاة: <b>${zatcaLinked() ? "مفعّل" : "غير مفعّل (النظام جاهز)"}</b> — يُدار من <a class="link" href="#/zatca">صفحة الفوترة الإلكترونية</a></div>
  </div><button class="btn primary" style="margin-top:14px" data-act="stSave">حفظ الإعدادات</button></div>
  <div class="card card-b"><b>بنود تنتظر اعتماد المؤسسة</b><ul class="small" style="line-height:2">
    <li>تعريف الربح المعروض في لوحة المالك</li><li>سياسة القائمة السوداء ونطاق المنع</li><li>حدود الخصم لكل بائع</li><li>تسعير المدد غير الكاملة (الحالي: بالقطعة × اليوم)</li><li>أثر التلف على التأمين ومن يقرر قيمة التعويض</li><li>شكل المطبوعات النهائي «تعديل وتغير على الورق المرابيع الخ»</li><li>بوابة قراءة للعميل (اختيارية)</li><li>الربط مع منصة فاتورة ZATCA المرحلة الثانية</li></ul></div></div>`;
});
ACTIONS.stSet = (el) => ((UI.stf ||= { ...S.settings })[el.dataset.k] = +toLatin(el.value) || 0);
ACTIONS.stBool = (el) => ((UI.stf ||= { ...S.settings })[el.dataset.k] = el.checked);
ACTIONS.stMoney = (el) => ((UI.stf ||= { ...S.settings })[el.dataset.k] = parseMoney(el.value));
ACTIONS.stSave = () => {
  const before = { ...S.settings };
  Object.assign(S.settings, UI.stf || {});
  audit(ME, "SETTINGS_UPDATE", "Setting", "app", before, S.settings);
  UI.stf = null;
  touch();
  toast("تم حفظ الإعدادات");
  render();
};

/* ─── سجل التدقيق ─── */
route("/audit", ["*"], () =>
  `${pageHead("سجل التدقيق", "كل عملية حساسة: المستخدم، الدور، الإجراء، التاريخ، الكيان، قبل/بعد")}${table("audit", [
    { key: "at", label: "الوقت", value: (a) => a.at, render: (a) => `<span class="num">${fmtDT(a.at)}</span>` },
    { key: "u", label: "المستخدم", text: (a) => userName(a.userId) },
    { key: "r", label: "الدور", text: (a) => ROLE_LABEL[a.role] || "" },
    { key: "a", label: "الإجراء", text: (a) => a.action },
    { key: "e", label: "الكيان", text: (a) => a.entity },
    { key: "b", label: "قبل", text: (a) => (a.before ? JSON.stringify(a.before) : ""), render: (a) => `<span class="xs num faint" style="direction:ltr">${esc(a.before ? JSON.stringify(a.before).slice(0, 60) : "")}</span>` },
    { key: "af", label: "بعد", text: (a) => (a.after ? JSON.stringify(a.after) : ""), render: (a) => `<span class="xs num" style="direction:ltr">${esc(a.after ? JSON.stringify(a.after).slice(0, 80) : "")}</span>` },
  ], S.audit, { sort: "at", size: 25, filters: [{ key: "u", label: "المستخدم", options: S.users.map((u) => [u.id, u.name]), match: (a, v) => a.userId === v }] })}`,
);

/* ─── الملف الشخصي ─── */
route("/profile", [], () => {
  const u = ME;
  return `${pageHead("الملف الشخصي", `${esc(u.name)} · ${ROLE_LABEL[u.role]}`)}<div class="grid g2"><div class="card card-b"><b>تغيير كلمة المرور</b><div class="form-grid" style="margin-top:10px"><div class="field full"><label>كلمة المرور الحالية</label><input type="password" class="input" id="pw-old"></div><div class="field"><label>الجديدة (8 أحرف على الأقل)</label><input type="password" class="input" id="pw-new"></div><div class="field"><label>تأكيد</label><input type="password" class="input" id="pw-new2"></div></div><button class="btn primary" style="margin-top:12px" data-act="changePw">تغيير</button></div>
  <div class="card card-b"><b>الجلسة</b><div class="small muted" style="margin-top:8px;line-height:2">آخر دخول: <span class="num">${fmtDT(u.lastLogin)}</span><br>تنتهي الجلسة تلقائيًا بعد 30 دقيقة من عدم النشاط.<br>كلمات المرور تُخزن مجزأة (bcrypt) في النظام الفعلي.</div><button class="btn danger" style="margin-top:12px" data-act="logout">${ic("logout")}تسجيل خروج آمن</button></div></div>`;
});
ACTIONS.changePw = () => {
  const u = ME;
  const o = $("#pw-old").value,
    n = $("#pw-new").value,
    n2 = $("#pw-new2").value;
  if (o !== (u.password || "2026")) return toast("كلمة المرور الحالية غير صحيحة", "err");
  if (n.length < 8) return toast("كلمة المرور الجديدة 8 أحرف على الأقل", "err");
  if (n !== n2) return toast("التأكيد غير مطابق", "err");
  u.password = n;
  audit(u, "PASSWORD_CHANGE", "User", u.id);
  touch();
  toast("تم تغيير كلمة المرور");
  render();
};

/* ─── المستودعات (CR-016 — طلب العميل 2026-12-08، BR-058) ─── */
const WH_KIND_BADGE = { MAIN: "b-blue", SALES: "b-green", MAINT: "b-amber", SCRAP: "b-red" };
const canTransfer = (u) => ["OWNER", "FINANCE", "WAREHOUSE"].includes(u?.role);
/** ما يظهر في صفحة المستودعات: البائع يرى مستودعات المبيعات المخصصة له فقط */
const whPageList = (u) => S.warehouses.filter((w) => whVisible(u, w) && (u.role !== "SELLER" || (w.kind || "MAIN") === "MAIN" || (w.access || []).includes(u.id)));
function whTotals(whId) {
  const t = { AVAILABLE: 0, RESERVED: 0, RENTED: 0, MAINTENANCE: 0, DAMAGED: 0, items: 0, value: 0 };
  for (const p of S.products) {
    const b = bal(p.id, whId);
    const n = b.AVAILABLE + b.RESERVED + b.RENTED + b.MAINTENANCE + b.DAMAGED;
    if (!n) continue;
    t.items++;
    for (const k of ["AVAILABLE", "RESERVED", "RENTED", "MAINTENANCE", "DAMAGED"]) t[k] += b[k];
    t.value += n * (p.cost || 0);
  }
  return t;
}
route("/warehouses", [], () => {
  const u = ME;
  const admin = WH_ADMINS.includes(u.role);
  const list = whPageList(u);
  const trs = (S.transfers || []).filter((t) => list.some((w) => w.id === t.fromWh || w.id === t.toWh)).sort((a, b) => b.at - a.at).slice(0, 30);
  const card = (w) => {
    const t = whTotals(w.id);
    const staff = (w.access || []).map((id) => userName(id)).join("، ");
    const n = (k, label) => `<div><div class="xs muted">${label}</div><b>${int(t[k])}</b></div>`;
    return `<div class="card card-b wh-card${w.active === false ? " off" : ""}">
      <div class="row between" style="align-items:flex-start"><div><b style="font-size:1.05rem">${esc(w.name)}</b><div class="row" style="gap:6px;margin-top:4px"><span class="badge ${WH_KIND_BADGE[w.kind || "MAIN"]}">مستودع ${WH_KIND[w.kind || "MAIN"]}</span>${w.active === false ? '<span class="badge b-gray">موقوف</span>' : ""}</div></div>${admin ? `<button class="btn sm" data-act="whForm" data-id="${w.id}">${ic("edit")}تعديل</button>` : ""}</div>
      <div class="grid g3" style="gap:8px;margin-top:12px">${n("AVAILABLE", "متاح")}${n("RESERVED", "محجوز")}${n("RENTED", "مؤجر")}${n("MAINTENANCE", "تحت الصيانة")}${n("DAMAGED", "تالف")}<div><div class="xs muted">أصناف</div><b>${int(t.items)}</b></div></div>
      ${admin ? `<div class="xs muted" style="margin-top:10px">الموظفون المخصّصون: ${staff ? esc(staff) : (w.kind || "MAIN") === "MAIN" ? "الكل (للإيجار)" : "—"}</div>` : ""}
      <div class="row" style="gap:6px;margin-top:10px"><a class="btn sm" href="#/warehouses/${w.id}">${ic("box")}الأصناف</a>${canTransfer(u) && w.active !== false ? `<button class="btn sm" data-act="trForm" data-from="${w.id}">${ic("refresh")}تحويل منه</button>` : ""}</div>
    </div>`;
  };
  return `${pageHead("المستودعات", u.role === "SELLER" ? "المستودعات المخصصة لك — الرئيسي للتأجير والمبيعات للبيع، وكمياتها المتاحة" : "الرئيسي للإيجار والبيع · المبيعات لموظفي البيع · الصيانة والإهلاك لا يُصرف منهما", `${canTransfer(u) ? `<button class="btn" data-act="trForm">${ic("refresh")}تحويل بين المستودعات</button>` : ""}${admin ? `<button class="btn primary" data-act="whForm">${ic("plus")}مستودع جديد</button>` : ""}`)}
  ${list.length ? `<div class="grid g3">${list.map(card).join("")}</div>` : emptyBox("لا يوجد مستودع مخصّص لك — راجع المالية", "box")}
  ${trs.length ? `<div class="section-title">آخر سندات التحويل</div><div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>الرقم</th><th>التاريخ</th><th>الصنف</th><th>الكمية</th><th>من</th><th>إلى</th><th>الموظف</th><th>ملاحظات</th></tr></thead><tbody>${trs.map((t) => `<tr><td class="num">${t.no}</td><td class="num">${fmtDT(t.at)}</td><td><a class="link" href="#/inventory/${t.pid}">${esc(prodName(t.pid))}</a></td><td><b>${int(t.qty)}</b></td><td class="small">${esc(whName(t.fromWh))} <span class="xs muted">(${STATE_LABEL[t.fromState]})</span></td><td class="small">${esc(whName(t.toWh))} <span class="xs muted">(${STATE_LABEL[t.toState]})</span></td><td class="small">${esc(userName(t.by))}</td><td class="small">${esc(t.notes || "")}</td></tr>`).join("")}</tbody></table></div></div>` : ""}`;
});
route("/warehouses/:id", [], ({ id }) => {
  const w = byId(S.warehouses, id);
  if (!w || !whPageList(ME).some((x) => x.id === id)) return emptyBox("المستودع غير موجود أو غير مخصّص لك");
  const rows = S.products.map((p) => ({ p, b: bal(p.id, id) })).filter((x) => x.b.AVAILABLE + x.b.RESERVED + x.b.RENTED + x.b.MAINTENANCE + x.b.DAMAGED > 0);
  return `${pageHead(esc(w.name), `مستودع ${WH_KIND[w.kind || "MAIN"]} · ${rows.length} صنف`, canTransfer(ME) ? `<button class="btn" data-act="trForm" data-from="${id}">${ic("refresh")}تحويل منه</button>` : "", `<a class="link" href="#/warehouses">المستودعات</a>`)}
  ${table("wh-" + id, [
    { key: "p", label: "الصنف", text: (x) => x.p.name, render: (x) => `<a class="link" href="#/inventory/${x.p.id}">${esc(x.p.name)}</a> <span class="xs muted num">${x.p.sku}</span>` },
    ...["AVAILABLE", "RESERVED", "RENTED", "MAINTENANCE", "DAMAGED"].map((k) => ({ key: k, label: STATE_LABEL[k], value: (x) => x.b[k], render: (x) => (x.b[k] ? `<b>${int(x.b[k])}</b>` : '<span class="muted">—</span>') })),
    ...(canTransfer(ME) ? [{ key: "act", label: "", search: false, text: () => "", render: (x) => `<button class="btn sm" data-act="trForm" data-from="${id}" data-p="${x.p.id}">تحويل</button>` }] : []),
  ], rows, { sort: "AVAILABLE", size: 25 })}`;
});
ACTIONS.whForm = (el) => {
  const w = el.dataset.id ? byId(S.warehouses, el.dataset.id) : null;
  UI.whf = w ? { id: w.id, name: w.name, kind: w.kind || "MAIN", access: [...(w.access || [])], active: w.active !== false } : { name: "", kind: "SALES", access: [], active: true };
  const staff = S.users.filter((x) => x.active !== false && ["SELLER", "WAREHOUSE"].includes(x.role));
  openModal(w ? "تعديل المستودع — " + esc(w.name) : "مستودع جديد", () => `<div class="form-grid">
    <div class="field"><label>اسم المستودع *</label><input class="input" id="whf-name" data-act-input="whfName" value="${esc(UI.whf.name)}"></div>
    <div class="field"><label>النوع</label><select class="select" data-act-change="whfKind">${Object.entries(WH_KIND).map(([k, v]) => `<option value="${k}" ${UI.whf.kind === k ? "selected" : ""}>${v}</option>`).join("")}</select></div>
    <div class="field full"><label>الموظفون المخصّصون ${UI.whf.kind === "SALES" ? "(يبيعون منه)" : "(يرونه)"}</label><div class="row" style="gap:10px;flex-wrap:wrap">${staff.map((x) => `<label class="row small" style="gap:6px"><input type="checkbox" data-act-change="whfAcc" data-u="${x.id}" ${UI.whf.access.includes(x.id) ? "checked" : ""}> ${esc(x.name)} <span class="xs muted">(${ROLE_LABEL[x.role]})</span></label>`).join("")}</div></div>
    ${w ? `<div class="field full"><label class="row small" style="gap:6px"><input type="checkbox" data-act-change="whfActive" ${UI.whf.active ? "checked" : ""}> المستودع فعّال</label></div>` : ""}
    <div class="field full xs muted">الصيانة والإهلاك لا يُصرف منهما للبيع أو الإيجار. الإيجار يُصرف من الرئيسي فقط. كل تعديل يُسجّل في سجل التدقيق.</div>
  </div>`, `<button class="btn primary" data-act="whfSave" data-label="حفظ">حفظ</button><button class="btn" data-act="closeModal">إلغاء</button>`);
};
ACTIONS.whfName = (el) => (UI.whf.name = el.value);
ACTIONS.whfKind = (el) => ((UI.whf.kind = el.value), rerenderModal());
ACTIONS.whfActive = (el) => (UI.whf.active = el.checked);
ACTIONS.whfAcc = (el) => {
  const id = el.dataset.u;
  UI.whf.access = el.checked ? [...new Set([...UI.whf.access, id])] : UI.whf.access.filter((x) => x !== id);
};
ACTIONS.whfSave = (el) => runAction(el, () => { const w = saveWarehouse(UI.whf, ME); closeModal(); return w; }, (w) => `تم حفظ المستودع «${esc(w.name)}»`);
ACTIONS.trForm = (el) => {
  const from = el.dataset.from || S.warehouses.find((w) => w.active !== false)?.id;
  const pid = el.dataset.p || S.products.find((p) => bal(p.id, from).AVAILABLE > 0)?.id || S.products[0].id;
  const to = S.warehouses.find((w) => w.id !== from && w.active !== false)?.id;
  UI.trf = { pid, fromWh: from, fromState: "AVAILABLE", toWh: to, toState: "", qty: "", notes: "", key: newKey("tr") };
  openModal("سند تحويل بين المستودعات", () => {
    const f = UI.trf;
    const have = bal(f.pid, f.fromWh)[f.fromState];
    const tw = byId(S.warehouses, f.toWh);
    const autoTo = tw?.kind === "MAINT" ? "MAINTENANCE" : tw?.kind === "SCRAP" ? "DAMAGED" : "AVAILABLE";
    const st = (k, sel) => ["AVAILABLE", "MAINTENANCE", "DAMAGED"].map((s) => `<option value="${s}" ${sel === s ? "selected" : ""}>${STATE_LABEL[s]}</option>`).join("");
    const whs = (sel) => S.warehouses.filter((w) => w.active !== false).map((w) => `<option value="${w.id}" ${sel === w.id ? "selected" : ""}>${esc(w.name)}</option>`).join("");
    return `<div class="form-grid">
      <div class="field full"><label>الصنف</label><select class="select" data-act-change="trfSet" data-k="pid">${S.products.map((p) => `<option value="${p.id}" ${f.pid === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></div>
      <div class="field"><label>من مستودع</label><select class="select" data-act-change="trfSet" data-k="fromWh">${whs(f.fromWh)}</select></div>
      <div class="field"><label>الحالة</label><select class="select" data-act-change="trfSet" data-k="fromState">${st("f", f.fromState)}</select></div>
      <div class="field"><label>إلى مستودع</label><select class="select" data-act-change="trfSet" data-k="toWh">${whs(f.toWh)}</select></div>
      <div class="field"><label>الحالة عند الوصول</label><select class="select" data-act-change="trfSet" data-k="toState">${st("t", f.toState || autoTo)}</select></div>
      <div class="field"><label>الكمية *</label><input class="input num" id="trf-qty" inputmode="numeric" data-act-input="trfIn" data-k="qty" value="${esc(f.qty)}"><div class="xs muted">الرصيد: <b class="num">${nf0.format(have)}</b> ${STATE_LABEL[f.fromState]}</div></div>
      <div class="field"><label>ملاحظات</label><input class="input" id="trf-notes" data-act-input="trfIn" data-k="notes" value="${esc(f.notes)}" placeholder="سبب التحويل"></div>
    </div>`;
  }, `<button class="btn primary" data-act="trfSave" data-label="حفظ السند">حفظ السند</button><button class="btn" data-act="closeModal">إلغاء</button>`);
};
ACTIONS.trfSet = (el) => ((UI.trf[el.dataset.k] = el.value), el.dataset.k === "toWh" && (UI.trf.toState = ""), rerenderModal());
ACTIONS.trfIn = (el) => (UI.trf[el.dataset.k] = el.value);
ACTIONS.trfSave = (el) =>
  runAction(el, () => {
    const f = UI.trf;
    const r = transferStock({ pid: f.pid, fromWh: f.fromWh, toWh: f.toWh, fromState: f.fromState, toState: f.toState || undefined, qty: parseInt(toLatin(String(f.qty)), 10), notes: f.notes, idemKey: f.key }, ME);
    closeModal();
    return r;
  }, (r) => `تم سند التحويل ${r.transfer.no}`);
