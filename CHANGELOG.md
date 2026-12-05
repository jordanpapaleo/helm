## v2.0.0 — 2026-12-05

- chore(release): accept an exact version (./release.sh X.Y.Z)
- chore(brand): new app icon and favicon
- fix(editor): safer links, flush saves on note switch and close, one serializer
- feat(editor): shared MarkdownEditor; note history covers external edits
- feat(layout): main panel shows no window controls
- feat(nav): shared back/forward history; content fills its container
- feat(layout): default left layout, Archive/Trash in the footer, shared Typography
- feat(layout): left panel is a Voltron Dock of sidebar tools
- feat(chat): Voltron Chat in the right panel; remove assistants and Writer
- feat(terminal): Terminal tool in the right panel
- feat(layout): right panel Dock with Note and tool tabs
- refactor(settings): build Settings from Voltron's SettingsDialog
- feat(panes): show the main area as a Voltron pane
- feat(nav): show the Helm name at the top of the left nav
- feat(layout): adopt Voltron UI frame; note list moves into the main area
- chore: sync Cargo.lock to 1.12.2
- feat(release): allow skipping updater signing

## v1.12.2 — 2026-11-19

- fix(release): notarize and staple the DMG
- feat: replace Helm app icon with geometric wheel
- Restore marking the open note unmanaged.
- chore: update version to 1.12.1 in package-lock.json and Cargo.lock

## v1.12.1 — 2026-11-11

- Read Check for Updates outside the webview.
- Left-align the Typography settings controls.
- chore: update version to 1.12.0 in package-lock.json and Cargo.lock

## v1.12.0 — 2026-11-11

- Open a finished wiki link instead of the note menu.
- Accept schemeless project links that include a port.
- Add labeled links on the project page and keep the repository.
- chore: update version to 1.11.1 in package-lock.json and Cargo.lock

## v1.11.1 — 2026-11-05

- Commit a typed folder name and keep other vaults when a listing fails.
- Restore creating a folder from the sidebar.
- chore: update version to 1.11.0 in package-lock.json and Cargo.lock
- Add a GitHub item to the Helm menu.

## v1.11.0 — 2026-11-04

- fix: keep the updater CLI out of the webview
- feat: install a newer signed release from the Helm menu
- chore: update version to 1.10.2 in package-lock.json and Cargo.lock

## v1.10.2 — 2026-11-04

- Restore wiki links in the pinned side panel.
- chore: update version to 1.10.1 in package-lock.json and Cargo.lock

## v1.10.1 — 2026-11-04

- Ignore editor chords while a field inside the note is focused
- Restore editor shortcuts for the main note and pinned pane
- Keep a queued markdown edit when an earlier save lands
- Keep a side-panel edit of the note that is also open
- chore: update version to 1.10.0 in package-lock.json and Cargo.lock

## v1.10.0 — 2026-11-03

- Reconcile in-flight note saves with later edits
- Keep a failed note save dirty so the next save retries
- Keep flushed frontmatter when a rename writes the note
- Keep POSIX backslashes in asset deletion paths
- Refuse a colliding title before the header paints it.
- Restrict asset deletion to the vault assets directory
- Force a snapshot before restoring a note from history.
- Refuse a note rename that would overwrite another note.
- Typecheck the MCP server in CI
- Keep a bad tags value from aborting vault load
- Keep Find from taking focus while Go to Note is open
- Limit Matching content to body matches
- Group Go to Note matches into titles and content
- Match Go to Note queries against titles only
- Show the vault folder beside each Go to Note title
- Document Go to Note and bundle the search icon
- Add ⌘P Go to Note palette
- Match the PR template example to the unmanaged header rule
- Describe the merged note header and bundled icons in the feature map
- Bundle Unicons so the mode toggle renders offline.
- Pinned notes always float; drop the setting from the map
- Format the MCP pinned descriptions
- Remove the unused Pinned notes float setting
- Revert "Let the Pinned notes float setting control the note list order"
- Show icons in the Rich and Markdown toggle.
- Hide workflow fields on unmanaged notes again.
- Keep queued note writes on the file that already exists.
- Show date format placeholders in Properties.
- Let Properties edit every frontmatter value.
- Turn the info icon into a read-only properties panel.
- Skip identical note reloads so heading icons stay mounted.
- Use DaisyUI select and filter in the note heading.
- Update heading flags before the disk write finishes.
- Rebuild the note heading so the actions sit on the right.
- Use DaisyUI joins, a dropdown, and badges in the note heading.
- Left-align the note heading.
- Remove the note info button so archive sits before trash.
- Reset the tag cancel flag when starting another entry.
- Restyle the open note header into two rows.
- Describe the Pinned notes float setting accurately in the feature map
- Let the Pinned notes float setting control the note list order
- Add a feature map and require every PR to check it
- Count duplicate copies in path checks, persist Trash before deleting, keep copies on sync reload
- Format duplicate-ID banner
- Use the solid warning alert for duplicate-ID banner contrast
- Tolerate duplicate note IDs and add a recovery modal
- Keep a shared vault watched when a sibling vault is removed
- Keep the DaisyUI status dot round in every Helm theme
- Fix vault watcher and listener leaks across reloads and StrictMode
- Document the shared tool panel header
- Share one extension panel header with a DaisyUI connection status
- Keep the Writer controls on the Tools settings page
- Use the wrench icon on the Tools settings tab
- Add the Tools settings list for built-in assistants
- Skip locked notes and shared-title links on rename.
- Resolve graph, footer, and properties links the same way.
- Remove the Pin to side button from the right-panel header
- Keep note tabs on the left and tool icons in the right toolbar group
- Add built-in OpenAI and Claude extensions to the right panel
- Serialize header edits so a rename does not drop a checkbox
- Snapshot a note before a properties tag edit rewrites its body.
- Fix the note header state menu, tags, and title rename
- Let the properties field clear every tag.
- Add copy, PDF export, and right-panel actions to the note menu
- Replace General settings checkboxes with DaisyUI toggles
- Add a screenshot of the typography font control
- Add a note font picker to typography settings
- Correct MCP vault instructions for Helm 1.9.0
- chore: update version to 1.9.0 in package-lock.json and Cargo.lock

