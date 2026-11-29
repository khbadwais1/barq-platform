/* ═══════════ التقارير المحاسبية: القوائم المالية، إقفال الفترات، الأستاذ المساعد للعملاء، مراكز التكلفة (CR-009) ═══════════
   قواعد الأعمال: BR-049 (القوائم من نفس القيود ومتوازنة) · BR-050 (إقفال الفترة) · BR-051 (الأستاذ المساعد ومراكز التكلفة تطابق الأستاذ العام)
   كل الأرقام هنا قراءة من journal() فقط — لا تغيّر شيئًا. */
"use strict";

/* ─── إقفال الفترات (BR-050) ─── */
function assertOpenPeriod(at) {
  const c = S && S.ledger && S.ledger.closedThrough;
  if (c && dayNo(at) <= dayNo(parseDay(c))) throw new DomainError(`الفترة حتى ${c} مقفلة — لا تُسجَّل فيها عمليات ولا قيود. يفتحها المالك من «إقفال الفترات» عند الضرورة`);
}
function closePeriod(through, actor) {
  ensureLedgerState();
  if (actor.role !== "OWNER") throw new DomainError("إقفال الفترات صلاحية المالك");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(through || "")) throw new DomainError("اختر تاريخ الإقفال");
  const t = parseDay(through);
  if (dayNo(t) >= dayNo(Date.now())) throw new DomainError("يُقفل حتى يوم أمس كحد أقصى — اليوم الحالي ما زال مفتوحًا");
  if (S.ledger.closedThrough && through <= S.ledger.closedThrough) throw new DomainError(`الفترة مقفلة مسبقًا حتى ${S.ledger.closedThrough}`);
  const pending = S.ledger.entries.filter((e) => e.status === "PENDING" && dayNo(e.at) <= dayNo(t));
  if (pending.length) throw new DomainError(`قيود يدوية بانتظار الاعتماد في الفترة (${pending.map((e) => e.no).join("، ")}) — اعتمدها أو ارفضها أولًا`);
  const diffs = ledgerReconcile();
  if (diffs.length) throw new DomainError("لا يُقفل والقيود غير مطابقة للدفاتر: " + diffs.join(" | "));
  const end = t + DAY;
  const is = incomeStatement(S.ledger.closedThrough ? parseDay(S.ledger.closedThrough) + DAY : -Infinity, end);
  const rec = { id: uid("cl"), through, from: S.ledger.closedThrough || null, at: Date.now(), by: actor.id, net: is.net, cash: S.accounts.reduce((s, a) => s + glBalance(glCash(a.id), end), 0) };
  (S.ledger.closings ||= []).push(rec);
  S.ledger.closedThrough = through;
  audit(actor, "PERIOD_CLOSE", "Period", through, null, { through, net: rec.net });
  touch();
  return rec;
}
function reopenPeriod(reason, actor) {
  ensureLedgerState();
  if (actor.role !== "OWNER") throw new DomainError("فتح الفترة صلاحية المالك");
  if (!S.ledger.closedThrough) throw new DomainError("لا توجد فترة مقفلة");
  if (!(reason || "").trim()) throw new DomainError("اكتب سبب إعادة الفتح — يُحفظ في سجل التدقيق");
  const last = (S.ledger.closings || []).filter((c) => !c.reopenedAt).pop();
  const before = S.ledger.closedThrough;
  if (last) {
    last.reopenedAt = Date.now();
    last.reopenedBy = actor.id;
    last.reopenReason = reason.trim();
  }
  S.ledger.closedThrough = last ? last.from : null;
  audit(actor, "PERIOD_REOPEN", "Period", before, { closedThrough: before }, { closedThrough: S.ledger.closedThrough, reason });
  touch();
  return S.ledger.closedThrough;
}

