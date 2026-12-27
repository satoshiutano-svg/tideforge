// Phase 1 PBR gate: new procedural map kinds, pure-code material presets,
// lighting presets, exposure and GGX/energy-conserving shading behavior.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  compileAsset, resolveMaterialSpec, runChecks, validateGlbStructure, buildGlb, readGlb,
  getMapData, getMapPng, pngInfo, texturePattern, TEXTURE_KINDS,
  prepareScene, renderViewPrepared, LIGHTING_PRESETS,
  MATERIAL_PRESETS, MATERIAL_PRESET_NAMES, materialPreset,
  type LightingPreset, type TextureKind,
} from "../src/index.ts";
import { evaluateRecipeSource } from "../src/build.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI = path.join(ROOT, "src", "cli.ts");
const NEW_KINDS: TextureKind[] = ["skin", "nylon", "ripstop", "denim", "rubber", "camo"];

function tempDir(tag: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `tideforge-pbr-${tag}-`));
}

test("new procedural map kinds are tileable, deterministic and valid PBR maps", () => {
  for (const kind of NEW_KINDS) {
    assert.ok(TEXTURE_KINDS.includes(kind), `${kind} registered in TEXTURE_KINDS`);
    // Seamless: texturePattern normalises u/v to 1 at the wrap boundary.
    for (let i = 0; i < 16; i++) {
      const t = i / 16;
      assert.ok(Math.abs(texturePattern(kind, 0, t) - texturePattern(kind, 1, t)) < 1e-9, `${kind} u seam`);
      assert.ok(Math.abs(texturePattern(kind, t, 0) - texturePattern(kind, t, 1)) < 1e-9, `${kind} v seam`);
    }
    const albedo = getMapData(kind, "albedo", 256);
    const albedo2 = getMapData(kind, "albedo", 256);
    assert.equal(albedo.length, 256 * 256 * 4);
    assert.equal(albedo, albedo2, `${kind} albedo cache hits same buffer`);
    assert.deepEqual([...getMapPng(kind, "albedo", 256)], [...getMapPng(kind, "albedo", 256)], `${kind} PNG deterministic`);
    assert.equal(pngInfo(getMapPng(kind, "albedo", 256)).valid, true);
    let minA = 255, maxA = 0;
    for (let i = 0; i < albedo.length; i += 4) {
      const v = albedo[i];
      if (v < minA) minA = v;
      if (v > maxA) maxA = v;
      assert.equal(albedo[i + 3], 255);
    }
    assert.ok(maxA - minA > 8, `${kind} albedo must have pattern contrast`);
    const normal = getMapData(kind, "normal", 256);
    for (let i = 0; i < 256 * 256; i++) {
      const nx = normal[i * 4] / 127.5 - 1;
      const ny = normal[i * 4 + 1] / 127.5 - 1;
      const nz = normal[i * 4 + 2] / 127.5 - 1;
      assert.ok(Math.abs(Math.hypot(nx, ny, nz) - 1) < 0.02, `${kind} normal ${i} unit length`);
      assert.ok(nz > 0, `${kind} normal Z positive`);
    }
    const orm = getMapData(kind, "orm", 256);
    assert.equal(orm.length, 256 * 256 * 4);
    for (let i = 0; i < orm.length; i += 4) {
      assert.ok(orm[i] >= 0 && orm[i] <= 255);
      assert.ok(orm[i + 1] > 40 && orm[i + 1] < 250, `${kind} roughness in dielectric range`);
      assert.equal(orm[i + 2], 0, `${kind} non-metal`);
      assert.equal(orm[i + 3], 255);
    }
  }
});

