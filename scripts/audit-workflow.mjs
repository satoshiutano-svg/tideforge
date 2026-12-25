#!/usr/bin/env node
// Workflow efficiency audit: proves the fast path needs one skill and few steps,
// and locks template quality (textures, parts, clean checks) without touching renderer output.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI = path.join(ROOT, "src", "cli.ts");
const NODE = process.execPath;
const TEMPLATES = ["lantern", "bench", "crate", "house"];

const BUDGETS = {
  frontSkillBytes: 10_600,
  totalSkillBytes: 43_200,
  quickLines: 3,
  quickBytes: 600,
  checkBytes: 200,
  quickMs: 15000,
  minTexturedMaterials: 3,
  minParts: 10,
  minTriangles: 500,
};

let failed = 0;
function check(label, ok, detail) {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
}

function run(args, cwd, timeout = 120000) {
  const started = performance.now();
  const res = spawnSync(NODE, [CLI, ...args], { cwd, encoding: "utf8", timeout, maxBuffer: 16 * 1024 * 1024 });
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "", ms: Math.round(performance.now() - started) };
}

const tokens = (bytes) => Math.ceil(bytes / 4);
const kb = (b) => `${(b / 1024).toFixed(2)}KB (~${(tokens(b) / 1000).toFixed(2)}k tok)`;

// 1. Skill token budgets — fast path is one skill load.
const skillDir = path.join(ROOT, "skills");
const names = fs.readdirSync(skillDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const sizes = Object.fromEntries(names.map((n) => [n, fs.statSync(path.join(skillDir, n, "SKILL.md")).size]));
const frontBytes = sizes.tideforge;
const totalBytes = Object.values(sizes).reduce((a, b) => a + b, 0);
console.log(`Workflow audit — skills: front door ${kb(frontBytes)} · all ${names.length} ${kb(totalBytes)}`);
check("front-door skill fits one-load budget", frontBytes <= BUDGETS.frontSkillBytes, `${frontBytes} ≤ ${BUDGETS.frontSkillBytes} bytes`);
check("all skills total budget", totalBytes <= BUDGETS.totalSkillBytes, `${totalBytes} ≤ ${BUDGETS.totalSkillBytes} bytes`);

const work = fs.mkdtempSync(path.join(os.tmpdir(), "tideforge-audit-"));
try {
  const home = path.join(work, "home");
  fs.mkdirSync(home, { recursive: true });
  const env = { ...process.env, HOME: home, TIDEFORGE_HOME: path.join(home, ".tideforge") };

  // 2. Every template scaffolds, builds clean and has real textured parts.
  for (const tpl of TEMPLATES) {
    const name = `audit_${tpl}`;
    const made = spawnSync(NODE, [CLI, "new", tpl, name], { cwd: work, encoding: "utf8", env });
    if (made.status !== 0) {
      check(`template ${tpl} scaffolds`, false, (made.stderr || made.stdout).trim());
      continue;
    }
    const built = spawnSync(NODE, [CLI, "build", `recipes/${name}.ts`, "--out", `out/${name}`], { cwd: work, encoding: "utf8", env });
    const glb = path.join(work, "out", name, `${name}.glb`);
    if (built.status !== 0 || !fs.existsSync(glb)) {
      check(`template ${tpl} builds clean`, false, (built.stderr || built.stdout).trim().slice(0, 200));
      continue;
    }
    const insp = spawnSync(NODE, [CLI, "inspect", glb, "--json"], { cwd: work, encoding: "utf8", env });
    let info;
    try { info = JSON.parse(insp.stdout); } catch { info = null; }
    const textured = (info?.materials ?? []).filter((m) => m.hasTexture).length;
    const parts = info?.stats?.parts ?? 0;
    const tris = info?.stats?.triangles ?? 0;
    const errors = (info?.gremlins ?? []).filter((g) => g.severity === "error").length;
    const ok = Boolean(info?.ok) && errors === 0 && textured >= BUDGETS.minTexturedMaterials && parts >= BUDGETS.minParts && tris >= BUDGETS.minTriangles;
    check(
      `template ${tpl} quality`,
      ok,
      `${tris}t · ${parts} parts · ${textured} textured materials · ${errors} errors`,
    );
  }

  // 3. Fast path: one command scaffolds + builds + previews, one preview to open.
  const quick = run(["new", "lantern", "audit_fast", "--quick"], work);
  const outDir = path.join(work, "out", "audit_fast");
  const lines = quick.stdout.trim().split("\n");
  const quickLines = lines.slice(1); // first line is the `new ...` confirmation
  const quickText = quickLines.join("\n");
  const quickBytes = Buffer.byteLength(quickText);
  const png = path.join(outDir, "views.png");
  let pngOk = false;
  let pngDims = "";
  if (fs.existsSync(png)) {
    const buf = fs.readFileSync(png);
    pngOk = buf.subarray(0, 4).toString("hex") === "89504e47";
    pngDims = `${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)}`;
  }
  check("fast path new --quick exits 0 with 4 terse lines", quick.status === 0 && lines.length === 4, `${lines.length} lines, ${quick.ms}ms`);
  check("quick output budget", quickLines.length <= BUDGETS.quickLines && quickBytes <= BUDGETS.quickBytes, `${quickLines.length} lines / ${quickBytes} bytes`);
  check("fast path artifacts", fs.existsSync(path.join(outDir, "audit_fast.glb")) && pngOk && pngDims === "1024x1024", `GLB + ${pngDims} views.png`);
  check("fast path speed (source)", quick.ms <= BUDGETS.quickMs, `${quick.ms}ms ≤ ${BUDGETS.quickMs}ms`);

  // 4. Check output stays one terse line.
  const chk = run(["check", "recipes/audit_lantern.ts"], work);
  const chkBytes = Buffer.byteLength(chk.stdout);
  check("check output budget", chk.status === 0 && chk.stdout.trim().split("\n").length === 1 && chkBytes <= BUDGETS.checkBytes, `${chkBytes} bytes`);

  console.log("");
  console.log(`fast path: 1 skill (${kb(frontBytes)}) · 1 scaffold+build command · 1 preview open · 1 fix pass · 1 final report`);
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}

console.log(failed ? `FAIL ${failed} workflow audit check(s)` : "PASS workflow audit");
process.exit(failed ? 1 : 0);
