# `Edit Details…` (2026-12-26)

The form that a workspace's menu opens (`menu.md`), and the calls that save it. How its present values are read: `menu-state.md`.

## The form

Fields: name, comment, GitHub issue, GitHub pull request.

- No name on a main checkout: its row draws the project's name, so a rename would not show. No links on a folder workspace (`folder:` and `::workspace:`): Orca refuses them on the first.
- A field whose present value Orca did not give is absent, else saving could wipe a value the person never saw. The name comes from the tree, so a linked worktree always has it. Without any field there is no item.
- Only changed fields are sent: the name first, then the rest in one command, so only the name can be saved alone. Then the message says `Saved: name. Failed: …`, and another `Save` sends only the rest.
- A failure keeps the form open. If it was closed meanwhile, the reason goes under the tree. A failed change may still have reached Orca, so the next `Save` sends its field even with the old value typed back.
- Leaving the panel, resizing it or a new theme does not close the form, unlike a menu (`holdsText`): the person may go to copy a number, and the typed text must stay. After a resize it moves back into view. `Esc` and a press elsewhere in the panel close it.
  - Nor does a question that comes with a late answer (a delete refused over changed files, a tab with unsaved edits, a busy terminal). It is not asked: what it is about is not deleted or closed, the reason (no file list) goes under the tree, and the person can repeat it after the form.

## The calls

`orca worktree set --worktree <selector>` with these flags, all in one command (tried live 2026-12-26, Orca 1.4.323). The name goes by the host's `workspace.rename` (`host-api.md`).

- `--comment=<text>` as one argument keeps a leading `--`, line breaks, quotes and `$`. `--comment=` clears.
- `--issue <number>` and `--pr <number>` link; `--issue null` and `--pr null` clear.
- All of them keep the workspace's parent.
- On a `folder:` workspace the comment works, but `--issue` is refused (`invalid_argument`) before anything is saved. The CLI refuses `--pr` there by the same rule (read in its `folder-workspace-mutations.js`, not tried).
- The worker stops the command after 15 s. Orca may have saved the change by then, so the message says so, the command is not repeated and the tree is read again.

## `Edit Project…` (user request 2026-12-28)

On a project row, before the favorite, hide and group items (order set by the user); absent on another host (not tried there). Name and badge colour, by internal `repo.update` (`project-properties.md`).

- Only changed fields are sent. The colours are Orca's eight (`PALETTE`); a colour outside them checks no swatch and stays.
- The first of them, `#737373`, is `Automatic`, not a gray: Orca stores it and draws letters and lucide icons in a palette colour no other project has chosen (`host-data.md`). Orca's own picker calls it `Automatic color (kept distinct from other projects)` (1.4.324, checked 2026-12-28).
- The checked swatch is the stored colour, not the drawn one: a project drawn red by itself has `Automatic` checked, so picking `Red` saves red.
- The form closes on `Save`; a failure goes under the tree.
- Icon editing was left for later (user decision).
- `Cancel` stands before `Save`, ghost as in Orca (user request 2026-12-28); the other forms have none.
