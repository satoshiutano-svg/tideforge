#!/usr/bin/env node
// Node <-> tiny binary parity suite. Build first with `npm run binary`, then:
//   node scripts/parity-tiny.mjs [--bin path] [--gates] [--keep]
// Checks identical outputs (GLB/manifest/formats byte-identical, preview PNGs
// pixel-identical), CLI commands, spawned preview workers and MCP over stdio.
// --gates also enforces the Phase F speed gates (check <=1s, build <=2s, view <=5s).

import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const IS_WIN = process.platform === "win32";
const argv = process.argv.slice(2);
const flagValue = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const bin = path.resolve(ROOT, flagValue("--bin") ?? path.join("dist", IS_WIN ? "tideforge.exe" : "tideforge"));
const gates = argv.includes("--gates");
const keep = argv.includes("--keep");

if (!fs.existsSync(bin)) {
  console.error(`err tiny binary not found: ${bin} — run \`npm run binary\` first`);
  process.exit(2);
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), "tideforge-parity-"));
const tinyHome = path.join(work, "home");
fs.mkdirSync(tinyHome, { recursive: true });
const lessonsDir = path.join(work, "lessons");

const tinyEnv = IS_WIN
  ? {
      SystemRoot: process.env.SystemRoot || "C:\\Windows",
      TEMP: work,
      TMP: work,
      USERPROFILE: tinyHome,
      HOME: tinyHome,
    }
  : { PATH: "/usr/bin:/bin", HOME: tinyHome, TMPDIR: work };

const MAX_BUFFER = 64 * 1024 * 1024;

function runTiny(args, opts = {}) {
  const started = performance.now();
  const res = spawnSync(bin, args, {
    cwd: opts.cwd ?? ROOT,
    encoding: "utf8",
    env: { ...tinyEnv, ...(opts.env ?? {}) },
    input: opts.input,
    timeout: opts.timeout ?? 240_000,
    maxBuffer: MAX_BUFFER,
  });
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "", ms: performance.now() - started };
}

function runNode(args, opts = {}) {
  const started = performance.now();
  const res = spawnSync(process.execPath, [path.join(ROOT, "src", "cli.ts"), ...args], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, ...(opts.env ?? {}) },
    input: opts.input,
    timeout: opts.timeout ?? 240_000,
    maxBuffer: MAX_BUFFER,
  });
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "", ms: performance.now() - started };
}

function expect(cond, message) {
  if (!cond) throw new Error(message);
}

function normText(s) {
  // Windows: Node prints native backslash paths, the tiny binary prints '/'-normalized paths.
  return IS_WIN ? String(s).replace(/\\/g, "/") : String(s);
}

function sameText(a, b, label) {
  a = normText(a);
  b = normText(b);
  if (a === b) return `${label} identical (${a.length} chars)`;
  const i = [...a].findIndex((c, k) => c !== b[k]);
  throw new Error(`${label} differ at char ${i}: node=${JSON.stringify(a.slice(Math.max(0, i - 30), i + 60))} tiny=${JSON.stringify(b.slice(Math.max(0, i - 30), i + 60))}`);
}

function sameFile(fileA, fileB) {
  const a = fs.readFileSync(fileA);
  const b = fs.readFileSync(fileB);
  if (!a.equals(b)) throw new Error(`${path.basename(fileA)} differs (${a.length} vs ${b.length} bytes)`);
  return `${path.basename(fileA)} ${a.length}B`;
}

function pngRaw(buf) {
  expect(buf.subarray(0, 8).toString("hex") === "89504e470d0a1a0a", "not a PNG");
  let pos = 8;
  let w = 0;
  let h = 0;
  const idat = [];
  while (pos + 12 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString("ascii", pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      w = body.readUInt32BE(0);
      h = body.readUInt32BE(4);
    } else if (type === "IDAT") {
      idat.push(body);
    } else if (type === "IEND") {
      break;
    }
    pos += 12 + len;
  }
  return { w, h, raw: zlib.inflateSync(Buffer.concat(idat)) };
}

