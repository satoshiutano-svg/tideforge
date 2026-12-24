---
name: tideforge-workflow
description: Tideforge command loop, token discipline, finishing checklist and final report template. Load for any end-to-end asset task or before changing an approved asset (regression with --against).
---

# Workflow — fast, cheap, verified

## Pick the loop

**New asset**
1. `tideforge-reference` ritual: 3–6 images → view → reference block → 3–6 simple primitives.
2. `tideforge new <name> --template prop|furniture|vehicle|building|character` → `recipes/<name>.ts`.
3. Edit using `tideforge-recipe` + `tideforge-materials`.
4. `tideforge quick recipes/<name>.ts` → fix `err` lines → open `out/<name>/views.png` → compare → edit (max 3 blockout passes).
5. Only if a detail or angle is still unclear: `tideforge view recipes/<name>.ts --azimuth ... --size 512 --fast` or `--camera closeup`.
6. Finish checklist below.

**Changing an approved asset** (never compare against the same folder you just wrote)
1. Build the new version into a new folder and compare:
   `tideforge quick recipes/<name>.ts --out out/<name>_new --against out/<name>`
2. Read only the compare lines + any gremlins. Exit 1 = regression; fix it.
3. Accept by telling the user the new folder (or rebuild to `out/<name>` after the diff is clean).

**Format / deliverable / regression check**
- All formats: `tideforge build recipe.ts --format all --preview all --report` (only when asked).
- Inspect an existing file: `tideforge inspect <file> [--json]`; diff two builds: `tideforge compare <old> <new>`.
- MCP only: see `tideforge-mcp`.

## Token discipline

- Never print or read whole `manifest.json`, `report.json`, `views.png` as base64, or the GLB.
  Use `quick` (2–3 lines), `inspect --json` parsed fields, `grep` on specific keys.
- Read the one-line stats + gremlins; don't dump the full `check --json` arrays unless debugging.
- Prefer one `views.png` image over many single-angle renders; view it once per pass.
- Reuse `tideforge-recipe` / `tideforge-materials` loaded once; don't re-read docs every step.
- In the final answer quote stats and paths only, unless the user asks for detail.

## Finish checklist

- [ ] `tideforge quick recipes/<name>.ts` exits 0 (no `err` gremlins; warnings understood).
- [ ] `out/<name>/views.png` compared with the reference images; biggest mismatches fixed or named honestly.
- [ ] Reference block comment at the top of the recipe; refs only in `/tmp/tideforge-refs/<name>/`.
- [ ] Budget explicit in the recipe (`triangles`, `bytes`, `parts`, optional `maxDimension`).
- [ ] Asset in metres, Y-up, front +Z, feet on y=0, unique part names, palette keys all used.
- [ ] If the asset changed: `--against` diff clean (no new failing checks).
- [ ] No stray files inside the repo (renders live in `out/`, which is gitignored).
- [ ] No commit/push/publish/delete without explicit user approval.

## Final report template (4 lines)

```
Built `recipes/<name>.ts` → `out/<name>/<name>.glb` + `views.png`.
Stats: Nt tris, Nv verts, KB, N parts, bounds W×H×D m; gremlins: 0 err, N warn.
Matches reference: silhouette/proportions/palette/details — <any gap honestly>.
Next: <optional close-up / formats / regression step>.
```

If blocked: same error after 3 tries → report `BLOCKED`, the exact command, stderr, what you tried.
