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
import { SKILLS, SKILL_NAMES, SKILL_MD, installSkills, skillCatalog, skillInstallTargets } from "../src/mcp.ts";
import { TEMPLATE_NAMES, renderTemplate, templateTitle } from "../src/templates.ts";
import { checkRecipe } from "../src/build.ts";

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

test("skills: 8 files embedded byte-identically with line budgets and content contracts", () => {
  assert.deepEqual([...SKILL_NAMES], [
    "tideforge",
    "tideforge-reference",
    "tideforge-recipe",
    "tideforge-materials",
    "tideforge-look",
    "tideforge-debug",
    "tideforge-workflow",
    "tideforge-mcp",
  ]);
  const skillDirs = fs
    .readdirSync(path.join(ROOT, "skills"), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  assert.deepEqual(skillDirs, [...SKILL_NAMES].sort());

  for (const name of SKILL_NAMES) {
    const file = fs.readFileSync(path.join(ROOT, "skills", name, "SKILL.md"), "utf8");
    assert.equal(file, SKILLS[name].content, `${name}: skills/<name>/SKILL.md drifted from src/skills-data.ts — run npm run skills:sync`);
    assert.match(file, new RegExp(`^---\\nname: ${name}\\ndescription: .+\\n---\\n`), `${name}: frontmatter name must equal folder`);
    const lines = file.replace(/\n$/, "").split("\n").length;
    const max = name === "tideforge-recipe" ? 130 : name === "tideforge" ? 110 : 80;
    assert.ok(lines <= max, `${name}: ${lines} lines exceeds budget ${max}`);
    // Small models copy commands literally: no bare `tideforge <cmd>` that only works with the binary.
    assert.doesNotMatch(
      file,
      /(^|[ \t`])tideforge (quick|new|build|view|check|inspect|compare|mcp|skill|learn)\b/m,
      `${name}: use \`node src/cli.ts <cmd>\` (binary note is fine, bare commands are not)`,
    );
  }

  // Every command a skill tells the agent to run must be a real CLI subcommand.
  const allowedCmds = new Set(["new", "quick", "build", "view", "check", "inspect", "compare", "mcp", "skill", "learn"]);
  const seenCmds = new Set<string>();
  for (const name of SKILL_NAMES) {
    for (const m of SKILLS[name].content.matchAll(/node src\/cli\.ts ([a-z][a-z-]*)/g)) {
      assert.ok(allowedCmds.has(m[1]), `${name}: unknown CLI subcommand "${m[1]}"`);
      seenCmds.add(m[1]);
    }
  }
  assert.deepEqual([...seenCmds].sort(), [...allowedCmds].sort(), "skills should cover every CLI subcommand");

  // Content contracts agents rely on.
  const front = SKILLS.tideforge.content;
  assert.equal(SKILL_MD, front);
  for (const name of SKILL_NAMES) assert.ok(front.includes(name), `front door must mention ${name}`);
  assert.match(front, /node src\/cli\.ts new/);
  assert.match(front, /node src\/cli\.ts quick/);
  assert.match(front, /node src\/cli\.ts mcp/);
  assert.match(front, /node src\/cli\.ts learn/);
  assert.match(front, /Primitive chooser/);
  assert.match(front, /Silhouette/);
  assert.match(front, /REFERENCE/);
  assert.match(front, /views\.png/);
  assert.match(SKILLS["tideforge-reference"].content, /3–6/);
  assert.match(SKILLS["tideforge-reference"].content, /\/tmp\/tideforge-refs/);
  assert.match(SKILLS["tideforge-reference"].content, /assumed: true/);
  assert.match(SKILLS["tideforge-reference"].content, /REFERENCE/);
  assert.match(SKILLS["tideforge-recipe"].content, /defineAsset/);
  assert.match(SKILLS["tideforge-recipe"].content, /Part breakdown menu/);
  assert.match(SKILLS["tideforge-recipe"].content, /Chair/);
  assert.match(SKILLS["tideforge-recipe"].content, /House/);
  assert.match(SKILLS["tideforge-recipe"].content, /Common recipe mistakes/);
  assert.match(SKILLS["tideforge-materials"].content, /roughness/);
  assert.match(SKILLS["tideforge-materials"].content, /Wooden prop/);
  assert.match(SKILLS["tideforge-materials"].content, /Vehicle/);
  assert.match(SKILLS["tideforge-materials"].content, /Lantern/);
  assert.match(SKILLS["tideforge-look"].content, /views\.png/);
  assert.match(SKILLS["tideforge-look"].content, /Defect → fix table/);
  assert.match(SKILLS["tideforge-debug"].content, /TF045/);
  assert.match(SKILLS["tideforge-debug"].content, /Common recipe mistakes/);
  assert.match(SKILLS["tideforge-workflow"].content, /--against/);
  assert.match(SKILLS["tideforge-mcp"].content, /tideforge_skill/);

  const catalog = skillCatalog();
  assert.equal(catalog.length, 8);
  for (const s of catalog) assert.ok(s.description.length > 20 && s.lines > 10);
});

test("skills: executable examples — complete recipe and palette blocks compiles cleanly", async () => {
  const dir = tempDir("skill-examples");
  try {
    const recipeSkill = SKILLS["tideforge-recipe"].content;
    const tsBlocks = [...recipeSkill.matchAll(/```ts\n([\s\S]*?)```/g)].map((m) => m[1]);
    const fullRecipes = tsBlocks.filter((b) => b.includes("export default defineAsset("));
    assert.ok(fullRecipes.length >= 1, "tideforge-recipe must include a complete runnable recipe");
    for (const [i, block] of fullRecipes.entries()) {
      const file = path.join(dir, `skill_recipe_${i}.ts`);
      fs.writeFileSync(file, block);
      const res = await checkRecipe(file);
      assert.equal(res.summary.errors, 0, `skill recipe example ${i} has errors: ${JSON.stringify(res.gremlins)}`);
      assert.equal(res.checksOk, true, `skill recipe example ${i} fails a check`);
    }

    const materialsSkill = SKILLS["tideforge-materials"].content;
    const palettes = [...materialsSkill.matchAll(/```ts\n(palette: \{[\s\S]*?\n\},)\n```/g)].map((m) => m[1]);
    assert.ok(palettes.length >= 5, `expected 5 complete palette blocks, found ${palettes.length}`);
    for (const [i, block] of palettes.entries()) {
      const key = /palette:\s*\{\s*\n\s*([a-zA-Z_][\w]*):/.exec(block)?.[1];
      assert.ok(key, `palette block ${i} has no first key`);
      const src = `import { defineAsset, part, box } from "tideforge";\n\nexport default defineAsset({\n  name: "palette_test",\n  ${block}\n  build: () => [part("cube", box({ size: [1, 1, 1], bevel: 0.02 }), "${key}")],\n});\n`;
      const file = path.join(dir, `palette_${i}.ts`);
      fs.writeFileSync(file, src);
      const res = await checkRecipe(file);
      assert.equal(res.summary.errors, 0, `palette block ${i} (${key}) has errors: ${JSON.stringify(res.gremlins)}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("skill installer writes all 8 skills for claude, codex and opencode", () => {
  const dir = tempDir("skill");
  try {
    const targets = skillInstallTargets(dir);
    assert.deepEqual(targets.map((t) => t.agent), ["claude", "codex", "opencode"]);
    assert.ok(targets[0].dir.endsWith(path.join(".claude", "skills")));
    assert.ok(targets[1].dir.endsWith(path.join(".codex", "skills")));
    assert.ok(targets[2].dir.endsWith(path.join(".config", "opencode", "skills")));
    const written = installSkills(targets);
    assert.equal(written.length, 24);
    for (const t of targets) {
      for (const name of SKILL_NAMES) {
        assert.equal(fs.readFileSync(path.join(t.dir, name, "SKILL.md"), "utf8"), SKILLS[name].content);
      }
    }
    const partial = installSkills([targets[0]], ["tideforge"]);
    assert.equal(partial.length, 1);
    assert.throws(() => installSkills([targets[0]], ["nope"]), /Unknown skill "nope"/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI skill: list, print one, install via --home, unknown exits 2", () => {
  const listed = runCli(["skill"]);
  assert.equal(listed.status, 0, listed.stderr);
  for (const name of SKILL_NAMES) assert.ok(listed.stdout.includes(name), `skill list missing ${name}`);
  const one = runCli(["skill", "tideforge-reference"]);
  assert.equal(one.status, 0, one.stderr);
  assert.equal(one.stdout, SKILLS["tideforge-reference"].content);
  const unknown = runCli(["skill", "nope"]);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /unknown skill "nope"/);
  const json = runCli(["skill", "--json"]);
  assert.equal(json.status, 0);
  assert.equal(JSON.parse(json.stdout.trim()).length, 8);

  const home = tempDir("skill-home");
  try {
    const inst = runCli(["skill", "--install", "--home", home]);
    assert.equal(inst.status, 0, inst.stderr);
    const lines = inst.stdout.trim().split("\n");
    assert.equal(lines.length, 3, "one summary line per agent");
    assert.match(lines[0], /^installed claude 8 skills → /);
    assert.match(lines[1], /^installed codex 8 skills → /);
    assert.match(lines[2], /^installed opencode 8 skills → /);
    for (const rel of [".claude/skills", ".codex/skills", ".config/opencode/skills"]) {
      for (const name of SKILL_NAMES) {
        assert.equal(fs.readFileSync(path.join(home, rel, name, "SKILL.md"), "utf8"), SKILLS[name].content);
      }
    }
    const partial = runCli(["skill", "--install", "tideforge", "tideforge-debug", "--home", home]);
    assert.equal(partial.status, 0, partial.stderr);
    assert.match(partial.stdout, /^installed claude 2 skills → /);
    const bad = runCli(["skill", "--install", "nope", "--home", home]);
    assert.equal(bad.status, 2);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("templates: all 5 pass check, embed reference block, views and the asset name", async () => {
  const dir = tempDir("templates");
  try {
    for (const template of TEMPLATE_NAMES) {
      const name = `test_${template}`;
      const content = renderTemplate(template, name);
      assert.ok(content.includes(`name: "${name}"`));
      assert.ok(content.includes(`title: "${templateTitle(name)}"`));
      assert.match(content, /\/\/ REFERENCE:/);
      assert.match(content, /palette:\s*{/);
      assert.match(content, /budget:\s*{/);
      assert.match(content, /views:\s*{/);
      const file = path.join(dir, `${name}.ts`);
      fs.writeFileSync(file, content);
      const res = await checkRecipe(file);
      assert.equal(res.checksOk, true, `${template}: checks failed: ${res.checks.map((c) => `${c.id}:${c.detail}`).filter(Boolean).join(", ")}`);
      assert.equal(res.summary.errors, 0, `${template}: ${res.gremlins.filter((g) => g.severity === "error").map((g) => g.code).join(", ")}`);
      assert.ok(res.stats.triangles > 0 && res.stats.parts >= 3, `${template}: empty template`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI new: writes starter, defaults to prop + recipes/, refuses overwrite, validates args", () => {
  const cwd = tempDir("new-cwd");
  const out = tempDir("new-out");
  try {
    // Default template + directory relative to cwd.
    const d = runCli(["new", "my_crate"], { cwd });
    assert.equal(d.status, 0, d.stderr);
    assert.equal(
      d.stdout.trim(),
      "ok created recipes/my_crate.ts (prop template) → next: node src/cli.ts quick recipes/my_crate.ts",
    );
    const file = path.join(cwd, "recipes", "my_crate.ts");
    assert.equal(fs.readFileSync(file, "utf8"), renderTemplate("prop", "my_crate"));

    const j = runCli(["new", "chair_01", "--template", "furniture", "--out", out, "--json"], { cwd });
    assert.equal(j.status, 0, j.stderr);
    const payload = JSON.parse(j.stdout.trim());
    assert.equal(payload.ok, true);
    assert.equal(payload.template, "furniture");
    assert.ok(fs.existsSync(path.join(out, "chair_01.ts")));

    const exists = runCli(["new", "chair_01", "--template", "furniture", "--out", out], { cwd });
    assert.equal(exists.status, 1);
    assert.match(exists.stderr, /already exists/);

    const badTemplate = runCli(["new", "x1", "--template", "spaceship", "--out", out], { cwd });
    assert.equal(badTemplate.status, 2);
    assert.match(badTemplate.stderr, /unknown template "spaceship".*prop, furniture, vehicle, building, character/);
    const badName = runCli(["new", "../evil", "--out", out], { cwd });
    assert.equal(badName.status, 2);
    assert.match(badName.stderr, /invalid asset name/);
    const noName = runCli(["new"], { cwd });
    assert.equal(noName.status, 2);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test("CLI quick: check + GLB + fast 1K views + inspect, json/quiet, failure and usage exits", () => {
  const dir = tempDir("quick");
  try {
    const out = path.join(dir, "lantern");
    const res = runCli(["quick", "examples/lantern.ts", "--out", out]);
    assert.equal(res.status, 0, res.stderr);
    const lines = res.stdout.trim().split("\n");
    assert.equal(lines.length, 3, `expected 3 terse lines, got:\n${res.stdout}`);
    assert.match(lines[0], /^ok lantern \d+t \d+v [\d.]+KB \d+p \d+m [\d.]+s → /);
    assert.match(lines[1], /^out .*lantern\.glb \+ .*views\.png \(1024px fast\)$/);
    assert.match(lines[2], /^next: open .*views\.png and compare with the reference/);
    assert.deepEqual(fs.readdirSync(out).sort(), ["lantern.glb", "manifest.json", "views.png"]);
    const png = fs.readFileSync(path.join(out, "views.png"));
    assert.deepEqual([...png.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
    assert.equal(png.readUInt32BE(16), 1024);
    assert.equal(png.readUInt32BE(20), 1024);

    const asJson = runCli(["quick", "examples/lantern.ts", "--out", path.join(dir, "json"), "--json"]);
    assert.equal(asJson.status, 0, asJson.stderr);
    const payload = JSON.parse(asJson.stdout.trim());
    assert.equal(payload.ok, true);
    assert.equal(payload.name, "lantern");
    assert.equal(payload.inspectOk, true);
    assert.ok(payload.stats.triangles > 0);
    assert.equal(payload.files.views, path.join(dir, "json", "views.png"));
    assert.ok(fs.existsSync(payload.files.glb));

    const quiet = runCli(["quick", "examples/lantern.ts", "--out", path.join(dir, "q"), "-q"]);
    assert.equal(quiet.status, 0);
    assert.equal(quiet.stdout, "");

    const missing = runCli(["quick", "does_not_exist.ts"]);
    assert.equal(missing.status, 2);
    const badAgainst = runCli(["quick", "examples/lantern.ts", "--against", "nope_dir"]);
    assert.equal(badAgainst.status, 2);

    // Budget failure: FAIL line + gremlin + next hint naming the first fix, exit 1.
    const bad = fs
      .readFileSync(path.join(ROOT, "examples", "lantern.ts"), "utf8")
      .replace(/budget:\s*{[^}]*}/, "budget: { triangles: 100, bytes: 400000, parts: 100 }");
    const badFile = path.join(dir, "bad_lantern.ts");
    fs.writeFileSync(badFile, bad);
    const fail = runCli(["quick", badFile, "--out", path.join(dir, "bad")]);
    assert.equal(fail.status, 1, fail.stdout);
    assert.match(fail.stdout, /^FAIL lantern /);
    assert.match(fail.stdout, /^err TF020 triangle-budget:.*\| fix: /m);
    assert.match(fail.stdout, /^next: fix TF020 triangle-budget/m);
    assert.ok(fs.existsSync(path.join(dir, "bad", "views.png")), "views still rendered on failure");

    const failJson = runCli(["quick", badFile, "--out", path.join(dir, "badjson"), "--json"]);
    assert.equal(failJson.status, 1);
    const failedPayload = JSON.parse(failJson.stdout.trim());
    assert.equal(failedPayload.ok, false);
    assert.ok(failedPayload.gremlins.some((g: any) => g.code === "TF020" && g.severity === "error"));
    assert.match(failedPayload.next, /^fix TF020 /);

    // Regression against a clean previous build.
    const reg = runCli(["quick", badFile, "--out", path.join(dir, "reg"), "--against", out]);
    assert.equal(reg.status, 1);
    assert.match(reg.stdout, /REGRESSION/);
    assert.match(reg.stdout, /newly failing: triangle-budget/);

    // Build error (bad syntax): short message + next line, exit 1.
    const broken = path.join(dir, "broken.ts");
    fs.writeFileSync(broken, 'import { defineAsset } from "tideforge";\nexport default defineAsset({ name: "x" \n');
    const err = runCli(["quick", broken, "--out", path.join(dir, "broken")]);
    assert.equal(err.status, 1);
    assert.match(err.stdout, /^err .*broken\.ts:/m);
    assert.match(err.stdout, /^next: fix the recipe error/m);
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

test("MCP tideforge_skill lists 8 skills, returns one skill's markdown and rejects unknown names", () => {
  const messages = [
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "0" } } },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "tools/list" },
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "tideforge_skill", arguments: {} } },
    { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "tideforge_skill", arguments: { name: "tideforge-reference" } } },
    { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "tideforge_skill", arguments: { name: "nope" } } },
  ];
  const input = messages.map((m) => JSON.stringify(m)).join("\n") + "\n";
  const proc = runCli(["mcp"], { input });
  assert.equal(proc.status, 0, proc.stderr);
  const lines = proc.stdout.trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(lines.length, 5, "notification must not produce a response");
  const toolNames = lines[1].result.tools.map((t: any) => t.name);
  assert.ok(toolNames.includes("tideforge_skill"));
  const catalog = JSON.parse(lines[2].result.content[0].text);
  assert.equal(catalog.length, 8);
  assert.deepEqual(catalog.map((s: any) => s.name), [...SKILL_NAMES]);
  assert.ok(catalog.every((s: any) => typeof s.description === "string" && s.description.length > 20 && s.lines > 0));
  assert.equal(lines[3].result.content[0].text, SKILLS["tideforge-reference"].content);
  assert.equal(lines[3].result.isError, undefined);
  assert.equal(lines[4].result.isError, true);
  assert.match(lines[4].result.content[0].text, /unknown skill "nope"/);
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
