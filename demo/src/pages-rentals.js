/* ═══════════ الإيجار: عقد جديد، القائمة، التفاصيل (تسليم / كشف دخول / فوترة / تأمين) ═══════════ */
"use strict";

function rentState(query) {
  if (!UI.rent) UI.rent = { lines: [], wh: "w1", basis: "MONTHLY", periods: 1, mode: "FIXED", discount: 0, deposit: 0, start: isoDay(Date.now()), repId: null, notes: "", q: "", cat: "all", key: newKey("rent") };
  { const ws = userWarehouses(ME, "rental"); if (ws.length && !ws.some((w) => w.id === UI.rent.wh)) UI.rent.wh = ws[0].id; }
  if (query.customer && UI.rent._qc !== query.customer) {
    UI.rent._qc = query.customer;
    UI.rent.customerId = query.customer;
    UI.rent.projectId = query.project || null;
  }
  return UI.rent;
}
route("/rentals/new", ["rentals.create"], (_, query) => {
  const R = rentState(query);
  const lines = R.lines.map((l) => ({ ...l, rate: l.rate ?? rateFor(byId(S.products, l.pid), R.basis) }));
  const est = rentalEstimate(lines, Math.max(1, R.periods), R.discount, S.settings.vatRate);
  const days = R.periods * BASIS_DAYS[R.basis];
  const rate = S.settings.vatRate;
  const U = BASIS_UNIT[R.basis];
  const rows = lines
    .map((l, i) => {
      const p = byId(S.products, l.pid);
      const av = bal(p.id, R.wh).AVAILABLE;
      const lt = est.lineTotals[i];
      return `<tr>
        <td class="num">${p.sku}</td>
        <td><b class="small">${esc(p.name)}</b>${l.qty > av ? `<div class="xs" style="color:var(--red)">يتجاوز المتاح (${av})</div>` : ""}</td>
        <td class="small">${esc(p.unit || "قطعة")}</td>
        <td><input class="input cell" id="rqty-${i}" value="${l.qty}" inputmode="numeric" data-act-input="rentQtyIn" data-i="${i}"></td>
        <td><input class="input cell" id="rrate-${i}" value="${(l.rate / 100).toFixed(2)}" inputmode="decimal" data-act-input="rentRate" data-i="${i}" title="صفر للأصناف المرافقة المجانية"></td>
        <td class="num">${R.periods} ${U}</td>
        <td class="num">${money(lt)}</td>
        <td class="num small">${rate}%</td>
        <td class="num">${money(vatOf(lt, rate))}</td>
        <td class="num"><b>${money(lt + vatOf(lt, rate))}</b></td>
        <td><button class="btn sm ghost danger" data-act="rentDel" data-i="${i}" title="حذف السطر">${ic("x")}</button></td></tr>`;
    })
    .join("");
  return `${pageHead("عقد إيجار — مباشر", "عبّئ رأس العقد ثم اكتب كود الصنف في الجدول", `<button class="btn" data-act="rentReset">${ic("refresh")}بدء من جديد</button>`)}
  <div class="win"><div class="win-head">
    <div class="win-colm">
      ${winF("تاريخ البداية", `<input type="date" class="input" value="${R.start}" data-act-change="rentStart">`)}
      ${winF("رقم العقد", winRO('<span class="num">AUTO</span>'))}
      ${winF("المستودع", `<select class="select" data-act-change="rentWh">${whOptions(R.wh, "rental")}</select>`)}
      ${winF("نوع الحركة", winRO("تأجير"))}
      ${winF("العميل *", custCompact(R, "rent"))}
      ${winF("الموقع / المشروع *", projField(R, "rent"))}
    </div>
    <div class="win-colm">
      ${winF("أساس التسعير", `<select class="select" data-act-change="rentBasisSel">${["DAILY", "WEEKLY", "MONTHLY"].map((k) => `<option value="${k}" ${R.basis === k ? "selected" : ""}>${BASIS_LABEL[k]}</option>`).join("")}</select>`)}
      ${winF(`المدة (${U})`, `<div class="row" style="gap:8px"><input class="input" style="width:90px" id="rper" value="${R.periods}" inputmode="numeric" data-act-input="rentPerIn"><span class="small muted">= ${days} يوم · ينتهي ${fmtDate(parseDay(R.start) + days * DAY)}</span></div>`)}
      ${winF("نمط الفوترة", `<select class="select" data-act-change="rentModeSel"><option value="FIXED" ${R.mode === "FIXED" ? "selected" : ""}>مدة محددة — فاتورة عند العقد</option><option value="OPEN" ${R.mode === "OPEN" ? "selected" : ""}>مفتوح — يُحسب من كشف الحساب</option></select>`)}
      ${winF("نوع السعر", winRO("السعر غير شامل الضريبة"))}
      ${winF("التأمين (ر.س)", `<input class="input" id="rdep" value="${R.deposit ? (R.deposit / 100).toFixed(2) : ""}" data-act-input="rentDep" placeholder="0.00" inputmode="decimal">`)}
      ${winF("المندوب", `<select class="select" data-act-change="rentRep"><option value="">مندوب العميل الافتراضي</option>${S.reps.map((r) => `<option value="${r.id}" ${R.repId === r.id ? "selected" : ""}>${esc(r.name)}</option>`).join("")}</select>`)}
      ${winF("ملاحظات", `<input class="input" id="rnotes" value="${esc(R.notes)}" data-act-input="rentNotes" placeholder="اختياري">`)}
    </div>
  </div>${custAlerts(R)}</div>
  <div class="win" style="margin-top:14px"><div class="win-tw"><table class="win-t"><thead>
    <tr><th rowspan="2">كود الصنف</th><th rowspan="2">اسم الصنف</th><th rowspan="2">وحدة القياس</th><th rowspan="2">عدد القطع</th><th rowspan="2">السعر / ${U}</th><th rowspan="2">المدة</th><th rowspan="2">صافي المبلغ</th><th colspan="2">ضريبة القيمة المضافة</th><th rowspan="2">الإجمالي</th><th rowspan="2"></th></tr>
    <tr><th>المعدل</th><th>القيمة</th></tr></thead>
    <tbody>${rows || `<tr><td colspan="11" class="faint small" style="text-align:center;padding:14px">اكتب كود الصنف أو اسمه في الخانة تحت الجدول</td></tr>`}</tbody>
    <tfoot><tr><td colspan="3">${lines.length} سطر</td><td class="num">${nf0.format(lines.reduce((a, l) => a + l.qty, 0))}</td><td colspan="2"></td><td class="num">${money(est.gross)}</td><td></td><td class="num">${money(vatOf(est.gross, rate))}</td><td class="num">${money(est.gross + vatOf(est.gross, rate))}</td><td></td></tr></tfoot>
  </table></div><div class="win-entry"><label class="small bold">إضافة صنف</label>${codeEntry(R, "rent", (p) => rateFor(p, R.basis))}</div></div>
  <div class="win-foot"><div class="card pos-summary win-sum"><div class="card-b">
    <div class="sum-row"><span class="muted">الإجمالي (${R.periods} ${U})</span><span>${money(est.gross)}</span></div>
    <div class="sum-row"><span class="muted">خصم</span><input class="input" style="width:110px;height:30px" id="rdisc" value="${R.discount ? (R.discount / 100).toFixed(2) : ""}" placeholder="0.00" data-act-input="rentDisc"></div>
    <div class="sum-row"><span class="muted">صافي المبلغ (الوعاء الضريبي)</span><span>${money(est.taxable)}</span></div>
    <div class="sum-row"><span class="muted">ضريبة ${rate}%</span><span>${money(est.vat)}</span></div>
    <div class="sum-row total"><span>قيمة العقد</span><span>${sar(est.total)}</span></div>
    ${R.deposit ? `<div class="sum-row"><span class="muted">+ تأمين مسترد (ليس إيرادًا)</span><span>${money(R.deposit)}</span></div>` : ""}
    <div class="alert info" style="margin-top:10px">${ic("info")}<div>${R.mode === "FIXED" ? "تصدر فاتورة بقيمة العقد عند الاعتماد. لو بقيت المعدات بعد المدة تُحسب الأيام الزائدة لكل قطعة." : "لا تصدر فاتورة الآن. الأجرة تُحسب يوميًا بالقطعة الموجودة بالموقع وتظهر في كشف الحساب."} تُحجز الكميات الآن وتنتقل إلى «مؤجر» عند التسليم.</div></div>
    <button class="btn primary lg" style="width:100%;margin-top:12px" data-act="rentConfirm" data-label="تفعيل العملية">${ic("check")}تفعيل العملية</button>
  </div></div></div>`;
});
Object.assign(ACTIONS, {
  rentCq: (el) => ((UI.rent.cq = el.value), render()),
  rentPickCustomer: (el) => {
    UI.rent.customerId = el.dataset.c;
    const ps = S.projects.filter((p) => p.customerId === el.dataset.c);
    UI.rent.projectId = ps.length === 1 ? ps[0].id : null;
    UI.rent.cq = "";
    render();
  },
  rentClearCustomer: () => ((UI.rent.customerId = null), (UI.rent.projectId = null), render()),
  rentProject: (el) => ((UI.rent.projectId = el.value || null), render()),
  rentBasis: (el) => {
    UI.rent.basis = el.dataset.k;
    UI.rent.lines.forEach((l) => (l.rate = undefined));
    render();
  },
  rentPer: (el) => ((UI.rent.periods = Math.max(1, UI.rent.periods + +el.dataset.d)), render()),
  rentPerIn: (el) => ((UI.rent.periods = Math.max(1, parseInt(toLatin(el.value), 10) || 1)), render()),
  rentMode: (el) => ((UI.rent.mode = el.dataset.k), render()),
  rentStart: (el) => ((UI.rent.start = el.value), render()),
  rentWh: (el) => ((UI.rent.wh = el.value), render()),
  rentRep: (el) => (UI.rent.repId = el.value || null),
  rentDep: (el) => ((UI.rent.deposit = parseMoney(el.value)), render()),
  rentNotes: (el) => (UI.rent.notes = el.value),
  rentQ: (el) => ((UI.rent.q = el.value), render()),
  rentCat: (el) => ((UI.rent.cat = el.dataset.k), render()),
  rentAdd: (el) => {
    const l = UI.rent.lines.find((x) => x.pid === el.dataset.p);
    if (l) l.qty += 1;
    else UI.rent.lines.push({ pid: el.dataset.p, qty: 1 });
    UI.rent.code = "";
    render();
    const f = document.getElementById("rqty-" + UI.rent.lines.findIndex((x) => x.pid === el.dataset.p));
    if (f && f.select) (f.focus(), f.select());
  },
  rentCode: (el) => ((UI.rent.code = el.value), render()),
  rentBasisSel: (el) => {
    UI.rent.basis = el.value;
    UI.rent.lines.forEach((l) => (l.rate = undefined));
    render();
  },
  rentModeSel: (el) => ((UI.rent.mode = el.value), render()),
  rentQty: (el) => {
    const l = UI.rent.lines[+el.dataset.i];
    l.qty = Math.max(1, l.qty + +el.dataset.d);
    render();
  },
  rentQtyIn: (el) => ((UI.rent.lines[+el.dataset.i].qty = Math.max(1, parseInt(toLatin(el.value).replace(/\D/g, ""), 10) || 1)), render()),
  rentRate: (el) => ((UI.rent.lines[+el.dataset.i].rate = parseMoney(el.value)), render()),
  rentDel: (el) => (UI.rent.lines.splice(+el.dataset.i, 1), render()),
  rentDisc: (el) => ((UI.rent.discount = parseMoney(el.value)), render()),
  rentReset: () => confirmDialog("بدء عقد جديد", "سيتم تفريغ البيانات المدخلة.", () => ((UI.rent = null), render()), { danger: false }),
  rentConfirm: (el) => {
    const R = UI.rent;
    runAction(
      el,
      () => {
        const res = createRental({ customerId: R.customerId, projectId: R.projectId, wh: R.wh, basis: R.basis, periods: R.periods, mode: R.mode, lines: R.lines.map((l) => ({ pid: l.pid, qty: l.qty, rate: l.rate })), discount: R.discount, deposit: R.deposit, start: parseDay(R.start) + 9 * 3600000, repId: R.repId, notes: R.notes, idemKey: R.key }, ME);
        UI.rent = null;
        location.hash = "#/rentals/" + res.rental.id;
        return res;
      },
      (res) => (res.duplicate ? "هذا العقد سُجل مسبقًا — لم يتكرر" : "تم اعتماد عقد الإيجار وحجز المعدات"),
    );
  },
});

