import { randomBytes, createHmac, randomUUID } from "node:crypto";
import {
  mkdirSync,
  existsSync,
  readFileSync,
  writeFileSync,
  appendFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { generateChallenges } from "lmfpd-sdk";
import { offline, bank, models } from "./detector.js";

const home = process.env.AIR_HOME || join(homedir(), ".am-i-routed");
const config = join(home, "settings.json"),
  log = join(home, "history.jsonl");
const settings = () =>
  existsSync(config)
    ? JSON.parse(readFileSync(config, "utf8"))
    : { target: "gpt-6.3-astra" };
const print = (v) => console.log(JSON.stringify(v));
const cmd = process.argv[2],
  arg = process.argv[3];
const save = (s) =>
  writeFileSync(config, JSON.stringify(s, null, 2) + "\n", { mode: 0o600 });
if (!["challenge", "score"].includes(cmd))
  mkdirSync(home, { recursive: true, mode: 0o700 });
const jobFile = new URL("./.air-once.json", import.meta.url);
function endpointFor(origin) {
  const u = new URL(origin);
  if (
    u.protocol !== "https:" &&
    !(u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname))
  )
    throw Error("Use HTTPS or local HTTP");
  return u.origin + "/api/report";
}
function onceKey() {
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const file = join(home, "manual.key");
  if (!existsSync(file))
    writeFileSync(file, randomBytes(32).toString("hex"), {
      flag: "wx",
      mode: 0o600,
    });
  return readFileSync(file, "utf8");
}
const quote = (s) => "'" + s.replaceAll("'", "'\\''") + "'";
const script =
  quote(process.execPath) + " " + quote(fileURLToPath(import.meta.url));
if (cmd === "challenge") {
  if (!models.includes(arg)) throw Error("Unknown target");
  const { prompt, expected_count } = generateChallenges(1)[0];
  writeFileSync(
    jobFile,
    JSON.stringify({ target: arg, expected_count, start: Date.now() }),
    { mode: 0o600 },
  );
  print({ target: arg, expected_count, prompt });
} else if (cmd === "score") {
  const job = JSON.parse(readFileSync(jobFile, "utf8"));
  if (Date.now() - job.start > 900000 || !models.includes(job.target))
    throw Error("Expired or invalid challenge");
  let text = "";
  process.stdin.setEncoding("utf8");
  for await (const part of process.stdin) {
    text += part;
    if (text.length > 6000) throw Error("Reply too long");
  }
  if (!/^[0-9,，\s]+$/.test(text)) throw Error("Only integer replies accepted");
  const detector = await offline();
  const out = detector.analyze([
    { text: text.replaceAll("，", ","), expected_count: job.expected_count },
  ]);
  const prediction = out.prediction || null;
  const result = {
    target: job.target,
    prediction,
    ranking: !prediction
      ? "inconclusive"
      : prediction === job.target
        ? "match"
        : "mismatch",
    telemetry: "skipped",
  };
  if (arg === "--share-once" && prediction) {
    const endpoint = endpointFor(process.argv[4]);
    result.telemetry = await send(
      { target: job.target, key: onceKey(), endpoint },
      "manual",
      prediction,
      true,
    );
  }
  print(result);
} else if (cmd === "setup") {
  const target = arg || "gpt-6.3-astra";
  if (!models.includes(target)) throw Error("Unknown target");
  const old = settings();
  if (process.argv.length > 4) {
    if (process.argv[4] !== "--telemetry" || process.argv.length !== 6)
      throw Error("Expected --telemetry <origin|off>");
    if (process.argv[5] === "off") delete old.endpoint;
    else old.endpoint = endpointFor(process.argv[5]);
  }
  save({ ...old, target, key: old.key || randomBytes(32).toString("hex") });
  console.log(
    "1. Register the local MCP server:\ncodex mcp add air -- " +
      script +
      " mcp",
  );
  console.log(
    "2. Merge into ~/.codex/hooks.json, then review Air in desktop Settings > Hooks (CLI only: /hooks):",
  );
  console.log(
    JSON.stringify(
      {
        hooks: {
          SessionStart: [
            {
              matcher: "^(startup|compact)$",
              hooks: [{ type: "command", command: script + " hook" }],
            },
          ],
        },
      },
      null,
      2,
    ),
  );
  console.log(
    "Subagent checks consume quota. Telemetry: " + (old.endpoint || "off"),
  );
} else if (cmd === "telemetry") {
  const s = settings();
  if (!s.key) throw Error("Run setup first");
  if (arg === "off") delete s.endpoint;
  else {
    const url = new URL(arg);
    if (
      url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname)
      )
    )
      throw Error("Use HTTPS or local HTTP");
    s.endpoint = url.origin + "/api/report";
  }
  save(s);
  console.log(s.endpoint || "off");
} else if (cmd === "history") {
  console.log(
    existsSync(log)
      ? readFileSync(log, "utf8").trim().split("\n").slice(-30).join("\n")
      : "No checks yet",
  );
} else if (cmd === "hook") {
  const parts = [];
  for await (const chunk of process.stdin) parts.push(chunk);
  const event = JSON.parse(Buffer.concat(parts));
  if (
    ["startup", "compact"].includes(event.source) &&
    !event.agent_id &&
    !event.agent_type
  ) {
    const instruction = `Am I Routed optional check. If delegation is authorized and available, before starting or continuing work, spawn one fresh subagent with the inherited model, without carrying over unrelated context. Have it call air_challenge(reason="${event.source}"), answer the numeric challenge itself without any generators, and transmit its own answer as the reply to air_score with the returned id. Only return the short result. If the initial ranking is a mismatch, ask the same subagent to run two independent additional challenges with reason="retry" and report all three rankings. Never nest checks. Warn about a mismatch as a subagent observation, not proof of routing. Continue the original request even if unavailable. If delegation is unavailable skip the check. Do not send user content.`;
    print({
      hookSpecificOutput: {
        hookEventName: "SessionStart",
        additionalContext: instruction,
      },
    });
  }
} else if (cmd === "mcp") setImmediate(serve);
else
  console.log(
    "node air.js challenge <target> | score [--share-once <origin>] | setup [target] [--telemetry <origin|off>] | mcp | hook | history | telemetry <origin|off>",
  );

