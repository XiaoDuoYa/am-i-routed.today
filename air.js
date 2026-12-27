import { randomBytes, createHmac, randomUUID } from "node:crypto";
import {
  mkdirSync,
  unlinkSync,
  lstatSync,
  renameSync,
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
import { offline, bank, models, scoreRound } from "./detector.js";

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
const startMarker = "<!-- am-i-routed:begin -->";
const endMarker = "<!-- am-i-routed:end -->";
const rules = [
  startMarker,
  "### Am I Routed (optional)",
  "Only in the main conversation, before the first task of a new chat or when resuming after a clearly indicated context compaction, try one Air MCP check per event. Skip if already checked, an Air SessionStart instruction is present, monitoring is being configured or removed, the user opts out, or Air is unavailable. Never repeat on ordinary turns or block the task on failure.",
  'Call air_challenge with reason "startup" for a new chat or "compact" after compaction. If delegation is allowed, have one fresh inherited-model subagent perform both calls instead, without sharing task context. The answering model selects the integers itself without generators and submits only the returned id and its numbers as reply to air_score. Never send user data. Automatic summaries follow the local telemetry setting. When air_score returns next, answer next.task independently and call air_score again using next.id until final (three answers total). Never start another challenge for this batch. All Astra versions count as a match. Mention final mismatches briefly as fingerprint estimates, identifying the sampled agent. For explicit on-demand checks use "manual" only.',
  endMarker,
].join("\n");
function configureRules(enable) {
  const dir = process.env.CODEX_HOME || join(homedir(), ".codex");
  const regular = join(dir, "AGENTS.md"),
    override = join(dir, "AGENTS.override.md");
  const read = (file) => (existsSync(file) ? readFileSync(file, "utf8") : "");
  const active = read(override).trim() ? override : regular;
  const edits = [];
  for (const file of [regular, override]) {
    const before = read(file);
    const first = before.indexOf(startMarker),
      last = before.indexOf(endMarker);
    const wanted = enable && file === active;
    if (first < 0 && last < 0 && !wanted) continue;
    if (
      first !== before.lastIndexOf(startMarker) ||
      last !== before.lastIndexOf(endMarker) ||
      first < 0 !== last < 0 ||
      last < first
    )
      throw Error("Ambiguous Air markers: " + file);
    const newline = before.includes("\r\n") ? "\r\n" : "\n";
    const block = rules.replaceAll("\n", newline);
    let after;
    if (first < 0)
      after =
        before +
        (before && !before.endsWith("\n") ? newline : "") +
        block +
        newline;
    else {
      const rest = before.slice(last + endMarker.length);
      after =
        before.slice(0, first) +
        (wanted ? block + rest : rest.replace(/^\r?\n/, ""));
    }
    if (before === after) continue;
    if (
      before.includes("\uFFFD") ||
      before.includes("\0") ||
      lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()
    )
      throw Error("Review global instruction file manually: " + file);
    edits.push({ file, before, after });
  }
  for (const { file, before, after } of edits) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (read(file) !== before) throw Error("Instructions changed during setup");
    if (before)
      writeFileSync(file + ".air-" + randomUUID() + ".bak", before, {
        flag: "wx",
        mode: 0o600,
      });
    const temp = file + "." + randomUUID() + ".tmp";
    writeFileSync(temp, after, {
      flag: "wx",
      mode: lstatSync(file, { throwIfNoEntry: false })?.mode & 0o777 || 0o600,
    });
    renameSync(temp, file);
  }
  console.log(
    enable
      ? "Air instructions: " + active
      : "Air instructions removed if present.",
  );
}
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
  const samples = [
    ...(job.samples || []),
    { text: text.replaceAll("，", ","), expected_count: job.expected_count },
  ];
  const result = {
    ...scoreRound(detector, job.target, samples),
    telemetry: "skipped",
  };
  unlinkSync(jobFile);
  if (result.ranking === "pending") {
    const { prompt, expected_count } = generateChallenges(1)[0];
    writeFileSync(
      jobFile,
      JSON.stringify({ ...job, samples, expected_count }),
      { flag: "wx", mode: 0o600 },
    );
    result.next = {
      task: prompt,
      instruction:
        "Answer independently and run score again with the same options. Do not restart challenge.",
    };
  }
  const prediction = result.prediction;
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
  const args = process.argv.slice(4);
  const mode = ["--agents", "--hook"].includes(args[0])
    ? args.shift().slice(2)
    : null;
  if (args.length) {
    if (args[0] !== "--telemetry" || args.length !== 2)
      throw Error("Expected --telemetry <origin|off>");
    if (args[1] === "off") delete old.endpoint;
    else old.endpoint = endpointFor(args[1]);
  }
  if (mode) {
    configureRules(mode === "agents");
    old.mode = mode;
  }
  save({ ...old, target, key: old.key || randomBytes(32).toString("hex") });
  console.log(
    "1. Register the local MCP server:\ncodex mcp add air -- " +
      script +
      " mcp",
  );
  if (old.mode === "hook") {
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
  }
  console.log(
    "Air checks consume quota. Telemetry: " + (old.endpoint || "off"),
  );
} else if (cmd === "remove-rules") {
  configureRules(false);
  const s = settings();
  delete s.endpoint;
  s.mode = "off";
  save(s);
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
    !["agents", "off"].includes(settings().mode) &&
    ["startup", "compact"].includes(event.source) &&
    !event.agent_id &&
    !event.agent_type
  ) {
    const instruction = `Am I Routed optional check. If delegation is authorized and available, before starting or continuing work, spawn one fresh subagent with the inherited model, without carrying over unrelated context. Have it call air_challenge(reason="${event.source}"), answer the numeric challenge itself without any generators, and transmit its own answer as the reply to air_score with the returned id. Only return the short result. If air_score returns next, have the same agent answer next.task independently and submit via air_score with next.id until final (three answers total). Only report the final family result. Never nest checks. Warn about a mismatch as a subagent observation, not proof of routing. Continue the original request even if unavailable. If delegation is unavailable skip the check. Do not send user content.`;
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
    "node air.js challenge <target> | score [--share-once <origin>] | setup [target] [--agents|--hook] [--telemetry <origin|off>] | remove-rules | mcp | hook | history | telemetry <origin|off>",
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
      "Get one Dubias number challenge. For an on-demand check use manual. Use retry for confirmation. Automatic reasons are reserved for new chats and compactions.",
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
      "Submit only the numbers you selected directly. If next is returned, answer next.task yourself and repeat air_score with next.id until final. Manual and retry stay local. Never submit other content.",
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
    const { reason, s } = job;
    const samples = [
      ...(job.samples || []),
      {
        expected_count: job.expected_count,
        text: a.reply.replaceAll("，", ","),
      },
    ];
    const final = scoreRound(detector, s.target, samples);
    if (final.ranking === "pending") {
      const id = randomUUID(),
        challenge = generateChallenges(1)[0];
      active.set(id, {
        ...job,
        samples,
        expected_count: challenge.expected_count,
      });
      return {
        ...final,
        next: {
          id,
          task: challenge.prompt,
          instruction:
            "Answer independently, call air_score with this new id and reply. Do not call air_challenge.",
        },
      };
    }
    const result = {
      time: new Date().toISOString(),
      reason,
      ...final,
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