## v1.9.0 — 2026-10-27

- Let the desktop webview accept a note drop
- Drag a note onto a folder or a tag
- Clear a pinned note's held draft after it saves
- Zero block padding on checklists nested in any list item
- fix: draw Link canvas edges at 50% opacity
- fix: draw resting Link canvas edges at 1px
- fix: draw Link canvas edges at 75% opacity
- fix: paint the Link canvas with the selected sidebar color
- fix: draw Link canvas edges at 80% opacity
- fix: draw Link canvas edges at 75% opacity
- Edit pinned notes from the right panel
- Keep italic markdown in the surrounding text color
- Add space under each list row in a note
- Offer blank or template when adding a project section note
- fix: make Link canvas edges readable against the surface
- Run type checks and tests on pull requests
- chore: update version to 1.8.0 in package-lock.json and Cargo.lock

## v1.8.0 — 2026-10-21

- Narrow the header layout test so the type check passes
- Move note header actions onto their own line
- chore: update version to 1.7.0 in package-lock.json and Cargo.lock

## v1.7.0 — 2026-10-21

- Keep deleted notes read-only and colliding trash snapshots.
- Disable pin outside the editor and prefer held drafts.
- Keep folder actions on the project row.
- Underline the active pinned-note tab.
- Show archived and deleted notes, and search them.
- Pin notes as tabs in the right panel.
- Convert an existing folder into a project.
- feat: keep the collapsed sidebar nav when the left panel closes
- chore: update version to 1.6.1 in package-lock.json and Cargo.lock

## v1.6.1 — 2026-10-20

- Leave a project, link its repository, and move notes in.
- chore: update version to 1.6.0 in package-lock.json and Cargo.lock

## v1.6.0 — 2026-10-19

- Fix project promotion paths, metadata collisions, and locked overviews.
- Add opt-in Projects with scoped planning views.
- chore: update version to 1.5.0 in package-lock.json and Cargo.lock

## v1.5.0 — 2026-10-19

- fix: keep Writer preview current and chats in the note's vault
- chore: update version to 1.4.0 in package-lock.json and Cargo.lock
- feat: add Writer companion with subscription and API connections

## v1.4.0 — 2026-10-17

- Keep sync preview and editor holds aligned with what Git does
- Add optional per-vault Git remote sync
- fix: drop unused board navigation bindings
- fix: keep template menus reachable and current
- fix: start template notes with blank workflow fields
- feat: create notes from templates marked template: true
- Format LeftColumn store destructure for biome
- Withhold Delete for locked notes in the list
- Format archive changes for biome
- Add reversible note archiving and a show-archived setting
- fix: preserve remembered panel widths on unchanged resize
- feat: add resizable workspace panels and native toolbar
- chore: update version to 1.3.0 in package-lock.json and Cargo.lock

## v1.3.0 — 2026-09-26

