/* ═══════════ مطابقة النماذج الورقية: كرت حساب الحديد، كرت حساب الأخشاب، كشف دخول الأخشاب (CR-011) ═══════════
   الأعمدة كما في أوراق المؤسسة حرفيًا (docs/forms وملف «سقالات البرق (3).pdf»). كل عمود يطابق صنفًا بالاسم والطول،
   وما لا يطابق أي عمود يظهر في عمود «أخرى» حتى لا تضيع أي قطعة. قاعدة الأعمال: BR-053 */
"use strict";

/* عمود = عنوان + الأصناف التي يجمعها (بالاسم وأحيانًا الطول). الأسماء البديلة لأن الورق يكتب «تايرود/بلته» والنظام «تايبرود/بلتة» */
const col = (h, fams, len) => ({ h, fams: [].concat(fams), len });
const STEEL_CARD = [
  col("برواز البرق", "برواز البرق"),
  col("مائل", "مائل"),
  col("افقي", "أفقي"),
  col("بنطي", "بنطي"),
  { g: "ماسورة", subs: [col("3 متر", "ماسورة", 3), col("6 متر", "ماسورة", 6)] },
  col("كلبس", "كلبس"),
  col("ميزانية", ["ميزانية مسننة", "ميزانية"]),
  col("برواز 1م", ["برواز 1م", "برواز ١م"]),
  col("بلته", ["بلتة", "بلته"]),
  { g: "دعامات", subs: [col("2.0م", "دعامة", 2), col("4.0م", "دعامة", 4), col("5.0م", "دعامة", 5)] },
  { g: "تايرود", subs: [col("سيخ", ["تايبرود", "تايرود", "سيخ"]), col("عصفورة", "عصفورة"), col("بلته", ["بلتة تايرود", "بلته تايرود"])] },
  col("عامود دائري", ["عامود دائري", "عمود دائري"]),
  col("خزان", "خزان"),
  col("قمطة", "قمطة"),
  col("زرجينة", ["ماكينة زر جينه", "زر جينه", "زرجينة"]),
];
const TIMBER_CARD = [
  // ج = جديد، م = مستعمل، ووجه واحد (تأكيد خالد 2026-11-29)
  { g: "بلايود", subs: [col("ج", "بلايود جديد"), col("م", "بلايود مستعمل"), col("وجه واحد", "بلايود وجه واحد")] },
  { g: "مرابيع ط", subs: [col("3م", "مرابيع 8×8", 3), col("4م", "مرابيع 8×8", 4)] },
  { g: "مرابيع ق", subs: [col("1.0", "مرابيع 8×8", 1), col("1.50", "مرابيع 8×8", 1.5), col("2.0", "مرابيع 8×8", 2)] },
];
const CARD_DEF = { steel: { title: "كرت حساب — حديد", cols: STEEL_CARD }, timber: { title: "كرت حساب — أخشاب", cols: TIMBER_CARD } };

const timberCatId = () => S.categories.find((c) => c.name === "أخشاب")?.id;
const isTimber = (pid) => byId(S.products, pid)?.cat === timberCatId();
const cardOfPid = (pid) => (isTimber(pid) ? "timber" : "steel");
/** المستند المالي يتبع كرت أصنافه: كله أخشاب → كرت الأخشاب، وغير ذلك → كرت الحديد */
function cardOfInvoice(inv) {
  const src = byId(S.sales, inv.refId) || byId(S.rentals, inv.refId);
  const pids = (src?.lines || []).map((l) => l.pid);
  return pids.length && pids.every(isTimber) ? "timber" : "steel";
}
const leafCols = (cols) => cols.flatMap((c) => (c.subs ? c.subs.map((s) => ({ ...s, merged: c.merged, group: c })) : [c]));
function colIndexFor(cols, pid) {
  const p = byId(S.products, pid);
  const leaves = leafCols(cols);
  const i = leaves.findIndex((c) => c.fams.includes(p.family) && (c.len == null || c.len === p.len));
  return i;
}

/** صفوف الكرت: حركات المعدات (+ تسليم، − رد) لأصناف هذا الكرت فقط، والمبالغ لمستندات هذا الكرت فقط */
function paperCardRows(cid, pid, card) {
  const cols = CARD_DEF[card].cols;
  const n = leafCols(cols).length;
  const inP = (x) => x.customerId === cid && (!pid || x.projectId === pid);
  const rows = [];
  const qtyRow = (lines, sign, getQty) => {
    const q = Array(n).fill(0),
      other = {};
    let any = false;
    for (const l of lines) {
      if (cardOfPid(l.pid) !== card) continue;
      any = true;
      const i = colIndexFor(cols, l.pid);
      const v = sign * getQty(l);
      if (i >= 0) q[i] += v;
      else other[byId(S.products, l.pid).name] = (other[byId(S.products, l.pid).name] || 0) + v;
    }
    return any ? { q, other } : null;
  };
  for (const d of S.deliveries.filter((d) => inP(d) && d.kind === "RENTAL")) {
    const x = qtyRow(d.lines, 1, (l) => l.count);
    if (x) rows.push({ at: d.at, desc: `تسليم — ${projName(d.projectId)}`, no: d.no, debit: 0, credit: 0, ...x });
  }
  for (const r of S.returns.filter(inP)) {
    const x = qtyRow(r.lines, -1, (l) => l.qty);
    if (x) rows.push({ at: r.at, desc: `كشف دخول — ${projName(r.projectId)}`, no: r.no, debit: 0, credit: 0, ...x });
  }
  for (const i of S.invoices.filter((i) => inP(i) && i.status !== "CANCELLED" && cardOfInvoice(i) === card))
    rows.push({ at: i.at, desc: i.kind === "SALE" ? "فاتورة بيع" : i.kind === "FEES" ? "فاتورة صيانة/تعويض" : i.periodFrom ? `إيجار ${fmtDate(i.periodFrom)} — ${fmtDate(i.periodTo - DAY)}` : "فاتورة إيجار", no: i.no, debit: i.total, credit: 0 });
  for (const p of S.payments.filter((p) => p.customerId === cid && payLive(p))) {
    // الدفعة المقدمة غير المخصومة تظهر في كرت الإيجار الافتراضي للعميل (BR-063)
    const amt = payCredit(p, pid, (inv) => cardOfInvoice(inv) === card, card === defaultCard(cid));
    if (amt) rows.push({ at: p.at, desc: `سند قبض — ${METHOD[p.method]}`, no: p.no, debit: 0, credit: amt });
  }
  rows.sort((a, b) => a.at - b.at);
  let bal = 0;
  for (const r of rows) r.balance = bal += r.debit - r.credit;
  const tot = Array(n).fill(0),
    otherTot = {};
  for (const r of rows) {
    r.q?.forEach((v, i) => (tot[i] += v));
    for (const k in r.other || {}) otherTot[k] = (otherTot[k] || 0) + r.other[k];
  }
  return { rows, tot, otherTot, balance: bal };
}
/** الكرت الافتراضي للعميل: الأخشاب فقط إن لم يتعامل إلا بالأخشاب */
function defaultCard(cid) {
  const pids = [...S.deliveries.filter((d) => d.customerId === cid).flatMap((d) => d.lines.map((l) => l.pid))];
  return pids.length && pids.every(isTimber) ? "timber" : "steel";
}