/* ─── القوائم المالية (BR-049) ─── */
function incomeStatement(from, to) {
  return cached(`is-${from}-${to}`, () => {
    const mv = glMoves(from, to);
    const val = (a) => { const x = mv[a.code]; return x ? (a.type === "REVENUE" ? x.cr - x.dr : x.dr - x.cr) : 0; };
    const coa = chartOfAccounts();
    const pick = (f) => coa.filter(f).map((a) => ({ code: a.code, name: a.name, v: val(a) })).filter((a) => a.v);
    const rev = pick((a) => a.type === "REVENUE");
    const cogs = pick((a) => a.code === "5101");
    const op = pick((a) => a.type === "EXPENSE" && a.code.startsWith("52"));
    const adm = pick((a) => a.type === "EXPENSE" && a.code.startsWith("53"));
    const other = pick((a) => a.type === "EXPENSE" && !["5101"].includes(a.code) && !a.code.startsWith("52") && !a.code.startsWith("53"));
    const sum = (l) => l.reduce((s, a) => s + a.v, 0);
    const revenue = sum(rev), gross = revenue - sum(cogs);
    return { rev, cogs, op, adm, other, revenue, cogsT: sum(cogs), gross, opT: sum(op), admT: sum(adm), otherT: sum(other), net: gross - sum(op) - sum(adm) - sum(other) };
  });
}
function balanceSheet(asOf) {
  return cached(`bs-${asOf}`, () => {
    const coa = chartOfAccounts();
    const bal = (a) => glBalance(a.code, asOf);
    const side = (type, sign) => coa.filter((a) => a.type === type).map((a) => ({ code: a.code, name: a.name, v: sign * bal(a) })).filter((a) => a.v);
    const assets = side("ASSET", 1), liab = side("LIABILITY", -1), equity = side("EQUITY", -1);
    const earnings = coa.filter((a) => a.type === "REVENUE").reduce((s, a) => s - bal(a), 0) - coa.filter((a) => a.type === "EXPENSE").reduce((s, a) => s + bal(a), 0);
    const sum = (l) => l.reduce((s, a) => s + a.v, 0);
    const A = sum(assets), Lb = sum(liab), Eq = sum(equity) + earnings;
    return { assets, liab, equity, earnings, A, L: Lb, E: Eq, balanced: A === Lb + Eq };
  });
}
const CF_LABEL = { cust: ["OP", "مقبوضات من العملاء"], dep: ["OP", "تأمينات العملاء (مقبوضة − مردودة)"], exp: ["OP", "مدفوعات المصروفات التشغيلية والإدارية"], other: ["OP", "حركات نقدية أخرى"], asset: ["INV", "شراء أصول ثابتة"], draw: ["FIN", "مسحوبات المالك (الجاري)"], open: ["FIN", "رأس المال والأرصدة الافتتاحية"] };
function cashFlow(from, to) {
  return cached(`cf-${from}-${to}`, () => {
    const cashCodes = new Set(chartOfAccounts().filter((a) => a.cashAccountId).map((a) => a.code));
    const begin = [...cashCodes].reduce((s, c) => s + glBalance(c, from), 0);
    const end = [...cashCodes].reduce((s, c) => s + glBalance(c, to), 0);
    const items = {};
    for (const e of journal()) {
      if (e.at < from || e.at >= to) continue;
      const d = e.lines.filter((l) => cashCodes.has(l.acc)).reduce((s, l) => s + l.dr - l.cr, 0);
      if (!d) continue;
      const other = e.lines.find((l) => !cashCodes.has(l.acc))?.acc;
      const k = e.src === "PAYMENT" ? "cust" : e.src === "DEPOSIT" ? "dep" : e.src === "OPENING" ? "open" : e.src === "EXPENSE" ? (other === "1401" ? "asset" : other === "3201" ? "draw" : "exp") : "other";
      items[k] = (items[k] || 0) + d;
    }
    const sec = (s) => Object.entries(items).filter(([k]) => CF_LABEL[k][0] === s).map(([k, v]) => ({ k, name: CF_LABEL[k][1], v }));
    const op = sec("OP"), inv = sec("INV"), fin = sec("FIN");
    const sum = (l) => l.reduce((s, x) => s + x.v, 0);
    return { begin, end, op, inv, fin, opT: sum(op), invT: sum(inv), finT: sum(fin), net: sum(op) + sum(inv) + sum(fin) };
  });
}