test("camo albedo carries four woodland palette zones and weave-driven ORM", () => {
  const size = 256;
  const camo = getMapData("camo", "albedo", size);
  let olive = 0, khaki = 0, dark = 0, brown = 0, colored = 0;
  for (let i = 0; i < camo.length; i += 4) {
    const r = camo[i], g = camo[i + 1], b = camo[i + 2];
    if (Math.abs(r - g) + Math.abs(g - b) > 12) colored++;
    if (g > r && g > b && g > 78) olive++;
    if (r > 130 && g > 110 && b < 125) khaki++;
    if (r < 80 && g < 88 && b < 78) dark++;
    if (r > 70 && r < 125 && g < 92 && b < 72) brown++;
  }
  const total = size * size;
  assert.ok(colored > total * 0.9, "camo albedo must not be grayscale");
  for (const [name, n] of Object.entries({ olive, khaki, dark, brown })) {
    assert.ok(n > total * 0.03, `camo zone ${name} too small (${n} px)`);
  }
  // ORM roughness follows the fabric weave, not the four camo colour bands.
  const orm = getMapData("camo", "orm", size);
  let uniqueRough = new Set<number>();
  for (let i = 0; i < orm.length; i += 4) uniqueRough.add(orm[i + 1]);
  assert.ok(uniqueRough.size >= 5, `camo roughness should vary with weave (got ${uniqueRough.size} values)`);
  for (let i = 0; i < orm.length; i += 4) {
    assert.ok(orm[i + 1] >= 185 && orm[i + 1] <= 232, "camo roughness stays in the preset 0.72-0.9 band");
  }
});

test("material preset library resolves, clones safely and dedupes in recipes", () => {
  const expectNames = [
    "skin", "skinDark", "nylon", "ripstop", "camo", "denim", "leather", "leatherBlack",
    "rubber", "polymer", "gunmetal", "steel", "brass", "wornMetal", "glass", "canvas", "mud",
  ];
  assert.deepEqual([...MATERIAL_PRESET_NAMES].sort(), [...expectNames].sort());
  for (const name of MATERIAL_PRESET_NAMES) {
    const preset = materialPreset(name);
    const resolved = resolveMaterialSpec(name, preset);
    assert.ok(resolved.roughness >= 0 && resolved.roughness <= 1, `${name} roughness`);
    assert.ok(resolved.metallic >= 0 && resolved.metallic <= 1, `${name} metallic`);
    assert.equal(resolved.mapSize, 256);
    if (preset.maps?.albedo) assert.equal(resolved.maps.albedo, preset.maps.albedo);
    if (preset.maps?.normal) assert.equal(resolved.maps.normal, preset.maps.normal);
    if (preset.maps?.orm) assert.equal(resolved.maps.orm, preset.maps.orm);
  }
  assert.equal(materialPreset("camo").color, "#ffffff");
  assert.equal(materialPreset("glass").alpha, 0.3);
  assert.equal(materialPreset("glass").doubleSided, true);

  // Returns fresh objects and merges map overrides.
  const a = materialPreset("steel");
  const b = materialPreset("steel", { roughness: 0.1, maps: { albedo: "rust" } });
  assert.equal((MATERIAL_PRESETS.steel as any).roughness, 0.26);
  assert.equal(b.roughness, 0.1);
  assert.equal(b.maps?.normal, "metal");
  assert.equal(b.maps?.albedo, "rust");
  assert.notEqual(a.maps, b.maps);
  assert.throws(() => materialPreset("nope" as any), /unknown preset/);

  // Recipe helpers consume materialPreset through the injected runtime and dedupe clones.
  const spec = evaluateRecipeSource(`
    import { defineAsset, part, sphere, materialPreset } from "tideforge";
    export default defineAsset({
      name: "preset_crate",
      palette: {
        a: materialPreset("camo", { color: "#ffffff" }),
        b: materialPreset("camo", { color: "#ffffff" }),
        c: materialPreset("steel"),
      },
      budget: { triangles: 20000, bytes: 3_000_000 },
      build: () => [
        part("a", sphere({ radius: 0.4, widthSegments: 16, heightSegments: 10 }), "a", { pos: [-0.5, 0.4, 0] }),
        part("b", sphere({ radius: 0.4, widthSegments: 16, heightSegments: 10 }), "b", { pos: [0.5, 0.4, 0] }),
        part("c", sphere({ radius: 0.4, widthSegments: 16, heightSegments: 10 }), "c", { pos: [0, 0.4, 0.9] }),
      ],
    });
  `, "preset.ts");
  const asset = compileAsset(spec);
  assert.equal(asset.materials.length, 2, "identical material presets dedupe");
  const built = buildGlb(asset);
  assert.deepEqual(validateGlbStructure(built.glb).errors, []);
  const parsed = readGlb(built.glb);
  const doc: any = parsed.json;
  assert.equal(doc.materials.length, 2);
  // camo albedo/normal/orm + steel albedo/normal/orm maps.
  assert.equal(doc.images.length, 6);
  const camoMat = doc.materials.find((m: any) => m.name === "a" || m.name === "b");
  assert.ok(camoMat.pbrMetallicRoughness.baseColorTexture);
  assert.ok(camoMat.normalTexture);
  assert.ok(camoMat.occlusionTexture);
  assert.ok(runChecks(asset, built.glb).every((c) => c.ok));
});