route("/print/statement/:id", [], ({ id }, query) => {
  const c = byId(S.customers, id);
  if (!canSeeCustomer(ME, c)) throw new DomainError("خارج نطاق صلاحيتك");
  const pid = query.project || null;
  const card = CARD_DEF[query.card] ? query.card : defaultCard(id);
  const def = CARD_DEF[card];
  const leaves = leafCols(def.cols);
  const { rows, tot, otherTot, balance } = paperCardRows(id, pid, card);
  const hasOther = Object.keys(otherTot).length > 0 || rows.some((r) => r.other && Object.keys(r.other).length);
  const sgn = (v) => (v ? (v > 0 ? "" : "−") + nf0.format(Math.abs(v)) : "");
  const otherTxt = (o) => Object.entries(o || {}).filter(([, v]) => v).map(([k, v]) => `${esc(k)} ${sgn(v)}`).join("، ");
  // خلايا الكميات: البلايود «ج/م» خلية واحدة مدموجة
  const qtyCells = (q, tag = "td") => {
    let out = "";
    for (let i = 0; i < leaves.length; i++) {
      const L = leaves[i];
      if (L.merged) {
        const span = L.group.subs.length;
        out += `<${tag} class="num" colspan="${span}">${sgn(q[i])}</${tag}>`;
        i += span - 1;
      } else out += `<${tag} class="num">${sgn(q[i])}</${tag}>`;
    }
    return out;
  };
  const head1 = def.cols.map((cc) => (cc.subs ? `<th colspan="${cc.subs.length}">${cc.g}</th>` : `<th rowspan="2" class="vt">${cc.h}</th>`)).join("");
  const head2 = def.cols.filter((cc) => cc.subs).map((cc) => cc.subs.map((s) => `<th>${s.h}</th>`).join("")).join("");
  const rep = byId(S.reps, c.repId)?.name || "—";
  const other = card === "steel" ? "timber" : "steel";
  const qs = (k) => `#/print/statement/${id}?card=${k}${pid ? "&project=" + pid : ""}`;
  // تعبئة يدوية للكرت (خالد 2026-12-09): سطر جديد على الكرت = سند استلام أو كشف دخول يُكتب يدويًا ويغيّر العهدة والرصيد
  const manual = query.mode === "manual";
  const canD = can(ME, "rentals.deliver"),
    canR = can(ME, "rentals.return");
  const openR = S.rentals.filter((r) => r.customerId === id && (!pid || r.projectId === pid) && !["CLOSED", "CANCELLED", "PENDING_APPROVAL"].includes(r.status) && canSeeRental(ME, r));
  const seg = canD || canR ? `<div class="seg" role="tablist" aria-label="طريقة تعبئة الكرت"><button class="${manual ? "" : "on"}" data-act="goHref" data-h="${qs(card)}">${ic("refresh")} تعبئة تلقائية</button><button class="${manual ? "on" : ""}" data-act="goHref" data-h="${qs(card)}&mode=manual">${ic("edit")} تعبئة يدوية</button></div>` : "";
  const manualPanel = manual
    ? `${balWarn("كل سطر يُضاف يدويًا على الكرت يُحفظ سند استلام أو كشف دخول حقيقيًا: يغيّر المخزون وعهدة العميل وإيجاره المستحق ورصيده.")}
    <div class="card card-b no-print" style="margin-bottom:14px"><b>إضافة سطر على الكرت يدويًا</b><div class="small muted" style="margin:4px 0 10px">اختر العقد ونوع الحركة؛ تفتح الورقة فارغة وتكتب الكميات بيدك ثم تحفظ، ويظهر السطر في الكرت.</div>
    ${openR.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>العقد</th><th>المشروع</th><th>بالموقع</th><th></th></tr></thead><tbody>${openR.map((r) => { const site = r.lines.reduce((a, l) => a + l.delivered - l.returned, 0); const left = r.lines.reduce((a, l) => a + l.qty - l.delivered, 0); return `<tr><td class="num">${r.no}</td><td>${esc(projName(r.projectId))}</td><td class="num">${int(site)}</td><td><div class="row wrap" style="gap:6px">${canD && left > 0 ? `<button class="btn sm primary" data-act="cardManual" data-r="${r.id}" data-k="deliver">${ic("truck")}سطر تسليم (سند استلام)</button>` : ""}${canR && site > 0 ? `<button class="btn sm" data-act="cardManual" data-r="${r.id}" data-k="return">${ic("undo")}سطر مرتجع (كشف دخول)</button>` : ""}</div></td></tr>`; }).join("")}</tbody></table></div>` : emptyBox("لا توجد عقود مفتوحة لهذا العميل", "info")}</div>`
    : "";
  return printWrap(
    `<div class="print-sheet land">${sheetHead(c.fileNo ? c.fileNo : c.code, def.title)}
    <div class="ps-fields"><div>رقم الملف: <b class="num">${esc(c.fileNo || c.code)}</b></div><div>اسم المندوب: <b>${esc(rep)}</b></div><div>اسم العميل: <b>${esc(c.name)}</b>${pid ? ` — مشروع ${esc(projName(pid))}` : ""}</div><div>تليفون: <b class="num">${c.mobile}</b></div><div>اسم الكفيل: <b>${esc(c.guarantor || "")}</b></div><div></div></div>
    <table class="ps-table card-table"><thead><tr><th rowspan="2">دائن</th><th rowspan="2">مدين</th><th rowspan="2">الرصيد</th><th rowspan="2">رقم السند</th><th rowspan="2">التاريخ</th><th rowspan="2" style="width:16%">البيــان</th>${head1}${hasOther ? '<th rowspan="2">أخرى</th>' : ""}</tr><tr>${head2}</tr></thead>
    <tbody>${rows.map((r) => `<tr><td class="num">${r.credit ? nf2.format(r.credit / 100) : ""}</td><td class="num">${r.debit ? nf2.format(r.debit / 100) : ""}</td><td class="num">${nf2.format(r.balance / 100)}</td><td class="num">${r.no}</td><td class="num">${fmtDate(r.at)}</td><td style="text-align:right">${esc(r.desc)}</td>${qtyCells(r.q || Array(leaves.length).fill(0))}${hasOther ? `<td style="font-size:11px">${otherTxt(r.other)}</td>` : ""}</tr>`).join("") || `<tr><td colspan="${7 + leaves.length}">لا حركات على هذا الكرت</td></tr>`}</tbody>
    <tfoot><tr><th colspan="2">الرصيد المستحق</th><th class="num">${nf2.format(balance / 100)}</th><th colspan="3" style="text-align:right">المعدات بالعهدة الآن ←</th>${qtyCells(tot, "th")}${hasOther ? `<th style="font-size:11px">${otherTxt(otherTot)}</th>` : ""}</tr></tfoot></table>
    <div class="xs" style="margin-top:6px;color:#475569">الكميات: الرقم الموجب تسليم للعميل والسالب مرتجع. ${card === "timber" ? "بلايود: ج = جديد، م = مستعمل." : "أصناف الحديد غير الموجودة في أعمدة الكرت تظهر في «أخرى»."}</div>
    ${tplStamp(Date.now())}${sheetFoot()}</div>`,
    "#/customers/" + id + (pid ? "?project=" + pid : ""),
    `<a class="btn sm" href="${qs(other)}">عرض ${CARD_DEF[other].title}</a> — كرت ${card === "steel" ? "الحديد" : "الأخشاب"} كما في الورق: أعمدة الأصناف ثابتة، والمبالغ لمستندات هذا الكرت فقط`,
    seg,
  ).replace('<div class="print-wrap">', manualPanel + '<div class="print-wrap">');
});
ACTIONS.goHref = (el) => go(el.dataset.h.replace(/^#/, ""));
ACTIONS.cardManual = (el) => {
  UI.de = null;
  go(`/rentals/${el.dataset.r}/${el.dataset.k}${el.dataset.k === "deliver" ? "?fill=manual" : ""}`);
};

/* ─── كشف دخول: الأخشاب بنموذجها والحديد بنموذجه، ويُطبعان معًا إن جمع الرد بينهما ─── */
const SHORT_LENS = [1, 1.5, 2, 2.5],
  LONG_LENS = [3, 4];
function timberReturnSheet(rn, c, r) {
  const lines = rn.lines.filter((l) => isTimber(l.pid));
  const mr = (len) => lines.filter((l) => { const p = byId(S.products, l.pid); return p.family === "مرابيع 8×8" && p.len === len; });
  const condTxt = (ls) => {
    const bad = ls.filter((l) => l.cond !== "GOOD");
    return ls.length ? (bad.length ? bad.map((l) => `${l.qty} ${COND_LABEL[l.cond]}`).join("، ") : "سليم") : "";
  };
  const ed = qEditing(rn);
  const qx = (l) => qCell(rn, rn.lines.indexOf(l), true);
  const row = (label, ls, len, bold) => {
    const n = ls.reduce((s, l) => s + l.qty, 0);
    if (ed && !bold && ls.length) return `<tr><td>${label}</td><td colspan="3">${ls.map(qx).join("")}</td></tr>`;
    return `<tr${bold ? ' style="background:#f5f7ff;font-weight:800"' : ""}><td>${label}</td><td class="num">${n || ""}</td><td class="num">${n ? nf2.format(len != null ? n * len : ls.reduce((s, l) => s + l.qty * byId(S.products, l.pid).len, 0)) : ""}</td><td style="font-size:11px">${bold ? "" : condTxt(ls)}</td></tr>`;
  };
  const shortLs = SHORT_LENS.flatMap(mr),
    longLs = LONG_LENS.flatMap(mr);
  const plyLs = (cm) => lines.filter((l) => { const p = byId(S.products, l.pid); return p.family.startsWith("بلايود") && Math.round(p.len * 100) === cm; });
  const ply = (cm) => (qEditing(rn) && plyLs(cm).length ? plyLs(cm).map((l) => qCell(rn, rn.lines.indexOf(l), true)).join("") : plyLs(cm).reduce((s, l) => s + l.qty, 0));
  const otherT = lines.filter((l) => { const p = byId(S.products, l.pid); return !(p.family === "مرابيع 8×8" && [...SHORT_LENS, ...LONG_LENS].includes(p.len)) && !p.family.startsWith("بلايود"); });
  const fmtM = (v) => nf2.format(v);
  return `<div class="print-sheet${docEditing(rn.id) ? " ps-editing" : ""}">${sheetHead(rn.no, "كشف دخول اخشاب")}
    <div class="ps-fields"><div>اسم العميل: <b>${esc(c.name)}</b></div><div>التاريخ: <b class="num">${fmtHijri(rn.at)}</b> هـ</div><div>اسم الكفيل: <b>${esc(c.guarantor || "")}</b></div><div>الموافق: <b class="num">${fmtDate(rn.at)}</b> م</div><div>اسم المندوب: <b>${esc(byId(S.reps, r.repId)?.name || "")}</b></div><div>شراء ${box(false)} &nbsp; إيجار ${box(true)} — عقد <b class="num">${r.no}</b></div></div>
    <table class="ps-table"><thead><tr><th rowspan="2">المقياس</th><th colspan="3">مرابيع 8×8</th><th rowspan="2" style="width:34%">ملاحظات</th></tr><tr><th>العدد</th><th>الكمية</th><th>الحالة</th></tr></thead>
    <tbody>${SHORT_LENS.map((L, i) => row(fmtM(L), mr(L), L).replace("</tr>", i === 0 ? `<td rowspan="9" style="text-align:right;vertical-align:top;font-size:12px">${otherT.map((l) => `${esc(byId(S.products, l.pid).name)}: ${ed ? qx(l) : `${l.qty} ${l.cond !== "GOOD" ? COND_LABEL[l.cond] : ""}`}`).join("<br>")}</td></tr>` : "</tr>")).join("")}
    ${row("إجمالي القصير", shortLs, null, true)}${LONG_LENS.map((L) => row(nf1(L) + "م", mr(L), L)).join("")}<tr><td style="height:26px"></td><td></td><td></td><td></td></tr>${row("إجمالي الطويل", longLs, null, true)}</tbody></table>
    <div style="margin-top:10px;font-weight:800;color:#1e3a8a">ملخص إجماليات</div>
    <table class="ps-table" style="margin-top:4px"><thead><tr><th colspan="2">مرابيــــع</th><th colspan="3">بلايود</th></tr><tr><th>ط</th><th>ق</th><th>50 سم</th><th>60 سم</th><th>70 سم</th></tr></thead>
    <tbody><tr><td class="num">${longLs.reduce((s, l) => s + l.qty, 0) || ""}</td><td class="num">${shortLs.reduce((s, l) => s + l.qty, 0) || ""}</td><td class="num">${ply(50) || ""}</td><td class="num">${ply(60) || ""}</td><td class="num">${ply(70) || ""}</td></tr></tbody></table>
    <div class="ps-line" style="margin-top:10px"><span>ملاحظات :</span><b>${[rn.fee ? `مبلغ الصيانة ${nf2.format(rn.fee / 100)} ريال` : "", docEditing(rn.id) ? dEd(rn, "notes", "ملاحظات") : esc(rn.notes || "")].filter(Boolean).join(" — ")}</b></div>
    ${addedNote(lines) ? `<div class="xs" style="margin-top:6px;color:#475569">${addedNote(lines)}</div>` : ""}
    ${rn.extra || ""}<div class="ps-sign"><div>العدد: ${dEd(rn, "counter", "مسؤول العدد")}</div><div>البوابة: ${dEd(rn, "gate", "مسؤول البوابة")}</div><div>اسم السائق: ${dEd(rn, "driver", "اسم السائق")}</div></div>${rn.isNew ? "" : tplStamp(rn.at)}${sheetFoot()}</div>`;
}
const nf1 = (v) => (Number.isInteger(v) ? v.toFixed(1) : String(v));

/* كشف دخول حديد: مصفوفة صنف × طول كما في النموذج (أصناف الحديد فقط) */
/** CR-015: كم من المرتجع كان من الإضافات على العقد */
const addedNote = (lines) => {
  const n = lines.filter((l) => l.add).reduce((a, l) => a + l.qty, 0);
  return n ? ` منها <b>${nf0.format(n)}</b> قطعة من الإضافات على العقد (أُغلقت أولًا).` : "";
};
function steelReturnSheet(rn, c, r) {
  const lines = rn.lines.filter((l) => !isTimber(l.pid));
  const steel = S.products.filter((p) => p.len && !isTimber(p.id));
  const fams = [...new Set(steel.map((p) => p.family))];
  const lens = [...new Set(steel.map((p) => p.len))].sort((a, b) => a - b);
  const ed = qEditing(rn);
  const cell = (fam, len) => lines.filter((l) => { const p = byId(S.products, l.pid); return p.family === fam && p.len === len; }).map((l) => ed ? qCell(rn, rn.lines.indexOf(l), true) : `${l.qty}${l.cond !== "GOOD" ? `<sup style="color:#b91c1c">${COND_LABEL[l.cond][0]}</sup>` : ""}`).join("+");
  const singles = lines.filter((l) => !byId(S.products, l.pid).len);
  return `<div class="print-sheet land${docEditing(rn.id) ? " ps-editing" : ""}">${sheetHead(rn.no, "كشف دخول حديد")}
    <div class="ps-fields"><div>اسم العميل: <b>${esc(c.name)}</b></div><div>التاريخ: <b class="num">${fmtHijri(rn.at)}</b> — الموافق <b class="num">${fmtDate(rn.at)}</b> م</div><div>اسم الكفيل: <b>${esc(c.guarantor || "")}</b>${c.guarantorId ? ` · <span class="num">${c.guarantorId}</span>` : ""}</div><div>اسم المندوب: <b>${esc(byId(S.reps, r.repId)?.name || "")}</b> · شراء ${box(false)} إيجار ${box(true)} — عقد <b class="num">${r.no}</b></div></div>
    <table class="ps-table"><thead><tr><th>صنف / طول</th>${lens.map((l) => `<th class="num">${l.toFixed(2)}</th>`).join("")}<th>ملاحظات</th></tr></thead><tbody>${fams.map((f) => `<tr><td style="font-weight:700;text-align:right">${esc(f)}</td>${lens.map((l) => `<td class="num">${cell(f, l)}</td>`).join("")}<td></td></tr>`).join("")}</tbody></table>
    ${singles.length ? `<table class="ps-table" style="margin-top:8px"><tr>${singles.map((l) => `<th>${esc(l.name)}</th>`).join("")}</tr><tr>${singles.map((l) => `<td class="num">${ed ? qCell(rn, rn.lines.indexOf(l), true) : `${l.qty} ${l.cond !== "GOOD" ? `(${COND_LABEL[l.cond]})` : ""}`}</td>`).join("")}</tr></table>` : ""}
    ${rn.notes || docEditing(rn.id) ? `<div class="ps-line" style="margin-top:8px"><span>ملاحظات :</span><b>${docEditing(rn.id) ? dEd(rn, "notes", "ملاحظات") : esc(rn.notes)}</b></div>` : ""}<div class="xs" style="margin-top:6px;color:#475569">الرموز: ي = يحتاج صيانة، ت = تالف، م = مفقود. الإجمالي: ${nf0.format(lines.reduce((a, l) => a + l.qty, 0))} قطعة.${addedNote(lines)}</div>
    ${rn.extra || ""}<div class="ps-sign"><div>مسؤول العدد: ${dEd(rn, "counter", "مسؤول العدد")}</div><div>مسؤول البوابة: ${dEd(rn, "gate", "مسؤول البوابة")}</div><div>السائق: ${dEd(rn, "driver", "اسم السائق")}<br>مبلغ الصيانة: <b class="num">${nf2.format(rn.fee / 100)}</b> ريال</div></div>${rn.isNew ? "" : tplStamp(rn.at)}${sheetFoot()}</div>`;
}

route("/print/rn/:id", [], ({ id }) => {
  const rn = byId(S.returns, id);
  const r = byId(S.rentals, rn.rentalId);
  if (!canSeeRental(ME, r)) throw new DomainError("خارج نطاق صلاحيتك");
  const c = byId(S.customers, rn.customerId);
  const hasT = rn.lines.some((l) => isTimber(l.pid)),
    hasS = rn.lines.some((l) => !isTimber(l.pid));
  const sheets = `${hasS ? steelReturnSheet(rn, c, r) : ""}${hasT ? timberReturnSheet(rn, c, r) : ""}`;
  return printWrap(sheets, "#/rentals/" + r.id, docEditing(rn.id) ? (UI.de.qe ? "عدّل الخانات المظللة على الكشف نفسه — ومنها العدد والحالة: المخزون والعقد يتصحّحان، والإيجار المفوتر يُعاد فوترته تلقائيًا" : "العقد مغلق: تُعدّل البيانات المكتوبة فقط") : hasS && hasT ? "هذا الرد فيه حديد وأخشاب: يُطبع على نموذجين كما في الورق (كشف دخول حديد + كشف دخول اخشاب)" : "", docEditActs("rn", rn));
});

/* ─── سندات دخول المواد (المرتجعات) — كشوف دخول الحديد والأخشاب في العمليات (CR-016 — طلب العميل 2026-12-08) ─── */
// كل كشف له أيقونته في القائمة (طلب العميل): /returns/steel و /returns/timber
route("/returns", [], (_, query) => returnsPage(["STEEL", "TIMBER"].includes(query.k) ? query.k : "all"));
route("/returns/steel", [], () => returnsPage("STEEL"));
route("/returns/timber", [], () => returnsPage("TIMBER"));
function returnsPage(k) {
  const u = ME;
  const all = S.returns.filter((rn) => canSeeRental(u, byId(S.rentals, rn.rentalId) || {}));
  const has = (rn, kind) => rn.lines.some((l) => (kind === "TIMBER" ? isTimber(l.pid) : !isTimber(l.pid)));
  const rows = all.filter((rn) => k === "all" || has(rn, k));
  const tab = (key, label) => `<a class="${k === key ? "on" : ""}" href="#/returns${key === "all" ? "" : "/" + key.toLowerCase()}">${label} <span class="chip">${all.filter((rn) => key === "all" || has(rn, key)).length}</span></a>`;
  return `${pageHead(k === "STEEL" ? "كشوف دخول الحديد" : k === "TIMBER" ? "كشوف دخول الأخشاب" : "سندات دخول المواد", "كل ما رجع من العملاء — يُطبع على كشف دخول الحديد أو كشف دخول الأخشاب كما في الورق، ويُعدّل من الكشف نفسه")}
  <div class="tabs-line">${tab("all", "الكل")}${tab("STEEL", "كشف دخول حديد")}${tab("TIMBER", "كشف دخول أخشاب")}</div>
  ${table(
    "returns-" + k,
    [
      { key: "no", label: "رقم السند", text: (rn) => rn.no, render: (rn) => `<a class="link num" href="#/print/rn/${rn.id}">${rn.no}</a>` },
      { key: "at", label: "التاريخ", value: (rn) => rn.at, text: (rn) => fmtDate(rn.at), render: (rn) => dateNum(rn.at) },
      { key: "kind", label: "النوع", text: (rn) => [has(rn, "STEEL") ? "حديد" : "", has(rn, "TIMBER") ? "أخشاب" : ""].filter(Boolean).join(" + "), render: (rn) => `${has(rn, "STEEL") ? '<span class="badge b-blue">حديد</span> ' : ""}${has(rn, "TIMBER") ? '<span class="badge b-amber">أخشاب</span>' : ""}` },
      { key: "ref", label: "العقد", text: (rn) => byId(S.rentals, rn.rentalId)?.no || "", render: (rn) => `<a class="link num" href="#/rentals/${rn.rentalId}">${byId(S.rentals, rn.rentalId)?.no || ""}</a>` },
      { key: "c", label: "العميل", text: (rn) => custName(rn.customerId), render: (rn) => esc(custName(rn.customerId)) + blMark(rn.customerId) },
      { key: "p", label: "المشروع", text: (rn) => projName(rn.projectId) },
      { key: "qty", label: "القطع", value: (rn) => rn.lines.reduce((a, l) => a + l.qty, 0), render: (rn) => int(rn.lines.reduce((a, l) => a + l.qty, 0)) },
      { key: "bad", label: "غير سليم", value: (rn) => rn.lines.filter((l) => l.cond !== "GOOD").reduce((a, l) => a + l.qty, 0), render: (rn) => { const n = rn.lines.filter((l) => l.cond !== "GOOD").reduce((a, l) => a + l.qty, 0); return n ? `<span class="badge b-red">${int(n)}</span>` : "—"; } },
      { key: "fee", label: "الصيانة", value: (rn) => rn.fee || 0, render: (rn) => (rn.fee ? sar(rn.fee) : "—") },
      { key: "notes", label: "ملاحظات", text: (rn) => rn.notes || "", render: (rn) => `<span class="small muted">${esc(rn.notes || "—")}</span>` },
    ],
    rows,
    { sort: "at", rowLink: (rn) => "/print/rn/" + rn.id },
  )}`;
}


/* ─── كروت حساب العملاء: أيقونة لكل كرت (حديد / أخشاب) — طلب العميل 2026-12-08 ─── */
// نفس صلاحية رؤية العميل: البائع يرى كروت عملائه فقط، والمالية والمالك كل العملاء
function cardsPage(card) {
  const def = CARD_DEF[card];
  const other = card === "steel" ? "timber" : "steel";
  const rows = S.customers
    .filter((c) => canSeeCustomer(ME, c))
    .map((c) => {
      const x = paperCardRows(c.id, null, card);
      const custody = x.tot.reduce((a, v) => a + v, 0) + Object.values(x.otherTot).reduce((a, v) => a + v, 0);
      return { c, rows: x.rows.length, balance: x.balance, custody, projects: S.projects.filter((p) => p.customerId === c.id) };
    })
    .filter((r) => r.rows > 0);
  const link = (cid, pid) => `#/print/statement/${cid}?card=${card}${pid ? "&project=" + pid : ""}`;
  return `${pageHead(def.title, "كرت كل عميل بأعمدة الورق نفسها: الكميات بالعهدة والمبالغ والرصيد — اضغط على العميل لفتح كرته، أو على المشروع لكرت المشروع وحده")}
  <div class="tabs-line"><a class="${card === "steel" ? "on" : ""}" href="#/cards/steel">${ic("cardSteel")} كرت حساب — حديد</a><a class="${card === "timber" ? "on" : ""}" href="#/cards/timber">${ic("cardTimber")} كرت حساب — أخشاب</a></div>
  ${table(
    "cards-" + card,
    [
      { key: "file", label: "رقم الملف", text: (r) => r.c.fileNo || r.c.code, render: (r) => `<span class="num">${esc(r.c.fileNo || r.c.code)}</span>` },
      { key: "name", label: "العميل", text: (r) => r.c.name, render: (r) => `<a class="link" href="${link(r.c.id)}">${esc(r.c.name)}</a>${blMark(r.c.id)}` },
      { key: "rep", label: "المندوب", text: (r) => byId(S.reps, r.c.repId)?.name || "—" },
      { key: "proj", label: "كرت المشروع", search: false, text: () => "", render: (r) => r.projects.map((p) => `<a class="chip click" href="${link(r.c.id, p.id)}">${esc(p.name)}</a>`).join(" ") || "—" },
      { key: "custody", label: "بالعهدة (قطع)", value: (r) => r.custody, render: (r) => (r.custody ? `<b>${int(r.custody)}</b>` : '<span class="faint">0</span>') },
      { key: "bal", label: "الرصيد", value: (r) => r.balance, render: (r) => `<b style="color:${r.balance > 0 ? "var(--red)" : "var(--green)"}">${sar(r.balance)}</b>` },
      { key: "open", label: "", search: false, text: () => "", render: (r) => `<a class="btn sm" href="${link(r.c.id)}">${ic(card === "steel" ? "cardSteel" : "cardTimber")}فتح الكرت</a>` },
    ],
    rows,
    { sort: "bal", rowLink: (r) => link(r.c.id).slice(1), filters: [{ key: "has", label: "العهدة", options: [["Y", "لديه معدات بالعهدة"], ["N", "لا شيء بالعهدة"]], match: (r, v) => (v === "Y" ? r.custody > 0 : r.custody <= 0) }] },
  )}
  <div class="small muted" style="margin-top:10px">العميل الذي لا يتعامل بـ${card === "steel" ? "الحديد" : "الأخشاب"} لا يظهر هنا — تجده في <a class="link" href="#/cards/${other}">${CARD_DEF[other].title}</a>.</div>`;
}
route("/cards", [], () => cardsPage("steel"));
route("/cards/steel", [], () => cardsPage("steel"));
route("/cards/timber", [], () => cardsPage("timber"));

