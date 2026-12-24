#!/usr/bin/env node
// Build the npm package entry points as plain JS (Node refuses to strip types
// for .ts files inside node_modules). Output: dist/npm/index.js + dist/npm/cli.js.
// Usage: node scripts/build-npm.mjs

import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "dist", "npm");

function findBun() {
  const candidates = [
    process.env.BUN_BIN,
    path.join(os.homedir(), ".local", "bin", "bun"),
    path.join(os.homedir(), ".bun", "bin", "bun"),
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
  console.error("err bun not found (set BUN_BIN or install Bun >=1.2); source check: node --test tests/*.test.ts");
  process.exit(2);
}

fs.mkdirSync(outDir, { recursive: true });
for (const [entry, out] of [
  ["src/index.ts", "index.js"],
  ["src/cli.ts", "cli.js"],
]) {
  const res = spawnSync(
    bun.bin,
    ["build", path.join(root, entry), "--target", "node", "--format", "esm", "--outfile", path.join(outDir, out)],
    { cwd: root, stdio: "inherit" },
  );
  if (res.status !== 0) process.exit(res.status ?? 1);
}

const cliPath = path.join(outDir, "cli.js");
let cli = fs.readFileSync(cliPath, "utf8");
if (!cli.startsWith("#!")) cli = "#!/usr/bin/env node\n" + cli;
fs.writeFileSync(cliPath, cli);
fs.chmodSync(cliPath, 0o755);

const size = (f) => (fs.statSync(path.join(outDir, f)).size / 1024).toFixed(0) + " kB";
console.log(`ok dist/npm/index.js ${size("index.js")} · dist/npm/cli.js ${size("cli.js")} (bun ${bun.version})`);
