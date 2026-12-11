// يجمع نسخة العرض في ملف HTML واحد يعمل بدون إنترنت أو خادم
import { readFileSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

const qr = await build({ entryPoints: ["src/qr-entry.js"], bundle: true, minify: true, format: "iife", write: false, nodePaths: ["../node_modules"] });
const pdf = await build({ entryPoints: ["src/pdf-entry.js"], bundle: true, minify: true, format: "iife", write: false, nodePaths: ["../node_modules"], external: ["html2canvas", "dompurify", "canvg"], logLevel: "error" });
const zip = await build({ entryPoints: ["src/zip-entry.js"], bundle: true, minify: true, format: "iife", write: false, nodePaths: ["../node_modules"] });
const files = ["data", "logic", "seed", "ui", "app", "pages-core", "pages-sales", "pages-rentals", "pages-customers", "pages-finance", "pages-admin", "pages-print", "paper-forms", "pages-reports", "tools", "backup", "ledger", "ledger-reports", "zatca", "skins", "acceptance"];
const js = files.map((f) => `/* ── ${f}.js ── */\n` + readFileSync(`src/${f}.js`, "utf8")).join("\n");
// الخط مضمّن داخل الملف حتى يظهر بشكل صحيح بدون إنترنت
const fontCss = readFileSync("fonts/plex-subset.css", "utf8").replace(/url\((https:[^)]+\/([^/)]+\.woff2))\)/g, (_, u, f) => `url(data:font/woff2;base64,${readFileSync("fonts/" + f).toString("base64")})`);
// آخر تقرير لبوابات الجودة (3 TECH) يُضمَّن في صفحة سيناريوهات القبول
let gates = [];
let gatesMeta = {};
try {
  const md = readFileSync("../reports/gates-latest.md", "utf8");
  gates = [...md.matchAll(/^\| (G\d+) \| ([^|]+) \| ([^|]+) \| (.*) \|$/gm)].map((m) => ({ id: m[1], name: m[2].trim(), status: m[3].trim(), evidence: m[4].replace(/<br>/g, " ").replace(/(undefined|NaN)/g, "؟").slice(0, 220) }));
  gatesMeta = { date: md.match(/التاريخ: (\S+)/)?.[1] || "", commit: md.match(/الإصدار: (\S+)/)?.[1] || "", tier: md.match(/مستوى الإلزام: \*\*(\w+)/)?.[1] || "T3" };
} catch {}
// الشعار (الهوية البصرية — 2026-12-08): مضمّن في الملف
const LOGO = "data:image/jpeg;base64," + readFileSync("assets/logo.jpg").toString("base64");
const LOGO_MARK = "data:image/jpeg;base64," + readFileSync("assets/logo-mark.jpg").toString("base64");
const css = fontCss + readFileSync("src/styles.css", "utf8");
const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>سقالات البرق — نسخة العرض</title>
<meta name="description" content="نظام بيع وتأجير السقالات لمؤسسة سقالات البرق: البيع والإيجار والمخزون والعهد والفواتير والتحصيل ولوحات المالك والمالية والبائع.">
<meta name="application-name" content="سقالات البرق">
<meta name="theme-color" content="#2b2727">
<meta name="robots" content="noindex">
<meta property="og:title" content="سقالات البرق — نظام البيع والتأجير">
<meta property="og:description" content="نسخة عرض للمراجعة: من البائع إلى الفاتورة والتحصيل ولوحة المالك.">
<meta property="og:locale" content="ar_SA">
<link rel="icon" type="image/jpeg" href="${LOGO_MARK}">
<style>${css}</style>
</head>
<body>
<div id="root"></div><div id="modal-root"></div><div class="toasts" id="toasts"></div>
<script>${qr.outputFiles[0].text}</script>
<script>${pdf.outputFiles[0].text}</script>
<script>${zip.outputFiles[0].text}</script>
<script>
const QUALITY = ${JSON.stringify({ gates, meta: gatesMeta })};
const LOGO = ${JSON.stringify(LOGO)}, LOGO_MARK = ${JSON.stringify(LOGO_MARK)};
${js}
/* ── التشغيل ── */
load();
render();
setInterval(() => { if (ME && !UI.modal && document.visibilityState === "visible" && !document.activeElement?.matches("input,textarea,select")) render(); }, 20000);
</script>
</body>
</html>`;
writeFileSync("barq-demo.html", html);
console.log("barq-demo.html", (html.length / 1024).toFixed(0) + " KB");

/* ── نسخة عرض بلا علامة (White-label) لبيع المنصة لشركات ومستودعات التأجير — خالد 2026-12-09: «المنصة ملكي».
   نفس الكود بالضبط، ويُستبدل فقط اسم المؤسسة وشعارها وبياناتها وأسماء خاصة بها، وتُحفظ بياناتها بمفتاح منفصل. ── */
const PRODUCT = "عُهدة";
const GLOGO = "data:image/svg+xml;base64," + readFileSync("assets/generic/logo.svg").toString("base64");
const swaps = [
  [/name: "مؤسسة سقالات البرق",/, 'name: "شركتك لتأجير المعدات",'],
  [/nameEn: "Al-Barq Scaffolding",/, 'nameEn: "Your Rental Co.",'],
  [/tagline: "بيع - شراء - تأجير - شدات معدنية",/, 'tagline: "تأجير - بيع - سقالات ومعدات",'],
  [/address: "[^"]*",/, 'address: "عنوان تجريبي — يُكتب عنوان شركتك من الإعدادات",'],
  [/cr: "\d+",/, 'cr: "1010000000",'],
  [/phones: "[^"]*",/, 'phones: "0500000000",'],
  [/<div class="t">سقالات البرق<\/div><div class="s">نظام البيع والتأجير<\/div>/, `<div class="t">${PRODUCT}</div><div class="s">منصة إدارة التأجير</div>`],
  [/سقــالات البـــرق/g, "شركتك للتأجير"],
  [/Al-Barq Scaffolding/g, "Your Rental Co."],
  [/سقالات-البرق/g, "عهدة"],
  [/شعار سقالات البرق|شعار البرق/g, "الشعار"],
  [/نظام سقالات البرق/g, "منصة " + PRODUCT],
  [/برواز البرق/g, "برواز قياسي"],
  [/ورشة البرق/g, "ورشة الصيانة"],
  [/سقالات البرق/g, "شركتك للتأجير"],
  [/سليمان الجربوع/g, "مدير الشركة"],
  [/sulaiman/g, "owner"],
  [/قالب RTL مطابق لأوراق المؤسسة الحالية — يُعتمد شكله النهائي بعد مراجعة العميل/g, "نماذج مطبوعة بشكل أوراقك — الشعار وبيانات الشركة من الإعدادات"],
  [/"المستودع الرئيسي - المدينة"/g, '"المستودع الرئيسي"'],
  [/<span>المدينة المنورة<\/span>/, "<span>منصة سحابية لشركات ومستودعات التأجير · من ألف تيك</span>"],
  [/const STORE_KEY = "barq-demo-state-v6";/, 'const STORE_KEY = "uhda-demo-state-v1";'],
  [/<div class="alert warn" style="margin-bottom:14px">\$\{ic\("info"\)\}<div>بند اعتماد: [^<]*<\/div><\/div>/, ""],
];
let gjs = `const QUALITY = ${JSON.stringify({ gates: [], meta: {} })};\nconst LOGO = ${JSON.stringify(GLOGO)}, LOGO_MARK = ${JSON.stringify(GLOGO)};\n${js}`;
for (const [re, to] of swaps) {
  const before = gjs;
  gjs = gjs.replace(re, to);
  if (before === gjs) throw new Error("white-label: لم يُطابق " + re);
}
const left = gjs.match(/البرق|Barq/g);
if (left) throw new Error("white-label: بقي اسم البرق " + left.length + " مرة");
const ghtml = html
  .replace(/\/\*[^]*?\*\//g, (m) => (/البرق/.test(m) ? "" : m)) // تعليقات CSS تذكر هوية البرق
  .replace(/<title>[^<]*<\/title>/, `<title>${PRODUCT} — منصة إدارة التأجير (نسخة عرض)</title>`)
  .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${PRODUCT}: منصة سحابية عربية لشركات ومستودعات التأجير — العقود والتسليم والمرتجع والعهد والفواتير والتحصيل والمستودعات والفوترة الإلكترونية.">`)
  .replace(/<meta name="application-name" content="[^"]*">/, `<meta name="application-name" content="${PRODUCT}">`)
  .replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${PRODUCT} — منصة إدارة التأجير">`)
  .replace(/<link rel="icon" type="image\/jpeg" href="[^"]*">/, `<link rel="icon" type="image/svg+xml" href="${GLOGO}">`)
  .replace(/<script>\nconst QUALITY[\s\S]*?\n\/\* ── التشغيل ── \*\//, () => `<script>\n${gjs}\n/* ── التشغيل ── */`);
const BARQ_ESC = "\\u0633\\u0642\\u0627\\u0644\\u0627\\u062A \\u0627\\u0644\\u0628\\u0631\\u0642"; // «سقالات البرق» داخل مكتبة PDF المصغّرة
let ghtml2 = ghtml.split(BARQ_ESC).join(PRODUCT);
/* هوية ألف تيك (دليل الهوية v1.0): الحبر #0B151A والسماوي #0891B2 بدل ألوان البرق (البني والأصفر) */
const ALEF = { "#2b2727": "#0B151A", "#4a4343": "#212A2F", "#feb808": "#0891B2", "#e0a100": "#087E9B", "#f5c400": "#0891B2", "#fcd34d": "#5AB5CB", "#fff4d4": "#F3FAFB", "#f6e2b5": "#C1E4EC", "#d9d3cb": "#D9DBDC", "#857c72": "#858A8D", "#f6f3ee": "#F8F8F8", "#2b2210": "#0B151A", "rgba(30,27,27,.92)": "rgba(11,21,26,.92)" };
for (const [a, b] of Object.entries(ALEF)) ghtml2 = ghtml2.split(a).join(b).split(a.toUpperCase()).join(b);
const ALEF_CSS = `.brand .s{color:#5AB5CB}.demo-banner{background:#F3FAFB;color:#095163;border-bottom-color:#C1E4EC}.demo-banner button{border-color:#97D1DF;color:#095163}.demo-banner .skin-pick button.on{background:#096981;border-color:#096981;color:#fff}:root[data-theme="dark"] .demo-banner{border-color:#212A2F}`;
ghtml2 = ghtml2.replace("</style>", ALEF_CSS + "</style>");
if (/البرق|Barq|logo\.jpg|u0628\\u0631\\u0642/.test(ghtml2)) throw new Error("white-label: بقي اسم البرق في الصفحة");
writeFileSync("uhda-demo.html", ghtml2);
console.log("uhda-demo.html", (ghtml2.length / 1024).toFixed(0) + " KB");