/* ─── الأستاذ المساعد للعملاء ومراكز التكلفة (BR-051) ─── */
function customerSubledger(from, to) {
  const m = {};
  for (const e of journal())
    for (const l of e.lines) {
      if (l.acc !== "1201" || e.at >= to) continue;
      const x = (m[l.cu || "—"] ||= { cu: l.cu, open: 0, dr: 0, cr: 0 });
      if (e.at < from) x.open += l.dr - l.cr;
      else {
        x.dr += l.dr;
        x.cr += l.cr;
      }
    }
  const rows = Object.values(m).map((x) => ({ ...x, close: x.open + x.dr - x.cr })).filter((x) => x.open || x.dr || x.cr);
  const tot = rows.reduce((t, r) => ((t.open += r.open), (t.dr += r.dr), (t.cr += r.cr), (t.close += r.close), t), { open: 0, dr: 0, cr: 0, close: 0 });
  return { rows, tot, gl: glBalance("1201", to) };
}
function costCenters(from, to) {
  const m = {};
  const acc = chartOfAccounts();
  const typeOf = Object.fromEntries(acc.map((a) => [a.code, a.type]));
  for (const e of journal()) {
    if (e.at < from || e.at >= to) continue;
    for (const l of e.lines) {
      const t = typeOf[l.acc];
      if (t !== "REVENUE" && t !== "EXPENSE") continue;
      const x = (m[l.pj || "—"] ||= { pj: l.pj, rev: 0, cogs: 0, exp: 0 });
      if (t === "REVENUE") x.rev += l.cr - l.dr;
      else if (l.acc === "5101") x.cogs += l.dr - l.cr;
      else x.exp += l.dr - l.cr;
    }
  }
  const rows = Object.values(m).map((x) => ({ ...x, profit: x.rev - x.cogs - x.exp }));
  const tot = rows.reduce((t, r) => ((t.rev += r.rev), (t.cogs += r.cogs), (t.exp += r.exp), (t.profit += r.profit), t), { rev: 0, cogs: 0, exp: 0, profit: 0 });
  return { rows, tot };
}

/* ─── الصفحات ─── */
const stLine = (name, v, cls = "") => `<tr class="${cls}"><td>${name}</td><td style="text-align:left">${v < 0 ? `(${money(-v)})` : money(v)}</td></tr>`;
const stGroup = (title, list, total, totalLabel) => (list.length ? `<tr><td colspan="2" class="bold" style="padding-top:14px">${title}</td></tr>${list.map((a) => stLine(`<span style="padding-inline-start:14px">${accLink(a.code)}</span>`, a.v)).join("")}${totalLabel ? stLine(`<b>${totalLabel}</b>`, total, "bold") : ""}` : "");

