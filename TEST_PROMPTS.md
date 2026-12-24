# Small test prompts for another chat agent

Use any coding agent that can run shell commands in this repo (or anywhere on this PC, with the absolute path `~/Development/tideforge/dist/tideforge`). Each prompt is self-contained and should finish in a minute or two. `AGENTS.md` gives the agent the rules, `tideforge skill` lists the 8 focused skills, and `tideforge quick` runs check + GLB + fast 1K `views.png` + inspect in one command; `--preview all` renders the three preview PNGs in parallel (~3s).

### 1. First asset (preview + textures)
```
Read AGENTS.md. Using tideforge, make recipes/treasure_chest.ts: a 1.1 m wooden chest with iron bands, bevels and a gold lock. Build it with --preview all --report, then show me hero.png and the one-line stats only.
```

### 2. Different style (no wood, merged geometry)
```
Read AGENTS.md. Using tideforge, create examples/stone_well.ts: a 1.6 m stone well with a cylinder wall (stone texture), two wooden posts, a small roof and a hanging bucket. Keep it under 3500 triangles, run check, then build with --preview all --fast and show diagnostics.png.
```

### 3. Catch and fix gremlins (budgets + winding)
```
Read AGENTS.md. Make recipes/tiny_budget_test.ts with a detailed lathe vase but set budget.triangles to 50. Run check, show the TF code and fix hint, then raise the budget, rebuild and confirm the gremlin is gone.
```

### 4. Formats + inspect
```
Read AGENTS.md. Make recipes/mug.ts: a simple 0.12 m ceramic mug (lathe + torus handle). Export --format all, inspect every output file, and give me a 5-line table of format, triangles, bytes, ok.
```

### 5. Regression compare
```
Read AGENTS.md. Build examples/garden_bench.ts to out/bench_v1. Then change the bench slats from 4 to 5, build to out/bench_v2 with --against out/bench_v1, and report only the compare diff lines.
```

### 6. MCP test (if the agent supports MCP)
Add this MCP server first (command: `~/Development/tideforge/dist/tideforge`, args: `mcp`), then prompt:
```
Use the tideforge MCP tools: call tideforge_skill with no name to list the skills, call tideforge_skill for tideforge, call tideforge_api, then tideforge_build examples/lantern.ts with ascii true, then tideforge_inspect on the GLB. Report only stats, gremlins and the ASCII.
```

### 7. Full agent loop (reference ritual + template + quick)
```
Read AGENTS.md. Use the tideforge-reference and tideforge-recipe skills (`tideforge skill tideforge-reference`): fetch 3-6 real reference images of a storm lantern, view them all, write the reference block, then run `tideforge new storm_lantern --template prop`, fill the recipe from the reference, and loop with `tideforge quick recipes/storm_lantern.ts` until it exits 0. Show the final views.png and stats, and say honestly what still differs from the references.
```

If something fails in a prompt, ask the agent to paste the exact command and stderr — that is a bug report for Tideforge.
