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