function samePixels(fileA, fileB) {
  const a = pngRaw(fs.readFileSync(fileA));
  const b = pngRaw(fs.readFileSync(fileB));
  expect(a.w === b.w && a.h === b.h, `${path.basename(fileA)} size ${a.w}x${a.h} vs ${b.w}x${b.h}`);
  expect(a.raw.equals(b.raw), `${path.basename(fileA)} pixel data differs`);
  return `${a.w}x${a.h} ${a.raw.length}B raw`;
}

function onlyFile(dir, ext) {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(ext));
  expect(files.length === 1, `expected one ${ext} in ${dir}, found ${files.join(", ") || "none"}`);
  return path.join(dir, files[0]);
}

const results = [];
function check(name, fn) {
  try {
    const detail = fn();
    results.push({ name, ok: true });
    console.log(`PASS ${name}${detail ? " — " + detail : ""}`);
  } catch (err) {
    results.push({ name, ok: false });
    console.log(`FAIL ${name} — ${err.message}`);
  }
}

// 1) Version
check("--version", () => {
  const n = runNode(["--version"]);
  const t = runTiny(["--version"]);
  expect(t.status === 0, `tiny exit ${t.status}: ${t.stderr}`);
  return sameText(n.stdout, t.stdout, "version output") + ` (${t.ms.toFixed(0)} ms)`;
});

// 2) check --json (sloop gate)
let checkMs = null;
check("check recipes/sloop_hull.ts --json", () => {
  const n = runNode(["check", "recipes/sloop_hull.ts", "--json"]);
  const t = runTiny(["check", "recipes/sloop_hull.ts", "--json"]);
  expect(t.status === 0, `tiny exit ${t.status}: ${t.stderr}`);
  checkMs = t.ms;
  return sameText(n.stdout, t.stdout, "check JSON") + ` (${t.ms.toFixed(0)} ms)`;
});

// 3) Default build (sloop gate): GLB + manifest byte-identical
let buildMs = null;
check("build sloop: GLB + manifest byte-identical", () => {
  const nodeOut = path.join(work, "sloop-node");
  const tinyOut = path.join(work, "sloop-tiny");
  const n = runNode(["build", "recipes/sloop_hull.ts", "--out", nodeOut]);
  expect(n.status === 0, `node build failed: ${n.stderr}`);
  const t = runTiny(["build", "recipes/sloop_hull.ts", "--out", tinyOut]);
  expect(t.status === 0, `tiny build failed: ${t.stderr}`);
  buildMs = t.ms;
  const parts = [sameFile(path.join(nodeOut, "sloop_hull.glb"), path.join(tinyOut, "sloop_hull.glb")), sameFile(path.join(nodeOut, "manifest.json"), path.join(tinyOut, "manifest.json"))];
  return parts.join(", ") + ` (${t.ms.toFixed(0)} ms)`;
});

// 4) All formats (lantern): every output byte-identical
const lanternNodeOut = path.join(work, "lantern-node");
const lanternTinyOut = path.join(work, "lantern-tiny");
check("build lantern --format all: 5 formats + manifest byte-identical", () => {
  const n = runNode(["build", "examples/lantern.ts", "--format", "all", "--out", lanternNodeOut]);
  expect(n.status === 0, `node build failed: ${n.stderr}`);
  const t = runTiny(["build", "examples/lantern.ts", "--format", "all", "--out", lanternTinyOut]);
  expect(t.status === 0, `tiny build failed: ${t.stderr}`);
  const files = ["lantern.glb", "lantern.gltf", "lantern.obj", "lantern.stl", "lantern.ply", "manifest.json"];
  return files.map((f) => sameFile(path.join(lanternNodeOut, f), path.join(lanternTinyOut, f))).join(", ");
});

