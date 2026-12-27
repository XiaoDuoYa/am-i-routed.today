/* AIR_DATA */
const step = 900000;
const headers = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy":
    "default-src 'self'; font-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
};
let lastAttempt = 0;
async function sync(db, now) {
  if (lastAttempt >= now) return;
  lastAttempt = now;
  const lock = await db
    .prepare(
      "INSERT INTO refresh(id,bucket) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET bucket=excluded.bucket WHERE refresh.bucket<excluded.bucket",
    )
    .bind(now)
    .run();
  if (!lock.meta.changes) return;
  await db
    .prepare("DELETE FROM events WHERE bucket<?")
    .bind(Date.now() - 9 * 86400000)
    .run();
  await db
    .prepare("DELETE FROM manual_checks WHERE bucket<?")
    .bind(Date.now() - 9 * 86400000)
    .run();
  const response = await fetch("https://codex-resets.com/api/v1/resets", {
    signal: AbortSignal.timeout(8500),
  });
  if (!response.ok) throw Error("Reset feed unavailable");
  const { data } = await response.json();
  const statements = [];
  for (const item of data.slice(0, 40)) {
    const time = Date.parse(item.announced_at),
      url = item.source?.url;
    if (
      !Number.isFinite(time) ||
      !/^\d+$/.test(item.id) ||
      !/^https:\/\/x\.com\/\w+\/status\/\d+$/.test(url)
    )
      continue;
    statements.push(
      db
        .prepare("INSERT OR IGNORE INTO resets VALUES(?,?,?,?)")
        .bind(
          String(item.id),
          time,
          item.reset_type === "regular" ? "regular" : "other",
          url,
        ),
    );
  }
  if (statements.length)
    await db.batch([
      ...statements,
      db.prepare("UPDATE refresh SET success=? WHERE id=1").bind(Date.now()),
    ]);
}
async function handle(req, env, ctx) {
  const url = new URL(req.url),
    path = url.pathname,
    now = Math.floor(Date.now() / step) * step;
  const json = (obj, status = 200) => Response.json(obj, { status, headers });
  if (req.method === "POST" && path === "/api/report") {
    if (
      !/^application\/json(?:;|$)/i.test(req.headers.get("content-type") || "")
    )
      return json({}, 415);
    if (!req.body || Number(req.headers.get("content-length")) > 800)
      return json({}, 413);
    const ip = req.headers.get("CF-Connecting-IP") || "unknown";
    if (!(await env.LIMIT.limit({ key: ip })).success) return json({}, 429);
    const reader = req.body.getReader();
    let raw = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.length + raw.length > 800) {
        await reader.cancel();
        return json({}, 413);
      }
      raw += new TextDecoder().decode(value);
    }
    let row;
    try {
      row = JSON.parse(raw);
    } catch {
      return json({}, 400);
    }
    if (
      !row ||
      !models.includes(row.target) ||
      !models.includes(row.prediction) ||
      row.version !== version ||
      !["startup", "compact", "manual"].includes(row.reason) ||
      typeof row.client !== "string" ||
      !/^[a-f0-9]{32}$/.test(row.client) ||
      Object.keys(row).length !== 5
    )
      return json({}, 400);
    ctx.waitUntil(sync(env.DB, now));
    const result = await env.DB.prepare(
      row.reason === "manual"
        ? "INSERT OR IGNORE INTO manual_checks VALUES(?,?,?,?,?)"
        : "INSERT OR IGNORE INTO events VALUES(?,?,?,?,?)",
    )
      .bind(now, row.client, row.target, row.prediction, row.reason)
      .run();
    return json({ accepted: result.meta.changes === 1 });
  }
  if (!["GET", "HEAD"].includes(req.method)) return json({}, 405);
  if (path === "/air-client.tgz" || path === "/air-client.sha256") {
    const checksum = path.endsWith("sha256");
    const content = checksum
      ? clientHash
      : Uint8Array.from(atob(clientBundle), (c) => c.charCodeAt(0));
    return new Response(req.method === "HEAD" ? null : content, {
      headers: {
        ...headers,
        "content-type": checksum ? "text/plain" : "application/gzip",
        "cache-control": "no-store",
      },
    });
  }
  async function getStats(target, hours, stamp, familyMode) {
    const key = [target, hours, stamp];
    const read = env.DB.prepare(familyMode ? familyRead : snapshotRead).bind(
      ...key,
    );
    const existing = await read.first();
    if (existing || stamp < now - step || stamp > now) return existing;
    const [, result] = await env.DB.batch([
      env.DB.prepare(familyMode ? familyInsert : snapshotInsert).bind(
        ...key,
        target,
        stamp - hours * 3600000,
        stamp,
      ),
      read,
    ]);
    return result.results[0];
  }
  if (path.startsWith("/s/")) {
    const key = url.origin + path + (path.endsWith(".png") ? "" : "?page=x-v3");
    const cached = await caches.default.match(key);
    if (cached) return cached;
    const response = await cardRoute(url, getStats, art);
    if (response.ok) ctx.waitUntil(caches.default.put(key, response.clone()));
    return response;
  }
  if (path === "/" && req.method === "GET") {
    const metadata = await rootMeta(url, getStats, now).catch(() => "");
    return new Response(
      assets["/"][1].replace("</head>", metadata + "</head>"),
      {
        headers: {
          ...headers,
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-cache",
        },
      },
    );
  }
  if (path === "/api/status") {
    const target = url.searchParams.get("target");
    if (!models.includes(target)) return json({}, 400);
    const key =
      url.origin +
      "/api/status?target=" +
      encodeURIComponent(target) +
      "&v=5&b=" +
      now;
    const cached = await caches.default.match(key);
    if (cached) return cached;
    ctx.waitUntil(sync(env.DB, now));
    const [rows, resets, manual, reports] = await env.DB.batch([
      env.DB.prepare(
        "SELECT bucket,prediction,count(*) n FROM events WHERE target=? AND bucket>=? AND bucket<? GROUP BY bucket,prediction ORDER BY bucket",
      ).bind(target, now - 8 * 86400000, now),
      env.DB.prepare("SELECT * FROM resets ORDER BY time DESC LIMIT 12"),
      env.DB.prepare(
        "SELECT bucket,count(*) n,sum(" +
          seriesSQL +
          ") hits FROM manual_checks WHERE target=? AND bucket>=? GROUP BY bucket",
      ).bind(target, now - 8 * 86400000),
      env.DB.prepare(
        "SELECT bucket FROM self_reports WHERE target=? AND unrouted=1 AND bucket>? AND bucket<=?",
      ).bind(target, now - 7 * 86400000, now),
    ]);
    const response = Response.json(
      {
        now,
        rows: rows.results,
        resets: resets.results,
        manual: manual.results,
        reports: reports.results,
        version,
      },
      { headers: { ...headers, "cache-control": "public,max-age=60" } },
    );
    ctx.waitUntil(caches.default.put(key, response.clone()));
    return response;
  }
  if (!Object.hasOwn(assets, path)) return json({}, 404);
  const [type, body] = assets[path];
  return new Response(req.method === "HEAD" ? null : body, {
    headers: {
      ...headers,
      "content-type": type + "; charset=utf-8",
      "cache-control": "public,max-age=0,must-revalidate",
    },
  });
}
export default {
  async fetch(req, env, ctx) {
    try {
      return await handle(req, env, ctx);
    } catch {
      return Response.json({ error: "Service unavailable" }, { status: 503 });
    }
  },
};
