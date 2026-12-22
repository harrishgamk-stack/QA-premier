import { copyFile, mkdir } from "node:fs/promises";
import './prepare-ocr-worker.mjs';
const folder="public/vendor/pdfjs-6.5.438";
await mkdir(folder,{recursive:true});
await copyFile("node_modules/pdfjs-dist/build/pdf.worker.min.mjs",`${folder}/pdf.worker.min.mjs`);
await copyFile("node_modules/pdfjs-dist/LICENSE",`${folder}/LICENSE`);