// 5) All previews via spawned workers (parallel)
const previewNodeOut = path.join(work, "preview-node");
const previewTinyOut = path.join(work, "preview-tiny");
check("build lantern --preview all --fast (spawned workers): formats identical + previews pixel-identical", () => {
  const args = ["build", "examples/lantern.ts", "--format", "all", "--preview", "all", "--views-size", "512", "--hero-size", "512", "--sheet-tile", "280x200", "--fast"];
  const n = runNode([...args, "--out", previewNodeOut]);
  expect(n.status === 0, `node build failed: ${n.stderr}`);
  const t = runTiny([...args, "--out", previewTinyOut]);
  expect(t.status === 0, `tiny build failed: ${t.stderr}`);
  for (const f of ["lantern.glb", "manifest.json"]) sameFile(path.join(previewNodeOut, f), path.join(previewTinyOut, f));
  const pngs = ["views.png", "hero.png", "sheet.png", "diagnostics.png"];
  const details = pngs.map((f) => `${f} ${samePixels(path.join(previewNodeOut, f), path.join(previewTinyOut, f))}`);
  return details.join("; ") + ` (${t.ms.toFixed(0)} ms)`;
});

// 6) Parallel workers match serial rendering
check("preview views: spawned parallel workers == serial (pixel-identical)", () => {
  const serialOut = path.join(work, "views-serial");
  const t = runTiny(["build", "examples/lantern.ts", "--preview", "views", "--views-size", "512", "--fast", "--out", serialOut], {
    env: { TIDEFORGE_SERIAL_PREVIEWS: "1" },
  });
  expect(t.status === 0, `serial build failed: ${t.stderr}`);
  return samePixels(path.join(previewTinyOut, "views.png"), path.join(serialOut, "views.png"));
});

// 7) view command (single angle) - gate timing + pixel parity
let viewMs = null;
check("view examples/lantern.ts --size 256 --fast: pixel-identical", () => {
  const nodeOut = path.join(work, "view-node");
  const tinyOut = path.join(work, "view-tiny");
  const n = runNode(["view", "examples/lantern.ts", "--size", "256", "--fast", "--out", nodeOut]);
  expect(n.status === 0, `node view failed: ${n.stderr}`);
  const t = runTiny(["view", "examples/lantern.ts", "--size", "256", "--fast", "--out", tinyOut]);
  expect(t.status === 0, `tiny view failed: ${t.stderr}`);
  viewMs = t.ms;
  return samePixels(onlyFile(nodeOut, ".png"), onlyFile(tinyOut, ".png")) + ` (${t.ms.toFixed(0)} ms)`;
});

// 8) new templates
check("new --template (5 templates) identical + tiny checks them", () => {
  const genNode = path.join(work, "gen-node");
  const genTiny = path.join(work, "gen-tiny");
  const templates = ["prop", "furniture", "vehicle", "building", "character"];
  for (const tpl of templates) {
    const n = runNode(["new", `tpl_${tpl}`, "--template", tpl, "--out", genNode]);
    expect(n.status === 0, `node new ${tpl} failed: ${n.stderr}`);
    const t = runTiny(["new", `tpl_${tpl}`, "--template", tpl, "--out", genTiny]);
    expect(t.status === 0, `tiny new ${tpl} failed: ${t.stderr}`);
    sameFile(path.join(genNode, `tpl_${tpl}.ts`), path.join(genTiny, `tpl_${tpl}.ts`));
    const c = runTiny(["check", path.join(genTiny, `tpl_${tpl}.ts`)]);
    expect(c.status === 0, `tiny check tpl_${tpl}.ts failed: ${c.stdout}${c.stderr}`);
  }
  return `5 templates identical + check clean`;
});

// 9) skill output
check("skill list + skill tideforge text identical", () => {
  const a = sameText(runNode(["skill"]).stdout, runTiny(["skill"]).stdout, "skill list");
  const b = sameText(runNode(["skill", "tideforge"]).stdout, runTiny(["skill", "tideforge"]).stdout, "skill tideforge");
  return `${a}; ${b}`;
});

// 10) inspect --json
check("inspect lantern.glb --json identical", () => {
  const file = path.join(lanternTinyOut, "lantern.glb");
  const n = runNode(["inspect", file, "--json"]);
  const t = runTiny(["inspect", file, "--json"]);
  expect(t.status === 0, `tiny inspect failed: ${t.stderr}`);
  return sameText(n.stdout, t.stdout, "inspect JSON");
});

