/* ═══════════ الموارد البشرية والسيارات (CR-017) — قاعدة الأعمال BR-069 ═══════════
   ملف لكل موظف (الإقامة، كارت العمل، التأمين الطبي، بطاقة تشغيل السائق، سجل الخروج والدخول)
   وملف لكل سيارة (الاستمارة، التأمين، الفحص الدوري، بطاقة التشغيل) + تنبيهات قبل انتهاء أي تاريخ.
   لا يغيّر أي رصيد مالي أو مخزون. */
"use strict";

/* ─── التعريفات ─── */
const HR_EMP_DOCS = [
  ["iqamaExp", "الإقامة"],
  ["workCardExp", "كارت العمل"],
  ["insuranceExp", "التأمين الطبي"],
];
const HR_DRIVER_DOC = ["driverCardExp", "بطاقة تشغيل السائق"];
const HR_VEH_DOCS = [
  ["regExp", "الاستمارة"],
  ["insExp", "تأمين السيارة"],
  ["inspExp", "الفحص الدوري"],
  ["opCardExp", "بطاقة التشغيل"],
];
const HR_ST = {
  EXPIRED: ["منتهي", "b-red"],
  SOON: ["قريب الانتهاء", "b-amber"],
  OK: ["ساري", "b-green"],
  MISSING: ["غير مُدخل", "b-gray"],
};
const HR_RANK = { EXPIRED: 0, SOON: 1, MISSING: 2, OK: 3 };
const HR_DEFAULT_DAYS = 30;

/* ─── دوال نقية (مختبرة في سيناريوهات القبول — المجموعة 30) ─── */

/** أيام التنبيه المعتمدة (افتراضي 30، بين 0 و 365) */
function hrAlertDays() {
  const v = S?.settings?.hrAlertDays;
  return Number.isFinite(v) ? Math.max(0, Math.min(365, Math.round(v))) : HR_DEFAULT_DAYS;
}

/** حالة تاريخ انتهاء: منتهي (قبل اليوم)، قريب (اليوم حتى N يوم)، ساري، أو غير مُدخل — BR-069 */
function hrDocStatus(iso, today = dayNo(Date.now()), alertDays = hrAlertDays()) {
  if (!iso) return { status: "MISSING", days: null };
  const days = dayNo(parseDay(iso)) - today;
  if (days < 0) return { status: "EXPIRED", days };
  if (days <= alertDays) return { status: "SOON", days };
  return { status: "OK", days };
}
function hrDaysText(st) {
  if (st.status === "MISSING") return "التاريخ غير مُدخل";
  if (st.days < 0) return `منتهي منذ ${-st.days} يوم`;
  if (st.days === 0) return "ينتهي اليوم";
  return `باقي ${st.days} يوم`;
}
/** أسوأ حالة بين عدة حالات (للعمود العام في الجدول) */
const hrWorst = (sts) => sts.reduce((a, s) => (HR_RANK[s] < HR_RANK[a] ? s : a), "OK");

/** حالة السفر من سجل الحركات: آخر حركة «خروج» = الموظف خارج المملكة */
function hrTravelState(emp, today = dayNo(Date.now())) {
  const ev = [...(emp.travel || [])].sort((a, b) => a.day.localeCompare(b.day) || a.at - b.at);
  const last = ev[ev.length - 1] || null;
  const outside = !!last && last.type === "EXIT";
  return {
    outside,
    last,
    since: outside ? last.day : null,
    daysOut: outside ? today - dayNo(parseDay(last.day)) : 0,
    returnBy: outside ? last.returnBy || null : null,
    finalExit: outside && last.kind === "FINAL",
    count: ev.length,
  };
}

/** كل البنود ذات التاريخ للموظفين النشطين والسيارات النشطة، مع حالتها */
function hrItems(today = dayNo(Date.now()), alertDays = hrAlertDays()) {
  ensureHrState();
  return cached(`hrItems|${today}|${alertDays}`, () => {
    const out = [];
    const mk = (kind, group, holder, sub, link, key, label, iso) => {
      const st = hrDocStatus(iso, today, alertDays);
      out.push({ kind, group, holderId: holder.id, holder: holder.name || holder.plate, sub, link, key, label, date: iso || null, ...st });
    };
    for (const e of S.hr.employees.filter((e) => e.active)) {
      for (const [k, label] of HR_EMP_DOCS) mk("emp", "emp", e, `الإقامة ${e.iqama}`, "#/hr/employees/" + e.id, k, label, e[k]);
      if (e.isDriver) {
        const v = S.hr.vehicles.find((x) => x.active && x.driverId === e.id);
        mk("emp", "veh", e, v ? `سائق ${v.plate}` : "سائق", "#/hr/employees/" + e.id, HR_DRIVER_DOC[0], HR_DRIVER_DOC[1], e[HR_DRIVER_DOC[0]]);
      }
      const tr = hrTravelState(e, today);
      if (tr.outside && tr.returnBy) mk("emp", "emp", e, `خارج المملكة منذ ${fmtDate(parseDay(tr.since))}`, "#/hr/employees/" + e.id, "returnBy", "مهلة العودة (خروج وعودة)", tr.returnBy);
    }
    for (const v of S.hr.vehicles.filter((v) => v.active)) {
      const holder = { id: v.id, name: v.plate };
      for (const [k, label] of HR_VEH_DOCS) mk("veh", "veh", holder, v.model || "", "#/hr/vehicles/" + v.id, k, label, v[k]);
      // موعد الصيانة القادمة: من آخر صيانة مسجّلة فقط (الصيانة الأحدث تلغي موعد ما قبلها)
      const ns = hrNextService(v);
      if (ns) mk("veh", "veh", holder, `آخر صيانة ${fmtDate(parseDay(ns.rec.day))} · ${ns.rec.desc}`, "#/hr/vehicles/" + v.id, "nextService", "موعد الصيانة القادمة", ns.day);
      // الضمانات: تنبيه قبل انتهائها فقط — الضمان المنتهي يبقى في السجل ولا يُنبَّه عليه
      for (const r of v.records || []) {
        if (!r.warrantyUntil || dayNo(parseDay(r.warrantyUntil)) < today) continue;
        mk("veh", "veh", holder, `${r.vendor ? r.vendor + " · " : ""}فاتورة ${fmtDate(parseDay(r.day))}`, "#/hr/vehicles/" + v.id, "war-" + r.id, "ضمان: " + r.desc, r.warrantyUntil);
      }
    }
    const ord = (x) => (x.status === "MISSING" ? 1e6 : x.days);
    return out.sort((a, b) => ord(a) - ord(b) || a.holder.localeCompare(b.holder, "ar"));
  });
}

/** تنبيهات الموارد البشرية: أحمر للمنتهي، كهرماني للقريب — للمالك والمالية فقط */
function hrNotifications(user) {
  if (!user || !can(user, "hr")) return [];
  const now = Date.now();
  return hrItems()
    .filter((x) => x.status === "EXPIRED" || x.status === "SOON")
    .map((x) => ({
      key: `hr-${x.holderId}-${x.key}-${x.date}-${x.status}`,
      type: x.status === "EXPIRED" ? "red" : "amber",
      title: `${x.status === "EXPIRED" ? "انتهى" : "قرب الانتهاء"}: ${x.label} — ${x.holder}`,
      body: `${fmtDate(parseDay(x.date))} م · ${fmtHijri(parseDay(x.date))} — ${hrDaysText(x)}`,
      link: x.link,
      // الأقرب انتهاءً يظهر أولًا ضمن التنبيهات
      at: now - (x.days + 400) * 1000,
    }));
}

/* ─── الحالة (لا تمسح بيانات المستخدم) ─── */
function ensureHrState() {
  if (!S) return;
  if (S.settings && S.settings.hrAlertDays === undefined) S.settings.hrAlertDays = HR_DEFAULT_DAYS;
  if (!S.hr) {
    S.hr = { employees: [], vehicles: [] };
    seedHr();
    VER++;
  }
}

