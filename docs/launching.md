# Launching agents and listing models

## Agent list (2026-11-19)

- The menu lists the agents returned by `orca agent installed --json` (`src/agents.ts`, `agents.installed` worker request): enabled agents in Settings → Agents, including custom commands, in Orca's order.
- Cached in panel storage (`agents:v1`) and refreshed on startup and on panel focus/look (`reloadOnLook`). Falls back to `DEFAULT_AGENT_IDS` if the CLI is missing or fails.

## Launch

- Every `orca` command of the worker goes through `runOrca` (`src/catalog/run.ts`), reached as `link.cli` (`src/orca-link.ts`), so a test can replace it; do not start `orca` elsewhere.
- `src/launch.ts` runs `orca agent launch --agent --worktree --focus --json` with optional `--model`, `--effort`, `--prompt`, `--surface`. The host API `agent.launch` takes only agent and prompt, which is why the CLI is used.
- `--effort` needs `--model`; the CLI refuses it alone. An empty prompt is left out.
- Text the person can type (prompt, model id, tab name) goes as `--flag=value` in one argument, never as `--flag`, `value`. Orca's parser takes a separate value that starts with `--` for the next flag: `--prompt` then `--help me` gives an empty prompt and an unknown flag.
  - In the `=` form it splits at the first `=` only, so a leading `--`, `=`, line breaks and a value equal to `--json` arrive unchanged (`out/cli/arguments/args.js`, checked for `--prompt`, `--model`, `--name`, `--title` in Orca 1.4.321 on 2026-12-23).
- Worktree selector: `identity:...` ids as they are, other ids (folders) as `id:<id>`.
- Without `--surface` Orca uses the person's Chat | CLI choice for that agent. The plugin cannot read that setting. A row click and `Enter` in the menu search launch without a surface; the flyout buttons and `Enter` in its fields pass `chat` or `terminal` explicitly. Chat is drawn as the primary button by assumption.
- Fast mode has no CLI flag, so the flyout has no Fast toggle.
- `--surface chat` is refused when Orca knows the agent cannot open as a chat (Orca's own picker shows "No chat on this host" for Cursor).
- Verified by launching Pi in a real workspace: `jb-litellm/anthropic/claude-haiku-5-5` at `low` started as `(jb-litellm) anthropic/claude-haiku-5-5 • low` (2026-11-17). Claude, Codex, OpenCode and Cursor launches from the menu are not verified.

## Model lists

- Model lists come from `orca agent models --agent <id> --json` (new in Orca 1.4.300; `src/catalog/probe.ts`, parser in `src/catalog/parse.ts`): `result.models[]` with `id`, `label`, `isDefault`, `efforts[{value,label}]`, and `defaultEffort`.
- Checked 2026-12-09: Claude, Codex, Pi (`provider/id`), Cursor and Antigravity answer from Orca's cache in about 1 s; `opencode2` and `gemini` answer `does not support --model at launch`, so `orca agent launch --model` is probably refused for them too (not tried).
- An `ok: false` answer is judged by its `error.code`, whatever the exit code (user decision, 2026-12-23). `runOrca` rejects with `OrcaRefusal`, which carries the code.
  - `capability_unsupported` is an agent that cannot list models (Orca also gives it for a call from inside WSL): shown so, with no error text; after an earlier good list, that list stays.
  - Dropped: treating every `ok: false` as an agent that cannot list models, because it hid real failures and their reasons.
  - Any other code, or none, is a failed listing with Orca's own message: for example `model_catalog_timeout` (`Timed out waiting for the provider to finish listing models`), `model_catalog_unavailable` (CLI missing, signed out) and `runtime_unavailable` (`out/cli/agents/agent-models.js`, read in Orca 1.4.321 on 2026-12-23).
- A timeout, a crash or a missing command of `orca` itself, or unreadable output, is a failed listing too. After any failed listing the flyout shows `Could not list models: <reason>`, keeps the models of the last good list, and the cache is not overwritten.
  - Node's `execFile` error reads only `Command failed: <command>` for both a timeout and a crash, so `endedError` (`src/catalog/run.ts`) takes the reason from its `killed`, `signal` and `code`.
- The flyout accepts a typed model id in both cases.

## Cache

- Plugin storage, key `models-v3:<agent>`, 6 h, stale-while-revalidate with in-flight dedupe; a refresh is pushed to the panel as `models.updated`. Change the key when the stored shape changes (it was `models-v2:<agent>` before Antigravity effort grouping).
- `last:<agent>` holds the last model and effort. A saved model missing from a fresh list is kept as the chosen one; the flyout still opens scrolled to it when it is listed.
