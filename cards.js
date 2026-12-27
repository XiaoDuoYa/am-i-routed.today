import { targets, sampleData, shareInfo, sameSeries } from "./public/shared.js";
const utf = new TextEncoder();
function join(...pieces) {
  const a = new Uint8Array(pieces.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of pieces) {
    a.set(p, i);
    i += p.length;
  }
  return a;
}
const int = (n) => Uint8Array.of(n >>> 24, n >>> 16, n >>> 8, n);
const table = Array.from({ length: 256 }, (_, c) => {
  for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function chunk(type, bytes) {
  const data = join(utf.encode(type), bytes);
  let crc = -1;
  for (let i = 0; i < data.length; i++)
    crc = table[(crc ^ data[i]) & 255] ^ (crc >>> 8);
  return join(int(bytes.length), data, int(~crc));
}
async function transform(bytes, stream) {
  return new Uint8Array(
    await new Response(
      new Response(bytes).body.pipeThrough(stream),
    ).arrayBuffer(),
  );
}
function unpack(str) {
  const raw = atob(str);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return transform(bytes, new DecompressionStream("deflate"));
}
// Indexed PNG: overlay only validated model, aggregate statistics and timestamp.
export async function png(art, info) {
  const { lang, state, model, count, hours, rate, stamp, mode } = info,
    zh = lang === "zh";
  const [data, large, small] = await Promise.all(
    [art.templates[lang + state], art.glyphs[30].data, art.glyphs[22].data].map(
      unpack,
    ),
  );
  function line(text, x, y, size) {
    const source = size === 30 ? large : small;
    for (const ch of text) {
      const idx = art.chars.indexOf(ch);
      if (idx === -1) continue;
      const width = art.glyphs[size].widths[idx];
      for (let i = 0; i < 45; i++) {
        const start =
          (Math.floor(idx / 30) * 46 + i) * 1201 + (idx % 30) * 40 + 1;
        data.set(
          source.subarray(start, start + width),
          (y - 34 + i) * 1201 + x + 1,
        );
      }
      x += width;
    }
  }
  if (mode !== "live") line(zh ? "演示数据" : "DEMO", 529, 74, 22);
  if (info.small) line(zh ? "样本较少" : "Small sample", 508, 74, 22);
  line(model + (zh ? "  ·  社区检测" : "  ·  Community check"), 55, 165, 30);
  line(
    info.self
      ? zh
        ? info.reports + " 条用户自报"
        : info.reports + (info.reports === 1 ? " user report" : " user reports")
      : (info.familyMode
          ? zh
            ? "家族匹配率 "
            : "Family match "
          : zh
            ? "指纹匹配率 "
            : "Match ") +
          (rate === "—" ? "-" : rate) +
          "   ·   " +
          count +
          (zh ? " 次检测" : " checks"),
    55,
    430,
    30,
  );
  line(
    (zh ? "过去 " + hours + " 小时" : "Last " + hours + "h") +
      "   /   " +
      new Date(stamp).toISOString().slice(0, 16).replace("T", " ") +
      " UTC",
    55,
    481,
    22,
  );
  // Expand the compact template into an opaque, 2:1 RGB image.
  const width = 1260,
    stride = 1 + width * 3;
  const rgb = new Uint8Array(630 * stride);
  const palette = art.colors;
  for (let y = 0; y < 630; y++) {
    let i = y * stride + 1;
    for (let x = 0; x < width; x++) {
      const src =
        x < 10 ? x : x >= 1250 ? x - 60 : Math.max(10, Math.min(1189, x - 30));
      const index = data[y * 1201 + 1 + src];
      const c = index * 3;
      rgb[i++] = palette[c];
      rgb[i++] = palette[c + 1];
      rgb[i++] = palette[c + 2];
    }
  }
  const z = await transform(rgb, new CompressionStream("deflate"));
  return join(
    Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
    chunk("IHDR", join(int(width), int(630), Uint8Array.of(8, 2, 0, 0, 0))),
    chunk("IDAT", z),
    chunk("IEND", []),
  );
}
const escapeHtml = (s) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
export function meta(info) {
  const { url, summary, lead } = info;
  return Object.entries({
    "twitter:card": "summary_large_image",
    "twitter:site": "@xiaoduoya_",
    "twitter:title": lead,
    "twitter:description": summary,
    "twitter:image": url + ".png",
    "twitter:image:src": url + ".png",
    "twitter:image:alt": lead + " " + summary,
    "og:type": "website",
    "og:url": url,
    "og:title": lead,
    "og:description": summary,
    "og:image": url + ".png",
    "og:image:secure_url": url + ".png",
    "og:image:type": "image/png",
    "og:image:width": "1260",
    "og:image:height": "630",
    "og:image:alt": lead + " " + summary,
  })
    .map(
      ([k, v]) =>
        `<meta ${k.startsWith("og:") ? "property" : "name"}="${k}" content="${escapeHtml(v)}">`,
    )
    .join("\n");
}
function snapshotPage(info) {
  const { url, lead, summary, post, tag, lang, target, hours } = info,
    zh = lang === "zh";
  return `<!doctype html><html lang="${lang}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${lead} · Am I Routed Today?</title>
 ${meta(info)}
 <link rel="stylesheet" href="/style.css"><link rel="icon" href="/robot.svg"></head>
 <body><main class="snapshot"><div class="line"><a class="brand" href="/"><img src="/robot.svg" alt="">Am I Routed <span>Today?</span></a><div class="actions"><a href="https://x.com/xiaoduoya_" aria-label="@xiaoduoya_">𝕏</a></div></div>
 <img class="result-image" src="${url}.png" alt="${lead}">
 <h1>${lead}</h1><p>${summary} ${zh ? "社区指纹统计无法证明后端模型身份。" : "Community checks cannot verify model identity."}</p>
 <p class="sub">${new Date(info.stamp).toISOString().slice(0, 16).replace("T", " ")} UTC</p>
 <div class="post-actions"><a class="dark" target="_blank" rel="noopener noreferrer" href="${escapeHtml(post)}">${zh ? "分享到 𝕏" : "Share on 𝕏"} ↗</a><a class="dark tibo" target="_blank" rel="noopener noreferrer" href="${escapeHtml(tag)}">𝕏 + @Tibo 😂</a></div>
 <div class="post-links"><a href="/?target=${target}&amp;hours=${hours}">${zh ? "看最新结果" : "See live results"} →</a><a download="am-i-routed.png" href="${url}.png">${zh ? "保存图片" : "Save PNG"} ↓</a></div></main></body></html>`;
}
export async function cardRoute(url, getStats, art) {
  const m = url.pathname.match(
    /^\/s\/(?:v[345]\/)?(en|zh)\/([a-z0-9.-]+)\/(6|24|168)\/(\d{13})\/(live|demo|demo-drift)(\.png)?$/,
  );
  const miss = () => new Response("Snapshot unavailable", { status: 404 });
  if (!m || !targets.includes(m[2])) return miss();
  const [, lang, target, h, stamp, mode, image] = m,
    at = Number(stamp),
    period = Number(h);
  if (at % 900000 || at > Date.now() + 60000) return miss();
  const familyMode = url.pathname.startsWith("/s/v5/");
  let stats;
  if (mode === "live") stats = await getStats(target, period, at, familyMode);
  else {
    const { rows } = sampleData(target, mode === "demo-drift", at);
    stats = { n: 0, hits: 0 };
    for (const row of rows)
      if (row.bucket >= at - period * 3600000) {
        stats.n += row.n;
        if (
          familyMode
            ? sameSeries(target, row.prediction)
            : row.prediction === target
        )
          stats.hits += row.n;
      }
  }
  if (!stats) return miss();
  const info = shareInfo(
    url.origin,
    lang,
    target,
    period,
    at,
    mode,
    stats.n,
    stats.n ? (stats.hits / stats.n) * 100 : null,
    stats.reports || 0,
    !familyMode && !url.pathname.startsWith("/s/v4/"),
    familyMode,
  );
  return new Response(image ? await png(art, info) : snapshotPage(info), {
    headers: {
      "content-type": image ? "image/png" : "text/html; charset=utf-8",
      "cache-control": image
        ? "public, max-age=86400, immutable"
        : "public, max-age=0, s-maxage=300, must-revalidate",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy":
        "default-src 'self'; font-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    },
  });
}

export const snapshotInsert =
  "INSERT OR IGNORE INTO snapshots SELECT ?,?,?,count(*),coalesce(sum(prediction=target),0) FROM events WHERE target=? AND bucket>=? AND bucket<?";
export const snapshotRead =
  "SELECT n,hits,(SELECT count(*) FROM self_reports r WHERE r.target=snapshots.target AND r.unrouted=1 AND r.bucket<=snapshots.stamp AND r.bucket>snapshots.stamp-snapshots.hours*3600000) reports FROM snapshots WHERE target=? AND hours=? AND stamp=?";
export async function rootMeta(url, getStats, now) {
  const target = targets.includes(url.searchParams.get("target"))
    ? url.searchParams.get("target")
    : targets[0];
  const h = Number(url.searchParams.get("hours")),
    hours = [6, 24, 168].includes(h) ? h : 24;
  const lang = url.searchParams.get("lang") === "zh" ? "zh" : "en";
  const mode = url.searchParams.has("demo")
    ? url.searchParams.has("drift")
      ? "demo-drift"
      : "demo"
    : "live";
  const path = "/s/v5/" + [lang, target, hours, now, mode].join("/");
  const html = await (
    await cardRoute(new URL(path, url), getStats, null)
  ).text();
  return html
    .split("\n")
    .filter((x) => x.trim().startsWith("<meta "))
    .join("\n");
}

export const seriesSQL =
  "(prediction=target OR (prediction GLOB 'gpt-[0-9]*-*' AND target GLOB 'gpt-[0-9]*-*' AND substr(prediction,5+instr(substr(prediction,5),'-'))=substr(target,5+instr(substr(target,5),'-'))))";
export const familyInsert = snapshotInsert
  .replace("snapshots", "family_snapshots")
  .replace("prediction=target", seriesSQL);
export const familyRead = snapshotRead.replaceAll(
  "snapshots",
  "family_snapshots",
);
