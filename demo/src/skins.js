/* ═══════════ الثيمات المقترحة للمراجعة: «السجل» و«الموقع» بجانب الشكل الحالي ═══════════
   الثيم تفضيل لكل جهاز (مثل الوضع الليلي) ولا يغيّر أي رقم أو صلاحية: كل الأرقام من نفس دوال النظام. */
"use strict";

const SKINS = { default: "الحالي", ledger: "السجل", site: "الموقع" };
const rootEl = () => (typeof document !== "undefined" && document.documentElement && document.documentElement.dataset ? document.documentElement : null);
const currentSkin = () => rootEl()?.dataset.skin || "default";
function setSkin(s) {
  if (!SKINS[s]) s = "default";
  if (rootEl()) rootEl().dataset.skin = s;
  try {
    localStorage.setItem("barq-skin", s);
  } catch (e) {}
}
(function initSkin() {
  let s = "default";
  try {
    s = localStorage.getItem("barq-skin") || "default";
  } catch (e) {}
  if (rootEl()) rootEl().dataset.skin = SKINS[s] ? s : "default";
})();

/** مبدّل الثيم في شريط نسخة العرض — ظاهر دائمًا حتى يجربه العميل بسهولة */
const skinPicker = () =>
  `<span class="skin-pick" role="group" aria-label="شكل النظام"><span class="xs">الشكل:</span>${Object.entries(SKINS)
    .map(([k, v]) => `<button data-act="setSkin" data-s="${k}" class="${currentSkin() === k ? "on" : ""}" aria-pressed="${currentSkin() === k}">${v}</button>`)
    .join("")}</span>`;

/** «الموقع»: القائمة تصير شريطًا علويًا؛ كل قسم تبويب يفتح قائمة صفحاته */
function topNav(items, path) {
  const groups = [];
  for (const it of items) {
    let g = groups.find((x) => x.sec === it.sec);
    if (!g) groups.push((g = { sec: it.sec, items: [] }));
    g.items.push(it);
  }
  const isActive = (it) => path === it.href || (it.href.length > 1 && path.startsWith(it.href + "/"));
  return groups
    .map((g) => {
      const on = g.items.some(isActive);
      const count = g.items.reduce((a, it) => a + (it.count || 0), 0);
      return `<div class="tn-group ${on ? "on" : ""}"><a class="tn-tab" href="#${g.items[0].href}">${g.sec === "الرئيسية" ? "الرئيسية" : g.sec}${count ? `<span class="badge-count">${count}</span>` : ""}</a>${
        g.items.length > 1 ? `<div class="tn-menu">${g.items.map((it) => `<a href="#${it.href}" class="${isActive(it) ? "active" : ""}">${ic(it.icon)}<span>${it.label}</span>${it.count ? `<span class="badge-count">${it.count}</span>` : ""}</a>`).join("")}</div>` : ""
      }</div>`;
    })
    .join("");
}

/* ─── بيانات مشتركة للوحتي المالك المقترحتين ─── */
function ownerFacts() {
  const now = Date.now();
  const d30 = now - 30 * DAY;
  const t = new Date(now + RIYADH);
  const mStart = Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1) - RIYADH;
  const accounts = S.accounts.map((a) => {
    const tx = transactions().filter((x) => x.accountId === a.id && x.at >= mStart);
    return {
      a,
      opening: accountBalance(a.id, mStart),
      inn: tx.filter((x) => x.dir === "IN").reduce((s, x) => s + x.amount, 0),
      out: tx.filter((x) => x.dir === "OUT").reduce((s, x) => s + x.amount, 0),
      bal: accountBalance(a.id),
    };
  });
  const open = S.invoices.filter((i) => invRemaining(i) > 0);
  const late = (i) => dayNo(now) - dayNo(i.due);
  return {
    accounts,
    liquidity: accounts.reduce((s, x) => s + x.bal, 0),
    receivable: open.reduce((s, i) => s + invRemaining(i), 0),
    coll30: S.payments.filter((p) => p.status !== "VOID" && p.at >= d30).reduce((s, p) => s + p.amount, 0),
    exp30: S.expenses.filter((e) => e.status === "APPROVED" && (e.postedAt || e.at) >= d30).reduce((s, e) => s + e.amount, 0),
    open,
    late,
    notDue: open.filter((i) => late(i) <= 0).sort((a, b) => a.due - b.due),
    warn: open.filter((i) => late(i) > 0 && late(i) <= 30).sort((a, b) => late(b) - late(a)),
    stuck: open.filter((i) => late(i) > 30).sort((a, b) => late(b) - late(a)),
    pending: S.approvals.filter((a) => a.status === "PENDING"),
    lateRentals: S.rentals.filter(isRentalOverdue),
    mLabel: new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", { month: "long", year: "numeric" }).format(now),
  };
}
const sumOf = (list) => list.reduce((s, i) => s + invRemaining(i), 0);
const approveBtns = (a) =>
  `<button class="btn sm primary" data-act="decide" data-a="${a.id}" data-d="APPROVED" data-label="اعتماد">${ic("check")}اعتماد</button><a class="btn sm" href="#/approvals">${ic("x")}رفض</a>`;
