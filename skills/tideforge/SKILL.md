---
name: tideforge
description: Start here for any Tideforge 3D asset. This one skill covers the whole fast path — scaffold a realistic textured PBR recipe, build it to GLB with previews, check it and report — with optional helper skills only when needed.
---

# Tideforge — fast path, one skill

One TypeScript recipe → realistic, textured PBR GLB (+ glTF/OBJ/STL/PLY) + CPU previews + fixes.
**Aim for a convincing, textured model — not a flat-colored toy or bare blockout.** Normal task needs only this skill; helpers are optional.

Run commands from your workspace folder next to `./tideforge`. On Windows use `tideforge.exe`; from a source clone without the binary, use `node src/cli.ts` in place of `./tideforge`.
World rules: **Y-up, metres, front +Z, feet on y = 0**.

## Fast path (1 skill, ~5 tool calls)

1. **Scaffold or edit** — `./tideforge new` lists templates (`lantern`, `bench`, `crate`, `house`). `./tideforge new crate wooden_chest` writes a realistic, textured, budgeted `recipes/wooden_chest.ts` with palette, camera presets and `// REFERENCE ... assumed: true`; add `--quick` to scaffold + build in one command. Or edit an existing recipe directly.
2. **Make it the real object** — replace template parts/palette with the object's actual forms, proportions and details. For a real-world object with image tools/network: run `./tideforge refs "<subject>"` (4 photos in one labeled 2K `refs.png`), view that single sheet, and write the `// REFERENCE` block at the top of the recipe (full ritual: `tideforge-reference`). If the batch is weak, rerun with `--again` for 4 fresh photos. Offline or unavailable → keep an `assumed: true` block and continue; do not stall.
3. **Build + validate:** `./tideforge quick recipes/<name>.ts` → 3 lines (`ok …`, outputs, `next: …`), writes `out/<name>/<name>.glb` + fast 1024² four-angle `out/<name>/views.png`. On `err TFxxx … | fix: …` apply the **first** fix only and rerun. Warnings do not block.
4. **Open `out/<name>/views.png` once per pass** and answer the 7 questions below. Fix the **biggest** failed question, rerun `quick`, view once more. Max 3 blockout passes; **always finish with one realism/detail pass** (texture every major surface, secondary forms, seams, trim, fasteners, wear) and rerun `quick`. Need one unclear angle only: `./tideforge view recipes/<name>.ts --camera closeup --size 512 --fast`.
5. **Report in 4 lines** — what you built · stats from the `ok` line · matches reference + honest gap · next step.

Helpers are optional: load `tideforge-recipe` for part breakdown menus, `tideforge-materials` for full palette blocks, `tideforge-look` for the full QA table, `tideforge-debug` for any TFxxx error, `tideforge-workflow` for `--against` edits and the finish checklist, `tideforge-mcp` for MCP setup, `tideforge-reference` for photos.

## 7-question visual QA (open views.png once)

1. **Silhouette** matches the reference / object described?
2. **Proportions** right (width : height : depth, big part positions)?
3. **Ground:** feet on `y = 0`, nothing floating, sunk or cut off?
4. **Materials & textures:** every major surface textured and reads as wood/metal/stone/brick/fabric/leather/paint — not flat plastic?
5. **PBR values & colors:** metals metallic with sharp highlights, rough surfaces matte, 3–5 main colors match?
6. **Recognizable in one second** with the signature feature present?
7. **Realism/detail:** looks like a real object, not a toy — secondary forms, seams, trim, fasteners, wear, no clutter?

Fix the **biggest** mismatch only → rerun `quick`. Done when these pass and the realism pass is complete; state remaining gaps honestly.

## Starter recipe (complete, compiles clean)

```ts
import { defineAsset, group, part, box } from "tideforge";

export default defineAsset({
  name: "my_asset",
  title: "My Asset",
  units: "meters",
  background: "#12151a",
  palette: {
    oak: { color: "#8a5a32", roughness: 0.8, metallic: 0.02, texture: "wood" },
    iron: { color: "#2c3038", roughness: 0.48, metallic: 0.85, texture: "metal" },
    brass: { color: "#c39445", roughness: 0.3, metallic: 0.92, texture: "metal" },
  },
  budget: { triangles: 30000, bytes: 1_200_000, parts: 150 },
  views: { hero: { eye: [1.3, 1.0, 1.5], target: [0, 0.35, 0], fov: 32 } },
  build: () => [
    group("root", [
      part("body", box({ size: [0.8, 0.7, 0.8], bevel: 0.025 }), "oak", { pos: [0, 0.35, 0] }),
      part("band", box({ size: [0.82, 0.07, 0.82], bevel: 0.01 }), "iron", { pos: [0, 0.22, 0] }),
      part("latch", box({ size: [0.11, 0.09, 0.035], bevel: 0.008 }), "brass", { pos: [0, 0.5, 0.42] }),
    ]),
  ],
});
```

## Primitive chooser

| Shape you see | Use |
| --- | --- |
| crate, wall, panel, car body | `box({ size: [x, y, z], bevel: 0.02 })` |
| wheel, pipe, leg, post, drum | `cylinder({ radius, height, segments: 16 })` (axis Y; wheel: `rot: [0, 0, Math.PI / 2]`) |
| bottle, vase, lamp base, turned leg | `lathe({ profile: [[r, y], ...], segments: 20 })` bottom-to-top, `r >= 0` |
| hull, car shell, canopy, curved roof | `loft({ sections: [{ z, points: [[x, y], ...] }] })` equal point counts |
| handle, rail, frame, cable | `tube({ points: [[x, y, z], ...], radius })` |
| sign, gable, flat bracket | `extrude({ points: [[x, y], ...], depth })` XY polygon, centred on Z |
| row of slats, bars, bolts | loop + `transformGeometry` + `mergeGeometries` |
| head, boulder, fruit, globe, knob | `sphere({ radius })` / `cone({ radius, height })` / `torus({ radius, tube })` |

