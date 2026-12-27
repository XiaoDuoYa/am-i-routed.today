import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { bank, models } from "./detector.js";
const assets = {};
for (const file of [
  "index.html",
  "style.css",
  "app.js",
  "robot.svg",
  "sky.svg",
  "astra.svg",
  "luna.svg",
]) {
  const type = {
    html: "text/html",
    css: "text/css",
    js: "text/javascript",
    svg: "image/svg+xml",
  }[file.split(".").pop()];
  assets[file === "index.html" ? "/" : "/" + file] = [
    type,
    readFileSync("public/" + file, "utf8"),
  ];
}
mkdirSync("dist", { recursive: true });
writeFileSync(
  "dist/worker.js",
  readFileSync("worker.js", "utf8").replace(
    "/* AIR_DATA */",
    () =>
      "const assets=" +
      JSON.stringify(assets) +
      ", models=" +
      JSON.stringify(models) +
      ", version=" +
      JSON.stringify(bank.built_at) +
      ";",
  ),
);
