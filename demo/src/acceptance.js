/* ═══════════ سيناريوهات القبول: تُنفَّذ آليًا على نسخة معزولة من البيانات ═══════════ */
"use strict";

function runAcceptance() {
  const backup = JSON.stringify(S);
  const results = [];
  const docs = [];
  const check = (group, name, cond, detail = "") => results.push({ group, name, ok: !!cond, detail });
  const expectErr = (fn) => {
    try {
      fn();
      return null;
    } catch (e) {
      return e instanceof DomainError ? e.message : "خطأ غير متوقع: " + e.message;
    }
  };
  const U = (n) => S.users.find((u) => u.username === n);
  const expectErr2 = (fn) => {
    try {
      fn();
      return null;
    } catch (e) {
      return e.message;
    }
  };
  try {
    seedState(); // بيانات نظيفة ثابتة حتى تكون النتائج قابلة للتكرار
    S.settings.vatRate = 15;
    S.settings.whRule = false; // السيناريوهات القديمة تبيع من الرئيسي؛ قاعدة مستودع المبيعات لها مجموعتها (21)
    const owner = U("sulaiman"),
      fin = U("finance"),
      s1 = U("seller1"),
      s2 = U("seller2"),
      yard = U("yard");
    const frame = S.products.find((p) => p.testTag === "TEST_FRAME");
    const mach = S.products.find((p) => p.testTag === "TEST_MACHINE");
    const cust = S.customers[0];
    const [pA, pB] = S.projects.filter((p) => p.customerId === cust.id && (p.name === "المستودع" || p.name === "المجمع"));
    const cash0 = accountBalance("a-cash"),
      bank0 = accountBalance("a-rajhi");
    const bal0 = customerSummary(cust.id).balance;

    /* 1. بيع آجل 3 × 100 */
    // قواعد الأعمال: BR-001 BR-005
    const G1 = "1. بيع آجل وتحصيل على دفعتين (الرقم المرجعي 345)";
    check(G1, "الرصيد الابتدائي للإطار 20", bal(frame.id, "w1").AVAILABLE === 20, `المتاح ${bal(frame.id, "w1").AVAILABLE}`);
    const r1 = createSale({ customerId: cust.id, projectId: pA.id, wh: "w1", lines: [{ pid: frame.id, count: 3, price: 10000 }], docDisc: 0, term: "CREDIT", idemKey: "acc-sale-1" }, s1);
    docs.push(["بيع", r1.sale.no], ["فاتورة", r1.invoice.no], ["سند استلام (بيع)", r1.dn.no]);
    check(G1, "الفاتورة = 345.00", r1.invoice.total === 34500, `${r1.invoice.no}: ${(r1.invoice.total / 100).toFixed(2)}`);
    check(G1, "المتاح أصبح 17", bal(frame.id, "w1").AVAILABLE === 17, `المتاح ${bal(frame.id, "w1").AVAILABLE}`);
    check(G1, "ذمة العميل +345", customerSummary(cust.id).balance - bal0 === 34500, `+${((customerSummary(cust.id).balance - bal0) / 100).toFixed(2)}`);
    check(G1, "حركة النقد صفر", accountBalance("a-cash") === cash0 && accountBalance("a-rajhi") === bank0);
    check(G1, "سند الاستلام مصنّف «بيع» ومرتبط بحركة الخروج نفسها (لا خصم مزدوج)", r1.dn.kind === "SALE" && S.movements.filter((m) => m.saleId === r1.sale.id).length === 1 && S.movements.find((m) => m.saleId === r1.sale.id).dnId === r1.dn.id);
    const p1 = recordPayment({ customerId: cust.id, allocations: [{ invoiceId: r1.invoice.id, amount: 10000 }], method: "CASH", accountId: "a-cash", repId: "r3", idemKey: "acc-pay-1" }, fin);
    check(G1, "بعد قبض 100: الفاتورة جزئية والمتبقي 245", invStatus(r1.invoice) === "PARTIAL" && invRemaining(r1.invoice) === 24500, `${p1.no}`);
    const p2 = recordPayment({ customerId: cust.id, allocations: [{ invoiceId: r1.invoice.id, amount: 24500 }], method: "TRANSFER", accountId: "a-rajhi", ref: "TRX-ACC", repId: "r3", idemKey: "acc-pay-2" }, fin);
    docs.push(["سند قبض 100 (صندوق)", p1.no], ["سند قبض 245 (بنك)", p2.no]);
    check(G1, "الفاتورة مسددة وذمتها صفر", invStatus(r1.invoice) === "PAID" && invRemaining(r1.invoice) === 0);
    check(G1, "الصندوق +100 والبنك +245", accountBalance("a-cash") - cash0 === 10000 && accountBalance("a-rajhi") - bank0 === 24500, `صندوق +${(accountBalance("a-cash") - cash0) / 100} · بنك +${(accountBalance("a-rajhi") - bank0) / 100}`);
    check(G1, "المخزون بقي 17", bal(frame.id, "w1").AVAILABLE === 17);
    check(G1, "السند يظهر في بروفايل العميل", customerDocuments(cust.id).some((d) => d.id === p1.id));
    check(G1, "البحث باسم المندوب «المندوب 3» يجد السند ولا يخلطه بـ«المندوب 4»", S.payments.filter((p) => normText(p.repName).includes(normText("المندوب 3"))).some((p) => p.id === p1.id) && !S.payments.filter((p) => normText(p.repName).includes(normText("المندوب 4"))).some((p) => p.id === p1.id));
    check(G1, "اسم المندوب محفوظ في السند وقت الإصدار", p1.repName === "المندوب 3");

    /* 2. خصم 20 */
    // قواعد الأعمال: BR-001 BR-006
    const G2 = "2. الخصم والموافقة";
    const t = saleTotals([{ pid: frame.id, count: 3, price: 10000 }], 2000, 15);
    check(G2, "خصم 20: الوعاء 280 والضريبة 42 والإجمالي 322", t.taxable === 28000 && t.vat === 4200 && t.total === 32200, `${t.taxable / 100} / ${t.vat / 100} / ${t.total / 100}`);
    const stockBefore = bal(frame.id, "w1").AVAILABLE;
    const r2 = createSale({ customerId: cust.id, projectId: pA.id, wh: "w1", lines: [{ pid: frame.id, count: 3, price: 10000 }], docDisc: 2000, term: "CREDIT", idemKey: "acc-sale-disc" }, s1);
    check(G2, "خصم 6.7% يتجاوز حد البائع 5% ⇐ بانتظار موافقة المالك", r2.pending && r2.sale.status === "PENDING_APPROVAL");
    check(G2, "لا يُخصم المخزون ولا تصدر فاتورة قبل الاعتماد", bal(frame.id, "w1").AVAILABLE === stockBefore && !r2.sale.invoiceId);
    const ap = S.approvals.find((a) => a.entityId === r2.sale.id);
    decideApproval(ap.id, "APPROVED", "عميل مميز", owner);
    check(G2, "بعد اعتماد المالك: فاتورة 322 وخصم المخزون", byId(S.invoices, r2.sale.invoiceId)?.total === 32200 && bal(frame.id, "w1").AVAILABLE === stockBefore - 3);
    check(G2, "إعادة الاعتماد مرة ثانية مرفوضة", !!expectErr(() => decideApproval(ap.id, "APPROVED", "", owner)));

    /* 3. الحماية */
    // قواعد الأعمال: BR-002 BR-003 BR-004 BR-008 BR-021
    const G3 = "3. الحماية: النقص، التكرار، التزامن، الصلاحيات";
    check(G3, "بيع كمية أكبر من المتاح مرفوض", !!expectErr(() => createSale({ customerId: cust.id, projectId: pA.id, wh: "w1", lines: [{ pid: frame.id, count: 50, price: 10000 }], term: "CREDIT", idemKey: "acc-x1" }, s1)));
    const nSales = S.sales.length;
    const a1 = createSale({ customerId: cust.id, projectId: pA.id, wh: "w1", lines: [{ pid: frame.id, count: 1, price: 10000 }], term: "CREDIT", idemKey: "acc-dup" }, s1);
    const a2 = createSale({ customerId: cust.id, projectId: pA.id, wh: "w1", lines: [{ pid: frame.id, count: 1, price: 10000 }], term: "CREDIT", idemKey: "acc-dup" }, s1);
    check(G3, "إرسال نفس الطلب مرتين ⇐ بيع واحد ونفس النتيجة", S.sales.length === nSales + 1 && a2.duplicate && a2.sale.id === a1.sale.id);
    const inv = a1.invoice;
    recordPayment({ customerId: cust.id, allocations: [{ invoiceId: inv.id, amount: inv.total }], method: "CASH", accountId: "a-cash", repId: "r1", idemKey: "acc-c1" }, fin);
    check(G3, "تحصيلان متزامنان لآخر رصيد ⇐ الثاني مرفوض", !!expectErr(() => recordPayment({ customerId: cust.id, allocations: [{ invoiceId: inv.id, amount: inv.total }], method: "CASH", accountId: "a-cash", repId: "r1", idemKey: "acc-c2" }, fin)));
    check(G3, "قبض صفر أو سالب مرفوض", !!expectErr(() => recordPayment({ customerId: cust.id, allocations: [{ invoiceId: inv.id, amount: 0 }], accountId: "a-cash", idemKey: "z" }, fin)) && !!expectErr(() => recordPayment({ customerId: cust.id, allocations: [{ invoiceId: inv.id, amount: -5 }], accountId: "a-cash", idemKey: "z2" }, fin)));
    check(G3, "مشروع لا يتبع العميل مرفوض في الخادم", !!expectErr(() => createSale({ customerId: cust.id, projectId: S.projects.find((p) => p.customerId !== cust.id).id, wh: "w1", lines: [{ pid: frame.id, count: 1 }], term: "CREDIT" }, s1)));
    check(G3, "بائع ثانٍ لا يرى بيع البائع الأول (403)", !canSeeSale(s2, r1.sale) && canSeeSale(s1, r1.sale) && canSeeSale(owner, r1.sale));
    check(G3, "البائع لا يملك أرصدة البنوك ولا لوحة المالك", !can(s1, "accounts") && !can(s1, "dash.finance") && can(owner, "accounts"));
    check(G3, "المالية لا تدير المستخدمين", !can(fin, "users.manage") && !PERMS.FINANCE.includes("*"));
    const dual = S.products.find((p) => p.family === "برواز البرق");
    const e8 = expectErr(() => createSale({ customerId: cust.id, projectId: pA.id, wh: "w1", lines: [{ pid: dual.id, count: 8 }], term: "CREDIT" }, owner));
    check(G3, "صنف متاحه 5 في الرئيسي و10 في المبيعات: بيع 8 من الرئيسي مرفوض مع اقتراح المبيعات", !!e8 && e8.includes(byId(S.warehouses, "w3").name), e8 || "");

    /* 4. السعر */
    // قواعد الأعمال: BR-007
    const G4 = "4. تغيير السعر لا يمس المستندات السابقة";
    frame.price = 11000;
    check(G4, "الفاتورة الأولى بقيت على 100", r1.invoice.items[0].price === 10000);
    check(G4, "البيع الجديد يقترح 110", frame.price === 11000);
    frame.price = 10000;

    /* 5. الإيجار 138 */
    // قواعد الأعمال: BR-003 BR-010 BR-011 BR-012
    const G5 = "5. عقد إيجار 4 × 10 × 3 أيام (الرقم المرجعي 138)";
    const day0 = dayNo(Date.now()) - 3;
    const rr = createRental({ customerId: cust.id, projectId: pB.id, wh: "w1", basis: "DAILY", periods: 3, mode: "FIXED", lines: [{ pid: mach.id, qty: 4, rate: 1000 }], at: dayStart(day0) + 9 * 3600000, start: dayStart(day0), idemKey: "acc-rent" }, s1);
    docs.push(["عقد إيجار", rr.rental.no], ["فاتورة الإيجار", rr.invoice.no]);
    check(G5, "إجمالي العقد قبل الاعتماد 138 (120 + 18)", rr.rental.est.total === 13800 && rr.invoice.total === 13800);
    check(G5, "بعد الاعتماد: محجوز 4", bal(mach.id, "w1").RESERVED === 4 && bal(mach.id, "w1").AVAILABLE === 6);
    const dl = deliverRental(rr.rental.id, { lines: [{ idx: 0, qty: 4 }], at: dayStart(day0) + 10 * 3600000, idemKey: "acc-dl" }, yard);
    docs.push(["سند استلام (تأجير)", dl.dn.no]);
    check(G5, "بعد التسليم: المتاح 6 والعهدة 4", bal(mach.id, "w1").AVAILABLE === 6 && custodyRows(cust.id, pB.id).find((r) => r.pid === mach.id).onSite === 4);
    check(G5, "تكرار سند التسليم لا يكرر الأثر", deliverRental(rr.rental.id, { lines: [{ idx: 0, qty: 4 }], idemKey: "acc-dl" }, yard).duplicate && bal(mach.id, "w1").RENTED === 4);
    const rt1 = returnRental(rr.rental.id, { lines: [{ idx: 0, qty: 1, cond: "GOOD" }], at: dayStart(day0 + 1) + 10 * 3600000, idemKey: "acc-rn1" }, yard);
    check(G5, "بعد رد قطعة: المتاح 7 وعهدة المشروع 3 والعقد مسترجع جزئيًا", bal(mach.id, "w1").AVAILABLE === 7 && custodyRows(cust.id, pB.id).find((r) => r.pid === mach.id).onSite === 3 && rentalStatusCalc(rr.rental) === "PARTIALLY_RETURNED");
    check(G5, "رد كمية أكبر من الموجود مرفوض", !!expectErr(() => returnRental(rr.rental.id, { lines: [{ idx: 0, qty: 4, cond: "GOOD" }], idemKey: "acc-rn-x" }, yard)));
    const rt2 = returnRental(rr.rental.id, { lines: [{ idx: 0, qty: 3, cond: "GOOD" }], at: dayStart(day0 + 2) + 10 * 3600000, idemKey: "acc-rn2" }, yard);
    docs.push(["كشف دخول 1", rt1.rn.no], ["كشف دخول 2", rt2.rn.no]);
    check(G5, "بعد رد الباقي: المتاح 10 والعهدة صفر", bal(mach.id, "w1").AVAILABLE === 10 && custodyRows(cust.id, pB.id).find((r) => r.pid === mach.id).onSite === 0 && rentalStatusCalc(rr.rental) === "RETURNED");
    check(G5, "العهدة انتهت والدين المالي باقٍ حتى القبض", invRemaining(rr.invoice) === 13800);
    const pr = recordPayment({ customerId: cust.id, allocations: [{ invoiceId: rr.invoice.id, amount: 13800 }], method: "CASH", accountId: "a-cash", repId: "r1", idemKey: "acc-pr" }, fin);
    docs.push(["سند قبض الإيجار", pr.no]);
    check(G5, "تحصيل الإيجار يحدّث الفاتورة ورصيد العقد المالي", invStatus(rr.invoice) === "PAID" && rentalInvoiced(rr.rental) - S.invoices.filter((i) => i.refId === rr.rental.id).reduce((a, i) => a + invPaid(i), 0) === 0);
    check(G5, "لا قيمة إضافية لأن الرد تم خلال المدة", rentalUnbilled(rr.rental).gross === 0);

    /* 6. مشروعان */
    // قواعد الأعمال: BR-011
    const G6 = "6. مشروعان لنفس العميل ونفس الصنف دون اختلاط";
    const q3 = S.products.find((p) => p.family === "قائم" && p.len === 3);
    const cA = custodyRows(cust.id, pA.id).filter((r) => r.pid === q3.id).reduce((a, r) => a + r.onSite, 0);
    const cAll = custodyRows(cust.id).filter((r) => r.pid === q3.id).reduce((a, r) => a + r.onSite, 0);
    const rx = createRental({ customerId: cust.id, projectId: pB.id, wh: "w1", basis: "MONTHLY", periods: 1, lines: [{ pid: q3.id, qty: 2 }], idemKey: "acc-r2" }, s1);
    deliverRental(rx.rental.id, { lines: [{ idx: 0, qty: 2 }], idemKey: "acc-r2-dl" }, yard);
    const rA = S.rentals.find((r) => r.projectId === pA.id && r.lines[0].pid === q3.id && r.lines[0].delivered > r.lines[0].returned);
    returnRental(rA.id, { lines: [{ idx: 0, qty: 1, cond: "GOOD" }], idemKey: "acc-r2-rn" }, yard);
    const cA2 = custodyRows(cust.id, pA.id).filter((r) => r.pid === q3.id).reduce((a, r) => a + r.onSite, 0);
    const cB2 = custodyRows(cust.id, pB.id).filter((r) => r.pid === q3.id).reduce((a, r) => a + r.onSite, 0);
    check(G6, "رد قطعة من «المستودع» لا يغيّر عهدة «المجمع»", cA2 === cA - 1 && cB2 === 2, `المستودع ${cA}→${cA2} · المجمع ${cB2}`);
    check(G6, "إجمالي العميل = مجموع المشروعين", custodyRows(cust.id).filter((r) => r.pid === q3.id).reduce((a, r) => a + r.onSite, 0) === cAll - 1 + 2);
    check(G6, "سندات مشروع لا تظهر في المشروع الآخر", customerDocuments(cust.id, pA.id).every((d) => d.projectId === pA.id) && customerDocuments(cust.id, pB.id).every((d) => d.projectId === pB.id));
    check(G6, "مستندات عميل لا تظهر في ملف عميل آخر", customerDocuments(S.customers[1].id).every((d) => byId(S.sales, d.id)?.customerId !== cust.id && byId(S.payments, d.id)?.customerId !== cust.id));

    /* 7. البحث */
    // قواعد الأعمال: BR-020
    const G7 = "7. البحث بالمفاتيح الخمسة";
    const comp = S.customers.find((c) => c.type === "COMPANY" && c.cr);
    const ind = S.customers.find((c) => c.nationalId);
    const iq = S.customers.find((c) => c.iqama);
    const ar = (s) => s.replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]);
    const found = (q, c) => searchCustomers(q).some((x) => x.customer.id === c.id);
    check(G7, "السجل التجاري (بأرقام عربية)", found(ar(comp.cr), comp), ar(comp.cr));
    check(G7, "الجوال بصيغة +966", found("+966 " + comp.mobile.slice(1), comp), "+966 " + comp.mobile.slice(1));
    check(G7, "اسم العلامة التجارية", found(comp.tradeName, comp), comp.tradeName);
    check(G7, "الهوية الوطنية", found(ind.nationalId, ind), ind.nationalId);
    check(G7, "الإقامة", found(iq.iqama, iq), iq.iqama);
    check(G7, "لا تُملأ حقول غير منطبقة (منشأة بلا هوية، فرد بلا سجل)", !comp.nationalId && !comp.iqama && !ind.cr);

    /* 8. المصروف */
    // قواعد الأعمال: BR-040
    const G8 = "8. المصروفات وحد الاعتماد 5,000";
    const c0 = accountBalance("a-cash");
    const e1 = createExpense({ cat: "إعاشة وطعام", amount: 499999, accountId: "a-cash", idemKey: "acc-e1" }, fin).expense;
    check(G8, "4,999.99 يُرحّل مباشرة", e1.status === "APPROVED" && accountBalance("a-cash") === c0 - 499999);
    const c1 = accountBalance("a-cash");
    const e2 = createExpense({ cat: "إعاشة وطعام", amount: 500000, accountId: "a-cash", idemKey: "acc-e2" }, fin).expense;
    check(G8, "5,000 ينتظر الموافقة ولا يخصم", e2.status === "PENDING" && accountBalance("a-cash") === c1);
    const e3 = createExpense({ cat: "مصروف صيانة", amount: 750000, accountId: "a-cash", idemKey: "acc-e3" }, fin).expense;
    const ap3 = S.approvals.find((a) => a.entityId === e3.id);
    decideApproval(ap3.id, "APPROVED", "", owner);
    check(G8, "7,500 بعد موافقة المالك يُخصم مرة واحدة", accountBalance("a-cash") === c1 - 750000);
    check(G8, "اعتماد المصروف مرتين من جلستين ⇐ قيد واحد", !!expectErr(() => decideApproval(ap3.id, "APPROVED", "", owner)) && transactions().filter((t) => t.ref === e3.id).length === 1);
    const ap2 = S.approvals.find((a) => a.entityId === e2.id);
    decideApproval(ap2.id, "REJECTED", "غير ضروري", owner);
    check(G8, "رفض مصروف يترك الحساب دون خصم ويحفظ السبب", accountBalance("a-cash") === c1 - 750000 && e2.reason === "غير ضروري" && e2.reviewedBy === owner.id);

    /* 9. سند لأمر */
    // قواعد الأعمال: BR-022
    const G9 = "9. سند لأمر";
    const cc = accountBalance("a-cash");
    S.promissory.push({ id: "pn-acc", no: "PN-TEST", customerId: cust.id, projectId: pA.id, amount: 100000, at: Date.now(), due: null, status: "ACTIVE", by: fin.id });
    VER++;
    check(G9, "إصدار سند لأمر 1,000 لا يغيّر الصندوق", accountBalance("a-cash") === cc);
    check(G9, "يظهر في بروفايل المشروع الصحيح فقط", customerDocuments(cust.id, pA.id).some((d) => d.id === "pn-acc") && !customerDocuments(cust.id, pB.id).some((d) => d.id === "pn-acc"));

    /* 11. مطابقة كشف «محمد» من ملفات المؤسسة */
    // قواعد الأعمال: BR-015
    const G11 = "11. فاتورة إيجارات الفترة بطريقة المؤسسة (كشف محمد)";
    const moh = S.customers.find((c) => c.name === "محمد");
    const rMoh = S.rentals.find((r) => r.customerId === moh.id);
    const t0 = Math.min(...S.movements.filter((m) => m.rentalId === rMoh.id && m.type === "RENTAL_OUT").map((m) => dayNo(m.at)));
    const prow = rentalPeriodRows(moh.id, null, t0, t0 + 118);
    const amt = (n) => prow.filter((r) => r.name.startsWith(n)).reduce((s, r) => s + r.amount, 0);
    check(G11, "برواز 2م: 125 × 9 ÷ 30 × 119 يومًا = 4,462.50", amt("برواز 2م") === 446250, (amt("برواز 2م") / 100).toFixed(2));
    check(G11, "بنطي: 30 × 10 ÷ 30 × 119 = 1,190.00", amt("بنطي") === 119000);
    check(G11, "مرابيع 3م: 10 × 150 ÷ 30 × 115 = 5,750.00", amt("مرابيع") === 575000);
    check(G11, "بلايود: 150 × 10 ÷ 30 × 110 = 5,500.00", amt("بلايود") === 550000);
    check(G11, "المائل والأفقي بسعر صفر يظهران للمطابقة الكمية", prow.some((r) => r.name.startsWith("مائل") && r.amount === 0) && prow.some((r) => r.name.startsWith("أفقي") && r.amount === 0));
    const totM = prow.reduce((s, r) => s + r.amount, 0);
    check(G11, "إجمالي الفترة 16,902.50 (مطابق لملف المؤسسة)", totM === 1690250, (totM / 100).toFixed(2));
    check(G11, "أجرة النقل 180 بند مستقل في حساب العميل", S.invoices.some((i) => i.customerId === moh.id && i.kind === "FEES" && i.taxable === 18000));
    const bills = S.rentals.filter((r) => r.customerId === moh.id).map((r) => billRental(r.id, fin, t0 + 119));
    check(G11, "إصدار الفاتورة ثم إعادة الحساب لنفس الفترة ⇐ لا شيء غير مفوتر", bills[0].taxable === 1690250 && rentalPeriodRows(moh.id, null, t0, t0 + 118).length === 0);

    /* 12. الإلغاء والإغلاق وحماية الصندوق */
    // قواعد الأعمال: BR-013 BR-041 BR-042 BR-043
    const G12 = "12. إلغاء البيع، إغلاق العقد وإلغاؤه، وحماية الصندوق";
    const fr2 = S.products.find((p) => p.testTag === "TEST_FRAME");
    const av0 = bal(fr2.id, "w1").AVAILABLE;
    const cs1 = createSale({ customerId: cust.id, projectId: pA.id, wh: "w1", lines: [{ pid: fr2.id, count: 2, price: 10000 }], term: "CREDIT", idemKey: "acc-cancel-sale" }, s1);
    check(G12, "البائع لا يملك إلغاء البيع", !!expectErr(() => cancelSale(cs1.sale.id, "خطأ", s1)));
    cancelSale(cs1.sale.id, "طلب العميل", owner);
    check(G12, "إلغاء البيع يعيد الكمية ويلغي الفاتورة وذمتها", bal(fr2.id, "w1").AVAILABLE === av0 && invStatus(cs1.invoice) === "CANCELLED" && invRemaining(cs1.invoice) === 0);
    const cr = createRental({ customerId: cust.id, projectId: pA.id, wh: "w1", basis: "DAILY", periods: 2, lines: [{ pid: mach.id, qty: 3, rate: 1000 }], idemKey: "acc-cancel-rent" }, s1);
    cancelRental(cr.rental.id, "تأجل المشروع", owner);
    check(G12, "إلغاء عقد قبل التسليم يفك الحجز ويلغي فاتورته", bal(mach.id, "w1").RESERVED === 0 && bal(mach.id, "w1").AVAILABLE === 10 && invStatus(cr.invoice) === "CANCELLED");
    const pr2 = createRental({ customerId: cust.id, projectId: pA.id, wh: "w1", basis: "DAILY", periods: 2, mode: "OPEN", lines: [{ pid: mach.id, qty: 5, rate: 1000 }], idemKey: "acc-close-rent" }, s1);
    deliverRental(pr2.rental.id, { lines: [{ idx: 0, qty: 3 }], idemKey: "acc-close-dl" }, yard);
    check(G12, "لا يُغلق عقد ما زالت معداته لدى العميل", !!expectErr(() => closeRental(pr2.rental.id, fin)));
    returnRental(pr2.rental.id, { lines: [{ idx: 0, qty: 3, cond: "GOOD" }], idemKey: "acc-close-rn" }, yard);
    const closed = closeRental(pr2.rental.id, fin);
    check(G12, "إغلاق العقد يفوتر الأيام ويفك حجز ما لم يُسلَّم (2 قطعة)", closed.rental.status === "CLOSED" && bal(mach.id, "w1").RESERVED === 0 && bal(mach.id, "w1").AVAILABLE === 10 && !!closed.bill);
    check(G12, "لا تسليم على عقد مغلق", !!expectErr(() => deliverRental(pr2.rental.id, { lines: [{ idx: 0, qty: 1 }], idemKey: "acc-x-dl" }, yard)));
    const big = createExpense({ cat: "مصروف صيانة", amount: Math.max(accountBalance("a-cash"), S.settings.expenseThreshold) + 100, accountId: "a-cash", idemKey: "acc-big" }, fin).expense;
    check(G12, "الكفيل الغارم: الهوية بلا اسم مرفوضة، والصيغ العربية و+966 تُوحَّد، والهوية القصيرة مرفوضة", !!expectErr(() => updateGuarantor(cust.id, { guarantorId: "1023456789" }, s1)) && updateGuarantor(cust.id, { guarantor: "كفيل", guarantorId: "١٠٢٣٤٥٦٧٨٩", guarantorMobile: "+966 55 123 4567" }, s1).guarantorMobile === "0551234567" && !!expectErr(() => updateGuarantor(cust.id, { guarantor: "كفيل", guarantorId: "12345" }, s1)));
    check(G12, "الصندوق لا يصرف أكثر من رصيده (يُرفض الاعتماد)", big.status === "PENDING" && !!expectErr(() => decideApproval(S.approvals.find((x) => x.entityId === big.id).id, "APPROVED", "", owner)) && accountBalance("a-cash") >= 0);

    /* 13. الأدوات المساعدة */
    // قواعد الأعمال: BR-015 BR-044
    const G13 = "13. الأدوات المساعدة (الحاسبة، حاسبة الإيجار، التاريخ، واتساب)";
    check(G13, "الحاسبة: 3 × 100 + 15% = 345 وتقبل الأرقام العربية", calcEval("3 × 100 + 15%") === 345 && calcEval("٢+٣×٤") === 14 && calcEval("(10+5)÷3") === 5);
    check(G13, "الحاسبة ترفض الصيغة الخاطئة والقسمة على صفر", !!expectErr2(() => calcEval("2+*3")) && !!expectErr2(() => calcEval("5÷0")));
    const qq = quickRentalQuote(125, 900, 119, 15);
    check(G13, "حاسبة الإيجار = قاعدة الفوترة: 125 × 9 ÷ 30 × 119 = 4,462.50", qq.amount === 446250 && qq.vat === 66938 && qq.total === 513188, (qq.amount / 100).toFixed(2));
    check(G13, "الأيام بين تاريخين شاملة: 01/02 ← 30/05 = 119", inclusiveDays("2026-02-01", "2026-05-30") === 119);
    const h = hijriParts(parseDay("2026-11-26") + 12 * 3600000);
    const back = hijriToGregorian(h.y, h.m, h.d);
    check(G13, "التحويل هجري ↔ ميلادي يرجع لنفس اليوم", back !== null && isoDay(back) === "2026-11-26", `${h.d}/${h.m}/${h.y}`);
    check(G13, "رقم واتساب الدولي من الجوال (أرقام عربية و+966)", waNumber("٠٥٠١٢٣٤٥٦٧") === "966501234567" && waNumber("+966 50 123 4567") === "966501234567" && waNumber("123") === "");
    const invW = S.invoices.find((i) => invRemaining(i) > 0);
    check(G13, "رسالة واتساب للفاتورة تحمل المتبقي الصحيح ورقمها", msgInvoice(invW).includes(nf2.format(invRemaining(invW) / 100)) && msgInvoice(invW).includes(invW.no));
    check(G13, "التفقيط: 16,902.50", tafqeet(1690250).includes("ستة عشر ألف") && tafqeet(1690250).includes("خمسون هللة"));

    /* 15. القيود المحاسبية */
    // قواعد الأعمال: BR-046 BR-047 BR-048
    const G15 = "15. القيود المحاسبية وميزان المراجعة";
    check(G15, "كل القيود التلقائية متوازنة (المدين = الدائن)", journal().every(isBalanced), `${journal().length} قيد`);
    check(G15, "القيود تطابق الدفاتر: الصندوق والبنوك، الذمم، الضريبة، التأمينات، المخزون", ledgerReconcile().length === 0, ledgerReconcile().join(" | "));
    const je345 = journal().find((e) => e.no === "JE-" + r1.invoice.no);
    check(G15, "فاتورة 345: مدين الذمم 345 / دائن المبيعات 300 / دائن الضريبة 45", !!je345 && je345.lines.some((l) => l.acc === "1201" && l.dr === 34500) && je345.lines.some((l) => l.acc === "4101" && l.cr === 30000) && je345.lines.some((l) => l.acc === "2201" && l.cr === 4500));
    const jp1 = journal().find((e) => e.no === "JE-" + p1.no);
    check(G15, "سند قبض 100 نقدًا: مدين الصندوق / دائن الذمم", !!jp1 && jp1.lines.some((l) => l.acc === glCash("a-cash") && l.dr === 10000) && jp1.lines.some((l) => l.acc === "1201" && l.cr === 10000));
    check(G15, "القيد غير المتوازن يُرفض", !!expectErr(() => createJournalEntry({ memo: "اختبار", lines: [{ acc: "5901", dr: 1000 }, { acc: "3101", cr: 999 }] }, owner)));
    check(G15, "القيد اليدوي على حساب رقابي (الصندوق أو الذمم) يُرفض", !!expectErr(() => createJournalEntry({ memo: "اختبار", lines: [{ acc: glCash("a-cash"), dr: 1000 }, { acc: "3101", cr: 1000 }] }, owner)) && !!expectErr(() => createJournalEntry({ memo: "اختبار", lines: [{ acc: "1201", dr: 1000 }, { acc: "4301", cr: 1000 }] }, owner)));
    check(G15, "البائع لا يسجل قيودًا", !!expectErr(() => createJournalEntry({ memo: "اختبار", lines: [{ acc: "5901", dr: 1000 }, { acc: "3101", cr: 1000 }] }, s1)));
    const n0 = journal().length;
    const jvF = createJournalEntry({ memo: "إهلاك المعدات", lines: [{ acc: "5901", dr: 50000 }, { acc: "3101", cr: 50000 }], idemKey: "acc-jv-1" }, fin);
    const jvF2 = createJournalEntry({ memo: "إهلاك المعدات", lines: [{ acc: "5901", dr: 50000 }, { acc: "3101", cr: 50000 }], idemKey: "acc-jv-1" }, fin);
    check(G15, "قيد المالية ينتظر اعتماد المالك ولا يدخل الميزان قبله، وتكراره لا يُنشئ قيدًا ثانيًا", jvF.status === "PENDING" && jvF2.id === jvF.id && journal().length === n0 && S.approvals.some((a) => a.type === "JOURNAL" && a.entityId === jvF.id));
    decideApproval(S.approvals.find((a) => a.type === "JOURNAL" && a.entityId === jvF.id).id, "APPROVED", "", owner);
    const bal5901 = glBalance("5901");
    check(G15, "بعد اعتماد المالك يُرحّل القيد ويبقى الميزان متوازنًا", jvF.status === "POSTED" && journal().length === n0 + 1 && ledgerReconcile().length === 0);
    check(G15, "عكس القيد للمالك فقط، ويرجع الرصيد كما كان، ولا يُعكس مرتين", !!expectErr(() => reverseJournalEntry(jvF.id, fin)) && reverseJournalEntry(jvF.id, owner) && glBalance("5901") === bal5901 - 50000 && !!expectErr(() => reverseJournalEntry(jvF.id, owner)));
    const tbx = trialBalance(-Infinity, Infinity);
    check(G15, "ميزان المراجعة: مجموع المدين = مجموع الدائن", tbx.tot.dr === tbx.tot.cr && tbx.tot.closeDr === tbx.tot.closeCr, `${(tbx.tot.dr / 100).toFixed(2)}`);
    const glc = accountLedger(glCash("a-cash"), -Infinity, Infinity);
    const mid = Date.now() - 20 * DAY;
    const glh = accountLedger(glCash("a-cash"), mid, Infinity);
    check(G15, "دفتر الأستاذ: رصيد آخر المدة للصندوق = رصيده في الدفتر، والرصيد المتحرك يبدأ من رصيد أول المدة", glc.close === accountBalance("a-cash") && glh.open === accountBalance("a-cash", mid) && glh.close === glh.open + glh.dr - glh.cr, `${(glc.close / 100).toFixed(2)}`);
    docs.push(["قيد يدوي", jvF.no]);

    /* 16. القوائم المالية والإقفال والأستاذ المساعد ومراكز التكلفة */
    // قواعد الأعمال: BR-049 BR-050 BR-051
    const G16 = "16. القوائم المالية، إقفال الفترات، الأستاذ المساعد، مراكز التكلفة";
    const pFrom = Date.now() - 60 * DAY,
      pTo = dayStart(dayNo(Date.now()) + 1);
    const isx = incomeStatement(pFrom, pTo);
    check(G16, "قائمة الدخل: صافي الربح = صافي ميزان المراجعة لنفس الفترة", isx.net === trialBalance(pFrom, pTo).net, (isx.net / 100).toFixed(2));
    const bsx = balanceSheet(pTo);
    check(G16, "المركز المالي متوازن: الأصول = الخصوم + حقوق الملكية", bsx.balanced && bsx.A > 0, `${(bsx.A / 100).toFixed(2)}`);
    const cfx = cashFlow(pFrom, pTo);
    check(G16, "التدفقات النقدية: أول المدة + صافي التغير = آخر المدة = مجموع أرصدة الصناديق والبنوك", cfx.begin + cfx.net === cfx.end && cfx.end === S.accounts.reduce((s, a) => s + accountBalance(a.id), 0));
    const sl = customerSubledger(-Infinity, pTo);
    check(G16, "الأستاذ المساعد: مجموع أرصدة العملاء = حساب الذمم 1201، ورصيد كل عميل = ذمته في بروفايله", sl.tot.close === sl.gl && S.customers.every((c) => (sl.rows.find((r) => r.cu === c.id)?.close || 0) === customerSummary(c.id).balance));
    const ccx = costCenters(pFrom, pTo);
    check(G16, "مراكز التكلفة: مجموع أرباح المشاريع وغير الموزع = صافي الربح", ccx.tot.profit === isx.net && ccx.rows.some((r) => r.pj));
    const yday = isoDay(Date.now() - DAY);
    check(G16, "الإقفال للمالك فقط، ولا يُقفل اليوم الحالي", !!expectErr(() => closePeriod(yday, fin)) && !!expectErr(() => closePeriod(isoDay(Date.now()), owner)));
    const cl = closePeriod(yday, U("sulaiman"));
    const invOpen = S.invoices.find((i) => invRemaining(i) > 500);
    check(G16, "بعد الإقفال: سند قبض أو قيد بتاريخ داخل الفترة المقفلة يُرفض", !!expectErr(() => recordPayment({ customerId: invOpen.customerId, allocations: [{ invoiceId: invOpen.id, amount: 100 }], method: "CASH", accountId: "a-cash", at: Date.now() - 2 * DAY }, fin)) && !!expectErr(() => createJournalEntry({ at: Date.now() - 2 * DAY, memo: "اختبار", lines: [{ acc: "5901", dr: 100 }, { acc: "3101", cr: 100 }] }, U("sulaiman"))), cl.through);
    const payToday = recordPayment({ customerId: invOpen.customerId, allocations: [{ invoiceId: invOpen.id, amount: 100 }], method: "CASH", accountId: "a-cash", idemKey: "acc-after-close" }, fin);
    check(G16, "عمليات اليوم مسموحة بعد الإقفال، وإعادة الفتح تحتاج سببًا وتُسجَّل", !!payToday && !!expectErr(() => reopenPeriod("", U("sulaiman"))) && reopenPeriod("تصحيح اختبار", U("sulaiman")) === null && S.audit.some((a) => a.action === "PERIOD_REOPEN"));

    /* 17. المخزون كما في تاريخ */
    // قواعد الأعمال: BR-052
    const G17 = "17. المخزون كما في تاريخ (داخل المستودع / بره عند العملاء)";
    const nowAll = balancesAsOf(Infinity);
    check(G17, "العدد الكلي والمؤجر وعرض «كما في تاريخ» للمالك والمالية فقط", can(owner, "stock.report") && can(fin, "stock.report") && !can(s1, "stock.report") && !can(yard, "stock.report"));
    check(G17, "رصيد «كما في اليوم» من الدفتر = الرصيد الحالي لكل صنف", S.products.every((p) => STATES.every((k) => (nowAll[p.id]?.[k] || 0) === balAll(p.id)[k])));
    const sAt = r1.sale.at;
    const beforeSale = balancesAsOf(sAt, "w1")[frame.id].AVAILABLE,
      afterSale = balancesAsOf(sAt + 1, "w1")[frame.id].AVAILABLE;
    check(G17, "قبل بيع 3 إطارات كان المتاح أكثر بـ 3، وبعده أقل بـ 3", beforeSale - afterSale === 3, `${beforeSale} ← ${afterSale}`);
    const pastDay = dayStart(dayNo(Date.now()) - 30);
    const past = balancesAsOf(pastDay);
    const rentedPast = S.products.reduce((s, p) => s + (past[p.id]?.RENTED || 0), 0);
    const custodyPast = S.movements.filter((m) => m.at < pastDay && m.rentalId && (m.to === "RENTED" || m.from === "RENTED")).reduce((s, m) => s + (m.to === "RENTED" ? m.qty : 0) - (m.from === "RENTED" ? m.qty : 0), 0);
    check(G17, "«بره» قبل 30 يومًا = مجموع العهد عند العملاء في ذلك اليوم", rentedPast === custodyPast && rentedPast >= 0, `${rentedPast} قطعة`);

    /* 18. النماذج الورقية: كرت الحديد وكرت الأخشاب وكشف دخول الأخشاب */
    // قواعد الأعمال: BR-053
    const G18 = "18. كروت الحساب وكشف الدخول كما في الورق";
    let okSplit = true, okPieces = true;
    for (const c of S.customers) {
      const st = paperCardRows(c.id, null, "steel"), tb = paperCardRows(c.id, null, "timber");
      if (st.balance + tb.balance !== customerSummary(c.id).balance) okSplit = false;
      const onSite = (card) => S.rentals.filter((r) => r.customerId === c.id).flatMap((r) => r.lines).filter((l) => cardOfPid(l.pid) === card).reduce((a, l) => a + l.delivered - l.returned, 0);
      const cardTot = (x) => x.tot.reduce((a, v) => a + v, 0) + Object.values(x.otherTot).reduce((a, v) => a + v, 0);
      if (cardTot(st) !== onSite("steel") || cardTot(tb) !== onSite("timber")) okPieces = false;
    }
    check(G18, "رصيد كرت الحديد + رصيد كرت الأخشاب = ذمة العميل (لكل العملاء)", okSplit);
    check(G18, "عهدة كل كرت (أعمدته + «أخرى») = القطع عند العميل من أصنافه — لا قطعة تضيع", okPieces);
    const plyCols = leafCols(TIMBER_CARD).filter((c) => c.group?.g === "بلايود").map((c) => c.h + "=" + c.fams[0]).join("، ");
    check(G18, "كرت الأخشاب: بلايود ج = جديد، م = مستعمل، ووجه واحد — كل نوع عمود", plyCols === "ج=بلايود جديد، م=بلايود مستعمل، وجه واحد=بلايود وجه واحد", plyCols);
    check(G18, "أصناف الورق موجودة في القائمة: برواز 1م، خزان، قمطة، عامود دائري، وبلايود مستعمل ووجه واحد", ["برواز 1م", "خزان", "قمطة", "عامود دائري", "بلايود مستعمل", "بلايود وجه واحد"].every((f) => S.products.some((x) => x.family === f)));
    const old = JSON.parse(JSON.stringify(S));
    old.version = 6;
    old.products = old.products.filter((x) => !["برواز 1م", "خزان", "قمطة", "عامود دائري", "بلايود مستعمل", "بلايود وجه واحد"].includes(x.family));
    for (const x of old.products) if (x.family === "بلايود جديد") { x.family = "بلايود"; x.name = x.name.replace("بلايود جديد", "بلايود"); }
    const nOld = old.products.length, movN = old.movements.length;
    const mig = migrateState(old);
    check(G18, "بيانات محفوظة قديمة (إصدار 6) تُرقّى بلا فقد (حتى الإصدار الحالي 8): البلايود يصير «جديد» وتُضاف الأصناف الجديدة برصيد صفر", mig.version === 8 && !mig.products.some((x) => x.family === "بلايود") && mig.products.length === nOld + buildProducts().filter((x) => x.late).length && mig.movements.length === movN && new Set(mig.products.map((x) => x.id)).size === mig.products.length, `${nOld} ← ${mig.products.length}`);
    const rnT = S.returns.find((x) => x.lines.some((l) => isTimber(l.pid)));
    check(G18, "كشف الدخول الذي فيه أخشاب يُطبع على نموذج «كشف دخول اخشاب»", !!rnT && timberReturnSheet(rnT, byId(S.customers, rnT.customerId), byId(S.rentals, rnT.rentalId)).includes("إجمالي الطويل"));

    /* 19. الفوترة الإلكترونية — المرحلة الثانية (CR-013) */
    // قواعد الأعمال: BR-054
    const G19 = "19. الفوترة الإلكترونية: الاعتماد قبل التسليم، الإبلاغ، الإشعار الدائن";
    const zProj = (c) => S.projects.find((p) => p.customerId === c.id)?.id;
    // BR-060: الربط غير مفعّل افتراضيًا — المستند يُحفظ «جاهزًا» بشكله الضريبي ولا يُرسل ولا يُعلَّق
    const zNoAddr = S.customers.find((c) => c.type === "COMPANY" && addrMissing(c).length && zProj(c)) || cust;
    const zOff = createSale({ customerId: zNoAddr.id, projectId: zProj(zNoAddr), wh: "w1", lines: [{ pid: frame.id, count: 1, price: 10000 }], term: "CREDIT", idemKey: "z-off" }, s1).invoice;
    check(G19, "الربط غير مفعّل: الفاتورة «جاهزة» بشكلها الضريبي، تُطبع، ولا تُرسل حتى لو نقصت بيانات العميل", !zatcaLinked() && zOff.zatca.status === "READY" && !!zOff.form && canDeliver(zOff) && zatcaRetryAll() === 0 && zOff.zatca.status === "READY");
    check(G19, "البائع والمالية لا يفعّلان الربط — المالك فقط", !!expectErr(() => setZatcaLink(true, fin)) && !!expectErr(() => setZatcaLink(true, s1)));
    const zPre = setZatcaLink(true, owner);
    check(G19, "تفعيل الربط: المستندات الجاهزة صدرت قبل الربط فتصبح «قبل الربط» ولا تُرسل بأثر رجعي", zatcaLinked() && zPre > 0 && zOff.zatca.status === "PRE" && !zatcaDocs().some(({ d }) => d.zatca?.status === "READY"));
    // صفحة الطباعة نفسها (كما يفتحها المستخدم) ترفض الضريبية غير المعتمدة
    const route_print_blocked = (inv) => {
      const r = ROUTES.find((x) => x.re.test("/print/invoice/" + inv.id));
      const meBefore = ME;
      ME = owner;
      try {
        return r.fn({ id: inv.id }, {}).includes("لا تُطبع ولا تُرسل للعميل قبل اعتماد الهيئة");
      } finally {
        ME = meBefore;
      }
    };
    const zSell = (c, key) => createSale({ customerId: c.id, projectId: zProj(c), wh: "w1", lines: [{ pid: frame.id, count: 1, price: 10000 }], docDisc: 0, term: "CREDIT", idemKey: key }, s1).invoice;
    const zCo = S.customers.find((c) => c.type === "COMPANY" && !addrMissing(c).length && zProj(c));
    const zInd = S.customers.find((c) => c.type === "INDIVIDUAL" && zProj(c));
    const z1 = zSell(zCo, "z-1");
    check(G19, "عميل منشأة ← فاتورة ضريبية تعتمدها الهيئة قبل التسليم", z1.form === "STANDARD" && z1.zatca.status === "CLEARED" && canDeliver(z1), `${z1.no}: ${z1.zatca.status}`);
    const z2 = zSell(zInd, "z-2");
    check(G19, "عميل فرد ← فاتورة مبسطة تُسلّم ثم تُبلّغ", z2.form === "SIMPLIFIED" && z2.zatca.status === "REPORTED" && canDeliver(z2), `${z2.no}: ${z2.zatca.status}`);
    S.settings.zatcaOffline = true;
    const z3 = zSell(zCo, "z-3"), z4 = zSell(zInd, "z-4");
    check(G19, "انقطاع الهيئة: الضريبية معلّقة ولا تُطبع، والمبسطة تُسلّم فورًا وتنتظر الإبلاغ", z3.zatca.status === "PENDING" && !canDeliver(z3) && route_print_blocked(z3) && z4.zatca.status === "PENDING" && canDeliver(z4));
    check(G19, "البيع نفسه لم يتوقف عند الانقطاع: الفاتورة والذمة والمخزون مسجلة", invRemaining(z3) === z3.total && S.sales.some((x) => x.invoiceId === z3.id));
    S.settings.zatcaOffline = false;
    const zSent = zatcaRetryAll();
    check(G19, "عودة الاتصال: إرسال المعلّق ← معتمدة ومُبلّغ عنها", z3.zatca.status === "CLEARED" && z4.zatca.status === "REPORTED" && zSent >= 2, `أُرسل ${zSent}`);
    const zGold = S.customers.find((c) => c.tradeName === "المسار الذهبي");
    const z5 = zSell(zGold, "z-5");
    check(G19, "منشأة بلا عنوان وطني ← «معلّقة: بيانات ناقصة» برسالة تسمي الناقص، ولا تُطبع", z5.zatca.status === "HELD" && z5.zatca.reason.includes("رقم المبنى") && !canDeliver(z5), z5.zatca.reason);
    check(G19, "تنبيه للمالك والمالية بالفاتورة المعلّقة", notificationsFor(owner).some((n) => n.key === "zh-" + z5.id) && !notificationsFor(s1).some((n) => n.key === "zh-" + z5.id));
    check(G19, "عنوان غير صالح يُرفض (رقم المبنى 4 أرقام)", !!expectErr(() => updateNationalAddress(zGold.id, { building: "12", street: "قباء", district: "قربان", postal: "42311" }, fin)));
    const zUp = updateNationalAddress(zGold.id, { building: "2468", street: "قباء", district: "قربان", postal: "42311" }, fin);
    check(G19, "إكمال العنوان ← تُرسل فواتير العميل المعلّقة تلقائيًا وتُعتمد", z5.zatca.status === "CLEARED" && zUp.sent >= 1);
    const z6 = zSell(zCo, "z-6");
    const zBefore = customerSummary(zCo.id).balance;
    cancelSale(S.sales.find((x) => x.invoiceId === z6.id).id, "مرتجع كامل بطلب العميل", owner);
    const zCn = S.creditNotes.find((n) => n.invoiceId === z6.id);
    check(G19, "إلغاء البيع يصدر إشعارًا دائنًا مستقلًا برقمه وسببه ويشير للفاتورة الأصلية", !!zCn && zCn.no.startsWith("CN-") && zCn.reason === "مرتجع كامل بطلب العميل" && zCn.total === z6.total && z6.creditNoteId === zCn.id && z6.cancelNote.includes(zCn.no), zCn?.no);
    check(G19, "الإشعار الدائن يُرسل للهيئة بنفس نوع الفاتورة", zCn.form === "STANDARD" && zCn.zatca.status === "CLEARED");
    check(G19, "الذمة تنقص بقيمة الفاتورة بالضبط", zBefore - customerSummary(zCo.id).balance === z6.total);
    const zOld7 = JSON.parse(JSON.stringify(S));
    zOld7.version = 7;
    for (const i of zOld7.invoices) delete i.form, delete i.zatca, delete i.creditNoteId;
    delete zOld7.creditNotes;
    const zCancelled = zOld7.invoices.filter((i) => i.status === "CANCELLED").length;
    const zTotals7 = zOld7.invoices.reduce((a, i) => a + i.total, 0);
    const zM8 = migrateState(zOld7);
    check(G19, "ترقية بيانات الإصدار 7: الفواتير السابقة «قبل الربط»، والملغاة تأخذ إشعارًا دائنًا، والمبالغ لا تتغير", zM8.version === 8 && zM8.invoices.every((i) => i.zatca?.status === "PRE" && i.form) && zM8.creditNotes.length === zCancelled && zM8.invoices.reduce((a, i) => a + i.total, 0) === zTotals7, `${zCancelled} إشعار`);
    docs.push(["إشعار دائن", zCn.no]);

    /* 20. إضافة كمية على عقد قائم لنفس المشروع (CR-015) */
    // قواعد الأعمال: BR-055
    const G20 = "20. إضافة كمية على نفس العقد، والرد يُغلق الإضافة أولًا";
    const aDay = dayNo(Date.now());
    const aAt = (d, h = 10) => dayStart(aDay + d) + h * 3600000;
    const aProd = S.products.find((x) => !x.testTag && x.rentM > 0 && bal(x.id, "w1").AVAILABLE >= 400);
    const aCust = S.customers.find((c) => c.type === "COMPANY" && S.projects.some((x) => x.customerId === c.id));
    const aProj = S.projects.find((x) => x.customerId === aCust.id).id;
    const ar0 = createRental({ customerId: aCust.id, projectId: aProj, wh: "w1", basis: "MONTHLY", periods: 1, mode: "FIXED", lines: [{ pid: aProd.id, qty: 200 }], start: aAt(-29), at: aAt(-29), idemKey: "acc-add-r" }, owner).rental;
    deliverRental(ar0.id, { lines: [{ idx: 0, qty: 200 }], at: aAt(-29, 11), idemKey: "acc-add-d0" }, owner);
    const avail0 = bal(aProd.id, "w1").AVAILABLE;
    const add1 = addToRental(ar0.id, { pid: aProd.id, qty: 100, pricing: "SAME", days: 10, at: aAt(-19), idemKey: "acc-add-1" }, owner);
    check(G20, "الإضافة بنفس السعر بند مستقل بسعر العقد نفسه، والكمية تُحجز من المستودع", add1.idx === 1 && add1.line.rate === ar0.lines[0].rate && add1.line.addition.pricing === "SAME" && bal(aProd.id, "w1").AVAILABLE === avail0 - 100);
    deliverRental(ar0.id, { lines: [{ idx: 1, qty: 100 }], at: aAt(-19, 11), idemKey: "acc-add-d1" }, owner);
    const split = suggestReturnSplit(ar0, aProd.id, 150);
    check(G20, "رد 150 من 300: الإضافة (100) تُغلق أولًا ثم 50 من الأصل", JSON.stringify(split) === JSON.stringify([{ idx: 1, qty: 100 }, { idx: 0, qty: 50 }]), JSON.stringify(split));
    check(G20, "لا يُقبل توزيع أكبر من الموجود من الصنف لدى العميل", !!expectErr(() => suggestReturnSplit(ar0, aProd.id, 301)));
    const sug = Object.fromEntries(split.map((x) => [x.idx, x.qty]));
    returnRental(ar0.id, { lines: split.map((x) => ({ ...x, cond: "GOOD" })), suggested: sug, at: aAt(0), idemKey: "acc-add-rn1" }, owner);
    const onSite = (i) => ar0.lines[i].delivered - ar0.lines[i].returned;
    check(G20, "بعد الرد: الإضافة صفر، والأصل 150 بالموقع، ولا تعديل مسجل على التوزيع", onSite(1) === 0 && onSite(0) === 150 && !S.audit.some((a) => a.action === "RETURN_SPLIT_OVERRIDE" && a.entityId === ar0.id));
    const ub = rentalUnbilled(ar0, aDay + 1);
    const expectAdd = Math.round((100 * 20 * ar0.lines[0].rate) / 30);
    check(G20, "الإضافة تُفوتر من يوم تسليمها حتى ردها: 100 × 20 يومًا × الشهري ÷ 30، والأصل المفوتر مقدمًا لا يُفوتر مرة ثانية", ub.parts[1].amount === expectAdd && ub.parts[0].amount === 0, `${(ub.parts[1].amount / 100).toFixed(2)} = ${(expectAdd / 100).toFixed(2)}`);
    const bill1 = billRental(ar0.id, fin, aDay + 1, aAt(0, 12));
    check(G20, "فاتورة الإضافة تُصدر مرة واحدة، والفوترة الثانية لنفس الأيام تُرفض", bill1.taxable === expectAdd && !!expectErr(() => billRental(ar0.id, fin, aDay + 1, aAt(0, 13))));
    const add2 = addToRental(ar0.id, { pid: aProd.id, qty: 40, pricing: "CUSTOM", basis: "DAILY", rate: 500, days: 10, at: aAt(-12), idemKey: "acc-add-2" }, owner);
    deliverRental(ar0.id, { lines: [{ idx: add2.idx, qty: 40 }], at: aAt(-12, 11), idemKey: "acc-add-d2" }, owner);
    check(G20, "إضافة بسعر يومي خاص: تُحسب بسعرها وأساسها (40 × 5 ر.س × أيامها)", rentalUnbilled(ar0, aDay + 1).parts[add2.idx].amount === 40 * 500 * 13, (rentalUnbilled(ar0, aDay + 1).parts[add2.idx].amount / 100).toFixed(2));
    check(G20, "إضافة انتهت مدتها وقطعها بالموقع = تنبيه تجاوز المدة حتى لو لم ينتهِ العقد الأصلي", isRentalOverdue(ar0) && aDay < ar0.endDay);
    returnRental(ar0.id, { lines: [{ idx: 0, qty: 30, cond: "GOOD" }], suggested: Object.fromEntries(suggestReturnSplit(ar0, aProd.id, 30).map((x) => [x.idx, x.qty])), at: aAt(0, 14), idemKey: "acc-add-rn2" }, fin);
    check(G20, "الموظف عدّل التوزيع المقترح (رد من الأصل بدل الإضافة) ← يُسجّل التعديل باسمه", S.audit.some((a) => a.action === "RETURN_SPLIT_OVERRIDE" && a.entityId === ar0.id && a.userId === fin.id));
    check(G20, "مسؤول العدد لا يضيف على العقود، ولا إضافة أكبر من المتاح", !!expectErr(() => addToRental(ar0.id, { pid: aProd.id, qty: 1, idemKey: "acc-add-x" }, yard)) && !!expectErr(() => addToRental(ar0.id, { pid: aProd.id, qty: 999999, idemKey: "acc-add-y" }, owner)));
    check(G20, "عهدة المشروع = مجموع ما بالموقع من كل البنود (لا قطعة تضيع بين الأصل والإضافات)", custodyRows(aCust.id, aProj).find((x) => x.pid === aProd.id).onSite >= ar0.lines.reduce((a, l) => a + l.delivered - l.returned, 0));
    // CR-016: الكشف المكتوب على الورقة نفسها — العدد وحالته لكل صنف، والنظام يوزّعه على البنود
    {
      const onS = ar0.lines.filter((l) => l.pid === aProd.id).reduce((a, l) => a + l.delivered - l.returned, 0);
      const multiL = ar0.lines.filter((l) => l.pid === aProd.id && l.delivered - l.returned > 0).length;
      const g = Math.min(5, onS - 2);
      const dr = rnLinesFromDraft(ar0, [aProd.id, aProd.id], [g, 2], ["GOOD", "DAMAGED"]);
      const sum = (c) => dr.lines.filter((x) => x.cond === c).reduce((a, x) => a + x.qty, 0);
      check(G20, "كشف دخول على الورقة: صنف واحد بحالتين (سليم + تالف) يُوزّع على بنود العقد بنفس المجموع", onS >= 3 && sum("GOOD") === g && sum("DAMAGED") === 2 && dr.lines.every((x) => ar0.lines[x.idx].pid === aProd.id), `${multiL} بند · ${dr.lines.map((x) => x.idx + ":" + x.qty + x.cond[0]).join(" ")}`);
      check(G20, "كشف على الورقة بكمية أكبر مما بالموقع يُرفض", !!expectErr(() => rnLinesFromDraft(ar0, [aProd.id], [onS + 1], ["GOOD"])));
    }
    docs.push(["عقد بإضافات", ar0.no]);

    /* 21. المستودعات (CR-016) */
    // قواعد الأعمال: BR-058
    const G21 = "21. المستودعات: الرئيسي والمبيعات والصيانة والإهلاك";
    S.settings.whRule = true;
    const wSales = S.warehouses.find((w) => w.kind === "SALES"), wMaint = S.warehouses.find((w) => w.kind === "MAINT"), wScrap = S.warehouses.find((w) => w.kind === "SCRAP");
    check(G21, "أربعة أنواع مستودعات موجودة", !!wSales && !!wMaint && !!wScrap && S.warehouses.some((w) => w.kind === "MAIN"));
    const eW1 = expectErr(() => createSale({ customerId: cust.id, projectId: pA.id, wh: "w1", lines: [{ pid: frame.id, count: 1, price: 10000 }], term: "CREDIT", idemKey: "acc-wh-1" }, s1));
    check(G21, "البائع لا يبيع من المستودع الرئيسي", !!eW1 && eW1.includes("مستودع المبيعات"), eW1 || "");
    const fs0 = bal(frame.id, wSales.id).AVAILABLE;
    const wsOk = createSale({ customerId: cust.id, projectId: pA.id, wh: wSales.id, lines: [{ pid: frame.id, count: 1, price: 10000 }], term: "CREDIT", idemKey: "acc-wh-2" }, s1);
    check(G21, "البائع يبيع من مستودع المبيعات المخصص له ويُخصم منه", !!wsOk.sale && bal(frame.id, wSales.id).AVAILABLE === fs0 - 1);
    check(G21, "المالية تبيع من الرئيسي", !!createSale({ customerId: cust.id, projectId: pA.id, wh: "w1", lines: [{ pid: frame.id, count: 1, price: 10000 }], term: "CREDIT", idemKey: "acc-wh-3" }, fin).sale);
    check(G21, "لا إيجار من مستودع المبيعات ولا صرف من الصيانة أو الإهلاك",
      !!expectErr(() => createRental({ customerId: cust.id, projectId: pB.id, wh: wSales.id, basis: "DAILY", periods: 1, lines: [{ pid: mach.id, qty: 1, rate: 1000 }], idemKey: "acc-wh-4" }, s1)) &&
      !!expectErr(() => createSale({ customerId: cust.id, projectId: pA.id, wh: wMaint.id, lines: [{ pid: frame.id, count: 1, price: 10000 }], term: "CREDIT", idemKey: "acc-wh-5" }, fin)) &&
      !!expectErr(() => createSale({ customerId: cust.id, projectId: pA.id, wh: wScrap.id, lines: [{ pid: frame.id, count: 1, price: 10000 }], term: "CREDIT", idemKey: "acc-wh-6" }, owner)));
    check(G21, "البائع يرى مستودع المبيعات المخصص له فقط عند البيع", userWarehouses(s1, "sale").every((w) => w.kind === "SALES") && userWarehouses(s1, "sale").length > 0 && userWarehouses(s1, "rental").every((w) => w.kind === "MAIN"));
    const tb0 = trialBalance(Date.now() - 400 * DAY, Date.now() + DAY);
    const all0 = balAll(frame.id).AVAILABLE + balAll(frame.id).MAINTENANCE;
    const tr = transferStock({ pid: frame.id, fromWh: "w1", toWh: wMaint.id, qty: 2, notes: "فحص", idemKey: "acc-wh-tr" }, yard).transfer;
    check(G21, "تحويل للصيانة: يخرج من الرئيسي ويدخل «تحت الصيانة» في مستودع الصيانة، والإجمالي ثابت", bal(frame.id, wMaint.id).MAINTENANCE >= 2 && balAll(frame.id).AVAILABLE + balAll(frame.id).MAINTENANCE === all0 && /^TR-/.test(tr.no));
    check(G21, "التحويل لا يُنشئ قيدًا محاسبيًا", JSON.stringify(trialBalance(Date.now() - 400 * DAY, Date.now() + DAY)) === JSON.stringify(tb0));
    check(G21, "تكرار التحويل لا يكرر الأثر، ولا تحويل أكبر من الرصيد، والبائع لا يحوّل",
      transferStock({ pid: frame.id, fromWh: "w1", toWh: wMaint.id, qty: 2, idemKey: "acc-wh-tr" }, yard).duplicate &&
      !!expectErr(() => transferStock({ pid: frame.id, fromWh: "w1", toWh: wMaint.id, qty: 99999, idemKey: "acc-wh-tr2" }, yard)) &&
      !!expectErr(() => transferStock({ pid: frame.id, fromWh: "w1", toWh: wSales.id, qty: 1, idemKey: "acc-wh-tr3" }, s1)));
    const nw = saveWarehouse({ name: "مستودع مبيعات ينبع", kind: "SALES", access: [s2.id] }, fin);
    check(G21, "البائع يرى للتأجير المستودع الرئيسي المخصص له فقط (طلب خالد 2026-12-09)", userWarehouses(s1, "rental").map((w) => w.id).join() === "w1" && userWarehouses(s2, "rental").map((w) => w.id).join() === "w1");
    {
      // مستودع رئيسي مؤقت غير مخصص للبائع: لا يراه ولا يؤجّر منه، ولا يُقترح عليه
      const wt = { id: "w-acc-t", name: "رئيسي تجريبي", kind: "MAIN", active: true, access: [] };
      S.warehouses.push(wt);
      const rp = S.products.find((p) => p.len && bal(p.id, "w1").AVAILABLE > 0); const cp = S.projects.find((p) => p.customerId === cust.id);
      check(G21, "البائع لا يرى ولا يؤجّر من مستودع رئيسي غير مخصّص له", !userWarehouses(s1, "rental").some((w) => w.id === wt.id) && !!expectErr(() => createRental({ customerId: cust.id, projectId: cp.id, wh: wt.id, basis: "MONTHLY", periods: 1, mode: "FIXED", lines: [{ pid: rp.id, qty: 1 }], idemKey: "acc-wh-r2" }, s1)) && userWarehouses(owner, "rental").some((w) => w.id === wt.id));
      S.warehouses.splice(S.warehouses.indexOf(wt), 1);
      VER++;
    }
    check(G21, "المالية تنشئ مستودعًا وتخصصه، والبائع لا ينشئ", !!byId(S.warehouses, nw.id) && userWarehouses(s2, "sale").some((w) => w.id === nw.id) && !userWarehouses(s1, "sale").some((w) => w.id === nw.id) && !!expectErr(() => saveWarehouse({ name: "س", kind: "MAIN" }, s1)));
    check(G21, "لا يُوقف مستودع فيه رصيد", !!expectErr(() => saveWarehouse({ ...wSales, active: false }, fin)));
    S.settings.whRule = false;

    /* 22. كرت العميل حسب المشروع والفوترة الشهرية (CR-016) */
    // قواعد الأعمال: BR-059
    const G22 = "22. كرت العميل: تعديل المالية، الإيجار المستحق من الكشف، المعدات من رصيد الكرت، الفوترة الشهرية";
    const kc = S.customers[2];
    const kOld = kc.name;
    check(G22, "البائع لا يعدّل كرت العميل", !!expectErr(() => updateCustomer(kc.id, { ...kc, name: "اسم جديد" }, s1)));
    updateCustomer(kc.id, { ...kc, name: kOld + " (معدّل)", creditLimit: 500000 }, fin);
    const kAud = S.audit.filter((a) => a.action === "CUSTOMER_UPDATE" && a.entityId === kc.id).pop();
    check(G22, "المالية تعدّل الكرت ويُسجّل قبل/بعد باسمها", kc.name === kOld + " (معدّل)" && kc.creditLimit === 500000 && kAud?.userId === fin.id && kAud.before.name === kOld);
    check(G22, "لا تعديل يكرر رقم تعريف عميل آخر", !!expectErr(() => updateCustomer(kc.id, { ...kc, type: kc.type, cr: S.customers.find((x) => x.id !== kc.id && x.cr)?.cr, nationalId: S.customers.find((x) => x.id !== kc.id && x.nationalId)?.nationalId }, fin)));
    const kp = S.projects.find((p) => p.customerId === kc.id);
    updateProject(kp.id, { name: kp.name, location: "حي قباء", contact: "مسؤول الموقع", contactMobile: "0551112222" }, fin);
    check(G22, "المالية تعدّل بيانات المشروع (الموقع ومسؤول الموقع)", kp.location === "حي قباء" && kp.contactMobile === "0551112222" && !!expectErr(() => updateProject(kp.id, { name: kp.name }, s2)));
    const kPieces = S.customers.every((c) => cardPieces(c.id) === customerSummary(c.id).onSite && S.projects.filter((p) => p.customerId === c.id).every((p) => cardPieces(c.id, p.id) === customerSummary(c.id, p.id).onSite));
    check(G22, "المعدات لدى العميل = رصيد القطع في كشف الحساب (لكل عميل ولكل مشروع)", okPieces);
    const kDue = S.customers.every((c) => rentDueFromStatement(c.id) === S.invoices.filter((i) => i.customerId === c.id && i.kind === "RENTAL" && i.status !== "CANCELLED").reduce((a, i) => a + invRemaining(i), 0));
    check(G22, "الإيجار المستحق = المتبقي على فواتير الإيجار في الكشف", kDue && customerSummary(cust.id).balance >= rentDueFromStatement(cust.id));
    // طلب خالد 2026-12-09: لا فاتورة فترة آلية — يعتمدون على كشف الحساب ثم يصدرون الفاتورة منه
    check(G22, "لا فوترة شهرية آلية (موقوفة بالإعدادات)", S.settings.autoBill === false && maybeAutoBill(fin).length === 0);
    {
      const today = dayNo(Date.now());
      const rb = S.rentals.find((r) => !["CANCELLED", "CLOSED", "PENDING_APPROVAL"].includes(r.status) && rentalUnbilled(r, today + 1).gross > 0);
      const before = statementUnbilled(rb.customerId, rb.projectId, today);
      const want = before.reduce((a, x) => a + x.total, 0);
      check(G22, "كشف الحساب يُظهر الإيجار المستحق غير المفوتر لكل عقد", before.length > 0 && want > 0, `${before.length} عقد · ${(want / 100).toFixed(2)}`);
      check(G22, "البائع لا يُصدر الفاتورة من الكشف", !!expectErr(() => billFromStatement(rb.customerId, rb.projectId, today, s1)));
      const out = billFromStatement(rb.customerId, rb.projectId, today, fin);
      check(G22, "المالية تُصدر فاتورة الإيجار من الكشف: فاتورة لكل عقد بنفس المبلغ، وتظهر في الكشف", out.length === before.length && out.reduce((a, i) => a + i.total, 0) === want && out.every((i) => i.kind === "RENTAL" && statementRows(i.customerId).some((r) => r.no === i.no)));
      check(G22, "بعد الإصدار لا يبقى إيجار غير مفوتر حتى تاريخ الكشف، ولا يُفوتر يوم مرتين", statementUnbilled(rb.customerId, rb.projectId, today).length === 0 && !!expectErr(() => billFromStatement(rb.customerId, rb.projectId, today, fin)));
    }

    /* 23. القائمة السوداء بطلب من البائع (CR-016) */
    // قواعد الأعمال: BR-056
    const G23 = "23. القائمة السوداء: البائع يطلب، والمالية أو المالك يقرر";
    const bc = S.customers.find((c) => !blacklistState(c.id) && !(S.blRequests || []).some((r) => r.customerId === c.id && r.status === "PENDING") && S.projects.some((p) => p.customerId === c.id));
    const bProj = S.projects.find((p) => p.customerId === bc.id).id;
    check(G23, "البائع لا يحظر مباشرة", !!expectErr(() => setBlacklist({ customerId: bc.id, scope: "CREDIT", reason: "تعثر" }, s1)));
    const bReq = requestBlacklist({ customerId: bc.id, scope: "CREDIT", reason: "شيك مرتجع" }, s1);
    check(G23, "طلب البائع لا يحظر قبل القرار، ولا يتكرر طلب معلّق لنفس العميل", !blacklistState(bc.id) && bReq.status === "PENDING" && !!expectErr(() => requestBlacklist({ customerId: bc.id, reason: "مكرر" }, s2)));
    check(G23, "البائع لا يقرر", !!expectErr(() => decideBlacklistRequest(bReq.id, "APPROVED", "", s1)));
    decideBlacklistRequest(bReq.id, "APPROVED", "بعد مراجعة الكشف", fin);
    check(G23, "اعتماد المالية يحظر الآجل ويُسجّل الطلب والقرار", blacklistState(bc.id)?.scope === "CREDIT" && S.audit.some((a) => a.action === "BLACKLIST_REQUEST_APPROVED" && a.entityId === bc.id && a.userId === fin.id));
    check(G23, "المحظور للآجل: الآجل مرفوض والنقدي مسموح", !!expectErr(() => createSale({ customerId: bc.id, projectId: bProj, wh: "w1", lines: [{ pid: frame.id, count: 1, price: 10000 }], term: "CREDIT", idemKey: "bl-1" }, fin)) && !!createSale({ customerId: bc.id, projectId: bProj, wh: "w1", lines: [{ pid: frame.id, count: 1, price: 10000 }], term: "CASH", accountId: "a-cash", method: "CASH", idemKey: "bl-2" }, fin).sale);
    setBlacklist({ customerId: bc.id, reason: "سدّد" }, owner);
    check(G23, "المالك يرفع الحظر بسبب مسجّل", !blacklistState(bc.id));

    /* 24. سند القبض من المندوب (CR-016) */
    // قواعد الأعمال: BR-057
    const G24 = "24. سند القبض: المندوب يعبّئه، والمالية تؤكد قبل دخوله الصندوق أو البنك";
    const rvInv = S.invoices.find((i) => i.sellerId === s1.id && i.status !== "CANCELLED" && invRemaining(i) >= 30000 && !S.payments.some((p) => p.status === "PENDING" && p.allocations.some((a) => a.invoiceId === i.id)));
    const bank1 = accountBalance("a-rajhi"), rem1 = invRemaining(rvInv);
    const rq = submitReceipt({ customerId: rvInv.customerId, projectId: rvInv.projectId, allocations: [{ invoiceId: rvInv.id, amount: 30000 }], method: "TRANSFER", accountId: "a-rajhi", ref: "TRX-1", purpose: "INV", idemKey: "acc-rq-1" }, s1);
    check(G24, "سند المندوب «بانتظار المالية» برقم طلب RQ ولا يغيّر البنك ولا الفاتورة", rq.status === "PENDING" && /^RQ-/.test(rq.no) && accountBalance("a-rajhi") === bank1 && invRemaining(rvInv) === rem1);
    check(G24, "طريقة الدفع تطابق الحساب: النقد للصندوق والحوالة/الشيك/مدى للبنك", !!expectErr(() => submitReceipt({ customerId: rvInv.customerId, allocations: [{ invoiceId: rvInv.id, amount: 100 }], method: "CASH", accountId: "a-rajhi", idemKey: "acc-rq-x" }, s1)) && !!expectErr(() => submitReceipt({ customerId: rvInv.customerId, allocations: [{ invoiceId: rvInv.id, amount: 100 }], method: "TRANSFER", accountId: "a-cash", idemKey: "acc-rq-y" }, s1)));
    check(G24, "لا يتجاوز مجموع السندات المعلّقة المتبقي على الفاتورة", !!expectErr(() => submitReceipt({ customerId: rvInv.customerId, allocations: [{ invoiceId: rvInv.id, amount: rem1 - 30000 + 1 }], method: "TRANSFER", accountId: "a-rajhi", idemKey: "acc-rq-z" }, s1)));
    check(G24, "البائع لا يؤكد السند", !!expectErr(() => confirmReceipt(rq.id, s1)));
    updateReceipt(rq.id, { allocations: [{ invoiceId: rvInv.id, amount: 25000 }], method: "TRANSFER", accountId: "a-rajhi", ref: "TRX-1", purpose: "INV", notes: "تصحيح المبلغ" }, s1);
    check(G24, "المندوب يعدّل سنده المعلّق من داخل السند", rq.amount === 25000 && rq.status === "PENDING");
    confirmReceipt(rq.id, fin);
    check(G24, "تأكيد المالية: رقم سند قبض RV ويدخل البنك ويخصم من الفاتورة", rq.status === "POSTED" && /^RV-/.test(rq.no) && rq.reqNo?.startsWith("RQ-") && accountBalance("a-rajhi") === bank1 + 25000 && invRemaining(rvInv) === rem1 - 25000);
    check(G24, "المرحّل: المالية تعدّل الملاحظات فقط، والمندوب لا يعدّل", !!expectErr(() => updateReceipt(rq.id, { notes: "x" }, s1)) && updateReceipt(rq.id, { notes: "مطابق لكشف البنك" }, fin) && rq.notes === "مطابق لكشف البنك" && rq.amount === 25000);
    const rq2 = submitReceipt({ customerId: rvInv.customerId, allocations: [{ invoiceId: rvInv.id, amount: 1000 }], method: "CASH", accountId: "a-cash", purpose: "INV", idemKey: "acc-rq-2" }, s1);
    const cash2 = accountBalance("a-cash");
    rejectReceipt(rq2.id, "لم يصل المبلغ", fin);
    check(G24, "رفض السند بسبب: لا أثر مالي", rq2.status === "REJECTED" && accountBalance("a-cash") === cash2 && !payLive(rq2));
    const rentInv = S.invoices.filter((i) => i.kind === "RENTAL" && i.status !== "CANCELLED" && invRemaining(i) > 0);
    if (rentInv.length) {
      const rc = rentInv[0].customerId;
      const avail = rentInv.filter((i) => i.customerId === rc).reduce((a, i) => a + invRemaining(i), 0);
      const al = rentAllocations(rc, null, Math.min(avail, 5000));
      check(G24, "«دفعة من الإيجارات» توزَّع على فواتير الإيجار الأقدم أولًا ولا تتجاوز المستحق", al.reduce((a, x) => a + x.amount, 0) === Math.min(avail, 5000) && al.every((x) => byId(S.invoices, x.invoiceId).kind === "RENTAL") && !!expectErr(() => rentAllocations(rc, null, avail + 1)));
    }
    check(G24, "تفقيط المبلغ آليًا", tafqeet(12550).includes("مائة") && tafqeet(12550).includes("خمسة وعشرون"), tafqeet(12550));

    /* 25. سند الصرف: يُعبّأ يدويًا ويُعدّل ويُعتمد من داخل السند */
    // قواعد الأعمال: BR-061
    const G25 = "25. سند الصرف: يدوي، والتعديل والاعتماد من داخل السند";
    const thx = S.settings.expenseThreshold;
    const cashX = accountBalance("a-cash");
    const ex1 = createExpense({ cat: EXPENSE_CATS[0], amount: thx + 10000, accountId: "a-cash", method: "CASH", payee: "ورشة الصيانة", desc: "صيانة", idemKey: "acc-ex-1" }, fin).expense;
    check(G25, "سند فوق الحد معلّق بلا رقم سند صرف ولا يخصم", ex1.status === "PENDING" && !ex1.pvNo && accountBalance("a-cash") === cashX);
    check(G25, "اسم المستفيد إلزامي في الشاشة ويُحفظ في السند", ex1.payee === "ورشة الصيانة");
    updateExpense(ex1.id, { amount: thx + 5000, payee: "ورشة البرق", desc: "صيانة رافعة" }, fin);
    const apx = S.approvals.find((a) => a.type === "EXPENSE" && a.entityId === ex1.id);
    check(G25, "تعديل السند المعلّق من داخله يحدّث طلب الاعتماد", ex1.amount === thx + 5000 && ex1.payee === "ورشة البرق" && apx.amount === thx + 5000);
    check(G25, "البائع لا يعدّل سند غيره", !!expectErr(() => updateExpense(ex1.id, { desc: "x" }, s1)));
    decideApproval(apx.id, "APPROVED", "", owner);
    check(G25, "الاعتماد: يصدر رقم PV ويُخصم مرة واحدة", ex1.status === "APPROVED" && /^PV-/.test(ex1.pvNo) && accountBalance("a-cash") === cashX - ex1.amount);
    check(G25, "المرحّل: المبلغ لا يتغير، والبيان يُعدّل ويُسجّل في التدقيق", !!expectErr(() => updateExpense(ex1.id, { amount: 100 }, fin)) && updateExpense(ex1.id, { desc: "صيانة رافعة المستودع" }, fin) && ex1.desc === "صيانة رافعة المستودع" && accountBalance("a-cash") === cashX - ex1.amount && S.audit.some((x) => x.action === "EXPENSE_EDIT" && x.entityId === ex1.id));
    check(G25, "السند في قائمة سندات الصرف", paymentVouchers().some((v) => v.id === ex1.id && v.payee === "ورشة البرق"));

    /* 26. سند استلام المواد وكشف الدخول: التعديل على الورقة نفسها */
    // قواعد الأعمال: BR-061
    const G26 = "26. سند الاستلام وكشف الدخول: تعديل البيانات على السند نفسه";
    const dn26 = S.deliveries[S.deliveries.length - 1];
    const dnLines = JSON.stringify(dn26.lines);
    updateDocInfo("dn", dn26.id, { receiver: "أبو محمد", driver: "سائق الشاحنة 3", notes: "تسليم على دفعتين", lines: [] }, fin);
    check(G26, "المالية تعدّل المستلم والسائق والملاحظات، والكميات لا تتغير", dn26.receiver === "أبو محمد" && dn26.driver === "سائق الشاحنة 3" && dn26.notes === "تسليم على دفعتين" && JSON.stringify(dn26.lines) === dnLines);
    const rn26 = S.returns[S.returns.length - 1];
    updateDocInfo("rn", rn26.id, { counter: "مسؤول العدد", gate: "البوابة 2", fee: 999999 }, yard);
    check(G26, "المستودع يعدّل العدد والبوابة في كشف الدخول، ولا يغيّر مبلغ الصيانة", rn26.gate === "البوابة 2" && rn26.fee !== 999999);
    const dnOther = S.deliveries.find((d) => d.createdBy !== s2.id);
    check(G26, "البائع لا يعدّل سند غيره", !!expectErr(() => updateDocInfo("dn", dnOther.id, { notes: "x" }, s2)));
    check(G26, "كل تعديل يُسجّل في التدقيق", S.audit.some((x) => x.action === "DN_EDIT" && x.entityId === dn26.id) && S.audit.some((x) => x.action === "RN_EDIT" && x.entityId === rn26.id));

    /* 27. تصحيح الكميات على الورقة: المخزون والإيجار يتصحّحان تلقائيًا (موافقة خالد) */
    // قواعد الأعمال: BR-062
    const G27 = "27. تصحيح كميات سند الاستلام وكشف الدخول";
    {
      const qp = S.products.find((p) => p.len && !isTimber(p.id) && bal(p.id, "w1").AVAILABLE >= 12);
      const t0 = dayStart(dayNo(Date.now()) - 20) + 9 * 3600000;
      const rc = createRental({ customerId: cust.id, projectId: pB.id, wh: "w1", mode: "OPEN", basis: "DAILY", periods: 1, lines: [{ pid: qp.id, qty: 10, rate: 1000 }], at: t0, start: t0, idemKey: "acc-q-r" }, owner);
      const R = rc.rental || rc;
      const dnq = deliverRental(R.id, { lines: [{ idx: 0, qty: 10 }], at: t0, idemKey: "acc-q-d" }, yard).dn;
      const inv1 = billRental(R.id, fin, dayNo(t0) + 10, t0 + 10 * DAY);
      const avail0 = bal(qp.id, "w1").AVAILABLE, rented0 = bal(qp.id, "w1").RENTED;
      const rnq = returnRental(R.id, { lines: [{ idx: 0, qty: 4, cond: "GOOD" }], at: t0 + 5 * DAY, idemKey: "acc-q-rn" }, yard).rn;
      check(G27, "قبل التصحيح: فاتورة إيجار 10 أيام وكشف دخول 4 قطع", inv1.status !== "CANCELLED" && rnq.lines[0].qty === 4);
      const res = correctDocQty("rn", rnq.id, { 0: { qty: 6, cond: "GOOD" } }, yard);
      check(G27, "تصحيح كشف الدخول من 4 إلى 6: المخزون المتاح +2 والمؤجر −2", bal(qp.id, "w1").AVAILABLE === avail0 + 6 && bal(qp.id, "w1").RENTED === rented0 - 6 && R.lines[0].returned === 6);
      check(G27, "الفاتورة المفوترة بعد تاريخ الكشف أُلغيت بإشعار دائن وصدرت بدلها فاتورة بالكميات الصحيحة", inv1.status === "CANCELLED" && !!inv1.creditNoteId && res.rebill?.invoice && res.rebill.invoice.total < inv1.total, res.rebill?.invoice ? `${inv1.total} → ${res.rebill.invoice.total}` : "");
      check(G27, "لا يتجاوز المرتجع المسلَّم", !!expectErr(() => correctDocQty("rn", rnq.id, { 0: { qty: 11 } }, yard)));
      check(G27, "لا يقل التسليم عن المرتجع", !!expectErr(() => correctDocQty("dn", dnq.id, { 0: { qty: 5 } }, yard)));
      const before8 = R.lines[0].delivered;
      correctDocQty("dn", dnq.id, { 0: { qty: 8 } }, fin);
      check(G27, "تصحيح التسليم من 10 إلى 8: العقد والمخزون يتصحّحان", R.lines[0].delivered === before8 - 2 && dnq.lines[0].count === 8);
      const saleDn = S.deliveries.find((d) => d.kind === "SALE");
      check(G27, "كميات سند البيع لا تُعدّل (مرتبطة بفاتورة ضريبية)", !!expectErr(() => correctDocQty("dn", saleDn.id, { 0: { qty: 1 } }, owner)));
      check(G27, "التصحيح يُسجّل في التدقيق", S.audit.some((x) => x.action === "RN_QTY_CORRECT" && x.entityId === rnq.id) && S.audit.some((x) => x.action === "DN_QTY_CORRECT"));
    }

    /* 28. الدفعة المقدمة: ما زاد عن مستحق الإيجار يُخصم من الفاتورة القادمة (موافقة خالد 2026-12-09) */
    // قواعد الأعمال: BR-063
    const G28 = "28. دفعة الإيجار الزائدة تصير دفعة مقدمة";
    {
      const ap = S.products.find((p) => p.len && !isTimber(p.id) && bal(p.id, "w1").AVAILABLE >= 5);
      const t0 = dayStart(dayNo(Date.now()) - 20) + 9 * 3600000;
      const rc = createRental({ customerId: cust.id, projectId: pB.id, wh: "w1", mode: "OPEN", basis: "DAILY", periods: 1, lines: [{ pid: ap.id, qty: 5, rate: 1000 }], at: t0, start: t0, idemKey: "acc-adv-r" }, owner);
      const R = rc.rental || rc;
      deliverRental(R.id, { lines: [{ idx: 0, qty: 5 }], at: t0, idemKey: "acc-adv-d" }, yard);
      const inv1 = billRental(R.id, fin, dayNo(t0) + 5, t0 + 5 * DAY);
      const dueAll = S.invoices.filter((i) => i.customerId === cust.id && i.projectId === pB.id && i.kind === "RENTAL" && i.status !== "CANCELLED").reduce((s, i) => s + invRemaining(i), 0);
      const extra = 20000;
      const sp = rentSplit(cust.id, pB.id, dueAll + extra);
      check(G28, "المبلغ أكبر من المستحق: يُسدَّد المستحق كله والباقي دفعة مقدمة (لا يُرفض)", sp.advance === extra && sp.allocations.reduce((a, x) => a + x.amount, 0) === dueAll, `${(dueAll / 100).toFixed(2)} + ${(extra / 100).toFixed(2)}`);
      const cash0 = accountBalance("a-cash");
      const pay = recordPayment({ customerId: cust.id, projectId: pB.id, allocations: sp.allocations, advance: sp.advance, purpose: "RENT", method: "CASH", accountId: "a-cash", at: t0 + 6 * DAY, idemKey: "acc-adv-p" }, fin);
      check(G28, "الصندوق يزيد بكامل المبلغ، والفاتورة مسددة، والباقي دفعة مقدمة للعميل", accountBalance("a-cash") === cash0 + dueAll + extra && invRemaining(inv1) === 0 && advanceLeft(cust.id, pB.id) >= extra);
      check(G28, "القيود متوازنة: الزيادة في «دفعات مقدمة من العملاء» لا في الذمم", ledgerReconcile().length === 0, ledgerReconcile().join(" · "));
      const inv2 = billRental(R.id, fin, dayNo(t0) + 8, t0 + 8 * DAY);
      check(G28, "فاتورة الإيجار القادمة تُخصم من الدفعة المقدمة تلقائيًا", invAdvancePaid(inv2) === Math.min(inv2.total, extra) && pay.advance === extra - invAdvancePaid(inv2), `فاتورة ${(inv2.total / 100).toFixed(2)} · الباقي ${(pay.advance / 100).toFixed(2)}`);
      check(G28, "بعد الخصم: القيود مطابقة، والسند = تخصيصاته + الباقي من الدفعة المقدمة", ledgerReconcile().length === 0 && pay.amount === pay.allocations.reduce((a, x) => a + x.amount, 0) + pay.advance);
      const st = statementRows(cust.id, pB.id);
      const stBal = st.length ? st[0].balance : 0; // الكشف مرتب الأحدث أولًا
      const book = S.invoices.filter((i) => i.customerId === cust.id && i.projectId === pB.id && i.status !== "CANCELLED").reduce((s, i) => s + invRemaining(i), 0) - advanceLeft(cust.id, pB.id);
      check(G28, "كشف الحساب: الرصيد = الذمم − الدفعة المقدمة (تظهر دائنًا للعميل)", stBal === book, `${(stBal / 100).toFixed(2)} = ${(book / 100).toFixed(2)}`);
      check(G28, "سداد فاتورة محددة بأكثر من المتبقي ما زال مرفوضًا (الدفعة المقدمة لدفعة الإيجارات فقط)", !!expectErr(() => recordPayment({ customerId: cust.id, allocations: [{ invoiceId: inv2.id, amount: inv2.total + 100 }], method: "CASH", accountId: "a-cash", idemKey: "acc-adv-x" }, fin)));
      check(G28, "الخصم من الدفعة المقدمة مسجّل في التدقيق", S.audit.some((a) => a.action === "ADVANCE_APPLY" && a.entityId === cust.id));
    }

    /* 29. كشف الحساب: تعبئة تلقائية أو يدوية (خالد 2026-12-09) */
    // قواعد الأعمال: BR-065
    const G29 = "29. كشف الحساب اليدوي تُعدّه المالية";
    {
      // قواعد الأعمال: BR-068 — أسطر الكشف اليدوي الجديدة تُرحّل وتغيّر الرصيد (خالد: «اكيد تغير»)
      const today = dayNo(Date.now());
      const bal0 = customerSummary(cust.id).balance;
      const nI = S.invoices.length,
        nP = S.payments.length;
      const ms = saveManualStatement({ customerId: cust.id, projectId: pA.id, from: today - 30, to: today, opening: 150000, rows: [{ day: today - 3, desc: "رسوم تركيب", no: "ق-1", debit: 230000, credit: 0 }, { day: today - 1, desc: "دفعة نقدًا", no: "", debit: 0, credit: 100000 }] }, fin);
      const fee = byId(S.invoices, ms.rows.find((r) => r.debit).docId),
        pay = byId(S.payments, ms.rows.find((r) => r.credit).docId);
      check(G29, "المالية تحفظ كشفًا يدويًا برقم KS والرصيد يُحسب من الأسطر", /^KS-/.test(ms.no) && msClosing(ms) === 150000 + fee.total - 100000, ms.no);
      check(G29, "السطر المدين يُرحّل فاتورة رسوم شاملة الضريبة، والدائن سند قبض في الصندوق", fee?.kind === "FEES" && Math.abs(fee.total - 230000) <= 1 && pay?.amount === 100000 && pay.accountId === S.accounts.find((a) => a.type === "CASH").id && S.invoices.length === nI + 1 && S.payments.length === nP + 1);
      check(G29, "رصيد العميل تغيّر بصافي الأسطر بالضبط، والدفاتر متطابقة", customerSummary(cust.id).balance === bal0 + fee.total - 100000 && ledgerReconcile().length === 0, ledgerReconcile().join(" · "));
      check(G29, "البائع لا يُعدّ كشفًا يدويًا", !!expectErr(() => saveManualStatement({ customerId: cust.id, from: today, to: today, rows: [{ day: today, desc: "x", debit: 100 }] }, s1)));
      check(G29, "سطر بلا بيان، أو مدين ودائن معًا، أو بلا مبلغ يُرفض", !!expectErr(() => saveManualStatement({ customerId: cust.id, from: today, to: today, rows: [{ day: today, desc: "", debit: 100 }] }, fin)) && !!expectErr(() => saveManualStatement({ customerId: cust.id, from: today, to: today, rows: [{ day: today, desc: "x", debit: 100, credit: 100 }] }, fin)) && !!expectErr(() => saveManualStatement({ customerId: cust.id, from: today, to: today, rows: [{ day: today, desc: "x" }] }, fin)));
      const n2 = S.invoices.length + S.payments.length;
      saveManualStatement({ id: ms.id, customerId: cust.id, projectId: pA.id, from: ms.from, to: ms.to, opening: 0, rows: [] .concat(ms.rows.map((r) => ({ ...r, debit: r.debit ? 1 : 0 }))) }, fin);
      const ms2 = byId(S.manualStatements, ms.id);
      check(G29, "تعديل الكشف: نفس الرقم، والأسطر المُرحّلة مقفلة لا يتغير مبلغها ولا تُرحّل مرة ثانية", ms2.no === ms.no && msClosing(ms2) === fee.total - 100000 && S.invoices.length + S.payments.length === n2 && S.audit.some((a) => a.action === "MANUAL_STATEMENT_EDIT"));
      const oldInv = S.invoices.find((i) => i.customerId === cust.id && i.status !== "CANCELLED");
      const n3 = S.invoices.length + S.payments.length;
      saveManualStatement({ customerId: cust.id, projectId: pA.id, from: today - 30, to: today, rows: [{ day: today, desc: "فاتورة سابقة", no: oldInv.no, debit: oldInv.total }] }, fin);
      check(G29, "السطر الذي رقمه مستند موجود في النظام لا يُرحّل مرة ثانية", S.invoices.length + S.payments.length === n3);
      check(G29, "السطر المدين بلا مشروع (والعميل له أكثر من مشروع) يُرفض قبل أي ترحيل", S.projects.filter((p) => p.customerId === cust.id).length < 2 || (!!expectErr(() => saveManualStatement({ customerId: cust.id, from: today, to: today, rows: [{ day: today, desc: "x", debit: 500 }] }, fin)) && S.invoices.length + S.payments.length === n3));
      const auto = acctAutoRows(cust.id, null, dayStart(today - 30), dayStart(today + 1));
      check(G29, "التعبئة التلقائية: نفس حركات كشف النظام للفترة", Array.isArray(auto.rows) && auto.rows.every((r) => r.at >= dayStart(today - 30)));
      // قواعد الأعمال: BR-066 — الاستهلاك الفعلي يكتبه المحاسب وتصدر منه الفاتورة (خالد 2026-12-09)
      const cand = S.rentals
        .filter((r) => !["CANCELLED", "CLOSED", "PENDING_APPROVAL"].includes(r.status))
        .map((r) => {
          const ls = r.lines.map((l, i) => ({ l, ev: lineEvents(r.id, i) })).filter((x) => x.ev.length);
          const F = Math.max(...ls.map((x) => x.l.billedThrough ?? Math.min(...x.ev.map((e) => e.day))));
          return { r, F, sug: ls.length && F <= today - 2 ? msConsumptionSuggest(r.customerId, r.projectId, F, today - 1).filter((x) => x.rentalId === r.id) : [] };
        })
        .find((x) => x.sug.length);
      check(G29, "تعبئة الاستهلاك من النظام تقترح قطعة×يوم لكل صنف بعد آخر فوترة", !!cand, cand ? `${cand.r.no} · ${cand.sug.length} صنف` : "لا عقد");
      if (cand) {
        const { r, F } = cand;
        const cons = cand.sug.map((x) => ({ ...x }));
        const c0 = cons.find((l) => l.monthly > 0);
        c0.days = Math.max(1, c0.days - 1); // المحاسب يعدّل بالفعلي
        const gross = cons.reduce((a, l) => a + msLineAmount(l), 0);
        check(G29, "المبلغ = العدد × الإيجار الشهري ÷ 30 × الأيام (شيت المؤسسة)", msLineAmount({ qty: 125, monthly: 900, days: 119 }) === 446250);
        const bad = (l) => !!expectErr(() => saveManualStatement({ customerId: r.customerId, projectId: r.projectId, from: F, to: today - 1, rows: [{ day: today, desc: "x", debit: 100 }], consumption: [{ rentalId: r.id, desc: "x", qty: 1, days: 1, monthly: 100, fromDay: F, toDay: F, ...l }] }, fin));
        check(G29, "سطر بلا عقد أو بلا عدد أو بلا أيام أو خارج فترة الكشف يُرفض", bad({ rentalId: "" }) && bad({ qty: 0 }) && bad({ days: 0 }) && bad({ toDay: today + 5 }));
        const k = saveManualStatement({ customerId: r.customerId, projectId: r.projectId, from: F, to: today - 1, opening: 0, rows: [{ day: today - 1, desc: "رصيد", no: "", debit: 1000, credit: 0 }], consumption: cons }, fin);
        check(G29, "البائع لا يُصدر الفاتورة من الكشف اليدوي", !!expectErr(() => billManualStatement(k.id, s1)));
        const nInv = S.invoices.length;
        const out = billManualStatement(k.id, fin);
        const inv = out[0];
        check(G29, "الفاتورة تصدر بمبالغ المحاسب نفسها + الضريبة، وفترتها فترة الكشف", out.length === 1 && S.invoices.length === nInv + 1 && inv.kind === "RENTAL" && inv.gross === gross && inv.total === gross + Math.round((gross * S.settings.vatRate) / 100) && inv.periodFrom === dayStart(F) && inv.periodTo === dayStart(today), `${(inv.total / 100).toFixed(2)}`);
        check(G29, "سطر الفاتورة يُضاف للكشف مدينًا، والاستهلاك يُقفل", k.rows.some((x) => x.no === inv.no && x.debit === inv.total) && k.invoiceIds[0] === inv.id && saveManualStatement({ id: k.id, customerId: k.customerId, projectId: k.projectId, from: k.from, to: k.to, opening: 0, rows: k.rows, consumption: [] }, fin).consumption.length === cons.length);
        check(G29, "الفترة تُعلَّم مفوترة: لا يُفوترها النظام ولا كشف آخر مرة ثانية", rentalUnbilled(r, today).gross === 0 && !!expectErr(() => billManualStatement(k.id, fin)) && !!expectErr(() => billManualStatement(saveManualStatement({ customerId: r.customerId, projectId: r.projectId, from: F, to: today - 1, rows: [{ day: today, desc: "x", debit: 100 }], consumption: [{ rentalId: r.id, desc: "x", qty: 1, days: 1, monthly: 3000, fromDay: F, toDay: F }] }, fin).id, fin)));
        check(G29, "الدفاتر متطابقة بعد فاتورة الكشف", ledgerReconcile().length === 0, ledgerReconcile().join(" · "));
      }
    }

    /* 30. الموارد البشرية والسيارات */
    // قواعد الأعمال: BR-069
    {
      const G30 = "30. الموارد البشرية والسيارات: تواريخ الانتهاء والتنبيهات وسجل السفر";
      ensureHrState();
      const today = dayNo(Date.now());
      const iso = (n) => isoDay(dayStart(today + n));
      const fin0 = JSON.stringify({ acc: S.accounts.map((a) => accountBalance(a.id)), inv: S.invoices.length, cus: S.customers.map((c) => customerSummary(c.id).balance), mv: S.movements.length });
      check(G30, "الحالة: بلا تاريخ = غير مُدخل، أمس = منتهي، اليوم = قريب (0 يوم)", hrDocStatus(null, today, 30).status === "MISSING" && hrDocStatus(iso(-1), today, 30).status === "EXPIRED" && hrDocStatus(iso(0), today, 30).status === "SOON" && hrDocStatus(iso(0), today, 30).days === 0);
      check(G30, "حد التنبيه شامل: بعد 30 يوم = قريب، بعد 31 = ساري، وبتنبيه 0 يوم: غدًا ساري", hrDocStatus(iso(30), today, 30).status === "SOON" && hrDocStatus(iso(31), today, 30).status === "OK" && hrDocStatus(iso(1), today, 0).status === "OK");
      check(G30, "الإعداد الافتراضي 30 يوم", hrAlertDays() === 30);
      const items = hrItems();
      const by = (g, st) => items.filter((x) => x.group === g && x.status === st).length;
      check(G30, "البيانات التجريبية فيها منتهي وقريب وساري وغير مُدخل للموظفين والسيارات", ["EXPIRED", "SOON", "OK"].every((st) => by("emp", st) > 0 && by("veh", st) > 0) && items.some((x) => x.status === "MISSING"), `${items.length} بند`);
      check(G30, "أرقام الإقامة وهمية: 10 أرقام تبدأ بـ 2 وبلا تكرار", S.hr.employees.every((e) => /^2\d{9}$/.test(e.iqama)) && new Set(S.hr.employees.map((e) => e.iqama)).size === S.hr.employees.length);
      check(G30, "لكل سيارة 4 تواريخ (الاستمارة، التأمين، الفحص، بطاقة التشغيل) + بطاقة تشغيل سائقها", S.hr.vehicles.every((v) => items.filter((x) => x.holderId === v.id && HR_VEH_DOCS.some(([k]) => k === x.key)).length === 4) && S.hr.vehicles.filter((v) => v.driverId).every((v) => items.some((x) => x.holderId === v.driverId && x.key === "driverCardExp")));
      const nOwner = notificationsFor(owner).filter((n) => n.key.startsWith("hr-"));
      const nFin = notificationsFor(fin).filter((n) => n.key.startsWith("hr-"));
      const due = items.filter((x) => x.status === "EXPIRED" || x.status === "SOON");
      check(G30, "التنبيهات تصل للمالك والمالية: أحمر لكل منتهي وكهرماني لكل قريب", nOwner.length === due.length && nFin.length === due.length && nOwner.filter((n) => n.type === "red").length === due.filter((x) => x.status === "EXPIRED").length && nOwner.filter((n) => n.type === "amber").length === due.filter((x) => x.status === "SOON").length, `${nOwner.length} تنبيه`);
      check(G30, "رابط كل تنبيه يفتح ملف الموظف أو السيارة نفسه", nOwner.every((n) => /^#\/hr\/(employees|vehicles)\/[a-z]+-[a-z0-9]+$/.test(n.link) && !!(byId(S.hr.employees, n.link.split("/").pop()) || byId(S.hr.vehicles, n.link.split("/").pop()))));
      check(G30, "البائع ومسؤول العدد لا تصلهم تنبيهات الموارد البشرية ولا يفتحون صفحاتها", !notificationsFor(s1).some((n) => n.key.startsWith("hr-")) && !notificationsFor(yard).some((n) => n.key.startsWith("hr-")) && !can(s1, "hr") && !can(yard, "hr") && can(fin, "hr"));
      S.settings.hrAlertDays = 90;
      touch();
      const soon90 = hrItems().filter((x) => x.status === "SOON").length;
      S.settings.hrAlertDays = 0;
      touch();
      const soon0 = hrItems().filter((x) => x.status === "SOON").length;
      S.settings.hrAlertDays = 30;
      touch();
      check(G30, "تغيير أيام التنبيه يغيّر عدد البنود القريبة (90 يوم أكثر، 0 يوم أقل)", soon90 > due.filter((x) => x.status === "SOON").length && soon0 < due.filter((x) => x.status === "SOON").length, `90←${soon90} · 0←${soon0}`);
      // تجديد إقامة منتهية يزيل التنبيه الأحمر
      const expEmp = S.hr.employees.find((e) => e.active && hrDocStatus(e.iqamaExp).status === "EXPIRED");
      const nAud = S.audit.length;
      hrSaveEmployee({ ...expEmp, iqamaExp: iso(365) }, fin);
      check(G30, "تجديد الإقامة المنتهية يزيل تنبيهها الأحمر ويُسجّل في التدقيق قبل/بعد", !notificationsFor(owner).some((n) => n.link.endsWith(expEmp.id) && n.type === "red" && n.title.includes("الإقامة")) && S.audit.length === nAud + 1 && S.audit[S.audit.length - 1].action === "HR_EMP_UPDATE" && S.audit[S.audit.length - 1].before.iqamaExp !== S.audit[S.audit.length - 1].after.iqamaExp);
      check(G30, "رقم إقامة خاطئ أو مكرر يُرفض", !!expectErr(() => hrSaveEmployee({ name: "اختبار", iqama: "1234567890" }, fin)) && !!expectErr(() => hrSaveEmployee({ name: "اختبار", iqama: "21234" }, fin)) && !!expectErr(() => hrSaveEmployee({ name: "اختبار", iqama: S.hr.employees[1].iqama }, fin)));
      check(G30, "البائع لا يستطيع إضافة موظف أو سيارة", !!expectErr(() => hrSaveEmployee({ name: "اختبار", iqama: "2999999999" }, s1)) && !!expectErr(() => hrSaveVehicle({ plate: "س س س 1" }, s1)));
      const ne = hrSaveEmployee({ name: "موظف اختبار القبول", iqama: "٢٠٠٠٠٠٠٠٠١", job: "اختبار", iqamaExp: iso(10) }, fin);
      check(G30, "موظف جديد (الأرقام العربية تُقبل) يظهر في التنبيهات القريبة فورًا", ne.iqama === "2000000001" && notificationsFor(fin).some((n) => n.link.endsWith(ne.id) && n.type === "amber"));
      // سجل الخروج والدخول
      check(G30, "لا دخول لموظف داخل المملكة، ولا تاريخ مستقبلي", !!expectErr(() => hrRecordTravel(ne.id, { type: "ENTRY", day: iso(0) }, fin)) && !!expectErr(() => hrRecordTravel(ne.id, { type: "EXIT", day: iso(2) }, fin)));
      hrRecordTravel(ne.id, { type: "EXIT", day: iso(-5), returnBy: iso(-1), note: "إجازة" }, fin);
      const t1 = hrTravelState(ne);
      check(G30, "بعد تسجيل الخروج: خارج المملكة منذ 5 أيام", t1.outside && t1.since === iso(-5) && t1.daysOut === 5);
      check(G30, "تجاوز مهلة العودة وهو خارج المملكة = تنبيه أحمر", hrItems().some((x) => x.holderId === ne.id && x.key === "returnBy" && x.status === "EXPIRED") && notificationsFor(owner).some((n) => n.link.endsWith(ne.id) && n.type === "red" && n.title.includes("مهلة العودة")));
      check(G30, "لا خروج ثانٍ قبل الدخول، ولا دخول بتاريخ قبل الخروج", !!expectErr(() => hrRecordTravel(ne.id, { type: "EXIT", day: iso(0) }, fin)) && !!expectErr(() => hrRecordTravel(ne.id, { type: "ENTRY", day: iso(-6) }, fin)));
      hrRecordTravel(ne.id, { type: "ENTRY", day: iso(0) }, fin);
      check(G30, "بعد الدخول: داخل المملكة ويختفي تنبيه مهلة العودة، والحركتان في التدقيق", !hrTravelState(ne).outside && !hrItems().some((x) => x.holderId === ne.id && x.key === "returnBy") && S.audit.filter((a) => a.entityId === ne.id && /^HR_TRAVEL_/.test(a.action)).length === 2);
      hrRecordTravel(ne.id, { type: "EXIT", kind: "FINAL", day: iso(0) }, fin);
      check(G30, "الخروج النهائي يجعل الموظف غير نشط وتتوقف تنبيهاته", !ne.active && !hrItems().some((x) => x.holderId === ne.id));
      hrDeleteLastTravel(ne.id, fin);
      check(G30, "حذف آخر حركة (تصحيح) يعيده نشطًا داخل المملكة", ne.active && !hrTravelState(ne).outside && S.audit.some((a) => a.action === "HR_TRAVEL_DELETE"));
      // السيارات
      const nv = hrSaveVehicle({ plate: "ت ت ت 9999", model: "اختبار", driverId: ne.id, regExp: iso(-1), insExp: iso(5), inspExp: iso(200) }, fin);
      check(G30, "سيارة جديدة: الاستمارة منتهية (أحمر)، التأمين قريب (كهرماني)، بطاقة التشغيل غير مُدخلة، وسائقها صار سائقًا", ne.isDriver && hrItems().find((x) => x.holderId === nv.id && x.key === "regExp").status === "EXPIRED" && hrItems().find((x) => x.holderId === nv.id && x.key === "insExp").status === "SOON" && hrItems().find((x) => x.holderId === nv.id && x.key === "opCardExp").status === "MISSING" && S.audit.some((a) => a.action === "HR_VEH_CREATE" && a.entityId === nv.id));
      check(G30, "لوحة مكررة تُرفض", !!expectErr(() => hrSaveVehicle({ plate: "ت ت ت 9999" }, fin)));
      check(G30, "التحويل الهجري: 1/9/1448 ← ميلادي صحيح ويعود لنفس الهجري", (() => { const g = hrParseHijri("1/9/1448"); const h = g && hijriParts(parseDay(g) + 12 * 3600000); return !!g && h.y === 1448 && h.m === 9 && h.d === 1 && hrParseHijri("1448/9/1") === g && hrParseHijri("40/13/1448") === null; })());
      // سجل السيارة: الصيانات والفواتير والضمانات (BR-070)
      const nr = S.audit.length;
      const part = hrSaveRecord(nv.id, { type: "PART", desc: "بطارية", vendor: "محل", day: iso(-10), amount: "450.50", warrantyUntil: iso(15) }, fin);
      check(G30, "شراء قطعة بضمان: المبلغ بالهللة، وتنبيه كهرماني قبل انتهاء الضمان مع رابط السيارة", part.amount === 45050 && notificationsFor(owner).some((n) => n.key.includes("war-" + part.id) && n.type === "amber" && n.link.endsWith(nv.id)) && S.audit.length === nr + 1 && S.audit[nr].action === "HR_VEH_RECORD_CREATE");
      hrSaveRecord(nv.id, { type: "PART", desc: "قطعة قديمة", day: iso(-400), amount: 1000, warrantyUntil: iso(-30) }, fin);
      check(G30, "الضمان المنتهي يبقى في السجل بلا تنبيه", !hrItems().some((x) => x.holderId === nv.id && x.label === "ضمان: قطعة قديمة") && nv.records.length === 2);
      const m1 = hrSaveRecord(nv.id, { type: "MAINT", desc: "صيانة 1", day: iso(-60), amount: 20000, nextDue: iso(-2) }, fin);
      check(G30, "موعد صيانة فات = تنبيه أحمر «موعد الصيانة القادمة»", hrItems().find((x) => x.holderId === nv.id && x.key === "nextService")?.status === "EXPIRED");
      hrSaveRecord(nv.id, { type: "MAINT", desc: "صيانة 2", day: iso(-1), amount: 30000, odometer: "١٢٠٠٠", nextDue: iso(90) }, fin);
      check(G30, "الصيانة الأحدث تلغي موعد ما قبلها، والعداد بالأرقام العربية يُقبل", hrNextService(nv).day === iso(90) && hrItems().find((x) => x.holderId === nv.id && x.key === "nextService").status === "OK" && nv.records.find((r) => r.desc === "صيانة 2").odometer === 12000);
      check(G30, "إجمالي مصروف السيارة = مجموع مبالغ السجل", hrVehSpend(nv) === 45050 + 1000 + 20000 + 30000);
      check(G30, "يُرفض: بلا وصف، تاريخ مستقبلي، ضمان قبل الفاتورة، موعد صيانة قبل الصيانة، والبائع", !!expectErr(() => hrSaveRecord(nv.id, { type: "MAINT", day: iso(0) }, fin)) && !!expectErr(() => hrSaveRecord(nv.id, { desc: "x", day: iso(3) }, fin)) && !!expectErr(() => hrSaveRecord(nv.id, { desc: "x", day: iso(-1), warrantyUntil: iso(-5) }, fin)) && !!expectErr(() => hrSaveRecord(nv.id, { type: "MAINT", desc: "x", day: iso(-1), nextDue: iso(-1) }, fin)) && !!expectErr(() => hrSaveRecord(nv.id, { desc: "x", day: iso(-1) }, s1)));
      hrSaveRecord(nv.id, { ...part, warrantyUntil: iso(200) }, fin);
      hrDeleteRecord(nv.id, m1.id, fin);
      check(G30, "تعديل وحذف السجل يُسجّلان في التدقيق", nv.records.length === 3 && hrItems().find((x) => x.key === "war-" + part.id).status === "OK" && S.audit.some((a) => a.action === "HR_VEH_RECORD_UPDATE") && S.audit.some((a) => a.action === "HR_VEH_RECORD_DELETE"));
      check(G30, "البيانات التجريبية فيها ضمان قريب وصيانة متأخرة لسيارات", hrItems().some((x) => x.key.startsWith("war-") && x.status === "SOON") && hrItems().some((x) => x.key === "nextService" && x.status === "EXPIRED"));
      check(G30, "عمليات الموارد البشرية لا تغيّر أي رصيد مالي أو مخزون", JSON.stringify({ acc: S.accounts.map((a) => accountBalance(a.id)), inv: S.invoices.length, cus: S.customers.map((c) => customerSummary(c.id).balance), mv: S.movements.length }) === fin0);
    }

    /* 14. النسخ الاحتياطي والاستعادة */
    // قواعد الأعمال: BR-045
    const G14 = "14. النسخ الاحتياطي والاستعادة";
    const snap = () => JSON.stringify({ acc: S.accounts.map((a) => accountBalance(a.id)), cus: S.customers.map((c) => customerSummary(c.id).balance), inv: S.invoices.map((i) => invRemaining(i)), stock: S.products.map((p) => S.warehouses.map((w) => bal(p.id, w.id))), n: BACKUP_TABLES.map((k) => S[k].length) });
    const fileText = backupFileText();
    const before = snap();
    check(G14, "النسخة الكاملة لا تحتوي أي كلمة مرور", !fileText.includes('"password"'));
    const payInv = S.invoices.find((i) => invRemaining(i) > 1000);
    recordPayment({ customerId: payInv.customerId, allocations: [{ invoiceId: payInv.id, amount: 1000 }], method: "CASH", accountId: "a-cash", idemKey: "acc-bk-pay" }, fin);
    const afterPay = snap();
    check(G14, "بعد عملية جديدة تتغير الأرصدة عن النسخة", afterPay !== before);
    check(G14, "غير المالك لا يستطيع الاستعادة", !!expectErr(() => restoreBackup(fileText, fin)));
    const tampered = fileText.replace(/"amount":(\d)/, (m, d) => `"amount":${(+d + 1) % 10}`);
    check(G14, "الملف المعدّل يُرفض (البصمة لا تطابق) ولا يتغير شيء", tampered !== fileText && !!expectErr(() => restoreBackup(tampered, owner)) && snap() === afterPay);
    check(G14, "الملف الغريب أو التالف يُرفض", !!expectErr(() => parseBackup("{}")) && !!expectErr(() => parseBackup("not json")));
    const ownerPw = owner.password;
    restoreBackup(fileText, U("sulaiman"));
    check(G14, "الاستعادة ترجع كل الأرصدة والمخزون والذمم كما كانت بالهللة", snap() === before);
    check(G14, "كلمات المرور الحالية تبقى بعد الاستعادة، والعملية مسجلة في التدقيق", U("sulaiman").password === ownerPw && S.audit.some((a) => a.action === "BACKUP_RESTORE"));
    if (typeof window !== "undefined" && window.fflate) {
      const sheets = backupSheets();
      const x = buildXlsx(sheets);
      check(G14, "ملف Excel حقيقي (xlsx) بورقة لكل جدول، وعدد صفوف العملاء صحيح", x[0] === 0x50 && x[1] === 0x4b && sheets.length === 10 && sheets[0].rows.length === S.customers.length + 1, `${sheets.length} أوراق`);
    }

    /* 10. المطابقة */
    // قواعد الأعمال: BR-005
    const G10 = "10. المطابقة بين الدفاتر";
    let okInv = true;
    for (const i of S.invoices) if (i.status !== "CANCELLED" && i.total !== invPaid(i) + invRemaining(i)) okInv = false;
    check(G10, "كل فاتورة: الإجمالي = المدفوع المخصص + المتبقي (الملغاة: صفر بإشعار دائن)", okInv, `${S.invoices.length} فاتورة`);
    let okAcc = true;
    for (const a of S.accounts) {
      const t = transactions().filter((x) => x.accountId === a.id);
      if (accountBalance(a.id) !== a.opening + t.filter((x) => x.dir === "IN").reduce((s, x) => s + x.amount, 0) - t.filter((x) => x.dir === "OUT").reduce((s, x) => s + x.amount, 0)) okAcc = false;
    }
    check(G10, "رصيد كل حساب = الافتتاحي + المدين − الدائن", okAcc);
    let okPay = S.payments.every((p) => p.amount === p.allocations.reduce((a, x) => a + x.amount, 0) + (p.advance || 0));
    check(G10, "مجموع تخصيصات كل سند = مبلغه", okPay);
    let okRent = S.rentals.every((r) => r.lines.every((l, i) => l.delivered - l.returned === lineEvents(r.id, i).reduce((a, e) => a + e.delta, 0)));
    check(G10, "عهدة كل بند = المسلّم − المرتجع من دفتر الحركات", okRent);
    let okNeg = Object.values(balances()).every((b) => STATES.every((s) => b[s] >= 0));
    check(G10, "لا يوجد رصيد مخزون سالب في أي حالة أو مستودع", okNeg);
    const bal2 = S.customers.every((c) => customerSummary(c.id).balance === S.invoices.filter((i) => i.customerId === c.id).reduce((a, i) => a + invRemaining(i), 0));
    check(G10, "ذمة كل عميل = مجموع متبقي فواتيره المفتوحة", bal2);
  } catch (e) {
    console.error(e);
    results.push({ group: "خطأ", name: "توقف التشغيل: " + e.message, ok: false });
  } finally {
    S = JSON.parse(backup);
    VER++;
  }
  return { results, docs, at: Date.now() };
}

