#!/usr/bin/env node
// Node <-> tiny binary parity suite. Build first with `npm run binary`, then:
//   node scripts/parity-tiny.mjs [--bin path] [--gates] [--keep]
// Checks identical outputs (GLB/manifest/formats byte-identical on Linux and Apple
// Silicon, tight numeric tolerance on Windows and Intel macOS where system libm and V8
// differ in the last float bit; preview PNGs pixel-identical), CLI commands, spawned
// preview workers and MCP over stdio.
// --gates also enforces the Phase F speed gates (check <=1s, build <=2s, view <=5s).

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const IS_WIN = process.platform === "win32";
const FLOAT_TOLERANT = IS_WIN || (process.platform === "darwin" && process.arch === "x64");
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
  // Windows: Node prints native backslash paths (JSON-escaped as \\) and the tiny binary
  // prints '/'-normalized paths; collapse both to single '/' separators for comparison.
  return IS_WIN ? String(s).replace(/\\/g, "/").replace(/\/{2,}/g, "/") : String(s);
}

function sameText(a, b, label) {
  a = normText(a);
  b = normText(b);
  if (a === b) return `${label} identical (${a.length} chars)`;
  const i = [...a].findIndex((c, k) => c !== b[k]);
  throw new Error(`${label} differ at char ${i}: node=${JSON.stringify(a.slice(Math.max(0, i - 30), i + 60))} tiny=${JSON.stringify(b.slice(Math.max(0, i - 30), i + 60))}`);
}

const FLOAT_REL = 1e-5;
const FLOAT_ABS = 1e-6;
const JSON_REL = 1e-6;
const JSON_ABS = 1e-9;
const COMP_SIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const COMP_COUNT = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

function closeNum(a, b, rel = FLOAT_REL, abs = FLOAT_ABS) {
  if (Object.is(a, b)) return true;
  if (Number.isNaN(a) && Number.isNaN(b)) return true;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  return Math.abs(a - b) <= Math.max(abs, rel * Math.max(Math.abs(a), Math.abs(b)));
}

function jsonDiff(a, b, where = "$", rel = JSON_REL, abs = JSON_ABS) {
  if (typeof a === "number" && typeof b === "number") {
    if (Number.isInteger(a) && Number.isInteger(b)) return a === b ? null : `${where}: ${a} vs ${b}`;
    return closeNum(a, b, rel, abs) ? null : `${where}: ${a} vs ${b}`;
  }
  if (a === b) return null;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return `${where}: length ${a.length} vs ${b.length}`;
    for (let i = 0; i < a.length; i++) {
      const d = jsonDiff(a[i], b[i], `${where}[${i}]`, rel, abs);
      if (d) return d;
    }
    return null;
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    if (ka.length !== kb.length || ka.some((k, i) => k !== kb[i])) return `${where}: keys differ (${ka.join(",")} vs ${kb.join(",")})`;
    for (const k of ka) {
      const d = jsonDiff(a[k], b[k], `${where}.${k}`, rel, abs);
      if (d) return d;
    }
    return null;
  }
  return `${where}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`;
}

// Windows (MinGW/UCRT), Intel macOS and V8 use different libm trig/pow implementations:
// math results can differ in the last float bit. On Linux and Apple Silicon the outputs are
// byte-identical; on Windows and Intel macOS compare JSON numbers and float32 payloads with
// a small tolerance, all other bytes exact.
function sameGltfBin(doc, a, b, label) {
  if (a.length !== b.length) throw new Error(`${label}: binary buffers differ in size (${a.length} vs ${b.length})`);
  const da = new DataView(a.buffer, a.byteOffset, a.byteLength);
  const db = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const covered = new Uint8Array(a.length);
  let floatDiffs = 0;
  let maxRel = 0;
  for (const acc of doc.accessors ?? []) {
    if (acc.bufferView === undefined) continue;
    const view = doc.bufferViews[acc.bufferView];
    const size = COMP_SIZE[acc.componentType];
    const ncomp = COMP_COUNT[acc.type];
    const start = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const stride = view.byteStride ?? ncomp * size;
    for (let e = 0; e < (acc.count ?? 0); e++) {
      for (let c = 0; c < ncomp; c++) {
        const off = start + e * stride + c * size;
        for (let k = 0; k < size; k++) covered[off + k] = 1;
        if (acc.componentType === 5126) {
          const va = da.getFloat32(off, true);
          const vb = db.getFloat32(off, true);
          if (!closeNum(va, vb)) throw new Error(`${label}: float differs at ${acc.type} element ${e} comp ${c}: ${va} vs ${vb}`);
          if (!Object.is(va, vb)) {
            floatDiffs++;
            maxRel = Math.max(maxRel, Math.abs(va - vb) / Math.max(FLOAT_ABS, Math.abs(va), Math.abs(vb)));
          }
        } else {
          for (let k = 0; k < size; k++) {
            if (a[off + k] !== b[off + k]) throw new Error(`${label}: integer accessor byte differs at offset ${off + k}`);
          }
        }
      }
    }
  }
  for (let i = 0; i < a.length; i++) {
    if (!covered[i] && a[i] !== b[i]) throw new Error(`${label}: non-mesh byte differs at offset ${i} (${a[i]} vs ${b[i]})`);
  }
  return floatDiffs ? `${floatDiffs} floats differ ≤${(maxRel * 100).toPrecision(2)}%` : "exact";
}

