# The text after a workspace's name

The `Details` setting of the Display options window: where the texts come from and how they are matched, chosen and cached. The window and its other settings are in `display-options.md`. Nothing here is checked on the live panel unless it says so.

## `Details`

Segments `None`, `Branch` (default), `Title`, `Message`. Text for a workspace row only.

- `Title` and `Message` read the agents' words (checked 2026-11-18). The host's `agents.list` leaves out native chats, so `agents.text` (`src/titles.ts`) reads `orca agent list --json`, which has terminal agents and chats with `title`, `lastAssistantMessage` and `updatedAt`.
- Matching: its `worktreeId` is `<repo id>::<path>`; the path is matched to `workspace.list` rows (the panel's ids are `identity:...`) after `realPath` on both sides (`fs.realpath`, about 17 µs a call, measured 2026-11-18; symlinks such as `/tmp` -> `/private/tmp` are resolved; a folder that is gone keeps its path with trailing `/` removed by `normalizePath`). The symlink case has a node test with a real symlink; not checked on the live panel.
- Folder workspaces (2026-11-19, user report: `MMM1` showed no title): several can share one folder, e.g. `hacks` and `MMM1`. The CLI tells them apart only by a suffix: `worktreeId` is `<repo id>::<path>::workspace:<uuid>`, and the host id is the same string; both have `path` equal to the plain folder. So the key is the real path plus `::workspace:<uuid>` (`agentKey`, `workspaceSuffix` in `titles.ts`); matching by path alone gave `MMM1` nothing. Checked on the live `orca agent list` and `orca worktree list` 2026-11-19; the panel itself not re-checked.
- Which agent wins: the one that changed last. Terminal agents often have an empty reply and chats usually have one (CLI, 2026-11-18), so the title and the reply are each taken from the newest agent that has one.
- `Message` shows the reply as one line (`oneLine`: line breaks to spaces, `*` and backticks dropped, cut at 240 characters; the row's ellipsis does the rest). `oneLine` also drops real `*` characters (`2 * 3` shows as `2 3`); a known cosmetic limit.
- `Message` needs the CLI. Without it the worker falls back to `agents.list` per workspace, which has titles only, so the column is empty. Orca's plugin API has no "active tab" flag, so an idle shell tab gives nothing (not checked). Events `agent.status.changed` also set a title at once; the next `tree.load` replaces them.
- Rate and cache: the CLI is started at most once per `TITLES_MIN_MS` (3 s; the last request runs after the pause), and an answer that is not the latest read is dropped (`titleSeq`). The last answer is kept in `orca.storage` (`texts:v1`, `parseTexts`) and drawn before the first read finishes, since a cold read takes seconds. A changed answer replaces all texts and the cache; a tree load drops none, since a returned workspace would stay without text until the agent list changes (2026-12-23).
- The names `loadTitles`, `titles`, `recordTitle`, `titleSeq` and `TITLES_MIN_MS` predate `Message` and cover both fields; renaming was left for later.
