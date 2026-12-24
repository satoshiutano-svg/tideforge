---
name: tideforge-workflow
description: Tideforge command loop, edit-with-against regression check, token discipline, finishing checklist and 4-line report template. Load for an end-to-end asset task or before changing an approved asset.
---

# Workflow — short loop, verified result

## New asset

1. Reference: 3–6 images → view → `REFERENCE` block (or `assumed: true` when offline).
2. `node src/cli.ts new <name> --template prop|furniture|vehicle|building|character` → `recipes/<name>.ts`.
3. Edit with `tideforge-recipe` + `tideforge-materials`.
4. `node src/cli.ts quick recipes/<name>.ts` → fix `err` lines → open `out/<name>/views.png` → fix the biggest mismatch (max 3 blockout passes + 1 detail pass).
5. Unclear detail/angle only: `node src/cli.ts view recipes/<name>.ts --azimuth 90 --elevation 15 --size 512 --fast` or a `--camera closeup` preset.
6. Run the finish checklist and report.

## Changing an approved asset (never compare against the folder you just wrote)

1. Build to a new folder and compare:
   `node src/cli.ts quick recipes/<name>.ts --out out/<name>_new --against out/<name>`
2. Read only the compare lines + gremlins. Exit 1 = regression; fix it.
3. Accept by rebuilding to `out/<name>` after the diff is clean, and tell the user.

## Other tasks

- All formats (only when asked): `node src/cli.ts build recipes/<name>.ts --format all --preview all --report`.
- Inspect a file: `node src/cli.ts inspect <file>` · diff builds: `node src/cli.ts compare <old> <new>`.
- MCP tool calls: see `tideforge-mcp`.

## Token discipline

- Never print or read whole `manifest.json`, `report.json`, GLB, or base64 images. Use `quick` (3 lines) and `inspect --json` parsed fields.
- Read the one-line stats + gremlins; don't dump full `check --json` arrays unless debugging.
- One `views.png` per pass; no `--preview all` or multiple diagnostic modes unless asked.
- Final answer: stats and paths only, unless the user asks for detail.

## Finish checklist

- [ ] `node src/cli.ts quick recipes/<name>.ts` exits 0 (no `err`; warnings understood).
- [ ] `out/<name>/views.png` compared with the reference; biggest mismatches fixed or named honestly.
- [ ] `// REFERENCE ...` comment at the top of the recipe; refs only in `/tmp/tideforge-refs/<name>/`.
- [ ] Budget explicit; asset in metres, Y-up, front +Z, feet on `y=0`; unique part names; all palette keys used.
- [ ] Changed asset: `--against` diff clean (no new failing checks).
- [ ] No stray files in the repo (`out/` is gitignored); no commit/push/publish/delete without explicit approval.

## Final report (4 lines)

```
Built `recipes/<name>.ts` → `out/<name>/<name>.glb` + `views.png`.
Stats: Nt tris, Nv verts, KB, N parts, bounds W×H×D m; gremlins: 0 err, N warn.
Matches reference: silhouette/proportions/palette/details — <any gap honestly>.
Next: <optional close-up / formats / regression step>.
```

Blocked: same error after 3 tries → report `BLOCKED`, exact command, stderr, what you tried.