/* ─── إدخال سند استلام وكشف دخول جديدين على الورقة نفسها (طلب العميل 2026-12-08: «يكون على الورقة نفسها») ───
   نفس ورقة السند المطبوع، وخاناتها تصير حقولًا. الحالة في UI.de مع isNew حتى تعمل خانات التعديل نفسها. */
const NEW_DOC = (kind, rid) => `__new_${kind}_${rid}`;
const neMoneyIn = (k, ph) => `<input class="ps-in" style="width:110px" id="ne-${k}" data-act-input="neMoney" data-k="${k}" value="${UI.de[k] ? (UI.de[k] / 100).toFixed(2) : ""}" placeholder="${ph}" inputmode="decimal">`;
function newDocCheck(r, kind) {
  if (!r || !canSeeRental(ME, r)) throw new DomainError("خارج نطاق صلاحيتك");
  if (["CLOSED", "CANCELLED"].includes(r.status)) throw new DomainError("العقد " + (r.status === "CLOSED" ? "مغلق" : "ملغى"));
  if (!can(ME, kind === "dn" ? "rentals.deliver" : "rentals.return")) throw new DomainError("ليست لديك صلاحية " + (kind === "dn" ? "التسليم" : "استلام المرتجع"));
}
function newDocActs() {
  return `${fillSeg("neFill", UI.de.fill)}<button class="btn success" data-act="neSave" data-label="حفظ">${ic("check")}${UI.de.kind === "dn" ? "حفظ سند الاستلام" : "حفظ كشف الدخول"}</button><button class="btn" data-act="neCancel">إلغاء</button>`;
}
function newDocWrap(sheet, r, note) {
  const warn = balWarn(UI.de.kind === "dn" ? "حفظ سند الاستلام يُخرج الكميات من المستودع ويزيد عهدة العميل وإيجاره المستحق (ورسوم النقل إن كُتبت)." : "حفظ كشف الدخول يُرجع الكميات للمستودع حسب حالتها وينقص عهدة العميل ويوقف إيجارها (ورسوم الصيانة والنقل إن كُتبت).");
  return printWrap(sheet, "#/rentals/" + r.id, note, newDocActs())
    .replace('<div class="print-wrap">', warn + '<div class="print-wrap">').replace(/<button class="btn primary" onclick="window.print\(\)">[\s\S]*?<\/button>/, "").replace(/<button[^>]*data-act="pdf[^"]*"[\s\S]*?<\/button>/, "");
}

