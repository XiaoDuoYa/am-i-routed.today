const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search),
  demo = params.has("demo"),
  hour = 3600000;
const targets = [
  "gpt-6.3-astra",
  "gpt-6.2-astra",
  "gpt-6.2-sol",
  "gpt-6-luna",
  "gpt-5.6-luna",
];
let target = targets.includes(params.get("target"))
  ? params.get("target")
  : targets[0];
let zh =
  localStorage.lang === "zh" ||
  (!localStorage.lang && navigator.language.startsWith("zh"));
let unmasked = false,
  demoDrift = false;
function verdict(s) {
  if (s.n < 20) return t("Too early to tell.", "还得再等等");
  return s.match >= 90
    ? t("No sign of it!", "没看出换模！")
    : t("Possible switch!", "疑似换模！");
}
function punchline(good) {
  return good
    ? t("Still me. Nice try.", "摘了也是我。")
    : t("Just covering a shift…", "我就替个班……");
}
let hours = 24,
  data,
  page,
  serial = 0,
  failed = false;
const t = (en, cn) => (zh ? cn : en);
const name = (id) =>
  id
    .replace("gpt-", "GPT-")
    .replace(/-([a-z])/g, (_, s) => " " + s.toUpperCase());
const fmt = (n) => n.toLocaleString("en-US"),
  pct = (v) => (v == null ? "—" : v.toFixed(1) + "%");