route("/statements", ["ledger"], (_, q) => {
  const p = period();
  const tab = ["income", "balance", "cash"].includes(q.tab) ? q.tab : "income";
  const tabs = [["income", "قائمة الدخل"], ["balance", "المركز المالي"], ["cash", "التدفقات النقدية"]];
  let body = "", xl = [];
  if (tab === "income") {
    const s = incomeStatement(p.from, p.to);
    body = `${stGroup("الإيرادات", s.rev, s.revenue, "إجمالي الإيرادات")}${stGroup("تكلفة المبيعات", s.cogs, -s.cogsT, "")}${stLine("<b>مجمل الربح</b>", s.gross, "bold")}${stGroup("المصروفات التشغيلية", s.op, -s.opT, "إجمالي المصروفات التشغيلية")}${stGroup("المصروفات الإدارية", s.adm, -s.admT, "إجمالي المصروفات الإدارية")}${stGroup("مصروفات أخرى وتسويات", s.other, -s.otherT, "")}${stLine(`<b style="font-size:16px">صافي ${s.net >= 0 ? "الربح" : "الخسارة"}</b>`, s.net, "bold")}`;
    xl = [["البند", "المبلغ"], ...s.rev.map((a) => [a.name, a.v / 100]), ["إجمالي الإيرادات", s.revenue / 100], ...s.cogs.map((a) => [a.name, -a.v / 100]), ["مجمل الربح", s.gross / 100], ...[...s.op, ...s.adm, ...s.other].map((a) => [a.name, -a.v / 100]), ["صافي الربح", s.net / 100]];
  } else if (tab === "balance") {
    const b = balanceSheet(p.to);
    body = `${stGroup("الأصول", b.assets, b.A, "إجمالي الأصول")}${stGroup("الخصوم", b.liab, b.L, "إجمالي الخصوم")}${stGroup("حقوق الملكية", b.equity, 0, "")}${stLine('<span style="padding-inline-start:14px">الأرباح (الخسائر) المتراكمة حتى تاريخه</span>', b.earnings)}${stLine("<b>إجمالي حقوق الملكية</b>", b.E, "bold")}${stLine('<b style="font-size:16px">إجمالي الخصوم وحقوق الملكية</b>', b.L + b.E, "bold")}`;
    xl = [["البند", "المبلغ"], ...b.assets.map((a) => [a.name, a.v / 100]), ["إجمالي الأصول", b.A / 100], ...b.liab.map((a) => [a.name, a.v / 100]), ["إجمالي الخصوم", b.L / 100], ...b.equity.map((a) => [a.name, a.v / 100]), ["الأرباح المتراكمة", b.earnings / 100], ["إجمالي الخصوم وحقوق الملكية", (b.L + b.E) / 100]];
  } else {
    const c = cashFlow(p.from, p.to);
    const sec = (t, l, tot) => `<tr><td colspan="2" class="bold" style="padding-top:14px">${t}</td></tr>${l.map((x) => stLine(`<span style="padding-inline-start:14px">${x.name}</span>`, x.v)).join("") || stLine('<span class="muted" style="padding-inline-start:14px">لا حركة</span>', 0)}${stLine(`<b>صافي ${t}</b>`, tot, "bold")}`;
    body = `${stLine("<b>النقدية أول المدة (الصناديق والبنوك)</b>", c.begin, "bold")}${sec("التدفقات من الأنشطة التشغيلية", c.op, c.opT)}${sec("التدفقات من الأنشطة الاستثمارية", c.inv, c.invT)}${sec("التدفقات من الأنشطة التمويلية", c.fin, c.finT)}${stLine("<b>صافي التغير في النقدية</b>", c.net, "bold")}${stLine('<b style="font-size:16px">النقدية آخر المدة</b>', c.end, "bold")}`;
    xl = [["البند", "المبلغ"], ["النقدية أول المدة", c.begin / 100], ...[...c.op, ...c.inv, ...c.fin].map((x) => [x.name, x.v / 100]), ["صافي التغير", c.net / 100], ["النقدية آخر المدة", c.end / 100]];
  }
  UI.stXl = { name: tabs.find((t) => t[0] === tab)[1], rows: xl };
  const check = tab === "balance" ? balanceSheet(p.to).balanced : tab === "cash" ? (() => { const c = cashFlow(p.from, p.to); return c.begin + c.net === c.end; })() : incomeStatement(p.from, p.to).net === trialBalance(p.from, p.to).net;
  const checkTxt = { income: "صافي الربح = ميزان المراجعة للفترة", balance: "الأصول = الخصوم + حقوق الملكية", cash: "أول المدة + صافي التغير = النقدية آخر المدة" }[tab];
  return `${pageHead("القوائم المالية", tab === "balance" ? `كما في ${fmtDate(p.to - DAY)}` : p.label, `${periodBar()}${pdfBtn("#st-sheet", UI.stXl.name)}<button class="btn" data-act="stXlsx">${ic("download")}Excel</button>`)}
  <div class="seg" style="margin-bottom:12px">${tabs.map(([k, l]) => `<button class="${k === tab ? "on" : ""}" data-act="stTab" data-t="${k}">${l}</button>`).join("")}</div>
  <div class="card card-b" id="st-sheet" style="max-width:760px"><div class="row between wrap" style="margin-bottom:8px"><b>سقالات البرق — ${UI.stXl.name}</b><span class="small muted">${tab === "balance" ? `كما في ${fmtDate(p.to - DAY)}` : p.label}</span></div>
  <table class="tbl"><tbody>${body}</tbody></table>
  <div class="row" style="margin-top:10px">${check ? badge("APPROVED", checkTxt) : badge("REJECTED", "غير متطابق: " + checkTxt)}</div>
  <div class="xs muted" style="margin-top:8px">من القيود المرحّلة نفسها. الإهلاك والمستحقات تُسجَّل بقيد يدوي قبل الإقفال.</div></div>`;
});
ACTIONS.stTab = (el) => go("/statements?tab=" + el.dataset.t);
ACTIONS.stXlsx = () => ledgerXlsx(UI.stXl.name, UI.stXl.rows);