const bi = (ar, en) => `<span class="bi">${ar}<small>${en}</small></span>`;

/* ─── «السجل»: موقف المؤسسة ─── */
function ownerLedger() {
  const f = ownerFacts();
  const ag = agingBuckets(f.open);
  const agTotal = ag.reduce((s, b) => s + b.value, 0) || 1;
  const ledgerAg = [
    ["لم يحن موعده", ag[0].value],
    ["متأخرة حتى 30 يومًا", ag[1].value],
    ["31 — 60 يومًا", ag[2].value],
    ["أكثر من 60 يومًا", ag[3].value + ag[4].value],
  ];
  const tot = f.accounts.reduce((s, x) => ({ opening: s.opening + x.opening, inn: s.inn + x.inn, out: s.out + x.out, bal: s.bal + x.bal }), { opening: 0, inn: 0, out: 0, bal: 0 });
  const topLate = [...f.warn, ...f.stuck].sort((a, b) => invRemaining(b) - invRemaining(a)).slice(0, 5);
  return `${pageHead("موقف المؤسسة", "كشف اليوم — الأرصدة كما هي الآن، والحركة لآخر 30 يومًا", `${can(ME, "sales.create") ? `<a class="btn primary" href="#/sales/new">${ic("plus")}بيع جديد</a>` : ""}<a class="btn" href="#/statements">${ic("print")}القوائم المالية</a>`)}
  <div class="lg-strip card">
    <div><span>السيولة (صندوق + بنوك)</span><b class="num">${money(f.liquidity)}</b></div>
    <div><span>عند العملاء (ذمم)</span><b class="num">${money(f.receivable)}</b></div>
    <div><span>تحصيل آخر 30 يومًا</span><b class="num">${money(f.coll30)}</b></div>
    <div><span>مصروفات آخر 30 يومًا</span><b class="num">${money(f.exp30)}</b></div>
  </div>
  <div class="grid g2" style="margin-top:18px;align-items:start">
    <div class="col" style="gap:18px">
      <div class="card"><div class="card-h"><h3>الصندوق والبنوك</h3><span class="lg-en">${esc(f.mLabel)} · CASH &amp; BANKS</span></div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>${bi("الحساب", "Account")}</th><th>${bi("رصيد أول المدة", "Opening balance")}</th><th>${bi("مدين", "Debit")}</th><th>${bi("دائن", "Credit")}</th><th>${bi("رصيد آخر المدة", "Closing balance")}</th></tr></thead><tbody>${f.accounts
        .map((x) => `<tr class="click" data-go="/accounts"><td>${esc(x.a.name)}</td><td class="num">${money(x.opening)}</td><td class="num">${money(x.inn)}</td><td class="num">${money(x.out)}</td><td class="num"><b>${money(x.bal)}</b></td></tr>`)
        .join("")}</tbody><tfoot><tr><td>الإجمالي</td><td class="num">${money(tot.opening)}</td><td class="num">${money(tot.inn)}</td><td class="num">${money(tot.out)}</td><td class="num">${money(tot.bal)}</td></tr></tfoot></table></div></div>
      <div class="card"><div class="card-h"><h3>تنتظر توقيعك</h3><span class="lg-en">${f.pending.length} مستند</span></div><div class="card-b col" style="gap:0">${
        f.pending.map((a) => `<div class="lg-ap"><div class="grow"><div class="row" style="gap:10px"><span class="lg-no num">${esc((a.entity === "Sale" ? byId(S.sales, a.entityId) : a.entity === "Expense" ? byId(S.expenses, a.entityId) : null)?.no || "")}</span><b>${esc(a.summary)}</b></div><div class="xs muted">${esc(userName(a.requestedBy))} · ${fmtDate(a.at)}</div></div><div class="row">${approveBtns(a)}</div></div>`).join("") || emptyBox("لا شيء ينتظر توقيعك", "checkc")
      }</div></div>
    </div>
    <div class="col" style="gap:18px">
      <div class="card"><div class="card-h"><h3>أعمار الديون</h3><span class="lg-en">RECEIVABLES AGING</span></div>
        <div style="padding:14px 16px 6px"><div class="lg-bar">${ledgerAg.map(([, v], k) => `<span style="flex:${v || 0.0001};background:${["#c5cbe0", "#7d88b6", "#3d4a8a", "#b42318"][k]}"></span>`).join("")}</div></div>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>${bi("الفئة", "Bucket")}</th><th>${bi("المبلغ", "Amount")}</th><th>${bi("النسبة", "%")}</th></tr></thead><tbody>${ledgerAg
          .map(([l, v], k) => `<tr><td>${l}</td><td class="num"${k === 3 && v ? ' style="color:var(--red);font-weight:700"' : ""}>${money(v)}</td><td class="num">${((v / agTotal) * 100).toFixed(1)}%</td></tr>`)
          .join("")}</tbody><tfoot><tr><td>المجموع</td><td class="num">${money(f.receivable)}</td><td class="num">100%</td></tr></tfoot></table></div></div>
      <div class="card"><div class="card-h"><h3>أكبر المتأخرات</h3><span class="lg-en">OVERDUE</span></div><div class="tbl-wrap"><table class="tbl"><tbody>${
        topLate.map((i) => `<tr class="click" data-go="/invoices/${i.id}"><td><a class="link num" href="#/invoices/${i.id}">${i.no}</a></td><td>${esc(custName(i.customerId))}</td><td class="num">${f.late(i)} يوم</td><td class="num"><b>${money(invRemaining(i))}</b></td></tr>`).join("") || `<tr><td>${emptyBox("لا متأخرات", "checkc")}</td></tr>`
      }</tbody></table></div></div>
    </div>
  </div>`;
}

/* ─── «الموقع»: صباح الخير ─── */
function ownerSite() {
  const f = ownerFacts();
  const h = new Date(Date.now() + RIYADH).getUTCHours();
  const first = (ME.name || "").split(" ")[0];
  const col = (title, cls, list, sub, red) =>
    `<div class="st-col"><div class="st-col-h"><span class="badge ${cls}">${title}</span><div class="big num">${money(sumOf(list))}</div><div class="xs muted">${sub}</div></div>${
      list
        .slice(0, 5)
        .map((i) => `<a class="st-row" href="#/invoices/${i.id}"><div class="grow"><b class="small">${esc(custName(i.customerId))}</b><div class="xs muted"><span class="num">${i.no}</span> · ${f.late(i) > 0 ? `متأخرة ${f.late(i)} يومًا` : `تستحق ${fmtDate(i.due)}`}</div></div><b class="num small"${red ? ' style="color:var(--red)"' : ""}>${money(invRemaining(i))}</b></a>`)
        .join("") || `<div class="xs faint" style="padding:14px">لا شيء</div>`
    }</div>`;
  const todo = [
    ...f.pending.map((a) => `<div class="st-todo"><span class="badge b-amber">موافقة</span><b>${esc(a.summary)}</b><div class="xs muted">${esc(userName(a.requestedBy))}</div><div class="row" style="margin-top:8px">${approveBtns(a)}</div></div>`),
    ...f.lateRentals.slice(0, 4).map((r) => `<a class="st-todo" href="#/rentals/${r.id}"><span class="badge b-red">عقد تجاوز مدته</span><b><span class="num">${r.no}</span> — ${esc(custName(r.customerId))}</b><div class="xs muted">${esc(projName(r.projectId))} · المعدات ما زالت بالموقع</div></a>`),
  ];
  return `${pageHead(`${h < 12 ? "صباح الخير" : "مساء الخير"}، ${esc(first)}`, `${fmtDate(Date.now())} · ${fmtHijri(Date.now())}`, `${can(ME, "rentals.create") ? `<a class="btn" href="#/rentals/new">${ic("plus")}إيجار جديد</a>` : ""}${can(ME, "sales.create") ? `<a class="btn primary" href="#/sales/new">${ic("plus")}بيع جديد</a>` : ""}`)}
  <div class="st-kpis card"><div class="st-dark"><span>السيولة الآن — صندوق + بنوك</span><b><span class="num">${money(f.liquidity)}</span> <small>ر.س</small></b></div>${f.accounts
    .slice(0, 3)
    .map((x) => `<a href="#/accounts"><span>${esc(x.a.name)}</span><b><span class="num">${money(x.bal)}</span> <small>ر.س</small></b></a>`)
    .join("")}</div>
  <div class="st-main">
    <div class="card"><div class="card-h"><h3>مطلوب منك اليوم</h3><span class="xs muted">${todo.length} بنود</span></div><div>${todo.join("") || `<div style="padding:16px">${emptyBox("لا شيء مطلوب منك اليوم", "checkc")}</div>`}</div></div>
    <div class="card"><div class="card-h"><h3>فحص الذمم — <span class="num">${money(f.receivable)}</span> ر.س عند العملاء</h3><span class="xs muted">حسب موعد الاستحقاق</span></div>
      <div class="st-cols">${col("سليمة", "b-green", f.notDue, "لم يحن موعدها")}${col("تنبيه", "b-amber", f.warn, "متأخرة حتى 30 يومًا")}${col("متوقفة", "b-red", f.stuck, "متأخرة أكثر من 30 يومًا — اتصل اليوم", true)}</div></div>
  </div>`;
}

Object.assign(ACTIONS, {
  setSkin: (el) => {
    setSkin(el.dataset.s);
    if (el.dataset.s !== "default" && rootEl()?.dataset.theme === "dark") setTheme("light");
    UI.menu = null;
    toast(`الشكل: ${SKINS[currentSkin()]}`);
    render();
  },
});
