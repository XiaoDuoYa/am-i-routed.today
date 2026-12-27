// Rasterize our own SVG illustrations and local fonts once at build time.
// No browser, external renderer, upload or user-supplied image is used at request time.
import { chromium } from "playwright-core";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { deflateSync } from "node:zlib";
const browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  const page = await browser.newPage();
  const read = (f) => readFileSync("public/" + f, "utf8");
  await page.setContent("<style>" + read("style.css") + "</style>");
  const sources = ["astra", "luna", "sky"].map(
    (id) =>
      "data:image/svg+xml;base64," +
      Buffer.from(read(id + ".svg")).toString("base64"),
  );
  const output = await page.evaluate(async (sources) => {
    const [star, moon, mask] = await Promise.all(
      sources.map(async (src) => {
        const i = new Image();
        i.src = src;
        await i.decode();
        return i;
      }),
    );
    await Promise.all([
      document.fonts.load("800 48px Baloo"),
      document.fonts.load("400 80px Happy", "疑似降智"),
    ]);
    const c = document.createElement("canvas");
    c.width = 1200;
    c.height = 630;
    const g = c.getContext("2d", { willReadFrequently: true });
    const ink = "#28221d",
      paper = "#fff6df";
    const colors = [
      ink,
      paper,
      "#ffda56",
      "#e98744",
      "#a899fe",
      "#37325b",
      "#5a498c",
      "#afa1ff",
      "#92edc4",
      "#ffafba",
      "#fffefa",
      "#e6dcff",
      "#ff9775",
      "#fff0a6",
      "#388f76",
      "#283e44",
      "#7764bf",
      "#45b68e",
      "#91dbff",
      "#eadfc6",
      "#62584a",
      "#acc9c0",
      "#6b645a",
      "#92897b",
      "#b4ac99",
      "#dad1bc",
      "#514c46",
      "#54537b",
      "#b69844",
      "#5d5130",
      "#6fa48b",
      "#b67d8c",
    ].map((h) =>
      h
        .slice(1)
        .match(/../g)
        .map((x) => parseInt(x, 16)),
    );
    function raster(w, h) {
      const d = g.getImageData(0, 0, w, h).data,
        cache = new Map();
      const rows = [];
      for (let y = 0; y < h; y++) {
        let line = String.fromCharCode(0);
        for (let x = 0; x < w; x++) {
          const i = 4 * (y * w + x),
            r = d[i],
            b = d[i + 2],
            v = d[i + 1],
            key = r * 65536 + v * 256 + b;
          if (!cache.has(key)) {
            let best = 1e10,
              idx = 0;
            colors.forEach(([R, V, B], j) => {
              const dist = (r - R) ** 2 + (v - V) ** 2 + (b - B) ** 2;
              if (dist < best) {
                best = dist;
                idx = j;
              }
            });
            cache.set(key, idx);
          }
          line += String.fromCharCode(cache.get(key));
        }
        rows.push(line);
      }
      return btoa(rows.join(""));
    }
    function text(str, x, y, sz, max = 650, font = "800 SIZEpx Baloo, Arial") {
      g.fillStyle = ink;
      g.font = font.replace("SIZE", sz);
      g.fillText(str, x, y, max);
    }
    function box(x, y, w, h, r, color, border = 0) {
      g.beginPath();
      g.roundRect(x, y, w, h, r);
      g.fillStyle = color;
      g.fill();
      if (border) {
        g.lineWidth = border;
        g.strokeStyle = ink;
        g.stroke();
      }
    }
    const templates = {};
    for (const zh of [true, false])
      for (let index = 0; index < 4; index++) {
        const mode = index === 3 ? 0 : index;
        const title =
          index === 3
            ? zh
              ? "暂未发现降智"
              : "No routing seen yet"
            : (zh
                ? ["看着没降智！", "疑似降智！", "还得再等等"]
                : [
                    "No routing detected",
                    "Possibly routed!",
                    "Too early to tell.",
                  ])[mode];
        const joke =
          index === 3
            ? zh
              ? "你那边呢？"
              : "What about yours?"
            : (zh
                ? ["摘了也是我。", "我就替个班……", "还在查……"]
                : [
                    "Still me. Nice try.",
                    "Just covering a shift…",
                    "Still checking…",
                  ])[mode];
        box(0, 0, 1200, 630, 0, paper);
        for (let x = 14; x < 1200; x += 24)
          for (let y = 14; y < 630; y += 24)
            if (x > 690 || y < 109 || y > 520) box(x, y, 3, 3, 1, "#eadfc6");
        text("Am I Routed Today?", 52, 85, 48);
        g.save();
        g.translate(49, 212);
        g.rotate(-0.035);
        const width = zh ? title.length * 88 + 35 : 600;
        box(5, 7, width, 140, 17, ink);
        box(0, 0, width, 140, 17, ["#92edc4", "#ffafba", "#ffdf86"][mode], 4);
        text(
          title,
          18,
          103,
          zh ? 90 : mode === 0 ? 65 : 77,
          width - 33,
          zh ? "400 SIZEpx Happy, sans-serif" : "800 SIZEpx Baloo",
        );
        g.restore();
        text("@xiaoduoya_", 54, 577, 35);
        g.drawImage(mode === 0 ? star : moon, 620, 126, 570, 503);
        g.save();
        if (mode !== 2) {
          g.translate(744, 569);
          g.rotate(-0.37);
          g.scale(0.66, 0.66);
          g.translate(-810, -549);
        }
        g.drawImage(mask, 620, 126, 570, 503);
        g.restore();
        g.save();
        g.translate(782, 64);
        g.rotate(-0.055);
        box(0, 0, 327, 74, 36, mode === 1 ? "#e6dcff" : "#fffefa", 4);
        g.textAlign = "center";
        text(joke, 164, 49, 31, 297);
        g.restore();
        g.strokeStyle = ink;
        g.lineWidth = 16;
        g.strokeRect(0, 0, c.width, c.height);
        templates[(zh ? "zh" : "en") + index] = raster(1200, 630);
      }
    const chars = Array.from(
      new Set(
        "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.,-% :·/社区检测指纹匹配率次过去小时演示数据用户自报条样本较少家族",
      ),
    );
    const glyphs = {};
    for (const size of [22, 30]) {
      g.fillStyle = paper;
      g.fillRect(0, 0, 1200, 200);
      g.font = "bold " + size + "px Arial, sans-serif";
      g.fillStyle = ink;
      const widths = [];
      chars.forEach((ch, i) => {
        g.fillText(ch, (i % 30) * 40, Math.floor(i / 30) * 46 + 34);
        widths.push(Math.ceil(g.measureText(ch).width));
      });
      glyphs[size] = {
        widths,
        data: raster(1200, Math.ceil(chars.length / 30) * 46),
      };
    }
    return { colors: colors.flat(), templates, glyphs, chars };
  }, sources);
  const zip = (x) =>
    deflateSync(Buffer.from(x, "base64"), { level: 9 }).toString("base64");
  for (const key of Object.keys(output.templates))
    output.templates[key] = zip(output.templates[key]);
  for (const glyph of Object.values(output.glyphs))
    glyph.data = zip(glyph.data);
  mkdirSync("dist", { recursive: true });
  writeFileSync("dist/art.json", JSON.stringify(output));
} finally {
  await browser.close();
}