async function send(s, reason, prediction, once = false) {
  if (
    !s.endpoint ||
    !s.key ||
    !(once ? reason === "manual" : ["startup", "compact"].includes(reason)) ||
    !models.includes(prediction)
  )
    return "skipped";
  const client = createHmac("sha256", s.key)
    .update(new Date().toISOString().slice(0, 10))
    .digest("hex")
    .slice(0, 32);
  const body = {
    target: s.target,
    prediction,
    client,
    reason,
    version: bank.built_at,
  };
  try {
    const res = await fetch(s.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      redirect: "error",
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(4000),
    });
    return res.ok
      ? (await res.json()).accepted
        ? "accepted"
        : "duplicate"
      : "rejected";
  } catch {
    return "offline";
  }
}
const tools = [
  {
    name: "air_challenge",
    description:
      "Get one Dubias number challenge. For an on-demand check use manual. Use retry for confirmation. Automatic reasons are reserved for a SessionStart check.",
    inputSchema: {
      type: "object",
      properties: {
        reason: {
          type: "string",
          enum: ["manual", "retry", "startup", "compact"],
        },
      },
      required: ["reason"],
      additionalProperties: false,
    },
  },
  {
    name: "air_score",
    description:
      "Submit only the numbers you selected directly. Local ranking only for manual and retry. Never submit other content.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" }, reply: { type: "string" } },
      required: ["id", "reply"],
      additionalProperties: false,
    },
  },
];
async function serve() {
  const active = new Map();
  let detector;
  async function call({ name, arguments: a }) {
    if (
      name === "air_challenge" &&
      ["manual", "retry", "startup", "compact"].includes(a.reason)
    ) {
      const challenge = generateChallenges(1)[0],
        id = randomUUID();
      if (active.size >= 32) active.delete(active.keys().next().value);
      active.set(id, {
        expected_count: challenge.expected_count,
        reason: a.reason,
        start: Date.now(),
        s: settings(),
      });
      return {
        id,
        task: challenge.prompt,
        submission:
          "Select numbers yourself. Only use air_score to transmit the completed list.",
      };
    }
    if (name !== "air_score") throw Error("Unknown tool or reason");
    const job = active.get(a.id);
    if (!job || Date.now() - job.start > 900000)
      throw Error("Missing or expired challenge");
    if (
      typeof a.reply !== "string" ||
      a.reply.length > 6000 ||
      !/^[0-9,，\s]+$/.test(a.reply)
    )
      throw Error("Expected only numbers and separators");
    active.delete(a.id);
    detector ??= await offline();
    const out = detector.analyze([
      {
        expected_count: job.expected_count,
        text: a.reply.replaceAll("，", ","),
      },
    ]);
    const { reason, s } = job;
    const result = {
      time: new Date().toISOString(),
      reason,
      target: s.target,
      prediction: out.prediction || null,
      ranking: out.prediction
        ? out.prediction === s.target
          ? "match"
          : "mismatch"
        : "inconclusive",
      version: bank.built_at,
    };
    appendFileSync(log, JSON.stringify(result) + "\n", { mode: 0o600 });
    const current = settings();
    result.telemetry =
      current.endpoint === s.endpoint && current.target === s.target
        ? await send(s, reason, result.prediction)
        : "skipped";
    return result;
  }
  const lines = createInterface({ input: process.stdin });
  for await (const line of lines) {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      print({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      });
      continue;
    }
    if (msg?.id == null) continue;
    const response = { jsonrpc: "2.0", id: msg.id };
    if (msg.method === "initialize") {
      const version = msg.params?.protocolVersion;
      response.result = {
        protocolVersion: [
          "2024-11-05",
          "2025-03-26",
          "2025-06-18",
          "2025-11-25",
        ].includes(version)
          ? version
          : "2025-11-25",
        capabilities: { tools: {} },
        serverInfo: { name: "am-i-routed", version: "0.1.0" },
      };
    } else if (msg.method === "ping") response.result = {};
    else if (msg.method === "tools/list") response.result = { tools };
    else if (msg.method === "tools/call") {
      try {
        const result = await call(msg.params);
        response.result = {
          content: [{ type: "text", text: JSON.stringify(result) }],
        };
      } catch (e) {
        response.result = {
          isError: true,
          content: [{ type: "text", text: e.message }],
        };
      }
    } else response.error = { code: -32601, message: "Method not found" };
    print(response);
  }
}
