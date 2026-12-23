#!/usr/bin/env node
// Build the self-contained `tideforge` executable (Bun compile: no Node needed at runtime).
// Usage: node scripts/build-binary.mjs [--out path]

import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const outIdx = args.indexOf("--out");
const outFile = path.resolve(root, outIdx >= 0 && args[outIdx + 1] ? args[outIdx + 1] : "dist/tideforge");
const entry = path.join(root, "src", "cli.ts");

function findBun() {
  const candidates = [
    process.env.BUN_BIN,
    path.join(os.homedir(), ".local", "bin", "bun"),
    "bun",
  ].filter(Boolean);
  for (const c of candidates) {
    const probe = spawnSync(c, ["--version"], { encoding: "utf8" });
    if (probe.status === 0) return { bin: c, version: probe.stdout.trim() };
  }
  return null;
}

const bun = findBun();
if (!bun) {
  console.error("err bun not found (set BUN_BIN or install Bun >=1.2); Node-only fallback: run source with `node src/cli.ts`");
  process.exit(2);
}

fs.mkdirSync(path.dirname(outFile), { recursive: true });
console.log(`building single binary with bun ${bun.version} → ${path.relative(root, outFile)}`);
const res = spawnSync(bun.bin, ["build", entry, "--compile", "--outfile", outFile], {
  cwd: root,
  stdio: "inherit",
});
if (res.status !== 0) process.exit(res.status ?? 1);
fs.chmodSync(outFile, 0o755);

// Smoke test: version + help must work with an empty environment (no Node on PATH).
const smoke = spawnSync(outFile, ["--version"], {
  encoding: "utf8",
  env: { PATH: "/usr/bin:/bin", HOME: os.tmpdir() },
});
if (smoke.status !== 0) {
  console.error(`err binary smoke test failed: ${smoke.stderr || smoke.stdout}`);
  process.exit(1);
}
const size = fs.statSync(outFile).size;
console.log(`ok ${path.relative(root, outFile)} ${(size / (1024 * 1024)).toFixed(1)} MB · ${smoke.stdout.trim()}`);