function probeAsset(color: string, roughness: number, metallic: number) {
  return compileAsset(evaluateRecipeSource(`
    import { defineAsset, part, sphere } from "tideforge";
    export default defineAsset({
      name: "pbr_probe_${color.slice(1)}_${Math.round(roughness * 100)}_${Math.round(metallic * 100)}",
      palette: { m: { color: "${color}", roughness: ${roughness}, metallic: ${metallic} } },
      build: () => [part("ball", sphere({ radius: 0.42, widthSegments: 32, heightSegments: 22 }), "m")],
    });
  `, "probe.ts"));
}

const PROBE_OPTS = {
  width: 180, height: 180, ssaa: 1, azimuth: -35, elevation: 19, fov: 30, fill: 0.86,
  ground: false, shadow: false, ssao: false,
} as const;

interface ProbeStats { mean: number; max: number; bright: number; r: number; g: number; b: number }

function probeStats(rgba: Uint8Array): ProbeStats {
  let n = 0, sum = 0, max = 0, bright = 0, r = 0, g = 0, b = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const R = rgba[i], G = rgba[i + 1], B = rgba[i + 2];
    const l = 0.2126 * R + 0.7152 * G + 0.0722 * B;
    n++; sum += l;
    if (l > max) max = l;
    if (l > 200) bright++;
    r += R; g += G; b += B;
  }
  return { mean: sum / n, max, bright, r: r / n, g: g / n, b: b / n };
}

test("lighting presets render distinct deterministic beauty frames and reject bad values", () => {
  const grey = probeAsset("#8090a0", 0.55, 0);
  const scene = prepareScene(grey);
  const frames = new Map<LightingPreset, Uint8Array>();
  for (const preset of LIGHTING_PRESETS) {
    const a = renderViewPrepared(scene, { ...PROBE_OPTS, lighting: preset });
    const b = renderViewPrepared(scene, { ...PROBE_OPTS, lighting: preset });
    assert.equal(a.width, 180);
    assert.equal(a.height, 180);
    assert.deepEqual(a.rgba, b.rgba, `${preset} deterministic`);
    frames.set(preset, a.rgba);
  }
  const names = [...frames.keys()];
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      const a = frames.get(names[i])!, b = frames.get(names[j])!;
      let diff = 0;
      for (let k = 0; k < a.length; k += 4) {
        if (Math.abs(a[k] - b[k]) + Math.abs(a[k + 1] - b[k + 1]) + Math.abs(a[k + 2] - b[k + 2]) > 6) diff++;
      }
      assert.ok(diff > 3000, `${names[i]} vs ${names[j]} should differ visibly (${diff} px)`);
    }
  }
  assert.throws(() => renderViewPrepared(scene, { ...PROBE_OPTS, lighting: "neon" as any }), /lighting preset/);
  assert.throws(() => renderViewPrepared(scene, { ...PROBE_OPTS, exposure: 0 }), /exposure/);
  assert.throws(() => renderViewPrepared(scene, { ...PROBE_OPTS, exposure: Number.NaN }), /exposure/);
});