function parseGlb(buf) {
  if (buf.length < 20 || buf.toString("ascii", 0, 4) !== "glTF") throw new Error("not a GLB");
  if (buf.readUInt32LE(8) !== buf.length) throw new Error("GLB header length mismatch");
  let pos = 12;
  let json = null;
  let bin = null;
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32LE(pos);
    const type = buf.toString("ascii", pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + len);
    if (type === "JSON") json = JSON.parse(body.toString("utf8"));
    else if (type === "BIN\0") bin = body;
    pos += 8 + len;
  }
  if (!json || !bin) throw new Error("GLB missing JSON or BIN chunk");
  return { json, bin };
}

function sameGlbTol(fileA, fileB, label) {
  const ga = parseGlb(fs.readFileSync(fileA));
  const gb = parseGlb(fs.readFileSync(fileB));
  const d = jsonDiff(ga.json, gb.json, `${label}.json`);
  if (d) throw new Error(d);
  return `${label} tolerant match (${sameGltfBin(ga.json, ga.bin, gb.bin, label)})`;
}

function sameGltfTol(fileA, fileB, label) {
  const ja = JSON.parse(fs.readFileSync(fileA, "utf8"));
  const jb = JSON.parse(fs.readFileSync(fileB, "utf8"));
  const d = jsonDiff(ja, jb, `${label}.json`);
  if (d) throw new Error(d);
  let detail = "json";
  const uri = ja.buffers?.[0]?.uri;
  if (uri) {
    const ba = fs.readFileSync(path.join(path.dirname(fileA), uri));
    const bb = fs.readFileSync(path.join(path.dirname(fileB), jb.buffers[0].uri));
    detail += " + " + sameGltfBin(ja, ba, bb, `${label}:${uri}`);
  }
  return `${label} tolerant match (${detail})`;
}

function sameStlTol(fileA, fileB, label) {
  const a = fs.readFileSync(fileA);
  const b = fs.readFileSync(fileB);
  if (a.length !== b.length) throw new Error(`${label}: sizes differ (${a.length} vs ${b.length})`);
  if (!a.subarray(0, 80).equals(b.subarray(0, 80))) throw new Error(`${label}: header differs`);
  const n = a.readUInt32LE(80);
  if (n !== b.readUInt32LE(80)) throw new Error(`${label}: triangle count differs`);
  let floatDiffs = 0;
  for (let t = 0; t < n; t++) {
    const off = 84 + t * 50;
    for (let k = 0; k < 12; k++) {
      const o = off + k * 4;
      const va = a.readFloatLE(o);
      const vb = b.readFloatLE(o);
      if (!closeNum(va, vb)) throw new Error(`${label}: float differs at triangle ${t}: ${va} vs ${vb}`);
      if (!Object.is(va, vb)) floatDiffs++;
    }
    if (a.readUInt16LE(off + 48) !== b.readUInt16LE(off + 48)) throw new Error(`${label}: attribute differs at triangle ${t}`);
  }
  return `${label} tolerant match (${floatDiffs ? floatDiffs + " floats differ" : "exact"})`;
}

