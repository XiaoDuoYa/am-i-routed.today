# Am I Routed Today?

A local Dubias fingerprint probe for Codex and an opt-in community dashboard.
[Community dashboard](https://am-i-routed.xiaoduoya0117.workers.dev/) · [Illustrative demo](https://am-i-routed.xiaoduoya0117.workers.dev/?demo)

Select the requested model and use **Check my Codex** to copy a prompt for one check or persistent monitoring. The prompt asks Codex to download /air-client.tgz, verify /air-client.sha256, review the code and install locked dependencies with scripts disabled. No GitHub access is required. The checksum detects inconsistent downloads, not a compromised origin. A one-time check samples the current conversation. Default monitoring uses global Codex instructions and MCP. It requests a check in fresh chats and after detectable compactions, using a subagent when permitted or the main chat otherwise. Instructions are best effort and consume quota. The first check runs locally. Hook review applies only to the advanced option. No hosted service is required for local use. The mask is a joke. The dashboard compares fingerprints, not intelligence. A high mismatch rate is a reason to investigate and cannot establish that requests were rerouted.

## Run locally

Use Node.js 24+ and npm on macOS or Linux.

    npm ci --ignore-scripts
    npx playwright-core install chromium
    npm run build
    npm test
    npm start

Open http://127.0.0.1:8787/ for real local data or http://127.0.0.1:8787/?demo for a deterministic illustration. The demo never submits reports. The live dashboard refreshes every minute and shows completed 15-minute windows. Without reports it has no model verdict. HOST, PORT and DB configure the address and SQLite file. Keep the default loopback binding for development.

## Connect a local Codex client

1. Run `node air.js setup gpt-6.3-astra --agents --telemetry off`. This writes a target and a random installation key under ~/.am-i-routed. It prints the registration command and backs up and updates the marked block in the active global AGENTS.md or nonempty AGENTS.override.md under CODEX_HOME (default ~/.codex). When migrating, remove only verified old Air hook commands after backing up their config. Keep the checkout in place.
2. Run the printed `codex mcp add` command. For manual use, ask Codex to call air_challenge with reason manual, select the requested integers directly and pass them with the challenge ID to air_score in the same MCP session.
3. Open a new chat to load the instructions. To switch to advanced hooks, run setup with --hook instead of --agents. This removes the marked block. Merge the printed SessionStart entry into ~/.codex/hooks.json, preserving any existing hooks. Review the exact Air command in desktop Settings > Hooks or Review hooks (CLI only: /hooks). If correct, trust this entry and open a fresh chat. The hook requests one subagent for startup or compact when delegation is allowed. A cross-series first rank requests two more replies from the same agent, scored jointly. A completed batch is one report. Review tool activity to verify execution. Hook context is advisory. It cannot force sampling or pause work. Different hosts may restrict delegation or hooks.
4. Run `node air.js history` for the last 30 results. The local JSONL history contains no challenge answers. Rerun setup if you change your requested model. The target is configured manually.
5. Run `node air.js remove-rules` to remove the Air block and stop reporting. Remove any Air hook entry and run `codex mcp remove air` to disconnect. Local settings and history stay under ~/.am-i-routed until you remove them.

## Telemetry and privacy

The dashboard opens in persistent mode. Choose sharing or local-only before copying. Setup accepts `--telemetry <origin|off>` and keeps this choice across restarts. Fresh CLI installs without a choice start with reporting off. To opt into a local dashboard, run `node air.js telemetry http://127.0.0.1:8787`. Use `node air.js telemetry off` to stop. An HTTPS origin may be substituted for a trusted server. Disabling does not retract prior records. AIR_HOME overrides the settings directory.

Only ranked startup/compact samples affect the automatic verdict. A submission includes the configured target, top prediction, trigger, reference build time and a per-install tag that rotates at UTC midnight. The server assigns the time bucket and keeps the first result per tag, bucket and target. Manual MCP checks and retries stay local. The one-time CLI can send a ranked result with explicit --share-once and an origin. This does not enable ongoing telemetry. Its separate deduplication key stays in AIR_HOME. Manual counts include the current partial bucket and refresh within the dashboard cache cycle. Numeric replies pass through Codex and its tool transcript and may be retained there. This server receives no number lists, prompts, repository files or credentials. The network endpoint can see IP addresses. This app uses peer addresses only for in-memory throttling. Check proxy logs separately.

## Interpretation and release limits

- [Dubias](https://github.com/Ikaleio/dubias) SDK and reference data are pinned via npm. All Astra versions count as Astra. One challenge provides a partial ranking without calibrated confidence. Cross-series checks request two additional answers. Only the three-answer joint prediction is counted. Confidence, if available, is local and concerns the top version within the reference bank. CLI batches temporarily keep pending numeric answers in .air-once.json until completion or replacement. MCP holds pending replies in memory. Exact version match is shown under How it works. Older clients need a reinstall to run follow-ups. The CLI uses local reference data. A subagent may take a different route from its parent. A mismatch cannot establish identity, routing, or performance degradation.
- Automatic reports are voluntary and unauthenticated. They count checks, not people. Reasons are client-declared. The service rejects unknown fields, incompatible banks, and retry reasons. A result appears after one automatic check, with a small-sample label below 20 and a 90% match threshold. In the absence of automatic checks, separately attributed no-routing self-reports can light up Astra. These never affect automated rates or reset analysis. Counts can be manipulated. Review edge rate limiting, ingestion abuse, retention and reverse proxy settings before exposing the service publicly. Use one persistent SQLite instance for the local server.
- The local server fetches announcements every 15 minutes from [Codex Resets](https://codex-resets.com/api/docs). Missing data leaves the previous cache intact. Each event excludes its own 15-minute interval and compares the hour on each side. Only windows with at least 20 observations on each side get a delta. Different cohorts may contribute before and after. The announcement time is not an account-specific reset timestamp.
- The tests use a synthetic numeric fixture and an isolated local server. No live model, account or deployment is exercised.

## Cloudflare Worker

Run `npm run build` to embed only the allowlisted web assets and pinned model metadata in dist/worker.js. Apply schema.sql to a fresh D1 database. Upload the built ES module with D1 binding DB and a rate limit binding LIMIT (30 submissions per IP per 60 seconds per location). Do not upload the local SQLite file or your settings. Reset refresh and retention cleanup run on demand once per 15-minute bucket on API activity. After idle periods the cached announcements can lag until the next request. No scheduled trigger is required.

Opt into the hosted dashboard with `node air.js telemetry https://am-i-routed.xiaoduoya0117.workers.dev` after setup. Manual results never affect the automatic verdict. Use `node air.js telemetry off` to disable future reports.

## License

MIT for project code. Baloo 2 and ZCOOL KuaiLe font subsets retain their SIL Open Font License notices in public/style.css. Third-party packages remain under their respective licenses. Independent project, unaffiliated with OpenAI.

## X share cards

Use Share this to generate a timestamped, bilingual X link. The second intent pre-fills a mention of @thsottiaux. Neither action posts automatically. Each live snapshot stores only the model, time, window and two aggregate counts, independently of the rotating client tags. Links include a 15-minute cutoff and keep their aggregate after raw observations expire. Demo cards are clearly labeled and never contribute reports.

The build rasterizes the project SVG and local fonts via Chromium. Set CHROME to an installed Chromium executable to skip the browser download. Rebuild after artwork changes. A self-hosted Worker must apply schema.sql again when upgrading to add the snapshots, family_snapshots and self_reports tables. Without automatic checks or self-reports the site returns a waiting card.
