---
name: tideforge-workflow
description: Edit/finish workflow: build to a new folder with --against for approved assets, pass ladder for heroes (cheap → final), token discipline, finish checklist, 4-line report. Load when editing an approved asset or finishing a task.
---

# Workflow — verify, don't regress

## New asset (fast path)

Front door `tideforge` covers the loop: `./tideforge new <template> <name> [--quick]` or write the recipe → `./tideforge quick recipes/<name>.ts` → view `out/<name>/views.png` → fix biggest mismatch → realism/detail pass → report.

Reference photos stay part of quality: 4 photos on one labeled 2K `refs.png`, view once, write the `REFERENCE` block (or `assumed: true` offline); rerun `refs --again` if weak. Load `tideforge-reference` only for the full ritual.

**Pass ladder (heroes, baked gear, rigs):** stay cheap while forms settle — `humanoidBase` 40–60, bake `size` 256, `--fast` / single-angle `--size 512` views; blockout passes ≤ 3. Then the final pass: 72–90, bake 512, `quick`. Final hero checks are 5–10× slower in the tiny binary — never loop at final settings.

## Changing an approved asset (never compare against the folder you just wrote)

1. Build to a new folder and compare:
   `./tideforge quick recipes/<name>.ts --out out/<name>_new --against out/<name>`
2. Read only the compare lines + gremlins. Exit 1 = regression; fix it.
3. Accept: rebuild to `out/<name>` once the diff is clean; tell the user.

## Token discipline

- Never print or read whole `manifest.json`, `report.json`, GLB or base64. Use `quick` (3 lines) and parsed `inspect --json`.
- One `views.png` per pass; no `--preview all` or diagnostic modes unless asked. Final answer: stats + paths only.

## Finish checklist

- [ ] `./tideforge quick recipes/<name>.ts` exits 0 (no `err`; warnings understood).
- [ ] `out/<name>/views.png` compared with reference; biggest mismatches fixed or named honestly.
- [ ] **Realism pass done:** major surfaces textured (flat only glass/emissive/rubber/tiny), secondary forms/seams/trim/fasteners/wear, no toy/blockout look.
- [ ] `// REFERENCE` at recipe top (refs in `/tmp/tideforge-refs/<name>/`, or `assumed: true`); hero: face/hands/garments/bake checked.
- [ ] Explicit budget; metres, Y-up, front +Z, feet `y=0`; unique names; all palette keys used; props 15–30k tris / 0.6–1.2 MB / 80–150 parts, heroes 40–120k / 3–8 MB / 150–260.
- [ ] Changed asset: `--against` diff clean (no new failing checks). No stray files; no commit/push/delete without approval.

## Final report (4 lines)

```
Built `recipes/<name>.ts` → `out/<name>/<name>.glb` + `views.png`.
Stats: Nt tris, Nv verts, KB, N parts, bounds W×H×D m; gremlins: 0 err, N warn.
Matches reference: silhouette/proportions/materials/textures/details — <any gap honestly>.
Next: <optional close-up / formats / regression step>.
```

Blocked: same error after 3 tries → report `BLOCKED`, exact command, stderr, what you tried.