## API cheat sheet

- `defineAsset({ name, title?, description?, units?, background?, palette, budget?, views?, build })` — one `export default`; only `import ... from "tideforge"`.
- `group(name, children, transform?)` · `part(name, geometry, materialKey | MaterialSpec, transform?)` · `at(node, transform)` · `place(node, transform)`.
- Transform: `{ pos?: [x,y,z], rot?: [rx,ry,rz] /* radians */, scale?: number | [x,y,z], quat?: [x,y,z,w] }` — **not** `position`/`rotation`.
- Primitives: `box({ size, bevel? })` · `cylinder({ radius | radiusTop/radiusBottom, height, segments?, cap? })` axis Y · `cone({ radius, height, segments? })` · `sphere({ radius?, widthSegments?, heightSegments? })` · `torus({ radius?, tube?, radialSegments?, tubularSegments?, arc? })` XZ · `lathe({ profile: [[r,y],...], segments?, cap? })` · `loft({ sections: [{ z, points }], cap?, smooth? })` · `tube({ points, radius, radialSegments?, closed?, caps? })` · `extrude({ points, depth })` · `flatFaces(faces, center)`, `flatGeometry`, `smoothNormals`.
- Helpers: `transformGeometry(g, transform)` · `mergeGeometries([...])` · `quatFromEulerXYZ`, `quatMultiply`, `quatLookAt`, `TAU`, `DEG` · ops/rig: see `tideforge-recipe`.
- Material: `{ color: "#rrggbb", roughness?, metallic?, alpha?, emissive?, emissiveStrength?, doubleSided?, texture?, maps? }`. Textures: `wood | metal | fabric | stone | brick | concrete | rust | leather | paint | checker`. `maps:{albedo?,normal?,orm?,normalScale?}` = PBR maps.
- `views: { hero: { eye: [x,y,z], target: [x,y,z], fov? } }` → glTF cameras + `./tideforge view --camera NAME`.

## Hard rules

- **Texture every major surface by default**: `wood | metal | fabric | stone | brick | concrete | rust | leather | paint`. Flat color only for glass, emissive, rubber or tiny parts. Use 4–8 palette keys and use every key.
- Bevel every box bigger than 20 cm (`bevel: 0.01–0.03`). Break big slabs into panels, seams and trim. Raw boxes look like programmer art.
- Roughness: polished 0.05–0.3 · brushed/paint 0.3–0.5 · wood 0.65–0.85 · stone/brick/concrete 0.8–0.92 · fabric/leather/rubber 0.7–0.95. Metallic: real metals 0.85–0.95, everything else ≤ 0.05 (painted metal ≤ 0.2).
- Muted reference-based colors (3–5 main + muted accent); glass with `alpha < 1` also needs `doubleSided: true`; lamps/flames: `emissive` + `emissiveStrength 0.5–1.5`.
- Set an explicit `budget`; realistic assets typically use 15–30k tris / 0.6–1.2 MB / 80–150 parts (code defaults: 40k / 2 MB / 400).
- Unique part/group names; Y-up metres; feet on `y = 0`.
- **One realism/detail pass before done:** surface textures, secondary forms, thickness, seams, trim, fasteners, wear. Never present a bare blockout as final.
- Never print `manifest.json`, `report.json`, GLB or base64 into the conversation. Never commit, push, publish or delete user files without explicit approval.
- Same error 3 times → stop and report BLOCKED with exact command and error.

## Quick fixes

| Symptom | Fix |
| --- | --- |
| `err recipe.ts: …` syntax/type | read the reported line, fix the odd token, rerun |
| `TF020–TF023` budget | merge same-material parts, lower segments (cylinder 16, sphere 16×10), or raise that budget value |
| `TF042` unused palette key (warn) | use the key on a part or delete it |
| `TF011` zero-area triangle | remove duplicate/collinear points or reduce bevel |
| `TF045` textured primitive without UVs | use a built-in primitive or drop `texture` |
| Toy/plastic/blockout look | FAIL: fix forms, proportions, details to reference; ugly never ships |
| Floating/sunk parts | feet on `y = 0`; box centre = `y + height / 2` |
| Wrong silhouette/colour | fix W : H : D and 3–5 colours first, then biggest part |
| Anything else | load `tideforge-debug` |

## Other commands & helpers

- Edit an approved asset: `./tideforge quick recipes/<name>.ts --out out/<name>_new --against out/<name>` → exit 1 = regression; fix it, then rebuild to `out/<name>`.
- Only when asked: `./tideforge build recipes/<name>.ts --format all --preview all --report` · `./tideforge inspect <file>` · `./tideforge compare <old> <new>` · `./tideforge check <recipe>`.
- `./tideforge skill <name>` prints one skill · `./tideforge skill --install` installs all 8 · `./tideforge mcp` starts the MCP server · `./tideforge learn` manages gated lessons · `./tideforge refs "<subject>"` fetches a labeled 2K sheet of 4 reference photos (`--again` = fresh batch).
- Optional helpers: `tideforge-reference`, `tideforge-recipe`, `tideforge-materials`, `tideforge-look`, `tideforge-debug`, `tideforge-workflow`, `tideforge-mcp`.

## Final report (4 lines)

```
Built `recipes/<name>.ts` → `out/<name>/<name>.glb` + `views.png`.
Stats: Nt tris, Nv verts, KB, N parts, bounds W×H×D m; gremlins: 0 err, N warn.
Matches reference: silhouette/proportions/materials/textures/details — <any gap honestly>.
Next: <optional close-up / formats / regression step>.
```
