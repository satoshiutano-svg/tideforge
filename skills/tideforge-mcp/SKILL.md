---
name: tideforge-mcp
description: Set up and use the Tideforge stdio MCP server: config snippets for Claude Code/Codex/OpenCode, the tideforge_skill tool and the full tool map (build, view, check, inspect, compare, api, lessons) with compact call order. Load when the agent uses MCP tools or needs to add the server.
---

# Tideforge over MCP

Server: `tideforge mcp` (repo binary `./dist/tideforge mcp`, source `node src/cli.ts mcp`).
Zero dependencies, JSON-RPC over stdio. Approval of lessons stays user-only on the CLI.

## Add the server

Claude Code:
```bash
claude mcp add tideforge -- /absolute/path/to/tideforge mcp
```

JSON clients (Claude Desktop style `mcpServers`):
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
| `tideforge_api` | `{}` | compact recipe API reference |
| `tideforge_build` | `{ recipe, out?, formats?, preview?, viewsSize?, ascii?, report?, fast?, against? }` | compact JSON: ok, stats, bounds, files, gremlins, timings |
| `tideforge_view` | `{ recipe, azimuth?, elevation?, fov?, size?, camera?, mode?, out?, fast? }` | compact JSON: ok, files, width/height, ms |
| `tideforge_check` | `{ recipe }` | ok, stats, checks, gremlins (writes nothing) |
| `tideforge_inspect` | `{ file, ascii? }` | ok, stats, bounds, gremlins, topParts, optional ASCII |
| `tideforge_compare` | `{ before, after }` | comparison JSON (ok flag) |
| `tideforge_lessons` | `{ action: "list"\|"add"\|"eval", rule? }` | lessons list/summary; `approve` is user-only via CLI |

## Call order (keep it small)

1. `tideforge_skill { name: "tideforge" }` once, then the needed skill (`tideforge-reference`, `tideforge-recipe`, ...).
2. Write the recipe file yourself (MCP has no write-recipe tool); for a starter use CLI `tideforge new <name> --template <t>`.
3. `tideforge_build { recipe, preview: "views", fast: true, viewsSize }` → read ok/stats/files/gremlins only.
4. Fix errors from `gremlins[].fix`; rebuild.
5. Open the returned `views.png`; if needed `tideforge_view { recipe, camera: "closeup", fast: true }` or `{ recipe, azimuth: "120", elevation: 30 }`.
6. Before/after edits pass `against` to `tideforge_build` (or call `tideforge_compare`).
7. Never paste entire JSON/AST into the answer; report stats, gremlins and file paths.

## Notes

- `preview` accepts `"views"`, `"hero"`, `"sheet"`, `"diag"`, comma lists, or `"all"`; `views` = 2K or fast 1K four-angle grid (`viewsSize` overrides edge).
- Results with `isError: true` carry a short `error:` or gremlin text; read it and fix.
- CLI equivalents exist for every tool (`tideforge build/view/check/inspect/compare/skill/learn`).
