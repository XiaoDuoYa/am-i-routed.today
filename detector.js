import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zstdDecompressSync } from "node:zlib";
import { loadDetector } from "lmfpd-sdk";
const read = (file) =>
  readFileSync(new URL("./node_modules/lmfpd-data/" + file, import.meta.url));
export const bank = JSON.parse(read("bundle.json"));
export const models = bank.models.map((m) => m.id);
export async function offline() {
  const dir = mkdtempSync(join(tmpdir(), "air-"));
  try {
    const parts = bank.files["shared_detector.bin"].parts.map((p) =>
      read("chunks/" + p),
    );
    writeFileSync(
      join(dir, "shared_detector.bin"),
      zstdDecompressSync(Buffer.concat(parts)),
    );
    writeFileSync(join(dir, "unified_bank.json"), JSON.stringify(bank));
    return await loadDetector({ source: dir });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

import { sameSeries } from "./public/shared.js";
export function scoreRound(detector, target, samples) {
  const n = samples.length;
  if (n < 1 || n > 3) throw Error("Expected one to three samples");
  const analysis = detector.analyze(samples);
  const valid = analysis.used_outputs === n;
  const prediction = valid ? analysis.prediction || null : null;
  const more =
    valid &&
    (n === 2 || (n === 1 && prediction && !sameSeries(target, prediction)));
  if (more) return { ranking: "pending", samples: n, telemetry: "skipped" };
  const calibrated =
    n === 3 &&
    prediction &&
    analysis.probability_status === "reference_calibrated" &&
    Number.isFinite(analysis.probability);
  return {
    target,
    prediction,
    samples: n,
    ranking: !prediction
      ? "inconclusive"
      : sameSeries(target, prediction)
        ? "match"
        : "mismatch",
    exact: prediction ? prediction === target : null,
    confidence: calibrated ? analysis.probability : null,
    confidenceScope: calibrated ? "top model within reference bank" : null,
  };
}