- Hide mermaid source until explicitly opened
- Export the current note to PDF from its rendered view
- Add native export_pdf command and File > Export to PDF… menu item
- Serialise mermaid renders so a theme can't leak between them
- Make rendered mermaid diagrams accessible and easier to edit
- Theme mermaid diagrams from the app palette and sanitise their SVG
- chore: update version to 1.2.0 in package-lock.json and Cargo.lock

## v1.2.0 — 2026-09-23

- Add block keyboard commands to the editor
- Put the settings and collapse buttons on one sidebar footer row
- Render mermaid diagrams in fenced code blocks
- Give border radius to icons used by Debian apps
- Use bare symbol to fix deprecated syntax warning
- Stop tracking the duplicate DMG, and correct who publishes the Release
- chore: update version to 1.1.0 in package-lock.json and Cargo.lock

## v1.1.0 — 2026-08-12

- Key the tag tree by null-prototype maps
- Add Homebrew tap instructions
- Add Homebrew cask support to release.sh
- fix: route Ctrl+Q through the shared quit flow
- Stop writing escaped wiki-link brackets to disk
- Fix the cursor mapping against real notes, and guarantee a visible caret
- Sync the markdown textarea with external writes
- Merge tags on save instead of recomputing them from the body
- Keep the reading position across the editor/markdown toggle
- fix: never let a wedged save make the app impossible to close
- Store `created` / `updated` as UTC datetimes
- Stop Vite watching agent worktrees under .claude
- Preserve the cursor position when toggling editor/markdown
- Snapshot before bulk tag writes; clean up emptied lines
- Exclude unmanaged notes from the briefing and drop the empty state badge
- Reattach the extractInlineTags docblock to its function
- Add bulk tag rename and delete from the sidebar
- Keep get_kanban on ?? and document why
- Share the inline-tag grammar instead of duplicating it
- Do not bump `updated` when a note is merely opened or blurred
- Hide and clear workflow fields on unmanaged notes
- Add visual chip styling for inline #tags in the editor
- Extract update-result dialog presentation into a helper.
- Add the GitHub repo URL to the About dialog.
- Show a checking toast while update lookup runs.
- Ignore overlapping Check for Updates clicks.
- Add manual Check for Updates via GitHub latest release.
- Keep GitHub Releases as drafts after Linux uploads.
- Automate Linux releases and stabilize download asset names.
- feat: print version with --version / -V before GUI launch
- fix: unstick close if exit_app invoke fails
- fix: exit the whole process when closing the main window
- fix: handle setsid failure when detaching from terminal
- fix: detach from controlling terminal when launched from a shell
- chore: update version to 1.0.0 in package-lock.json and Cargo.lock
- release: add Helm_1.0.0_aarch64.dmg

## v1.0.0 — 2026-07-10

- docs: refresh CLAUDE.md for agentic use — new conventions, structure, MCP tools
- docs(mcp): usage examples in setup modal and README
- feat(mcp): note history snapshots, restore tools, and get_briefing
- feat(capture): global quick-capture window (Cmd+Shift+Space)
- feat(history): note time machine with snapshot-on-save
- feat(dashboard): daily briefing card
- chore: add MIT license
- feat(release): validate signing credentials and verify notarization in release.sh
- chore: fix remaining biome lint errors
- fix(mcp): align inline-tag parsing with the app parser
- feat(ui): toast notifications, error boundary, and close-time autosave flush
- fix(store): crash-safe rename ordering, fresh search index, deselect on remove
- fix(vault): atomic writes, path validation, and delete_asset command
- docs: polish v0.9.0 changelog announcement
- release: add Helm_0.9.0_aarch64.dmg

## v0.9.0 — 2026-07-10

**What's new**

- Sync note title live between editor and note list
- Use a lightweight setter for live title edits
- Show pin icon by date for pinned notes, in primary color
- Exclude unmanaged notes from the Kanban board
- Add rename to the note-list panel; unify rename logic and input
- Fix New Subfolder + add folder Rename in LeftColumn (live sidebar)

**Editor fixes**

- Allow inserting content between adjacent code blocks
- Paste verbatim inside code blocks
- Keep nested lists tight (fix indent/outdent gap)
- Balance code-block top/bottom padding and drop extra margin for even spacing
- Make code-block punctuation legible in light mode

**Internal**

- Extract editor extensions so tests exercise the real code
- Remove dead FileTree component
- Document Linux installation steps

## v0.8.0 — 2026-06-17

