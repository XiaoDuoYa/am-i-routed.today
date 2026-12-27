import {
  cardRoute,
  snapshotRead,
  snapshotInsert,
  familyInsert,
  familyRead,
  seriesSQL,
} from "./cards.js";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { bank, models } from "./detector.js";
export const step = 900000;
const files = {
  "/": "html",
  "/app.js": "javascript",
  "/shared.js": "javascript",
  "/style.css": "css",
  "/robot.svg": "svg+xml",
  "/sky.svg": "svg+xml",
  "/astra.svg": "svg+xml",
  "/luna.svg": "svg+xml",
};
export function database(file = ":memory:") {
  const db = new DatabaseSync(file);
  db.exec(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));
  return db;
}
export function ingest(db, row, time = Date.now()) {
  if (
    !row ||
    !models.includes(row.target) ||
    !models.includes(row.prediction) ||
    row.version !== bank.built_at ||
    !["startup", "compact", "manual"].includes(row.reason) ||
    typeof row.client !== "string" ||
    !/^[a-f0-9]{32}$/.test(row.client) ||
    Object.keys(row).length !== 5
  )
    throw Error("Invalid report");
  return db
    .prepare(
      row.reason === "manual"
        ? "INSERT OR IGNORE INTO manual_checks VALUES(?,?,?,?,?)"
        : "INSERT OR IGNORE INTO events VALUES(?,?,?,?,?)",
    )
    .run(
      Math.floor(time / step) * step,
      row.client,
      row.target,
      row.prediction,
      row.reason,
    ).changes;
}
export function importResets(db, items) {
  const put = db.prepare("INSERT OR REPLACE INTO resets VALUES(?,?,?,?)");
  for (const r of items) {
    const t = Date.parse(r.announced_at);
    if (
      !Number.isFinite(t) ||
      !/^\d+$/.test(r.id) ||
      !/^https:\/\/x\.com\/\w+\/status\/\d+$/.test(r.source?.url)
    )
      continue;
    put.run(
      String(r.id),
      t,
      r.reset_type === "regular" ? "regular" : "other",
      r.source.url,
    );
  }
}
export function report(db, target, time = Date.now()) {
  const now = Math.floor(time / step) * step;
  const rows = db
    .prepare(
      "SELECT bucket,prediction,count(*) n FROM events WHERE target=? AND bucket>=? AND bucket<? GROUP BY bucket,prediction ORDER BY bucket",
    )
    .all(target, now - 8 * 86400000, now);
  const resets = db
    .prepare("SELECT * FROM resets ORDER BY time DESC LIMIT 12")
    .all();
  const manual = db
    .prepare(
      "SELECT bucket, count(*) n,sum(" +
        seriesSQL +
        ") hits FROM manual_checks WHERE target=? AND bucket>=? GROUP BY bucket",
    )
    .all(target, now - 8 * 86400000);
  const reports = db
    .prepare(
      "SELECT bucket FROM self_reports WHERE target=? AND unrouted=1 AND bucket>? AND bucket<=?",
    )
    .all(target, now - 7 * 86400000, now);
  return { now, rows, resets, manual, reports, version: bank.built_at };
}
export function app(db) {
  const limits = new Map();
  return createServer(async (req, res) => {
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; font-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    function send(status, data) {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(data));
    }
    try {
      const url = new URL(req.url, "http://localhost");
      if (req.method === "POST" && url.pathname === "/api/report") {
        if (
          !/^application\/json(?:;|$)/i.test(req.headers["content-type"] || "")
        )
          return send(415, {});
        const ip = req.socket.remoteAddress;
        const minute = Math.floor(Date.now() / 60000);
        if (limits.get(ip)?.minute !== minute) limits.set(ip, { minute, n: 0 });
        if (++limits.get(ip).n > 120) return send(429, {});
        if (limits.size > 1000)
          for (const [k, v] of limits)
            if (v.minute !== minute) limits.delete(k);
        let raw = "";
        req.setEncoding("utf8");
        for await (const s of req) {
          raw += s;
          if (raw.length > 800) return send(413, {});
        }
        return send(200, { accepted: !!ingest(db, JSON.parse(raw)) });
      }
      if (req.method !== "GET") return send(405, {});
      if (
        url.pathname === "/air-client.tgz" ||
        url.pathname === "/air-client.sha256"
      ) {
        const checksum = url.pathname.endsWith("sha256");
        res.setHeader(
          "Content-Type",
          checksum ? "text/plain" : "application/gzip",
        );
        return res.end(
          readFileSync(new URL("./dist" + url.pathname, import.meta.url)),
        );
      }
      const now = Math.floor(Date.now() / step) * step;
      const getStats = (target, hours, stamp, familyMode) => {
        if (stamp <= now && stamp >= now - step)
          db.prepare(familyMode ? familyInsert : snapshotInsert).run(
            target,
            hours,
            stamp,
            target,
            stamp - hours * 3600000,
            stamp,
          );
        return db
          .prepare(familyMode ? familyRead : snapshotRead)
          .get(target, hours, stamp);
      };
      if (url.pathname.startsWith("/s/")) {
        const origin = "http://" + (req.headers.host || "localhost");
        const art = JSON.parse(
          readFileSync(new URL("./dist/art.json", import.meta.url)),
        );
        const response = await cardRoute(
          new URL(url.pathname, origin),
          getStats,
          art,
        );
        res.writeHead(response.status, Object.fromEntries(response.headers));
        res.end(Buffer.from(await response.arrayBuffer()));
        return;
      }
      if (url.pathname === "/api/status") {
        const target = url.searchParams.get("target");
        if (!models.includes(target)) return send(400, {});
        res.setHeader("Cache-Control", "public, max-age=30");
        return send(200, report(db, target));
      }
      if (!Object.hasOwn(files, url.pathname)) return send(404, {});
      const type = files[url.pathname];
      res.setHeader(
        "Content-Type",
        (type.startsWith("svg") ? "image/" : "text/") +
          type +
          "; charset=utf-8",
      );
      res.end(
        readFileSync(
          new URL(
            "./public" + (url.pathname === "/" ? "/index.html" : url.pathname),
            import.meta.url,
          ),
        ),
      );
    } catch {
      send(400, { error: "Request rejected" });
    }
  });
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const db = database(process.env.DB || "air.sqlite");
  async function sync() {
    db.prepare("DELETE FROM manual_checks WHERE bucket<?").run(
      Date.now() - 9 * 86400000,
    );
    db.prepare("DELETE FROM events WHERE bucket<?").run(
      Date.now() - 9 * 86400000,
    );
    try {
      const response = await fetch("https://codex-resets.com/api/v1/resets", {
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw Error(response.status);
      importResets(db, (await response.json()).data);
    } catch {
      console.warn("Reset sync unavailable. Keeping cached announcements.");
    }
  }
  sync();
  setInterval(sync, 15 * 60000).unref();
  app(db).listen(
    Number(process.env.PORT || 8787),
    process.env.HOST || "127.0.0.1",
  );
}