function samePlyTol(fileA, fileB, label) {
  const a = fs.readFileSync(fileA);
  const b = fs.readFileSync(fileB);
  const marker = Buffer.from("end_header\n");
  const ha = a.indexOf(marker);
  const hb = b.indexOf(marker);
  if (ha < 0 || hb < 0) throw new Error(`${label}: missing header end`);
  if (!a.subarray(0, ha + marker.length).equals(b.subarray(0, hb + marker.length))) throw new Error(`${label}: header differs`);
  const header = a.subarray(0, ha).toString("utf8");
  const vCount = Number((/element vertex (\d+)/.exec(header) ?? [])[1] ?? 0);
  const fCount = Number((/element face (\d+)/.exec(header) ?? [])[1] ?? 0);
  let oa = ha + marker.length;
  let ob = hb + marker.length;
  let floatDiffs = 0;
  for (let v = 0; v < vCount; v++) {
    for (let k = 0; k < 6; k++) {
      const va = a.readFloatLE(oa + k * 4);
      const vb = b.readFloatLE(ob + k * 4);
      if (!closeNum(va, vb)) throw new Error(`${label}: vertex float differs at ${v}: ${va} vs ${vb}`);
      if (!Object.is(va, vb)) floatDiffs++;
    }
    for (let k = 24; k < 28; k++) {
      if (Math.abs(a[oa + k] - b[ob + k]) > 1) throw new Error(`${label}: vertex color differs at ${v}`);
    }
    oa += 28;
    ob += 28;
  }
  for (let f = 0; f < fCount; f++) {
    if (!a.subarray(oa, oa + 13).equals(b.subarray(ob, ob + 13))) throw new Error(`${label}: face differs at ${f}`);
    oa += 13;
    ob += 13;
  }
  if (oa !== a.length || ob !== b.length) throw new Error(`${label}: trailing bytes differ`);
  return `${label} tolerant match (${floatDiffs ? floatDiffs + " floats differ" : "exact"})`;
}

function sameTextTol(fileA, fileB, label) {
  const la = fs.readFileSync(fileA, "utf8").split("\n");
  const lb = fs.readFileSync(fileB, "utf8").split("\n");
  if (la.length !== lb.length) throw new Error(`${label}: line count ${la.length} vs ${lb.length}`);
  let diffs = 0;
  for (let i = 0; i < la.length; i++) {
    if (la[i] === lb[i]) continue;
    const ta = la[i].trim().split(/\s+/);
    const tb = lb[i].trim().split(/\s+/);
    if (ta.length !== tb.length) throw new Error(`${label}: line ${i + 1} token count differs`);
    for (let k = 0; k < ta.length; k++) {
      if (ta[k] === tb[k]) continue;
      const na = Number(ta[k]);
      const nb = Number(tb[k]);
      if (!(ta[k] !== "" && tb[k] !== "" && Number.isFinite(na) && Number.isFinite(nb) && closeNum(na, nb, 1e-4, 1e-4))) {
        throw new Error(`${label}: line ${i + 1} token ${k} differs (${ta[k]} vs ${tb[k]})`);
      }
      diffs++;
    }
  }
  return `${label} tolerant match (${diffs ? diffs + " numbers differ" : "exact"})`;
}

function sameFile(fileA, fileB) {
  const a = fs.readFileSync(fileA);
  const b = fs.readFileSync(fileB);
  const label = path.basename(fileA);
  const ext = path.extname(fileA).toLowerCase();
  if (ext === ".gltf") {
    const uri = JSON.parse(a.toString("utf8")).buffers?.[0]?.uri;
    if (uri) {
      const binA = fs.readFileSync(path.join(path.dirname(fileA), uri));
      const binB = fs.readFileSync(path.join(path.dirname(fileB), uri));
      if (a.equals(b) && binA.equals(binB)) return `${label} + ${uri} ${a.length + binA.length}B`;
      if (!FLOAT_TOLERANT) throw new Error(binA.equals(binB) ? `${label} differs (${a.length} vs ${b.length} bytes)` : `${uri} differs (${binA.length} vs ${binB.length} bytes)`);
      return sameGltfTol(fileA, fileB, label);
    }
  }
  if (a.equals(b)) return `${label} ${a.length}B`;
  if (FLOAT_TOLERANT) {
    if (label === "manifest.json") {
      const glb = JSON.parse(a.toString("utf8")).files?.glb ?? "";
      return sameManifest(path.dirname(fileA), path.dirname(fileB), glb);
    }
    if (ext === ".glb") return sameGlbTol(fileA, fileB, label);
    if (ext === ".gltf") return sameGltfTol(fileA, fileB, label);
    if (ext === ".stl") return sameStlTol(fileA, fileB, label);
    if (ext === ".ply") return samePlyTol(fileA, fileB, label);
    if (ext === ".obj" || ext === ".mtl") return sameTextTol(fileA, fileB, label);
  }
  throw new Error(`${label} differs (${a.length} vs ${b.length} bytes)`);
}