/** بيانات تجريبية بأسماء وأرقام وهمية، وتواريخ نسبية لليوم (منتهي وقريب وسليم وناقص) */
function seedHr() {
  const today = dayNo(Date.now());
  const d = (n) => (n === null ? null : isoDay(dayStart(today + n)));
  const sys = { id: "system" };
  const E = [
    // الاسم، الإقامة، الجنسية، المهنة، الجوال، الإقامة، كارت العمل، التأمين، سائق؟ بطاقة السائق
    ["محمد رفيق خان", "2391045671", "باكستان", "فني تركيب سقالات", "0551000101", -6, 120, 200, false, null],
    ["راجيش كومار", "2410387752", "الهند", "سائق", "0551000102", 18, 18, 95, true, 9],
    ["عبدالرحمن حسين", "2287719043", "مصر", "محاسب", "0551000103", 240, 240, 25, false, null],
    ["جمال الدين أحمد", "2356621984", "بنغلاديش", "عامل مستودع", "0551000104", 75, -2, 160, false, null],
    ["سانتوش ثابا", "2442190365", "نيبال", "فني تركيب سقالات", "0551000105", 300, 300, -12, false, null],
    ["عمران علي", "2378804126", "باكستان", "سائق", "0551000106", 140, 140, 140, true, -4],
    ["أنور حسين", "2465530817", "بنغلاديش", "حداد", "0551000107", 28, 210, 210, false, null],
    ["محمود عبدالعزيز", "2319946258", "مصر", "مشرف موقع", "0551000108", 365, null, 330, false, null],
    ["سليم أختر", "2483371599", "باكستان", "فني تركيب سقالات", "0551000109", 190, 190, 6, false, null],
    ["ديليب سينغ", "2407752830", "الهند", "سائق", "0551000110", 260, 260, 260, true, 150],
  ];
  E.forEach(([name, iqama, nationality, job, mobile, iq, wc, ins, isDriver, dc], i) => {
    S.hr.employees.push({
      id: "emp-" + String(i + 1).padStart(6, "0"),
      code: "EMP-" + String(i + 1).padStart(3, "0"),
      name, iqama, nationality, job, mobile,
      iqamaExp: d(iq), workCardExp: d(wc), insuranceExp: d(ins),
      isDriver, driverCardExp: isDriver ? d(dc) : null,
      active: true, travel: [], createdAt: Date.now(), createdBy: sys.id,
    });
  });
  const ev = (type, n, extra = {}) => ({ id: uid("tr"), type, day: d(n), note: "", by: "system", at: dayStart(today + n) + 9 * 3600000, ...extra });
  const emp = (i) => S.hr.employees[i];
  // سافر وعاد (إجازة سنوية)
  emp(0).travel.push(ev("EXIT", -150, { kind: "REENTRY", returnBy: d(-90), note: "إجازة سنوية" }), ev("ENTRY", -95));
  // خارج المملكة الآن ومهلة العودة قريبة
  emp(4).travel.push(ev("EXIT", -21, { kind: "REENTRY", returnBy: d(14), note: "إجازة سنوية" }));
  // خارج المملكة وتجاوز مهلة العودة
  emp(6).travel.push(ev("EXIT", -200, { kind: "REENTRY", returnBy: d(-160), note: "إجازة" }), ev("ENTRY", -165), ev("EXIT", -50, { kind: "REENTRY", returnBy: d(-3), note: "ظرف عائلي" }));
  emp(2).travel.push(ev("EXIT", -40, { kind: "REENTRY", returnBy: d(20) }), ev("ENTRY", -30, { note: "عاد قبل المهلة" }));
  const V = [
    // اللوحة، النوع والموديل، السائق، الاستمارة، التأمين، الفحص، بطاقة التشغيل
    ["أ ب ج 4821", "تويوتا هايلكس 2022", 1, 210, 22, 160, 210],
    ["ر س ط 1937", "إيسوزو دينا 2020", 5, -9, 180, 40, 180],
    ["ك ل م 7340", "هينو شاحنة 2019", 9, 330, 330, 11, -1],
    ["ه و ي 2655", "نيسان ونيت 2021", null, 95, 95, 95, null],
  ];
  V.forEach(([plate, model, drv, reg, ins, insp, op], i) => {
    S.hr.vehicles.push({ id: "veh-" + String(i + 1).padStart(6, "0"), plate, model, driverId: drv === null ? null : S.hr.employees[drv].id, regExp: d(reg), insExp: d(ins), inspExp: d(insp), opCardExp: d(op), notes: "", active: true, createdAt: Date.now(), records: [] });
  });
  // سجل الصيانات والفواتير والضمانات (مبالغ للسجل فقط — بالهللة)
  const rec = (vi, n, type, desc, vendor, invoiceNo, amount, extra = {}) =>
    S.hr.vehicles[vi].records.push({ id: "vr-" + String(S.hr.vehicles[vi].records.length + 1 + vi * 100).padStart(6, "0"), type, day: d(n), desc, vendor, invoiceNo, amount, odometer: extra.odometer || null, warrantyUntil: extra.war === undefined ? null : d(extra.war), nextDue: extra.next === undefined ? null : d(extra.next), note: extra.note || "", attachment: null, by: "system", at: dayStart(today + n) + 10 * 3600000 });
  rec(0, -120, "PART", "بطارية 70 أمبير", "محل الأمانة لقطع الغيار", "1452", 42000, { war: 20 });
  rec(0, -40, "MAINT", "تغيير زيت وفلاتر", "ورشة النخبة", "3381", 35000, { odometer: 84200, next: 10 });
  rec(1, -200, "PART", "4 كفرات جديدة", "مركز الإطارات الحديث", "A-778", 260000, { war: 300 });
  rec(1, -90, "MAINT", "صيانة الفرامل وتغيير الفحمات", "ورشة النخبة", "3122", 78000, { odometer: 151000, next: -5 });
  rec(2, -400, "PART", "دينمو كهرباء", "محل الأمانة لقطع الغيار", "1009", 95000, { war: -30 });
  rec(2, -15, "MAINT", "إصلاح تسريب الرديتر", "ورشة الشاحنات", "W-552", 120000, { odometer: 302400, next: 75, note: "تم تغيير الخرطوم العلوي" });
  rec(2, -15, "OTHER", "غسيل وتشحيم", "محطة الطريق", "", 8000);
}

/* ─── العمليات (تُسجَّل كلها في سجل التدقيق) ─── */
const hrIso = (s) => {
  const v = toLatin(String(s || "")).trim();
  if (!v) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(parseDay(v))) throw new DomainError("تاريخ غير صحيح: " + v);
  return v;
};
function hrGuard(actor) {
  if (!actor || !can(actor, "hr")) throw new DomainError("الموارد البشرية للمالك والمالية فقط");
}
const HR_EMP_FIELDS = ["name", "iqama", "nationality", "job", "mobile", "iqamaExp", "workCardExp", "insuranceExp", "isDriver", "driverCardExp", "active"];

function hrSaveEmployee(f, actor) {
  hrGuard(actor);
  ensureHrState();
  const name = String(f.name || "").trim();
  const iqama = toLatin(String(f.iqama || "")).replace(/\s/g, "");
  if (!name) throw new DomainError("اكتب اسم الموظف");
  if (!/^2\d{9}$/.test(iqama)) throw new DomainError("رقم الإقامة 10 أرقام ويبدأ بـ 2");
  if (S.hr.employees.some((e) => e.iqama === iqama && e.id !== f.id)) throw new DomainError("رقم الإقامة مسجّل لموظف آخر");
  const data = {
    name,
    iqama,
    nationality: String(f.nationality || "").trim(),
    job: String(f.job || "").trim(),
    mobile: toLatin(String(f.mobile || "")).trim(),
    iqamaExp: hrIso(f.iqamaExp),
    workCardExp: hrIso(f.workCardExp),
    insuranceExp: hrIso(f.insuranceExp),
    isDriver: !!f.isDriver,
    driverCardExp: f.isDriver ? hrIso(f.driverCardExp) : null,
    active: f.active !== false,
  };
  let e = f.id ? byId(S.hr.employees, f.id) : null;
  if (f.id && !e) throw new DomainError("الموظف غير موجود");
  if (e) {
    const before = Object.fromEntries(HR_EMP_FIELDS.map((k) => [k, e[k]]));
    Object.assign(e, data);
    audit(actor, "HR_EMP_UPDATE", "Employee", e.id, before, data);
    // سائق غير نشط أو لم يعد سائقًا: تُفك السيارة المسندة له
    if (!e.isDriver || !e.active) for (const v of S.hr.vehicles.filter((v) => v.driverId === e.id)) v.driverId = null;
  } else {
    S.hr.seq = (S.hr.seq || S.hr.employees.length) + 1;
    e = { id: uid("emp"), code: "EMP-" + String(S.hr.seq).padStart(3, "0"), ...data, travel: [], createdAt: Date.now(), createdBy: actor.id };
    S.hr.employees.push(e);
    audit(actor, "HR_EMP_CREATE", "Employee", e.id, null, data);
  }
  touch();
  return e;
}

