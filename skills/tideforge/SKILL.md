---
name: tideforge
description: Start here for any Tideforge 3D asset. This one skill is enough to build a clean, recognizable asset from a TypeScript recipe to GLB with previews; it also routes to 7 optional helper skills (reference, recipe, materials, look, debug, workflow, mcp).
---

# Tideforge — start here

One TypeScript recipe → game-ready GLB (+ glTF/OBJ/STL/PLY) + CPU previews + fixes.
**You can finish a complete asset with this file alone.** Other skills are optional helpers.

Run commands from your workspace folder next to `./tideforge`. On Windows use `tideforge.exe`; from a source clone without the binary, use `node src/cli.ts` in place of `./tideforge`.
World rules: **Y-up, metres, front +Z, feet on y = 0**.

## 5-step fast path

1. **Write `recipes/<name>.ts`** using this skeleton, then replace the sample part and palette with your object's parts (breakdowns in `tideforge-recipe`, palettes in `tideforge-materials`):

```ts
import { defineAsset, group, part, box } from "tideforge";

export default defineAsset({
  name: "my_asset",
  title: "My Asset",
  units: "meters",
  background: "#12151a",
  palette: { oak: { color: "#8a5a32", roughness: 0.8, texture: "wood" } },
  budget: { triangles: 8000, bytes: 300_000, parts: 60 },
  build: () => [
    group("root", [part("base", box({ size: [1, 0.2, 1], bevel: 0.02 }), "oak", { pos: [0, 0.1, 0] })]),
  ],
});
```

2. **Reference (optional).** If you can fetch and view images, load `tideforge-reference` and collect 3–6 images (fast: `./tideforge refs "<subject>"`). If not, write the `// REFERENCE` block from knowledge with `assumed: true` and continue. Then edit the recipe: sizes, parts, palette.

3. **Build + check:**
   `./tideforge quick recipes/my_asset.ts`
   Prints 3 lines: `ok …`, output paths, and `next: …`. Writes `out/my_asset/my_asset.glb` + fast 1024² `out/my_asset/views.png`.
   On `err TFxxx … | fix: …`: apply the **first** fix and rerun. Warnings do not block.

4. **Open `out/my_asset/views.png`** and answer these 6 questions:
   - [ ] Silhouette matches the reference (or what you described)?
   - [ ] Proportions right (width : height : depth)?
   - [ ] Feet touch `y = 0`; nothing floating, sunk or cut off?
   - [ ] 3–5 main colors read correctly (wood, metal, glass look right)?
   - [ ] Recognizable as the object in one second?
   - [ ] No clutter of tiny parts; signature feature present?

   Fix the **biggest** mismatch only → rerun `quick` → open the new `views.png`. Max 3 passes, then 1 detail pass.

5. **Report in 4 lines:** what you built (recipe → GLB + views.png) · stats (tris, verts, KB, parts, bounds, gremlins) · matches reference + any honest gap · next step. Full finish checklist: `tideforge-workflow`.

## Primitive chooser

| Shape you see | Use |
| --- | --- |
| crate, wall, panel, car body | `box({ size: [x, y, z], bevel: 0.02 })` |
| wheel, pipe, leg, post, drum | `cylinder({ radius, height, segments: 16 })` (axis Y; wheel: `rot: [0, 0, Math.PI / 2]`) |
| bottle, vase, lamp base, turned leg | `lathe({ profile: [[r, y], ...], segments: 20 })` |
| hull, car shell, canopy, curved roof | `loft({ sections: [{ z, points: [[x, y], ...] }] })` |
| handle, rail, frame, cable | `tube({ points: [[x, y, z], ...], radius })` |
| sign, gable, flat bracket | `extrude({ points: [[x, y], ...], depth })` |
| row of slats, bars, bolts | loop + `transformGeometry` + `mergeGeometries` |
| head, boulder, fruit, globe | `sphere({ radius })` (squash with `scale`) |

More part recipes (chair, barrel, lantern, car, house, tree) are in `tideforge-recipe`.

## Hard rules

- One file, only `import ... from "tideforge"`. No other imports, files or network.
- `part(name, geometry, "paletteKey", { pos, rot, scale })`. Transforms use `pos`/`rot`/`scale` (radians), **not** `position`/`rotation`.
- Names of parts and groups are unique across the whole asset.
- Bevel every box bigger than 20 cm: `box({ size: [x, y, z], bevel: 0.02 })`. Raw boxes look like programmer art.
- Use 3–6 palette keys and use them all. Real metals: `metallic 0.85–0.95`. Everything else: `metallic ≤ 0.05`.
- Set an explicit `budget: { triangles: 8000, bytes: 300_000, parts: 60 }`.
- Never print `manifest.json`, `report.json`, GLB or base64 into the conversation.
- Never commit, push, publish or delete user files unless the user explicitly says yes.
- Same error 3 times → stop and report BLOCKED with the exact command and error.

## Quick error fixes

- `err recipe.ts: …` syntax/type error → read the reported line in the recipe, fix the odd line, rerun.
- `TF020–TF023` budget → merge same-material parts, lower segments (cylinder 16, sphere 16×10), or raise that budget value.
- `TF042` unused palette key (warn) → use the key on a part or delete it.
- `TF011` zero-area triangle → remove duplicate/collinear points or reduce bevel.
- `TF045` textured primitive without UVs → use a built-in primitive or drop `texture`.
- Anything else → load `tideforge-debug`.

## When you need more (load only one)

| Skill | Load when |
| --- | --- |
| `tideforge-reference` | You have image/web tools: 3–6 reference images → reference block → compare |
| `tideforge-recipe` | Part breakdown menus, full API, shape patterns, common recipe mistakes |
| `tideforge-materials` | Ready-to-copy full `palette: {}` blocks for wood, furniture, vehicle, building, lantern |
| `tideforge-look` | Visual QA checklist, defect → fix table, `view` angles and modes |
| `tideforge-debug` | Any TFxxx error, budget cuts, normals/winding, 3-strike rule |
| `tideforge-workflow` | Edit-with-`--against` regression, finish checklist, report template |
| `tideforge-mcp` | Using Tideforge over MCP or adding the server |

Commands: `./tideforge skill <name>` prints one skill · `./tideforge skill --install` installs all 8 · `./tideforge mcp` starts the stdio MCP server · `./tideforge learn` manages lessons.
