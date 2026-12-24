import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  addLesson, approveLesson, evaluateLessons, listLessons, rejectLesson, revertLessons, lessonsPrompt,
} from "../src/learn.ts";
import { SKILL_MD, installSkill } from "../src/mcp.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI = path.join(ROOT, "src", "cli.ts");
const NODE = process.execPath;

function runCli(args: string[], opts: { cwd?: string; input?: string; env?: Record<string, string> } = {}) {
  return spawnSync(NODE, [CLI, ...args], {
    cwd: opts.cwd ?? ROOT,
    encoding: "utf8",
    input: opts.input,
    env: { ...process.env, ...opts.env },
    timeout: 60_000,
  });
}

function tempDir(tag: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `tideforge-${tag}-`));
}

test("learn loop gates approval on eval and is versioned + reversible", async () => {
  const dir = tempDir("learn");
  try {
    const l1 = addLesson("Keep rigging tubes at 8 radial segments or fewer.", dir);
    assert.equal(l1.id, "L1");
    assert.equal(listLessons(dir).candidates.length, 1);
    assert.throws(() => approveLesson("L1", dir), /not been evaluated/);

    // Bad candidate rule? Rules are advisory; eval runs the shared suite.
    const summary = await evaluateLessons(dir, []);
    assert.equal(summary.passed, true);
    assert.deepEqual(summary.candidates, [{ id: "L1", passed: true }]);

    const approved = approveLesson("L1", dir);
    assert.equal(approved.version, 1);
    assert.equal(listLessons(dir).active.length, 1);
    assert.match(lessonsPrompt(dir), /L1/);
    assert.ok(fs.existsSync(path.join(dir, "history", "v0.json")));
    assert.ok(fs.existsSync(path.join(dir, "history", "v1.json")));

    const l2 = addLesson("Texture wood at 1 tile per 2 meters.", dir);
    assert.equal(l2.id, "L2");
    const rejected = rejectLesson("L2", dir);
    assert.equal(rejected.id, "L2");
    assert.equal(listLessons(dir).candidates.length, 0);

    const reverted = revertLessons(0, dir);
    assert.equal(reverted.version, 2);
    assert.equal(reverted.active.length, 0);
    assert.equal(listLessons(dir).active.length, 0);
    assert.ok(fs.existsSync(path.join(dir, "history", "v2.json")));
    assert.throws(() => revertLessons(99, dir), /No lesson history/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("skill text is complete and installer writes agent-specific files", () => {
  assert.match(SKILL_MD, /name: tideforge/);
  assert.match(SKILL_MD, /tideforge build/);
  assert.match(SKILL_MD, /tideforge mcp/);
  assert.match(SKILL_MD, /tideforge learn/);
  // Repository skill file must stay byte-identical to the embedded skill.
  const repoSkill = path.join(ROOT, "skills", "tideforge", "SKILL.md");
  assert.equal(fs.readFileSync(repoSkill, "utf8"), SKILL_MD);

  const dir = tempDir("skill");
  try {
    const targets = [
      { agent: "claude", file: path.join(dir, "claude", "SKILL.md") },
      { agent: "codex", file: path.join(dir, "codex", "SKILL.md") },
      { agent: "opencode", file: path.join(dir, "opencode", "SKILL.md") },
    ];
    const written = installSkill(targets);
    assert.equal(written.length, 3);
    for (const t of targets) assert.equal(fs.readFileSync(t.file, "utf8"), SKILL_MD);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("MCP server answers initialize, tools/list, api, lessons, check and view", () => {
  const home = tempDir("mcp-home");
  const viewOut = path.join(home, "view");
  try {
    const messages = [
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "0" } } },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "tideforge_api", arguments: {} } },
      { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "tideforge_lessons", arguments: { action: "list" } } },
      { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "tideforge_check", arguments: { recipe: "examples/lantern.ts" } } },
      { jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "tideforge_view", arguments: { recipe: "examples/lantern.ts", azimuth: "-35,55", elevation: 19, size: 64, fast: true, out: viewOut } } },
    ];
    const input = messages.map((m) => JSON.stringify(m)).join("\n") + "\n";
    const proc = runCli(["mcp"], { input, env: { TIDEFORGE_HOME: home } });
    assert.equal(proc.status, 0, proc.stderr);
    const lines = proc.stdout.trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(lines.length, 6, "notification must not produce a response");
    assert.equal(lines[0].id, 1);
    assert.equal(lines[0].result.serverInfo.name, "tideforge");
    const toolNames = lines[1].result.tools.map((t: any) => t.name);
    assert.ok(toolNames.includes("tideforge_build"));
    assert.ok(toolNames.includes("tideforge_view"));
    assert.ok(toolNames.includes("tideforge_inspect"));
    assert.match(lines[2].result.content[0].text, /defineAsset/);
    const lessons = JSON.parse(lines[3].result.content[0].text);
    assert.equal(lessons.version, 0);
    const check = JSON.parse(lines[4].result.content[0].text);
    assert.equal(check.ok, true);
    assert.equal(check.name, "lantern");
    const view = JSON.parse(lines[5].result.content[0].text);
    assert.equal(view.ok, true);
    assert.equal(view.width, 64);
    assert.equal(view.files.length, 2);
    assert.match(view.files[0].file, /view_az-35_el19\.png$/);
    for (const f of view.files) assert.ok(fs.existsSync(f.file), `missing ${f.file}`);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("CLI: version, usage errors, terse build, inspect --json/--ascii, compare", () => {
  const v = runCli(["--version"]);
  assert.equal(v.status, 0);
  assert.match(v.stdout.trim(), /^tideforge 0\.1\.0$/);

  const bad = runCli(["frobnicate"]);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /unknown command/);
  const noRecipe = runCli(["build"]);
  assert.equal(noRecipe.status, 2);

  const outA = tempDir("cliA");
  const outB = tempDir("cliB");
  try {
    const build = runCli(["build", "examples/lantern.ts", "--out", outA, "--json"]);
    assert.equal(build.status, 0, build.stderr);
    const summary = JSON.parse(build.stdout.trim());
    assert.equal(summary.ok, true);
    assert.equal(summary.name, "lantern");
    assert.deepEqual(Object.keys(summary.files).sort(), ["glb", "manifest"]);
    const glb = path.join(outA, "lantern.glb");
    assert.ok(fs.existsSync(glb));

    const plain = runCli(["build", "examples/lantern.ts", "--out", outB]);
    assert.equal(plain.status, 0, plain.stderr);
    assert.match(plain.stdout.trim().split("\n")[0], /^ok lantern \d+t \d+v [\d.]+KB [\d.]+s → /);

    const inspect = runCli(["inspect", glb, "--json", "--ascii"]);
    assert.equal(inspect.status, 0, inspect.stderr);
    const info = JSON.parse(inspect.stdout.trim());
    assert.equal(info.ok, true);
    assert.equal(info.format, "glb");
    assert.ok(info.ascii && info.ascii.length > 20);

    const cmp = runCli(["compare", outA, outB]);
    assert.equal(cmp.status, 0, cmp.stderr);
    assert.match(cmp.stdout, /^ok compare /);

    const cmpJson = runCli(["compare", outA, outB, "--json"]);
    assert.equal(cmpJson.status, 0);
    assert.equal(JSON.parse(cmpJson.stdout.trim()).ok, true);
  } finally {
    fs.rmSync(outA, { recursive: true, force: true });
    fs.rmSync(outB, { recursive: true, force: true });
  }
});

test("CLI renders multiple previews in parallel and lists them in manifest/report", () => {
  const out = tempDir("cli-previews");
  try {
    const res = runCli(["build", "examples/lantern.ts", "--preview", "all", "--fast", "--report", "--out", out]);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /out .*: views\.png hero\.png sheet\.png diagnostics\.png report\.json/);
    for (const f of ["views.png", "hero.png", "sheet.png", "diagnostics.png"]) {
      const buf = fs.readFileSync(path.join(out, f));
      assert.deepEqual([...buf.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], `${f} is not a PNG`);
    }
    const viewsPng = fs.readFileSync(path.join(out, "views.png"));
    assert.equal(viewsPng.readUInt32BE(16), 1024, "fast views.png is 1024 wide");
    assert.equal(viewsPng.readUInt32BE(20), 1024, "fast views.png is 1024 tall");
    const manifest = JSON.parse(fs.readFileSync(path.join(out, "manifest.json"), "utf8"));
    assert.equal(manifest.files.views, "views.png");
    assert.equal(manifest.files.hero, "hero.png");
    assert.equal(manifest.files.sheet, "sheet.png");
    assert.equal(manifest.files.diagnostics, "diagnostics.png");
    assert.equal(manifest.files.report, "report.json");
    assert.deepEqual(manifest.views.map((v: any) => v.name), ["hero", "closeup", "low"]);
    assert.equal(manifest.views[0].fov, 30);
    const report = JSON.parse(fs.readFileSync(path.join(out, "report.json"), "utf8"));
    assert.equal(report.schema, "tideforge.report/1");
    assert.ok(report.timingsMs.preview > 0);
    assert.ok(report.timingsMs.total >= report.timingsMs.preview);
    for (const k of ["views", "hero", "sheet", "diag"]) {
      assert.ok(typeof report.timingsMs[k] === "number" && report.timingsMs[k] > 0, `report.timingsMs.${k}`);
    }
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test("bare --preview renders only the 2x2 views sheet (views.png)", () => {
  const out = tempDir("cli-views");
  try {
    const res = runCli(["build", "examples/lantern.ts", "--preview", "--fast", "--views-size", "512", "--out", out]);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /out .*: views\.png\n/);
    assert.deepEqual(fs.readdirSync(out).sort(), ["lantern.glb", "manifest.json", "views.png"]);
    const buf = fs.readFileSync(path.join(out, "views.png"));
    assert.equal(buf.readUInt32BE(16), 512);
    assert.equal(buf.readUInt32BE(20), 512);
    const manifest = JSON.parse(fs.readFileSync(path.join(out, "manifest.json"), "utf8"));
    assert.equal(manifest.files.views, "views.png");
    assert.equal(manifest.files.hero, undefined);
    assert.equal(manifest.files.sheet, undefined);
    assert.equal(manifest.files.diagnostics, undefined);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test("CLI view renders arbitrary angles, render modes and recipe camera presets", () => {
  const out = tempDir("cli-view");
  try {
    const multi = runCli(["view", "examples/lantern.ts", "--azimuth", "-35,55", "--elevation", "19", "--size", "96", "--fast", "--out", out]);
    assert.equal(multi.status, 0, multi.stderr);
    const lines = multi.stdout.trim().split("\n");
    assert.equal(lines.length, 2);
    assert.match(lines[0], /^ok lantern view az -35 el 19 96x96 [\d.]+s → /);
    assert.match(lines[1], /^ok lantern view az 55 el 19 96x96 [\d.]+s → /);
    for (const name of ["view_az-35_el19.png", "view_az55_el19.png"]) {
      const buf = fs.readFileSync(path.join(out, name));
      assert.deepEqual([...buf.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], `${name} is not a PNG`);
      assert.equal(buf.readUInt32BE(16), 96);
      assert.equal(buf.readUInt32BE(20), 96);
    }

    const wire = runCli(["view", "examples/lantern.ts", "--azimuth", "10", "--mode", "wireframe", "--size", "64", "--fast", "--out", out]);
    assert.equal(wire.status, 0, wire.stderr);
    assert.match(wire.stdout, /view az 10 el 19 64x64/);
    assert.ok(fs.existsSync(path.join(out, "view_az10_el19.png")));

    const cam = runCli(["view", "examples/lantern.ts", "--camera", "closeup", "--size", "80", "--fast", "--json", "--out", out]);
    assert.equal(cam.status, 0, cam.stderr);
    const verdict = JSON.parse(cam.stdout.trim());
    assert.equal(verdict.ok, true);
    assert.equal(verdict.files.length, 1);
    assert.equal(verdict.files[0].camera, "closeup");
    assert.ok(fs.existsSync(path.join(out, "view_closeup.png")));

    const missing = runCli(["view", "examples/lantern.ts", "--camera", "nope", "--out", out]);
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /unknown camera "nope".*hero, closeup, low/);

    const conflict = runCli(["view", "examples/lantern.ts", "--camera", "hero", "--azimuth", "10", "--out", out]);
    assert.equal(conflict.status, 2);
    assert.match(conflict.stderr, /either --camera or --azimuth/);

    const badMode = runCli(["view", "examples/lantern.ts", "--mode", "glow", "--out", out]);
    assert.equal(badMode.status, 2);
    assert.match(badMode.stderr, /--mode: unknown value "glow"/);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test("CLI learn flow works with --home", () => {
  const home = tempDir("cli-learn");
  try {
    const add = runCli(["learn", "add", "Prefer bevels on boxes larger than 1 m", "--home", home]);
    assert.equal(add.status, 0, add.stderr);
    assert.match(add.stdout, /candidate L1/);
    const early = runCli(["learn", "approve", "L1", "--home", home]);
    assert.equal(early.status, 1);
    const ev = runCli(["learn", "eval", "--home", home]);
    assert.equal(ev.status, 0, ev.stderr);
    const ok = runCli(["learn", "approve", "L1", "--home", home]);
    assert.equal(ok.status, 0, ok.stderr);
    const prompt = runCli(["learn", "prompt", "--home", home]);
    assert.match(prompt.stdout, /\[L1\]/);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