/** تسجيل خروج أو دخول — BR-069: لا خروج لمن هو خارج، ولا دخول لمن هو داخل، ولا تاريخ مستقبلي أو قبل آخر حركة */
function hrRecordTravel(empId, f, actor) {
  hrGuard(actor);
  const e = byId(S.hr.employees, empId);
  if (!e) throw new DomainError("الموظف غير موجود");
  const today = dayNo(Date.now());
  const day = hrIso(f.day);
  if (!day) throw new DomainError("اختر تاريخ الحركة");
  if (dayNo(parseDay(day)) > today) throw new DomainError("لا يُسجّل خروج أو دخول بتاريخ مستقبلي");
  const st = hrTravelState(e, today);
  const type = f.type === "ENTRY" ? "ENTRY" : "EXIT";
  if (type === "EXIT" && st.outside) throw new DomainError("الموظف مسجّل خارج المملكة — سجّل دخوله أولًا");
  if (type === "ENTRY" && !st.outside) throw new DomainError("الموظف مسجّل داخل المملكة — لا يوجد خروج لتسجيل الدخول بعده");
  if (st.last && day < st.last.day) throw new DomainError(`التاريخ قبل آخر حركة مسجّلة (${fmtDate(parseDay(st.last.day))})`);
  const ev = { id: uid("tr"), type, day, note: String(f.note || "").trim(), by: actor.id, at: Date.now() };
  if (type === "EXIT") {
    ev.kind = f.kind === "FINAL" ? "FINAL" : "REENTRY";
    if (ev.kind === "REENTRY") {
      ev.returnBy = hrIso(f.returnBy);
      if (ev.returnBy && ev.returnBy < day) throw new DomainError("آخر موعد للعودة قبل تاريخ الخروج");
    }
  }
  e.travel.push(ev);
  audit(actor, type === "EXIT" ? "HR_TRAVEL_EXIT" : "HR_TRAVEL_ENTRY", "Employee", e.id, null, ev);
  // الخروج النهائي: يصير الموظف غير نشط فتتوقف تنبيهات وثائقه، وتُفك سيارته
  if (ev.kind === "FINAL") {
    e.active = false;
    for (const v of S.hr.vehicles.filter((v) => v.driverId === e.id)) v.driverId = null;
    audit(actor, "HR_EMP_UPDATE", "Employee", e.id, { active: true }, { active: false, reason: "خروج نهائي" });
  }
  touch();
  return ev;
}

/** تصحيح: حذف آخر حركة فقط (حتى لا يختل التسلسل) */
function hrDeleteLastTravel(empId, actor) {
  hrGuard(actor);
  const e = byId(S.hr.employees, empId);
  const st = e && hrTravelState(e);
  if (!st || !st.last) throw new DomainError("لا توجد حركات");
  e.travel = e.travel.filter((x) => x.id !== st.last.id);
  if (st.last.kind === "FINAL") e.active = true;
  audit(actor, "HR_TRAVEL_DELETE", "Employee", e.id, st.last, null);
  touch();
  return st.last;
}

function hrSaveVehicle(f, actor) {
  hrGuard(actor);
  ensureHrState();
  const plate = String(f.plate || "").trim().replace(/\s+/g, " ");
  if (!plate) throw new DomainError("اكتب رقم اللوحة");
  if (S.hr.vehicles.some((v) => v.plate === plate && v.id !== f.id)) throw new DomainError("رقم اللوحة مسجّل لسيارة أخرى");
  const drv = f.driverId ? byId(S.hr.employees, f.driverId) : null;
  if (f.driverId && (!drv || !drv.active)) throw new DomainError("السائق غير موجود أو غير نشط");
  const data = { plate, model: String(f.model || "").trim(), driverId: drv ? drv.id : null, regExp: hrIso(f.regExp), insExp: hrIso(f.insExp), inspExp: hrIso(f.inspExp), opCardExp: hrIso(f.opCardExp), notes: String(f.notes || "").trim(), active: f.active !== false };
  let v = f.id ? byId(S.hr.vehicles, f.id) : null;
  if (f.id && !v) throw new DomainError("السيارة غير موجودة");
  if (drv && !drv.isDriver) {
    // إسناد سيارة لموظف يجعله سائقًا (حتى تُتابع بطاقة تشغيل السائق)
    audit(actor, "HR_EMP_UPDATE", "Employee", drv.id, { isDriver: false }, { isDriver: true });
    drv.isDriver = true;
  }
  if (v) {
    const before = { ...v };
    Object.assign(v, data);
    audit(actor, "HR_VEH_UPDATE", "Vehicle", v.id, before, data);
  } else {
    v = { id: uid("veh"), ...data, records: [], createdAt: Date.now(), createdBy: actor.id };
    S.hr.vehicles.push(v);
    audit(actor, "HR_VEH_CREATE", "Vehicle", v.id, null, data);
  }
  touch();
  return v;
}

/* ─── سجل السيارة: الصيانات والفواتير والضمانات — BR-070 ─── */
const HR_REC_TYPES = { MAINT: ["صيانة", "b-blue"], PART: ["شراء قطعة", "b-green"], OTHER: ["فاتورة أخرى", "b-gray"] };
const hrVehRecords = (v) => [...(v.records || [])].sort((a, b) => b.day.localeCompare(a.day) || b.at - a.at);
/** موعد الصيانة القادمة = موعد آخر صيانة مسجّلة (إن كُتب) */
function hrNextService(v) {
  const last = hrVehRecords(v).find((r) => r.type === "MAINT");
  return last && last.nextDue ? { day: last.nextDue, rec: last } : null;
}
/** إجمالي مبالغ السجل (للمتابعة فقط — لا يُرحّل للصندوق أو الدفاتر) */
function hrVehSpend(v, fromIso = null) {
  return (v.records || []).filter((r) => !fromIso || r.day >= fromIso).reduce((a, r) => a + (r.amount || 0), 0);
}
function hrSaveRecord(vehId, f, actor) {
  hrGuard(actor);
  const v = byId(S.hr.vehicles, vehId);
  if (!v) throw new DomainError("السيارة غير موجودة");
  v.records ||= [];
  const type = HR_REC_TYPES[f.type] ? f.type : "MAINT";
  const desc = String(f.desc || "").trim();
  if (!desc) throw new DomainError(type === "PART" ? "اكتب اسم القطعة" : "اكتب وصف الصيانة أو الفاتورة");
  const day = hrIso(f.day);
  if (!day) throw new DomainError("اختر تاريخ الفاتورة");
  if (dayNo(parseDay(day)) > dayNo(Date.now())) throw new DomainError("تاريخ الفاتورة لا يكون في المستقبل");
  const amount = typeof f.amount === "number" ? Math.round(f.amount) : parseMoney(f.amount || "0");
  if (!(amount >= 0)) throw new DomainError("المبلغ غير صحيح");
  const warrantyUntil = hrIso(f.warrantyUntil);
  if (warrantyUntil && warrantyUntil < day) throw new DomainError("نهاية الضمان قبل تاريخ الفاتورة");
  const nextDue = type === "MAINT" ? hrIso(f.nextDue) : null;
  if (nextDue && nextDue <= day) throw new DomainError("موعد الصيانة القادمة يكون بعد تاريخ الصيانة");
  const odo = parseInt(toLatin(String(f.odometer ?? "")).replace(/[^0-9]/g, ""), 10);
  const data = { type, day, desc, vendor: String(f.vendor || "").trim(), invoiceNo: toLatin(String(f.invoiceNo || "")).trim(), amount, odometer: Number.isFinite(odo) ? odo : null, warrantyUntil, nextDue, note: String(f.note || "").trim(), attachment: f.attachment || null };
  let r = f.id ? v.records.find((x) => x.id === f.id) : null;
  if (f.id && !r) throw new DomainError("السجل غير موجود");
  const slim = (o) => ({ ...o, attachment: o.attachment ? o.attachment.name : null });
  if (r) {
    const before = slim(r);
    Object.assign(r, data);
    audit(actor, "HR_VEH_RECORD_UPDATE", "Vehicle", v.id, before, slim(r));
  } else {
    r = { id: uid("vr"), ...data, by: actor.id, at: Date.now() };
    v.records.push(r);
    audit(actor, "HR_VEH_RECORD_CREATE", "Vehicle", v.id, null, slim(r));
  }
  touch();
  return r;
}
function hrDeleteRecord(vehId, recId, actor) {
  hrGuard(actor);
  const v = byId(S.hr.vehicles, vehId);
  const r = v && (v.records || []).find((x) => x.id === recId);
  if (!r) throw new DomainError("السجل غير موجود");
  v.records = v.records.filter((x) => x !== r);
  audit(actor, "HR_VEH_RECORD_DELETE", "Vehicle", v.id, { ...r, attachment: r.attachment ? r.attachment.name : null }, null);
  touch();
  return r;
}

