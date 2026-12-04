import { listen } from "@tauri-apps/api/event";
import { confirm } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useRef, useState } from "react";
import { bindNotePdfExport, usePdfExport } from "../../hooks/usePdfExport";
import { isArchived } from "../../lib/archive";
import { serializeNote } from "../../lib/note-parser";
import { enqueueNoteWrite, resolveNoteWritePath } from "../../lib/note-write-path";
import { flushPendingSaves } from "../../lib/pending-saves";
import {
  isProjectMember,
  type Project,
  type ProjectMetaPatch,
  serializeProjectMeta,
} from "../../lib/projects";
import { planTrashRestore, reportPathCollisions } from "../../lib/restore-trash";
import { saveNoteContent } from "../../lib/save-note";
import { dropRemovedInlineTags } from "../../lib/tags";
import { tauriCommands } from "../../lib/tauri-commands";
import { nowTimestamp } from "../../lib/timestamps";
import { useGitSyncStore } from "../../store/git-sync";
import { occupiedNotePaths, occupiedRenamePath, useNoteStore } from "../../store/notes";
import { useProjectStore } from "../../store/projects";
import { useSettingsStore } from "../../store/settings";
import { reportError } from "../../store/toast";
import { useTrashStore } from "../../store/trash";
import { useUIStore } from "../../store/ui";
import type { Note, NoteFrontmatter } from "../../types/note";
import { DashboardView } from "../../views/DashboardView";
import { EisenhowerView } from "../../views/EisenhowerView";
import { GraphView } from "../../views/GraphView";
import { KanbanView } from "../../views/KanbanView";
import { BacklinksPanel } from "../editor/BacklinksPanel";
import { NoteEditor, type NoteEditorHandle } from "../editor/NoteEditor";
import { NoteHistoryModal } from "../editor/NoteHistoryModal";
import { NotePrintView } from "../editor/NotePrintView";
import { PropertyPanel } from "../editor/PropertyPanel";
import { ProjectOverview } from "../projects/ProjectOverview";

function noteWithFrontmatter(note: Note, updates: Partial<NoteFrontmatter>): Note {
  const titleOnly = typeof updates.title === "string" && Object.keys(updates).length === 1;
  // An empty tag list is a real edit. Reading a note unions frontmatter with
  // inline `#tag`s, so a tag left in the body would be parsed back in and the
  // last one would look like it could not be removed. Strip only the tags
  // the field dropped; a child the field still lists stays in the body.
  const content = Array.isArray(updates.tags)
    ? dropRemovedInlineTags(note.content, note.frontmatter.tags, updates.tags)
    : note.content;
  return {
    ...note,
    content,
    frontmatter: {
      ...note.frontmatter,
      ...updates,
      ...(titleOnly ? {} : { updated: nowTimestamp() }),
    },
  };
}

function sameValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/** Put this edit back if a later edit has not already replaced it. */
function revertFrontmatterWrite(
  noteId: string,
  before: Note,
  applied: Note,
  updates: Partial<NoteFrontmatter>,
) {
  const current = useNoteStore.getState().notes.find((item) => item.id === noteId);
  if (!current) return;
  const frontmatter = { ...current.frontmatter };
  let restore = false;
  for (const key of Object.keys(updates) as (keyof NoteFrontmatter)[]) {
    if (sameValue(current.frontmatter[key], applied.frontmatter[key])) {
      frontmatter[key] = before.frontmatter[key];
      restore = true;
    }
  }
  let content = current.content;
  if (current.content === applied.content && current.content !== before.content) {
    content = before.content;
    restore = true;
  }
  if (restore && current.frontmatter.updated === applied.frontmatter.updated) {
    frontmatter.updated = before.frontmatter.updated;
  }
  if (restore) {
    useNoteStore.getState().updateNote({ ...current, content, frontmatter });
  }
}

/**
 * Write one header edit after any earlier edit for this note has finished.
 * The store already shows the edit. The write overwrites a file that exists:
 * the path captured when the edit was queued, or a later path the rename or
 * the watcher has already created. It never creates a second file at a slug
 * that is not on disk yet.
 */
