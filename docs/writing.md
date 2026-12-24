# Keeping docs current

How to write in `docs/`. Update it in the same session that teaches you something lasting. Do not postpone it.

- **Filter:** would the next agent learn this by reading the code or the config? Then do not write it. Write what the code hides: a reason, a quirk of Orca or an agent CLI, what was tried and rejected, where the source of truth is, the exact text of an error with its cause and fix.
- **Where:** edit the file whose trigger fits. A new `docs/<topic>.md` only for a topic that fits none, with its row in the table of `AGENTS.md` in the same edit. Split a file by `##` section when it passes about 8 KB (`wc -c docs/*.md`; lines here run long, so line counts mislead); never compress it by dropping facts. Break a bullet that runs past about 600 characters into sub-bullets.
  - `src/panel/docs.test.ts` fails when a file directly in `docs/` is over 8192 bytes.
- **How:** terse lists and tables. Identifiers, paths, commands and error texts in backticks. Date what can go stale: `(2026-11-17)`. After checking a fact on the live system, write `checked YYYY-MM-DD`.
  - The same test fails when a path in backticks that starts with `src/`, `docs/` or `scripts/` is not in this repo. Write a path in Orca's checkout in full (`~/Space/Development/_external/orca/...`), and a removed file by its name alone.
- **In place:** change the fact where it lives; do not append a contradicting line. A cancelled decision keeps one line saying what was dropped and why, so nobody proposes it again. Close an open question by deleting it or turning it into a fact.
- **Conflicts:** newer data beats older; the live system beats any doc; a correction from the user applies at once.
- Machine-wide notes (Orca version on this Mac, shared paths, session findings) live in `~/Space/Development/various/docs/orca.md`; code facts live here.
