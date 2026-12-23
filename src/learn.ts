// Gated self-improvement loop: lessons are recorded as candidates, evaluated
// against a deterministic smoke asset plus local recipes, and only promoted to
// the active set when the user explicitly approves them. Every activation is
// versioned and reversible via history snapshots.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createHash } from "node:crypto";
import { compileAsset } from "./core.ts";
import { buildGlb } from "./formats.ts";
import { evaluateRecipeSource, buildAssetSpec, checkRecipe } from "./build.ts";

export interface LessonEval {
  passed: boolean;
  at: string;
  checks: number;
  failed: string[];
}

export interface Lesson {
  id: string;
  rule: string;
  createdAt: string;
  eval?: LessonEval;
  approvedAt?: string;
}

export interface LessonHistoryEntry {
  version: number;
  at: string;
  reason: string;
  active: Lesson[];
}

export interface LessonStore {
  schema: "tideforge.lessons/1";
  version: number;
  active: Lesson[];
  candidates: Lesson[];
  history: LessonHistoryEntry[];
}

const EVAL_RECIPE = `
import { defineAsset, group, part, box } from "tideforge";
export default defineAsset({
  name: "eval_probe",
  palette: { grey: { color: "#8a8f96", roughness: 0.6, metallic: 0.1 } },
  build: () => [
    group("root", [
      part("base", box({ size: [2, 0.4, 2] }), "grey", { pos: [0, 0.2, 0] }),
      part("post", box({ size: [0.5, 1.6, 0.5] }), "grey", { pos: [0, 1.2, 0] }),
    ]),
  ],
});
`;

export function defaultStoreDir(): string {
  return process.env.TIDEFORGE_HOME || path.join(os.homedir(), ".tideforge");
}

function storePaths(dir: string): { file: string; historyDir: string } {
  return { file: path.join(dir, "lessons.json"), historyDir: path.join(dir, "history") };
}

export function loadLessonStore(dir = defaultStoreDir()): LessonStore {
  const { file } = storePaths(dir);
  if (!fs.existsSync(file)) {
    return { schema: "tideforge.lessons/1", version: 0, active: [], candidates: [], history: [] };
  }
  const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as LessonStore;
  if (parsed.schema !== "tideforge.lessons/1") throw new Error(`Unsupported lessons schema in ${file}`);
  parsed.active ??= [];
  parsed.candidates ??= [];
  parsed.history ??= [];
  return parsed;
}

function saveLessonStore(store: LessonStore, dir = defaultStoreDir()): void {
  const { file } = storePaths(dir);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(store, null, 2) + "\n");
}

