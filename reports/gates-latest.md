# تقرير بوابات الجودة — 3 TECH v1.4

- المشروع: barq-platform
- مستوى الإلزام: **T3**
- التاريخ: 2026-12-08T17:23:49.417Z
- الإصدار: fb76fd2
- الأداة: scripts/quality-gates.mjs (حزمة 3 TECH الرسمية غير مثبتة)

| البوابة | الاسم | الحالة | الدليل |
|---|---|---|---|
| G01 | Build | FAIL | ✓ Compiled successfully in 9.9s<br>  Running TypeScript ...<br>e2e/rental-add.spec.ts(17,17): error TS2695: Left side of comma operator is unused and has no side effects.<br>e2e/rental-add.spec.ts(39,17): error TS2695: Left side of comma operator is unused and has no side effects.<br>e2e/rental-add.spec.ts(53,17): error TS2695: Left side of comma operator is unused and has no side effects.<br>Failed to type check. |
| G02 | Lint | FAIL | <br>/home/user/barq-platform/scripts/quality-gates.mjs<br>  4:1  warning  Unused eslint-disable directive (no problems were reported from 'security/detect-child-process')<br><br>✖ 5 problems (4 errors, 1 warning)<br>  0 errors and 1 warning potentially fixable with the `--fix` option. |
| G03 | Secret Scan | PASS | 105 ملفًا متتبعًا بلا أسرار |
| G04 | Dependency Scan | PASS | critical 0, high 0, moderate 0, low 1 |
| G05 | Type Check | FAIL | e2e/rental-add.spec.ts(17,17): error TS2695: Left side of comma operator is unused and has no side effects.<br>e2e/rental-add.spec.ts(39,17): error TS2695: Left side of comma operator is unused and has no side effects.<br>e2e/rental-add.spec.ts(53,17): error TS2695: Left side of comma operator is unused and has no side effects. |
| G06 | Tests | PASS | unit 14 passed; demo acceptance 186/186; crawl 1030 pages; fuzz invariant failures 0 |
| G07 | Business Rule Coverage | PASS | 39 قاعدة، لكل منها اختبار |
| G08 | SAST | PASS | eslint-plugin-security: 0 errors, 4 warnings (مراجعة في SECURITY.md) |
| G09 | Migration Check | BLOCKED | قاعدة الاختبار غير متاحة — شغّل npm run db:start |
| G10 | API Contract | N/A | لا توجد واجهات API منشورة بعد |
| G11 | E2E | FAIL | Playwright: 30 failed —     [chromium] › e2e/workflow.spec.ts:141:1 › شاشة البيع على الجوال 390 بكسل بلا تمرير أفقي ────────<br>    [chromium] › e2e/zatca.spec.ts:14:1 › انقطاع الهيئة: فاتورة المنشأة لا تُطبع، وبعد عودة الاتصال تُعتمد وتُطبع <br>    [chromium] › e2e/zatca.spec.ts:56:1 › الربط غير مفعّل: فواتير المنشأة الناقصة تظهر للتجهيز، وإكمال العنوان من بروفايل العميل يزيلها <br>    [chromium] › e2e/zatca.spec.ts:73:1 › البائع لا يرى صفحة الفوترة الإلكترونية ─────────────────── — الاستثناء EX-002 لم يُقبل بعد |
| G12 | AI Eval | N/A | لا توجد ميزات ذكاء اصطناعي في النظام |
| G13 | Architecture Plan | PASS | المخطط معتمد |

**النتيجة:** 5 بوابة مطلوبة لم تنجح — الدمج والإطلاق ممنوعان