/* ─── قائمة الإيجارات ─── */
route("/rentals", [], (_, query) => {
  const u = ME;
  let rows = S.rentals.filter((r) => canSeeRental(u, r));
  if (query.f === "active") rows = rows.filter((r) => ["ACTIVE", "PARTIALLY_RETURNED"].includes(rentalStatusCalc(r)));
  if (query.f === "late") rows = rows.filter(isRentalOverdue);
  if (query.f === "unsettled") rows = rows.filter((r) => rentalStatusCalc(r) === "RETURNED" && (S.invoices.filter((i) => i.refId === r.id).some((i) => invRemaining(i) > 0) || depositHeld(r.id) > 0));
  const onSite = (r) => r.lines.reduce((a, l) => a + l.delivered - l.returned, 0);
  const toDeliver = S.rentals.filter((r) => canSeeRental(u, r) && r.lines.some((l) => l.delivered < l.qty) && rentalStatusCalc(r) !== "RETURNED");
  return `${pageHead(u.role === "WAREHOUSE" ? "التسليم والمرتجعات" : u.role === "SELLER" ? "إيجاراتي" : "الإيجارات", query.f ? `فلتر: ${{ active: "نشطة بالمواقع", late: "تجاوزت مدتها", unsettled: "غير مسوّاة" }[query.f]} · <a class="link" href="#/rentals">إزالة الفلتر</a>` : `${rows.length} عقد`, `${CARD_EDITORS.includes(u.role) ? `<button class="btn" data-act="autoBillNow" title="آخر تنفيذ: ${esc(S.autoBill?.month || "—")}">${ic("file")}الفوترة الشهرية</button>` : ""}${can(u, "rentals.create") ? `<a class="btn primary" href="#/rentals/new">${ic("plus")}إيجار جديد</a>` : ""}`)}
  ${toDeliver.length && can(u, "rentals.deliver") ? `<div class="alert info" style="margin-bottom:14px">${ic("truck")}<div><b>${toDeliver.length} عقد ينتظر التسليم</b>: ${toDeliver.slice(0, 4).map((r) => `<a class="link" href="#/rentals/${r.id}">${r.no}</a>`).join(" · ")}</div></div>` : ""}
  ${table(
    "rentals",
    [
      { key: "no", label: "رقم العقد", text: (r) => r.no, render: (r) => `<a class="link num" href="#/rentals/${r.id}">${r.no}</a>` },
      { key: "at", label: "التاريخ", value: (r) => r.at, text: (r) => fmtDate(r.at), render: (r) => dateNum(r.at) },
      { key: "c", label: "العميل", text: (r) => custName(r.customerId), render: (r) => esc(custName(r.customerId)) + blMark(r.customerId) },
      { key: "p", label: "المشروع", text: (r) => projName(r.projectId) },
      { key: "basis", label: "التسعير", text: (r) => `${BASIS_LABEL[r.basis]} × ${r.periods} · ${r.mode === "FIXED" ? "محدد" : "مفتوح"}` },
      { key: "end", label: "نهاية المدة", value: (r) => r.endDay, text: (r) => fmtDate(dayStart(r.endDay)), render: (r) => dateNum(dayStart(r.endDay)) },
      { key: "qty", label: "مسلم / مرتجع", value: (r) => r.lines.reduce((a, l) => a + l.delivered, 0), render: (r) => `${int(r.lines.reduce((a, l) => a + l.delivered, 0))} / ${int(r.lines.reduce((a, l) => a + l.returned, 0))}` },
      { key: "site", label: "بالموقع", value: onSite, render: (r) => `<b>${int(onSite(r))}</b>` },
      { key: "acc", label: "المستحق حتى اليوم", value: rentalAccruedToDate, render: (r) => sar(rentalAccruedToDate(r)) },
      { key: "inv", label: "المفوتر", value: rentalInvoiced, render: (r) => sar(rentalInvoiced(r)) },
      { key: "seller", label: "البائع", text: (r) => userName(r.sellerId) },
      { key: "st", label: "الحالة", text: (r) => (isRentalOverdue(r) ? "متأخر" : BADGES[rentalStatusCalc(r)][0]), render: rentalBadge },
    ],
    rows,
    {
      sort: "at",
      rowLink: (r) => "/rentals/" + r.id,
      hidden: ["seller", "basis"],
      filters: [{ key: "st", label: "الحالة", options: [["RESERVED", "محجوز"], ["ACTIVE", "نشط"], ["PARTIALLY_RETURNED", "مرتجع جزئيًا"], ["RETURNED", "مُسترجع"]], match: (r, v) => rentalStatusCalc(r) === v }],
      footer: (c, data) => (c.key === "site" ? int(data.reduce((a, r) => a + onSite(r), 0)) : c.key === "inv" ? sar(data.reduce((a, r) => a + rentalInvoiced(r), 0)) : c.key === "no" ? "الإجمالي" : ""),
    },
  )}`;
});

