// ضغط ملف Excel (xlsx = ملفات XML داخل zip) بدون إنترنت
import { zipSync, strToU8 } from "fflate";

window.fflate = { zipSync, strToU8 };
