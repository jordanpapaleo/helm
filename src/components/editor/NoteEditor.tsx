import {
  MarkdownEditor,
  type MarkdownEditorHandle,
  type MarkdownFindOptions,
  type MarkdownMode,
} from "@jordanpapaleo/voltron-ui/markdown";
import { convertFileSrc } from "@tauri-apps/api/core";
import type { Editor } from "@tiptap/core";
import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
} from "react";
import { notifyEditorDraft, registerEditorDraft } from "../../lib/editor-draft";
import { decideEditorSync } from "../../lib/git-sync";
import { normalizeContent } from "../../lib/note-parser";
import { forgetScheduledPath, rememberNotePath } from "../../lib/note-write-path";
import { openExternalUrl } from "../../lib/open-external";
import { registerSaveFlusher, unregisterSaveFlusher } from "../../lib/pending-saves";
import { acknowledgeLocalBody, isLocalBodyEcho } from "../../lib/save-note";
import { tauriCommands } from "../../lib/tauri-commands";
import { useGitSyncStore } from "../../store/git-sync";
import { useNoteStore } from "../../store/notes";
import { useSettingsStore } from "../../store/settings";
import { reportError } from "../../store/toast";
import type { Note } from "../../types/note";
import { InlineTagExtension } from "./InlineTag";
import { useWikiLinkMenu, WikiLinkMenu } from "./WikiLinkMenu";

export interface NoteEditorHandle {
  focus: () => void;
  /** The TipTap editor in rich-text mode; null in markdown mode. */
  getEditor: () => Editor | null;
  /** The body as it stands in the editor, saved or not. */
  getMarkdown: () => string | null;
  /**
   * The caret as a surface-independent text offset — the number of characters a
   * reader sees before it (Voltron's `cursor-position`).
   */
  getCursorTextOffset: () => number | null;
  /** Move the caret to a text offset and focus the editor. Never throws. */
  setCursorTextOffset: (offset: number) => void;
  /** How far through the document the view is scrolled, 0…1. */
  getScrollFraction: () => number | null;
}

interface NoteEditorProps {
  note: Note;
  onSave: (content: string) => void | Promise<void>;
  locked?: boolean;
  /**
   * Rich text ("rendered", TipTap) or the raw markdown ("source"). Both are one
   * Voltron `MarkdownEditor`: switching keeps edits, the caret, and the reading
   * position, and never saves by itself.
   */
  mode?: MarkdownMode;
  /** The find bar; MainPanel owns ⌘F. */
  find?: MarkdownFindOptions | null;
}

/** Same face and size as the rest of the note text (Settings › Typography). */
const CONTENT_CLASS = "prose max-w-none w-full min-h-[300px] text-[var(--color-text)]";

/**
 * The main note body. Note logic stays here — saving, drafts, git-sync holds,
 * and the external-change reload — while the editing itself is Voltron's
 * `MarkdownEditor`. Its contract matters to everything below: `onChange` fires
 * only for user edits, `setMarkdown` reloads without one, and an untouched note
 * reads back byte for byte.
 */
