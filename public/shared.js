export const targets = [
  "gpt-6.3-astra",
  "gpt-6.2-astra",
  "gpt-6.2-sol",
  "gpt-6-luna",
  "gpt-5.6-luna",
];
export function sampleData(target, demoDrift, now) {
  const hour = 3600000,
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
export function shareInfo(origin, lang, target, hours, stamp, mode, n, match) {
  const zh = lang === "zh",
    demo = mode !== "live",
    state = n < 20 ? 2 : match >= 90 ? 0 : 1;
  const title = (
    zh
      ? ["看着没降智！", "疑似降智！", "还得再等等"]
      : ["No routing detected", "Possibly routed!", "Too early to tell."]
  )[state];
  const model = target
    .replace("gpt-", "GPT-")
    .replace(/-([a-z])/g, (_, x) => " " + x.toUpperCase());
  const url = origin + "/s/" + [lang, target, hours, stamp, mode].join("/");
  const label = demo ? (zh ? "【演示数据】" : "[DEMO] ") : "";
  const rate = n ? match.toFixed(1) + "%" : "—";
  const count = n.toLocaleString("en-US");
  const summary = zh
    ? `过去 ${hours} 小时，社区检测 ${count} 次，指纹匹配率 ${rate}。`
    : `${count} community checks over ${hours}h · ${rate} fingerprint match.`;
  const lead = label + model + " · " + title;
  const tease = (
    zh
      ? [
          "摘了面具，还是 Astra 😎",
          "Luna：我就替个班……🌙",
          "还差几份样本，来测测你的？",
        ]
      : [
          "Still Astra under the mask 😎",
          "Luna is just covering a shift… 🌙",
          "Care to check yours?",
        ]
  )[state];
  const caption =
    lead +
    "\n" +
    summary +
    "\n" +
    (target.endsWith("astra")
      ? tease
      : zh
        ? "你那边怎么样？"
        : "How about yours?");
  function intent(tag) {
    const text =
      caption +
      (tag
        ? zh
          ? "\n@thsottiaux 你怎么看？😂"
          : "\n@thsottiaux thoughts? 😂"
        : "");
    return (
      "https://twitter.com/intent/tweet?text=" +
      encodeURIComponent(text) +
      "&url=" +
      encodeURIComponent(url)
    );
  }
  return {
    state,
    model,
    title,
    lead,
    summary,
    rate,
    count,
    url,
    post: intent(false),
    tag: intent(true),
    lang,
    hours,
    stamp,
    mode,
    target,
  };
}