route("/acceptance", [], () => {
  const R = UI.accept;
  const groups = R ? [...new Set(R.results.map((r) => r.group))] : [];
  const pass = R ? R.results.filter((r) => r.ok).length : 0;
  return `${pageHead("سيناريوهات القبول", "اختبارات المواصفات تُنفّذ على نسخة معزولة من البيانات ثم تُستعاد البيانات كما كانت — يمكن تشغيلها في أي وقت", `<button class="btn primary lg" data-act="runAccept" data-label="تشغيل الاختبارات">${ic("checkc")}تشغيل الاختبارات</button>`)}
  ${R ? `<div class="alert ${pass === R.results.length ? "ok" : "danger"}" style="margin-bottom:14px">${ic(pass === R.results.length ? "checkc" : "alert")}<div><b>${pass} من ${R.results.length} اختبار ناجح</b> — آخر تشغيل <span class="num">${fmtDT(R.at)}</span></div></div>
  <div class="grid g3"><div class="span2 col" style="gap:12px">${groups.map((g) => `<div class="card"><div class="card-h"><h3>${g}</h3><span class="chip">${R.results.filter((r) => r.group === g && r.ok).length}/${R.results.filter((r) => r.group === g).length}</span></div><div class="card-b col" style="gap:6px">${R.results.filter((r) => r.group === g).map((r) => `<div class="row between small"><span class="row">${r.ok ? `<span style="color:var(--green)">${ic("checkc").replace("<svg", '<svg style="width:17px;height:17px"')}</span>` : `<span style="color:var(--red)">${ic("x").replace("<svg", '<svg style="width:17px;height:17px"')}</span>`}${esc(r.name)}</span><span class="xs muted num">${esc(r.detail || "")}</span></div>`).join("")}</div></div>`).join("")}</div>
  <div class="card" style="align-self:start"><div class="card-h"><h3>أرقام المستندات المقاسة</h3></div><div class="card-b col" style="gap:6px">${R.docs.map(([k, v]) => `<div class="row between small"><span class="muted">${k}</span><b class="num">${v}</b></div>`).join("")}<div class="xs faint" style="margin-top:6px">أُنشئت أثناء الاختبار على النسخة المعزولة ثم أُزيلت.</div></div></div></div>` : `<div class="card">${emptyBox("اضغط «تشغيل الاختبارات» لتنفيذ سيناريوهات المواصفات تلقائيًا", "checkc")}</div>`}
  ${typeof QUALITY !== "undefined" && QUALITY.gates.length ? `<div class="section-title">${ic("shield")} مبنية وفق معايير <bdi dir="ltr">3 TECH Engineering Standards v1.4</bdi> — مستوى <bdi dir="ltr">${QUALITY.meta.tier}</bdi></div>
  <div class="card"><div class="card-h"><h3>بوابات الجودة الآلية</h3><span class="chip">آخر فحص ${fmtDT(QUALITY.meta.date)} · إصدار <span class="num">${esc(QUALITY.meta.commit)}</span></span></div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>البوابة</th><th>الفحص</th><th>النتيجة</th><th>الدليل</th></tr></thead><tbody>${QUALITY.gates.map((g) => `<tr><td class="num">${g.id}</td><td>${esc(g.name)}</td><td>${g.status === "PASS" ? badge("APPROVED", "ناجح") : g.status === "N/A" ? badge("CLOSED", "لا ينطبق") : badge("REJECTED", esc(g.status))}</td><td class="small" style="white-space:normal">${esc(g.evidence)}</td></tr>`).join("")}</tbody></table></div><div class="card-b small muted">التقرير الكامل ومخطط البنية وقواعد الأعمال وسجل الاستثناءات في مستودع المشروع على GitHub. النسخة للعرض والمراجعة؛ النظام الفعلي يُبنى بنفس البوابات.</div></div>` : ""}
  <div class="section-title">جرّب المسار الأهم يدويًا (من نافذتين)</div>
  <div class="card card-b"><ol style="line-height:2.1;margin:0;padding-right:20px">
    <li>افتح هذا الملف في <b>نافذتين</b>. في الأولى ادخل بـ <span class="num">seller1</span> وفي الثانية بـ <span class="num">finance</span>. (للتبديل استخدم قائمة المستخدم ← تبديل المستخدم.)</li>
    <li>البائع: <b>بيع جديد</b> ← ابحث عن العميل بـ <span class="num">0501234567</span> ← اختر مشروع «المستودع» ← أضف 3 × «إطار سقالة 1.7م» ← آجل ← تأكيد البيع. لاحظ الفاتورة 345.00.</li>
    <li>المالية (النافذة الثانية): تظهر الفاتورة الجديدة في «فواتير تحتاج متابعة» تلقائيًا ← تحصيل 100 نقدًا باسم المندوب ← ثم 245 تحويل إلى «الراجحي - خاص».</li>
    <li>تحقق: الصندوق +100، البنك +245، الفاتورة مدفوعة، ذمة العميل نقصت، لوحة البائع «المحصّل من عملياتي» زادت، المخزون 17.</li>
    <li>افتح بروفايل «مؤسسة الأفق للمقاولات»: اضغط مشروع «المستودع» ثم «المجمع» وقارن القطع بالعهدة والمبالغ لكل مشروع، وافتح أي سند واطبعه.</li>
    <li>ادخل بـ <span class="num">sulaiman</span>: راجع لوحة المالك والموافقات (خصم ينتظر قرارك، ومصروف 7,500).</li>
    <li>ادخل بـ <span class="num">yard</span> (مسؤول العدد): افتح عقدًا نشطًا وسجّل كشف دخول بقطع سليمة وأخرى تالفة مع مبلغ صيانة.</li>
  </ol></div>`;
});
ACTIONS.runAccept = (el) => {
  el.disabled = true;
  el.innerHTML = `<span class="spin"></span> جارٍ التشغيل…`;
  setTimeout(() => {
    UI.accept = runAcceptance();
    render();
  }, 300);
};