export const NoteEditor = forwardRef<NoteEditorHandle, NoteEditorProps>(
  ({ note, onSave, locked = false, mode = "rendered", find = null }, ref) => {
    const { vaults } = useNoteStore();
    const { settings } = useSettingsStore();
    const wikiMenu = useWikiLinkMenu(note.id);
    const vaultPath = vaults.find((v) => v.id === note.vaultId)?.path ?? null;
    const editorRef = useRef<MarkdownEditorHandle | null>(null);

    // Refs prevent stale closures in callbacks the editor holds on to.
    const autoSaveRef = useRef(settings.autoSaveOnEdit);
    autoSaveRef.current = settings.autoSaveOnEdit;
    const modeRef = useRef(mode);
    modeRef.current = mode;
    const noteIdRef = useRef(note.id);
    noteIdRef.current = note.id;
    const vaultIdRef = useRef(note.vaultId);
    vaultIdRef.current = note.vaultId;
    const filePathRef = useRef(note.filePath);
    filePathRef.current = note.filePath;
    // The note whose body is currently loaded. Updated only when that body is
    // replaced, so leaving a note can still see the id render has already moved.
    const loadedNoteIdRef = useRef(note.id);
    // Tracks the last content we wrote to disk so we can distinguish our own
    // saves from external file changes (e.g. from Claude Code or MCP server).
    const lastSavedContentRef = useRef(note.content);
    const dirtyRef = useRef(false);
    // Bumped on every save attempt. Only the latest attempt may clear dirty:
    // an older write finishing later must not mark a newer edit as saved.
    const saveTokenRef = useRef(0);
    const vaultPathRef = useRef(vaultPath);
    vaultPathRef.current = vaultPath;

    // One editor per note (keyed by id): a switch never looks like a mode
    // toggle, so it carries no caret over. Its `value` is only the body it
    // opens with; every later load goes through `setMarkdown`, so this
    // component alone decides when the editor adopts a file (git-sync holds,
    // local save echoes, drafts).
    const mountRef = useRef({ id: note.id, body: note.content });
    if (mountRef.current.id !== note.id) mountRef.current = { id: note.id, body: note.content };
    // The last text of an editor that has gone away (a note switch remounts
    // it). Leaving a note, or unmounting, can still keep its draft.
    const bodyRef = useRef(note.content);
    // Capture the body while the outgoing editor can still serialize it.
    const attachEditor = useCallback((handle: MarkdownEditorHandle | null) => {
      if (!handle && editorRef.current) bodyRef.current = editorRef.current.getMarkdown();
      editorRef.current = handle;
    }, []);

    const extensions = useMemo(
      // Decorations and a suggestion menu only — no nodes, marks, or markdown
      // specs, so they cannot change the text of a parsed note.
      () => [InlineTagExtension, wikiMenu.extension],
      [wikiMenu.extension],
    );

    const current = useCallback(() => editorRef.current, []);
    // The body as it stands in the editor. Serialized on demand (cached until
    // the next keystroke), never per keystroke.
    const editorMarkdown = useCallback(
      () => editorRef.current?.getMarkdown() ?? bodyRef.current,
      [],
    );

    /** Load a body into the editor. A load is never an edit and never saves. */
    const load = useCallback((markdown: string) => {
      bodyRef.current = markdown;
      const handle = editorRef.current;
      if (!handle || handle.getMarkdown() === markdown) return;
      handle.setMarkdown(markdown);
    }, []);

    useEffect(() => {
      return registerEditorDraft(note.id, () => editorMarkdown());
    }, [note.id, editorMarkdown]);

    useImperativeHandle(
      ref,
      () => ({
        focus: () => current()?.focus(),
        getEditor: () => current()?.editor ?? null,
        getMarkdown: () => current()?.getMarkdown() ?? null,
        getCursorTextOffset: () => current()?.getCursorTextOffset() ?? null,
        setCursorTextOffset: (offset: number) => current()?.setCursorTextOffset(offset),
        getScrollFraction: () => current()?.getScrollFraction() ?? null,
      }),
      [current],
    );

    const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // Reset the editor when switching to a different note.
    // A sync hold does not survive this reload: the keystrokes are kept as a
    // draft and shown again, and later saves are allowed.
    // biome-ignore lint/correctness/useExhaustiveDependencies: runs on a note switch only; note.content is read at that moment
    useEffect(() => {
      if (!editorRef.current) return;
      const previous = loadedNoteIdRef.current;
      if (previous !== note.id) {
        forgetScheduledPath(previous);
        const store = useGitSyncStore.getState();
        if (
          store.isHeld(previous) ||
          store.heldDraft(previous) ||
          store.isWriteBlocked(previous, vaultPathRef.current)
        ) {
          if (dirtyRef.current || store.isHeld(previous)) {
            // The previous note's editor is gone; bodyRef caught its text.
            store.preserveHeldDraft(previous, bodyRef.current);
          }
          store.releaseNote(previous);
        }
      }
      loadedNoteIdRef.current = note.id;
      const store = useGitSyncStore.getState();
      const draft = store.heldDraft(note.id);
      if (draft && normalizeContent(draft) !== normalizeContent(note.content)) {
        load(draft);
        notifyEditorDraft(note.id);
        lastSavedContentRef.current = note.content;
        dirtyRef.current = true;
        store.releaseNote(note.id);
        return;
      }
      load(note.content);
      notifyEditorDraft(note.id);
      lastSavedContentRef.current = note.content;
      dirtyRef.current = false;
      store.releaseNote(note.id);
      store.clearHeldDraft(note.id);
    }, [note.id]);

    useEffect(() => {
      return () => {
        const id = loadedNoteIdRef.current;
        const store = useGitSyncStore.getState();
        if (!store.isHeld(id)) return;
        store.preserveHeldDraft(id, bodyRef.current);
        store.releaseNote(id);
      };
    }, []);

    // Reload the editor when the file is updated externally (e.g. by Claude Code
    // or MCP). Our own saves are told apart through lastSavedContentRef and the
    // local-body echo registry; gray-matter's leading "\n" is ignored throughout.
    useEffect(() => {
      if (!editorRef.current) return;
      // An earlier local save can land while a newer edit is outstanding.
      // That body is ours: keep the editor and do not hold the note.
      if (isLocalBodyEcho(note.id, note.content)) {
        const incoming = note.content;
        const noteId = note.id;
        queueMicrotask(() => acknowledgeLocalBody(noteId, incoming));
        if (useGitSyncStore.getState().isHeld(note.id)) {
          useGitSyncStore.getState().releaseNote(note.id);
          useGitSyncStore.getState().clearHeldDraft(note.id);
        }
        if (normalizeContent(editorMarkdown()) !== normalizeContent(note.content)) {
          // Newer keystrokes in this editor stay. A clean editor is just behind
          // a save from the pinned pane: show that body so the next keystroke
          // here does not wipe it.
          if (dirtyRef.current) return;
          load(note.content);
          notifyEditorDraft(note.id);
        }
        lastSavedContentRef.current = note.content;
        dirtyRef.current = false;
        return;
      }
      const decision = decideEditorSync({
        dirtySinceFlush: dirtyRef.current,
        flushedContent: lastSavedContentRef.current,
        incomingContent: note.content,
      });
      if (decision === "keep-editor") return;
      // Cancel any pending auto-save so it doesn't overwrite the external change.
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
      }
      if (decision === "hold") {
        // The file on disk is the synced version. Leave the newer keystrokes
        // in the editor and block writes until the note is reloaded.
        useGitSyncStore.getState().preserveHeldDraft(note.id, editorMarkdown());
        useGitSyncStore.getState().holdNote(note.id);
        return;
      }
      useGitSyncStore.getState().releaseNote(note.id);
      dirtyRef.current = false;
      load(note.content);
      notifyEditorDraft(note.id);
      lastSavedContentRef.current = note.content;
    }, [note.content, note.id, editorMarkdown, load]);

    const triggerSave = useCallback(() => {
      const handle = editorRef.current;
      if (!handle) return;
      const md = handle.getMarkdown();
      const noteId = note.id;
      const token = ++saveTokenRef.current;
      const vaultPath =
        useNoteStore.getState().vaults.find((vault) => vault.id === note.vaultId)?.path ?? null;
      if (useGitSyncStore.getState().isWriteBlocked(noteId, vaultPath)) {
        dirtyRef.current = true;
        useGitSyncStore.getState().preserveHeldDraft(noteId, md);
        return;
      }
      // Remember this markdown before the write so a successful store update
      // is not treated as an external change. The note stays dirty until that
      // write has landed; clearing it here dropped the edit when writeNote failed.
      lastSavedContentRef.current = md;
      useGitSyncStore.getState().clearHeldDraft(noteId);
      useGitSyncStore.getState().releaseNote(noteId);

      const settle = () => {
        if (token !== saveTokenRef.current || loadedNoteIdRef.current !== noteId) return;
        if (!editorRef.current) return;
        const latest = useNoteStore.getState().notes.find((item) => item.id === noteId);
        const landed =
          latest !== undefined && normalizeContent(latest.content) === normalizeContent(md);
        const editorMovedOn = normalizeContent(editorMarkdown()) !== normalizeContent(md);
        if (!landed || editorMovedOn) {
          dirtyRef.current = true;
          // A failed write must not keep the unsaved markdown as the last
          // flush, or the next file echo holds the note and blocks the retry.
          if (!landed && lastSavedContentRef.current === md) {
            lastSavedContentRef.current = latest?.content ?? lastSavedContentRef.current;
          }
          return;
        }
        dirtyRef.current = false;
      };

      let pending: Promise<unknown>;
      try {
        pending = Promise.resolve(onSave(md));
      } catch {
        settle();
        return;
      }
      return pending.then(settle, settle);
    }, [note.id, note.vaultId, onSave, editorMarkdown]);
    const triggerSaveRef = useRef(triggerSave);
    triggerSaveRef.current = triggerSave;
    const onSaveRef = useRef(onSave);
    onSaveRef.current = onSave;
    const lockedRef = useRef(locked);
    lockedRef.current = locked;
    /** The note a debounced save was scheduled for, and that render's save function. */
    const scheduledRef = useRef<{
      noteId: string;
      vaultId: string;
      save: NoteEditorProps["onSave"];
    } | null>(null);

    // Every user edit, in either mode. Auto-save 1 s after typing stops: always
    // in markdown mode, and in rich text when "Auto-save on edit" is on.
    const handleEdit = useCallback(() => {
      dirtyRef.current = true;
      notifyEditorDraft(noteIdRef.current);
      if (modeRef.current === "rendered" && !autoSaveRef.current) return;
      if (saveTimeoutRef.current === null) {
        const path =
          useNoteStore.getState().notes.find((item) => item.id === noteIdRef.current)?.filePath ??
          filePathRef.current;
        rememberNotePath(noteIdRef.current, path);
      }
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
      scheduledRef.current = {
        noteId: noteIdRef.current,
        vaultId: vaultIdRef.current,
        save: onSaveRef.current,
      };
      saveTimeoutRef.current = setTimeout(() => {
        saveTimeoutRef.current = null;
        scheduledRef.current = null;
        triggerSaveRef.current();
      }, 1000);
    }, []);

    // A pending debounce belongs to the note it was typed into. Moving to
    // another note (or unmounting) with focus still in the editor — so no blur
    // saved it — writes it now: that note's text (bodyRef caught it from the
    // outgoing editor) through that note's save, never the next note's.
    useEffect(() => {
      const id = note.id;
      return () => {
        if (!saveTimeoutRef.current) return;
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
        const pending = scheduledRef.current;
        scheduledRef.current = null;
        if (!pending || pending.noteId !== id) {
          forgetScheduledPath(id);
          return;
        }
        const markdown = bodyRef.current;
        const vaultPath =
          useNoteStore.getState().vaults.find((vault) => vault.id === pending.vaultId)?.path ??
          null;
        if (useGitSyncStore.getState().isWriteBlocked(id, vaultPath)) {
          useGitSyncStore.getState().preserveHeldDraft(id, markdown);
          return;
        }
        void Promise.resolve()
          .then(() => pending.save(markdown))
          .catch((e) => reportError("Failed to save note", e));
      };
    }, [note.id]);

    // Flush edits still inside the debounce window if the window closes.
    const flusherId = useId();
    useEffect(() => {
      registerSaveFlusher(flusherId, {
        // Dirty counts too: with "Auto-save on edit" off nothing is scheduled,
        // and closing the window must still write the edit.
        isPending: () =>
          saveTimeoutRef.current !== null || (dirtyRef.current && !lockedRef.current),
        flush: () => {
          if (saveTimeoutRef.current) {
            clearTimeout(saveTimeoutRef.current);
            saveTimeoutRef.current = null;
            scheduledRef.current = null;
          }
          return triggerSave();
        },
      });
      return () => unregisterSaveFlusher(flusherId);
    }, [flusherId, triggerSave]);

    const handleBlur = useCallback(() => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
        scheduledRef.current = null;
      }
      triggerSave();
    }, [triggerSave]);

    // Image paste saves to <vault>/assets/ (main editor only). Errors toast.
    const handlePasteImage = useCallback(async (file: File) => {
      const vault = vaultPathRef.current;
      if (!vault) return null;
      const ext = file.type.split("/")[1]?.replace("jpeg", "jpg") ?? "png";
      const filename = `${Date.now()}.${ext}`;
      try {
        const data = Array.from(new Uint8Array(await file.arrayBuffer()));
        const absPath = await tauriCommands.writeAsset(vault, filename, data);
        return { src: convertFileSrc(absPath), alt: filename };
      } catch (e) {
        reportError("Failed to save image", e);
        return null;
      }
    }, []);

    return (
      <MarkdownEditor
        key={mountRef.current.id}
        ref={attachEditor}
        value={mountRef.current.body}
        onEdit={handleEdit}
        onOpenLink={openExternalUrl}
        mode={mode}
        extensions={extensions}
        readOnly={locked}
        placeholder="Start writing…"
        onPasteImage={vaultPath ? handlePasteImage : undefined}
        onBlur={locked ? undefined : handleBlur}
        find={find}
        label="Note body"
        className={`helm-note-editor min-h-0 flex-1 ${locked ? "opacity-75 cursor-not-allowed select-none" : ""}`}
        contentClassName={CONTENT_CLASS}
        slots={{ overlay: <WikiLinkMenu popup={wikiMenu.popup} setPopup={wikiMenu.setPopup} /> }}
      />
    );
  },
);