async function persistFrontmatterChange(
  noteId: string,
  updates: Partial<NoteFrontmatter>,
  before: Note,
  applied: Note,
  enqueuedPath: string,
): Promise<void> {
  const vaultPath = useNoteStore
    .getState()
    .vaults.find((vault) => vault.id === before.vaultId)?.path;

  if (typeof updates.title === "string" && Object.keys(updates).length === 1) {
    try {
      // Body keystrokes still inside the debounce window land on the file
      // that exists, then the rename moves that file.
      await flushPendingSaves();
      await useNoteStore.getState().renameNote(before, updates.title);
    } catch (error) {
      reportError("Failed to rename note", error);
      revertFrontmatterWrite(noteId, before, applied, updates);
    }
    return;
  }

  const current = useNoteStore.getState().notes.find((item) => item.id === noteId);
  if (!current) return;
  const path = await resolveNoteWritePath(noteId, enqueuedPath);
  if (!path) {
    reportError("Failed to save frontmatter", new Error("The note file is not on disk"));
    revertFrontmatterWrite(noteId, before, applied, updates);
    return;
  }
  const fileName = path.split("/").pop() ?? current.fileName;
  const target = path === current.filePath ? current : { ...current, filePath: path, fileName };
  if (target !== current) useNoteStore.getState().updateNote(target);
  // A tag edit can delete body text, including a list or task line that held
  // only that tag. Snapshot the file that is still on disk before overwriting
  // it. The snapshot is awaited so it lands first, and a failure must not block
  // the write. Frontmatter-only edits leave the body alone and skip this.
  if (target.content !== before.content && vaultPath) {
    await tauriCommands.snapshotNote(vaultPath, target.id, path).catch(() => {
      /* snapshotting must never block a save */
    });
  }
  try {
    await tauriCommands.writeNote(path, serializeNote(target));
  } catch (error) {
    reportError("Failed to save frontmatter", error);
    revertFrontmatterWrite(noteId, before, applied, updates);
  }
}

/** True when the open note is a trash snapshot rather than a live file. */
function viewingDeletedNote(): boolean {
  const id = useNoteStore.getState().selectedNoteId;
  if (!id) return false;
  if (useNoteStore.getState().notes.some((note) => note.id === id)) return false;
  return useTrashStore.getState().items.some((item) => item.note.id === id);
}