route("/rentals/:id/deliver", [], ({ id }, query = {}) => {
  const r = byId(S.rentals, id);
  newDocCheck(r, "dn");
  const did = NEW_DOC("dn", r.id);
  const idx = r.lines.map((l, i) => i).filter((i) => r.lines[i].qty - r.lines[i].delivered > 0);
  if (!idx.length) throw new DomainError("سُلّمت كل كميات العقد");
  if (UI.de?.id !== did) UI.de = { kind: "dn", id: did, isNew: true, qe: true, r: r.id, idx, v: { receiver: "", driver: "", notes: "" }, q: idx.map((i) => r.lines[i].qty - r.lines[i].delivered), c: idx.map(() => null), transport: 0, key: newKey("dl"), fill: "auto" };
  if (query.fill === "manual" && UI.de.fill !== "manual" && !UI.de.touched) (UI.de.fill = "manual"), (UI.de.q = UI.de.q.map(() => 0)), (UI.de.touched = true);
  const d = { id: did, isNew: true, no: "جديد", kind: "RENTAL", refId: r.id, at: Date.now(), customerId: r.customerId, projectId: r.projectId, wh: r.wh, repName: byId(S.reps, r.repId)?.name || "", createdBy: ME.id, lines: idx.map((i) => { const l = r.lines[i]; const p = byId(S.products, l.pid); return { pid: l.pid, name: l.name, count: 0, meters: p?.len || 0, price: l.rate, max: l.qty - l.delivered }; }) };
  const extra = `<div class="ps-line"><span>أجرة النقل (قبل الضريبة)</span><b>${neMoneyIn("transport", "0.00")} ريال <span class="xs" style="font-weight:400;color:#64748b">— تصدر بها فاتورة «نقل» مستقلة</span></b></div>`;
  const sheet = dnSheet(d, r, extra).replace(/<div class="ps-line"><span>الإجمالي Total<\/span>[\s\S]*?<\/div>/, `<div class="ps-line"><span>المتبقي للتسليم على العقد</span><b>${d.lines.map((l) => `${esc(l.name)}: ${int(l.max)}`).join(" · ")}</b></div>`);
  return newDocWrap(sheet, r, `سند استلام جديد — عقد ${r.no}: «تعبئة تلقائية» تملأ «العدد» بالمتبقي على العقد، و«تعبئة يدوية» تتركه فارغًا تكتبه على الورقة نفسها، ثم احفظ`);
});

