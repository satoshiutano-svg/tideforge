---
name: tideforge
description: Build procedural 3D assets from TypeScript recipes to GLB/OBJ/STL/PLY with previews, diagnostics, and compact agent-friendly output.
---

# Tideforge

Write one self-contained TypeScript recipe, build it with tiny commands, inspect files without guessing.

## Commands (run in any project; binary is `tideforge`, source is `node src/cli.ts`)

- `tideforge build recipe.ts` → writes `out/<name>/` (GLB + manifest.json). One line: `ok name Nt Nv KB → path`
- `tideforge build recipe.ts --preview` → `views.png`: one 2K (2048²) 2×2 image of four 1K angle renders (default preview); `--fast` halves it
- `tideforge build recipe.ts --format all --preview all --report --ascii` → all formats, views/hero/sheet/diagnostics PNGs, report.json, ASCII
- `tideforge view recipe.ts --azimuth 120 --elevation 30 --size 1024` → one arbitrary-angle PNG (`--azimuth` takes a comma list); `--camera NAME` uses a recipe `views` preset; `--mode beauty|wireframe|normals|albedo|uv|clay`
- `tideforge build recipe.ts --against prevDir` → regression diff (exit 1 on new errors/regressions)
- `tideforge inspect file.glb [--json] [--ascii]` → stats, bounds, gremlins with fixes (works on glb/gltf/obj/stl/ply)
- `tideforge compare beforeDir afterDir [--json]`
- `tideforge check recipe.ts` → compile + validate, writes nothing
- `tideforge mcp` → stdio MCP server (tools: tideforge_build, tideforge_view, tideforge_check, tideforge_inspect, tideforge_compare, tideforge_api, tideforge_lessons)
- `tideforge skill [--install]` → print or install this skill for Claude Code / Codex / OpenCode
- `tideforge learn add "<rule>"` → candidate lesson; `learn eval`; user runs `learn approve <id>`; `learn prompt` prints active rules

Flags: `--out DIR`, `--format glb,gltf,obj,stl,ply|all`, `--preview views,hero,sheet,diag|all`, `--views-size N`, `--ascii`, `--report`, `--json`, `--fast`, `--ssaa 1-4`, `--hero-size N`, `--sheet-tile WxH`, `--no-ssao`, `-q`. View flags: `--azimuth LIST`, `--elevation N`, `--fov N`, `--size N`, `--camera NAME`, `--mode MODE`, `--no-ground`.
Exit codes: 0 ok · 1 asset/check/regression failure · 2 usage/IO error.
Gremlin codes are stable: TF001 non-finite, TF003 bad container, TF010 normals, TF011 degenerate, TF012 index range, TF013 winding, TF020-023 budgets, TF030-032 scale, TF040-045 materials/UVs.

## Recipe shape

```ts
import { defineAsset, group, part, box, cylinder, sphere, lathe, loft, tube, torus, cone, extrude, mergeGeometries, flatFaces, transformGeometry, quatFromEulerXYZ, TAU, type Geometry } from "tideforge";

export default defineAsset({
  name: "my_asset",                    // [a-zA-Z0-9_-]
  title: "My Asset",
  units: "meters",
  background: "#101820",
  palette: {
    oak: { color: "#7a5230", roughness: 0.8, texture: "wood" },       // texture: wood|metal|fabric|stone|checker
    steel: { color: "#8a9199", roughness: 0.32, metallic: 0.9, texture: "metal" },
  },
  budget: { triangles: 12000, bytes: 400_000, parts: 120 },
  views: {                                   // optional camera presets -> glTF cameras + view --camera
    hero: { eye: [1.6, 1.1, 2.2], target: [0, 0.7, 0], fov: 35 },
  },
  build: () => [
    group("root", [
      part("base", box({ size: [2, 0.3, 1.2] }), "oak", { pos: [0, 0.15, 0] }),
      part("post", cylinder({ radius: 0.12, height: 1.6, segments: 16 }), "steel", { pos: [0, 1.1, 0] }),
    ]),
  ],
});
```

Geometry helpers return `{ positions: Float32Array, normals: Float32Array, indices: Uint32Array }` (Y up, meters).
Box: `box({ size:[x,y,z], bevel? })` · Cylinder: `cylinder({ radius | radiusTop/radiusBottom, height, segments?, cap?, flat? })` · Sphere: `sphere({ radius, widthSegments?, heightSegments? })` · Cone: `cone({ radius, height, segments? })` · Torus: `torus({ radius, tube, radialSegments?, tubularSegments?, arc? })` · Lathe: `lathe({ profile:[[r,y],...], segments?, cap?, flat? })` · Loft: `loft({ sections:[{ z, points:[[x,y],...] }], cap?, smooth? })` · Tube: `tube({ points:[[x,y,z],...], radius, radialSegments?, closed?, caps? })` · Extrude: `extrude({ points:[[x,y],...], depth })` (XY polygon extruded along Z, centred on z=0).
Transforms: `part(name, geometry, material, { pos, rot, scale, quat })`; inline material `{ color, roughness?, metallic?, alpha?, emissive?, emissiveStrength?, doubleSided?, texture? }` also works.
Every recipe is self-contained: only `import ... from "tideforge"`; no other imports (works in the single binary).

## Workflow that saves tokens

1. Run `tideforge build recipe.ts --ascii` (or `--json`) → read the one-line stats + gremlins.
2. Fix gremlins by code and `fix:` hint before rendering images.
3. Ask for eyes: `--preview` gives `views.png` (four 1K angles in one 2K 2×2 grid); `--preview all` adds hero.png, sheet.png, diagnostics.png; `view --azimuth N` / `view --camera NAME` for a close-up or interior.
4. Before changing an approved asset, build to a new `--out` and use `--against` to catch regressions.
5. Never dump manifest.json or report.json wholesale; use `inspect --json` or read specific fields.
