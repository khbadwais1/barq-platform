# تقرير بوابات الجودة — 3 TECH v1.4

- المشروع: barq-platform
- مستوى الإلزام: **T3**
- التاريخ: 2026-11-29T12:27:07.156Z
- الإصدار: eca698e
- الأداة: scripts/quality-gates.mjs (حزمة 3 TECH الرسمية غير مثبتة)

| البوابة | الاسم | الحالة | الدليل |
|---|---|---|---|
| G01 | Build | PASS | next build exit 0 |
| G02 | Lint | PASS | eslint exit 0 (src)؛ نسخة العرض: node --check |
| G03 | Secret Scan | PASS | 93 ملفًا متتبعًا بلا أسرار |
| G04 | Dependency Scan | PASS | critical 0, high 0, moderate 0, low 0 |
| G05 | Type Check | PASS | tsc --noEmit exit 0 |
| G06 | Tests | PASS | unit 14 passed; demo acceptance 106/106; crawl 888 pages; fuzz invariant failures 0 |
| G07 | Business Rule Coverage | PASS | 27 قاعدة، لكل منها اختبار |
| G08 | SAST | PASS | eslint-plugin-security: 0 errors, 4 warnings (مراجعة في SECURITY.md) |
| G09 | Migration Check | PASS | schema valid؛ كل الترحيلات طُبّقت على قاعدة جديدة فارغة ثم حُذفت |
| G10 | API Contract | N/A | لا توجد واجهات API منشورة بعد |
| G11 | E2E | FAIL | Playwright: 1 failed — [14/14] [chromium] › e2e\ledger.spec.ts:56:1 › البائع ومسؤول العدد لا يرون المحاسبة<br>  1 failed<br>    [chromium] › e2e\ledger.spec.ts:12:1 › المالية تسجل قيدًا يدويًا والمالك يعتمده والميزان يبقى متوازنًا <br>  13 passed (1.1m) — الاستثناء EX-002 لم يُقبل بعد |
| G12 | AI Eval | N/A | لا توجد ميزات ذكاء اصطناعي في النظام |
| G13 | Architecture Plan | PASS | المخطط معتمد |

**النتيجة:** 1 بوابة مطلوبة لم تنجح — الدمج والإطلاق ممنوعان
