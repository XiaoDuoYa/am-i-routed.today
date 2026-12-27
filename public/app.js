import {
  targets,
  sampleData,
  shareInfo,
  series,
  sameSeries,
} from "./shared.js";
const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search),
  demo = params.has("demo"),
  hour = 3600000;
let target = targets.includes(params.get("target"))
  ? params.get("target")
  : targets[0];
let zh = params.has("lang")
  ? params.get("lang") === "zh"
  : localStorage.lang === "zh" ||
    (!localStorage.lang && navigator.language.startsWith("zh"));
let unmasked = false,
  demoDrift = params.has("drift");
function headline(s) {
  return shareInfo(
    location.origin,
    zh ? "zh" : "en",
    target,
    hours,
    data.now,
    demo ? (demoDrift ? "demo-drift" : "demo") : "live",
    s.n,
    s.match,
    (data.reports || []).filter(
      (r) => r.bucket > data.now - hours * hour && r.bucket <= data.now,
    ).length,
  );
}
function punchline(good) {
  return good
    ? t("Still me. Nice try.", "摘了也是我。")
    : t("Just covering a shift…", "我就替个班……");
}
let hours = [6, 24, 168].includes(Number(params.get("hours")))
    ? Number(params.get("hours"))
    : 24,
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
function stats(start, end) {
  const counts = {};
  let n = 0;
  for (const r of data.rows)
    if (r.bucket >= start && r.bucket < end) {
      counts[r.prediction] = (counts[r.prediction] || 0) + r.n;
      n += r.n;
    }
  const families = {};
  let matched = 0;
  for (const [id, count] of Object.entries(counts)) {
    const key = series(id);
    families[key] = (families[key] || 0) + count;
    if (sameSeries(target, id)) matched += count;
  }
  const match = n ? (matched / n) * 100 : null;
  return { counts, families, matched, n, match, miss: n ? 100 - match : null };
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
  plot.innerHTML = `<svg role="img" aria-label="${t("Family mismatch rate", "跨家族比例")}">${body}</svg><output hidden></output>`;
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
      "Family mismatch rates one hour before and after each announcement · local time",
      "对比公告前后各一小时的跨家族比例 · 本地时间",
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
  const info = headline(s),
    ok = info.state !== 2,
    good = ok && (info.self || s.match >= 90),
    title = info.title;
  const windowLabel =
    hours === 168 ? t("7 days", "7 天") : hours + t(" hours", " 小时");
  const reset = data.resets[0];
  const ago = reset ? Math.max(0, Math.floor((end - reset.time) / hour)) : null;
  const manual = (data.manual || []).filter(
    (r) => r.bucket >= start && r.bucket <= end,
  );
  const submissions = manual.reduce((sum, r) => sum + r.n, 0);
  const hits = manual.reduce((sum, r) => sum + r.hits, 0);
  const mismatches = s.n - s.matched;
  const groups = Object.entries(s.families).sort((a, b) => b[1] - a[1]);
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
<div class="hero-copy"><div class="kicker">${t("Are " + name(target) + " users being rerouted?", "大家的 " + name(target) + " 今天降智了吗？")}</div>
<h1><span>${title}</span></h1>
<p>${info.small ? info.summary : ok ? t(`In the last ${windowLabel}, <b>${pct(s.match)}</b> of community checks matched the target family.`, `过去 ${windowLabel}，家族匹配率为 <b>${pct(s.match)}</b>。`) : t("Waiting for the first check.", "等第一条检测结果。")}</p>
<button class="outline" id="share">${t("Share this ↗", "分享这一刻 ↗")}</button></div>
</div>
<div class="figures">
<div><span>${t("Automatic checks", "自动检测")}</span><b>${fmt(s.n)} <em>${t("checks", "次")}</em></b></div>
<div><span>${t("Other families", "跨家族")}</span><b>${fmt(mismatches)} <em>${t("checks", "次")}</em></b></div>
<a href="#resets"><span>${t("Last reset announcement", "最近一次重置公告")} ↗</span><b>${ago == null ? "—" : ago === 0 ? t("Just now", "刚刚") : ago + " <em>" + t(ago === 1 ? "hour ago" : "hours ago", "小时前") + "</em>"}</b></a>
</div>
${demo ? "" : `<div class="manual-line"><div><strong>${t("Manual checks", "手动检测")} · ${fmt(submissions)}</strong> ${submissions ? t(fmt(hits) + " matched", fmt(hits) + " 次匹配") : ""}<small>${t("Opt-in only. Counted separately from the automatic verdict.", "仅统计自愿分享的手测，不影响上方自动检测结论。")}</small></div><button id="contribute">${t("Join in ↗", "参与检测 ↗")}</button></div>`}
<div class="line heading"><h2>${t("How’s everyone doing?", "大伙儿最近怎么样？")}</h2><div class="segments">${[6, 24, 168].map((h) => `<button class="${h === hours ? "active" : ""}" data-h="${h}">${h === 168 ? "7D" : h + "H"}</button>`).join("")}</div></div>
 <div class="grid"><section><h2>${t("Family mismatch rate", "跨家族比例")}</h2>
 <div class="big">${pct(s.miss)}<small>${t("period average", "时段平均")}</small></div><div class="plot">${s.n ? "" : empty}</div>
 <div class="row legend"><span><b style="color:#237867">━</b>${t("Family mismatch", "跨家族")}</span><span><b style="color:#ed8439">◆</b>${t("Reset announcement", "重置公告")}</span></div></section>
 <section><h2><i>◫</i>${t("Model families", "家族分布")}</h2><div class="sub">${t("Top matches across", "共")} ${fmt(s.n)} ${t("checks", "次检测的首位匹配")}</div>
 ${list.map(([id, n], i) => `<div class="line model"><span><span class="dot" style="background:${colors[i]}"></span>${name(id).replace(/^./, (c) => c.toUpperCase())}</span><strong>${pct((n / s.n) * 100)}</strong></div><div class="bar"><div style="background:${colors[i]};width:${(n / s.n) * 100}%"></div></div>`).join("") || empty}
 <div class="divider"><a class="link" href="#method">${t("How fingerprints work →", "了解指纹识别 →")}</a></div></section></div>${events()}`;
}
function method() {
  const statsForVersion = stats(data.now - hours * hour, data.now);
  const exact = statsForVersion.counts[target] || 0;
  const total = statsForVersion.n;
  return `<section class="page"><h1>${t("How it works", "检测原理")}</h1><h3>${t("Exact version match", "精确版本匹配率")} · ${name(target)}</h3><p>${hours}h · <b>${pct(total ? (exact / total) * 100 : null)}</b> (${exact}/${total}) ${t("Automatic checks only. This does not affect the verdict.", "仅统计自动检测，不影响首页判定。")}</p><h3>01 / Dubias</h3><p>${t("The current chat or a Codex subagent answers an integer challenge. Dubias ranks its output against a fixed reference bank. All Astra versions match Astra. Updated clients collect two more replies for a different family and jointly rank all three. Confidence applies to the top version within the reference bank. It cannot identify the backend, measure intelligence or verify the parent thread.", "当前对话或 Codex 子代理回答整数挑战，Dubias 将其与固定参考库对比。Astra 各版本均算同家族匹配。新版客户端首次跨家族时追加两次，三份答案联合评分，只计最终结果一次。置信度仅对应参考库内首位版本。这无法证明后端身份、量化智力或验证主会话。")}</p><a href="https://github.com/Ikaleio/dubias">Dubias ↗</a> · ${data.version || "DEMO"}
 <h3>02 / ${t("Sampling", "采样")}</h3><p>${t("Only opt-in startup and post-compaction checks count. Each installation contributes at most one first result per target per 15 minutes. Opt-in manual checks appear in a separate tally. Retries and unranked checks are excluded. These self-selected, unauthenticated reports can be biased or spoofed. One automatic check is enough to show a result. Under 20 is a small sample. Without automatic checks, self-reports of no routing may light up Astra but never affect match rates.", "仅纳入自愿上报的新会话和压缩后检测。每个安装端、每个目标模型每 15 分钟只计首条排名结果。自愿分享的手动检测单独计数。复测和无排名样本不计入。自选样本存在偏差，未经认证的上报也可能被伪造。自动检测满 1 条即展示，匹配率达到 90% 点亮 Astra，少于 20 条标记样本较少。暂无自动检测时，用户自报未降智可点亮 Astra，不计入指纹匹配率。")}</p>
 <h3>03 / ${t("Reset timing", "重置时间")}</h3><p>${t("We skip the 15-minute interval containing the announcement and compare four full intervals on either side, requiring 20 reports per side. Announcement times may differ from account resets. Association does not establish cause.", "跳过公告所在的 15 分钟，前后各取四个完整区间，每侧至少 20 条。公告时间可能与账户到账不同，相关性不代表因果。")}</p><p>${t("Reports include a rotating installation tag, target, top match, trigger and bank version. Reports older than nine days are cleaned up on the next refresh. No prompts, code or numbers are sent to this site.", "上报包含轮换安装标识、目标、首位指纹、触发类型与库版本。刷新时清理九天前的记录。本站不接收对话、代码或数字序列。")}</p></section>`;
}
function render() {
  page = location.hash.slice(1) || "overview";
  document.documentElement.lang = zh ? "zh-CN" : "en";
  $("#lang").textContent = zh ? "EN" : "中文";
  $(".intro").innerHTML = t(
    "Is <strong>Codex</strong> routing you to a different model? Compare notes with the community.",
    "是我多心了，还是大家的 <strong>Codex</strong> 都降智了？",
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
    `<div class="filter"><div class="tools"><select aria-label="Model">${targets.map((v) => `<option value="${v}" ${v === target ? "selected" : ""}>${name(v)}</option>`).join("")}</select></div><div class="tools">${demo ? `<button id="flip" type="button">${demoDrift ? t("Show normal", "看没降智版") : t("Show routing", "看降智版")}</button>` : ""}<a href="${demo ? "?" : "?demo"}" class="mono demo">${demo ? t("DEMO DATA ×", "演示数据 ×") : t("Try demo ↗", "查看演示 ↗")}</a></div></div>`,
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
    if ($("#contribute"))
      $("#contribute").onclick = () => $("#install").click();
    const actor = $(".actor"),
      result = headline(s);
    function reveal() {
      actor.setAttribute("aria-pressed", String(unmasked));
      $(".psst").textContent =
        result.state === 2
          ? t("Still checking…", "还在查……")
          : unmasked
            ? punchline(result.state !== 1)
            : result.state !== 1
              ? t("Go on, check!", "不信？揭开看")
              : t("Don’t pull!", "别拽我面具！");
      actor.title = t(
        "Just a joke. The numbers stay the same.",
        "纯属彩蛋，检测数据不会变化。",
      );
    }
    actor.disabled = result.state === 2;
    if (actor.disabled) unmasked = false;
    actor.onclick = () => {
      unmasked = !unmasked;
      reveal();
    };
    reveal();
    $("#share").onclick = () => share(s);
  }
}
function modal(html) {
  $("article").innerHTML = html;
  $("dialog").showModal();
}
$("#close").onclick = () => $("dialog").close();
$("#install").onclick = () => {
  const model = target,
    origin = location.origin;
  modal(`<h2>${t("Check my Codex", "测测我的 Codex")}</h2>
 <div class="modes"><button id="auto">${t("Monitor", "常驻监测")}</button><button id="once">${t("Just once", "只测这一次")}</button></div>
 <p id="scope"></p>
 <div class="quick"><button id="opt"></button><button id="local">${t("Copy · Local only", "复制 · 仅本地")}</button></div>
 <div id="feedback" role="status"></div>
 <details id="more"><summary>${t("More options", "更多选项")}</summary>
 <label id="advanced"><input id="hook-mode" type="checkbox"> ${t("Use SessionStart hooks (requires review)", "改用 SessionStart Hook（需审核）")}</label>
 <p id="info"></p>
 <p>${t("Shared summaries include target, top match, trigger, bank version and a daily tag. No chats or code. Checks use quota. Cross-family results require three replies.", "社区只接收目标模型、首位指纹、触发方式、库版本和每日轮换标识。检测消耗 Codex 额度，跨家族时共测三次。")}</p>
 <details id="help"><summary>${t("Already installed?", "已经安装过？")}</summary><p>${t("To switch from hooks, paste the new monitoring prompt once. To troubleshoot, send this to the installation chat:", "从旧版 Hook 切换，重新复制常驻提示词发给 Codex 即可。若没有触发，把下面这句话发回安装对话。")}</p><blockquote id="rescue">${t("Use my existing Am I Routed installation to check this chat locally now. Check whether automatic monitoring has actually run. If pending, check my Codex version and settings and give me just the next click. No reinstall, uploads or automatic trust.", "用已安装的 Am I Routed 在本地测一下当前对话，再查常驻监测有没有实际触发。若未触发，检查我的 Codex 版本和配置，只告诉我下一步点哪里。不要重装、上传或替我信任。")}</blockquote><button id="help-copy">${t("Copy help prompt", "复制排查提示词")}</button></details>
 <details id="preview" hidden><summary>${t("Preview prompt", "查看提示词")}</summary><textarea readonly aria-label="${t("Prompt", "提示词")}"></textarea></details>
 <a href="/air-client.tgz" download>${t("Download client · Node 24+ and npm", "下载检测包 · 需 Node 24+ 和 npm")} ↓</a></details>`);
  let auto = true;
  function update(allow = null) {
    const hook = auto && $("#hook-mode").checked;
    $("#advanced").hidden = !auto;
    $("#once").setAttribute("aria-pressed", String(!auto));
    $("#auto").setAttribute("aria-pressed", String(auto));
    $("#help").hidden = !auto;
    $("#preview").hidden = allow === null;
    $("#feedback").textContent = t(
      "Paste into Codex. Chats and code stay private.",
      "复制后发给 Codex，不上传对话和代码。",
    );
    $("#scope").textContent = hook
      ? t(
          "Check now, then review the hook in Settings.",
          "先测一次，再到设置里审核 Hook。",
        )
      : auto
        ? t(
            "Check now and try again in new chats and after compaction.",
            "先测一次，新对话和压缩后再尝试检测。",
          )
        : t(
            "Check this chat without installing a monitor.",
            "只测当前对话，不安装常驻插件。",
          );
    $("#opt").textContent = auto
      ? t("Copy · Auto-share", "复制 · 自动上报社区")
      : t("Copy · Share once", "复制 · 仅上报这次");
    $("#info").textContent = auto
      ? t(
          "Installs MCP with " +
            (hook ? "a reviewed hook" : "global AGENTS.md rules") +
            ". First check stays local. Sharing sends future automatic results until disabled.",
          "安装 MCP 和" +
            (hook ? "需审核的钩子" : "全局 AGENTS.md 规则") +
            "。首测仅本地，选择上报后会持续分享自动检测摘要，可随时关闭。",
        )
      : t("Sharing applies only to this check.", "仅分享本次检测摘要。");
    if (allow === null) {
      $("textarea").value = "";
      return;
    }
    const intro = t(
      `Use the Am I Routed client to check ${model}. Download ${origin}/air-client.tgz, verify against ${origin}/air-client.sha256 and inspect the package. Use Node 24+ in a ${auto ? "dedicated persistent user directory" : "fresh temporary directory"} outside my project. Install locked production dependencies with npm ci, omitting dev packages and disabling lifecycle scripts. Stop and explain any failure. `,
      `请用 Am I Routed 检测 ${model}。从 ${origin}/air-client.tgz 下载检测包，对照 ${origin}/air-client.sha256 校验并检查内容。使用 Node 24+，在项目外的${auto ? "独立持久目录" : "全新临时目录"}解压，用 npm ci 按锁文件只安装生产依赖，禁用安装脚本。失败就说明原因，不要猜结果。
`,
    );
    const manual = t(
      `Use air.js challenge with target ${model}, then personally select the integers in this conversation without using code or another model to generate them. Pass just the numbers on stdin to air.js score. ${allow ? "I consent to sending this one manual summary only. Give score the extra arguments --share-once " + origin + "." : "Use score without arguments. No telemetry."} No persistent setup. Report ranking, top model and telemetry status. This is a fingerprint, not proof of identity.`,
      `用 air.js 的 challenge 子命令对目标 ${model} 取题。请当前对话模型亲自选整数，不用代码生成，不开子代理。把纯数字答案通过标准输入交给 air.js 的 score 子命令。${allow ? "我同意仅上报这次手测摘要，请给 score 追加参数 --share-once " + origin + "。" : "score 不加任何参数，不上报。"}不要安装常驻服务。告诉我匹配情况、最像哪个模型、上报状态，指纹不代表身份实锤。`,
    );
    const setup =
      "node air.js setup " +
      model +
      (hook ? " --hook" : " --agents") +
      " --telemetry " +
      (allow ? origin : "off");
    const firstCheck = t(
      `First run node air.js challenge ${model}. Select the integers yourself in this chat without generators or delegation. Pass only those numbers on stdin to node air.js score without flags. This initial check stays local. `,
      `先运行 node air.js challenge ${model}，由当前模型亲自选整数，不用代码生成，不开子代理。将纯数字答案通过标准输入交给 node air.js score，不加参数，首测只在本地进行。`,
    );
    const monitor = !hook
      ? t(
          `Set up persistent monitoring. I authorize adding the marked Air rules to my active global Codex instructions (AGENTS.md or active AGENTS.override.md) and registering Air MCP. ${allow ? "I consent to sharing future ranked automatic summaries with this site until disabled." : "Keep results local and disable telemetry."} Check for an existing Air installation first. Run ${setup} and verify the reported settings. Register the printed MCP command once or update the existing Am I Routed registration. If migrating, back up and remove only matching old Air SessionStart commands pointing to the previous installation. Never change unrelated entries or trust settings. Do not add hooks. Verify the active rules, MCP tools and telemetry. No manual or retry uploads. Reply briefly with first result, setup and sharing status, and suggest starting a new chat. Automatic checks are best effort. Never claim an automatic run without evidence.`,
          `请安装常驻监测。我授权在 Codex 当前生效的全局 AGENTS.md（有生效的 AGENTS.override.md 则用它）写入带标记的 Air 规则并注册 Air MCP。${allow ? "我同意将今后有排名的自动检测摘要持续上传到本站，直到关闭。" : "仅本地检测，关闭自动上报。"}先识别旧安装，再执行「${setup}」，核对输出。按输出注册 MCP，若已注册 Am I Routed 则更新，避免重复。若从旧版迁移，备份后只移除确认指向旧安装的 Air SessionStart 命令，保留其他配置和信任设置。不添加 Hook。核验实际生效的全局规则、MCP 工具和上报状态，不上传手测或复测。简短回复首测结果、安装和上报状态，提示新开对话即可。自动检测可能漏触发，未实际运行不要说已触发。`,
        )
      : t(
          `Install persistent Am I Routed monitoring. ${allow ? "I consent to automatically sharing ranked summaries on new sessions and after compactions until I turn reporting off." : "Keep results local and disable reporting."} Run \`${setup}\` and check the printed telemetry setting before registering Air MCP. Merge only the printed SessionStart hook into my Codex settings. Preserve other settings, avoid duplicates and do not bypass hook review. Verify registration. Never upload manual checks or retries. Reply in three short lines: first result (fingerprint only), monitoring and sharing status, next click. Pending review is not active. On desktop use Settings → Hooks or Review hooks, verify only the installed Air SessionStart command, then open a new chat. Never give desktop users CLI slash commands.`,
          `请安装 Am I Routed 常驻监测。${allow ? "我同意持续向社区自动上传新会话和上下文压缩后有排名的检测摘要，直到我关闭上报。" : "仅本地检测，关闭自动上报。"}请执行「${setup}」，核对输出中的遥测设置，再按输出注册 Air MCP 并合并 SessionStart 钩子。保留其他配置，不重复添加，不跳过信任审核。核对注册。不要上传手测和复测结果。只回三行：首测结果（仅指纹参考）、常驻和上报状态、下一步点哪里。未审核不要说已启用。桌面版指引到「设置 → Hooks」或「审核钩子」，仅核对并信任刚安装的 Air SessionStart 后开新对话。不要让桌面用户输入斜杠命令或贴终端教程。`,
        );
    const repeat = t(
      " If score returns next, personally answer next.task with fresh integers and repeat score with identical flags until final (up to three total). Do not restart challenge. Use the final ranking only. All Astra versions match. Report confidence only if returned, for the top reference version.",
      " 若 score 返回 next，亲自独立回答 next.task，用相同参数再次执行 score，直到最终结果（共最多三次）。不要重新取题。以最终家族判定为准，Astra 各版本均算没降智。仅在返回置信度时说明它对应参考库首位版本。",
    );
    $("textarea").value =
      intro + (auto ? firstCheck + repeat + monitor : manual + repeat);
  }
  function selectMode(next) {
    if (auto === next) return;
    auto = next;
    $("#hook-mode").checked = false;
    $("#more").open = false;
    $("#help").open = false;
    $("#preview").open = false;
    update();
  }
  $("#once").onclick = () => selectMode(false);
  $("#auto").onclick = () => selectMode(true);
  $("#hook-mode").onchange = () => {
    $("#preview").open = false;
    update();
  };

  update();
  $("#help-copy").onclick = async (event) => {
    const el = $("#rescue");
    try {
      await navigator.clipboard.writeText(el.textContent);
      event.target.textContent = t("Copied!", "已复制，发回原对话");
    } catch {
      const range = document.createRange();
      range.selectNodeContents(el);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
      event.target.textContent = t("Copy selected text", "请复制已选文字");
    }
  };
  $("#opt").onclick = () => copyPrompt(true);
  $("#local").onclick = () => copyPrompt(false);
  async function copyPrompt(allow) {
    update(allow);
    const content = $("textarea").value;
    try {
      await navigator.clipboard.writeText(content);
      if ($("textarea").value === content)
        $("#feedback").textContent = t(
          "Copied! Paste into Codex.",
          "已复制，去 Codex 粘贴吧！",
        );
    } catch {
      $("#more").open = $("#preview").open = true;
      $("textarea").focus();
      $("textarea").select();
      $("#feedback").textContent = t(
        "Selected. Copy manually.",
        "已选中提示词，请手动复制。",
      );
    }
  }
};
function share(s) {
  const info = headline(s);
  modal(`<h2>${t("Share the verdict", "分享这一刻")}</h2>
 <img class="result-image" src="${info.url}.png" alt="${info.title}">
 <div class="post-actions"><a class="dark" href="${info.post}" target="_blank" rel="noopener noreferrer">${t("Share on 𝕏", "分享到 𝕏")} ↗</a>
 <a class="dark tibo" href="${info.tag}" target="_blank" rel="noopener noreferrer">𝕏 + @Tibo 😂</a></div>
 <div class="post-links"><a href="${info.url}.png" download="am-i-routed.png">${t("Save PNG ↓", "保存图片 ↓")}</a>
 <button id="copy-image">${t("Copy image", "复制图片")}</button>
 <button id="copy-link">${t("Copy link", "复制链接")}</button></div>
 <p class="sub">${t("Review before posting. The second button mentions @thsottiaux.", "发布前可编辑文案。第二个按钮会提及 @thsottiaux。")}</p>`);
  $("#copy-image").onclick = async (e) => {
    const b = e.currentTarget;
    try {
      const blob = fetch(info.url + ".png").then((r) => {
        if (!r.ok || r.headers.get("content-type") !== "image/png")
          throw Error("No PNG");
        return r.blob();
      });
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": blob }),
      ]);
      b.textContent = t("Paste into X", "已复制，粘贴到 X");
    } catch {
      b.textContent = t("Use Save PNG", "请点保存图片");
    }
  };
  $("#copy-link").onclick = async (e) => {
    const btn = e.currentTarget;
    try {
      await navigator.clipboard.writeText(info.url);
      btn.textContent = t("Copied!", "已复制！");
    } catch {
      btn.outerHTML =
        '<input aria-label="URL" readonly value="' + info.url + '">';
      $(".post-links input").select();
    }
  };
}
async function refresh() {
  const id = ++serial;
  try {
    const next = demo
      ? sampleData(target, demoDrift, Math.floor(Date.now() / 900000) * 900000)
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