/* ─── مكونات العرض ─── */
const hrBadge = (st, label) => `<span class="badge ${HR_ST[st][1]}">${label || HR_ST[st][0]}</span>`;
const hrG = (iso) => (iso ? fmtDate(parseDay(iso)) : "—");
const hrH = (iso) => (iso ? fmtHijri(parseDay(iso)) : "");
/** خلية تاريخ ملوّنة: الميلادي في الشارة والهجري تحته */
function hrDateCell(iso) {
  const st = hrDocStatus(iso);
  if (!iso) return `<span class="badge b-gray">غير مُدخل</span>`;
  return `<div class="col" style="gap:2px;align-items:flex-start"><span class="badge ${HR_ST[st.status][1]} num" title="${hrDaysText(st)}">${hrG(iso)}</span><span class="xs muted num">${hrH(iso)}</span></div>`;
}
/** سطر وثيقة في ملف الموظف أو السيارة */
function hrDocRow(label, iso, extra = "") {
  const st = hrDocStatus(iso);
  return `<div class="row between" style="padding:10px 0;border-bottom:1px solid var(--border);gap:10px"><div class="col" style="gap:2px"><b>${label}</b>${extra}</div><div class="row" style="gap:12px;text-align:left"><div class="col" style="gap:0;align-items:flex-end"><b class="num">${iso ? hrG(iso) + " م" : "—"}</b><span class="xs muted num">${hrH(iso)}</span></div><div class="col" style="gap:2px;align-items:flex-end;min-width:104px">${hrBadge(st.status)}<span class="xs muted">${hrDaysText(st)}</span></div></div></div>`;
}
function hrTravelChip(e) {
  const t = hrTravelState(e);
  if (!t.outside) return `<span class="badge b-green">داخل المملكة</span>`;
  if (t.finalExit) return `<span class="badge b-gray">خروج نهائي ${hrG(t.since)}</span>`;
  return `<span class="badge b-blue" title="منذ ${hrG(t.since)}">خارج المملكة · ${t.daysOut} يوم</span>`;
}
function hrEmpWorst(e) {
  const its = hrItems().filter((x) => x.holderId === e.id);
  return its.length ? hrWorst(its.map((x) => x.status)) : "OK";
}
const hrEmpName = (id) => byId(S.hr.employees, id)?.name || "—";
function hrSeg(path, cur, opts) {
  return `<div class="seg">${opts.map(([v, l]) => `<a class="${cur === v ? "on" : ""}" href="#${path}${v}">${l}</a>`).join("")}</div>`;
}
const hrTabs = (on) =>
  `<div class="tabs">${[
    ["/hr", "التواريخ القريبة", "bell"],
    ["/hr/employees", "الموظفون", "users"],
    ["/hr/vehicles", "السيارات", "truck"],
  ]
    .map(([h, l, i]) => `<a class="btn ${on === h ? "primary" : "ghost"} sm" style="width:auto;margin-inline-end:6px" href="#${h}">${ic(i)}${l}</a>`)
    .join("")}</div>`;

/* ─── لوحة التواريخ القريبة ─── */
route("/hr", ["hr"], (_, q) => {
  ensureHrState();
  const days = hrAlertDays();
  const all = hrItems();
  const k = ["emp", "veh"].includes(q.k) ? q.k : "";
  const st = ["EXPIRED", "SOON", "MISSING", "all"].includes(q.st) ? q.st : "due";
  const inK = all.filter((x) => !k || x.group === k);
  const rows = inK.filter((x) => (st === "all" ? true : st === "due" ? x.status === "EXPIRED" || x.status === "SOON" : x.status === st));
  const cnt = (s) => inK.filter((x) => x.status === s).length;
  const outside = S.hr.employees.filter((e) => e.active && hrTravelState(e).outside);
  const qs = (o) => "?" + new URLSearchParams(Object.entries({ k, st, ...o }).filter(([key, v]) => v && !(key === "st" && v === "due"))).toString();
  const daysCtl = can(ME, "*")
    ? `<label class="row small" style="gap:6px">التنبيه قبل <input class="input num" style="width:70px;height:32px" id="hr-days" inputmode="numeric" value="${days}" data-act-change="hrDays" aria-label="أيام التنبيه"> يوم</label>`
    : `<span class="chip">${ic("bell")}<span>التنبيه قبل ${days} يوم</span></span>`;
  return `${pageHead("التواريخ القريبة", `كل وثائق الموظفين والسيارات المنتهية أو التي تنتهي خلال ${days} يوم — مرتبة بالأقرب، بالميلادي والهجري`, `${daysCtl}${can(ME, "hr") ? `<button class="btn primary" data-act="hrEmpNew">${ic("plus")}موظف</button><button class="btn" data-act="hrVehNew">${ic("plus")}سيارة</button>` : ""}`)}
  ${hrTabs("/hr")}
  <div class="grid g4" style="margin-bottom:14px">
    ${kpi({ label: "منتهية", value: int(cnt("EXPIRED")), icon: "alert", color: "#dc2626", sub: "تحتاج تجديدًا فورًا", link: "/hr" + qs({ st: "EXPIRED" }) })}
    ${kpi({ label: `تنتهي خلال ${days} يوم`, value: int(cnt("SOON")), icon: "clock", color: "#d97706", sub: "ابدأ التجديد", link: "/hr" + qs({ st: "SOON" }) })}
    ${kpi({ label: "تواريخ غير مُدخلة", value: int(cnt("MISSING")), icon: "edit", color: "#64748b", sub: "أكمل بيانات الملف", link: "/hr" + qs({ st: "MISSING" }) })}
    ${kpi({ label: "موظفون خارج المملكة", value: int(outside.length), icon: "map", color: "#2563eb", sub: outside.length ? outside.map((e) => e.name.split(" ")[0]).slice(0, 3).join("، ") : "الكل داخل المملكة", link: "/hr/employees?out=1" })}
  </div>
  <div class="row wrap" style="margin-bottom:12px;gap:10px">
    ${hrSeg("/hr", qs({}), [[qs({ k: "" }), "الكل"], [qs({ k: "emp" }), "الموظفون"], [qs({ k: "veh" }), "السيارات والسائقون"]])}
    ${hrSeg("/hr", qs({}), [[qs({ st: "" }), "منتهي وقريب"], [qs({ st: "EXPIRED" }), "منتهي"], [qs({ st: "SOON" }), "قريب"], [qs({ st: "MISSING" }), "غير مُدخل"], [qs({ st: "all" }), "كل البنود"]])}
  </div>
  ${table(
    "hr-due",
    [
      { key: "s", label: "الحالة", value: (x) => HR_RANK[x.status], render: (x) => hrBadge(x.status) },
      { key: "l", label: "البند", text: (x) => x.label, render: (x) => `<b>${esc(x.label)}</b>` },
      { key: "h", label: "الموظف / السيارة", text: (x) => x.holder + " " + x.sub, render: (x) => `<div class="col" style="gap:2px;align-items:flex-start"><a class="link bold" href="${x.link}">${esc(x.holder)}</a><span class="xs muted num">${esc(x.sub)}</span></div>` },
      { key: "g", label: "تاريخ الانتهاء", value: (x) => (x.date ? parseDay(x.date) : 0), text: (x) => hrG(x.date), render: (x) => `<span class="num">${hrG(x.date)}</span>` },
      { key: "hj", label: "بالهجري", text: (x) => hrH(x.date), render: (x) => `<span class="num">${hrH(x.date) || "—"}</span>` },
      { key: "d", label: "المتبقي", value: (x) => (x.status === "MISSING" ? 1e6 : x.days), text: (x) => hrDaysText(x), render: (x) => `<span class="${x.status === "EXPIRED" ? "bold" : ""}" style="color:${x.status === "EXPIRED" ? "var(--red)" : x.status === "SOON" ? "var(--amber)" : "inherit"}">${hrDaysText(x)}</span>` },
    ],
    rows,
    { sort: "d", dir: "asc", size: 25, rowLink: (x) => x.link.slice(1), empty: st === "due" ? "لا توجد وثائق منتهية أو قريبة الانتهاء — كل شيء ساري" : "لا توجد بنود" },
  )}
  ${chartSource("تصل التنبيهات للمالك والمالية في جرس التنبيهات: أحمر للمنتهي وكهرماني لما يقترب. عدد الأيام يُعدّل من هنا أو من الإعدادات.")}`;
});

