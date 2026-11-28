# تقرير بوابات الجودة — 3 TECH v1.4

- المشروع: barq-platform
- مستوى الإلزام: **T3**
- التاريخ: 2026-11-28T23:23:25.104Z
- الإصدار: cfb233c
- الأداة: scripts/quality-gates.mjs (حزمة 3 TECH الرسمية غير مثبتة)

| البوابة | الاسم | الحالة | الدليل |
|---|---|---|---|
| G01 | Build | PASS | next build exit 0 |
| G02 | Lint | PASS | eslint exit 0 (src)؛ نسخة العرض: node --check |
| G03 | Secret Scan | PASS | 91 ملفًا متتبعًا بلا أسرار |
| G04 | Dependency Scan | PASS | critical 0, high 0, moderate 0, low 0 |
| G05 | Type Check | PASS | tsc --noEmit exit 0 |
| G06 | Tests | PASS | unit 14 passed; demo acceptance 94/94; crawl 710 pages; fuzz invariant failures 0 |
| G07 | Business Rule Coverage | PASS | 24 قاعدة، لكل منها اختبار |
| G08 | SAST | PASS | eslint-plugin-security: 0 errors, 4 warnings (مراجعة في SECURITY.md) |
| G09 | Migration Check | BLOCKED | قاعدة الاختبار غير متاحة — شغّل npm run db:start |
| G10 | API Contract | N/A | لا توجد واجهات API منشورة بعد |
| G11 | E2E | FAIL | Playwright: 13 failed —     [chromium] › e2e/workflow.spec.ts:44:1 › بيع آجل 3 × 100 = 345 ثم تحصيل 100 نقدًا و245 بنك من نافذة أخرى <br>    [chromium] › e2e/workflow.spec.ts:114:1 › تنزيل PDF يُنشئ ملف PDF حقيقيًا ──────────────────────<br>    [chromium] › e2e/workflow.spec.ts:127:1 › اختبارات القبول داخل الديمو: كلها ناجحة ──────────────<br>    [chromium] › e2e/workflow.spec.ts:134:1 › شاشة البيع على الجوال 390 بكسل بلا تمرير أفقي ──────── — الاستثناء EX-002 لم يُقبل بعد |
| G12 | AI Eval | N/A | لا توجد ميزات ذكاء اصطناعي في النظام |
| G13 | Architecture Plan | PASS | المخطط معتمد |

**النتيجة:** 2 بوابة مطلوبة لم تنجح — الدمج والإطلاق ممنوعان
