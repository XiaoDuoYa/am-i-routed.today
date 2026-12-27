import test from "node:test";
import assert from "node:assert/strict";
import { database, app, ingest, report, step, importResets } from "./server.js";
import { bank } from "./detector.js";
import { execFileSync, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";

const target = "gpt-6.3-astra",
  row = {
    target,
    version: bank.built_at,
    prediction: "gpt-5.6-luna",
    reason: "startup",
    client: "a".repeat(32),
  };
test("only first opt-in result per model and bucket counts", () => {
  const db = database(),
    time = Date.now();
  assert.equal(ingest(db, row, time), 1);
  assert.equal(ingest(db, { ...row, reason: "compact" }, time), 0);
  assert.equal(ingest(db, row, time + step), 1);
  for (const bad of [
    { reason: "retry" },
    { reason: "unknown" },
    { text: "sensitive" },
    { version: "old" },
    { prediction: "fake" },
  ])
    assert.throws(() => ingest(db, { ...row, ...bad }));
  const data = report(db, target, time + 2 * step);
  assert.equal(data.rows.length, 2);
  assert(!JSON.stringify(data).includes(row.client));
  db.close();
});
test("reset imports are idempotent and only allow source links", () => {
  const db = database();
  const sample = {
    id: "123",
    source: { url: "https://x.com/example/status/123" },
    announced_at: new Date().toISOString(),
  };
  importResets(db, [
    sample,
    sample,
    { ...sample, id: "4", source: { url: "javascript:123" } },
  ]);
  assert.equal(report(db, target).resets.length, 1);
  db.close();
});
test("MCP handshake, offline scoring, consent, local-only retries and ingestion", async (t) => {
  const db = database(),
    server = app(db);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const home = mkdtempSync(join(tmpdir(), "air-test-"));
  const env = { ...process.env, AIR_HOME: home };
  const cli = (args, input = "") =>
    execFileSync(process.execPath, ["air.js", ...args], {
      env,
      input,
      encoding: "utf8",
    });
  const child = spawn(process.execPath, ["air.js", "mcp"], { env });
  t.after(() => {
    child.kill();
    server.close();
    db.close();
    rmSync(home, { recursive: true, force: true });
  });
  cli(["setup", target]);
  for (const source of ["startup", "compact"])
    assert.match(cli(["hook"], JSON.stringify({ source })), /air_challenge/);
  assert.equal(cli(["hook"], '{"source":"startup","agent_type":"worker"}'), "");
  const lines = createInterface({ input: child.stdout })[
    Symbol.asyncIterator
  ]();
  let id = 0;
  async function rpc(method, params = {}) {
    child.stdin.write(
      JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) + "\n",
    );
    return JSON.parse((await lines.next()).value).result;
  }
  async function call(name, args) {
    const result = await rpc("tools/call", { name, arguments: args });
    assert(!result.isError, result.content[0].text);
    return JSON.parse(result.content[0].text);
  }
  assert.equal(
    (await rpc("initialize", { protocolVersion: "2025-06-18" }))
      .protocolVersion,
    "2025-06-18",
  );
  assert.equal((await rpc("tools/list")).tools.length, 2);
  // Synthetic fixture for transport tests only. Never sent outside loopback.
  const reply = Array.from({ length: 332 }, (_, i) =>
    i % 2 ? 190 + ((i * 47) % 160) : 1 + ((i * 67) % 155),
  ).join(",");
  async function run(reason) {
    const job = await call("air_challenge", { reason });
    let res = await call("air_score", { id: job.id, reply });
    for (let i = 1; i < 3; i++) {
      assert.equal(res.ranking, "pending");
      assert.equal(res.telemetry, "skipped");
      const numbers = reply.split(",");
      res = await call("air_score", {
        id: res.next.id,
        reply: numbers.slice(i).concat(numbers.slice(0, i)).join(","),
      });
    }
    assert.equal(res.samples, 3);
    assert.equal(typeof res.confidence, "number");
    return res;
  }
  assert.equal((await run("startup")).telemetry, "skipped");
  assert.match(cli(["setup", target, "--telemetry", origin]), /api\/report/);
  assert.match(cli(["setup", target]), /api\/report/);
  assert.match(cli(["setup", target, "--telemetry", "off"]), /Telemetry: off/);
  assert.equal((await run("startup")).telemetry, "skipped");
  cli(["setup", target, "--telemetry", origin]);
  assert.equal((await run("manual")).telemetry, "skipped");
  assert.equal((await run("retry")).telemetry, "skipped");
  assert.equal((await run("compact")).telemetry, "accepted");
  assert.equal((await run("startup")).telemetry, "duplicate");
  cli(["telemetry", "off"]);
  assert.equal((await run("startup")).telemetry, "skipped");
  assert(!readFileSync(join(home, "history.jsonl"), "utf8").includes(reply));
  const status = await (
    await fetch(origin + "/api/status?target=" + target)
  ).json();
  assert.equal(status.rows.length, 0);
  assert.equal(report(db, target, Date.now() + step).rows.length, 1);
  assert.equal((await fetch(origin + "/air.js")).status, 404);
  assert.equal(
    (
      await fetch(origin + "/api/report", {
        method: "POST",
        body: JSON.stringify(row),
      })
    ).status,
    415,
  );
});