/* ─── جدول الموظفين ─── */
route("/hr/employees", ["hr"], (_, q) => {
  ensureHrState();
  const showInactive = q.all === "1";
  let list = S.hr.employees.filter((e) => showInactive || e.active);
  if (q.out === "1") list = list.filter((e) => hrTravelState(e).outside);
  const dc = (k, label) => ({ key: k, label, value: (e) => (e[k] ? parseDay(e[k]) : 0), text: (e) => hrG(e[k]), render: (e) => hrDateCell(e[k]) });
  return `${pageHead("الموظفون", "ملف لكل موظف: الإقامة، كارت العمل، التأمين الطبي، وسجل الخروج والدخول — ابحث بالاسم أو رقم الإقامة", `<button class="btn primary" data-act="hrEmpNew">${ic("plus")}موظف جديد</button>`)}
  ${hrTabs("/hr/employees")}
  <div class="row wrap" style="margin-bottom:12px;gap:10px">${hrSeg("/hr/employees", q.out === "1" ? "?out=1" : showInactive ? "?all=1" : "", [["", "الموظفون النشطون"], ["?out=1", "خارج المملكة الآن"], ["?all=1", "الكل مع غير النشطين"]])}</div>
  ${table(
    "hr-emps",
    [
      { key: "n", label: "الموظف", text: (e) => e.name, render: (e) => `<div class="col" style="gap:2px;align-items:flex-start"><span><b>${esc(e.name)}</b>${e.active ? "" : ' <span class="badge b-gray">غير نشط</span>'}</span><span class="xs muted">${esc(e.job || "")}${e.nationality ? " · " + esc(e.nationality) : ""}</span></div>` },
      { key: "iq", label: "رقم الإقامة", text: (e) => e.iqama, render: (e) => `<span class="num">${e.iqama}</span>` },
      dc("iqamaExp", "الإقامة"),
      dc("workCardExp", "كارت العمل"),
      dc("insuranceExp", "التأمين الطبي"),
      { key: "dc", label: "بطاقة السائق", value: (e) => (e.isDriver && e.driverCardExp ? parseDay(e.driverCardExp) : 0), text: (e) => (e.isDriver ? hrG(e.driverCardExp) : ""), render: (e) => (e.isDriver ? hrDateCell(e.driverCardExp) : '<span class="faint">—</span>') },
      { key: "tr", label: "السفر", value: (e) => (hrTravelState(e).outside ? 1 : 0), text: (e) => (hrTravelState(e).outside ? "خارج المملكة" : "داخل المملكة"), render: (e) => hrTravelChip(e) },
      { key: "w", label: "الحالة العامة", value: (e) => HR_RANK[hrEmpWorst(e)], text: (e) => HR_ST[hrEmpWorst(e)][0], render: (e) => hrBadge(hrEmpWorst(e)) },
    ],
    list,
    {
      sort: "w",
      dir: "asc",
      size: 25,
      rowLink: (e) => "/hr/employees/" + e.id,
      empty: "لا يوجد موظفون",
      filters: [
        { key: "w", label: "الحالة", options: Object.entries(HR_ST).map(([k, v]) => [k, v[0]]), match: (e, v) => hrEmpWorst(e) === v },
        { key: "j", label: "المهنة", options: [...new Set(S.hr.employees.map((e) => e.job).filter(Boolean))].map((j) => [j, j]), match: (e, v) => e.job === v },
      ],
    },
  )}`;
});

/* ─── ملف الموظف ─── */
route("/hr/employees/:id", ["hr"], ({ id }) => {
  ensureHrState();
  const e = byId(S.hr.employees, id);
  if (!e) throw new DomainError("الموظف غير موجود");
  const t = hrTravelState(e);
  const veh = S.hr.vehicles.filter((v) => v.active && v.driverId === e.id);
  const ret = t.returnBy ? hrDocStatus(t.returnBy) : null;
  const evs = [...e.travel].sort((a, b) => b.day.localeCompare(a.day) || b.at - a.at);
  const travelRows = evs
    .map((x, i) => {
      const exitOf = x.type === "ENTRY" ? evs.slice(i + 1).find((y) => y.type === "EXIT") : null;
      const dur = exitOf ? dayNo(parseDay(x.day)) - dayNo(parseDay(exitOf.day)) : null;
      return `<tr><td>${x.type === "EXIT" ? `<span class="badge b-blue">خروج${x.kind === "FINAL" ? " نهائي" : ""}</span>` : '<span class="badge b-green">دخول</span>'}</td><td class="num">${hrG(x.day)}</td><td class="num">${hrH(x.day)}</td><td class="num">${x.type === "EXIT" && x.returnBy ? hrG(x.returnBy) : x.type === "EXIT" && x.kind === "FINAL" ? "—" : dur !== null ? `<span class="muted">قضى ${dur} يوم خارج المملكة</span>` : "—"}</td><td>${esc(x.note || "")}</td><td class="xs muted">${x.by === "system" ? "بيانات العرض" : esc(userName(x.by))}</td></tr>`;
    })
    .join("");
  const statusBox = t.outside
    ? `<div class="alert ${t.finalExit ? "info" : ret && ret.status === "EXPIRED" ? "danger" : "warn"}">${ic(t.finalExit ? "info" : "map")}<div><b>${t.finalExit ? "خروج نهائي" : "خارج المملكة حاليًا"}</b> — خرج بتاريخ <span class="num">${hrG(t.since)}</span> م (<span class="num">${hrH(t.since)}</span>)، منذ <b class="num">${t.daysOut}</b> يوم.${t.returnBy ? `<br>آخر موعد للعودة: <b class="num">${hrG(t.returnBy)}</b> م (<span class="num">${hrH(t.returnBy)}</span>) — ${hrDaysText(ret)}` : ""}</div></div>`
    : `<div class="alert ok">${ic("checkc")}<div><b>داخل المملكة</b>${t.last ? ` — آخر دخول <span class="num">${hrG(t.last.day)}</span> م (<span class="num">${hrH(t.last.day)}</span>)` : " — لا توجد حركات سفر مسجّلة"}</div></div>`;
  return `${pageHead(esc(e.name), `<span class="num">${esc(e.code || "")}</span> · رقم الإقامة <b class="num">${e.iqama}</b>${e.job ? " · " + esc(e.job) : ""}${e.nationality ? " · " + esc(e.nationality) : ""}${e.mobile ? ` · <span class="num">${esc(e.mobile)}</span>` : ""}${e.active ? "" : ' · <span class="badge b-gray">غير نشط</span>'}`, `<button class="btn primary" data-act="hrEmpEdit" data-id="${e.id}">${ic("edit")}تعديل البيانات والتواريخ</button>${e.active || t.outside ? `<button class="btn" data-act="hrTravel" data-id="${e.id}">${ic(t.outside ? "home" : "map")}${t.outside ? "تسجيل دخول للمملكة" : "تسجيل خروج من المملكة"}</button>` : ""}`, `<a href="#/hr">الموارد البشرية</a> / <a href="#/hr/employees">الموظفون</a>`)}
  <div class="grid g2">
    <div class="card"><div class="card-h"><h3>${ic("calendar")} الوثائق والتواريخ</h3><span class="chip">التنبيه قبل ${hrAlertDays()} يوم</span></div><div class="card-b" style="padding-top:0">
      ${hrDocRow("الإقامة", e.iqamaExp, `<span class="xs muted num">رقم ${e.iqama}</span>`)}
      ${hrDocRow("كارت العمل", e.workCardExp)}
      ${hrDocRow("التأمين الطبي", e.insuranceExp)}
      ${e.isDriver ? hrDocRow("بطاقة تشغيل السائق", e.driverCardExp, veh.length ? `<span class="xs muted">${veh.map((v) => `<a class="link" href="#/hr/vehicles/${v.id}">${esc(v.plate)}</a>`).join("، ")}</span>` : '<span class="xs muted">لا سيارة مسندة</span>') : ""}
    </div></div>
    <div class="card"><div class="card-h"><h3>${ic("map")} الخروج والدخول</h3><span class="chip"><span class="num">${t.count}</span> حركة</span></div><div class="card-b col" style="gap:12px">
      ${statusBox}
      ${e.active || t.outside ? `<button class="btn ${t.outside ? "success" : ""}" data-act="hrTravel" data-id="${e.id}">${ic(t.outside ? "home" : "map")}${t.outside ? "تسجيل دخول للمملكة" : "تسجيل خروج من المملكة"}</button>` : ""}
    </div></div>
  </div>
  <div class="section-title">${ic("history")} سجل حركات الخروج والدخول</div>
  <div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>الحركة</th><th>التاريخ</th><th>بالهجري</th><th>آخر موعد للعودة / المدة</th><th>ملاحظة</th><th>سجّلها</th></tr></thead><tbody>${travelRows || `<tr><td colspan="6">${emptyBox("لا توجد حركات سفر", "map")}</td></tr>`}</tbody></table></div>
  ${t.last ? `<div class="card-b row between"><span class="xs muted">للتصحيح يمكن حذف آخر حركة فقط حتى لا يختل التسلسل.</span><button class="btn sm danger" data-act="hrTravelDel" data-id="${e.id}">${ic("undo")}حذف آخر حركة</button></div>` : ""}</div>`;
});

