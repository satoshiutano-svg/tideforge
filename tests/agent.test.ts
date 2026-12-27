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
import { checkRecipe } from "../src/build.ts";
import { TEMPLATE_NAMES } from "../src/templates.ts";
import {
  RefsError,
  defaultRefsRoot,
  fetchReferenceImages,
  parseSearchPage,
  pickRefResults,
  refCandidateUrls,
  refsOutputDir,
  slugify,
} from "../src/refs.ts";
import { decodeImage, detectImageFormat } from "../src/image.ts";
import { decodeJpeg } from "../src/jpeg.ts";
import { decodePng } from "../src/png.ts";
import { composeRefSheet, refSheetLayout } from "../src/contact-sheet.ts";
import { encodePng } from "../src/render.ts";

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

  // Workflow efficiency is enforced as code: the front door must stay one-load small
  // and the helpers must remain optional, compact references.
  const lineBudgets: Record<string, number> = {
    tideforge: 130,
    "tideforge-recipe": 112,
    "tideforge-materials": 78,
    "tideforge-look": 66,
    "tideforge-debug": 68,
    "tideforge-reference": 56,
    "tideforge-workflow": 50,
    "tideforge-mcp": 64,
  };
  const byteBudgets: Record<string, number> = {
    tideforge: 10_600,
    "tideforge-recipe": 8_800,
    "tideforge-materials": 4_700,
    "tideforge-look": 4_850,
    "tideforge-debug": 5_600,
    "tideforge-reference": 3_800,
    "tideforge-workflow": 3_000,
    "tideforge-mcp": 3_300,
  };
  let totalSkillBytes = 0;
  for (const name of SKILL_NAMES) {
    const file = fs.readFileSync(path.join(ROOT, "skills", name, "SKILL.md"), "utf8");
    assert.equal(file, SKILLS[name].content, `${name}: skills/<name>/SKILL.md drifted from src/skills-data.ts — run npm run skills:sync`);
    assert.match(file, new RegExp(`^---\\nname: ${name}\\ndescription: .+\\n---\\n`), `${name}: frontmatter name must equal folder`);
    const lines = file.replace(/\n$/, "").split("\n").length;
    const bytes = Buffer.byteLength(file);
    totalSkillBytes += bytes;
    assert.ok(lines <= lineBudgets[name], `${name}: ${lines} lines exceeds budget ${lineBudgets[name]}`);
    assert.ok(bytes <= byteBudgets[name], `${name}: ${bytes} bytes exceeds budget ${byteBudgets[name]}`);
    // Skills are binary-first: commands are `./tideforge <cmd>`; source clone fallback is only noted in prose.
    assert.doesNotMatch(
      file,
      /node src\/cli\.ts [a-z]/,
      `${name}: use \`./tideforge <cmd>\`; mention \`node src/cli.ts\` only as a fallback`,
    );
  }
  assert.ok(totalSkillBytes <= 43_200, `all skills: ${totalSkillBytes} bytes exceeds total budget 43200`);

  // Every command a skill tells the agent to run must be a real CLI subcommand.
  const allowedCmds = new Set(["new", "quick", "build", "view", "check", "inspect", "compare", "mcp", "skill", "learn", "refs"]);
  const seenCmds = new Set<string>();
  for (const name of SKILL_NAMES) {
    for (const m of SKILLS[name].content.matchAll(/\.\/tideforge ([a-z][a-z-]*)/g)) {
      assert.ok(allowedCmds.has(m[1]), `${name}: unknown CLI subcommand "${m[1]}"`);
      seenCmds.add(m[1]);
    }
  }
  assert.deepEqual([...seenCmds].sort(), [...allowedCmds].sort(), "skills should cover every CLI subcommand");
  assert.match(SKILLS.tideforge.content, /node src\/cli\.ts/, "front door must explain the source-clone fallback");

  // Content contracts agents rely on.
  const front = SKILLS.tideforge.content;
  assert.equal(SKILL_MD, front);
  for (const name of SKILL_NAMES) assert.ok(front.includes(name), `front door must mention ${name}`);
  assert.match(front, /\.\/tideforge new/);
  assert.match(front, /\.\/tideforge quick/);
  assert.match(front, /export default defineAsset\(/);
  assert.match(front, /realism\/detail pass/);
  assert.match(front, /\.\/tideforge mcp/);
  assert.match(front, /\.\/tideforge learn/);
  assert.match(front, /Primitive chooser/);
  assert.match(front, /Silhouette/);
  assert.match(front, /REFERENCE/);
  assert.match(front, /views\.png/);
  const refSkill = SKILLS["tideforge-reference"].content;
  assert.match(refSkill, /4 decodable/);
  assert.match(refSkill, /refs\.png/);
  assert.match(refSkill, /2×2/);
  assert.match(refSkill, /--again/);
  assert.match(refSkill, /\/tmp\/tideforge-refs/);
  assert.match(refSkill, /assumed: true/);
  assert.match(refSkill, /REFERENCE/);
  assert.match(refSkill, /\.\/tideforge refs/);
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
    for (const skillName of ["tideforge", "tideforge-recipe"]) {
      const tsBlocks = [...SKILLS[skillName].content.matchAll(/```ts\n([\s\S]*?)```/g)].map((m) => m[1]);
      const fullRecipes = tsBlocks.filter((b) => b.includes("export default defineAsset("));
      assert.ok(fullRecipes.length >= 1, `${skillName} must include a complete runnable recipe`);
      for (const [i, block] of fullRecipes.entries()) {
        const file = path.join(dir, `${skillName}_recipe_${i}.ts`);
        fs.writeFileSync(file, block);
        const res = await checkRecipe(file);
        assert.equal(res.summary.errors, 0, `${skillName} recipe example ${i} has errors: ${JSON.stringify(res.gremlins)}`);
        assert.equal(res.checksOk, true, `${skillName} recipe example ${i} fails a check`);
      }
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

test("README prompt matches PROMPT.txt and points at binary + refs", () => {
  const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
  const match = /```text\n([\s\S]*?)\n```/.exec(readme);
  assert.ok(match, "README must contain the fenced text prompt");
  const prompt = fs.readFileSync(path.join(ROOT, "PROMPT.txt"), "utf8");
  assert.equal(match[1] + "\n", prompt);
  assert.match(readme, /\[`PROMPT\.txt`\]\(PROMPT\.txt\)/);
  assert.match(prompt, /releases\/latest\/download/);
  assert.match(prompt, /\.\/tideforge refs/);
  assert.doesNotMatch(prompt, /fetch-refs/);
  for (const asset of ["tideforge-linux-x64", "tideforge-linux-arm64", "tideforge-macos-universal", "tideforge-windows-x64.exe", "SHA256SUMS"]) {
    assert.ok(readme.includes(`/releases/latest/download/${asset}`), `README missing direct download link for ${asset}`);
  }
});

test("refs: CLI validation, search-page parsing, filtering and output dirs", () => {
  const missing = runCli(["refs"]);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /refs needs a search phrase/);
  const badN = runCli(["refs", "lantern", "--n", "99"]);
  assert.equal(badN.status, 2);
  assert.match(badN.stderr, /--n must be an integer 1\.\.12/);
  const unknown = runCli(["refs", "lantern", "--bogus"]);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /Unknown option: --bogus/);
  const againNoQuery = runCli(["refs", "--again"]);
  assert.equal(againNoQuery.status, 2, againNoQuery.stderr);
  assert.match(againNoQuery.stderr, /refs needs a search phrase/);
  const help = runCli(["--help"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--again\s+Skip photos already shown here and pull a fresh batch/);
  assert.match(help.stdout, /Number of photos on the sheet, 1-12 \(default 4\)/);

  const state = {
    serpList: {
      items: [
        {
          origUrl: "https://example.com/a.jpg",
          image: "//img.example.com/a-thumb.jpg",
          origWidth: 800,
          origHeight: 600,
          snippet: { title: "A &amp; B", url: "https://example.com/a", domain: "example.com" },
          viewerData: {
            preview: [
              { url: "https://img.example.com/a-1200.jpg", w: 1200, h: 900, fileSizeInBytes: 90000 },
              { url: "https://img.example.com/a-600.jpg", w: 600, h: 450, fileSizeInBytes: 40000 },
              { url: "https://img.example.com/a-icon.jpg", w: 100, h: 75, fileSizeInBytes: 1000 },
            ],
          },
        },
        { origUrl: "https://example.com/banner.jpg", origWidth: 1600, origHeight: 300, image: "https://img.example.com/banner.jpg" },
        { origUrl: "https://example.com/tall.jpg", origWidth: 300, origHeight: 1200, image: "https://img.example.com/tall.jpg" },
        { origUrl: "https://example.com/a.jpg", origWidth: 800, origHeight: 600, image: "https://img.example.com/a-dup.jpg" },
        { origUrl: "https://example.com/c.jpg", origWidth: 1024, origHeight: 768, image: "https://img.example.com/c.jpg" },
      ],
    },
  };
  const encoded = JSON.stringify(state).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  const html = `<html><div data-state="${encoded}"></div></html>`;
  const items = parseSearchPage(html);
  assert.ok(items.length >= 5);
  const picked = pickRefResults(items, 6);
  assert.deepEqual(picked.map((p) => p.origUrl), ["https://example.com/a.jpg", "https://example.com/c.jpg"]);
  assert.equal(pickRefResults(items, 1).length, 1);

  assert.deepEqual(refCandidateUrls(picked[0]), [
    "https://img.example.com/a-600.jpg",
    "https://example.com/a.jpg",
    "https://img.example.com/a-thumb.jpg",
  ]);
  assert.deepEqual(refCandidateUrls({ origUrl: "https://example.com/only.jpg" }), ["https://example.com/only.jpg"]);

  assert.equal(slugify("Storm Lantern!"), "storm_lantern");
  assert.equal(slugify("!!!"), "refs");
  assert.equal(refsOutputDir({ query: "storm lantern" }), path.join(defaultRefsRoot(), "storm_lantern"));
  assert.equal(refsOutputDir({ query: "storm lantern", name: "Lantern 2" }), path.join(defaultRefsRoot(), "lantern_2"));
  assert.equal(refsOutputDir({ query: "x", out: "/tmp/opencode/custom-refs" }), "/tmp/opencode/custom-refs");
});

// Tiny real fixtures: baseline + progressive JPEG, 2-bit palette+tRNS+filter PNG, Adam7 RGBA PNG.
const JPEG_ORANGE_B64 =
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAQABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDHooor4w/ST//Z";
const JPEG_BLUE_PROG_B64 =
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wgARCAAQABADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAVAQEBAAAAAAAAAAAAAAAAAAAFBv/aAAwDAQACEAMQAAABnhTl/wD/xAAUEAEAAAAAAAAAAAAAAAAAAAAg/9oACAEBAAEFAh//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/AX//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAQE/AX//xAAUEAEAAAAAAAAAAAAAAAAAAAAg/9oACAEBAAY/Ah//xAAUEAEAAAAAAAAAAAAAAAAAAAAg/9oACAEBAAE/IR//2gAMAwEAAgADAAAAEPP/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/EH//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAQE/EH//xAAUEAEAAAAAAAAAAAAAAAAAAAAg/9oACAEBAAE/EB//2Q==";
const PNG_PAL_TRNS_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAQAAAADAgMAAADJmkZVAAAADFBMVEX/AAAA/wAAAP///wDWAo97AAAABHRSTlP/gEAAfNo07gAAAA5JREFUeNpjkGZ8wlIGAAO7AXvW9q2LAAAAAElFTkSuQmCC";
const PNG_ADAM7_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAUAAAAFCAYAAAH6aBZzAAAAOUlEQVR42mNgAALGBUDApAEEJ4CAOQAIWEA8FhEgCIACBpBIBRAw2gABSIRJBAoYuYBAAw3AZZEBAHhwFI0ugHb/AAAAAElFTkSuQmCC";

function b64(s: string): Uint8Array {
  return new Uint8Array(Buffer.from(s, "base64"));
}

function solidRgba(w: number, h: number, r: number, g: number, b: number, a = 255): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  for (let i = 0; i < out.length; i += 4) {
    out[i] = r;
    out[i + 1] = g;
    out[i + 2] = b;
    out[i + 3] = a;
  }
  return out;
}