const date = (ms) => {
  const d = new Date(ms);
  const pad = (v) => String(v).padStart(2, "0");
  return (
    pad(d.getMonth() + 1) +
    "-" +
    pad(d.getDate()) +
    " " +
    pad(d.getHours()) +
    ":" +
    pad(d.getMinutes())
  );
};
const colors = ["#66d7b1", "#ff9db0", "#ffd259", "#9ad6ff"];
function sample() {
  const now = Math.floor(Date.now() / 900000) * 900000,
    rows = [],
    resets = [];
  for (const [i, h] of [8, 49, 119].entries())
    resets.push({ id: "demo" + i, time: now - h * hour });
  for (let i = 768; i >= 1; i--) {
    const bucket = now - (i * hour) / 4,
      n = 98 + Math.round(Math.sin(i / 14) * 17) + (i % 11);
    const spike = resets.reduce(
      (sum, r) =>
        sum +
        (bucket >= r.time ? Math.exp((r.time - bucket) / (hour * 1.25)) : 0),
      0,
    );
    const m = Math.round(
      n *
        ((demoDrift ? 0.315 : 0.022) +
          0.011 * Math.sin(i * 0.91) +
          0.012 * Math.cos(i * 0.51) +
          0.013 * Math.sin(i * 0.16) ** 2 +
          0.19 * spike +
          0.007 * targets.indexOf(target)),
    );
    const [a, b, c] = targets.filter((x) => x !== target).reverse();
    for (const [prediction, count] of [
      [target, n - m],
      [a, Math.round(m * 0.6)],
      [b, Math.floor(m * 0.3)],
      [c, m - Math.round(m * 0.6) - Math.floor(m * 0.3)],
    ])
      if (count) rows.push({ bucket, prediction, n: count });
  }
  return { now, rows, resets };
}
function stats(start, end) {
  const counts = {};
  let n = 0;
  for (const r of data.rows)
    if (r.bucket >= start && r.bucket < end) {
      counts[r.prediction] = (counts[r.prediction] || 0) + r.n;
      n += r.n;
    }
  const match = n ? ((counts[target] || 0) / n) * 100 : null;
  return { counts, n, match, miss: n ? 100 - match : null };
}
function chart(start, end) {
  const bins = hours === 6 ? 24 : hours === 24 ? 48 : 56,
    w = (end - start) / bins;
  const points = Array.from({ length: bins }, (_, i) =>
    stats(start + w * i, start + w * (i + 1)),
  );
  const W = Math.round($(".plot").clientWidth),
    L = 36,
    R = W - 10,
    B = 154;
  const cap = Math.min(
    100,
    Math.max(
      10,
      Math.ceil(Math.max(...points.map((p) => p.miss || 0)) / 10) * 10,
    ),
  );
  const x = (i) => L + ((R - L) * (i + 0.5)) / bins,
    y = (v) => B - ((B - 9) * v) / cap;
  let body =
    '<defs><linearGradient id="fade" x2="0" y2="1"><stop stop-color="#66d7b1" stop-opacity=".52"/><stop offset="1" stop-color="#66d7b1" stop-opacity=".05"/></linearGradient></defs>';
  for (let i = 0; i <= 4; i++) {
    const v = (i * cap) / 4,
      Y = y(v);
    body += `<text x="0" y="${Y + 4}">${v}%</text><path stroke="#ddd9e5" stroke-dasharray="4 4" d="M${L} ${Y}H${R}"/>`;
  }
  const labels = W < 420 ? 3 : 6;
  for (let i = 0; i <= labels; i++) {
    const time = date(start + ((end - start) * i) / labels);
    body += `<text y="178" text-anchor="${i === 0 ? "start" : i === labels ? "end" : "middle"}" x="${L + ((R - L) * i) / labels}">${hours === 168 ? time.slice(0, 5) : time.slice(-5)}</text>`;
  }
  for (let i = 0; i < bins;) {
    if (!points[i].n) {
      i++;
      continue;
    }
    const first = i;
    let line = "M" + x(i) + " " + y(points[i].miss);
    while (i + 1 < bins && points[i + 1].n) {
      i++;
      line += " L" + x(i) + " " + y(points[i].miss);
    }
    body += `<path d="${line}V${B}H${x(first)}Z" fill="url(#fade)"/><path d="${line}" stroke="#237867" stroke-linejoin="round" stroke-width="3" fill="none"/><circle cx="${x(i)}" cy="${y(points[i].miss)}" r="4" fill="#237867" stroke="white"/>`;
    i++;
  }
  for (const r of data.resets.filter((r) => r.time >= start && r.time < end)) {
    const X = L + ((R - L) * (r.time - start)) / (end - start);
    body += `<path d="M${X} 13V${B}" stroke="#ed8439" stroke-width="2" stroke-dasharray="4 4"/><rect x="${X - 6}" y="4" width="12" height="12" transform="rotate(45 ${X} 10)" fill="#ffa65b" stroke="#28221d"/>`;
  }
  const plot = $(".plot");
  plot.innerHTML = `<svg role="img" aria-label="${t("Mismatch rate", "不匹配率")}">${body}</svg><output hidden></output>`;
  plot.onpointermove = (e) => {
    const idx = Math.max(
      0,
      Math.min(
        bins - 1,
        Math.floor(
          ((e.clientX - plot.getBoundingClientRect().left - L) / (R - L)) *
            bins,
        ),
      ),
    );
    const out = $("output");
    out.hidden = false;
    out.style.left = Math.min(W - 75, Math.max(75, x(idx))) + "px";
    out.textContent = date(start + idx * w) + " · " + pct(points[idx].miss);
  };
  plot.onpointerleave = () => ($("output").hidden = true);
}
function events() {
  return (
    '<section><div class="line"><h2><i>↻</i>' +
    t("Reset watch", "重置观察") +
    '</h2><a class="link" href="https://codex-resets.com">Codex Resets ↗</a></div><div class="sub">' +
    t(
      "Mismatch rates one hour before and after each announcement · local time",
      "对比公告前后各一小时的不匹配率 · 本地时间",
    ) +
    "</div>" +
    (data.resets
      .filter((r) => r.time >= data.now - 8 * 86400000 + hour)
      .slice(0, page === "resets" ? 12 : 2)
      .map((r) => {
        const time = Math.floor(r.time / 900000) * 900000;
        const a = stats(time - hour, time),
          b = stats(time + 900000, time + 900000 + hour);
        const before = a.n >= 20 ? a.miss : null,
          after = b.n >= 20 && time + 900000 + hour <= data.now ? b.miss : null;
        const diff = before != null && after != null ? after - before : null;
        return `<div class="event"><div><small>${t("Announcement", "公告时间")}</small><b>${date(r.time)}</b></div><div><small>${t("Before", "重置前")} · n=${a.n}</small>${pct(before)}</div><div><small>${t("After", "重置后")} · n=${b.n}</small>${pct(after)}</div><strong><small>${t("Change", "变化")}</small>${diff == null ? "—" : (diff > 0 ? "+" : "") + diff.toFixed(1) + " pp"}</strong>${demo ? "<small>DEMO</small>" : '<a class="link" href="' + r.url + '">X ↗</a>'}</div>`;
      })
      .join("") || t("No cached announcements.", "暂无公告缓存。")) +
    "</section>"
  );
}
function overview() {
  const end = data.now,
    start = end - hours * hour,
    s = stats(start, end);
  const ok = s.n >= 20,
    good = ok && s.match >= 90;
  const title = verdict(s);
  const windowLabel =
    hours === 168 ? t("7 days", "7 天") : hours + t(" hours", " 小时");
  const reset = data.resets[0];
  const ago = reset ? Math.max(0, Math.floor((end - reset.time) / hour)) : null;
  const mismatches = s.n - (s.counts[target] || 0);
  const groups = Object.entries(s.counts).sort((a, b) => b[1] - a[1]);
  const list = groups.slice(0, 3);
  if (groups.length > 3)
    list.push([
      t("Other", "其他"),
      groups.slice(3).reduce((n, g) => n + g[1], 0),
    ]);
  const empty =
    '<div class="empty">' +
    t("No automatic checks in this window.", "该时段暂无自动检测。") +
    "</div>";
  return `<div class="hero ${!ok ? "low" : good ? "" : "high"}">
<button class="actor" aria-pressed="${unmasked}" aria-label="${t("Astra and Luna mask joke", "Astra 和 Luna 面具彩蛋")}">
<img src="${good ? "astra.svg" : "luna.svg"}" alt=""><img class="sky" src="sky.svg" alt="">
<span class="psst"></span></button>
<div class="kicker">${t("Are " + name(target) + " users being rerouted?", "大家选的 " + name(target) + " 被换掉了吗？")}</div>
<h1><span>${title}</span></h1>
<p>${ok ? t(`In the last ${windowLabel}, <b>${pct(s.match)}</b> of community checks<br>matched the expected fingerprint.`, `过去 ${windowLabel}，社区指纹匹配率为 <b>${pct(s.match)}</b>。`) : t("We need 20 community checks to call it.", "攒够 20 次社区检测，再来下结论。")}</p>
<button class="outline" id="share">${ok ? t("Share this ↗", "分享这一刻 ↗") : t("See a demo ↗", "看看演示 ↗")}</button>
</div>
<div class="figures">
<div><span>${t("Community checks", "社区检测")}</span><b>${fmt(s.n)} <em>${t("checks", "次")}</em></b></div>
<div><span>${t("Unmatched fingerprints", "指纹不匹配")}</span><b>${fmt(mismatches)} <em>${t("checks", "次")}</em></b></div>
<a href="#resets"><span>${t("Last reset announcement", "最近一次重置公告")} ↗</span><b>${ago == null ? "—" : ago === 0 ? t("Just now", "刚刚") : ago + " <em>" + t(ago === 1 ? "hour ago" : "hours ago", "小时前") + "</em>"}</b></a>
</div>
<div class="line heading"><h2>${t("How’s everyone doing?", "大伙儿最近怎么样？")}</h2><div class="segments">${[6, 24, 168].map((h) => `<button class="${h === hours ? "active" : ""}" data-h="${h}">${h === 168 ? "7D" : h + "H"}</button>`).join("")}</div></div>
 <div class="grid"><section><h2>${t("Mismatch rate", "不匹配率")}</h2>
 <div class="big">${pct(s.miss)}<small>${t("period average", "时段平均")}</small></div><div class="plot">${s.n ? "" : empty}</div>
 <div class="row legend"><span><b style="color:#237867">━</b>${t("Fingerprint mismatch", "指纹不匹配")}</span><span><b style="color:#ed8439">◆</b>${t("Reset announcement", "重置公告")}</span></div></section>
 <section><h2><i>◫</i>${t("Fingerprint mix", "指纹分布")}</h2><div class="sub">${t("Top matches across", "共")} ${fmt(s.n)} ${t("checks", "次检测的首位匹配")}</div>
 ${list.map(([id, n], i) => `<div class="line model"><span><span class="dot" style="background:${colors[i]}"></span>${name(id)}</span><strong>${pct((n / s.n) * 100)}</strong></div><div class="bar"><div style="background:${colors[i]};width:${(n / s.n) * 100}%"></div></div>`).join("") || empty}
 <div class="divider"><a class="link" href="#method">${t("How fingerprints work →", "了解指纹识别 →")}</a></div></section></div>${events()}`;
}
function method() {
  return `<section class="page"><h1>${t("How it works", "检测原理")}</h1><h3>01 / Dubias</h3><p>${t("A separate Codex agent answers an integer challenge. Dubias ranks its output against a fixed reference bank. A mismatch means another fingerprint ranked first. It cannot identify the backend, measure intelligence or verify the parent thread.", "独立的 Codex 子代理回答整数挑战，Dubias 将其与固定参考库对比。其他指纹排名第一即为不匹配。这无法证明后端身份、量化智力或验证主会话。")}</p><a href="https://github.com/Ikaleio/dubias">Dubias ↗</a> · ${data.version || "DEMO"}
 <h3>02 / ${t("Sampling", "采样")}</h3><p>${t("Only opt-in startup and post-compaction checks count. Each installation contributes at most one first result per target per 15 minutes. We exclude manual checks, retries and unranked samples. These self-selected, unauthenticated reports can be biased or spoofed. Stable means at least 90% matched across 20 or more checks, a display rule only.", "仅纳入自愿上报的新会话和压缩后检测。每个安装端、每个目标模型每 15 分钟只计首条排名结果。手动检测、复测、无排名样本均排除。自选样本存在偏差，未经认证的上报也可能被伪造。至少 20 条且匹配率达 90% 时标记稳定，仅作为展示规则。")}</p>
 <h3>03 / ${t("Reset timing", "重置时间")}</h3><p>${t("We skip the 15-minute interval containing the announcement and compare four full intervals on either side, requiring 20 reports per side. Announcement times may differ from account resets. Association does not establish cause.", "跳过公告所在的 15 分钟，前后各取四个完整区间，每侧至少 20 条。公告时间可能与账户到账不同，相关性不代表因果。")}</p><p>${t("Reports include a rotating installation tag, target, top match, trigger and bank version. Reports older than nine days are cleaned up on the next refresh. No prompts, code or numbers are sent to this site.", "上报包含轮换安装标识、目标、首位指纹、触发类型与库版本。刷新时清理九天前的记录。本站不接收对话、代码或数字序列。")}</p></section>`;
}
function render() {
  page = location.hash.slice(1) || "overview";
  document.documentElement.lang = zh ? "zh-CN" : "en";
  $("#lang").textContent = zh ? "EN" : "中文";
  $(".intro").innerHTML = t(
    "Does <strong>Codex</strong> feel less capable today? See if others are getting routed to a different model.",
    "感觉 <strong>Codex</strong> 降智了？看看大家是不是也被换了模型。",
  );
  $("#install").textContent = t("✧  Check my Codex", "✧  测测我的 Codex");
  $("nav").innerHTML = ["overview", "resets", "method"]
    .map(
      (v, i) =>
        `<a href="#${v}" class="${page === v ? "active" : ""}">${[t("Today", "今日"), t("Reset log", "重置记录"), t("How it works", "怎么测的")][i]}</a>`,
    )
    .join("");
  $(".filter")?.remove();
  $(".strip").insertAdjacentHTML(
    "beforeend",
    `<div class="filter"><div class="tools"><select aria-label="Model">${targets.map((v) => `<option value="${v}" ${v === target ? "selected" : ""}>${name(v)}</option>`).join("")}</select></div><div class="tools">${demo ? `<button id="flip" type="button">${demoDrift ? t("Show normal", "看正常版") : t("Show drift", "看降智版")}</button>` : ""}<a href="${demo ? "?" : "?demo"}" class="mono demo">${demo ? t("DEMO DATA ×", "演示数据 ×") : t("Try demo ↗", "查看演示 ↗")}</a></div></div>`,
  );
  $("main").innerHTML = failed
    ? t(
        "Status unavailable. Retrying in one minute.",
        "数据暂不可用，一分钟后重试。",
      )
    : page === "method"
      ? method()
      : page === "resets"
        ? events()
        : overview();
  $("footer").innerHTML =
    t(
      "Community fingerprints do not prove model identity.",
      "社区指纹无法证明模型身份。",
    ) +
    '<span>Powered by <a href="https://github.com/Ikaleio/dubias">Dubias</a> · Data from <a href="https://codex-resets.com">Codex Resets</a></span>';
  $("footer").insertAdjacentHTML(
    "afterbegin",
    `<time>${t("As of", "统计截至")} ${date(data.now)}</time>`,
  );
  if ($("#flip"))
    $("#flip").onclick = () => {
      demoDrift = !demoDrift;
      unmasked = false;
      refresh();
    };
  $("select").onchange = (e) => {
    target = e.target.value;
    $("main").textContent = t("Loading…", "正在加载…");
    refresh();
  };
  document.querySelectorAll("[data-h]").forEach(
    (b) =>
      (b.onclick = () => {
        hours = Number(b.dataset.h);
        render();
      }),
  );
  if ($(".plot")) {
    const end = data.now,
      s = stats(end - hours * hour, end);
    if (s.n) chart(end - hours * hour, end);
    const actor = $(".actor");
    function reveal() {
      actor.setAttribute("aria-pressed", String(unmasked));
      $(".psst").textContent =
        s.n < 20
          ? t("Still checking…", "还在查……")
          : unmasked
            ? punchline(s.match >= 90)
            : s.match >= 90
              ? t("Go on, check!", "不信？揭开看")
              : t("Don’t pull!", "别拽我面具！");
      actor.title = t(
        "Just a joke. The numbers stay the same.",
        "纯属彩蛋，检测数据不会变化。",
      );
    }
    actor.disabled = s.n < 20;
    if (actor.disabled) unmasked = false;
    actor.onclick = () => {
      unmasked = !unmasked;
      reveal();
    };
    reveal();
    $("#share").onclick = () =>
      s.n >= 20 ? share(s) : (location.search = "?demo");
  }
}
function modal(html) {
  $("article").innerHTML = html;
  $("dialog").showModal();
}
$("#close").onclick = () => $("dialog").close();
$("#install").onclick = () => {
  const prompt = t(
    `Check this Codex conversation against ${target} with one manual Dubias fingerprint probe. Use the Air MCP challenge and scoring tools if available (reason manual). Otherwise use lmfpd-sdk@0.4.0 in a temporary directory with lifecycle scripts disabled. Generate one challenge with generateChallenges(1), then use loadDetector and analyze locally. Select the integers yourself in this conversation, never with code or a separate model. Use tools only to obtain the challenge and score the answer. Do not modify my project, enable telemetry or upload the answer. Report the expected model, top match and whether they agree. An inconclusive or failed probe must be reported as such. A ranking cannot prove model identity or intelligence. If blocked, stop and explain.`,
    `请用 Dubias 手动检测一次当前 Codex 对话的模型指纹，目标是 ${target}。优先用 Air MCP 的 air_challenge（reason 选 manual）和 air_score。没有 MCP 时，在临时目录使用 lmfpd-sdk@0.4.0，禁用安装脚本。用 generateChallenges(1) 取题，再用 loadDetector 和 analyze 在本地评分。请当前对话的模型亲自选整数，不要用程序生成，也不要另开模型代答。工具只负责出题和评分。不要改我的项目、开启遥测或上传答案。直接告诉我目标模型、最像哪个模型、是否匹配。无法判断就说样本不足，执行失败请说明原因，不要猜。指纹排名不能证明模型身份或智力水平。`,
  );
  modal(
    `<h2>${t("Check my Codex", "测测我的 Codex")}</h2><p>${t("Paste this prompt into the Codex chat you want to check.", "复制这段提示词，粘贴到你想测的 Codex 对话里。")}</p><textarea readonly aria-label="${t("Prompt", "提示词")}"></textarea><button class="dark" id="copy">${t("Copy prompt", "复制提示词")}</button><p class="sub">${t("Uses Codex quota. Without Air MCP the test may download Dubias and its reference data. Manual checks stay out of community statistics.", "检测会消耗 Codex 额度。未安装 Air MCP 时可能需要下载 Dubias 和指纹库。手动检测不计入社区统计。")}</p>`,
  );
  $("textarea").value = prompt;
  $("#copy").onclick = async (e) => {
    const b = e.target;
    try {
      await navigator.clipboard.writeText(prompt);
      b.textContent = t("Copied!", "已复制，去 Codex 粘贴吧");
    } catch {
      $("textarea").focus();
      $("textarea").select();
      b.textContent = t("Selected. Copy manually.", "已全选，请手动复制");
    }
  };
};
async function share(s) {
  const good = s.match >= 90,
    title = verdict(s),
    line = punchline(good),
    model = name(target),
    timestamp = data.now,
    period = hours;
  const [face, mask] = $(".actor").querySelectorAll("img");
  modal(
    `<h2>${t("Share the verdict", "分享这一刻")}</h2><canvas width="1200" height="630"></canvas><a class="dark" download="am-i-routed.png">${t("Download PNG ↓", "保存图片 ↓")}</a>`,
  );
  const c = $("canvas"),
    g = c.getContext("2d"),
    link = $("article a");
  await Promise.allSettled([
    face.decode(),
    mask.decode(),
    document.fonts.load("400 88px Happy", title),
    document.fonts.ready,
  ]);
  const ink = "#28221d";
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
  function print(
    str,
    x,
    y,
    size,
    max = 650,
    font = "800 SIZEpx Baloo, Arial",
    color = ink,
  ) {
    g.fillStyle = color;
    g.font = font.replace("SIZE", size);
    g.fillText(str, x, y, max);
  }
  box(0, 0, 1200, 630, 0, "#fff6df");
  for (let x = 14; x < 1200; x += 24)
    for (let y = 14; y < 630; y += 24) box(x, y, 3, 3, 1, "#eadfc6");
  print("Am I Routed Today?", 52, 85, 48);
  if (demo) print(t("DEMO", "演示数据"), 532, 76, 22, 124);
  print(model + "  ·  " + t("Community check", "社区检测"), 56, 166, 32);
  g.save();
  g.translate(49, 212);
  g.rotate(-0.035);
  const w = zh ? title.length * 88 + 20 : 590;
  box(5, 7, w, 140, 17, ink);
  box(0, 0, w, 140, 17, good ? "#92edc4" : "#ffafba", 4);
  print(
    title,
    18,
    103,
    90,
    w - 33,
    zh ? "400 SIZEpx Happy, sans-serif" : "800 SIZEpx Baloo",
  );
  g.restore();
  print(
    t("Fingerprint match ", "指纹匹配率 ") +
      pct(s.match) +
      "   ·   " +
      fmt(s.n) +
      t(" checks", " 次检测"),
    55,
    432,
    32,
  );
  print(
    t("Last ", "过去 ") +
      period +
      t("h", " 小时") +
      "   /   " +
      new Date(timestamp).toISOString().slice(0, 16).replace("T", " ") +
      " UTC",
    56,
    482,
    23,
    590,
    "600 SIZEpx monospace",
    "#62584a",
  );
  print(
    location.protocol === "https:" ? location.hostname : "Am I Routed Today?",
    55,
    578,
    33,
  );
  if (face.naturalWidth) g.drawImage(face, 620, 126, 570, 503);
  if (mask.naturalWidth) {
    g.save();
    g.translate(744, 569);
    g.rotate(-0.37);
    g.scale(0.66, 0.66);
    g.translate(-810, -549);
    g.drawImage(mask, 620, 126, 570, 503);
    g.restore();
  }
  g.save();
  g.translate(782, 64);
  g.rotate(-0.055);
  box(0, 0, 327, 74, 36, good ? "#fffefa" : "#e7ddff", 4);
  g.textAlign = "center";
  print(line, 164, 49, 31, 297);
  g.restore();
  g.strokeStyle = ink;
  g.lineWidth = 16;
  g.strokeRect(0, 0, c.width, c.height);
  link.href = c.toDataURL();
}
async function refresh() {
  const id = ++serial;
  try {
    const next = demo
      ? sample()
      : await (await fetch("/api/status?target=" + target)).json();
    if (id !== serial) return;
    if (!next.rows) throw Error();
    data = next;
    failed = false;
  } catch {
    if (id !== serial) return;
    failed = true;
    data = { now: Date.now() };
  }
  render();
}
$("#lang").onclick = () => {
  zh = !zh;
  localStorage.lang = zh ? "zh" : "en";
  render();
};
window.onhashchange = () => {
  if (data) render();
};
let timer;
window.onresize = () => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (data && !$("dialog").open) render();
  }, 150);
};
refresh();
setInterval(refresh, 60000);