route("/subledger", ["ledger"], () => {
  const p = period();
  const s = customerSubledger(p.from, p.to);
  const ok = s.tot.close === s.gl;
  UI.subXl = [["العميل", "أول المدة", "مدين (فواتير)", "دائن (سندات وإشعارات)", "آخر المدة"], ...s.rows.map((r) => [custName(r.cu), r.open / 100, r.dr / 100, r.cr / 100, r.close / 100]), ["الإجمالي", s.tot.open / 100, s.tot.dr / 100, s.tot.cr / 100, s.tot.close / 100]];
  return `${pageHead("الأستاذ المساعد للعملاء", `رصيد كل عميل من القيود، ومجموعها يطابق حساب ذمم العملاء — ${p.label}`, `${periodBar()}${pdfBtn("#sub-sheet", "الأستاذ المساعد للعملاء", true)}<button class="btn" data-act="subXlsx">${ic("download")}Excel</button>`)}
  <div class="alert ${ok ? "ok" : "danger"}" style="margin-bottom:14px">${ic(ok ? "checkc" : "alert")}<div>مجموع أرصدة العملاء ${money(s.tot.close)} ${ok ? "=" : "≠"} رصيد حساب ذمم العملاء 1201 في الأستاذ العام ${money(s.gl)}</div></div>
  <div class="card" id="sub-sheet"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>العميل</th><th>أول المدة</th><th>مدين (فواتير)</th><th>دائن (سندات وإشعارات)</th><th>آخر المدة</th><th></th></tr></thead><tbody>${s.rows.sort((a, b) => b.close - a.close).map((r) => `<tr><td>${r.cu ? `<a class="link" href="#/customers/${r.cu}">${esc(custName(r.cu))}</a>` : "—"}</td><td>${drcr(r.open)}</td><td>${r.dr ? money(r.dr) : ""}</td><td>${r.cr ? money(r.cr) : ""}</td><td class="bold">${drcr(r.close)}</td><td>${r.cu ? `<a class="btn sm no-pdf" href="#/print/statement/${r.cu}">كشف الحساب</a>` : ""}</td></tr>`).join("")}</tbody><tfoot><tr><td class="bold">الإجمالي</td><td class="bold">${drcr(s.tot.open)}</td><td class="bold">${money(s.tot.dr)}</td><td class="bold">${money(s.tot.cr)}</td><td class="bold">${drcr(s.tot.close)}</td><td></td></tr></tfoot></table></div></div>`;
});
ACTIONS.subXlsx = () => ledgerXlsx("الأستاذ المساعد للعملاء", UI.subXl);