function padded(data: Uint8Array, min = 1500): Uint8Array {
  const out = new Uint8Array(Math.max(min, data.length));
  out.set(data);
  return out;
}

function fakeWebp(): Uint8Array {
  const out = new Uint8Array(1500);
  out.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50], 0);
  return out;
}

test("refs: pure-TS JPEG/PNG decode, WebP rejection, contact-sheet layout and labels", () => {
  const orange = decodeJpeg(b64(JPEG_ORANGE_B64));
  assert.equal(orange.width, 16);
  assert.equal(orange.height, 16);
  const oi = (8 * 16 + 8) * 4;
  assert.ok(Math.abs(orange.rgba[oi] - 200) <= 12 && Math.abs(orange.rgba[oi + 1] - 80) <= 12 && Math.abs(orange.rgba[oi + 2] - 30) <= 12);
  assert.equal(orange.rgba[oi + 3], 255);

  const blue = decodeJpeg(b64(JPEG_BLUE_PROG_B64));
  assert.equal(blue.width, 16);
  const bi = (8 * 16 + 8) * 4;
  assert.ok(Math.abs(blue.rgba[bi] - 30) <= 12 && Math.abs(blue.rgba[bi + 1] - 80) <= 12 && Math.abs(blue.rgba[bi + 2] - 200) <= 12);

  // PNG round-trip through the encoder (RGBA8), plus palette/tRNS and Adam7 fixtures.
  const w = 7;
  const h = 5;
  const pixels = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      pixels[o] = (x * 31) & 255;
      pixels[o + 1] = (y * 47) & 255;
      pixels[o + 2] = (x * 11 + y * 23) & 255;
      pixels[o + 3] = (x + y) % 3 === 0 ? 128 : 255;
    }
  }
  const decoded = decodeImage(encodePng(w, h, pixels, 6));
  assert.equal(decoded.format, "png");
  assert.equal(decoded.ext, "png");
  assert.equal(decoded.width, w);
  assert.equal(decoded.height, h);
  assert.deepEqual([...decoded.rgba], [...pixels]);

  const pal = decodePng(b64(PNG_PAL_TRNS_B64));
  assert.deepEqual([...pal.rgba], [...Buffer.from("ff0000ff00ff00800000ff40ffff0000ffff00000000ff4000ff0080ff0000ff00ff008000ff00800000ff400000ff40", "hex")]);
  const adam = decodePng(b64(PNG_ADAM7_B64));
  const expectedAdam = new Uint8Array(5 * 5 * 4);
  for (let y = 0; y < 5; y++) {
    for (let x = 0; x < 5; x++) {
      const v = (x * 40 + y * 10) % 256;
      const o = (y * 5 + x) * 4;
      expectedAdam[o] = v;
      expectedAdam[o + 1] = v;
      expectedAdam[o + 2] = v;
      expectedAdam[o + 3] = v;
    }
  }
  assert.deepEqual([...adam.rgba], [...expectedAdam]);

  const webp = fakeWebp();
  assert.equal(detectImageFormat(webp), "webp");
  assert.throws(() => decodeImage(webp), /unsupported image format: webp/);
  assert.throws(() => decodeImage(new Uint8Array(2000)), /unrecognized image format/);

  assert.deepEqual(refSheetLayout(4), { cols: 2, rows: 2 });
  assert.deepEqual(refSheetLayout(2), { cols: 2, rows: 1 });
  assert.deepEqual(refSheetLayout(3), { cols: 2, rows: 2 });
  assert.deepEqual(refSheetLayout(6), { cols: 3, rows: 2 });
  assert.deepEqual(refSheetLayout(12), { cols: 4, rows: 3 });

  const tiles = [
    { width: 4, height: 4, rgba: solidRgba(4, 4, 220, 30, 30) },
    { width: 4, height: 4, rgba: solidRgba(4, 4, 30, 200, 40) },
    { width: 4, height: 4, rgba: solidRgba(4, 4, 40, 60, 220) },
    { width: 4, height: 4, rgba: solidRgba(4, 4, 230, 210, 30) },
  ];
  const sheet = composeRefSheet(tiles);
  assert.equal(sheet.width, 2048);
  assert.equal(sheet.height, 2048);
  const probe = (x: number, y: number): number[] => {
    const o = (y * 2048 + x) * 4;
    return [...sheet.rgba.subarray(o, o + 3)];
  };
  assert.deepEqual(probe(512, 512), [220, 30, 30]);
  assert.deepEqual(probe(1536, 512), [30, 200, 40]);
  assert.deepEqual(probe(512, 1536), [40, 60, 220]);
  assert.deepEqual(probe(1536, 1536), [230, 210, 30]);
  // Top-left badge border sits at inset*2 = 16 px.
  assert.deepEqual(probe(16, 16), [240, 166, 60]);
  // Gutter midpoint between tiles stays dark background.
  assert.deepEqual(probe(1024, 512), [17, 19, 24]);
});