route("/rentals/:id/return", [], ({ id }, query = {}) => {
  const r = byId(S.rentals, id);
  newDocCheck(r, "rn");
  const did = NEW_DOC("rn", r.id);
  const pids = [...new Set(r.lines.map((l) => l.pid))].filter((pid) => r.lines.filter((l) => l.pid === pid).reduce((a, l) => a + l.delivered - l.returned, 0) > 0);
  if (!pids.length) throw new DomainError("لا توجد معدات بالموقع");
  if (UI.de?.id !== did) UI.de = { kind: "rn", id: did, isNew: true, qe: true, r: r.id, pids: [...pids], v: { counter: ME.name, gate: "", driver: "", notes: "" }, q: pids.map(() => 0), c: pids.map(() => "GOOD"), fee: 0, transport: 0, key: newKey("rn"), fill: "manual" };
  const de = UI.de;
  const onSite = (pid) => r.lines.filter((l) => l.pid === pid).reduce((a, l) => a + l.delivered - l.returned, 0);
  const rn = { id: did, isNew: true, no: "جديد", at: Date.now(), fee: de.fee, notes: "", lines: de.pids.map((pid) => ({ pid, name: byId(S.products, pid).name, qty: 0, cond: "GOOD", max: onSite(pid) })) };
  const c = byId(S.customers, r.customerId);
  const hasT = rn.lines.some((l) => isTimber(l.pid)),
    hasS = rn.lines.some((l) => !isTimber(l.pid));
  const extra = `<table class="ps-table" style="margin-top:8px"><tr><td>بالموقع الآن</td><td style="text-align:right;font-size:12px">${pids.map((pid) => `${esc(byId(S.products, pid).name)}: <b class="num">${int(onSite(pid))}</b>`).join(" · ")}</td></tr><tr><td>مبلغ الصيانة/التعويض</td><td style="text-align:right">${neMoneyIn("fee", "0.00")} ريال <span class="xs" style="color:#64748b">— فاتورة رسوم مستقلة</span></td></tr><tr><td>أجرة نقل المرتجع</td><td style="text-align:right">${neMoneyIn("transport", "0.00")} ريال</td></tr></table>`;
  const strip = (h) => h.replace(/<br>مبلغ الصيانة: <b class="num">[^<]*<\/b> ريال/, "");
  const sheets = `${hasS ? strip(steelReturnSheet({ ...rn, extra }, c, r)) : ""}${hasT ? timberReturnSheet({ ...rn, extra: hasS ? "" : extra }, c, r) : ""}`;
  return newDocWrap(sheets, r, `كشف دخول جديد — عقد ${r.no}: «تعبئة تلقائية» ترجّع كل الموجود بالموقع سليمًا، و«تعبئة يدوية» تكتب فيها العدد المرتجع وحالته على الكشف نفسه. «+» تضيف جزءًا من نفس الصنف بحالة أخرى (صيانة/تالف/مفقود)`);
});