route("/costcenters", ["ledger"], () => {
  const p = period();
  const c = costCenters(p.from, p.to);
  const net = incomeStatement(p.from, p.to).net;
  const name = (r) => (r.pj ? `${esc(projName(r.pj))} <span class="xs muted">— ${esc(custName(byId(S.projects, r.pj)?.customerId))}</span>` : '<span class="muted">غير موزع على مشروع (إداري عام)</span>');
  const rows = c.rows.sort((a, b) => (a.pj ? 0 : 1) - (b.pj ? 0 : 1) || b.profit - a.profit);
  UI.ccXl = [["المشروع", "العميل", "الإيرادات", "تكلفة المبيعات", "مصروفات مباشرة", "الربح", "الهامش %"], ...rows.map((r) => [r.pj ? projName(r.pj) : "غير موزع", r.pj ? custName(byId(S.projects, r.pj)?.customerId) : "", r.rev / 100, r.cogs / 100, r.exp / 100, r.profit / 100, r.rev ? Math.round((r.profit / r.rev) * 1000) / 10 : ""]), ["الإجمالي", "", c.tot.rev / 100, c.tot.cogs / 100, c.tot.exp / 100, c.tot.profit / 100, ""]];
  return `${pageHead("مراكز التكلفة — المشاريع", `ربحية كل مشروع من القيود: الإيرادات ناقص تكلفة المبيعات والمصروفات المحمّلة عليه — ${p.label}`, `${periodBar()}${pdfBtn("#cc-sheet", "مراكز التكلفة", true)}<button class="btn" data-act="ccXlsx">${ic("download")}Excel</button>`)}
  <div class="alert ${c.tot.profit === net ? "ok" : "danger"}" style="margin-bottom:14px">${ic(c.tot.profit === net ? "checkc" : "alert")}<div>مجموع أرباح المراكز ${money(c.tot.profit)} ${c.tot.profit === net ? "=" : "≠"} صافي الربح في قائمة الدخل ${money(net)}. لتحميل مصروف على مشروع اختر المشروع في المصروف أو في سطر القيد اليدوي.</div></div>
  <div class="card" id="cc-sheet"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>المشروع</th><th>الإيرادات</th><th>تكلفة المبيعات</th><th>مصروفات مباشرة</th><th>الربح</th><th>الهامش</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${name(r)}</td><td>${money(r.rev)}</td><td>${r.cogs ? money(r.cogs) : ""}</td><td>${r.exp ? money(r.exp) : ""}</td><td class="bold" style="color:${r.profit < 0 ? "var(--red)" : "inherit"}">${r.profit < 0 ? `(${money(-r.profit)})` : money(r.profit)}</td><td class="num">${r.rev ? ((r.profit / r.rev) * 100).toFixed(1) + "%" : ""}</td></tr>`).join("")}</tbody><tfoot><tr><td class="bold">الإجمالي</td><td class="bold">${money(c.tot.rev)}</td><td class="bold">${money(c.tot.cogs)}</td><td class="bold">${money(c.tot.exp)}</td><td class="bold">${c.tot.profit < 0 ? `(${money(-c.tot.profit)})` : money(c.tot.profit)}</td><td></td></tr></tfoot></table></div></div>`;
});
ACTIONS.ccXlsx = () => ledgerXlsx("مراكز التكلفة", UI.ccXl);

route("/closing", ["ledger"], () => {
  ensureLedgerState();
  const c = S.ledger.closedThrough;
  const hist = (S.ledger.closings || []).slice().reverse();
  const yesterday = isoDay(Date.now() - DAY);
  const diffs = ledgerReconcile();
  const pending = S.ledger.entries.filter((e) => e.status === "PENDING").length;
  const isOwner = ME.role === "OWNER";
  return `${pageHead("إقفال الفترات المالية", "بعد الإقفال لا تُسجَّل أي عملية أو قيد بتاريخ داخل الفترة المقفلة")}
  <div class="grid g2"><div class="card card-b col" style="gap:10px"><b>${ic("shield")} الحالة الآن</b><div>${c ? `مقفلة حتى <b class="num">${c}</b>` : "لا توجد فترة مقفلة"}</div>
  <div class="small col" style="gap:4px"><span>${diffs.length ? badge("REJECTED", "القيود غير مطابقة للدفاتر") : badge("APPROVED", "القيود مطابقة للدفاتر")}</span><span>${pending ? badge("PENDING_APPROVAL", `${pending} قيد يدوي بانتظار الاعتماد`) : badge("APPROVED", "لا قيود معلقة")}</span></div>
  ${isOwner ? `<div class="field"><label>إقفال حتى تاريخ</label><input type="date" class="input" id="cl-date" value="${UI.clDate || yesterday}" max="${yesterday}" data-act-change="clDate"></div><button class="btn primary" data-act="clClose" data-label="إقفال الفترة">${ic("check")}إقفال الفترة</button>
  ${c ? `<div class="field" style="margin-top:6px"><label>سبب إعادة فتح آخر فترة</label><input class="input" id="cl-reason" placeholder="مثال: تصحيح فاتورة مسجلة بتاريخ خاطئ"></div><button class="btn danger" data-act="clReopen">${ic("undo")}إعادة فتح آخر فترة</button>` : ""}` : '<div class="small muted">الإقفال وإعادة الفتح للمالك.</div>'}</div>
  <div class="card"><div class="card-h"><h3>سجل الإقفال</h3></div>${hist.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>حتى</th><th>صافي الربح</th><th>النقدية</th><th>أقفلها</th><th>الحالة</th></tr></thead><tbody>${hist.map((h) => `<tr><td class="num">${h.through}</td><td>${money(h.net)}</td><td>${money(h.cash)}</td><td>${esc(userName(h.by))} <span class="xs muted num">${fmtDT(h.at)}</span></td><td>${h.reopenedAt ? `${badge("REJECTED", "أُعيد فتحها")}<div class="xs muted">${esc(h.reopenReason)}</div>` : badge("APPROVED", "مقفلة")}</td></tr>`).join("")}</tbody></table></div>` : emptyBox("لم تُقفل أي فترة بعد", "history")}</div></div>`;
});
ACTIONS.clDate = (el) => (UI.clDate = el.value);
ACTIONS.clClose = (el) => {
  const d = document.getElementById("cl-date")?.value || UI.clDate;
  confirmDialog("إقفال الفترة", `لن يُسمح بأي عملية أو قيد بتاريخ حتى <b class="num">${esc(d)}</b>. يمكنك إعادة الفتح لاحقًا بسبب مكتوب يُحفظ في السجل.`, () => {
    try {
      closePeriod(d, ME);
      closeModal();
      toast("تم إقفال الفترة حتى " + d);
      render();
    } catch (e) {
      closeModal();
      toast(e.message, "err");
    }
  }, { yes: "إقفال", danger: false });
};
ACTIONS.clReopen = () => {
  const reason = document.getElementById("cl-reason")?.value || "";
  try {
    const c = reopenPeriod(reason, ME);
    toast(c ? "أُعيد الفتح — مقفلة الآن حتى " + c : "أُعيد فتح الفترة");
    render();
  } catch (e) {
    toast(e.message, "err");
  }
};
