import { MarkdownEditor, type MarkdownEditorHandle } from "@jordanpapaleo/voltron-ui/markdown";
import {
  type FocusEvent as ReactFocusEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import { readEditorDraft, subscribeEditorDrafts } from "../../lib/editor-draft";
import { decideEditorSync } from "../../lib/git-sync";
import { wikiLinkTargetId } from "../../lib/note-links";
import { normalizeContent } from "../../lib/note-parser";
import { forgetScheduledPath, rememberNotePath } from "../../lib/note-write-path";
import { openExternalUrl } from "../../lib/open-external";
import { registerSaveFlusher, unregisterSaveFlusher } from "../../lib/pending-saves";
import { acknowledgeLocalBody, isLocalBodyEcho, saveNoteContent } from "../../lib/save-note";
import { useGitSyncStore } from "../../store/git-sync";
import { useNoteStore } from "../../store/notes";
import { useSettingsStore } from "../../store/settings";
import { useUIStore } from "../../store/ui";
import type { Note } from "../../types/note";
import { InlineTagExtension } from "../editor/InlineTag";
import { useWikiLinkMenu, WikiLinkMenu } from "../editor/WikiLinkMenu";

function useLiveDraft(noteId: string): string | undefined {
  return useSyncExternalStore(
    subscribeEditorDrafts,
    () => readEditorDraft(noteId),
    () => readEditorDraft(noteId),
  );
}

/**
 * A click on a painted `[[Title]]` opens that note in the main editor.
 * Dragging a selection across the link is not a click. An unknown title
 * leaves the main note alone. Locked panes still open the link.
 */
function handleWikiLinkClick(event: MouseEvent) {
  const selection = window.getSelection();
  if (selection && !selection.isCollapsed) return;
  const target = event.target;
  const element =
    target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
  if (!element) return;
  // Only a link painted inside the editor text (not, say, in the title).
  const link = element.closest(".ProseMirror .wikilink-ref");
  const root = event.currentTarget;
  if (!link || !(root instanceof Node) || !root.contains(link)) return;
  const match = /^\[\[([^\]]+)\]\]$/.exec(link.textContent ?? "");
  const title = match?.[1];
  if (!title) return;
  const id = wikiLinkTargetId(useNoteStore.getState().notes, title);
  if (!id) return;
  useUIStore.getState().openNote(id);
}

/**
 * Editable body for one pinned note.
 *
 * Keyboard shortcuts match the main editor. Typing [[ opens the same note-link
 * dropdown. Clicking a finished [[Title]] sets the main note to that note and
 * does not open the dropdown. The property row, toolbar, and status line stay
 * on the main note. This pane does not register a draft reader: when the same
 * note is open in the main editor, that reader is the main editor's, and
 * replacing it would hide those unsaved keystrokes.
 */
