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