/* ─── السيارات ─── */
route("/hr/vehicles", ["hr"], () => {
  ensureHrState();
  const dc = (k, label) => ({ key: k, label, value: (v) => (v[k] ? parseDay(v[k]) : 0), text: (v) => hrG(v[k]), render: (v) => hrDateCell(v[k]) });
  const drv = (v) => byId(S.hr.employees, v.driverId);
  const worst = (v) => hrWorst(hrItems().filter((x) => x.holderId === v.id || (v.driverId && x.holderId === v.driverId && x.key === HR_DRIVER_DOC[0])).map((x) => x.status));
  return `${pageHead("السيارات", "لكل سيارة: الاستمارة، التأمين، الفحص الدوري، بطاقة التشغيل، وبطاقة تشغيل السائق المسند", `<button class="btn primary" data-act="hrVehNew">${ic("plus")}سيارة جديدة</button>`)}
  ${hrTabs("/hr/vehicles")}
  ${table(
    "hr-vehs",
    [
      { key: "p", label: "اللوحة", text: (v) => v.plate, render: (v) => `<div class="col" style="gap:2px;align-items:flex-start"><b class="num">${esc(v.plate)}</b><span class="xs muted">${esc(v.model || "")}</span></div>` },
      { key: "d", label: "السائق", text: (v) => (drv(v) ? drv(v).name : "—"), render: (v) => (drv(v) ? `<a class="link" href="#/hr/employees/${v.driverId}">${esc(drv(v).name)}</a>` : '<span class="faint">غير مسند</span>') },
      dc("regExp", "الاستمارة"),
      dc("insExp", "التأمين"),
      dc("inspExp", "الفحص الدوري"),
      dc("opCardExp", "بطاقة التشغيل"),
      { key: "dc", label: "بطاقة تشغيل السائق", value: (v) => (drv(v)?.driverCardExp ? parseDay(drv(v).driverCardExp) : 0), text: (v) => hrG(drv(v)?.driverCardExp), render: (v) => (drv(v) ? hrDateCell(drv(v).driverCardExp) : '<span class="faint">—</span>') },
      { key: "r", label: "الصيانات والفواتير", value: (v) => hrVehSpend(v), text: (v) => (hrVehSpend(v) / 100).toFixed(2), render: (v) => ((v.records || []).length ? `<div class="col" style="gap:2px;align-items:flex-start">${sar(hrVehSpend(v))}<span class="xs muted">${v.records.length} سجل${hrNextService(v) ? ` · الصيانة القادمة <span class="num">${hrG(hrNextService(v).day)}</span>` : ""}</span></div>` : '<span class="faint">لا سجلات</span>') },
      { key: "w", label: "الحالة العامة", value: (v) => HR_RANK[worst(v)], text: (v) => HR_ST[worst(v)][0], render: (v) => hrBadge(worst(v)) },
    ],
    S.hr.vehicles.filter((v) => v.active),
    { sort: "w", dir: "asc", size: 25, rowLink: (v) => "/hr/vehicles/" + v.id, empty: "لا توجد سيارات" },
  )}`;
});
route("/hr/vehicles/:id", ["hr"], ({ id }) => {
  ensureHrState();
  const v = byId(S.hr.vehicles, id);
  if (!v) throw new DomainError("السيارة غير موجودة");
  const d = byId(S.hr.employees, v.driverId);
  return `${pageHead(`<span class="num">${esc(v.plate)}</span>`, `${esc(v.model || "")}${v.active ? "" : ' · <span class="badge b-gray">غير نشطة</span>'}`, `<button class="btn primary" data-act="hrVehEdit" data-id="${v.id}">${ic("edit")}تعديل البيانات والتواريخ</button>`, `<a href="#/hr">الموارد البشرية</a> / <a href="#/hr/vehicles">السيارات</a>`)}
  <div class="grid g2">
    <div class="card"><div class="card-h"><h3>${ic("truck")} وثائق السيارة</h3><span class="chip">التنبيه قبل ${hrAlertDays()} يوم</span></div><div class="card-b" style="padding-top:0">${HR_VEH_DOCS.map(([k, l]) => hrDocRow(l, v[k])).join("")}</div></div>
    <div class="card"><div class="card-h"><h3>${ic("user")} السائق المسند</h3></div><div class="card-b" style="padding-top:${d ? 0 : 14}px">${d ? `${hrDocRow(`<a class="link" href="#/hr/employees/${d.id}">${esc(d.name)}</a>`, d.driverCardExp, `<span class="xs muted">بطاقة تشغيل السائق · إقامة <span class="num">${d.iqama}</span></span>`)}<div style="margin-top:10px">${hrTravelChip(d)}</div>` : `${emptyBox("لا يوجد سائق مسند لهذه السيارة", "user")}`}${v.notes ? `<div class="hint" style="margin-top:10px">${esc(v.notes)}</div>` : ""}</div></div>
  </div>
  ${hrRecordsSection(v)}`;
});

/** قسم «الصيانات والفواتير والضمانات» في ملف السيارة */
function hrRecordsSection(v) {
  const recs = hrVehRecords(v);
  const today = dayNo(Date.now());
  const yearStart = isoDay(Date.UTC(new Date(Date.now() + RIYADH).getUTCFullYear(), 0, 1) - RIYADH);
  const ns = hrNextService(v);
  const nsSt = ns ? hrDocStatus(ns.day) : null;
  const wars = recs.filter((r) => r.warrantyUntil && dayNo(parseDay(r.warrantyUntil)) >= today);
  const warCell = (r) => {
    if (!r.warrantyUntil) return '<span class="faint">—</span>';
    const st = hrDocStatus(r.warrantyUntil);
    return `<div class="col" style="gap:2px;align-items:flex-start"><span class="badge ${HR_ST[st.status][1]} num">${hrG(r.warrantyUntil)}</span><span class="xs muted">${st.status === "EXPIRED" ? "انتهى الضمان" : hrDaysText(st)}</span></div>`;
  };
  const rows = recs
    .map(
      (r) => `<tr><td class="num">${hrG(r.day)}<div class="xs muted">${hrH(r.day)}</div></td><td><span class="badge ${HR_REC_TYPES[r.type][1]}">${HR_REC_TYPES[r.type][0]}</span></td><td><b>${esc(r.desc)}</b>${r.note ? `<div class="xs muted">${esc(r.note)}</div>` : ""}${r.type === "MAINT" && r.nextDue ? `<div class="xs muted">الصيانة القادمة <span class="num">${hrG(r.nextDue)}</span></div>` : ""}</td><td>${esc(r.vendor || "—")}</td><td class="num">${esc(r.invoiceNo || "—")}</td><td>${sar(r.amount)}</td><td class="num">${r.odometer ? nf0.format(r.odometer) + " كم" : "—"}</td><td>${warCell(r)}</td><td>${r.attachment?.data ? `<a class="btn sm" href="${r.attachment.data}" download="${esc(r.attachment.name)}" title="${esc(r.attachment.name)}">${ic("clip")}المرفق</a>` : r.attachment ? `<span class="xs muted">${esc(r.attachment.name)}</span>` : '<span class="faint">—</span>'}</td><td><div class="row" style="gap:4px;flex-wrap:nowrap"><button class="btn sm ghost" data-act="hrRecEdit" data-v="${v.id}" data-id="${r.id}" title="تعديل">${ic("edit")}</button><button class="btn sm ghost" data-act="hrRecDel" data-v="${v.id}" data-id="${r.id}" title="حذف">${ic("x")}</button></div></td></tr>`,
    )
    .join("");
  return `<div class="section-title">${ic("tools")} الصيانات والفواتير والضمانات</div>
  <div class="grid g3" style="margin-bottom:12px">
    ${kpi({ label: "مصروف السيارة هذه السنة", value: sar(hrVehSpend(v, yearStart)), icon: "receipt", sub: `الإجمالي ${nf2.format(hrVehSpend(v) / 100)} ر.س في ${recs.length} سجل` })}
    ${kpi({ label: "موعد الصيانة القادمة", value: ns ? `<span class="num">${hrG(ns.day)}</span>` : "—", icon: "calendar", color: nsSt ? (nsSt.status === "EXPIRED" ? "#dc2626" : nsSt.status === "SOON" ? "#d97706" : "#059669") : undefined, sub: ns ? hrDaysText(nsSt).replace("منتهي منذ", "متأخرة منذ") : "يُحدَّد عند تسجيل الصيانة" })}
    ${kpi({ label: "ضمانات سارية", value: int(wars.length), icon: "shield", color: "#2563eb", sub: wars.length ? wars.slice(0, 2).map((r) => r.desc).join("، ") : "لا ضمانات سارية" })}
  </div>
  <div class="card"><div class="card-h"><h3>سجل السيارة</h3><div class="row" style="gap:6px"><button class="btn sm primary" data-act="hrRecNew" data-v="${v.id}" data-t="MAINT">${ic("plus")}صيانة</button><button class="btn sm" data-act="hrRecNew" data-v="${v.id}" data-t="PART">${ic("plus")}شراء قطعة / ضمان</button><button class="btn sm" data-act="hrRecNew" data-v="${v.id}" data-t="OTHER">${ic("plus")}فاتورة أخرى</button></div></div>
  <div class="tbl-wrap"><table class="tbl"><thead><tr><th>التاريخ</th><th>النوع</th><th>الوصف</th><th>الورشة / المورد</th><th>رقم الفاتورة</th><th>المبلغ</th><th>العداد</th><th>الضمان حتى</th><th>الفاتورة</th><th></th></tr></thead><tbody>${rows || `<tr><td colspan="10">${emptyBox("لا توجد صيانات أو فواتير مسجّلة لهذه السيارة", "tools")}</td></tr>`}</tbody></table></div>
  <div class="card-b xs muted">${ic("info").replace("<svg", '<svg style="width:12px;height:12px;vertical-align:-2px"')} المبالغ هنا للمتابعة فقط ولا تُسجَّل في الصندوق أو الحسابات — لصرف المبلغ استخدم سند الصرف. يصل تنبيه قبل انتهاء أي ضمان وقبل موعد الصيانة القادمة.</div></div>`;
}