function PinnedNoteBody({
  note,
  live,
  held,
  saved,
}: {
  note: Note;
  live: string | undefined;
  held: string | undefined;
  saved: string;
}) {
  const title = note.frontmatter.title || "Untitled";
  const locked = note.frontmatter.locked === true;
  const initialTextRef = useRef(live ?? held ?? saved);
  const appliedRef = useRef(initialTextRef.current);
  const lastSavedRef = useRef(saved);
  const editingRef = useRef(false);
  const heldByUs = useRef(false);
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noteIdRef = useRef(note.id);
  noteIdRef.current = note.id;
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const autoSaveRef = useRef(true);
  autoSaveRef.current = useSettingsStore((state) => state.settings.autoSaveOnEdit);
  const wikiMenu = useWikiLinkMenu(note.id);

  // Decorations and the note-link menu only: no nodes, marks or markdown specs.
  const extensions = useRef([InlineTagExtension, wikiMenu.extension]).current;

  // The shared Voltron editor. Loads go through setMarkdown and never count as
  // edits; the text is serialized only when a save or the sync check asks.
  const editorRef = useRef<MarkdownEditorHandle | null>(null);
  const paneRef = useRef<HTMLElement>(null);
  // The last text of the editor once it is gone, so unmounting can keep a draft.
  const lastBodyRef = useRef(initialTextRef.current);
  const attachEditor = useCallback((handle: MarkdownEditorHandle | null) => {
    if (!handle && editorRef.current) lastBodyRef.current = editorRef.current.getMarkdown();
    editorRef.current = handle;
  }, []);
  const editorMarkdown = useCallback(
    () => editorRef.current?.getMarkdown() ?? lastBodyRef.current,
    [],
  );

  const triggerSave = useCallback(() => {
    const currentEditor = editorRef.current;
    if (!currentEditor || lockedRef.current) return;
    const id = noteIdRef.current;
    const markdown = currentEditor.getMarkdown();
    const current = useNoteStore.getState().notes.find((item) => item.id === id);
    if (!current) return;
    if (normalizeContent(markdown) === normalizeContent(current.content)) {
      const liveNow = readEditorDraft(id);
      const heldNow = useGitSyncStore.getState().heldDraft(id);
      const next = liveNow ?? heldNow ?? current.content;
      if (normalizeContent(next) === normalizeContent(markdown)) editingRef.current = false;
      return;
    }
    const vaultPath =
      useNoteStore.getState().vaults.find((vault) => vault.id === current.vaultId)?.path ?? null;
    const blocked = useGitSyncStore.getState().isWriteBlocked(id, vaultPath);
    const previousSaved = lastSavedRef.current;
    if (!blocked) {
      // Set before the store update so the echo of our own save is not treated
      // as an external rewrite that should replace the caret.
      lastSavedRef.current = markdown;
    }
    return saveNoteContent(current, markdown).then((outcome) => {
      if (outcome === "saved") {
        // Drop the held draft only after the write lands. Clearing it earlier
        // lets the pane treat the still-old file as an external change and
        // put the draft back. A failed write must keep it so the next save retries.
        const store = useGitSyncStore.getState();
        store.clearHeldDraft(id);
        store.releaseNote(id);
        heldByUs.current = false;
      } else if (outcome === "failed" && lastSavedRef.current === markdown) {
        lastSavedRef.current = previousSaved;
        editingRef.current = true;
      }
      return outcome;
    });
  }, []);

  // The editor reads its label once; keep it current when the title changes.
  useLayoutEffect(() => {
    editorRef.current?.editor?.view.dom.setAttribute("aria-label", `${title} content`);
  }, [title]);

  useEffect(() => {
    // On the pane, not the editor's DOM: the listener must survive the editor
    // being recreated (StrictMode, a remount) under a pane that stays.
    const pane = paneRef.current;
    if (!pane) return;
    pane.addEventListener("click", handleWikiLinkClick);
    return () => pane.removeEventListener("click", handleWikiLinkClick);
  }, []);

  useEffect(() => {
    const handle = editorRef.current;
    if (!handle) return;
    const markdown = handle.getMarkdown();
    if (isLocalBodyEcho(note.id, saved)) {
      const incoming = saved;
      const noteId = note.id;
      queueMicrotask(() => acknowledgeLocalBody(noteId, incoming));
      if (heldByUs.current || useGitSyncStore.getState().isHeld(note.id)) {
        useGitSyncStore.getState().releaseNote(note.id);
        useGitSyncStore.getState().clearHeldDraft(note.id);
        heldByUs.current = false;
      }
      if (normalizeContent(markdown) !== normalizeContent(saved)) return;
      lastSavedRef.current = saved;
      editingRef.current = false;
      return;
    }
    const fileMoved = normalizeContent(saved) !== normalizeContent(lastSavedRef.current);

    if (fileMoved) {
      const decision = decideEditorSync({
        dirtySinceFlush: editingRef.current,
        flushedContent: lastSavedRef.current,
        incomingContent: saved,
      });
      if (decision === "hold") {
        const store = useGitSyncStore.getState();
        store.preserveHeldDraft(note.id, markdown);
        store.holdNote(note.id);
        heldByUs.current = true;
        return;
      }
      if (decision === "adopt-incoming") {
        const next = live ?? held ?? saved;
        if (normalizeContent(markdown) !== normalizeContent(next)) handle.setMarkdown(next);
        appliedRef.current = next;
        lastSavedRef.current = saved;
        editingRef.current = false;
        if (heldByUs.current) {
          useGitSyncStore.getState().releaseNote(note.id);
          heldByUs.current = false;
        }
        return;
      }
      lastSavedRef.current = saved;
      if (live === undefined || normalizeContent(live) === normalizeContent(markdown)) {
        editingRef.current = false;
      }
      appliedRef.current = live ?? held ?? saved;
      return;
    }

    if (editingRef.current) {
      const caughtUp = live === undefined || normalizeContent(live) === normalizeContent(markdown);
      const heldBehind =
        held !== undefined && normalizeContent(held) !== normalizeContent(markdown);
      if (caughtUp && !heldBehind) editingRef.current = false;
      return;
    }

    const next = live ?? held ?? saved;
    if (appliedRef.current === next) return;
    if (normalizeContent(markdown) === normalizeContent(next)) {
      appliedRef.current = next;
      return;
    }
    handle.setMarkdown(next);
    appliedRef.current = next;
  }, [live, held, saved, note.id]);

  // A user edit (loads never count). The text is read when the save runs.
  const handleEdit = useCallback(() => {
    editingRef.current = true;
    if (lockedRef.current || !autoSaveRef.current) return;
    if (saveTimeoutRef.current === null) {
      const id = noteIdRef.current;
      const path = useNoteStore.getState().notes.find((item) => item.id === id)?.filePath;
      if (path) rememberNotePath(id, path);
    }
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = setTimeout(() => {
      saveTimeoutRef.current = null;
      void triggerSave();
    }, 1000);
  }, [triggerSave]);

  useEffect(() => {
    return () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
        // The keystroke never flushed, so the path captured for it is stale.
        forgetScheduledPath(noteIdRef.current);
      }
      if (!heldByUs.current) return;
      const id = noteIdRef.current;
      useGitSyncStore.getState().preserveHeldDraft(id, editorMarkdown());
      useGitSyncStore.getState().releaseNote(id);
      heldByUs.current = false;
    };
  }, [editorMarkdown]);

  const flusherId = useId();
  useEffect(() => {
    registerSaveFlusher(flusherId, {
      // Editing counts too: with "Auto-save on edit" off nothing is scheduled,
      // and closing the window must still write the edit.
      isPending: () =>
        saveTimeoutRef.current !== null || (editingRef.current && !lockedRef.current),
      flush: async () => {
        if (saveTimeoutRef.current) {
          clearTimeout(saveTimeoutRef.current);
          saveTimeoutRef.current = null;
        }
        await triggerSave();
      },
    });
    return () => unregisterSaveFlusher(flusherId);
  }, [flusherId, triggerSave]);

  const handleBlur = useCallback(
    (event: ReactFocusEvent<HTMLElement>) => {
      const next = event.relatedTarget;
      if (next instanceof Node && event.currentTarget.contains(next)) return;
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
      }
      triggerSave();
    },
    [triggerSave],
  );

  return (
    <article
      ref={paneRef}
      aria-label={`Pinned note ${title}`}
      className="flex min-h-0 flex-1 flex-col"
      onBlur={locked ? undefined : handleBlur}
    >
      <MarkdownEditor
        ref={attachEditor}
        value={initialTextRef.current}
        mode="rendered"
        onEdit={handleEdit}
        onOpenLink={openExternalUrl}
        extensions={extensions}
        readOnly={locked}
        placeholder="Start writing…"
        label={`${title} content`}
        className="helm-pinned-editor"
        contentClassName="prose max-w-none w-full min-h-16 text-[var(--color-text)]"
        slots={{
          before: (
            <h2 className="mb-3 break-words px-4 pt-3 text-lg font-semibold text-[var(--color-text)]">
              {title}
            </h2>
          ),
          overlay: <WikiLinkMenu popup={wikiMenu.popup} setPopup={wikiMenu.setPopup} />,
        }}
      />
    </article>
  );
}

/** One pinned note. It follows that note, not the editor selection. */
export function PinnedNoteView({ noteId }: { noteId: string }) {
  const note = useNoteStore((state) => state.notes.find((item) => item.id === noteId));
  const live = useLiveDraft(noteId);
  const held = useGitSyncStore((state) => state.heldDrafts[noteId]);
  const saved = note?.content ?? "";
  if (!note) return null;
  return <PinnedNoteBody key={note.id} note={note} live={live} held={held} saved={saved} />;
}
