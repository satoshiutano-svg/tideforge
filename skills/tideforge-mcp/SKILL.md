---
name: tideforge-mcp
description: Set up and use the Tideforge stdio MCP server: config snippets for Claude Code, Codex and OpenCode, the tideforge_skill tool, and the 9-tool map with a compact call order. Load when the agent uses MCP tools or needs to add the server.
---

# Tideforge over MCP

Server: `./tideforge mcp` (or `/absolute/path/to/tideforge mcp`; source clone without the binary: use `node src/cli.ts` in place of `./tideforge`).
Zero dependencies, JSON-RPC over stdio. Approving lessons stays user-only on the CLI.

## Add the server

Claude Code:
```bash
claude mcp add tideforge -- /absolute/path/to/tideforge mcp
```

JSON clients (`mcpServers`):
```json
{ "mcpServers": { "tideforge": { "command": "/absolute/path/to/tideforge", "args": ["mcp"] } } }
```

Codex (`~/.codex/config.toml`):
```toml
[mcp_servers.tideforge]
command = "/absolute/path/to/tideforge"
args = ["mcp"]
```

OpenCode: add a local MCP server with command `/absolute/path/to/tideforge` and args `["mcp"]`.
Windows: point `command` at `tideforge.exe`.

## Tools

| Tool | Args | Returns |
| --- | --- | --- |
| `tideforge_skill` | `{ name? }` | 8-skill list (no name) or one skill's markdown; start here |
| `tideforge_new` | `{ template, name, out? }` | scaffolds a realistic textured `recipes/<name>.ts` from lantern/bench/crate/house |
| `tideforge_build` | `{ recipe, out?, formats?, preview?, viewsSize?, ascii?, report?, fast?, against? }` | compact JSON: ok, stats, bounds, files, gremlins, timings |
| `tideforge_view` | `{ recipe, azimuth?, elevation?, fov?, size?, camera?, mode?, out?, fast? }` | compact JSON: ok, files, width/height, ms |
| `tideforge_check` | `{ recipe }` | ok, stats, checks, gremlins (writes nothing) |
| `tideforge_inspect` | `{ file, ascii? }` | ok, stats, bounds, gremlins, topParts, optional ASCII |
| `tideforge_compare` | `{ before, after }` | comparison JSON (ok flag) |
| `tideforge_api` | `{}` | compact recipe API reference |
| `tideforge_lessons` | `{ action: "list"\|"add"\|"eval", rule? }` | lessons list/summary; `approve` is CLI user-only |

## Call order (keep it small)

1. `tideforge_skill { name: "tideforge" }` once — it covers the whole fast path. Fetch one helper skill only if needed.
2. Scaffold with `tideforge_new { template: "crate", name: "wooden_chest" }` and edit the returned file, or write a recipe using the starter in the front-door skill.
3. `tideforge_build { recipe, preview: "views", fast: true }` → read only ok/stats/files/gremlins.
4. Fix errors from `gremlins[].fix`; rebuild. Open the returned `views.png` once per pass.
5. Unclear angle only: `tideforge_view` with `camera: "closeup"` or azimuth/elevation.
6. Before/after edits pass `against` to `tideforge_build` (or call `tideforge_compare`).
7. Never paste entire JSON/AST into the answer; report stats, gremlins and file paths.

## Notes

- `preview` accepts `"views"`, `"hero"`, `"sheet"`, `"diag"`, comma lists, or `"all"`; `views` = 2K or fast 1K four-angle grid (`viewsSize` overrides edge).
- Results with `isError: true` carry a short `error:` or gremlin text; read it and fix.
- CLI equivalents exist for every tool; see `docs/CLI.md`.