/* ─── تفاصيل العقد ─── */
route("/rentals/:id", [], ({ id }) => {
  const r = byId(S.rentals, id);
  if (!r) return emptyBox("العقد غير موجود");
  if (!canSeeRental(ME, r)) throw new DomainError("هذا العقد خارج نطاق صلاحيتك");
  const invs = S.invoices.filter((i) => i.refId === r.id);
  const dns = S.deliveries.filter((d) => d.refId === r.id);
  const rns = S.returns.filter((x) => x.rentalId === r.id);
  const deps = S.deposits.filter((d) => d.rentalId === r.id);
  const st = rentalStatusCalc(r);
  const accrued = rentalAccruedToDate(r);
  const invoiced = rentalInvoiced(r);
  const paid = invs.reduce((a, i) => a + invPaid(i), 0);
  const unb = rentalUnbilled(r);
  const today = dayNo(Date.now());
  const onSite = r.lines.reduce((a, l) => a + l.delivered - l.returned, 0);
  const open = !["CLOSED", "CANCELLED"].includes(r.status);
  const canDeliver = open && can(ME, "rentals.deliver") && r.lines.some((l) => l.delivered < l.qty) && st !== "RETURNED";
  const canClose = open && canAny(ME, "rentals.bill") && onSite === 0 && r.lines.some((l) => l.delivered > 0);
  const canCancel = open && ME.role === "OWNER" && r.lines.every((l) => l.delivered === 0);
  const canReturn = can(ME, "rentals.return") && onSite > 0;
  return `${pageHead(`عقد إيجار ${r.no}`, `${esc(custName(r.customerId))} · مشروع <b>${esc(projName(r.projectId))}</b> · ${BASIS_LABEL[r.basis]} × ${r.periods} ${BASIS_UNIT[r.basis]} (${r.mode === "FIXED" ? "مدة محددة" : "مفتوح"})`, `${rentalBadge(r)}${canDeliver ? `<button class="btn primary" data-act="deliver" data-r="${r.id}">${ic("truck")}تسليم للعميل</button>` : ""}${canReturn ? `<button class="btn primary" data-act="returnNote" data-r="${r.id}">${ic("undo")}كشف دخول (مرتجع)</button>` : ""}${open && can(ME, "rentals.create") && canSeeRental(ME, r) ? `<button class="btn" data-act="addRental" data-r="${r.id}">${ic("plus")}إضافة كمية</button>` : ""}${canClose ? `<button class="btn success" data-act="closeRental" data-r="${r.id}">${ic("checkc")}إغلاق العقد</button>` : ""}${canCancel ? `<button class="btn danger" data-act="cancelRental" data-r="${r.id}">${ic("ban")}إلغاء العقد</button>` : ""}${open && can(ME, "rentals.bill") && unb.gross > 0 ? `<button class="btn" data-act="billRental" data-r="${r.id}">${ic("file")}فوترة حتى اليوم (${nf2.format(unb.gross / 100)})</button>` : ""}`, `<a href="#/rentals">الإيجارات</a> / ${r.no}`)}
  ${r.status === "CANCELLED" ? `<div class="alert danger" style="margin-bottom:14px">${ic("ban")}<div><b>العقد ملغى</b> — ${esc(r.cancelReason || "")}. فُك حجز المعدات وأُلغيت فاتورته بإشعار دائن.</div></div>` : ""}${r.status === "CLOSED" ? `<div class="alert ok" style="margin-bottom:14px">${ic("checkc")}<div><b>العقد مغلق</b> في ${fmtDate(r.closedAt)} — رُدت المعدات وفُوترت كل الأيام وفُك حجز ما لم يُسلَّم.</div></div>` : ""}${isRentalOverdue(r) ? `<div class="alert danger" style="margin-bottom:14px">${ic("alert")}<div>انتهت مدة العقد في ${fmtDate(dayStart(r.endDay))} وما زالت ${onSite} قطعة بالموقع — تُحتسب الأيام الزائدة بالقطعة × اليوم.</div></div>` : ""}
  ${st === "RETURNED" && invs.some((i) => invRemaining(i) > 0) ? `<div class="alert warn" style="margin-bottom:14px">${ic("info")}<div><b>المعدات رُدّت بالكامل والعهدة صفر — لكن الدين المالي باقٍ:</b> ${nf2.format(invs.reduce((a, i) => a + invRemaining(i), 0) / 100)} ر.س حتى قبضه.</div></div>` : ""}
  <div class="split-box">
    <div class="card card-b"><div class="row between"><b>${ic("box").replace("<svg", '<svg style="width:16px;height:16px;vertical-align:-3px"')} المعدات (العهدة)</b><span class="chip">قطع</span></div>
      <div class="grid g4" style="margin-top:10px"><div><div class="muted small">مطلوب</div><div class="big-num num">${r.lines.reduce((a, l) => a + l.qty, 0)}</div></div><div><div class="muted small">مسلّم</div><div class="big-num num">${r.lines.reduce((a, l) => a + l.delivered, 0)}</div></div><div><div class="muted small">مرتجع</div><div class="big-num num">${r.lines.reduce((a, l) => a + l.returned, 0)}</div></div><div><div class="muted small">بالموقع الآن</div><div class="big-num num" style="color:var(--brand)">${onSite}</div></div></div></div>
    <div class="card card-b"><div class="row between"><b>${ic("wallet").replace("<svg", '<svg style="width:16px;height:16px;vertical-align:-3px"')} المال</b><span class="chip">ر.س</span></div>
      <div class="grid g4" style="margin-top:10px"><div><div class="muted small">قيمة العقد</div><div class="bold">${money(r.est.total)}</div></div><div><div class="muted small">المستحق حتى اليوم</div><div class="bold">${money(accrued + Math.round((accrued * r.rate) / 100))}</div><div class="xs faint">قبل الضريبة ${money(accrued)}</div></div><div><div class="muted small">المفوتر / المدفوع</div><div class="bold">${money(invoiced)} / ${money(paid)}</div></div><div><div class="muted small">المتبقي على الفواتير</div><div class="bold" style="color:var(--red)">${money(invoiced - paid)}</div></div></div></div>
  </div>
  <div class="card" style="margin-top:14px"><div class="card-h"><h3>بنود العقد — الكمية المعلّقة على كل بند</h3></div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>الصنف</th><th>السعر / ${BASIS_UNIT[r.basis]}</th><th>مطلوب</th><th>مسلّم</th><th>مرتجع</th><th>بالموقع</th><th>قطعة × يوم حتى اليوم</th><th>المستحق</th><th>مفوتر حتى</th></tr></thead><tbody>${r.lines
    .map((l, i) => {
      const ev = lineEvents(r.id, i);
      const first = ev.length ? Math.min(...ev.map((e) => e.day)) : today;
      const pd = pieceDays(ev, first, today + 1);
      const ad = l.addition;
      const tag = ad ? `<div class="xs" style="margin-top:2px"><span class="badge b-blue">إضافة ${fmtDate(ad.at)}</span> ${ad.pricing === "CUSTOM" ? "سعر خاص" : "بنفس سعر العقد"}${ad.endDay ? ` · حتى ${fmtDate(dayStart(ad.endDay))}` : ""}</div>` : "";
      return `<tr><td><a class="link" href="#/inventory/${l.pid}">${esc(l.name)}</a>${tag}</td><td>${money(l.rate)}${l.basis && l.basis !== r.basis ? ` <span class="xs muted">/ ${BASIS_UNIT[l.basis]}</span>` : ""}</td><td>${int(l.qty)}</td><td>${int(l.delivered)}</td><td>${int(l.returned)}</td><td><b>${int(l.delivered - l.returned)}</b></td><td>${int(pd)}</td><td>${money(Math.round((pd * l.rate) / lineDays(r, l)))}</td><td>${l.billedThrough ? dateNum(dayStart(l.billedThrough)) : "—"}</td></tr>`;
    })
    .join("")}</tbody></table></div></div>
  <div class="grid g3" style="margin-top:14px">
    <div class="card"><div class="card-h"><h3>سندات استلام المواد (تأجير)</h3></div><div class="card-b">${dns.map((d) => `<a class="row between" style="padding:5px 0" href="#/print/dn/${d.id}"><span class="link num">${d.no}</span><span class="small">${int(d.lines.reduce((a, l) => a + l.count, 0))} قطعة · ${dateNum(d.at)}</span></a>`).join("") || emptyBox("لم يتم التسليم بعد", "truck")}</div></div>
    <div class="card"><div class="card-h"><h3>كشوف الدخول (المرتجعات)</h3></div><div class="card-b">${rns.map((x) => `<a class="row between" style="padding:5px 0" href="#/print/rn/${x.id}"><span class="link num">${x.no}</span><span class="small">${int(x.lines.reduce((a, l) => a + l.qty, 0))} قطعة · ${dateNum(x.at)}${x.fee ? ` · صيانة ${money(x.fee)}` : ""}</span></a><div class="xs muted">${x.lines.map((l) => `${esc(l.name)}: ${l.qty} ${COND_LABEL[l.cond]}`).join(" · ")}</div>`).join("") || emptyBox("لا مرتجعات", "undo")}</div></div>
    <div class="card"><div class="card-h"><h3>الفواتير</h3></div><div class="card-b">${invs.map((i) => `<a class="row between" style="padding:5px 0" href="#/invoices/${i.id}"><span><span class="link num">${i.no}</span> <span class="xs muted">${i.kind === "FEES" ? "رسوم صيانة" : i.periodFrom ? `${fmtDate(i.periodFrom)} ← ${fmtDate(i.periodTo)}` : ""}</span></span><span>${money(i.total)} ${badge(invStatus(i))}</span></a>`).join("") || emptyBox("لا فواتير بعد", "file")}</div></div>
    <div class="card"><div class="card-h"><h3>التأمين</h3>${can(ME, "deposits") ? `<div class="row"><button class="btn sm" data-act="deposit" data-r="${r.id}" data-k="RECEIVED">قبض</button>${depositHeld(r.id) > 0 ? `<button class="btn sm" data-act="deposit" data-r="${r.id}" data-k="REFUNDED">رد</button><button class="btn sm danger" data-act="deposit" data-r="${r.id}" data-k="FORFEITED">حسم</button>` : ""}</div>` : ""}</div><div class="card-b"><div class="row between"><span class="muted">المطلوب</span><b>${sar(r.deposit)}</b></div><div class="row between"><span class="muted">المحتفظ به الآن</span><b>${sar(depositHeld(r.id))}</b></div>${deps.map((d) => `<div class="xs muted" style="margin-top:4px">${{ RECEIVED: "قبض", REFUNDED: "رد", FORFEITED: "حسم" }[d.kind]} ${money(d.amount)} · ${esc(accName(d.accountId))} · ${fmtDate(d.at)}</div>`).join("")}<div class="xs faint" style="margin-top:6px">التأمين التزام على المؤسسة وليس إيرادًا.</div></div></div>
    <div class="card"><div class="card-h"><h3>البيانات</h3></div><div class="card-b col" style="gap:6px"><div class="row between"><span class="muted">العميل</span><a class="link" href="#/customers/${r.customerId}?project=${r.projectId}">${esc(custName(r.customerId))}</a></div><div class="row between"><span class="muted">البائع</span><b>${esc(userName(r.sellerId))}</b></div><div class="row between"><span class="muted">المندوب</span><b>${esc(byId(S.reps, r.repId)?.name || "—")}</b></div><div class="row between"><span class="muted">البداية / النهاية</span><b class="num">${fmtDate(dayStart(r.startDay))} — ${fmtDate(dayStart(r.endDay))}</b></div><div class="row between"><span class="muted">المستودع</span><b>${esc(whName(r.wh))}</b></div></div></div>
    <div class="card"><div class="card-h"><h3>الخط الزمني</h3></div><div class="card-b">${timelineFor([r.id])}</div></div>
  </div>`;
});

