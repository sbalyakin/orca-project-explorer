# Closing a tab from its row

What is asked before a tab closes. Moved out of `tab-rows.md` on 2026-12-23. The calls are in `tab-calls.md`.

- Closing, by the cross or the menu, asks first for a chat that works or waits, and for a terminal unless Orca proves nothing runs in any of its panes (user decision 2026-12-22; it asked for every terminal before).
  - The check (`tab.activity`) runs at the click, not in the poll, and the question names the program. A failed check asks too.
  - Closing a busy terminal is not forbidden on purpose: a hung program could then not be closed from the tree.
- Closing a file (user request 2026-12-23): a saved one goes at once, one with unsaved edits asks as Orca does, with `Cancel`, `Don’t Save` and `Show File`.
  - `Show File` stands where Orca has `Save`, since no call saves an editor's draft (`tab-calls.md`).
  - The worker reads `isDirty` anew at the close and answers `unsaved`; the row's dot is up to 3 s late. Anything but `isDirty: false` asks.
  - Not checked on the live panel: the question's look and `Don’t Save`.
- Closing a pinned tab always asks, in Orca's words (user decision 2026-12-23; before, it had no cross or `Close`). What closing stops is added to the same question; for a file with unsaved edits the question about the edits stands alone.
  - The plugin asks, not Orca: Orca's dialog covers no terminal, and it holds the call open past the client's 10 s. So Orca's `Don't ask again for pinned tabs` has no effect here.
  - The question goes by the panel's list, up to 3 s old, so a tab pinned in Orca just before the click closes without it. The worker reads the pin anew only to unpin the tab, and to pin it again after a failed close.