- feat: toggle markdown mode via Cmd+M menu item and fix event double-registration
- docs: fix Paragraph accelerator note in heading format menu spec
- fix: use setHeading instead of toggleHeading for Format menu
- feat: wire format-heading and format-paragraph events to TipTap editor
- fix: remove out-of-scope toggle_markdown menu item
- feat: add Format native menu with heading level shortcuts
- feat: convert first-line heading to paragraph on Backspace
- docs: add heading format menu implementation plan
- docs: add heading format menu design spec
- feat: enhance App functionality with new event listeners and UI state management
- feat: enhance PropertyPanel title handling and improve NoteListPanel search functionality
- 0.7.0
- release: add Helm_0.7.0_aarch64.dmg

## v0.7.0 — 2026-06-12

- conflict aftermath

## v0.6.0 — 2026-06-12

- Find (#6)
- feat: inline code block language selector with typeahead
- feat: add Cmd+F find & replace (#5)
- release: add Helm_0.5.0_aarch64.dmg

## v0.5.0 — 2026-06-03

- June updates: tables, context menus, sidebar polish, unmanaged flag, nav history (#4)
- chore: abort release if sign.sh is missing to prevent unsigned builds
- release: replace 0.4.0 DMG with signed and notarized build
- docs: document release process in CONTRIBUTING.md and CLAUDE.md
- release: add Helm_0.4.0_aarch64.dmg

## v0.3.0 — 2026-05-09

- fix: add type declaration for d3-force-3d
- style polish
- final graph adjustments
- Aaron feedback (#2)
- chore: update version to 0.2.0 and enhance release script
- release: add Helm_0.2.0_aarch64.dmg

# Changelog

## v0.2.0 — 2026-05-08

- feat: enhance release script to include changelog generation and signing
- feat: add release script for version bumping and tagging
- chore: update .gitignore and tauri configuration
- feat: add build script to package.json and clean up test imports
- Formatting and stuff (#1)
- feat: add settings configuration and agent documentation
- fix: show empty folders in file tree (list_folders + vault-dirs-changed event)
- feat: drag-and-drop to move notes between folders
- feat: add Move to submenu for notes
- fix: anchor folder path substitution on rename
- feat: folder context menu — new note here, new subfolder, rename, delete
- feat: note context menu — open, new note here, pin, rename, delete
- fix: prevent double-commit in NewFolderInput, guard empty vault path
- feat: wire FileTree into sidebar with working toolbar
- fix: correct key placement, add React import, memoize tree
- feat: add FileTree base rendering with expand/collapse
- fix: add keyboard support to submenu trigger button
- fix: ContextMenu viewport clamping, ARIA roles, submenu as button
- feat: wire up General settings tab
- fix: live reload on external file changes, collapse button cleanup
- feat: add ContextMenu component
- fix: normalize vaultPath in getAllFolderPaths, use locale-aware folder sort
- feat: add buildTree utility and tests
- fix: sidebar expand at bottom, notes fill full width
- docs: add file tree implementation plan
- docs: add file tree view design spec
- chore: config updates, recursive vault watching, and responsive graph view
- ignore local settings
- removing local settings
- chore: update app icons and permissions
- chore: clean up app icon - dark background, no white border
- chore: fix icon to fill dock slot edge-to-edge
- feat: add Help > MCP Setup menu item with step-by-step modal
- feat: overhaul MCP server to v2 — full note features + resources + prompts
- fix: resolve pre-existing TypeScript errors blocking production build
- feat: add app icon — helm wheel + viking helmet
- feat: multi-vault support with frontmatter repair on import
- feat: 2-column grid layout for backlinks panel
- feat: fix task list checkbox rendering in editor
- feat: add confirmation dialog for note deletion and improve CSS spacing
- feat: initial project setup and documentation for Helm
- feat: real-time file watching for external vault edits
- feat: new note button and MCP server for Claude integration
- feat: backlinks panel and zettelkasten graph view
- feat: full-text search with minisearch
- feat: dashboard view with tag and state distribution charts
- feat: Kanban view with drag-and-drop state management
- feat: Eisenhower matrix view with drag-and-drop
- feat: frontmatter property panel above editor
- feat: TipTap markdown editor with auto-save on blur
- feat: collapsible tag tree in sidebar
- feat: named views navigation with UI store
- feat: app shell layout with collapsible left column
- feat: vault initialization and note loading on startup
- feat: add Zustand note store with tag tree
- feat: add note parsing utilities with gray-matter
- fix: add path validation to prevent traversal in vault commands
- feat: add Tauri file system commands for vault CRUD
- feat: add Note types, constants, and Vitest setup
- feat: configure Tailwind CSS and project structure
- feat: scaffold Tauri + React + TypeScript project
- Add Helm implementation plan
- Add Helm design document