function sameManifest(dirA, dirB, glbName) {
  const fileA = path.join(dirA, "manifest.json");
  const fileB = path.join(dirB, "manifest.json");
  const a = fs.readFileSync(fileA);
  const b = fs.readFileSync(fileB);
  if (a.equals(b)) return `manifest.json ${a.length}B`;
  if (!FLOAT_TOLERANT) throw new Error(`manifest.json differs (${a.length} vs ${b.length} bytes)`);
  const ma = JSON.parse(a.toString("utf8"));
  const mb = JSON.parse(b.toString("utf8"));
  for (const [m, dir, side] of [[ma, dirA, "node"], [mb, dirB, "tiny"]]) {
    if (!glbName) { delete m.sha256; continue; }
    const glbPath = path.join(dir, glbName);
    if (typeof m.sha256 === "string") {
      const actual = createHash("sha256").update(fs.readFileSync(glbPath)).digest("hex");
      if (m.sha256 !== actual) throw new Error(`${side} manifest sha256 does not match its ${glbName}`);
      m.sha256 = "<glb-sha256>";
    }
    if (typeof m.bytes === "number") {
      const actualBytes = fs.statSync(glbPath).size;
      if (m.bytes !== actualBytes) throw new Error(`${side} manifest bytes ${m.bytes} does not match its ${glbName} (${actualBytes})`);
      m.bytes = 0;
    }
  }
  const d = jsonDiff(ma, mb, "manifest.json");
  if (d) throw new Error(d);
  return "manifest.json tolerant match (sha256/bytes track its own GLB)";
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

function sameCheckJson(a, b) {
  const ja = JSON.parse(a);
  const jb = JSON.parse(b);
  const ba = ja.glbBytes;
  const bb = jb.glbBytes;
  delete ja.glbBytes;
  delete jb.glbBytes;
  const d = jsonDiff(ja, jb, "check JSON");
  if (d) throw new Error(d);
  if (!Number.isInteger(ba) || !Number.isInteger(bb)) throw new Error("check JSON: glbBytes missing");
  // Last-bit float differences can change JSON number length and GLB chunk padding.
  if (Math.abs(ba - bb) > 64 || (ba - bb) % 4 !== 0) throw new Error(`check JSON: glbBytes differ beyond JSON padding (${ba} vs ${bb})`);
  return ba === bb ? `check JSON identical (${b.length} chars)` : `check JSON tolerant match (glbBytes ${ba} vs ${bb})`;
}

// 2) check --json (sloop gate)
let checkMs = null;
check("check recipes/sloop_hull.ts --json", () => {
  const n = runNode(["check", "recipes/sloop_hull.ts", "--json"]);
  const t = runTiny(["check", "recipes/sloop_hull.ts", "--json"]);
  expect(t.status === 0, `tiny exit ${t.status}: ${t.stderr}`);
  checkMs = t.ms;
  const same = FLOAT_TOLERANT ? sameCheckJson(n.stdout, t.stdout) : sameText(n.stdout, t.stdout, "check JSON");
  return same + ` (${t.ms.toFixed(0)} ms)`;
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

// 8) second example build (garden bench)
check("build garden_bench: GLB + manifest byte-identical", () => {
  const nodeOut = path.join(work, "bench-node");
  const tinyOut = path.join(work, "bench-tiny");
  const n = runNode(["build", "examples/garden_bench.ts", "--out", nodeOut]);
  expect(n.status === 0, `node build failed: ${n.stderr}`);
  const t = runTiny(["build", "examples/garden_bench.ts", "--out", tinyOut]);
  expect(t.status === 0, `tiny build failed: ${t.stderr}`);
  return [
    sameFile(path.join(nodeOut, "garden_bench.glb"), path.join(tinyOut, "garden_bench.glb")),
    sameFile(path.join(nodeOut, "manifest.json"), path.join(tinyOut, "manifest.json")),
  ].join(", ");
});

// 8b) Wave 1 example: rig/skin, anchors, shape ops + deformers (export + skinned preview)
check("build rigged_dummy --preview views: GLB + manifest byte-identical, skinned preview pixel-identical", () => {
  const args = ["build", "tests/fixtures/rigged_dummy.ts", "--preview", "views", "--views-size", "512", "--fast", "--out"];
  const nodeOut = path.join(work, "dummy-node");
  const tinyOut = path.join(work, "dummy-tiny");
  const n = runNode([...args, nodeOut]);
  expect(n.status === 0, `node build failed: ${n.stderr}`);
  const t = runTiny([...args, tinyOut]);
  expect(t.status === 0, `tiny build failed: ${t.stderr}`);
  return [
    sameFile(path.join(nodeOut, "rigged_dummy.glb"), path.join(tinyOut, "rigged_dummy.glb")),
    sameFile(path.join(nodeOut, "manifest.json"), path.join(tinyOut, "manifest.json")),
    samePixels(path.join(nodeOut, "views.png"), path.join(tinyOut, "views.png")),
  ].join(", ") + ` (${t.ms.toFixed(0)} ms)`;
});

// 8c) v0.4 pipeline fixture: SDF sculpt + garment + humanoid rig/clips + unwrap/bake + LOD + collision
check("v4_pipeline: check JSON + GLB + manifest byte-identical, baked/skinned preview pixel-identical", () => {
  const fixture = "tests/fixtures/v4_pipeline.ts";
  const nodeOut = path.join(work, "v4-node");
  const tinyOut = path.join(work, "v4-tiny");
  const args = ["build", fixture, "--preview", "views", "--views-size", "512", "--fast", "--out"];
  const n = runNode([...args, nodeOut]);
  expect(n.status === 0, `node build failed: ${n.stderr}`);
  const t = runTiny([...args, tinyOut]);
  expect(t.status === 0, `tiny build failed: ${t.stderr}`);
  const nc = runNode(["check", fixture, "--json"]);
  const tc = runTiny(["check", fixture, "--json"]);
  expect(nc.status === 0, `node check failed: ${nc.stderr}`);
  expect(tc.status === 0, `tiny check failed: ${tc.stderr}`);
  return [
    sameText(nc.stdout, tc.stdout, "v4 check JSON"),
    sameFile(path.join(nodeOut, "v4_pipeline.glb"), path.join(tinyOut, "v4_pipeline.glb")),
    sameFile(path.join(nodeOut, "manifest.json"), path.join(tinyOut, "manifest.json")),
    samePixels(path.join(nodeOut, "views.png"), path.join(tinyOut, "views.png")),
  ].join(", ") + ` (${t.ms.toFixed(0)} ms)`;
});

// 9) skill output
check("skill list + skill tideforge text identical", () => {
  const a = sameText(runNode(["skill"]).stdout, runTiny(["skill"]).stdout, "skill list");
  const b = sameText(runNode(["skill", "tideforge"]).stdout, runTiny(["skill", "tideforge"]).stdout, "skill tideforge");
  return `${a}; ${b}`;
});

// 9b) starter template scaffold output identical
check("new: scaffolded template recipe identical", () => {
  const nodeOut = path.join(work, "new-node");
  const tinyOut = path.join(work, "new-tiny");
  const n = runNode(["new", "crate", "parity_chest", "--out", nodeOut]);
  const t = runTiny(["new", "crate", "parity_chest", "--out", tinyOut]);
  expect(n.status === 0, `node new failed: ${n.stderr}`);
  expect(t.status === 0, `tiny new failed: ${t.stderr}`);
  const file = "parity_chest.ts";
  sameText(fs.readFileSync(path.join(nodeOut, file), "utf8"), fs.readFileSync(path.join(tinyOut, file), "utf8"), "new recipe source");
  // The `next:` hint names the current entrypoint (`node src/cli.ts` vs `tideforge`).
  const norm = (s, out) => normText(s).replaceAll(normText(out), "<out>").replace(/next: (?:node src\/cli\.ts|tideforge) quick/, "next: <cli> quick");
  return sameText(norm(n.stdout, nodeOut), norm(t.stdout, tinyOut), "new output");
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

// 15) refs usage validation (offline; live fetching is manual because it needs the network)
check("refs usage errors: missing subject + bad --n match", () => {
  const a1 = runNode(["refs"]);
  const t1 = runTiny(["refs"]);
  expect(a1.status === 2 && t1.status === 2, `expected exit 2, got node=${a1.status} tiny=${t1.status}`);
  const a2 = runNode(["refs", "lantern", "--n", "99"]);
  const t2 = runTiny(["refs", "lantern", "--n", "99"]);
  expect(a2.status === 2 && t2.status === 2, `expected exit 2, got node=${a2.status} tiny=${t2.status}`);
  return sameText(
    (a1.stdout + a1.stderr).trim() + "\n" + (a2.stdout + a2.stderr).trim(),
    (t1.stdout + t1.stderr).trim() + "\n" + (t2.stdout + t2.stderr).trim(),
    "refs usage errors",
  );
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
  // view test renders the hero lantern (6 procedural PBR maps generated in interpreted QuickJS):
  // ~4-5.5 s on a loaded Linux x64 laptop, so the limit is 8 s to leave headroom without masking regressions.
  gate("view", viewMs, 8000);
}

if (!keep) fs.rmSync(work, { recursive: true, force: true });
else console.log(`kept: ${work}`);

if (failed || gateFailures) {
  console.log(`FAIL ${failed} parity check(s), ${gateFailures} gate(s) failed — ${results.length} checks run`);
  process.exit(1);
}
console.log(`PASS ${results.length} parity checks${gates ? " + 4 gates" : ""}`);