import { shareInfo } from "./public/shared.js";
import { cardRoute, rootMeta } from "./cards.js";
test("share links preserve the selected snapshot and mention Tibo only on request", async () => {
  const now = Math.floor(Date.now() / 900000) * 900000;
  for (const lang of ["zh", "en"])
    for (const mode of ["live", "demo", "demo-drift"]) {
      const info = shareInfo(
        "https://example.org",
        lang,
        target,
        24,
        now,
        mode,
        0,
        null,
      );
      for (const link of [info.tag, info.post]) {
        const u = new URL(link);
        assert.equal(u.origin + u.pathname, "https://x.com/intent/tweet");
        assert.equal(u.searchParams.get("url"), info.url);
        assert.equal(
          u.searchParams.get("text").includes("@thsottiaux"),
          link === info.tag,
        );
      }
      const page = await cardRoute(new URL(info.url), async () => ({
        n: 0,
        hits: 0,
      }));
      const html = await page.text();
      assert(
        html.includes('name="twitter:card" content="summary_large_image"'),
      );
      assert(html.includes(info.url + ".png"));
      assert(
        html.includes(
          mode === "live" ? info.title : lang === "zh" ? "演示数据" : "DEMO",
        ),
      );
      assert.equal(html.split("https://x.com/intent/tweet?").length - 1, 2);
    }
  const meta = await rootMeta(
    new URL("https://example.org/?lang=zh"),
    async () => ({ n: 100, hits: 90 }),
    now,
  );
  assert(meta.includes("看着没降智"));
  assert.equal(
    (
      await cardRoute(
        new URL("https://example.org/s/zh/bogus/24/" + now + "/live"),
      )
    ).status,
    404,
  );
});
test("manual reports deduplicate separately and never affect automatic results", () => {
  const db = database(),
    time = Date.now();
  const manual = { ...row, reason: "manual" };
  assert.equal(ingest(db, manual, time), 1);
  assert.equal(ingest(db, manual, time), 0);
  const data = report(db, target, time + step);
  assert.equal(data.rows.length, 0);
  assert.equal(data.manual.length, 1);
  assert.equal(data.manual[0].n, 1);
  assert.equal(data.manual[0].hits, 0);
  assert(!JSON.stringify(data).includes(row.client));
  assert.equal(ingest(db, row, time), 1);
  assert.equal(report(db, target, time + step).rows.length, 1);
  db.close();
});
test("global Air rules survive upgrades, respect overrides and exclude hooks", (t) => {
  const home = mkdtempSync(join(tmpdir(), "air-rules-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env = {
    ...process.env,
    CODEX_HOME: home,
    AIR_HOME: join(home, "settings"),
  };
  const run = (args, input = "") =>
    execFileSync(process.execPath, ["air.js", ...args], {
      env,
      input,
      encoding: "utf8",
    });
  const install = ["setup", target, "--agents", "--telemetry", "off"];
  const hook = () => run(["hook"], '{"source":"startup"}');
  const base = join(home, "AGENTS.md"),
    override = join(home, "AGENTS.override.md");
  const read = (p) => readFileSync(p, "utf8");
  writeFileSync(base, "My rules\n");
  assert.doesNotMatch(run(install), /Merge into/);
  const before = read(base);
  assert.match(before, /My rules\n<!-- am-i-routed:begin/);
  assert.match(before, /air_challenge/);
  assert.equal(hook(), "");
  run(install);
  assert.equal(read(base), before);
  writeFileSync(override, "Other rules\r\n");
  run(install);
  assert.equal(read(base), "My rules\n");
  assert.match(read(override), /air_score/);
  assert.match(
    run(["setup", target, "--hook", "--telemetry", "off"]),
    /SessionStart/,
  );
  assert.equal(read(override), "Other rules\r\n");
  assert.match(hook(), /air_challenge/);
  run(install);
  run(["remove-rules"]);
  assert.equal(read(override), "Other rules\r\n");
  assert.equal(hook(), "");
});
test("self-report fallback, automatic priority and small sample thresholds", () => {
  const info = (n, match, reports = 0) =>
    shareInfo(
      "https://example.org",
      "zh",
      target,
      24,
      1798383600000,
      "live",
      n,
      match,
      reports,
    );
  assert.equal(info(0, null).state, 2);
  assert.match(info(0, null, 1).summary, /1 条用户自报/);
  assert.equal(info(0, null, 1).rate, "—");
  assert.equal(info(1, 0, 1).state, 1);
  assert.equal(info(1, 100).state, 3);
  assert.equal(info(19, 100).small, true);
  assert.equal(info(20, 90).state, 0);
  const db = database();
  db.prepare("INSERT INTO self_reports VALUES(?,?,1)").run(
    1798383600000,
    target,
  );
  assert.equal(report(db, target, 1798383600000).rows.length, 0);
  assert.equal(report(db, target, 1798383600000).reports.length, 1);
  assert.equal(
    report(db, target, 1798383600000 + 7 * 86400000).reports.length,
    0,
  );
  db.close();
});

import {scoreRound} from "./detector.js";
import {familyInsert,familyRead} from "./cards.js";
test("Astra versions match immediately; cross-series results only count after joint scoring",()=>{
 const sample=[{}, {}, {}];
 const mock=prediction=>({analyze(xs){return {prediction,used_outputs:xs.length,probability_status:"reference_calibrated",probability:0.87}}});
 for(const id of ["gpt-6-astra","gpt-6.2-astra",target]){
  const res=scoreRound(mock(id),target,sample.slice(0,1));
  assert.equal(res.ranking,"match");
  assert.equal(res.exact,id===target);
  assert.equal(res.confidence,null);
 }
 assert.equal(scoreRound(mock("gpt-6-luna"),target,[{}]).ranking,"pending");
 assert.equal(scoreRound(mock(target),target,[{},{}]).ranking,"pending");
 assert.equal(scoreRound(mock("gpt-6-luna"),target,sample).ranking,"mismatch");
 assert.equal(scoreRound(mock("gpt-6-astra"),target,sample).confidence,0.87);
 assert.equal(scoreRound(mock("gpt-6-astra"),target,sample).ranking,"match");
 assert.equal(scoreRound({analyze:()=>({used_outputs:2})},target,sample).ranking,"inconclusive");
});
test("family snapshots count same-series versions separately from Luna",()=>{
 const db=database(), stamp=1798383600000;
 for(const [i,prediction] of [target,"gpt-6.2-astra","gpt-6-astra","gpt-5.6-luna"].entries()){
  ingest(db,{...row,prediction,client:String(i).repeat(32)},stamp-step);
 }
 db.prepare(familyInsert).run(target,24,stamp,target,stamp-86400000,stamp);
 const r=db.prepare(familyRead).get(target,24,stamp);
 assert.equal(r.n,4);assert.equal(r.hits,3);db.close()
});
