---
name: tideforge-workflow
description: Tideforge edit and finish workflow: build to a new folder with --against for approved assets, token discipline, realism finish checklist and the 4-line report template. Load when editing an approved asset or finishing a task.
---

# Workflow — verify, don't regress

## New asset (fast path)

The front door `tideforge` skill covers the whole loop in one load: scaffold with `./tideforge new <template> <name> [--quick]` or write the recipe → `./tideforge quick recipes/<name>.ts` → view `out/<name>/views.png` → fix biggest mismatch → realism/detail pass → report.

Reference photos stay part of quality work: 4 photos in one labeled 2K `refs.png` sheet, view it, write the `REFERENCE` block (or `assumed: true` offline); rerun `refs --again` if weak. Load `tideforge-reference` only when you actually need the full ritual.

## Changing an approved asset (never compare against the folder you just wrote)

1. Build to a new folder and compare:
   `./tideforge quick recipes/<name>.ts --out out/<name>_new --against out/<name>`
2. Read only the compare lines + gremlins. Exit 1 = regression; fix it.
3. Accept by rebuilding to `out/<name>` after the diff is clean, and tell the user.

## Token discipline

- Never print or read whole `manifest.json`, `report.json`, GLB, or base64 images. Use `quick` (3 lines) and `inspect --json` parsed fields.
- One `views.png` per pass; no `--preview all` or diagnostic modes unless asked.
- Final answer: stats and paths only, unless the user asks for detail.

## Finish checklist

- [ ] `./tideforge quick recipes/<name>.ts` exits 0 (no `err`; warnings understood).
- [ ] `out/<name>/views.png` compared with the reference; biggest mismatches fixed or named honestly.
- [ ] **Realism pass done:** every major surface textured (flat only for glass/emissive/rubber/tiny parts), secondary forms/seams/trim/fasteners/wear present, no toy/blockout look.
- [ ] `// REFERENCE` comment at the top of the recipe (real refs in `/tmp/tideforge-refs/<name>/`, or `assumed: true`).
- [ ] Explicit budget; metres, Y-up, front +Z, feet on `y=0`; unique part names; all palette keys used; typical realistic 15–30k tris / 0.6–1.2 MB / 80–150 parts.
- [ ] Changed asset: `--against` diff clean (no new failing checks).
- [ ] No stray files in the repo (`out/` stays out); no commit/push/publish/delete without explicit approval.

## Final report (4 lines)

```
Built `recipes/<name>.ts` → `out/<name>/<name>.glb` + `views.png`.
Stats: Nt tris, Nv verts, KB, N parts, bounds W×H×D m; gremlins: 0 err, N warn.
Matches reference: silhouette/proportions/materials/textures/details — <any gap honestly>.
Next: <optional close-up / formats / regression step>.
```

Blocked: same error after 3 tries → report `BLOCKED`, exact command, stderr, what you tried.