function deliverModal(r) {
  const st = (UI.dl ||= { r: r.id, qty: r.lines.map((l) => l.qty - l.delivered), driver: "", receiver: "", key: newKey("dl") });
  return `<div class="alert info" style="margin-bottom:12px">${ic("truck")}<div>يُنشأ سند استلام مواد مصنّف «تأجير» مرتبط بالعقد، وتنتقل الكميات من «محجوز» إلى «مؤجر» وتدخل عهدة مشروع <b>${esc(projName(r.projectId))}</b>.</div></div>
  <table class="tbl"><thead><tr><th>الصنف</th><th>المتبقي للتسليم</th><th>الكمية المسلمة الآن</th></tr></thead><tbody>${r.lines.map((l, i) => `<tr><td>${esc(l.name)}</td><td>${int(l.qty - l.delivered)}</td><td><input class="input" style="width:100px;height:32px" id="dlq-${i}" value="${st.qty[i]}" data-act-input="dlQty" data-i="${i}"></td></tr>`).join("")}</tbody></table>
  <div class="form-grid" style="margin-top:12px"><div class="field"><label>اسم السائق</label><input class="input" id="dldrv" value="${esc(st.driver)}" data-act-input="dlDriver"></div><div class="field"><label>المستلم بالموقع</label><input class="input" id="dlrcv" value="${esc(st.receiver)}" data-act-input="dlRcv"></div><div class="field full"><label>ملاحظات السند</label><input class="input" id="dlnotes" value="${esc(st.notes || "")}" data-act-input="dlNotes" placeholder="اختياري — تظهر على سند الاستلام المطبوع"></div><div class="field"><label>أجرة النقل (ر.س، قبل الضريبة)</label><input class="input" id="dltr" value="${st.transport ? (st.transport / 100).toFixed(2) : ""}" placeholder="0.00" inputmode="decimal" data-act-input="dlTr"><span class="hint">تصدر بها فاتورة «نقل» مستقلة وتظهر بندًا في كشف الحساب</span></div></div>`;
}
function returnModal(r) {
  const st = (UI.rn ||= { r: r.id, rows: r.lines.map((l, i) => ({ idx: i, good: 0, maint: 0, damaged: 0, lost: 0 })), fee: 0, driver: "", gate: "", key: newKey("rn"), totals: {}, suggested: null });
  // BR-055: الصنف الموجود على أكثر من بند (أصل + إضافات) يُدخل مرتجعه مرة واحدة ويوزّعه النظام
  const multi = [...new Set(r.lines.map((l) => l.pid))].filter((pid) => r.lines.filter((l) => l.pid === pid && l.delivered - l.returned > 0).length > 1);
  const splitBox = multi.length
    ? `<div class="card card-b" style="margin-bottom:12px;border-color:var(--brand)"><b>${ic("layers").replace("<svg", '<svg style="width:15px;height:15px;vertical-align:-3px"')} صنف على أكثر من بند — أدخل المرتجع الكلي ويوزّعه النظام</b><div class="xs muted" style="margin:4px 0 8px">القاعدة: تُغلق الإضافات أولًا (الأقرب انتهاءً ثم الأحدث)، ثم البند الأصلي. التوزيع يُملأ في «سليم» ويمكنك تعديله، وأي تعديل يُسجّل باسمك.</div>${multi
        .map((pid) => {
          const name = r.lines.find((l) => l.pid === pid).name;
          const onSite = r.lines.filter((l) => l.pid === pid).reduce((a, l) => a + l.delivered - l.returned, 0);
          return `<div class="row" style="gap:10px;margin-top:6px"><span class="grow">${esc(name)} <span class="xs muted">— بالموقع ${int(onSite)}</span></span><input class="input" style="width:110px;height:32px" id="rnt-${pid}" value="${st.totals[pid] || ""}" placeholder="المرتجع الكلي" data-act-input="rnTotal" data-p="${pid}" inputmode="numeric"></div>`;
        })
        .join("")}</div>`
    : "";
  return `${splitBox}<div class="alert info" style="margin-bottom:12px">${ic("undo")}<div>سجّل لكل بند الكمية وحالتها. لا يُقبل مرتجع أكبر من الموجود بالموقع. السليم يعود «متاح»، وما يحتاج صيانة/التالف/المفقود يُسجل بحالته ليقرر المالك تسويته. رد جزء من الشحنة لا يقفل العقد.</div></div>
  <div class="tbl-wrap"><table class="tbl"><thead><tr><th>الصنف</th><th>بالموقع</th><th>سليم</th><th>يحتاج صيانة</th><th>تالف</th><th>مفقود</th></tr></thead><tbody>${r.lines
    .map((l, i) => {
      const row = st.rows[i];
      const onSite = l.delivered - l.returned;
      const inp = (k) => `<input class="input" style="width:74px;height:32px" id="rn-${k}-${i}" value="${row[k] || ""}" placeholder="0" data-act-input="rnQty" data-i="${i}" data-k="${k}">`;
      return `<tr><td>${esc(l.name)}${l.addition ? ` <span class="badge b-blue">إضافة</span>` : ""}</td><td><b>${int(onSite)}</b></td><td>${inp("good")}</td><td>${inp("maint")}</td><td>${inp("damaged")}</td><td>${inp("lost")}</td></tr>`;
    })
    .join("")}</tbody></table></div>
  <div class="form-grid" style="margin-top:12px"><div class="field"><label>مبلغ الصيانة/التعويض (قبل الضريبة)</label><input class="input" id="rnfee" value="${st.fee ? (st.fee / 100).toFixed(2) : ""}" placeholder="0.00" data-act-input="rnFee"><span class="hint">يصدر به فاتورة رسوم مستقلة على العميل</span></div><div class="field"><label>السائق</label><input class="input" id="rndrv" value="${esc(st.driver)}" data-act-input="rnDriver"></div><div class="field"><label>مسؤول البوابة</label><input class="input" id="rngate" value="${esc(st.gate)}" data-act-input="rnGate"></div><div class="field"><label>أجرة نقل المرتجع (قبل الضريبة)</label><input class="input" id="rntr" value="${st.transport ? (st.transport / 100).toFixed(2) : ""}" placeholder="0.00" inputmode="decimal" data-act-input="rnTr"></div><div class="field"><label>مسؤول العدد</label><input class="input" value="${esc(ME.name)}" disabled></div><div class="field full"><label>ملاحظات السند</label><input class="input" id="rnnotes" value="${esc(st.notes || "")}" data-act-input="rnNotes" placeholder="اختياري — تظهر على سند دخول المواد المطبوع"></div></div>`;
}
Object.assign(ACTIONS, {
  deliver: (el) => {
    const r = byId(S.rentals, el.dataset.r);
    UI.dl = null;
    openModal(`تسليم معدات — ${r.no}`, () => deliverModal(r), `<button class="btn primary" data-act="dlSave" data-label="تأكيد التسليم">${ic("check")}تأكيد التسليم</button><button class="btn" data-act="closeModal">إلغاء</button>`, "wide");
  },
  dlQty: (el) => (UI.dl.qty[+el.dataset.i] = parseInt(toLatin(el.value).replace(/\D/g, ""), 10) || 0),
  dlDriver: (el) => (UI.dl.driver = el.value),
  dlRcv: (el) => (UI.dl.receiver = el.value),
  dlNotes: (el) => (UI.dl.notes = el.value),
  dlTr: (el) => (UI.dl.transport = parseMoney(el.value)),
  dlSave: (el) =>
    runAction(
      el,
      () => {
        const d = UI.dl;
        const res = deliverRental(d.r, { lines: d.qty.map((q, idx) => ({ idx, qty: q })), driver: d.driver, receiver: d.receiver, notes: d.notes, transport: d.transport, idemKey: d.key }, ME);
        closeModal();
        return res;
      },
      (res) => (res.duplicate ? "التسليم مسجل مسبقًا — لم يتكرر" : `تم التسليم — سند ${res.dn.no}${res.dn.transport ? " وفاتورة النقل" : ""}`),
    ),
  returnNote: (el) => {
    const r = byId(S.rentals, el.dataset.r);
    UI.rn = null;
    openModal(`سند دخول مواد (مرتجع) — ${r.no}`, () => returnModal(r), `<button class="btn primary" data-act="rnSave" data-label="حفظ سند الدخول">${ic("check")}حفظ سند دخول المواد</button><button class="btn" data-act="closeModal">إلغاء</button>`, "wide");
  },
  rnNotes: (el) => (UI.rn.notes = el.value),
  rnQty: (el) => (UI.rn.rows[+el.dataset.i][el.dataset.k] = parseInt(toLatin(el.value).replace(/\D/g, ""), 10) || 0),
  rnTotal: (el) => {
    const st = UI.rn;
    const r = byId(S.rentals, st.r);
    const pid = el.dataset.p;
    const n = parseInt(toLatin(el.value).replace(/\D/g, ""), 10) || 0;
    st.totals[pid] = n;
    st.suggested ||= {};
    r.lines.forEach((l, i) => {
      if (l.pid !== pid) return;
      st.rows[i] = { idx: i, good: 0, maint: 0, damaged: 0, lost: 0 };
      delete st.suggested[i];
    });
    try {
      for (const x of suggestReturnSplit(r, pid, n)) {
        st.rows[x.idx].good = x.qty;
        st.suggested[x.idx] = x.qty;
      }
    } catch (e) {
      toast(e.message, "error");
    }
    rerenderModal();
    setTimeout(() => {
      const inp = document.getElementById("rnt-" + pid);
      if (inp) (inp.focus(), inp.setSelectionRange(inp.value.length, inp.value.length));
    });
  },
  rnFee: (el) => (UI.rn.fee = parseMoney(el.value)),
  rnDriver: (el) => (UI.rn.driver = el.value),
  rnGate: (el) => (UI.rn.gate = el.value),
  rnTr: (el) => (UI.rn.transport = parseMoney(el.value)),
  rnSave: (el) =>
    runAction(
      el,
      () => {
        const st = UI.rn;
        const lines = [];
        const map = { good: "GOOD", maint: "MAINTENANCE", damaged: "DAMAGED", lost: "LOST" };
        st.rows.forEach((row) => Object.entries(map).forEach(([k, c]) => row[k] > 0 && lines.push({ idx: row.idx, qty: row[k], cond: c })));
        const res = returnRental(st.r, { lines, fee: st.fee, transport: st.transport, driver: st.driver, gate: st.gate, notes: (st.notes || "").trim(), counter: ME.name, idemKey: st.key, suggested: st.suggested || undefined }, ME);
        closeModal();
        return res;
      },
      (res) => (res.duplicate ? "كشف الدخول مسجل مسبقًا — لم يتكرر" : `تم حفظ كشف الدخول ${res.rn.no}${res.feeInvoice ? " وإصدار فاتورة الصيانة" : ""}`),
    ),
  closeRental: (el) => {
    const r = byId(S.rentals, el.dataset.r);
    const unb = rentalUnbilled(r).gross;
    const rest = r.lines.reduce((a, l) => a + l.qty - l.delivered, 0);
    confirmDialog("إغلاق العقد", `كل المعدات رُدت.${unb ? ` ستصدر فاتورة أخيرة بـ ${nf2.format(unb / 100)} ر.س + الضريبة عن الأيام غير المفوترة.` : ""}${rest ? ` ويُفك حجز ${rest} قطعة لم تُسلَّم.` : ""} يبقى الدين المالي قائمًا حتى قبضه.`, () => runAction(null, () => closeRental(r.id, ME), (res) => "تم إغلاق العقد" + (res.bill ? " وصدرت الفاتورة " + res.bill.no : "")), { danger: false, yes: "إغلاق العقد" });
  },
  cancelRental: (el) => {
    const r = byId(S.rentals, el.dataset.r);
    UI.cancelR = { id: r.id, reason: "" };
    openModal("إلغاء العقد " + r.no, () => `<div class="alert danger">${ic("alert")}<div>يُفك حجز كل المعدات وتُلغى فاتورة العقد بإشعار دائن. لا يُسمح بالإلغاء إن سُلّم شيء أو دُفع من الفاتورة أو قُبض تأمين.</div></div><div class="field" style="margin-top:10px"><label>سبب الإلغاء *</label><input class="input" id="cr-reason" data-act-input="crReason" value="${esc(UI.cancelR.reason)}"></div>`, `<button class="btn danger" data-act="crSave" data-label="تأكيد الإلغاء">تأكيد الإلغاء</button><button class="btn" data-act="closeModal">تراجع</button>`);
  },
  crReason: (el) => (UI.cancelR.reason = el.value),
  crSave: (el) => runAction(el, () => { const r = cancelRental(UI.cancelR.id, UI.cancelR.reason.trim(), ME); closeModal(); return r; }, "تم إلغاء العقد وفك الحجز"),
  billRental: (el) => {
    const r = byId(S.rentals, el.dataset.r);
    const unb = rentalUnbilled(r);
    confirmDialog(
      "فوترة الإيجار حتى اليوم",
      `ستصدر فاتورة بقيمة ${nf2.format(unb.gross / 100)} ر.س + ضريبة ${S.settings.vatRate}% عن ${unb.parts.reduce((a, p) => a + p.pd, 0)} قطعة×يوم غير مفوترة.`,
      () => runAction(null, () => billRental(r.id, ME), (inv) => `صدرت الفاتورة ${inv.no}`),
      { danger: false, yes: "إصدار الفاتورة" },
    );
  },
  deposit: (el) => {
    const r = byId(S.rentals, el.dataset.r);
    const k = el.dataset.k;
    UI.depForm = { amount: k === "RECEIVED" ? Math.max(0, r.deposit - depositHeld(r.id)) : depositHeld(r.id), accountId: "a-cash" };
    openModal(
      { RECEIVED: "قبض تأمين", REFUNDED: "رد تأمين للعميل", FORFEITED: "حسم من التأمين" }[k] + " — " + r.no,
      () => `<div class="form-grid"><div class="field"><label>المبلغ</label><input class="input" id="depamt" value="${(UI.depForm.amount / 100).toFixed(2)}" data-act-input="depAmt"></div><div class="field"><label>الحساب</label><select class="select" data-act-change="depAcc">${S.accounts.map((a) => `<option value="${a.id}" ${UI.depForm.accountId === a.id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select></div></div><div class="alert info" style="margin-top:10px">${ic("info")}<div>التأمين منفصل عن فاتورة الإيجار. ${k === "FORFEITED" ? "الحسم يُعتمد بمستند (مثل كشف دخول بتلف) ويُسجّل في التدقيق." : ""}</div></div>`,
      `<button class="btn primary" data-act="depSave" data-r="${r.id}" data-k="${k}" data-label="حفظ">حفظ</button><button class="btn" data-act="closeModal">إلغاء</button>`,
    );
  },
  depAmt: (el) => (UI.depForm.amount = parseMoney(el.value)),
  depAcc: (el) => (UI.depForm.accountId = el.value),
  depSave: (el) =>
    runAction(
      el,
      () => {
        const d = rentalDeposit(el.dataset.r, { kind: el.dataset.k, amount: UI.depForm.amount, accountId: UI.depForm.accountId }, ME);
        closeModal();
        return d;
      },
      "تم تسجيل حركة التأمين",
    ),
});

/* ─── CR-015: إضافة كمية على عقد قائم لنفس المشروع ─── */
/** معاينة التكلفة اليومية — تُحدَّث أثناء الكتابة دون إعادة رسم النافذة (حتى لا يضيع مكان المؤشر) */
function arPreview(r) {
  const f = UI.ar;
  const p = byId(S.products, f.pid);
  if (!p || !(f.qty > 0)) return "";
  const baseRate = r.lines.find((l) => l.pid === p.id && !l.addition)?.rate ?? rateFor(p, r.basis);
  const basis = f.pricing === "CUSTOM" ? f.basis : r.basis;
  const rate = f.pricing === "CUSTOM" ? f.rate : baseRate;
  const perDay = rate && BASIS_DAYS[basis] ? rate / BASIS_DAYS[basis] : 0;
  if (!perDay) return "";
  return `<div class="alert ok" style="margin-top:12px">${ic("calc")}<div>كل يوم تبقى فيه الإضافة بالموقع = ${int(f.qty)} × ${nf2.format(perDay / 100)} = <b>${nf2.format((f.qty * perDay) / 100)} ر.س</b> قبل الضريبة${f.days ? ` · ولمدة ${int(f.days)} يومًا ≈ <b>${nf2.format((f.qty * perDay * f.days) / 100)} ر.س</b>` : ""}.</div></div>`;
}
const arRefresh = () => {
  const box = document.getElementById("ar-prev");
  if (box) box.innerHTML = arPreview(byId(S.rentals, UI.ar.r));
};
function addRentalModal(r) {
  const f = UI.ar;
  const prods = S.products.filter((p) => p.rentM > 0);
  const p = byId(S.products, f.pid);
  const baseRate = p ? r.lines.find((l) => l.pid === p.id && !l.addition)?.rate ?? rateFor(p, r.basis) : 0;
  return `<div class="alert info" style="margin-bottom:12px">${ic("info")}<div>تُضاف الكمية على نفس العقد ونفس المشروع (<b>${esc(projName(r.projectId))}</b>) كبند مستقل يظهر في العقد والفاتورة. <b>تُحسب من يوم تسليمها: الكمية × الأيام</b> بسعرها، وعند الرد تُغلق الإضافة أولًا تلقائيًا.</div></div>
  <div class="form-grid">
    <div class="field"><label>الصنف *</label><select class="select" data-act-change="arSet" data-k="pid"><option value="">— اختر —</option>${prods.map((x) => `<option value="${x.id}" ${f.pid === x.id ? "selected" : ""}>${esc(x.name)} — المتاح ${int(bal(x.id, r.wh).AVAILABLE)}</option>`).join("")}</select></div>
    <div class="field"><label>الكمية *</label><input class="input" id="ar-qty" value="${f.qty || ""}" inputmode="numeric" data-act-input="arSet" data-k="qty"></div>
    <div class="field full"><label>السعر</label><div class="seg"><button class="${f.pricing === "SAME" ? "on" : ""}" data-act="arPricing" data-k="SAME">نفس سعر العقد${p ? ` (${nf2.format(baseRate / 100)} / ${BASIS_UNIT[r.basis]})` : ""}</button><button class="${f.pricing === "CUSTOM" ? "on" : ""}" data-act="arPricing" data-k="CUSTOM">سعر ومدة مختلفة</button></div></div>
    ${
      f.pricing === "CUSTOM"
        ? `<div class="field"><label>أساس السعر</label><select class="select" data-act-change="arSet" data-k="basis">${Object.entries(BASIS_LABEL).map(([k, v]) => `<option value="${k}" ${f.basis === k ? "selected" : ""}>${v}</option>`).join("")}</select></div>
    <div class="field"><label>السعر للقطعة / ${BASIS_UNIT[f.basis]} *</label><input class="input" id="ar-rate" value="${f.rate ? (f.rate / 100).toFixed(2) : ""}" placeholder="0.00" inputmode="decimal" data-act-input="arRate"></div>`
        : ""
    }
    <div class="field"><label>مدة الإضافة بالأيام <span class="faint xs">(اختياري)</span></label><input class="input" id="ar-days" value="${f.days || ""}" inputmode="numeric" data-act-input="arSet" data-k="days"><span class="hint">للتنبيه عند انتهائها إن بقيت القطع بالموقع</span></div>
  </div>
  <div id="ar-prev">${arPreview(r)}</div>`;
}
Object.assign(ACTIONS, {
  addRental: (el) => {
    const r = byId(S.rentals, el.dataset.r);
    UI.ar = { r: r.id, pid: r.lines[0]?.pid || "", qty: 0, pricing: "SAME", basis: "DAILY", rate: 0, days: 0, key: newKey("ar") };
    openModal(`إضافة كمية على العقد ${r.no}`, () => addRentalModal(r), `<button class="btn primary" data-act="arSave" data-label="إضافة على العقد">${ic("check")}إضافة على العقد</button><button class="btn" data-act="closeModal">إلغاء</button>`, "wide");
  },
  arSet: (el) => {
    const k = el.dataset.k;
    UI.ar[k] = k === "pid" || k === "basis" ? el.value : parseInt(toLatin(el.value).replace(/\D/g, ""), 10) || 0;
    if (k === "pid" || k === "basis") rerenderModal();
    else arRefresh();
  },
  arRate: (el) => {
    UI.ar.rate = parseMoney(el.value);
    arRefresh();
  },
  arPricing: (el) => {
    UI.ar.pricing = el.dataset.k;
    rerenderModal();
  },
  arSave: (el) =>
    runAction(
      el,
      () => {
        const f = UI.ar;
        const res = addToRental(f.r, { pid: f.pid, qty: f.qty, pricing: f.pricing, basis: f.basis, rate: f.rate, days: f.days || null, idemKey: f.key }, ME);
        closeModal();
        return res;
      },
      (res) => (res.duplicate ? "الإضافة مسجلة مسبقًا — لم تتكرر" : `أُضيفت ${res.line.qty} ${res.line.name} على العقد — سلّمها من زر «تسليم للعميل»`),
    ),
});

/* CR-016: بديل «فاتورة إيجارات الفترة» اليدوية — فوترة آلية حتى نهاية الشهر الماضي، آمنة للتكرار */
ACTIONS.autoBillNow = () => {
  const until = monthStartDay(Date.now());
  const due = S.rentals.filter((r) => !["CANCELLED", "CLOSED"].includes(r.status) && rentalUnbilled(r, until).gross > 0);
  if (!due.length) return toast(`كل العقود مفوترة حتى نهاية الشهر الماضي (آخر تنفيذ آلي: ${S.autoBill?.month || "—"})`);
  confirmDialog("الفوترة الشهرية للإيجارات", `ستصدر فاتورة إيجار لـ <b class="num">${due.length}</b> عقد عن الأيام حتى <b class="num">${fmtDate(dayStart(until) - 1)}</b>. لا يُفوتر أي يوم مرتين، وتظهر الفواتير في كشف حساب كل عميل. تعمل هذه الفوترة تلقائيًا أول كل شهر عند دخول المالية.`, () => {
    const out = autoBillRentals(ME);
    closeModal();
    toast(`صدرت ${out.length} فاتورة إيجار`);
    render();
  }, { danger: false, yes: "إصدار الفواتير" });
};