test("refs: fills rank past WebP/failures/duplicates, writes one 2K sheet, --again pulls fresh batch", async () => {
  const dir = tempDir("refs-fetch");
  const originalFetch = globalThis.fetch;
  try {
    const jpegOrange = padded(b64(JPEG_ORANGE_B64));
    const jpegBlue = padded(b64(JPEG_BLUE_PROG_B64));
    const pngRed = padded(encodePng(16, 16, solidRgba(16, 16, 200, 30, 30), 0));
    const pngGreen = padded(encodePng(16, 16, solidRgba(16, 16, 30, 200, 80), 0));
    const freshPngs = [
      padded(encodePng(16, 16, solidRgba(16, 16, 10, 20, 30), 0)),
      padded(encodePng(16, 16, solidRgba(16, 16, 40, 50, 60), 0)),
      padded(encodePng(16, 16, solidRgba(16, 16, 70, 80, 90), 0)),
      padded(encodePng(16, 16, solidRgba(16, 16, 100, 110, 120), 0)),
    ];
    const routes = new Map<string, Uint8Array>([
      ["https://a.test/webponly.jpg", fakeWebp()],
      ["https://b.test/preview.jpg", fakeWebp()],
      ["https://b.test/orig.jpg", jpegOrange],
      ["https://c.test/dup.png", pngRed],
      ["https://d.test/dup-copy.png", pngRed],
      ["https://e.test/prog.jpg", jpegBlue],
      ["https://f.test/green.png", pngGreen],
      ["https://g.test/fresh.png", freshPngs[0]],
      ["https://h.test/fresh.png", freshPngs[1]],
      ["https://i.test/fresh.png", freshPngs[2]],
      ["https://j.test/fresh.png", freshPngs[3]],
    ]);
    const item = (origUrl: string, title: string, previewUrl?: string) => ({
      origUrl,
      origWidth: 800,
      origHeight: 800,
      snippet: { title, url: origUrl, domain: "test" },
      ...(previewUrl
        ? { viewerData: { preview: [{ url: previewUrl, w: 800, h: 800, fileSizeInBytes: 1000 }] } }
        : {}),
    });
    const items = [
      item("https://a.test/webponly.jpg", "A webp only"),
      item("https://b.test/orig.jpg", "B fallback", "https://b.test/preview.jpg"),
      item("https://c.test/dup.png", "C red"),
      item("https://d.test/dup-copy.png", "D red copy"),
      item("https://e.test/prog.jpg", "E blue prog"),
      item("https://f.test/green.png", "F green"),
      item("https://g.test/fresh.png", "G fresh"),
      item("https://h.test/fresh.png", "H fresh"),
      item("https://i.test/fresh.png", "I fresh"),
      item("https://j.test/fresh.png", "J fresh"),
    ];
    const encoded = JSON.stringify({ serpList: { items } }).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
    const html = `<html><div data-state="${encoded}"></div></html>`;
    const log: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      log.push(url);
      if (url.includes("/images/search")) {
        return new Response(html, { status: 200, headers: { "content-type": "text/html" } });
      }
      const data = routes.get(url);
      if (!data) return new Response("missing", { status: 404 });
      return new Response(data, { status: 200, headers: { "content-type": "image/png" } });
    }) as typeof fetch;

    const first = await fetchReferenceImages({ query: "test subject", out: dir });
    assert.equal(first.count, 4);
    assert.equal(first.requested, 4);
    assert.deepEqual(first.files, ["ref1.jpg", "ref2.png", "ref3.jpg", "ref4.png"]);
    assert.equal(first.sheet, path.join(dir, "refs.png"));
    const sheetBytes = fs.readFileSync(first.sheet);
    assert.deepEqual([...sheetBytes.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
    assert.equal(sheetBytes.readUInt32BE(16), 2048);
    assert.equal(sheetBytes.readUInt32BE(20), 2048);
    const sources = fs.readFileSync(path.join(dir, "sources.txt"), "utf8");
    for (const title of ["B fallback", "C red", "E blue prog", "F green"]) assert.ok(sources.includes(title), `missing ${title} in sources`);
    for (const title of ["A webp only", "D red copy", "G fresh"]) assert.ok(!sources.includes(title), `unexpected ${title} in sources`);
    assert.equal(fs.readFileSync(path.join(dir, "ref1.jpg")).subarray(0, 3).toString("hex"), "ffd8ff");
    assert.equal(fs.readFileSync(path.join(dir, "ref2.png")).subarray(0, 4).toString("hex"), "89504e47");
    assert.ok(log.includes("https://b.test/preview.jpg") && log.includes("https://b.test/orig.jpg"), "WebP preview must fall back to JPEG original");
    assert.ok(log.includes("https://a.test/webponly.jpg"));
    assert.ok(!log.some((u) => u.includes("fresh.png")), "next ranked batch must not be touched on the first run");
    const seen = JSON.parse(fs.readFileSync(path.join(dir, ".seen.json"), "utf8"));
    assert.equal(seen.items.length, 6);

    log.length = 0;
    const second = await fetchReferenceImages({ query: "test subject", out: dir, again: true });
    assert.equal(second.count, 4);
    assert.deepEqual(second.files, ["ref1.png", "ref2.png", "ref3.png", "ref4.png"]);
    const sources2 = fs.readFileSync(path.join(dir, "sources.txt"), "utf8");
    for (const title of ["G fresh", "H fresh", "I fresh", "J fresh"]) assert.ok(sources2.includes(title), `missing ${title} in fresh sources`);
    for (const title of ["B fallback", "F green"]) assert.ok(!sources2.includes(title), `stale ${title} in fresh sources`);
    const imageCalls = log.filter((u: string) => !u.includes("/images/search")).sort();
    assert.deepEqual(imageCalls, [
      "https://g.test/fresh.png",
      "https://h.test/fresh.png",
      "https://i.test/fresh.png",
      "https://j.test/fresh.png",
    ]);
    assert.equal(log.filter((u: string) => u.includes("/images/search")).length, 1);

    log.length = 0;
    await assert.rejects(
      () => fetchReferenceImages({ query: "test subject", out: dir, again: true }),
      (err: unknown) => err instanceof RefsError && err.kind === "exhausted",
    );
    assert.deepEqual(log.filter((u: string) => !u.includes("/images/search")), []);
    assert.ok(fs.existsSync(path.join(dir, "refs.png")), "exhausted --again must keep the previous sheet");
    const seen2 = JSON.parse(fs.readFileSync(path.join(dir, ".seen.json"), "utf8"));
    assert.equal(seen2.items.length, 10);
  } finally {
    globalThis.fetch = originalFetch;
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

test("CLI new: lists templates, scaffolds textured recipes, refuses overwrite and supports --quick", async () => {
  const dir = tempDir("new");
  try {
    const list = runCli(["new"]);
    assert.equal(list.status, 0, list.stderr);
    const listed = list.stdout.trim().split("\n");
    assert.equal(listed.length, 1 + TEMPLATE_NAMES.length);
    for (const name of TEMPLATE_NAMES) assert.match(list.stdout, new RegExp(`^${name}\\s+`, "m"));
    const catalog = runCli(["new", "--json"]);
    assert.equal(catalog.status, 0, catalog.stderr);
    assert.deepEqual(JSON.parse(catalog.stdout.trim()).map((t: any) => t.name), TEMPLATE_NAMES);

    for (const tpl of TEMPLATE_NAMES) {
      const name = `test_${tpl}`;
      const made = runCli(["new", tpl, name, "--out", dir]);
      assert.equal(made.status, 0, made.stderr);
      assert.match(made.stdout, /^new .*\.ts \(.+ template\).*next: .*quick /);
      const file = path.join(dir, `${name}.ts`);
      const src = fs.readFileSync(file, "utf8");
      assert.match(src, new RegExp(`name: "${name}"`));
      assert.match(src, new RegExp(`REFERENCE ${name} \\(assumed: true\\)`));
      assert.match(src, /views: \{/);
      assert.ok((src.match(/texture: "/g) ?? []).length >= 3, `${tpl}: major surfaces must be textured`);
      const chk = await checkRecipe(file);
      assert.equal(chk.summary.errors, 0, `${tpl}: ${JSON.stringify(chk.gremlins)}`);
      assert.equal(chk.checksOk, true, `${tpl}: failed a check`);
      assert.ok(chk.stats.parts >= 10 && chk.stats.triangles >= 500, `${tpl}: template is too bare`);
    }

    const again = runCli(["new", "crate", "test_crate", "--out", dir]);
    assert.equal(again.status, 2);
    assert.match(again.stderr, /recipe already exists/);
    assert.equal(runCli(["new", "nope", "thing", "--out", dir]).status, 2);
    assert.match(runCli(["new", "crate", "Thing", "--out", dir]).stderr, /lowercase letters/);

    const json = runCli(["new", "lantern", "json_lantern", "--out", dir, "--json"]);
    assert.equal(json.status, 0, json.stderr);
    const payload = JSON.parse(json.stdout.trim());
    assert.equal(payload.ok, true);
    assert.equal(payload.template, "lantern");
    assert.ok(fs.existsSync(payload.file));

    // One-command fast path from a workspace folder: scaffold + quick + 1024px views.png.
    const ws = path.join(dir, "ws");
    fs.mkdirSync(ws);
    const quick = runCli(["new", "crate", "quick_chest", "--out", "recipes", "--quick"], { cwd: ws });
    assert.equal(quick.status, 0, quick.stdout + quick.stderr);
    const qLines = quick.stdout.trim().split("\n");
    assert.equal(qLines.length, 4, quick.stdout);
    assert.match(qLines[0], /^new recipes\/quick_chest\.ts \(crate template\)/);
    assert.match(qLines[1], /^ok quick_chest /);
    const outDir = path.join(ws, "out", "quick_chest");
    assert.ok(fs.existsSync(path.join(outDir, "quick_chest.glb")));
    const png = fs.readFileSync(path.join(outDir, "views.png"));
    assert.equal(png.readUInt32BE(16), 1024);
    assert.equal(png.readUInt32BE(20), 1024);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("workflow audit script passes skill, template and fast-path budgets", () => {
  const res = spawnSync(NODE, [path.join(ROOT, "scripts", "audit-workflow.mjs")], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 120_000,
  });
  assert.equal(res.status, 0, (res.stdout ?? "") + (res.stderr ?? ""));
  assert.match(res.stdout, /PASS front-door skill fits one-load budget/);
  assert.match(res.stdout, /PASS workflow audit/);
});

test("CLI quick: check + GLB + fast 1K views + inspect, json/quiet, failure and usage exits", () => {
  const dir = tempDir("quick");
  try {
    const out = path.join(dir, "lighthouse");
    const res = runCli(["quick", "recipes/lighthouse.ts", "--out", out]);
    assert.equal(res.status, 0, res.stderr);
    const lines = res.stdout.trim().split("\n");
    assert.equal(lines.length, 3, `expected 3 terse lines, got:\n${res.stdout}`);
    assert.match(lines[0], /^ok lighthouse \d+t \d+v [\d.]+KB \d+p \d+m [\d.]+s → /);
    assert.match(lines[1], /^out .*lighthouse\.glb \+ .*views\.png \(1024px fast\)$/);
    assert.match(lines[2], /^next: open .*views\.png and compare with the reference/);
    assert.deepEqual(fs.readdirSync(out).sort(), ["lighthouse.glb", "manifest.json", "views.png"]);
    const png = fs.readFileSync(path.join(out, "views.png"));
    assert.deepEqual([...png.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
    assert.equal(png.readUInt32BE(16), 1024);
    assert.equal(png.readUInt32BE(20), 1024);

    const asJson = runCli(["quick", "recipes/lighthouse.ts", "--out", path.join(dir, "json"), "--json"]);
    assert.equal(asJson.status, 0, asJson.stderr);
    const payload = JSON.parse(asJson.stdout.trim());
    assert.equal(payload.ok, true);
    assert.equal(payload.name, "lighthouse");
    assert.equal(payload.inspectOk, true);
    assert.ok(payload.stats.triangles > 0);
    assert.equal(payload.files.views, path.join(dir, "json", "views.png"));
    assert.ok(fs.existsSync(payload.files.glb));

    const quiet = runCli(["quick", "recipes/lighthouse.ts", "--out", path.join(dir, "q"), "-q"]);
    assert.equal(quiet.status, 0);
    assert.equal(quiet.stdout, "");

    const missing = runCli(["quick", "does_not_exist.ts"]);
    assert.equal(missing.status, 2);
    const badAgainst = runCli(["quick", "recipes/lighthouse.ts", "--against", "nope_dir"]);
    assert.equal(badAgainst.status, 2);

    // Budget failure: FAIL line + gremlin + next hint naming the first fix, exit 1.
    const bad = fs
      .readFileSync(path.join(ROOT, "recipes", "lighthouse.ts"), "utf8")
      .replace(/budget:\s*{[^}]*}/, "budget: { triangles: 100, bytes: 400000, parts: 100 }");
    const badFile = path.join(dir, "bad_lighthouse.ts");
    fs.writeFileSync(badFile, bad);
    const fail = runCli(["quick", badFile, "--out", path.join(dir, "bad")]);
    assert.equal(fail.status, 1, fail.stdout);
    assert.match(fail.stdout, /^FAIL lighthouse /);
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
      { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "tideforge_check", arguments: { recipe: "recipes/lighthouse.ts" } } },
      { jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "tideforge_view", arguments: { recipe: "recipes/lighthouse.ts", azimuth: "-35,55", elevation: 19, size: 64, fast: true, out: viewOut } } },
      { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "tideforge_new", arguments: { template: "lantern", name: "mcp_lantern", out: path.join(home, "mcp-recipes") } } },
    ];
    const input = messages.map((m) => JSON.stringify(m)).join("\n") + "\n";
    const proc = runCli(["mcp"], { input, env: { TIDEFORGE_HOME: home } });
    assert.equal(proc.status, 0, proc.stderr);
    const lines = proc.stdout.trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(lines.length, 7, "notification must not produce a response");
    assert.equal(lines[0].id, 1);
    assert.equal(lines[0].result.serverInfo.name, "tideforge");
    assert.equal(lines[0].result.serverInfo.version, "0.4.1");
    const toolNames = lines[1].result.tools.map((t: any) => t.name);
    assert.ok(toolNames.includes("tideforge_new"));
    assert.ok(toolNames.includes("tideforge_build"));
    assert.ok(toolNames.includes("tideforge_view"));
    assert.ok(toolNames.includes("tideforge_inspect"));
    assert.equal(toolNames.length, 9);
    assert.match(lines[2].result.content[0].text, /defineAsset/);
    const lessons = JSON.parse(lines[3].result.content[0].text);
    assert.equal(lessons.version, 0);
    const check = JSON.parse(lines[4].result.content[0].text);
    assert.equal(check.ok, true);
    assert.equal(check.name, "lighthouse");
    const view = JSON.parse(lines[5].result.content[0].text);
    assert.equal(view.ok, true);
    assert.equal(view.width, 64);
    assert.equal(view.files.length, 2);
    assert.match(view.files[0].file, /view_az-35_el19\.png$/);
    for (const f of view.files) assert.ok(fs.existsSync(f.file), `missing ${f.file}`);
    const made = JSON.parse(lines[6].result.content[0].text);
    assert.equal(made.ok, true);
    assert.equal(made.template, "lantern");
    assert.ok(fs.existsSync(made.file), `missing ${made.file}`);
    assert.match(fs.readFileSync(made.file, "utf8"), /name: "mcp_lantern"/);
    assert.match(made.next, /^tideforge_build /);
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
  assert.match(v.stdout.trim(), /^tideforge 0\.4\.1$/);

  const bad = runCli(["frobnicate"]);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /unknown command/);
  const noRecipe = runCli(["build"]);
  assert.equal(noRecipe.status, 2);

  const outA = tempDir("cliA");
  const outB = tempDir("cliB");
  try {
    const build = runCli(["build", "recipes/lighthouse.ts", "--out", outA, "--json"]);
    assert.equal(build.status, 0, build.stderr);
    const summary = JSON.parse(build.stdout.trim());
    assert.equal(summary.ok, true);
    assert.equal(summary.name, "lighthouse");
    assert.deepEqual(Object.keys(summary.files).sort(), ["glb", "manifest"]);
    const glb = path.join(outA, "lighthouse.glb");
    assert.ok(fs.existsSync(glb));

    const plain = runCli(["build", "recipes/lighthouse.ts", "--out", outB]);
    assert.equal(plain.status, 0, plain.stderr);
    assert.match(plain.stdout.trim().split("\n")[0], /^ok lighthouse \d+t \d+v [\d.]+KB [\d.]+s → /);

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
    const res = runCli(["build", "recipes/lighthouse.ts", "--preview", "all", "--fast", "--report", "--out", out]);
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
    assert.equal(manifest.views[0].fov, 32);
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
    const res = runCli(["build", "recipes/lighthouse.ts", "--preview", "--fast", "--views-size", "512", "--out", out]);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /out .*: views\.png\n/);
    assert.deepEqual(fs.readdirSync(out).sort(), ["lighthouse.glb", "manifest.json", "views.png"]);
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
    const multi = runCli(["view", "recipes/lighthouse.ts", "--azimuth", "-35,55", "--elevation", "19", "--size", "96", "--fast", "--out", out]);
    assert.equal(multi.status, 0, multi.stderr);
    const lines = multi.stdout.trim().split("\n");
    assert.equal(lines.length, 2);
    assert.match(lines[0], /^ok lighthouse view az -35 el 19 96x96 [\d.]+s → /);
    assert.match(lines[1], /^ok lighthouse view az 55 el 19 96x96 [\d.]+s → /);
    for (const name of ["view_az-35_el19.png", "view_az55_el19.png"]) {
      const buf = fs.readFileSync(path.join(out, name));
      assert.deepEqual([...buf.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], `${name} is not a PNG`);
      assert.equal(buf.readUInt32BE(16), 96);
      assert.equal(buf.readUInt32BE(20), 96);
    }

    const wire = runCli(["view", "recipes/lighthouse.ts", "--azimuth", "10", "--mode", "wireframe", "--size", "64", "--fast", "--out", out]);
    assert.equal(wire.status, 0, wire.stderr);
    assert.match(wire.stdout, /view az 10 el 19 64x64/);
    assert.ok(fs.existsSync(path.join(out, "view_az10_el19.png")));

    const cam = runCli(["view", "recipes/lighthouse.ts", "--camera", "closeup", "--size", "80", "--fast", "--json", "--out", out]);
    assert.equal(cam.status, 0, cam.stderr);
    const verdict = JSON.parse(cam.stdout.trim());
    assert.equal(verdict.ok, true);
    assert.equal(verdict.files.length, 1);
    assert.equal(verdict.files[0].camera, "closeup");
    assert.ok(fs.existsSync(path.join(out, "view_closeup.png")));

    const missing = runCli(["view", "recipes/lighthouse.ts", "--camera", "nope", "--out", out]);
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /unknown camera "nope".*hero, closeup, low/);

    const conflict = runCli(["view", "recipes/lighthouse.ts", "--camera", "hero", "--azimuth", "10", "--out", out]);
    assert.equal(conflict.status, 2);
    assert.match(conflict.stderr, /either --camera or --azimuth/);

    const badMode = runCli(["view", "recipes/lighthouse.ts", "--mode", "glow", "--out", out]);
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