/* ─── النماذج ─── */
/** حقل تاريخ بالميلادي مع إدخال/عرض الهجري (الإقامات تُتابع بالهجري عادة) */
function hrDateField(form, k, label, withStatus = true) {
  const f = UI[form];
  const h = f[k] ? hijriParts(parseDay(f[k]) + 12 * 3600000) : null;
  return `<div class="field"><label>${label}</label><div class="row" style="gap:6px"><input type="date" class="input" style="flex:1.3" value="${esc(f[k] || "")}" data-act-change="hrFDate" data-f="${form}" data-k="${k}" aria-label="${label} ميلادي"><input class="input num" style="flex:1" id="${form}-h-${k}" dir="ltr" placeholder="يوم/شهر/1448" value="${h ? `${h.d}/${h.m}/${h.y}` : ""}" data-act-change="hrFHijri" data-f="${form}" data-k="${k}" aria-label="${label} هجري"></div><span class="hint">${f[k] && withStatus ? `${hrDaysText(hrDocStatus(f[k]))} — ` : ""}اكتب بالميلادي أو بالهجري (يوم/شهر/سنة)</span></div>`;
}
function hrEmpForm() {
  const f = UI.hrE;
  const fld = (k, label, ph = "", attrs = "") => `<div class="field"><label>${label}</label><input class="input" id="hrE-${k}" value="${esc(f[k] || "")}" placeholder="${ph}" data-act-input="hrFSet" data-f="hrE" data-k="${k}" ${attrs}></div>`;
  return `<div class="form-grid">
    ${fld("name", "اسم الموظف *")}
    ${fld("iqama", "رقم الإقامة *", "2xxxxxxxxx", 'inputmode="numeric" dir="ltr" maxlength="10"')}
    ${fld("nationality", "الجنسية")}
    ${fld("job", "المهنة", "مثال: فني تركيب سقالات")}
    ${fld("mobile", "الجوال", "05XXXXXXXX", 'inputmode="tel" dir="ltr"')}
    <label class="row small field" style="gap:8px;align-self:end"><input type="checkbox" data-act-change="hrFBool" data-f="hrE" data-k="isDriver" ${f.isDriver ? "checked" : ""}> سائق (يحمل بطاقة تشغيل سائق)</label>
  </div>
  <div class="section-title">${ic("calendar")} تواريخ الانتهاء</div>
  <div class="form-grid">
    ${hrDateField("hrE", "iqamaExp", "انتهاء الإقامة")}
    ${hrDateField("hrE", "workCardExp", "انتهاء كارت العمل")}
    ${hrDateField("hrE", "insuranceExp", "انتهاء التأمين الطبي")}
    ${f.isDriver ? hrDateField("hrE", "driverCardExp", "انتهاء بطاقة تشغيل السائق") : ""}
  </div>
  ${f.id ? `<label class="row small" style="gap:8px;margin-top:12px"><input type="checkbox" data-act-change="hrFBool" data-f="hrE" data-k="active" ${f.active !== false ? "checked" : ""}> على رأس العمل (غير النشط لا تصل تنبيهات وثائقه)</label>` : ""}`;
}
function hrVehForm() {
  const f = UI.hrV;
  const drivers = S.hr.employees.filter((e) => e.active);
  return `<div class="form-grid">
    <div class="field"><label>رقم اللوحة *</label><input class="input" id="hrV-plate" value="${esc(f.plate || "")}" placeholder="مثال: أ ب ج 1234" data-act-input="hrFSet" data-f="hrV" data-k="plate"></div>
    <div class="field"><label>النوع والموديل</label><input class="input" id="hrV-model" value="${esc(f.model || "")}" placeholder="مثال: تويوتا هايلكس 2022" data-act-input="hrFSet" data-f="hrV" data-k="model"></div>
    <div class="field full"><label>السائق المسند</label><select class="select" data-act-change="hrFSet" data-f="hrV" data-k="driverId"><option value="">— بدون سائق —</option>${drivers.map((e) => `<option value="${e.id}" ${f.driverId === e.id ? "selected" : ""}>${esc(e.name)} — ${e.iqama}${e.isDriver ? "" : " (سيُعلَّم سائقًا)"}</option>`).join("")}</select><span class="hint">تاريخ بطاقة تشغيل السائق يُدخل في ملف الموظف ويظهر هنا تلقائيًا</span></div>
  </div>
  <div class="section-title">${ic("calendar")} تواريخ الانتهاء</div>
  <div class="form-grid">${HR_VEH_DOCS.map(([k, l]) => hrDateField("hrV", k, "انتهاء " + l)).join("")}</div>
  <div class="field" style="margin-top:12px"><label>ملاحظات</label><input class="input" id="hrV-notes" value="${esc(f.notes || "")}" data-act-input="hrFSet" data-f="hrV" data-k="notes"></div>
  ${f.id ? `<label class="row small" style="gap:8px;margin-top:12px"><input type="checkbox" data-act-change="hrFBool" data-f="hrV" data-k="active" ${f.active !== false ? "checked" : ""}> السيارة في الخدمة (غير النشطة لا تصل تنبيهاتها)</label>` : ""}`;
}
function hrTravelForm() {
  const f = UI.hrT;
  const e = byId(S.hr.employees, f.empId);
  const t = hrTravelState(e);
  return `<div class="alert ${f.type === "EXIT" ? "info" : "ok"}" style="margin-bottom:12px">${ic(f.type === "EXIT" ? "map" : "home")}<div>${f.type === "EXIT" ? `تسجيل <b>خروج</b> ${esc(e.name)} من المملكة` : `تسجيل <b>دخول</b> ${esc(e.name)} للمملكة — خرج بتاريخ <span class="num">${hrG(t.since)}</span> (منذ ${t.daysOut} يوم)`}</div></div>
  ${f.type === "EXIT" ? `<div class="field" style="margin-bottom:12px"><label>نوع الخروج</label><div class="seg"><button class="${f.kind !== "FINAL" ? "on" : ""}" data-act="hrTKind" data-k="REENTRY">خروج وعودة</button><button class="${f.kind === "FINAL" ? "on" : ""}" data-act="hrTKind" data-k="FINAL">خروج نهائي</button></div>${f.kind === "FINAL" ? '<span class="hint" style="color:var(--red)">الخروج النهائي يجعل الموظف غير نشط وتتوقف تنبيهات وثائقه</span>' : ""}</div>` : ""}
  <div class="form-grid">
    ${hrDateField("hrT", "day", f.type === "EXIT" ? "تاريخ الخروج *" : "تاريخ الدخول *", false)}
    ${f.type === "EXIT" && f.kind !== "FINAL" ? hrDateField("hrT", "returnBy", "آخر موعد للعودة (التأشيرة)") : ""}
    <div class="field full"><label>ملاحظة</label><input class="input" id="hrT-note" value="${esc(f.note || "")}" placeholder="مثال: إجازة سنوية" data-act-input="hrFSet" data-f="hrT" data-k="note"></div>
  </div>`;
}
function hrRecForm() {
  const f = UI.hrR;
  const fld = (k, label, ph = "", attrs = "") => `<div class="field"><label>${label}</label><input class="input" id="hrR-${k}" value="${esc(f[k] ?? "")}" placeholder="${ph}" data-act-input="hrFSet" data-f="hrR" data-k="${k}" ${attrs}></div>`;
  return `<div class="field" style="margin-bottom:12px"><label>النوع</label><div class="seg">${Object.entries(HR_REC_TYPES).map(([k, [l]]) => `<button class="${f.type === k ? "on" : ""}" data-act="hrRType" data-k="${k}">${l}</button>`).join("")}</div></div>
  <div class="form-grid">
    ${fld("desc", f.type === "PART" ? "القطعة *" : f.type === "MAINT" ? "وصف الصيانة *" : "البيان *", f.type === "PART" ? "مثال: بطارية 70 أمبير" : f.type === "MAINT" ? "مثال: تغيير زيت وفلاتر" : "مثال: غسيل وتشحيم")}
    ${fld("vendor", f.type === "MAINT" ? "الورشة" : "المورد / المحل")}
    ${hrDateField("hrR", "day", "تاريخ الفاتورة *", false)}
    ${fld("invoiceNo", "رقم الفاتورة", "", 'dir="ltr"')}
    ${fld("amount", "المبلغ (ر.س)", "0.00", 'inputmode="decimal" dir="ltr"')}
    ${fld("odometer", "قراءة العداد (كم)", "اختياري", 'inputmode="numeric" dir="ltr"')}
    ${hrDateField("hrR", "warrantyUntil", "الضمان حتى (إن وُجد ضمان)")}
    ${f.type === "MAINT" ? hrDateField("hrR", "nextDue", "موعد الصيانة القادمة") : ""}
    <div class="field full"><label>ملاحظة</label><input class="input" id="hrR-note" value="${esc(f.note || "")}" data-act-input="hrFSet" data-f="hrR" data-k="note"></div>
    <div class="field full"><label>صورة الفاتورة أو الضمان</label><div class="row wrap" style="gap:8px"><label class="btn sm">${ic("clip")}إرفاق صورة أو PDF<input type="file" accept="image/*,application/pdf" style="display:none" data-act-change="hrRFile"></label>${f.attachment ? `<span class="chip">${esc(f.attachment.name)}</span><button class="btn sm ghost" data-act="hrRFileDel">${ic("x")}</button>` : ""}</div></div>
  </div>
  <div class="hint" style="margin-top:10px">للمتابعة فقط — المبلغ لا يُسجَّل في الصندوق أو الحسابات.</div>`;
}
const hrSaveBtn = (act, label) => `<button class="btn primary" data-act="${act}" data-label="${label}">${ic("check")}${label}</button><button class="btn" data-act="closeModal">إلغاء</button>`;

