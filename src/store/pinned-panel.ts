import { findTab } from "@jordanpapaleo/voltron-ui";
import { create } from "zustand";
import { helmLayout } from "./layout";
import { helmRightDock, NOTE_TOOL, noteTabId } from "./right-dock";

const KEY = "helm-pinned-panel";
/** Enough tabs to keep a few references open; older pins drop off the front. */
export const MAX_PINNED_NOTES = 12;
/** `activeId` when no pinned note is selected. Never a note id. */
export const NO_NOTE_TAB = "none";

interface PinnedPanelState {
  noteIds: string[];
  /** A pinned note id, or `NO_NOTE_TAB` when none is selected. */
  activeId: string;
  pin: (id: string) => void;
  unpin: (id: string) => void;
  select: (id: string) => void;
}

function validate(value: unknown): { noteIds: string[]; activeId: string } {
  const data = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const raw = Array.isArray(data.noteIds) ? data.noteIds : [];
  const noteIds: string[] = [];
  for (const id of raw) {
    if (typeof id !== "string" || !id || id === NO_NOTE_TAB || noteIds.includes(id)) continue;
    noteIds.push(id);
    if (noteIds.length >= MAX_PINNED_NOTES) break;
  }
  const activeId = typeof data.activeId === "string" && data.activeId ? data.activeId : NO_NOTE_TAB;
  return { noteIds, activeId };
}

function load(): { noteIds: string[]; activeId: string } {
  try {
    return validate(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return { noteIds: [], activeId: NO_NOTE_TAB };
  }
}

function persist(state: { noteIds: string[]; activeId: string }) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* The panel stays usable when storage is unavailable. */
  }
}

function commit(
  set: (partial: Pick<PinnedPanelState, "noteIds" | "activeId">) => void,
  next: { noteIds: string[]; activeId: string },
) {
  persist(next);
  set(next);
}

export const usePinnedPanelStore = create<PinnedPanelState>((set, get) => ({
  ...load(),
  pin: (id) => {
    if (!id || id === NO_NOTE_TAB) return;
    const current = get().noteIds;
    const noteIds = current.includes(id) ? current : [...current, id].slice(-MAX_PINNED_NOTES);
    commit(set, { noteIds, activeId: id });
  },
  unpin: (id) => {
    const current = get().noteIds;
    const index = current.indexOf(id);
    if (index < 0) return;
    const noteIds = current.filter((item) => item !== id);
    const activeId =
      get().activeId === id
        ? (noteIds[index] ?? noteIds[index - 1] ?? NO_NOTE_TAB)
        : get().activeId;
    commit(set, { noteIds, activeId });
  },
  select: (id) => {
    if (!id) return;
    commit(set, { noteIds: get().noteIds, activeId: id });
  },
}));

/** Open the right panel without closing it when it is already the user's choice. */
export function showRightPanel() {
  helmLayout.setOpen("right", true);
}

export function pinNoteToSide(id: string) {
  usePinnedPanelStore.getState().pin(id);
  if (!usePinnedPanelStore.getState().noteIds.includes(id)) return;
  // Bring its tab forward even when the note was already pinned.
  helmRightDock.activateTab(noteTabId(id));
  showRightPanel();
}

export function unpinNoteFromSide(id: string) {
  usePinnedPanelStore.getState().unpin(id);
}

// ── Pins ⇄ right-panel Note tabs ─────────────────────────────────────────────
// The pin store is the source of truth for pins (cap, order, Pin to side).

const noteTabIds = () =>
  Object.values(helmRightDock.getState().groups)
    .flatMap((g) => g.tabs)
    .filter((t) => t.tool === NOTE_TOOL)
    .map((t) => t.id);

let lastActivePin: string | null = null;

/** Pins → tabs: open a tab for each pin, close tabs of unpinned notes, focus a newly active pin. */
function syncFromPins() {
  const { noteIds, activeId } = usePinnedPanelStore.getState();
  const wanted = new Set(noteIds.map(noteTabId));
  for (const id of noteTabIds()) if (!wanted.has(id)) helmRightDock.closeTab(id);
  for (const noteId of noteIds) {
    if (!findTab(helmRightDock.getState(), (t) => t.id === noteTabId(noteId))) {
      helmRightDock.openTab({ id: noteTabId(noteId), tool: NOTE_TOOL, data: { noteId } });
    }
  }
  if (activeId !== lastActivePin && noteIds.includes(activeId)) {
    helmRightDock.activateTab(noteTabId(activeId));
  }
  lastActivePin = activeId;
}

/** Tabs → pins: closing a Note tab unpins its note. */
function syncToPins() {
  const open = new Set(noteTabIds());
  const { noteIds, unpin } = usePinnedPanelStore.getState();
  for (const noteId of noteIds) if (!open.has(noteTabId(noteId))) unpin(noteId);
}

let syncing = false;
const guarded = (fn: () => void) => () => {
  if (syncing) return;
  syncing = true;
  try {
    fn();
  } finally {
    syncing = false;
  }
};

usePinnedPanelStore.subscribe(guarded(syncFromPins));
helmRightDock.subscribe(guarded(syncToPins));
guarded(syncFromPins)();