test("exposure scales before ACES tone mapping", () => {
  const grey = prepareScene(probeAsset("#8090a0", 0.55, 0));
  const dim = probeStats(renderViewPrepared(grey, { ...PROBE_OPTS, exposure: 0.6 }).rgba);
  const base = probeStats(renderViewPrepared(grey, { ...PROBE_OPTS, exposure: 1 }).rgba);
  const bright = probeStats(renderViewPrepared(grey, { ...PROBE_OPTS, exposure: 1.6 }).rgba);
  assert.ok(dim.mean < base.mean - 5, `0.6 exposure darker (${dim.mean.toFixed(1)} vs ${base.mean.toFixed(1)})`);
  assert.ok(bright.mean > base.mean + 5, `1.6 exposure brighter (${bright.mean.toFixed(1)} vs ${base.mean.toFixed(1)})`);
  assert.ok(bright.bright > dim.bright * 3, "higher exposure pushes more pixels into highlights");
});

test("GGX roughness widens metal highlights and tinted metal tints reflections", () => {
  const smooth = prepareScene(probeAsset("#c0c4c8", 0.12, 1));
  const rough = prepareScene(probeAsset("#c0c4c8", 0.72, 1));
  const sImg = renderViewPrepared(smooth, { ...PROBE_OPTS, lighting: "studio" });
  const rImg = renderViewPrepared(rough, { ...PROBE_OPTS, lighting: "studio" });
  const s = probeStats(sImg.rgba);
  const r = probeStats(rImg.rgba);
  assert.ok(r.bright > s.bright * 3, `rough metal spreads highlight (${r.bright} vs ${s.bright} bright px)`);
  assert.ok(s.max >= r.max - 2, `smooth metal keeps the sharper peak (${s.max.toFixed(1)} vs ${r.max.toFixed(1)})`);
  let diff = 0;
  for (let i = 0; i < sImg.rgba.length; i += 4) if (Math.abs(sImg.rgba[i] - rImg.rgba[i]) > 3) diff++;
  assert.ok(diff > 5000, `smooth vs rough must change plenty of pixels (${diff})`);

  const red = probeStats(renderViewPrepared(prepareScene(probeAsset("#d03020", 0.25, 1)), PROBE_OPTS).rgba);
  const green = probeStats(renderViewPrepared(prepareScene(probeAsset("#20d030", 0.25, 1)), PROBE_OPTS).rgba);
  assert.ok(red.r > red.g * 1.5 && red.r > red.b * 1.3, `red metal reflection stays red (${red.r.toFixed(1)},${red.g.toFixed(1)},${red.b.toFixed(1)})`);
  assert.ok(green.g > green.r * 1.5 && green.g > green.b * 1.3, `green metal reflection stays green (${green.r.toFixed(1)},${green.g.toFixed(1)},${green.b.toFixed(1)})`);
});

test("CLI exposes --lighting and --exposure for views and validates ranges", () => {
  const dir = tempDir("cli");
  try {
    const run = (args: string[]) => spawnSync(process.execPath, [CLI, ...args], { cwd: ROOT, encoding: "utf8", timeout: 60_000 });
    const badLight = run(["view", "recipes/lighthouse.ts", "--size", "96", "--fast", "--lighting", "neon", "--out", dir]);
    assert.notEqual(badLight.status, 0);
    assert.match(badLight.stderr, /unknown preset "neon"/);
    const badExp = run(["view", "recipes/lighthouse.ts", "--size", "96", "--fast", "--exposure", "0", "--out", dir]);
    assert.notEqual(badExp.status, 0);
    assert.match(badExp.stderr, /exposure must be/);
    const good = run(["view", "recipes/lighthouse.ts", "--size", "96", "--fast", "--lighting", "dramatic", "--exposure", "1.2", "--out", dir]);
    assert.equal(good.status, 0, good.stderr);
    const png = path.join(dir, "view_az-35_el19.png");
    assert.equal(fs.existsSync(png), true);
    assert.equal(pngInfo(fs.readFileSync(png)).valid, true);
    const help = run(["--help"]);
    assert.match(help.stdout, /--lighting NAME/);
    assert.match(help.stdout, /--exposure N/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
