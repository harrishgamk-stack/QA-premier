import { copyFile, mkdir, readdir } from "node:fs/promises";
const root = "public/vendor/tesseract-7";
await mkdir(root + "/core", { recursive: true });
await mkdir(root + "/lang", { recursive: true });
await copyFile(
  "node_modules/tesseract.js/dist/worker.min.js",
  root + "/worker.min.js",
);
await copyFile("node_modules/tesseract.js/LICENSE.md", root + "/LICENSE.md");
for (const file of await readdir("node_modules/tesseract.js-core"))
  if (/\.wasm(?:\.js)?$/.test(file) || file === "LICENSE")
    await copyFile(
      "node_modules/tesseract.js-core/" + file,
      root + "/core/" + file,
    );
await copyFile(
  "node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
  root + "/lang/eng.traineddata.gz",
);