/** يحوّل نصًا هجريًا (يوم/شهر/سنة أو سنة/شهر/يوم) إلى تاريخ ميلادي ISO */
function hrParseHijri(s) {
  const p = toLatin(String(s || ""))
    .split(/[^\d]+/)
    .filter(Boolean)
    .map(Number);
  if (p.length !== 3) return null;
  const [y, m, d] = p[0] > 31 ? p : [p[2], p[1], p[0]];
  if (m < 1 || m > 12 || d < 1 || d > 30 || y < 1300 || y > 1600) return null;
  const t = hijriToGregorian(y, m, d);
  return t === null ? null : isoDay(t);
}

Object.assign(ACTIONS, {
  hrEmpNew: () => {
    UI.hrE = { name: "", iqama: "", nationality: "", job: "", mobile: "", isDriver: false, active: true };
    openModal("موظف جديد", hrEmpForm, hrSaveBtn("hrEmpSave", "حفظ الموظف"), "wide");
  },
  hrEmpEdit: (el) => {
    const e = byId(S.hr.employees, el.dataset.id);
    UI.hrE = JSON.parse(JSON.stringify(e));
    openModal("تعديل ملف الموظف — " + esc(e.name), hrEmpForm, hrSaveBtn("hrEmpSave", "حفظ التعديلات"), "wide");
  },
  hrEmpSave: (el) =>
    runAction(el, () => {
      const e = hrSaveEmployee(UI.hrE, ME);
      closeModal();
      if (!UI.hrE.id) setTimeout(() => go("/hr/employees/" + e.id), 0);
    }, "تم حفظ ملف الموظف"),
  hrVehNew: () => {
    UI.hrV = { plate: "", model: "", driverId: "", notes: "", active: true };
    openModal("سيارة جديدة", hrVehForm, hrSaveBtn("hrVehSave", "حفظ السيارة"), "wide");
  },
  hrVehEdit: (el) => {
    const v = byId(S.hr.vehicles, el.dataset.id);
    UI.hrV = JSON.parse(JSON.stringify(v));
    openModal("تعديل السيارة — " + esc(v.plate), hrVehForm, hrSaveBtn("hrVehSave", "حفظ التعديلات"), "wide");
  },
  hrVehSave: (el) =>
    runAction(el, () => {
      const v = hrSaveVehicle(UI.hrV, ME);
      closeModal();
      if (!UI.hrV.id) setTimeout(() => go("/hr/vehicles/" + v.id), 0);
    }, "تم حفظ بيانات السيارة"),
  hrTravel: (el) => {
    const e = byId(S.hr.employees, el.dataset.id);
    const t = hrTravelState(e);
    UI.hrT = { empId: e.id, type: t.outside ? "ENTRY" : "EXIT", kind: "REENTRY", day: isoDay(Date.now()), returnBy: "", note: "" };
    openModal(t.outside ? "تسجيل دخول للمملكة" : "تسجيل خروج من المملكة", hrTravelForm, hrSaveBtn("hrTravelSave", t.outside ? "تسجيل الدخول" : "تسجيل الخروج"));
  },
  hrRecNew: (el) => {
    UI.hrR = { vehId: el.dataset.v, type: el.dataset.t || "MAINT", day: isoDay(Date.now()), desc: "", vendor: "", invoiceNo: "", amount: "", odometer: "", warrantyUntil: "", nextDue: "", note: "", attachment: null };
    openModal("إضافة للسجل — " + esc(byId(S.hr.vehicles, el.dataset.v).plate), hrRecForm, hrSaveBtn("hrRecSave", "حفظ"), "wide");
  },
  hrRecEdit: (el) => {
    const v = byId(S.hr.vehicles, el.dataset.v);
    const r = v.records.find((x) => x.id === el.dataset.id);
    UI.hrR = { ...JSON.parse(JSON.stringify(r)), vehId: v.id, amount: (r.amount / 100).toFixed(2), odometer: r.odometer ?? "", warrantyUntil: r.warrantyUntil || "", nextDue: r.nextDue || "" };
    openModal("تعديل السجل — " + esc(v.plate), hrRecForm, hrSaveBtn("hrRecSave", "حفظ التعديلات"), "wide");
  },
  hrRType: (el) => ((UI.hrR.type = el.dataset.k), rerenderModal()),
  hrRFile: (el) => {
    const file = el.files && el.files[0];
    if (!file) return;
    const meta = { name: file.name, size: file.size, type: file.type };
    if (file.size > 400 * 1024) {
      UI.hrR.attachment = meta;
      toast("الملف كبير — حُفظ اسمه فقط في نسخة العرض", "warn");
      return rerenderModal();
    }
    const rd = new FileReader();
    rd.onload = () => ((UI.hrR.attachment = { ...meta, data: rd.result }), rerenderModal());
    rd.readAsDataURL(file);
  },
  hrRFileDel: () => ((UI.hrR.attachment = null), rerenderModal()),
  hrRecSave: (el) =>
    runAction(el, () => {
      hrSaveRecord(UI.hrR.vehId, UI.hrR, ME);
      closeModal();
    }, "تم الحفظ في سجل السيارة"),
  hrRecDel: (el) => {
    const v = byId(S.hr.vehicles, el.dataset.v);
    const r = v.records.find((x) => x.id === el.dataset.id);
    confirmDialog("حذف من سجل السيارة", `سيُحذف «${esc(r.desc)}» بتاريخ <span class="num">${hrG(r.day)}</span>. يُسجَّل الحذف في سجل التدقيق.`, () => {
      try {
        hrDeleteRecord(v.id, r.id, ME);
        toast("تم الحذف");
      } catch (err) {
        toast(err.message, "err");
      }
      render();
    });
  },
  hrTKind: (el) => ((UI.hrT.kind = el.dataset.k), rerenderModal()),
  hrTravelSave: (el) =>
    runAction(el, () => {
      hrRecordTravel(UI.hrT.empId, UI.hrT, ME);
      closeModal();
    }, () => (UI.hrT?.type === "ENTRY" ? "تم تسجيل الدخول" : "تم تسجيل الخروج")),
  hrTravelDel: (el) => {
    const e = byId(S.hr.employees, el.dataset.id);
    const last = hrTravelState(e).last;
    confirmDialog("حذف آخر حركة", `سيُحذف ${last.type === "EXIT" ? "الخروج" : "الدخول"} بتاريخ <span class="num">${hrG(last.day)}</span> من سجل ${esc(e.name)}. يُسجَّل الحذف في سجل التدقيق.`, () => {
      try {
        hrDeleteLastTravel(e.id, ME);
        toast("تم حذف آخر حركة");
      } catch (err) {
        toast(err.message, "err");
      }
      render();
    });
  },
  hrFSet: (el) => (UI[el.dataset.f][el.dataset.k] = el.value),
  hrFBool: (el) => ((UI[el.dataset.f][el.dataset.k] = el.checked), rerenderModal()),
  hrFDate: (el) => ((UI[el.dataset.f][el.dataset.k] = el.value), rerenderModal()),
  hrFHijri: (el) => {
    if (!el.value.trim()) {
      UI[el.dataset.f][el.dataset.k] = "";
      return rerenderModal();
    }
    const iso = hrParseHijri(el.value);
    if (!iso) return toast("تاريخ هجري غير صحيح — اكتبه يوم/شهر/سنة مثل 15/9/1448", "err");
    UI[el.dataset.f][el.dataset.k] = iso;
    rerenderModal();
  },
  hrDays: (el) => {
    const n = parseInt(toLatin(el.value), 10);
    if (!Number.isFinite(n) || n < 0 || n > 365) return toast("أيام التنبيه بين 0 و 365", "err");
    const before = S.settings.hrAlertDays;
    S.settings.hrAlertDays = n;
    audit(ME, "SETTINGS_UPDATE", "Setting", "hrAlertDays", { hrAlertDays: before }, { hrAlertDays: n });
    touch();
    toast(`التنبيه قبل ${n} يوم`);
    render();
  },
});