// 11) compare --json
check("compare node vs tiny build dirs --json identical (no deltas)", () => {
  const n = runNode(["compare", path.join(lanternNodeOut, "manifest.json"), path.join(lanternTinyOut, "manifest.json"), "--json"]);
  const t = runTiny(["compare", path.join(lanternNodeOut, "manifest.json"), path.join(lanternTinyOut, "manifest.json"), "--json"]);
  expect(t.status === 0, `tiny compare failed: ${t.stderr}`);
  return sameText(n.stdout, t.stdout, "compare JSON");
});

// 12) learn list with a shared empty lessons dir
check("learn list identical", () => {
  const env = { TIDEFORGE_HOME: lessonsDir };
  const n = runNode(["learn", "list"], { env });
  const t = runTiny(["learn", "list"], { env });
  expect(t.status === 0, `tiny learn list failed: ${t.stderr}`);
  return sameText(n.stdout, t.stdout, "learn list");
});

// 13) mcp over stdio (readline path)
check("mcp stdio: initialize + tools/list + tideforge_check identical", () => {
  const input = [
    JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "parity", version: "1" } } }),
    JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
    JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "tideforge_check", arguments: { recipe: "examples/lantern.ts" } } }),
  ].join("\n") + "\n";
  const n = runNode(["mcp"], { input, timeout: 60_000 });
  const t = runTiny(["mcp"], { input, timeout: 60_000 });
  expect(t.status === 0, `tiny mcp exit ${t.status}: ${t.stderr}`);
  expect(n.status === 0, `node mcp exit ${n.status}: ${n.stderr}`);
  const tinylines = t.stdout.trim().split("\n").length;
  expect(tinylines === 3, `expected 3 MCP responses, got ${tinylines}`);
  return sameText(n.stdout, t.stdout, "MCP responses");
});

// 14) error path
check("error path: check missing.ts exits nonzero with same message", () => {
  const n = runNode(["check", "definitely_missing.ts"]);
  const t = runTiny(["check", "definitely_missing.ts"]);
  expect(n.status !== 0 && t.status !== 0, `expected nonzero exits, got node=${n.status} tiny=${t.status}`);
  expect(t.status === n.status, `exit codes differ: node=${n.status} tiny=${t.status}`);
  return sameText((n.stdout + n.stderr).trim(), (t.stdout + t.stderr).trim(), "error message");
});

// Summary + gates
const size = fs.statSync(bin).size;
const sizeMB = size / (1024 * 1024);
const failed = results.filter((r) => !r.ok).length;
console.log("");
console.log(`binary: ${path.relative(ROOT, bin)} ${sizeMB.toFixed(2)} MB (${size} bytes)`);
const timingBits = [
  checkMs !== null ? `check ${(checkMs / 1000).toFixed(2)}s` : null,
  buildMs !== null ? `build ${(buildMs / 1000).toFixed(2)}s` : null,
  viewMs !== null ? `view ${(viewMs / 1000).toFixed(2)}s` : null,
].filter(Boolean);
if (timingBits.length) console.log(`timings: ${timingBits.join(" · ")}`);

let gateFailures = 0;
if (gates) {
  const gate = (name, ms, limit) => {
    const ok = ms !== null && ms <= limit;
    if (!ok) gateFailures++;
    console.log(`${ok ? "PASS" : "FAIL"} gate ${name}: ${ms === null ? "n/a" : (ms / 1000).toFixed(2) + "s"} (limit ${limit / 1000}s)`);
  };
  const sizeOk = size <= 20 * 1024 * 1024;
  if (!sizeOk) gateFailures++;
  console.log(`${sizeOk ? "PASS" : "FAIL"} gate size: ${sizeMB.toFixed(2)} MB (limit 20 MB)`);
  gate("check", checkMs, 1000);
  gate("build", buildMs, 2000);
  gate("view", viewMs, 5000);
}

if (!keep) fs.rmSync(work, { recursive: true, force: true });
else console.log(`kept: ${work}`);

if (failed || gateFailures) {
  console.log(`FAIL ${failed} parity check(s), ${gateFailures} gate(s) failed — ${results.length} checks run`);
  process.exit(1);
}
console.log(`PASS ${results.length} parity checks${gates ? " + 4 gates" : ""}`);
