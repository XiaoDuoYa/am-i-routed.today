import test from "node:test";
import assert from "node:assert/strict";
import { database, app, ingest, report, step, importResets } from "./server.js";
import { bank } from "./detector.js";
import { execFileSync, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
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
    { reason: "manual" },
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
    return call("air_score", { id: job.id, reply });
  }
  assert.equal((await run("startup")).telemetry, "skipped");
  cli(["telemetry", origin]);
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
