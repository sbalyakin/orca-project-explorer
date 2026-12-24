# The generated icons

`build.py` reads Orca's icon components and bundled PNG favicons and writes `src/panel/agent-icon-data.ts` (12 SVG glyphs, 34 PNG data URIs). It also writes `src/panel/lucide-data.ts`. The icons of projects are in `host-data.md`, of tab rows in `tab-marks.md`.

- `lucide-data.ts` holds every Lucide icon the panel draws (chrome icons and Orca's 20 project icons), taken from the `lucide-react` version in Orca's `pnpm-lock.yaml` (0.577.0, checked 2026-11-17) via `npm pack`. An icon that version lacks stops the script.
- A new chrome icon needs its Lucide name in `PANEL_LUCIDE` (`build.py`) and `PANEL_ICONS` (`src/panel/icons.ts`).
- Rerun it after updating the Orca checkout; set `ORCA_SRC` for another path.
- Newer Orca icons have a `monochrome` option; `to_svg` keeps the colour branch, so the default checkout works and needs no older tag. Full run checked 2026-12-22 on `d672a08f449`. `v1.4.261` no longer works: it has no `GrokIcon`.
- After a run, compare the agent ids in `agent-icon-data.ts` with the committed file. An agent Orca moves from a PNG to a component drops out silently and gets a letter, as Grok did (2026-12-22): add it to `SVG_SOURCES`.
- `ExpatError: not well-formed (invalid token)` or `JSX left in SVG` means Orca's icons use JSX that `to_svg` does not know: teach it that form and add a case to `build_test.py` (`python3 -m unittest build_test`; `scripts/check.sh` runs it too).
- An agent with no icon gets a letter in a box, as in Orca. `currentColor` glyphs (Pi, OpenCode, Codex) follow the theme.
