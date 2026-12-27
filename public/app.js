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
let unmasked = false;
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
        (0.022 +
          0.011 * Math.sin(i * 0.91) +
          0.012 * Math.cos(i * 0.51) +
          0.013 * Math.sin(i * 0.16) ** 2 +
          0.19 * spike +
          0.018 * targets.indexOf(target)),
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
  const title = !ok
    ? t("Too early to tell.", "还得再等等")
    : good
      ? t("Probably not!", "看起来没有！")
      : t("Something’s off.", "好像不太对劲");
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
<img src="luna.svg" alt=""><img class="sky" src="sky.svg" alt="">
<span class="psst"></span></button>
<div class="kicker">${t("Are other " + name(target) + " users getting routed too?", "大家的 " + name(target) + " 也被偷偷换掉了吗？")}</div>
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
 <h3>03 / ${t("Reset timing", "重置时间")}</h3><p>${t("We skip the 15-minute interval containing the announcement and compare four full intervals on either side, requiring 20 reports per side. Announcement times may differ from account resets. Association does not establish cause.", "跳过公告所在的 15 分钟，前后各取四个完整区间，每侧至少 20 条。公告时间可能与账户到账不同，相关性不代表因果。")}</p><p>${t("Reports include a rotating installation tag, target, top match, trigger and bank version. Raw reports expire after about nine days. No prompts, code or numbers are sent to this site.", "上报包含轮换安装标识、目标、首位指纹、触发类型与库版本。约九天后删除记录。本站不接收对话、代码或数字序列。")}</p></section>`;
}
function render() {
  page = location.hash.slice(1) || "overview";
  document.documentElement.lang = zh ? "zh-CN" : "en";
  $("#lang").textContent = zh ? "EN" : "中文";
  $(".intro").innerHTML = t(
    "Is it just you? Check what other <strong>Codex</strong> users are seeing.",
    "是我多心了，还是大家的 <strong>Codex</strong> 都变笨了？",
  );
  $("#install").textContent = t("↓  Check my Codex", "↓  测测我的 Codex");
  $("nav").innerHTML = ["overview", "resets", "method"]
    .map(
      (v, i) =>
        `<a href="#${v}" class="${page === v ? "active" : ""}">${[t("Today", "今日"), t("Reset log", "重置记录"), t("How it works", "怎么测的")][i]}</a>`,
    )
    .join("");
  $(".filter")?.remove();
  $(".strip").insertAdjacentHTML(
    "beforeend",
    `<div class="filter"><div class="tools"><select aria-label="Model">${targets.map((v) => `<option value="${v}" ${v === target ? "selected" : ""}>${name(v)}</option>`).join("")}</select></div><div class="tools"><a href="${demo ? "?" : "?demo"}" class="mono demo">${demo ? t("DEMO DATA ×", "演示数据 ×") : t("Try demo ↗", "查看演示 ↗")}</a></div></div>`,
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
      $(".psst").textContent = unmasked
        ? t("Oops, Luna!", "露馅了！")
        : t("Psst… unmask me", "嘘，揭开看看");
      actor.title = t(
        "Just a joke. The numbers stay the same.",
        "纯属彩蛋，检测数据不会变化。",
      );
    }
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
  modal(`<h2>${t("Install for Codex", "安装到 Codex")}</h2><p>${t("Requires repository access and Node.js 24+. Run locally from a trusted checkout.", "需要仓库访问权限和 Node.js 24+。在可信的本地仓库内运行。")}</p><pre>git clone https://github.com/XiaoDuoYa/am-i-routed.today.git
cd am-i-routed.today
npm ci --ignore-scripts
node air.js setup ${target}</pre><button class="dark" id="copy">${t("Copy commands", "复制命令")}</button><p>${t("Follow the printed setup steps. Automatic checks use your Codex quota. Telemetry is off by default.", "按终端提示配置。自动检测会消耗 Codex 额度。遥测默认关闭。")}</p>`);
  $("#copy").onclick = async (e) => {
    const b = e.target;
    try {
      await navigator.clipboard.writeText($("pre").innerText);
      b.textContent = t("Copied!", "已复制");
    } catch {
      b.textContent = t("Select and copy above", "请手动复制上方命令");
    }
  };
};
function share(s) {
  modal(
    `<h2>${t("Community snapshot", "社区快照")}</h2><canvas width="1080" height="570"></canvas><a class="link" download="am-i-routed.png">${t("Download PNG ↓", "下载 PNG ↓")}</a>`,
  );
  const c = $("canvas"),
    g = c.getContext("2d");
  g.fillStyle = "#fff2ce";
  g.fillRect(0, 0, c.width, c.height);
  const sky = $(".sky");
  const moon = $(".actor img");
  if (moon.complete && moon.naturalWidth) g.drawImage(moon, 650, 206, 410, 362);
  if (sky.complete && sky.naturalWidth) {
    g.save();
    if (unmasked) {
      g.translate(720, 530);
      g.rotate(-0.38);
      g.scale(0.64, 0.64);
      g.translate(-760, -520);
    }
    g.drawImage(sky, 650, 206, 410, 362);
    g.restore();
  }
  g.fillStyle = "#28221d";
  function print(text, size, y) {
    g.font = "800 " + size + "px Baloo, Arial";
    g.fillText(text, 58, y, y === 415 ? 610 : 950);
  }
  print("Am I Routed Today?" + (demo ? "   /   DEMO DATA" : ""), 44, 90);
  print(pct(s.match), 126, 260);
  print(name(target) + " · " + t("fingerprint match", "指纹匹配率"), 42, 333);
  print(
    fmt(s.n) +
      " checks   /   " +
      hours +
      "h   /   " +
      new Date(data.now).toISOString().slice(0, 16) +
      " UTC",
    26,
    415,
  );
  print("am-i-routed.today", 31, 520);
  g.strokeStyle = "#28221d";
  g.lineWidth = 16;
  g.strokeRect(0, 0, c.width, c.height);
  $("article a").href = c.toDataURL();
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