/** كشف الدخول المكتوب على الورقة: صنف × (عدد، حالة) ← بنود العقد. يوزّع النظام كل صنف (الإضافات أولًا — BR-055) ثم الحالات بالترتيب: السليم أولًا */
function rnLinesFromDraft(r, pids, q, c) {
  const lines = [];
  const suggested = {};
  for (const pid of [...new Set(pids)]) {
    const parts = pids.map((p, k) => (p === pid ? { qty: q[k], cond: c[k] } : null)).filter((x) => x && x.qty > 0).sort((a, b) => (a.cond === "GOOD" ? 0 : 1) - (b.cond === "GOOD" ? 0 : 1));
    const total = parts.reduce((a, x) => a + x.qty, 0);
    if (!total) continue;
    const split = suggestReturnSplit(r, pid, total);
    if (split.length > 1 || r.lines.filter((l) => l.pid === pid).length > 1) split.forEach((x) => (suggested[x.idx] = x.qty));
    let pi = 0, left = parts[0].qty;
    for (const ch of split) {
      let need = ch.qty;
      while (need > 0) {
        const take = Math.min(need, left);
        const prev = lines.find((x) => x.idx === ch.idx && x.cond === parts[pi].cond);
        if (prev) prev.qty += take;
        else lines.push({ idx: ch.idx, qty: take, cond: parts[pi].cond });
        need -= take;
        left -= take;
        if (left === 0 && pi < parts.length - 1) left = parts[++pi].qty;
      }
    }
  }
  return { lines, suggested };
}
Object.assign(ACTIONS, {
  neMoney: (el) => (UI.de[el.dataset.k] = parseMoney(el.value)),
  neSplit: (el) => {
    const de = UI.de;
    const i = +el.dataset.i;
    de.pids.splice(i + 1, 0, de.pids[i]);
    de.q.splice(i + 1, 0, 0);
    de.c.splice(i + 1, 0, "MAINTENANCE");
    render();
  },
  // تلقائية: السند مملوء من النظام (المتبقي للتسليم / كل الموجود بالموقع سليمًا) — يدوية: خانات فارغة يكتبها الموظف
  neFill: (el) => {
    const de = UI.de;
    const r = byId(S.rentals, de.r);
    de.fill = el.dataset.k;
    const auto = de.fill === "auto";
    if (de.kind === "dn") de.q = de.idx.map((i) => (auto ? r.lines[i].qty - r.lines[i].delivered : 0));
    else {
      const seen = new Set();
      de.q = de.pids.map((pid) => (auto && !seen.has(pid) && seen.add(pid) ? r.lines.filter((l) => l.pid === pid).reduce((a, l) => a + l.delivered - l.returned, 0) : 0));
      de.c = de.pids.map(() => "GOOD");
    }
    render();
  },
  neCancel: () => {
    const rid = UI.de?.r;
    UI.de = null;
    go(rid ? "/rentals/" + rid : "/rentals");
  },
  neSave: (el) => {
    const de = UI.de;
    if (!de?.isNew) return;
    const bad = de.q.find((q) => !Number.isInteger(q) || q < 0);
    if (bad !== undefined) return toast("الكمية يجب أن تكون رقمًا صحيحًا موجبًا", "error");
    runAction(
      el,
      () => {
        const r = byId(S.rentals, de.r);
        let res;
        if (de.kind === "dn") {
          const lines = de.idx.map((idx, k) => ({ idx, qty: de.q[k] })).filter((x) => x.qty > 0);
          if (!lines.length) throw new DomainError("اكتب العدد المسلَّم في سطر واحد على الأقل");
          res = deliverRental(r.id, { lines, driver: de.v.driver, receiver: de.v.receiver, notes: (de.v.notes || "").trim(), transport: de.transport, idemKey: de.key }, ME);
        } else {
          const { lines, suggested } = rnLinesFromDraft(r, de.pids, de.q, de.c);
          if (!lines.length) throw new DomainError("اكتب العدد المرتجع في خانة واحدة على الأقل");
          res = returnRental(r.id, { lines, fee: de.fee, transport: de.transport, driver: de.v.driver, gate: de.v.gate, notes: (de.v.notes || "").trim(), counter: de.v.counter || ME.name, idemKey: de.key, suggested: Object.keys(suggested).length ? suggested : undefined }, ME);
        }
        if (UI.de === de) UI.de = null;
        return res;
      },
      (res) => {
        const doc = res.dn || res.rn;
        if (doc) setTimeout(() => go("/print/" + (res.dn ? "dn/" : "rn/") + doc.id));
        return res.duplicate ? "السند مسجل مسبقًا — لم يتكرر" : res.dn ? `تم حفظ سند الاستلام ${res.dn.no}${res.dn.transport ? " وفاتورة النقل" : ""}` : `تم حفظ كشف الدخول ${res.rn.no}${res.feeInvoice ? " وإصدار فاتورة الصيانة" : ""}`;
      },
    );
  },
});

