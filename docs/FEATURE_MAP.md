# Helm — Feature Map

A checklist of what Helm does today, grouped by area. Each line is a feature; the bullets under it are the conditional rules that a rewrite can silently drop. Code locations are files and symbols, not line numbers, so they survive edits.

**How to use it.** Before changing an area, read its section. After the change, confirm every feature and rule in that section either still works or was removed on purpose, and record which in the PR's **Feature map check**. When behavior changes, edit this file in the same PR.

**Relationship to [FEATURES.md](FEATURES.md).** This map was built from the code and reconciled against `FEATURES.md`. `FEATURES.md` stays the long-form user guide; this file is the checklist. Where the two disagreed, the code won and `FEATURES.md` was corrected. If they disagree again, the code is the tiebreaker and both files get fixed.

**Known gaps** are marked **Gap:** — rules the product requires that `main` does not yet do, or settings that do nothing. They are listed so nobody mistakes them for working behavior.

Areas:

1. [Vault, files, and data model](#1-vault-files-and-data-model)
2. [Note header](#2-note-header)
3. [Properties](#3-properties)
4. [Editor](#4-editor)
5. [Sidebar and layout](#5-sidebar-and-layout)
6. [Note creation and templates](#6-note-creation-and-templates)
7. [Views: Kanban](#7-views-kanban)
8. [Views: Eisenhower](#8-views-eisenhower)
9. [Views: Graph](#9-views-graph)
10. [Views: Dashboard and briefing](#10-views-dashboard-and-briefing)
11. [Projects](#11-projects)
12. [Tags](#12-tags)
13. [Links](#13-links)
14. [History](#14-history)
15. [Trash and archive](#15-trash-and-archive)
16. [Sync](#16-sync)
17. [MCP server](#17-mcp-server)
18. [Settings and tools](#18-settings-and-tools)
19. [Quick capture](#19-quick-capture)

---

## 1. Vault, files, and data model

- **Notes are `.md` files with YAML frontmatter** — `src/lib/note-parser.ts` (`parseNote`, `serializeNote`)
  - Title falls back from frontmatter to the first H1 to the filename in Title Case.
  - Missing fields default to `state: Prepare` and `false` booleans; `template` is kept only when it is a real boolean.
  - Frontmatter tags and inline `#tags` are unioned on load. A non-array `tags` value contributes no frontmatter tags, and non-string entries in a list are dropped, so a bad `tags` value cannot stop the vault from loading.
  - `normalizeContent` strips leading and trailing newlines so gray-matter round-trips do not look like edits.
- **IDs are ULIDs, never filenames** — `src/types/note.ts`, `src/hooks/useVault.ts`
  - A file that arrives with no `id` gets a ULID written back on the next watcher event.
  - Adding a vault repairs missing `id`, `title`, `created`, and `updated`.
  - New files from the app are named by slug (`slugify`) or ULID; renames never change the id.
- **Timestamps** — `src/lib/timestamps.ts`, `mcp-server/timestamps.ts`
  - `created`/`updated` are UTC `YYYY-MM-DDTHH:MM:SSZ`; legacy date-only values still read and sort correctly.
  - `deadline` stays date-only.
- **All file I/O goes through Tauri** — `src/lib/tauri-commands.ts`, `src-tauri/src/vault.rs`
  - Paths must be absolute; any `..` component is rejected (`validate_path`).
  - `delete_asset` deletes only a non-markdown file whose canonical path is inside that vault's `assets/` directory. A sibling folder, a symlink that resolves outside it, and the directory itself are refused.
- **Atomic writes** — `vault.rs` (`atomic_write`, `write_note`, `write_asset`)
  - Writes go to `.{name}.tmp-{pid}` in the same folder, then rename; a failed rename deletes the temp file.
- **Rename ordering** — `src/store/notes.ts` (`renameNote`)
  - New content is written to the old path first, then the file is renamed, so a crash leaves an intact note.
  - A destination path already occupied by another loaded note, including a duplicate copy (`occupiedNotePaths`), is refused before the header paints the new title and before the write. A header save still queued behind an earlier edit therefore cannot persist the rejected title. The file is not renamed, the failure is reported, and a title already painted by a direct `renameNote` call is put back. This note's own path is not a collision.
  - That content is the latest store note. A caller that still holds a pre-flush snapshot does not get that snapshot written back over frontmatter the flush just saved.
- **Hidden directories are invisible** — `vault.rs` (`list_notes`, folder listing, watcher), `mcp-server/projects.ts` (`walkMarkdownFiles`)
  - Any directory starting with `.` (`.helm-history`, `.git`) is skipped by the scanner, the watcher, and the MCP walk; `assets/` is skipped as a note folder.
- **File watcher, one per vault** — `vault.rs` (`watch_vault`, `unwatch_vault`), `src/hooks/useVault.ts`
  - Watching an already-watched vault is a no-op; removing a vault keeps the watcher if another vault shares the folder.
  - Only non-hidden `.md` changes emit note events; a rename-from is treated as a delete.
  - A watcher event for a known path updates in place; same id at a new path updates in place; otherwise the note is added.
  - Removing a vault drops its notes and projects from the app and leaves the disk alone.
- **Store indexes stay in sync** — `src/store/notes.ts`
  - `setNotes`, `appendNotes`, `addNote`, `updateNote`, `removeNote`, and the bulk rewrites rebuild the search index and tag tree.
  - `addNote` ignores a note whose `filePath` is already loaded (watcher or StrictMode double-adds).
  - `removeNote` clears the selection if the removed note was selected.
- **Pending saves flush on close** — `src/lib/pending-saves.ts`, `src/lib/window-close.ts`, `src-tauri/src/lib.rs`
  - Every debounced saver registers a flusher; one failing flusher never blocks the others.
  - Closing the main window flushes for at most 2 s (`CLOSE_FLUSH_TIMEOUT_MS`), then exits; a second close skips the flush.
  - Rust has an 8 s watchdog and exits on a second close request; closing the capture window does not quit.
- **Duplicate ids** — `src/lib/duplicate-ids.ts` (KEEP IN SYNC with `mcp-server/duplicates.ts`), `src/store/notes.ts` (`derive`), `src/components/DuplicateIdsAlert.tsx`, `src/lib/resolve-duplicates.ts`
  - When two files share an id, one copy is kept: earliest `created`, then the shorter path, then path order (`compareCopies`). The others go to `duplicateGroups`, not `notes`.
  - The search index skips repeated ids, so only the kept copy is searchable.
  - A banner offers **Review duplicates**; each extra copy can get a new id (`giveNoteNewId`) or go to Trash (`trashDuplicateCopy`).
  - Trash restore treats every copy's path as occupied (`occupiedNotePaths`).
- **Per-note write queue** — `src/lib/note-write-path.ts` (`enqueueNoteWrite`)
  - Frontmatter writes, body saves, and renames for one note run in order on one chain, so a save never lands on a path a rename just left.
  - A debounced save writes to the path captured when it was scheduled, falling back to the note's last known path.
  - A failed frontmatter write reverts the store (`revertFrontmatterWrite` in `MainPanel`).
- **Bundled icons** — `src/lib/bundled-icons.ts` (`BUNDLED_ICON_NAMES`, `registerBundledIcons`)
  - The app is offline: only icons registered from the bundled `uil` set render. `registerBundledIcons` runs in `main.tsx` before the first render.
  - A new `uil:*` icon must be added to `BUNDLED_ICON_NAMES`; `src/lib/bundled-icons.test.tsx` fails if any source file uses an icon that is not bundled.
- **Window capabilities** — `src-tauri/capabilities/default.json`
  - Only `main` and `capture` are listed; a new window label must be added or its `invoke` calls fail silently.
- **Errors reach the user** — `src/store/toast.ts` (`reportError`), `src/components/ToastContainer.tsx`, `src/components/ErrorBoundary.tsx`
  - Error toasts stay 8 s, info toasts 4 s; a render crash shows a Reload screen instead of a blank window.

## 2. Note header

`src/components/editor/PropertyPanel.tsx`, wired by `src/components/layout/MainPanel.tsx`.

- **Title with inline edit** — `PropertyPanel` (`beginTitleEdit`, `commitTitle`)
  - The pencil appears only when the note is neither locked nor deleted.
  - Enter or the check button commits; Escape cancels; an empty or unchanged title is ignored.
  - Switching notes drops an in-progress edit.
  - A title-only change goes through `renameNote` (file rename plus wiki-link rewrite), not a plain write.
  - A title whose file name is already another note's path in the same folder is refused before the heading changes, so a queued header save cannot write that title.
  - Pending editor text is flushed first. The rename writes the store note from that flush, so frontmatter the flush just saved is kept.
- **Archived badge** — shown when `archived: true`.
- **Action row** — icon buttons: copy path (`uil:copy`), pin to side (`uil:columns`), history (`uil:history`), export PDF (`uil:file-export`), the Rich/Markdown toggle, archive (`uil:archive`), delete (`uil:trash-alt`), and the Properties toggle (`uil:info-circle`).
  - Every icon button has an `aria-label` and a tooltip.
  - Copy path shows a check for about 1.5 s.
  - Pin to side pins to the right panel; it does not set frontmatter `pinned` (`PinToSideButton.tsx`).
  - History and Export PDF are hidden for a deleted note; History also needs a vault path.
  - Archive and Delete are hidden for locked and deleted notes, and their handlers refuse too.
  - Delete is also refused while a sync barrier is active.
- **Rich/Markdown toggle** — Voltron's `MarkdownModeToggle`: a two-segment "Editor mode" group, Rich text (📄, the `uil:file-alt` glyph) and Markdown (`{}`, `uil:brackets-curly`), each with `aria-pressed`.
  - Markdown mode resets to the **Default note view** setting on note switch (already on the render that opens the note); toggling keeps edits, caret and scroll position.
- **Workflow controls: State, Urgent, Important** — `StateSelect`, `FlagSwitch` (`uil:clock`, `uil:star`)
  - State is a select with an empty "State" option, then Prepare, Doing, Maintain, Done.
  - Urgent and Important are icon toggles with `aria-pressed`.
  - **Unmanaged note: the header hides only State, Urgent, and Important.** Everything else stays, including the Properties toggle.
  - Blocked has no header control; it is edited in [Properties](#3-properties).
- **Flag toggles: Pinned, Locked, Template, Unmanaged** — icon switches (`uil:map-pin`, `uil:lock`/`uil:unlock`, `uil:clipboard-notes`, `uil:eye-slash`), always shown, managed or not.
  - Turning Unmanaged on clears `state`, `urgent`, `important`, `blocked` in the same write (`UNMANAGED_CLEARED_FIELDS` in `src/lib/constants.ts`); turning it off only flips the flag.
  - Each toggle writes the note on screen. Opening another note does not leave the previous note's handler on the button.
- **Header tags** — `HeaderTags`
  - Each tag has a remove button (`uil:times`); **+ Tag** (`uil:plus`) opens an input.
  - Enter or blur commits, Escape cancels; a leading `#` is stripped; an empty or duplicate tag is ignored.
  - Removing a tag also removes its inline `#tag` from the body (`dropRemovedInlineTags` in `src/lib/tags.ts`), and that body change is snapshotted first (`MainPanel`).
- **Locked note** — `MainPanel` (`persistFrontmatterChange`)
  - Every frontmatter write except `locked` itself is dropped while the note is locked.
  - The header toggles stay clickable but their writes are dropped; the Properties editor is disabled. Only deleted notes disable the header (`readOnly`).
- **Deleted note view** — `MainPanel`
  - A banner offers Restore and permanent Delete; all header fields are disabled (`readOnly`).
  - Heading/paragraph menu commands are ignored.
- **Sync hold** — a frontmatter change is not written while the note or vault is write-blocked.

## 3. Properties

The panel opened by the header's Properties toggle in `PropertyPanel.tsx`.

- **Properties toggle** — `uil:info-circle` icon switch with `aria-pressed` and `aria-expanded`; shown for every note, managed or unmanaged; sits outside the disabled fieldset so a deleted note can still be inspected.
- **Read-only rows** — Path, `id`, `created`, `updated` (`READ_ONLY_KEYS`); timestamps shown in local time with the raw value as a tooltip.
- **Full value editor** — every other frontmatter key is an editable row (`editableKeys`, `FrontmatterValue`).
  - Known keys come first in a fixed order (`KNOWN_ORDER`: title, state, urgent, important, blocked, pinned, locked, template, unmanaged, archived, deadline, team, tags, links, `kanbanOrder`, `eisenhowerOrder`), then other keys in file order.
  - **Unmanaged is always a row**, even when the file has no `unmanaged` key. Absent is shown off. Turning it on clears `state`, `urgent`, `important`, and `blocked` in the same write as the heading toggle; turning it off only sets `unmanaged: false`.
  - Editors by value: booleans toggle; `state` uses the state select; `deadline` and `YYYY-MM-DD` strings are dates and must be real calendar dates; timestamps are `YYYY-MM-DDTHH:mm:ssZ`; arrays are comma lists (numeric arrays stay numeric); numbers; objects as JSON or YAML; everything else as text.
  - An invalid value is rejected with a toast (`reportError`) and nothing is written.
  - Clearing a text, date, or timestamp field removes the key, unless it was already `""`.
  - **Unmanaged note:** `state`, `urgent`, and `important` rows are hidden (`UNMANAGED_HIDDEN_KEYS`); `blocked` stays. The unmanaged row stays.
- **Links** — read-only titles from `resolveOutgoingLinks`, same as the graph and footer; empty shows "—".
- **Disabled for locked and deleted notes** — the editable rows are a fieldset disabled when `readOnly` or `locked`; the read-only rows still show.

## 4. Editor

`src/components/editor/NoteEditor.tsx` (Helm's note logic: saving, drafts, git-sync holds, reloads) around Voltron UI's shared `MarkdownEditor` (`@jordanpapaleo/voltron-ui/markdown`), which does the editing: the rich-text surface (TipTap) and the markdown surface (a raw textarea), plus `src/lib/save-note.ts`. Helm supplies `InlineTag` and the wiki-link menu as app extensions, and image paste, link opening, the find bar state, and locking as props. The main note and the pinned pane both use it. `vite.config.ts` dedupes TipTap/ProseMirror (and `prosemirror-markdown`, pinned to 1.14.1) so Helm's extensions share the editor's copy.

- **Autosave** — 1 s debounce plus save on blur.
  - Rich text debounces only when **Auto-save on edit** is on; blur always saves unless locked.
  - Markdown mode and the pinned-note pane debounce 1 s and save on blur.
  - Edits are flagged (`onEdit`) and the body is serialized when the save runs, not per keystroke.
  - Each surface registers with `pending-saves`. Closing the window also writes unsaved edits made with **Auto-save on edit** off (main and pinned).
  - Opening another note (or leaving the editor) while a debounced save is pending, with no blur, writes that save to the note it was typed into, never the next one.
- **Save path** — `saveNoteContent` in `save-note.ts`, shared by the main and pinned editors.
  - Unchanged text (after `normalizeContent`) is not written and does not bump `updated`; opening a note never saves. Loads (opening, adopting a file, a draft) go through `setMarkdown` and are never edits, and an unedited note reads back byte for byte, including one that ends in a list, table or code block.
  - Undo after a reload never brings back the replaced body.
  - The previous file is snapshotted before every write.
  - Tags are merged, not recomputed (`mergeTagsOnSave`).
  - `[[wiki]]` titles become `links` ids (self excluded; empty removes the key).
  - Image assets removed from the body are deleted only when the file is inside that vault's `assets/` directory, and only after the write lands. An `asset.localhost` URL pointing anywhere else is left on disk. A failed write deletes nothing.
  - A failed write does not update the store, leaves the editor dirty, toasts via `reportError`, and is retried on the next save.
  - A frontmatter edit made while that write is in flight stays in the store, and the queued property write reads it back.
  - A body submitted while a write is already in flight is queued. That includes an undo back to the text still in the store.
  - A sync-blocked note keeps the draft in the editor, writes nothing, and toasts once.
- **Locked note is read-only** — `readOnly` on the editor (both modes); block commands, formatting shortcuts, and Replace refuse.
- **Deleted note is read-only** — the editor gets `locked` while viewing Trash.
- **Links** — a plain click never navigates the app. ⌘/Ctrl-click (or any click in a locked or deleted note) opens the URL outside Helm through the Tauri opener (`src/lib/open-external.ts`). Only `http(s):` and `mailto:` open; other schemes are ignored, and a failed open toasts via `reportError`.
- **Editor keyboard shortcuts** — Voltron `EDITOR_SHORTCUTS` / `installEditorShortcutListener` / `applyEditorShortcut` (one registry, used by `AppShell.tsx` and `App.tsx`), Help ▸ Editor Shortcuts in `src-tauri/src/lib.rs`
  - The same chords apply in the main rich editor and in a note pinned in the side panel. The focused surface gets the chord. After the surface blurs without moving into another field, the chord still applies there, so the Help menu can run it.
  - A locked or deleted note keeps the chords wired and refuses them. A read-only pinned pane does the same until it is editable.
  - An input, textarea, or select keeps the keystroke, including the code-block language field, which sits inside the editor.
  - Formatting: ⌘B bold, ⌘I italic, ⌘E inline code, ⌘U underline, ⌘⇧S strikethrough, ⌘⇧H highlight. Ctrl replaces ⌘ on Windows and Linux. Markdown mode wraps the selection with `**`, `*`, backticks, `<u>`, `~~`, `==`.
  - Blocks, rich editors only: ⌘⇧D duplicate, ⌘⇧K delete, ⌥↑ / Alt+Up move up, ⌥↓ / Alt+Down move down. No-op in markdown mode and when the editor is not editable.
  - Help ▸ Editor Shortcuts lists this set, with those accelerators, for both the main note and the pinned side panel. A chord that also arrives in the page runs once.
- **Find and Replace** — Voltron's find bar, opened through NoteEditor's `find` prop; MainPanel owns ⌘F
  - ⌘F opens Find; a second ⌘F expands Replace only when the note is neither locked nor deleted. While read-only the Replace toggle is hidden (not disabled).
  - Previous/Next and Replace/Replace All show only while something matches.
  - Case and whole-word toggles; Enter/Shift+Enter step; Escape closes.
- **Markdown mode** — the same editor's source surface: a raw textarea; no wiki popup, mermaid preview, or find decorations there.
  - Formatting shortcuts are the chords in [Editor keyboard shortcuts](#4-editor). Block commands are not available here.
  - Switching between rich text and markdown keeps unsaved edits, the caret (as a text offset) and the reading position, and never saves by itself. Opening another note never carries the caret over or takes focus.
- **Wiki-link autocomplete** — `WikiLink.ts`, `WikiLinkMenu.tsx`, `wikiLinkCandidates` in `src/lib/archive.ts`
  - Typing `[[` lists up to 8 title matches, excluding the current note; archived notes only when **Show archived notes** is on, labeled "(archived)".
  - Off when **Autocomplete wiki links** is off.
  - The main editor and a note pinned in the side panel both open this dropdown. Markdown mode does not.
  - A finished `[[Title]]` does not open the dropdown. Placing the caret inside one, including by clicking it, leaves the menu closed. Typing `[[` still opens it while those brackets are unclosed, even when another finished link is already on the same line.
- **Image paste** — saves to `<vault>/assets/` with a timestamp name and inserts the image (`onPasteImage`); main editor only; a failure toasts.
- **Code blocks** — Voltron `richCodeBlock`, `CodeBlockGapCursor`, `ClearMarksOnEnter`
  - Language picker; paste inside a block is verbatim; Enter on a bare ```` ```lang ```` fence makes a block; arrow keys can escape a trapped block.
- **Mermaid** — Voltron `MermaidSourceExtension`, `MermaidPreview` (lazy `mermaid`)
  - Shows only the diagram until **Edit source** or a click; hides on Hide source, Escape, blur, or caret leaving; the caret never rests in hidden source. A note that is only diagrams opens with every source hidden.
  - Empty source always shows source; invalid diagrams show the parse error; themed (from `:root[data-theme]`) and offline; a diagram's `%%{init}%%` cannot restyle the app.
- **Block commands** — Voltron `BlockCommands`: ⌘⇧D duplicate, ⌘⇧K delete, ⌥↑/⌥↓ move; no-op when not editable.
- **Keyboard fixes** — Backspace at a heading start makes a paragraph; Enter clears marks except in lists, tasks, and code.
- **Export to PDF** — `usePdfExport.ts`, `NotePrintView.tsx` (a read-only `MarkdownEditor` under `MermaidThemeOverride`), `src/lib/pdf-export.ts`, `src-tauri/src/pdf.rs`
  - From the header, File menu (⇧⌘E), or note-list menu; flushes pending saves first; one export at a time.
  - Renders title, body, and mermaid diagrams (waits for them and fonts); dark themes print on Light.
- **History modal** — see [History](#14-history).
- **Backlinks footer** — `BacklinksPanel.tsx`
  - Hidden when there are no links either way; incoming links hide archived sources unless the setting is on; outgoing links keep archived targets.
- **Sync-aware reload** — `NoteEditor.tsx`, `decideEditorSync` in `src/lib/git-sync.ts`
  - Clean editor plus a different file adopts the file; dirty editor plus a different file holds the draft; switching notes keeps a held draft. The same logic serves rich text and markdown mode.
  - A local save landing while a newer edit is outstanding does not hold the note in either mode or in the pinned pane, and the newer edit can still be written.
  - A local save landing in a clean editor is shown there when that editor has not submitted a newer body. That includes a body saved from the pinned pane, so the next keystroke in the open note keeps the side-panel text. An earlier save does not replace a newer body that is already queued.
- **Pinned-note pane** — `src/components/layout/PinnedNoteView.tsx` (the same `MarkdownEditor`, title in its `before` slot)
  - Edits a pinned note with the same save path but no header or image paste; follows the main editor's live draft when both show the same note.
  - Typing `[[` opens the note-link dropdown. It uses the same candidates, the 8-title limit, the archived label, and the **Autocomplete wiki links** switch as the main editor.
  - The click listener sits on the pane, so it survives the editor being recreated.
  - Clicking a `[[Title]]` that `wikiLinkTargetId` resolves sets the main note to that note through `openNote`, including an archived target. A title that matches nothing leaves the main note unchanged. A locked pane still opens the link. Dragging to select the text does not. The click does not open the note-link dropdown.
  - A side-panel edit of the note that is also open stays. The open editor shows that saved body when it has no newer keystrokes, and a later keystroke there does not drop the side-panel text.
  - Uses the same editor keyboard shortcuts as the main rich editor when the pane is editable, and keeps them wired when it is not.
  - A held draft is dropped only after that save writes. A failed write keeps the draft and retries next time.

## 5. Sidebar and layout

`src/components/left/*` (`LeftPanel.tsx` and one file per tool: `HeaderTool`, `ViewsTool`, `VaultsTool`, `ProjectsTool`, `AllNotesTool`, `TagsTool`, `NotesTool`; shared `folder-actions.tsx`, `sidebar-scope.ts`), `src/store/left-dock.ts`, `src/components/layout/AppShell.tsx`, `AppToolbar.tsx`, `CollapsedSidebar.tsx`, `RightPanel.tsx`, `src/components/QuickOpen.tsx`, `src/lib/note-list.ts`, `src/lib/quick-open.ts`, `src/store/ui.ts`, `src/store/layout.ts`. Frame, side panels, docks, toolbar, rail and separators come from Voltron UI (`@jordanpapaleo/voltron-ui`).

- **Left dock** — `LeftPanel.tsx`, `src/store/left-dock.ts`; Voltron UI `Dock` (the same component as the right panel), `compact`
  - Default: the locked Header spans the full width on top and sizes to its content. Below it, two columns side by side (`defaultLayout`, built from `stackLayout` for the tool column inside a row split): the left column stacks Views (small), Projects (medium), All Notes and Tags (larger); the right column is Notes at full height. Vaults is not in the default; it is offered by "+". Every separator between unlocked windows drags; none borders the header. Only the default changed: a saved layout loads as saved.
  - Each window is a tool listed in `HELM_TOOL_CONFIG.left`; every tool is single-instance. A single-tab stacked window shows a compact label header (drag grip, title, the window's own actions, "+", Expand, Close). "+" re-adds any closed tool; windows move, split, merge and maximize like the right panel's.
  - **Header** is locked (`locked: true` and `createDock({ locked })`): no tab strip, buttons or drop zone; it can't be closed, moved, split, merged or dropped onto, and is never in "+". A saved dock without it gets it back at the top.
  - Saved in `helm.dock.left`. No saved dock means the default stack. A saved window of a tool Helm no longer offers is dropped on load (`dropUnknownTabs`). Tools added later don't appear in an existing saved dock until added with "+".
  - The tools share state only through stores (`useFolderEditStore` holds the open new-folder field and the folder being renamed), so they work in any window arrangement.
  - Context menus, New note menus and the New project dialog render on `document.body`, so a dock window can't clip or cover them.
- **Header** — `HeaderTool.tsx`: ⚓ Helm; **Leave project** while the grouping is inside a project (see [Projects](#11-projects)). Content-sized: no fill or fixed height.
- **Settings gear** — the left `SidePanel` footer (fixed below the dock, can't be closed) while the panel is open; the rail's `IconRail` footer while it is closed (`AppShell.tsx`, `CollapsedSidebar.tsx`).
- **Archive and Trash buttons** — icon buttons beside the gear in the left `SidePanel` footer only (`ArchiveTrashButtons.tsx`); hidden while the panel is collapsed (the rail footer has just the gear). Each opens its grouping and shows active (`aria-pressed`, accent color) while selected; counts are in the tooltip (`Archive (3)`; Archive counts the active vault). Trash right-click or the context-menu key offers Restore all / Delete all. They are not rows in All Notes.
- **Views nav** — `ViewsTool.tsx`: Dashboard, Eisenhower, Kanban, Link (graph); keeps the note and grouping, so a project scope stays. Also on the collapsed icon rail.
- **Vaults** — `VaultsTool.tsx`: add, remove (confirm; disk untouched), select.
  - Clicking the active vault deselects it and returns to All Notes.
  - Counts respect **Show archived notes**.
  - All Notes, Projects and Tags show their content only while a vault exists (the active one, or the first).
  - **Sync all** shows only with more than one sync-enabled vault and none selected.
- **Folders** — `AllNotesTool.tsx`: the All Notes window lists All Notes, the tree including empty folders. There is no separate FOLDERS heading; **New folder** is in the All Notes window header (`Dock.Tab actions`, `NewFolderAction`). With no vault the window says "Add a vault to see its notes" and has no New folder. Create, rename, delete, New Note Here, New Subfolder, Copy path.
  - **Copy path** (the shared folder menu, `useFolderMenu`) copies the folder's absolute path; a clipboard failure shows a toast.
  - Folder names are used raw (no slug).
  - The name field stays open if it blurs before a name is entered, so the click that opens it does not cancel the create. Escape cancels. Enter, or leaving the field with a name, creates the folder. Clicking New folder again closes an empty field and creates a folder when a name is already typed.
  - A trailing slash on the vault path still creates the folder and keeps it in the tree. A failed listing keeps that vault's folders and still applies the other vaults. A listing that started before the create finished does not remove the new folder.
  - Rename moves the selection with it; delete confirms and clears selection and contained projects.
  - **Convert to Project** appears only off the vault root and not overlapping a project.
  - Project folders are left out of this tree (they are under Projects).
- **Tags** — `TagsTool.tsx`: hierarchical, recursive counts; "No tags" when empty, "Add a vault to see its tags" with no vault; built from visible notes; Rename/Delete Tag in the context menu (see [Tags](#12-tags)).
- **All Notes, Archive, Trash** — see [Trash and archive](#15-trash-and-archive).
- **Note list** — `NotesTool.tsx` (the left dock's Notes window), `notesForList`
  - Choosing a vault, All Notes, a folder, project folder, tag, Archive or Trash shows the Notes view and focuses the Notes window, or adds it back if it was closed (`revealNotesList`). A re-added Notes is its own window at the bottom of the stack (split below the last unlocked window, or into the empty window left after closing everything), never a tab over the window that was clicked.
  - Pinned notes always come first, then most recently updated (`byRecent`). There is no setting to turn this off. This is the only list that floats pinned notes: the Dashboard sorts by date and the boards by saved order.
  - Folder scope is a path prefix; tag scope matches the tag or a descendant.
  - Archived notes hidden unless the setting is on; a search also returns scoped archived and Trash matches, marked.
  - Search matches title, tags, or body; each grouping keeps its own query.
  - Rows show up to 3 tags, a pin icon, an Archived badge, and the date.
  - Clicking a row opens it through `openNote` in `src/store/ui.ts`: Notes view, current grouping kept, one Back/Forward entry.
- **Go to Note (⌘P / Ctrl+P)** — `QuickOpen.tsx`, `quickOpenResults` and `quickOpenFolder` in `src/lib/quick-open.ts`
  - File ▸ Go to Note… carries the `CmdOrCtrl+P` accelerator and emits `quick-open` to the main window only; a capture-phase `keydown` listener also catches it, so it works while the editor has focus and the webview never prints. Opening is idempotent.
  - Uses the store's `searchIndex`, prefix plus `fuzzy: 0.2`, max 50. A query shows **Matching titles**, then **Matching content** for body matches that are not already title matches. Each note is in one section. An empty query lists the 20 most recently updated notes with no sections.
  - Archived notes only when **Show archived notes** is on; Trash never; unmanaged notes and templates included.
  - Rows show the title, then a muted folder path beside it (vault-relative, folder only, not the filename; vault name at the root, vault-prefixed with several vaults), state for managed notes, first tag, Archived badge. Same titles stay distinct by that path.
  - ↑/↓ wrap, Enter or click opens, Escape or backdrop closes and restores focus; Tab stays in the dialog.
  - Opens through the same `openNote` as the note list; from Trash it switches to All Notes so the live note shows.
  - Main window only; the capture window has no palette.
- **Note list context menu** — `NotesTool.tsx`
  - Always: Pin/Unpin, Rename, Lock/Unlock, Mark Managed/Unmanaged, Copy path, Export PDF, Add to/Unpin from Right panel, Move to….
  - Mark Unmanaged clears `state`, `urgent`, `important`, `blocked`; Mark Managed only flips the flag.
  - Move to category only for a project member that is not the main page.
  - Archive and Delete are omitted for locked notes, and their handlers refuse.
- **Drag a note onto a folder or tag** — `src/lib/note-drop.ts`, `note-drag.ts`, `NoteDropSurface.tsx`
  - Works across dock windows: from the Notes window onto a folder in All Notes or Projects, the active vault in Vaults, or a tag in Tags. Each row listens on itself and the dragged id is kept in memory (`note-drag.ts`), so nothing depends on a shared parent element.
  - Folder drop renames the file into the folder after flushing pending saves; same folder is a no-op.
  - Tag drop appends the frontmatter tag only; refused for locked or sync-blocked notes; invalid or duplicate tag is a no-op.
  - Vault rows accept drops only when that vault is active.
- **Back/Forward** — view + note + grouping history on Voltron `createHistory` (`nav` in `src/store/ui.ts`), max 100, same-entry pushes add no step but still apply. `HistoryButtons` in `AppToolbar.tsx`; ⌘[ / ⌘] / ⌘← / ⌘→ and mouse buttons 3/4 via `useHistoryShortcuts` in `AppShell.tsx`, ignored while focus is in an input, textarea or the editor. A `nav` subscriber applies the entry on back/forward; a note deleted since is not selected (empty state). Side-panel tabs and dock changes are not steps.
- **Panels** — `AppShell.tsx`, `store/layout.ts`; Voltron UI `AppFrame`, `SidePanel`, `PanelSeparator`, `IconRail`
  - Closed left panel collapses to the shared 52 px icon rail (only while closed). A rail view icon switches the view, reopens the panel and focuses the Views window if it is there; the rail's Notes icon reopens the panel on the Notes window, adding it back (as its own bottom window) if needed.
  - Widths have minimums (nav 180, right 240) and no fixed maximum: a side panel grows until the main area would drop below 320 px. Side panels persist in `helm.panels` and carry over from the old `helm-layout` once. Separators resize with arrow keys in 10 px steps.
  - Panels never hide on their own: a narrow window clamps them but never closes or collapses one (no `collapseBelow`).
  - The old center note-list column is gone; its saved width (`helm.noteListWidth`) is removed on load (`dropCenterNotesState`).
  - The right panel stays mounted while closed or hidden, so pinned notes and tools keep their state.
- **Main pane** — `AppShell.tsx`, `store/layout.ts` (`helmPanes`, saved in `helm.panes`); Voltron UI `PaneWorkspace`, `Pane`
  - The main area is a single pane titled after the view (Note, Dashboard, Eisenhower, Kanban, Link); in the Notes view it holds the editor only, with the selected note's title as its context.
  - The main panel header shows only its title (and any tool context): no split, expand, close or move controls (`controls="none"` on `PaneWorkspace`). Unavailable controls are hidden, never disabled; the view and editor stay mounted across view changes.
- **Right panel** — `RightPanel.tsx`, `src/store/right-dock.ts`, `src/store/pinned-panel.ts`; Voltron UI `Dock`
  - A Dock of tab groups saved in `helm.dock.right`: "+" lists the tools: Chat first (only while a vault is open, see §18), then Terminal; Split right/down moves the current tab into a new group; groups expand, close and resize; tabs drag between groups or onto an edge.
  - Pinned notes are Note tabs (max 12, oldest dropped, persisted in `helm-pinned-panel`, still the source of truth). Pinning opens or focuses the note's tab; closing a Note tab (× "Unpin …") unpins it.
  - A saved tab whose tool no longer exists (the removed OpenAI/Claude Assistant tabs) is closed when the dock loads (`dropUnknownTabs` in `right-dock.ts`); the known tools are Note, Chat and Terminal. There is no wrench in the panel.
  - "+" also offers **Terminal**, Voltron's shared tool (`tauri-plugin-voltron-terminal`): each tab is a login shell opened in the active vault's folder (the first vault when All Notes is showing); several may be open; closing the tab ends the shell. `HELM_TOOL_CONFIG` (in `src/store/left-dock.ts`) lists each panel's tools.
  - Left/Right arrows move between tabs; an empty dock shows **Open a tool with +**. Tab content stays mounted while hidden or moved.

## 6. Note creation and templates

`src/lib/create-note.ts`, `src/lib/templates.ts`, `src/components/sidebar/NewNoteMenu.tsx`.

- **Single creation path** — every New Note entry point calls `createNote`.
  - Destination: selected folder, else vault root; a selected tag adds the tag and an inline `#tag`.
  - Project folder defaults apply first (see [Projects](#11-projects)), then the entry point's overrides.
  - A blank note is titled `Untitled`, `state: Prepare`, and omits `template`.
- **New Note menu** — Blank, then every `template: true` note by title.
  - Locked templates are listed; Trash notes are not.
  - Duplicate titles (and a template titled "Blank") get a vault/path suffix, lengthened until unique.
- **Template instantiation** — `instantiateNote`
  - Copies title, body, and tags only.
  - Does not copy state, urgent, important, blocked, pinned, locked, links, deadline, team, unmanaged, custom keys, or board order.
  - Fresh ULID, `created`, `updated`; writes `template: false`; never modifies the template file.
  - Creation context (Kanban column, Eisenhower cell, tag) overrides the blank defaults.

## 7. Views: Kanban

`src/views/KanbanView.tsx`, scoped by `src/hooks/useScopedWorkflowNotes.ts`.

- **Four columns** — Prepare, Doing, Maintain, Done (`NOTE_STATES`).
  - **Unmanaged notes never appear**, even with a matching state.
  - Archived notes hidden unless the setting is on.
  - With a project folder selected, only that project's notes show and the title names the project.
- **Drag and drop** — writes `state`, `kanbanOrder`, and `updated`; cancel restores the previous order; order persists via `kanbanOrder`.
- **Column +** — Blank/template menu; new note gets that column's state, in the project root when scoped.
- **Cards** — click opens the note; badges for blocked, archived, and up to 2 tags.

## 8. Views: Eisenhower

`src/views/EisenhowerView.tsx`, `getQuadrant` in `src/types/note.ts`, `EISENHOWER_QUADRANTS` in `src/lib/constants.ts`.

- **2×2 grid** — Do, Schedule, Delegate, Eliminate from `urgent` × `important`.
  - **Only managed notes in Prepare or Doing appear**; unmanaged, Maintain, and Done are excluded.
  - Archived and project scope as in Kanban.
- **Drag and drop** — sets `urgent`/`important` and `eisenhowerOrder`; `updated` changes only when the quadrant changes.
- **Quadrant +** — new note gets that quadrant's flags, in the project root when scoped.
- **Cards** — blocked, archived, up to 3 tags; empty quadrant shows "Drop here".

## 9. Views: Graph

`src/views/GraphView.tsx`, `src/views/graph-link-style.ts`, `src/lib/note-links.ts`.

- **Force graph of all visible notes** — vault-wide, never project-scoped; archived hidden unless the setting is on.
- **Edges** — from `resolveOutgoingLinks` (frontmatter ids plus body wiki links; see [Links](#13-links)).
- **Nodes** — size from link degree; color from state (unmanaged/empty state uses the accent); archived shown with a dashed ring and "(archived)".
- **Interactions** — click opens the note; hover dims non-neighbors; labels appear above 0.7 zoom.
  - Dragging a node onto another appends the target id to the source's `links`.
  - Clicking an edge removes it only if it came from frontmatter `links`; wiki-only edges cannot be deleted here.
- **Link style** — 1 px at 50% opacity at rest; thicker for neighbors and delete hover.

## 10. Views: Dashboard and briefing

`src/views/DashboardView.tsx`, `src/lib/briefing.ts` (KEEP IN SYNC with `mcp-server/briefing.ts`).

- **Daily Briefing card** — Doing, Blocked, Overdue, Due soon, Stale Doing; "All clear" when empty.
  - **Unmanaged notes are excluded** before any bucket; Done notes are excluded from every bucket.
  - Overdue: deadline before today. Due soon: today through 7 days. Stale: Doing and `updated` 14+ days ago (no `updated` is not stale).
- **Summary chips** — Do, Schedule, Delegate, Eliminate, Blocked, Total; clicking filters, clicking again clears.
  - Chips and the note list count unmanaged notes (only the briefing filters them out).
- **Charts** — top 8 tags, states, and team (only when any note has a team), on the filtered subset.
- **Note list** — newest first with state, urgent, blocked, and archived badges; an unmanaged note shows no state badge.
- **Scope** — same project/archive scope as the boards.

## 11. Projects

`src/lib/projects.ts` (KEEP IN SYNC with `mcp-server/projects.ts`), `src/lib/project-actions.ts`, `src/lib/project-scope.ts`, `src/store/projects.ts`, `src/components/projects/*`.

- **Always on** — there is no Enable Projects setting; a saved `enableProjects` is dropped on load (`normalizeSettings`).
- **Identity** — a folder with `helm-project.json` (`id`, `name`, `mainPageId`, `status`, `repository`, `links`); the folder name is only a label.
  - Invalid metadata is ignored; unknown status reads as `active`.
  - Missing `links` reads as `[]`. A saved link needs a label and an http(s) URL. A value with no scheme, including `host:port`, is stored as https, and a git remote is stored as its https page. An unsupported scheme is dropped. `repository` is left as it was.
- **Four categories** — Thinking, Features, Bugs, Context / Docs, created for every project.
  - New notes in Thinking and Context start unmanaged with empty state; Features and Bugs use the normal default and are never set to Doing.
- **Main page** — an ordinary unmanaged note at the project root with purpose, plan, next action, where you left off, and blockers.
  - It cannot be moved into a category.
  - Overview fields are read-only when the main page is locked.
  - Shows Doing and Blocked counts (Blocked excludes Done) and links to scoped Dashboard, Kanban, Eisenhower.
- **Membership is by folder** — a note is a member only when its file is inside the project folder; links do not grant membership.
- **No nested projects** — create and convert refuse overlap with an existing project.
- **Create / Convert** — create makes a slug folder, the four folders, metadata, and the main page; convert adds missing folders and a main page without moving existing notes; refuses the vault root and existing metadata.
- **Move to category / Move to…** — renames the file only; id, body, links, history, and workflow fields stay; name collisions get a `-2` suffix.
- **Sidebar** — the left dock's Projects window (`ProjectsTool.tsx`, `ProjectsSidebar.tsx`) with categories and custom child folders; its briefcase button (**New project**, a distinct icon so it is not mistaken for the Dock's "+"; in the window header via `Dock.Tab actions`, `NewProjectAction`) creates a project; section + opens Blank/template; rename, new subfolder, copy path, delete via context menu (project roots and custom child folders; the four category rows have no menu); renaming the root folder updates the stored name.
- **Repository** — optional; http/https open as written; ssh/git/scp remotes open as https; anything else stays text with Edit. Custom links do not replace this field.
- **Custom links** — on the project page, **Add link** shows Label and URL. Several links can be saved on the project (`links` in `helm-project.json`) and are still there after reload. Each saved link opens its URL. **Remove** drops that link and leaves the repository alone. A blank label, or a URL that is not http(s), a git remote, or a schemeless address (including host and port), is not saved.
- **Leave project** — in the locked header window while the grouping is inside a project; returns to the vault-wide Dashboard and clears the scope.

## 12. Tags

`src/lib/tags.ts`, `src/lib/note-parser.ts` (`extractInlineTags`, KEEP IN SYNC with `mcp-server/index.ts`), `src/store/notes.ts`.

- **Inline tag syntax** — `#` then a letter, then letters, digits, `/`, `_`, `-`; not after an alphanumeric (so headings are not tags).
  - Code fences and inline code are ignored; 3- and 6-digit hex colors are not tags.
- **Frontmatter list on load** — `parseNote` keeps string entries of a `tags` array and unions them with inline tags. A number, string, or other non-array is treated as no frontmatter tags; non-string list entries are skipped. The file is still loaded.
- **Hierarchy** — `a/b` implies `a`; filtering by a tag includes descendants but not prefix collisions (`work` does not match `workflow`).
- **Tag tree** — null-prototype maps so tags like `constructor` or `__proto__` cannot break loading.
- **Rename tag** — rewrites frontmatter and inline `#tags` (outside code) in every note, descendants included; rejects invalid names with a toast.
- **Delete tag** — removes the tag and descendants from frontmatter and body.
  - Each rewritten note is snapshotted first; one failed write does not stop the batch and one toast summarizes failures.
  - Tag rename and delete do not skip locked notes (unlike title renames).
- **Merge on save** — a tag is dropped only if it was inline before the edit and is gone after; frontmatter-only tags survive body edits.

## 13. Links

`src/lib/note-links.ts` (KEEP IN SYNC with `mcp-server/links.ts`), `src/components/editor/WikiLink.ts`.

- **Wiki links** — `[[Title]]`, case-insensitive, spaces trimmed; escaped `\[\[...\]\]` from older saves still counts.
- **Links are ids** — saving writes resolved ULIDs to `links`; renames never break them.
- **Resolution** — graph, footer, and Properties all use `resolveOutgoingLinks`: existing frontmatter ids first, then body titles; self and unknown titles ignored; when two notes share a title, the later one wins.
- **Rename rewrite** — `notesToRewrite`, `replaceWikiLinkTitle`
  - `[[Old Title]]` is rewritten only where it resolved to the renamed note.
  - Locked notes are skipped (no snapshot, no write); link ids are kept either way.
  - Rewritten notes are snapshotted before the write.
- **Archived targets** — links to archived notes stay valid and openable.

## 14. History

`src-tauri/src/vault.rs` (`snapshot_note`, `snapshot_note_content`, `list_note_history`), `mcp-server/history.ts` (KEEP IN SYNC), `src/lib/external-history.ts`, `src/lib/own-writes.ts`, `src/hooks/useVault.ts` (watcher), `src/components/editor/NoteHistoryModal.tsx`.

- **Snapshots** — `<vault>/.helm-history/<note-id>/<epoch-ms>.md`, taken before a content write.
  - Coalesced: no new snapshot if the newest is under 5 minutes old (`HISTORY_MIN_AGE_SECS = 300`, `HISTORY_MIN_AGE_MS = 300_000`). Ordinary edits keep this window. `snapshot_note`'s `min_age_secs` is optional and defaults to 300 when omitted.
  - Retention: the newest 50 are kept (`HISTORY_MAX_KEEP = 50`).
  - A snapshot in the same millisecond as the newest one gets a later filename. Prune must not make that newer body look older.
  - Note id must be non-empty ASCII alphanumeric; a missing source file is a silent no-op.
  - Snapshot failure never blocks the save.
  - MCP delete and restore force a snapshot regardless of age.
  - Editor restore forces a snapshot (`min_age_secs` 0) of the current file before the save path replaces it. If that snapshot fails, the note is left unchanged.
- **External changes** — when the watcher reports a note file Helm did not write (an agent in the vault folder, another editor, a git-sync pull), Helm snapshots the version it had loaded (serialized from the notes store) with `snapshot_note_content` before replacing it in the store.
  - Same naming, coalescing (5 min), retention (50), and never-older-than-newest rules as `snapshot_note` (shared `write_snapshot`).
  - When the replaced version is one Helm wrote (`own-writes.ts` keeps the last text Helm wrote per path, no time limit, moved on rename, and it must still match the store copy), that exact text is forced into history (min age 0), so a Helm save is never lost to an agent edit inside the 5-minute window. Agent-after-agent edits keep the normal window, so a busy agent cannot flood the 50 kept.
  - Helm's own writes, deletes, and renames are recorded in `own-writes.ts` by `tauriCommands.writeNote`/`deleteNote`/`renameNote` (2-minute window), so their watcher echoes never snapshot. MCP writes snapshot themselves; the coalescing window absorbs the echo.
  - No snapshot when the file's body (edge newlines ignored) and frontmatter match the store, or when the path is not loaded (new file).
  - An external delete of a loaded note forces a snapshot (min age 0). History is keyed by id, so it can be listed for that id even though the file is gone; no UI lists history for a deleted note yet.
  - Snapshot failure never blocks the store update.
- **History modal** — lists versions newest first; previews the body; Restore forces a snapshot of the current file (min age 0), then writes the chosen body through the normal save path.
- **History is local** — `.helm-history/` is hidden from the scanner and git-ignored by sync.

## 15. Trash and archive

`src/store/trash.ts`, `src/lib/restore-trash.ts`, `src/lib/archive.ts` (KEEP IN SYNC with `mcp-server/archive.ts`), `src/lib/note-list.ts`.

- **Delete moves to Trash** — confirm, copy to the Trash store (`localStorage` key `helm-trash`), deselect, remove, delete the file.
  - Refused for locked notes, for a note already in Trash, and (header) while a sync barrier is active.
- **Trash list** — newest first; click to read; deleted notes are read-only with Find but no Replace.
  - Per row: Restore and permanent Delete.
  - **Restore all** restores at most one snapshot per path; the rest stay in Trash with a toast naming the paths.
  - **Delete all** confirms first and clears the selection if it was trashed.
- **Archive** — sets `archived: true` in place; file, id, content, tags, links, history, and workflow fields are untouched; Unarchive sets `false`.
  - Only `archived === true` counts as archived.
  - Refused for locked notes (header and note-list menu).
  - **Show archived notes** (default off) hides archived notes from lists, counts, tags, boards, graph, dashboard, briefing, wiki autocomplete, and Go to Note.
  - The Archive grouping always lists archived notes; list search always finds them, marked Archived.
  - Opening an archived note by id still works.

## 16. Sync

`src/lib/git-sync.ts`, `src/lib/git-sync-runtime.ts`, `src/store/git-sync.ts`, `src-tauri/src/git_sync.rs`, `src/components/settings/SyncTab.tsx`, `src/components/layout/VaultSyncButton.tsx`.

- **Off by default** — per-vault; a vault with no sync settings behaves as before (`enabled: false`; pull on startup and auto-push default on once enabled).
- **Connect** — previews the files to upload first; the vault must be the git root.
- **Pull on startup / push after checkpoints** — checkpoints debounce 5 s after vault changes; auto-push only when there is something to push.
- **Manual Sync, Pull, Push** — in Settings and on each connected vault; the vault button is hidden when sync is off; blocked while a barrier is active or a flush failed.
- **Safety** — never force-push, `reset`, or `clean`; conflicts abort the merge, keep local notes, and mark the vault for attention.
  - A managed `.gitignore` block excludes `.helm-history/`, `.helm-sync-backups/`, temp files, and `.DS_Store`; history is never uploaded.
- **Write blocks** — a held or barrier-blocked note keeps the editor draft and does not write (see [Editor](#4-editor)).

## 17. MCP server

`mcp-server/index.ts` plus `links.ts`, `archive.ts`, `briefing.ts`, `projects.ts`, `history.ts`, `timestamps.ts`, `duplicates.ts`, `workflow.ts`.

- **Vault selection** — `HELM_VAULTS` (comma list) wins over `HELM_VAULT`; default `$HOME/notes`.
- **22 tools** — reads (`get_rules`, `list_notes`, `read_note`, `resolve_note`, `search_notes`, `get_eisenhower`, `get_kanban`, `get_backlinks`, `get_tag_tree`), writes (`create_note`, `update_note`, `delete_note`), history (`get_note_history`, `read_note_version`, `restore_note_version`), `get_briefing`, projects (`list_projects`, `get_project`, `create_project`, `promote_folder`, `capture_to_thinking`, `move_note_to_category`). Also `note://` resources and four prompts.
- **Reads** — walk the vault recursively, skipping dot-directories, `assets/`, and symlinks.
- **Archived** — excluded unless the caller passes `include_archived: true`; the app setting is ignored; `read_note` by id still works.
- **Duplicate ids** — `partitionDuplicateIds` keeps the same copy the app keeps; every tool reads and writes that copy, and the others are not listed.
- **Unmanaged** — `get_eisenhower`, `get_kanban`, and `get_briefing` exclude unmanaged notes.
  - `get_kanban` buckets with `state ?? "Prepare"`, never `||`, so an empty state stays off the board (`groupKanban` in `workflow.ts`).
  - `get_eisenhower` includes only Prepare and Doing notes (`groupEisenhower`).
- **Locked** — `update_note`, `delete_note`, `restore_note_version`, and `move_note_to_category` refuse locked notes.
- **Protected fields** — `id` and `locked` are ignored on update and kept on restore.
- **Snapshots** — update snapshots before writing; delete and restore force a snapshot.
- **delete_note** — removes the file; it cannot use the app's Trash.
- **Title change** — follows the same wiki-link rewrite rule as the app (resolved links only, locked skipped).
- **Projects** — capture to Thinking is unmanaged; category moves rename only and refuse the main page. `list_projects` and `get_project` include `links` along with `repository`.
- **Parity** — inline tags, tag merge, link resolution, archive check, briefing, history, and project rules mirror the app (KEEP IN SYNC comments).

## 18. Settings and tools

`src/components/settings/*`, `src/lib/settings.ts`, `src/store/settings.ts`, `src/lib/themes.ts`, `src/store/theme.ts`, `src/lib/chat.ts`, `src/lib/terminal.ts`, `src/components/layout/RightPanel.tsx` (Chat).

- **Settings modal** — Voltron UI `SettingsDialog`: sections General, Typography, Themes, Models, Terminal, then Helm's own Sync, listed on the left (order from Voltron's `orderSettingsSections`; opens on General) (arrow keys move), content on the right; Escape, × or backdrop closes; focus returns to the opener. Themes use the shared `ThemePicker` (light themes first); the catalog comes from Voltron UI. General toggles are shared `SettingToggle` switches.
- **Typography** — Voltron's shared (it sets the font, size and line height of the whole app, notes included, not just notes) `typographySettingsSection()` (Font system/serif/mono, Font size 12–24 px, Line height 1.2–2.2, preview, Restore Defaults), stored under `voltron.typography`. Helm's defaults are system, 16 px, 1.7 (`src/lib/typography.ts`). `initTypography()` runs in `main.tsx` before first render and imports the old `helm-settings` `noteFont`/`fontSize`/`lineHeight` once; `normalizeSettings` then drops those keys. Note surfaces (`NOTE_CONTENT_STYLE`, source textarea, print, `.prose`) read `--vt-font-family/size/line-height`. No unlayered `body`/`html`/`#root` font rule exists in `globals.css` (it would override the library's layered typography rules). The View menu's font-size increase/decrease/reset changes the shared size (`App.tsx`).
- **Themes** — 15 themes; light themes listed first; persisted in `helm-theme`; unknown id falls back to the first theme.
- **General toggles** — Autocomplete wiki links, Auto-save on edit, Show note count on tags, Show archived notes (off), Default note view.
  - There is no pinned-notes toggle; pinned notes always float in the note list. There is no Enable Projects toggle; projects are always on. On load, `normalizeSettings` drops any saved key that is not in `DEFAULT_SETTINGS`, including a stale `pinnedNotesFloat` or `enableProjects`.
  - **Gap:** Show note count on tags is saved but nothing reads it; counts always show.
- **Models** — the Chat tool's section (`toolSettingsSections` in `SettingsModal.tsx`): Voltron's `ModelsSection` for Helm.
  - Shows Claude Code's status (installed, signed in, version, path) and OpenAI (Codex) sign-in, with Recheck; model connections; the default model for new chats (saved by the Chat tool in `voltron.chat` localStorage).
  - Sign-in is the same as Forge; there is no other sign-in UI in Helm. A failed check is a toast (`reportError`).
- **Terminal** — the Terminal tool's section: the terminal's font and text size, used by every Terminal tab. `main.tsx` calls `applyTerminalSettings()` before the first render.
- **Chat (right panel)** — Voltron's Chat tool (`tauri-plugin-voltron-chat`; `chatTool` in `RightPanel.tsx`, one backend and store in `src/lib/chat.ts`).
  - The first item under "+" in the right panel. New chats start in the active vault, or the first vault when All Notes is showing; with no vault configured "+" has no Chat, and an open Chat tab says "Open a vault to use Chat." until one is.
  - Each tab is one chat; several may be open. A new tab creates a chat with scope `helm` whose folder is the vault active at that moment; a chat keeps that folder when the vault changes.
  - The tab saves its chat id in `helm.dock.right`, so reopening the app (or remounting the tab) reopens the same chat with its history and never creates a second one. Closing a tab keeps the chat.
  - Errors are toasts (`reportError`). Needs `voltron-chat:default`, `dialog:allow-open`, `dialog:allow-message`, `opener:default`, `opener:allow-open-url` in `capabilities/default.json`.
  - `helm --voltron-chat-mcp` (first thing in `main.rs`) serves the chat's folder-access MCP tools on stdio and opens no window.
  - "Sign in with ChatGPT…" in the model picker opens Settings on Models (`onSignIn` → `useUIStore.openSettings("models")`).
  - **Gap:** the chat agent edits note files directly in the vault, so its edits do not create `.helm-history` snapshots (in-app saves and the MCP server's `update_note`/`delete_note` do). A bad agent edit can't be restored from Note history. Follow-up, not built: route agent edits through Helm's MCP server or a hook.
- **Persistence** — settings in `helm-settings` localStorage; sync prefs live with the vault in the Tauri config.
- **Removed: assistants, Writer and Settings → Tools** — the OpenAI/Claude Assistant right-panel tools, Writer (Codex/Claude CLI or API key) and the Tools settings tab are gone; Chat and Models replace them. Writer API keys saved in the OS credential store are not migrated or deleted; add a key again in Models › Connections.
- **MCP setup** — `McpSetupModal.tsx` builds the Claude Desktop config with `HELM_VAULT` or `HELM_VAULTS` by vault count.
- **GitHub repository** — Helm menu ▸ GitHub (`src/lib/helm-repository.ts`, `src/App.tsx`, `src-tauri/src/lib.rs`).
  - Opens https://github.com/jordanpapaleo/helm in the browser with `openUrl` from the opener plugin.
  - About Helm stays first in that menu, including its version, copyright, and website link. Check for Updates… stays directly under About Helm.
- **Update check** — Helm menu ▸ Check for Updates… (`src/lib/check-for-updates.ts`, `src/App.tsx`, `src-tauri/src/update_check.rs`).
  - The running version is compared with the latest GitHub release. When the app is current, the menu says so.
  - The latest release and the updater manifest are read by `fetch_update_document`. That command follows GitHub's release-download redirect and returns the HTTP status. The manifest URL is `releases/latest/download/latest.json`.
  - A newer signed release is downloaded and installed in place, then Helm relaunches. Pending saves flush before the download and again immediately before relaunch.
  - A GitHub error, including 403, is shown. A network failure and an unreadable release or manifest are shown too.
  - Overlapping checks are ignored.
- **Release history** — `release.sh` still builds the signed, notarized dmg, and publishes `latest.json` plus the signed updater archive on that version's GitHub release. Older GitHub releases remain.

## 19. Quick capture

`src/components/QuickCapture.tsx`, `src/lib/capture.ts`, `src-tauri/src/lib.rs`.

- **Global shortcut** — ⌘⇧Space opens or focuses a 560×200 always-on-top window; a failed shortcut registration is not fatal.
- **Capture** — Enter saves, clears, and hides; Shift+Enter adds a line; Escape hides and keeps the draft.
  - Saves to the first vault's root; with no vault it cannot save.
  - Empty text saves nothing.
  - Title is the first non-empty line, up to 60 characters; filename is `<slug or "capture">-<ms>.md`; `state: Prepare`; tags from inline `#tags`.
- **Window** — label `capture`, listed in capabilities; hidden rather than destroyed.