function nextLessonId(store: LessonStore): string {
  const all = [...store.active, ...store.candidates];
  let max = 0;
  for (const l of all) {
    const m = /^L(\d+)$/.exec(l.id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `L${max + 1}`;
}

function snapshotActive(store: LessonStore, version: number, reason: string, dir: string): void {
  const { historyDir } = storePaths(dir);
  fs.mkdirSync(historyDir, { recursive: true });
  const entry: LessonHistoryEntry = {
    version,
    at: new Date().toISOString(),
    reason,
    active: store.active.map((l) => ({ ...l })),
  };
  fs.writeFileSync(path.join(historyDir, `v${version}.json`), JSON.stringify(entry, null, 2) + "\n");
  store.history.push({ version, at: entry.at, reason: entry.reason, active: entry.active.map((l) => ({ ...l })) });
}

/** Record a candidate lesson. Nothing is promoted until eval passes and the user approves. */
export function addLesson(rule: string, dir = defaultStoreDir()): Lesson {
  const text = rule.trim();
  if (!text) throw new Error("lesson rule must not be empty");
  const store = loadLessonStore(dir);
  if ([...store.active, ...store.candidates].some((l) => l.rule === text)) {
    throw new Error(`lesson already exists: ${text}`);
  }
  const lesson: Lesson = { id: nextLessonId(store), rule: text, createdAt: new Date().toISOString() };
  store.candidates.push(lesson);
  saveLessonStore(store, dir);
  return lesson;
}

export interface EvalSummary {
  passed: boolean;
  at: string;
  total: number;
  failed: string[];
  candidates: Array<{ id: string; passed: boolean }>;
}

/** Run the deterministic smoke asset and any provided recipe files. */
export async function runEvalSuite(recipePaths: string[] = []): Promise<{ passed: boolean; total: number; failed: string[] }> {
  const failed: string[] = [];
  let total = 0;

  // 1. Embedded smoke recipe: must compile, build, pass checks, and be deterministic.
  total++;
  try {
    const spec = evaluateRecipeSource(EVAL_RECIPE, "eval_probe.ts");
    const asset = compileAsset(spec);
    const a = buildGlb(asset).glb;
    const b = buildGlb(asset).glb;
    const ha = createHash("sha256").update(a).digest("hex");
    const hb = createHash("sha256").update(b).digest("hex");
    if (ha !== hb) failed.push("smoke: non-deterministic GLB bytes");
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tideforge-eval-"));
    try {
      const res = buildAssetSpec(spec, { outDir: tmp });
      if (!res.ok) failed.push(`smoke: ${res.summary.errors} error(s) in diagnostics`);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  } catch (err) {
    failed.push(`smoke: ${(err as Error).message}`);
  }

  // 2. Caller-provided recipes (or local recipes/*.ts when present).
  let recipes = recipePaths;
  if (recipes.length === 0) {
    const localDir = path.resolve(process.cwd(), "recipes");
    if (fs.existsSync(localDir)) {
      recipes = fs
        .readdirSync(localDir)
        .filter((f) => f.endsWith(".ts"))
        .sort()
        .map((f) => path.join(localDir, f));
    }
  }
  for (const recipe of recipes) {
    total++;
    try {
      const res = await checkRecipe(recipe);
      if (!res.checksOk || res.summary.errors > 0) {
        failed.push(`${path.basename(recipe)}: ${res.summary.errors} error(s), checksOk=${res.checksOk}`);
      }
    } catch (err) {
      failed.push(`${path.basename(recipe)}: ${(err as Error).message}`);
    }
  }
  return { passed: failed.length === 0, total, failed };
}

/** Evaluate all pending candidates. Approved lessons are never re-evaluated. */
export async function evaluateLessons(dir = defaultStoreDir(), recipePaths: string[] = []): Promise<EvalSummary> {
  const store = loadLessonStore(dir);
  const at = new Date().toISOString();
  let suite = { passed: true, total: 0, failed: [] as string[] };
  if (store.candidates.length > 0) {
    suite = await runEvalSuite(recipePaths);
  }
  const candidates: Array<{ id: string; passed: boolean }> = [];
  for (const c of store.candidates) {
    c.eval = { passed: suite.passed, at, checks: suite.total, failed: suite.failed };
    candidates.push({ id: c.id, passed: suite.passed });
  }
  saveLessonStore(store, dir);
  return { passed: suite.passed, at, total: suite.total, failed: suite.failed, candidates };
}

/** Promote a candidate to active only if its latest evaluation passed. Versioned + reversible. */
export function approveLesson(id: string, dir = defaultStoreDir()): { version: number; lesson: Lesson } {
  const store = loadLessonStore(dir);
  const idx = store.candidates.findIndex((c) => c.id === id);
  if (idx < 0) throw new Error(`No pending lesson "${id}" (see: tideforge learn list)`);
  const lesson = store.candidates[idx];
  if (!lesson.eval) throw new Error(`Lesson ${id} has not been evaluated (run: tideforge learn eval)`);
  if (!lesson.eval.passed) throw new Error(`Lesson ${id} failed evaluation and cannot be approved`);
  store.candidates.splice(idx, 1);
  lesson.approvedAt = new Date().toISOString();
  if (store.version === 0 && !store.history.some((h) => h.version === 0)) {
    snapshotActive(store, 0, "initial", dir);
  }
  store.active.push(lesson);
  store.version += 1;
  snapshotActive(store, store.version, `approve ${id}`, dir);
  saveLessonStore(store, dir);
  return { version: store.version, lesson };
}

export function rejectLesson(id: string, dir = defaultStoreDir()): Lesson {
  const store = loadLessonStore(dir);
  const idx = store.candidates.findIndex((c) => c.id === id);
  if (idx < 0) throw new Error(`No pending lesson "${id}"`);
  const [lesson] = store.candidates.splice(idx, 1);
  saveLessonStore(store, dir);
  return lesson;
}

/** Restore active lessons from a recorded version snapshot; bumps version so history stays linear. */
export function revertLessons(version: number, dir = defaultStoreDir()): { version: number; active: Lesson[] } {
  const { historyDir } = storePaths(dir);
  const snapPath = path.join(historyDir, `v${version}.json`);
  if (!fs.existsSync(snapPath)) throw new Error(`No lesson history snapshot for version ${version}`);
  const snap = JSON.parse(fs.readFileSync(snapPath, "utf8")) as LessonHistoryEntry;
  const store = loadLessonStore(dir);
  if (store.version === 0 && !store.history.some((h) => h.version === 0)) {
    snapshotActive(store, 0, "initial", dir);
  }
  store.active = snap.active.map((l) => ({ ...l }));
  store.version += 1;
  snapshotActive(store, store.version, `revert to v${version}`, dir);
  saveLessonStore(store, dir);
  return { version: store.version, active: store.active };
}

export function listLessons(dir = defaultStoreDir()): { version: number; active: Lesson[]; candidates: Lesson[]; history: LessonHistoryEntry[] } {
  const store = loadLessonStore(dir);
  return { version: store.version, active: store.active, candidates: store.candidates, history: store.history };
}

/** Compact text block agents can prepend to their system prompt. */
export function lessonsPrompt(dir = defaultStoreDir()): string {
  const store = loadLessonStore(dir);
  if (store.active.length === 0) return "";
  return store.active.map((l) => `- [${l.id}] ${l.rule}`).join("\n");
}