/* ─── كشف حساب العميل تُنشئه المالية (خالد 2026-12-09: «كشف الحساب يسويه المالية») ───
   قائمة العملاء بأرصدتهم والإيجار غير المفوتر، ومنها «إنشاء الكشف» للعميل أو لمشروعه، ثم «إصدار فاتورة الإيجار» من الكشف نفسه */
route("/acct", [], () => {
  if (!CARD_EDITORS.includes(ME.role)) throw new DomainError("كشف الحساب تُنشئه المالية");
  const today = dayNo(Date.now());
  const rows = S.customers
    .map((c) => {
      const projects = S.projects.filter((p) => p.customerId === c.id);
      const unb = statementUnbilled(c.id, null, today).reduce((a, x) => a + x.total, 0);
      return { c, projects, balance: customerSummary(c.id).balance, unb, adv: advanceLeft(c.id), manual: (S.manualStatements || []).filter((m) => m.customerId === c.id).length, active: S.invoices.some((i) => i.customerId === c.id) || S.rentals.some((r) => r.customerId === c.id) };
    })
    .filter((r) => r.active);
  const link = (cid, pid) => `#/print/acct/${cid}${pid ? "?project=" + pid : ""}`;
  const nUnb = rows.filter((r) => r.unb > 0).length;
  return `${pageHead("كشف حساب عميل", "المالية تُنشئ الكشف بطريقتين: «تعبئة تلقائية» من حركات النظام (ومنه «إصدار فاتورة الإيجار»)، أو «تعبئة يدوية» تكتب فيها الأسطر على الكشف نفسه")}
  ${nUnb ? `<div class="alert warn" style="margin-bottom:14px">${ic("info")}<div><b class="num">${nUnb}</b> عميل عليه إيجار مستحق لم تصدر فاتورته — افتح كشفه وأصدر الفاتورة منه.</div></div>` : ""}
  ${table(
    "acct-list",
    [
      { key: "file", label: "رقم الملف", text: (r) => r.c.fileNo || r.c.code, render: (r) => `<span class="num">${esc(r.c.fileNo || r.c.code)}</span>` },
      { key: "name", label: "العميل", text: (r) => r.c.name, render: (r) => `<a class="link" href="${link(r.c.id)}">${esc(r.c.name)}</a>${blMark(r.c.id)}` },
      { key: "proj", label: "كشف المشروع", search: false, text: () => "", render: (r) => r.projects.map((p) => `<a class="chip click" href="${link(r.c.id, p.id)}">${esc(p.name)}</a>`).join(" ") || "—" },
      { key: "bal", label: "الرصيد (مدين)", value: (r) => r.balance, render: (r) => `<b style="color:${r.balance > 0 ? "var(--red)" : "var(--green)"}">${sar(r.balance)}</b>` },
      { key: "unb", label: "إيجار لم يُفوتر", value: (r) => r.unb, render: (r) => (r.unb ? `<b style="color:#b45309">${sar(r.unb)}</b>` : '<span class="faint">—</span>') },
      { key: "adv", label: "رصيد للعميل", value: (r) => r.adv, render: (r) => (r.adv ? `<b style="color:var(--green)">${sar(r.adv)}</b>` : '<span class="faint">—</span>') },
      { key: "open", label: "", search: false, text: () => "", render: (r) => `<span class="row" style="gap:4px;flex-wrap:nowrap"><a class="btn sm primary" href="${link(r.c.id)}" title="الكشف من حركات النظام">${ic("receipt")}تعبئة تلقائية</a><a class="btn sm" href="#/print/acct/${r.c.id}?mode=manual" title="المالية تكتب أسطر الكشف">${ic("edit")}تعبئة يدوية</a>${r.manual ? ` <span class="chip" title="كشوف يدوية محفوظة">${r.manual}</span>` : ""}</span>` },
    ],
    rows,
    { sort: "unb", rowLink: (r) => link(r.c.id).slice(1), filters: [{ key: "u", label: "الإيجار", options: [["Y", "عليه إيجار لم يُفوتر"], ["N", "مفوتر بالكامل"]], match: (r, v) => (v === "Y" ? r.unb > 0 : r.unb <= 0) }] },
  )}`;
});