export function MainPanel() {
  const { activeView, markdownMode, setMarkdownMode, toggleMarkdownMode, navigate } = useUIStore();
  const notes = useNoteStore((state) => state.notes);
  const vaults = useNoteStore((state) => state.vaults);
  const selectedNoteId = useNoteStore((state) => state.selectedNoteId);
  const removeNote = useNoteStore((state) => state.removeNote);
  const selectNote = useNoteStore((state) => state.selectNote);
  const addNote = useNoteStore((state) => state.addNote);
  const liveNote = useNoteStore((state) =>
    state.selectedNoteId ? state.notes.find((note) => note.id === state.selectedNoteId) : undefined,
  );
  const trashItems = useTrashStore((state) => state.items);
  const { settings } = useSettingsStore();
  const projects = useProjectStore((state) => state.projects);
  const deletedItem = liveNote
    ? undefined
    : trashItems.find((item) => item.note.id === selectedNoteId);
  const selectedNote = liveNote ?? deletedItem?.note;
  const viewingDeleted = deletedItem !== undefined;
  // Deleted and locked notes stay read-only. Find may open; Replace may not.
  const canReplace =
    selectedNote !== undefined && !viewingDeleted && !selectedNote.frontmatter.locked;
  const editorRef = useRef<NoteEditorHandle>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findExpanded, setFindExpanded] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const { job: pdfJob, start: startPdfExport, handleReady: handlePdfReady } = usePdfExport();
  // The note the stored markdown mode was chosen for. On the render that opens
  // another note the editor already shows the Default note view, so a switch
  // never looks like a toggle (which would carry the caret over and focus it).
  const [modeNoteId, setModeNoteId] = useState(selectedNoteId);
  const showMarkdown =
    modeNoteId === selectedNoteId ? markdownMode : settings.defaultNoteView === "markdown";
  const selectedVaultPath = selectedNote
    ? (vaults.find((v) => v.id === selectedNote.vaultId)?.path ?? null)
    : null;

  // Reset mode to default when switching notes
  useEffect(() => {
    setMarkdownMode(settings.defaultNoteView === "markdown");
    setModeNoteId(selectedNoteId);
    setFindOpen(false);
    setFindExpanded(false);
    setHistoryOpen(false);
  }, [selectedNoteId, settings.defaultNoteView, setMarkdownMode]);

  // Rich text ↔ markdown. The shared editor keeps edits, the caret and the
  // reading position across the switch itself, and the switch never saves.
  const handleToggleMarkdown = useCallback(() => {
    setModeNoteId(selectedNoteId);
    if (modeNoteId !== selectedNoteId) {
      setMarkdownMode(!showMarkdown);
      return;
    }
    toggleMarkdownMode();
  }, [modeNoteId, selectedNoteId, setMarkdownMode, showMarkdown, toggleMarkdownMode]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "f") {
        if (!selectedNote) return;
        e.preventDefault();
        setFindOpen((open) => {
          if (!open) {
            setFindExpanded(false);
            return true;
          }
          // A second Cmd/Ctrl+F reveals Replace. Skip that while the note
          // cannot be edited, so the bar stays find-only.
          if (canReplace) setFindExpanded(true);
          return true;
        });
      }
    }
    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [selectedNote, canReplace]);

  useEffect(() => {
    if (!canReplace) setFindExpanded(false);
  }, [canReplace]);

  useEffect(() => {
    const unlisteners: Array<() => void> = [];
    (async () => {
      unlisteners.push(
        await listen<number>("format-heading", (event) => {
          if (viewingDeletedNote()) return;
          const level = event.payload as 1 | 2 | 3 | 4 | 5 | 6;
          editorRef.current?.getEditor()?.chain().focus().setHeading({ level }).run();
        }),
      );
      unlisteners.push(
        await listen("format-paragraph", () => {
          if (viewingDeletedNote()) return;
          editorRef.current?.getEditor()?.chain().focus().setParagraph().run();
        }),
      );
      unlisteners.push(
        await listen("export-pdf", () => {
          const { selectedNoteId: id } = useNoteStore.getState();
          if (id && useUIStore.getState().activeView === "notes") startPdfExport(id);
        }),
      );
    })();
    return () => {
      for (const fn of unlisteners) fn();
    };
  }, [startPdfExport]);

  useEffect(() => bindNotePdfExport(startPdfExport), [startPdfExport]);

  async function handleSave(content: string) {
    if (!selectedNote || viewingDeleted) return;
    await saveNoteContent(selectedNote, content);
  }

  const openProject = selectedNote
    ? (projects.find(
        (project) =>
          project.mainPageId === selectedNote.id &&
          isProjectMember(selectedNote.filePath, project.rootPath),
      ) ?? null)
    : null;

  async function handleProjectMeta(project: Project, patch: ProjectMetaPatch) {
    const next = { ...project, ...patch };
    useProjectStore.getState().upsert(next);
    try {
      await tauriCommands.writeTextFile(next.metaPath, serializeProjectMeta(next));
    } catch (error) {
      reportError("Failed to save project", error);
    }
  }

  function handleFrontmatterChange(updates: Partial<NoteFrontmatter>): Promise<void> {
    if (!selectedNote || viewingDeleted) return Promise.resolve();
    const noteId = selectedNote.id;
    const before = useNoteStore.getState().notes.find((item) => item.id === noteId);
    if (!before) return Promise.resolve();
    if (before.frontmatter.locked && Object.keys(updates).some((key) => key !== "locked")) {
      return Promise.resolve();
    }
    const vaultPath = useNoteStore
      .getState()
      .vaults.find((vault) => vault.id === before.vaultId)?.path;
    if (useGitSyncStore.getState().isWriteBlocked(noteId, vaultPath ?? null)) {
      return Promise.resolve();
    }

    // A queued non-title save serializes whatever title is in the store when it
    // starts. Painting a title that rename will reject lets that save write the
    // rejected title, and the later rollback only fixes memory.
    if (typeof updates.title === "string" && Object.keys(updates).length === 1) {
      const blocked = occupiedRenamePath(before, updates.title);
      if (blocked) {
        reportError("Failed to rename note", new Error(`${blocked} already has a note`));
        return Promise.resolve();
      }
    }

    // Paint the control in this click. The disk write stays on the note's queue
    // and is bound to the path that exists now, so a later slug in the store
    // cannot create a second file.
    const applied = noteWithFrontmatter(before, updates);
    const enqueuedPath = before.filePath;
    useNoteStore.getState().updateNote(applied);

    return enqueueNoteWrite(noteId, () =>
      persistFrontmatterChange(noteId, updates, before, applied, enqueuedPath),
    );
  }

  async function handleArchiveToggle() {
    if (!selectedNote || viewingDeleted || selectedNote.frontmatter.locked) return;
    // Archive in place: only the flag changes. Id, path, content, tags, links,
    // history, and workflow fields stay as they are.
    await handleFrontmatterChange({ archived: !isArchived(selectedNote.frontmatter) });
  }

  async function handleRestoreDeleted() {
    if (!deletedItem) return;
    const occupied = occupiedNotePaths();
    const { held } = planTrashRestore([deletedItem], occupied);
    if (held.length > 0) {
      reportPathCollisions(held);
      return;
    }
    try {
      await tauriCommands.writeNote(deletedItem.note.filePath, serializeNote(deletedItem.note));
      useTrashStore.getState().removeFromTrash(deletedItem.note.id);
      addNote(deletedItem.note);
    } catch (e) {
      reportError("Failed to restore note", e);
    }
  }

  async function handlePermanentDelete() {
    if (!deletedItem) return;
    const confirmed = await confirm(
      `Permanently delete "${deletedItem.note.frontmatter.title || "Untitled"}"? This cannot be undone.`,
      { title: "Delete", kind: "warning" },
    );
    if (!confirmed) return;
    useTrashStore.getState().permanentlyDelete(deletedItem.note.id);
    selectNote(null);
  }

  async function handleDelete() {
    if (!selectedNote || viewingDeleted || selectedNote.frontmatter.locked) return;
    if (useGitSyncStore.getState().isBarrierActive(selectedVaultPath ?? "")) return;
    const confirmed = await confirm(
      `Move "${selectedNote.frontmatter.title || "Untitled"}" to Trash?`,
      { title: "Move to Trash", kind: "warning" },
    );
    if (!confirmed) return;
    useTrashStore.getState().addToTrash(selectedNote);
    selectNote(null);
    removeNote(selectedNote.id);
    try {
      await tauriCommands.deleteNote(selectedNote.filePath);
    } catch (e) {
      reportError("Failed to delete note", e);
    }
  }

  return (
    <div className="flex flex-1 flex-col overflow-hidden min-w-0">
      {activeView === "notes" &&
        (selectedNote ? (
          <div className="relative flex flex-1 flex-col overflow-y-auto">
            {viewingDeleted && (
              <div className="flex flex-wrap items-center gap-2 border-b border-base-300 px-12 py-2">
                <span className="badge badge-ghost badge-sm">Deleted</span>
                <span className="text-sm text-[var(--color-text-muted)]">
                  This note is in Trash.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void handleRestoreDeleted();
                  }}
                  className="btn btn-ghost btn-xs"
                >
                  Restore
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void handlePermanentDelete();
                  }}
                  className="btn btn-ghost btn-xs text-error hover:text-error"
                >
                  Delete
                </button>
              </div>
            )}
            <PropertyPanel
              frontmatter={selectedNote.frontmatter}
              content={selectedNote.content}
              filePath={selectedNote.filePath}
              onChange={handleFrontmatterChange}
              onDelete={
                viewingDeleted || selectedNote.frontmatter.locked ? undefined : handleDelete
              }
              onArchive={
                viewingDeleted || selectedNote.frontmatter.locked ? undefined : handleArchiveToggle
              }
              readOnly={viewingDeleted}
              markdownMode={showMarkdown}
              onToggleMarkdown={handleToggleMarkdown}
              onShowHistory={
                viewingDeleted || !selectedVaultPath ? undefined : () => setHistoryOpen(true)
              }
              onExportPdf={viewingDeleted ? undefined : () => startPdfExport(selectedNote.id)}
              exportingPdf={pdfJob !== null}
            />
            {openProject && (
              <ProjectOverview
                project={openProject}
                notes={notes}
                frontmatter={selectedNote.frontmatter}
                locked={viewingDeleted || selectedNote.frontmatter.locked}
                onChange={(patch) => {
                  void handleFrontmatterChange(patch);
                }}
                onMetaChange={(patch) => {
                  void handleProjectMeta(openProject, patch);
                }}
                onOpenView={(view) =>
                  navigate({
                    view,
                    selectedNoteId: selectedNote.id,
                    selectedGrouping: { type: "folder", id: openProject.rootPath },
                  })
                }
              />
            )}
            {historyOpen && selectedVaultPath && (
              <NoteHistoryModal
                note={selectedNote}
                vaultPath={selectedVaultPath}
                onClose={() => setHistoryOpen(false)}
                onRestore={handleSave}
              />
            )}
            <NoteEditor
              ref={editorRef}
              note={selectedNote}
              onSave={handleSave}
              locked={viewingDeleted || selectedNote.frontmatter.locked}
              mode={showMarkdown ? "source" : "rendered"}
              find={{
                open: findOpen,
                expanded: findExpanded,
                allowReplace: canReplace,
                onExpand: () => {
                  if (canReplace) setFindExpanded(true);
                },
                onClose: () => {
                  setFindOpen(false);
                  setFindExpanded(false);
                },
              }}
            />
            <BacklinksPanel note={selectedNote} />
          </div>
        ) : (
          <div className="flex h-full items-center justify-center text-[var(--color-text-muted)]">
            Select a note to start editing
          </div>
        ))}
      {activeView === "graph" && <GraphView />}
      {activeView === "eisenhower" && <EisenhowerView />}
      {activeView === "kanban" && <KanbanView />}
      {activeView === "dashboard" && <DashboardView />}
      {pdfJob && <NotePrintView key={pdfJob.path} note={pdfJob.note} onReady={handlePdfReady} />}
    </div>
  );
}
