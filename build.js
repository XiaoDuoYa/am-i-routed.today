import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { bank, models } from "./detector.js";
const assets = {};
for (const file of [
  "index.html",
  "style.css",
  "app.js",
  "shared.js",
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
const rev = createHash("sha256")
  .update(JSON.stringify(assets))
  .digest("hex")
  .slice(0, 12);
assets["/app.js"][1] = assets["/app.js"][1].replace(
  "./shared.js",
  "./shared.js?v=" + rev,
);
assets["/"][1] = assets["/"][1]
  .replace('src="app.js"', 'src="app.js?v=' + rev + '"')
  .replace('href="style.css"', 'href="style.css?v=' + rev + '"');
mkdirSync("dist", { recursive: true });
writeFileSync(
  "dist/worker.js",
  readFileSync("public/shared.js", "utf8").replaceAll("export ", "") +
    "\n" +
    readFileSync("cards.js", "utf8")
      .replace('href="/style.css"', 'href="/style.css?v=' + rev + '"')
      .replace(/^import .*?;?\n/, "")
      .replaceAll("export ", "") +
    "\n" +
    readFileSync("worker.js", "utf8").replace(
      "/* AIR_DATA */",
      () =>
        "const art=" +
        readFileSync("dist/art.json", "utf8") +
        ", assets=" +
        JSON.stringify(assets) +
        ", models=" +
        JSON.stringify(models) +
        ", version=" +
        JSON.stringify(bank.built_at) +
        ";",
    ),
);
