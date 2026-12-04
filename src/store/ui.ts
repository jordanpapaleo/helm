import { createHistory } from "@jordanpapaleo/voltron-ui";
import { create } from "zustand";
import { useNoteStore } from "./notes";

export type View = "notes" | "dashboard" | "eisenhower" | "kanban" | "graph";
export type GroupingType = "all" | "folder" | "tag" | "trash" | "archive";

export interface Grouping {
  type: GroupingType;
  id: string | null; // folder path for "folder", null for "all"
}

export interface NavEntry {
  view: View;
  selectedNoteId: string | null;
  selectedGrouping: Grouping;
}

export function entriesAreEqual(a: NavEntry, b: NavEntry): boolean {
  return (
    a.view === b.view &&
    a.selectedNoteId === b.selectedNoteId &&
    a.selectedGrouping.type === b.selectedGrouping.type &&
    a.selectedGrouping.id === b.selectedGrouping.id
  );
}

interface UIStore {
  activeView: View;
  setView: (view: View) => void;
  selectedGrouping: Grouping;
  setSelectedGrouping: (grouping: Grouping) => void;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  /** Section the Settings window opens on (a SettingsDialog section id). */
  settingsSection: string | null;
  /** Open Settings, optionally on a given section (e.g. "models"). */
  openSettings: (section?: string) => void;
  markdownMode: boolean;
  toggleMarkdownMode: () => void;
  setMarkdownMode: (v: boolean) => void;
  /** File ▸ New Note opens the shared Blank/template menu. */
  newNoteMenuOpen: boolean;
  openNewNoteMenu: () => void;
  closeNewNoteMenu: () => void;
  /** ⌘P note palette. */
  quickOpenOpen: boolean;
  setQuickOpenOpen: (open: boolean) => void;

  navigate: (entry: NavEntry) => void;
  /**
   * Show a note in the editor, as clicking it in the note list does. Keeps the
   * current grouping unless one is given.
   */
  openNote: (noteId: string, grouping?: Grouping) => void;
}

const initialEntry: NavEntry = {
  view: "dashboard",
  selectedNoteId: null,
  selectedGrouping: { type: "all", id: null },
};

/**
 * Back/Forward history (Voltron `createHistory`). The toolbar buttons and the
 * keyboard/mouse shortcuts call `nav.back()`/`nav.forward()` directly; the
 * subscriber below applies whichever entry becomes current.
 */
export const nav = createHistory<NavEntry>({
  initial: initialEntry,
  same: entriesAreEqual,
  max: 100,
});

/** Show an entry: view, grouping, and note. A note deleted since is not selected. */
function applyEntry(entry: NavEntry, checkNote = false) {
  const noteStore = useNoteStore.getState();
  const id = entry.selectedNoteId;
  const missing = checkNote && id !== null && !noteStore.notes.some((n) => n.id === id);
  useUIStore.setState({ activeView: entry.view, selectedGrouping: entry.selectedGrouping });
  noteStore.selectNote(missing ? null : id);
}

let pushing = false;

export const useUIStore = create<UIStore>((set, get) => ({
  activeView: "dashboard",
  setView: (view) => set({ activeView: view }),
  selectedGrouping: { type: "all", id: null },
  setSelectedGrouping: (grouping) => set({ selectedGrouping: grouping }),
  settingsOpen: false,
  setSettingsOpen: (settingsOpen) => set({ settingsOpen, settingsSection: null }),
  settingsSection: null,
  openSettings: (section) => set({ settingsOpen: true, settingsSection: section ?? null }),
  markdownMode: false,
  toggleMarkdownMode: () => set((s) => ({ markdownMode: !s.markdownMode })),
  setMarkdownMode: (markdownMode) => set({ markdownMode }),
  newNoteMenuOpen: false,
  openNewNoteMenu: () => set({ newNoteMenuOpen: true }),
  closeNewNoteMenu: () => set({ newNoteMenuOpen: false }),
  quickOpenOpen: false,
  setQuickOpenOpen: (quickOpenOpen) => set({ quickOpenOpen }),

  navigate: (entry) => {
    // A same-entry push adds no step, but still applies the state, as clicking
    // the current place always has.
    pushing = true;
    try {
      nav.push(entry);
    } finally {
      pushing = false;
    }
    applyEntry(entry);
  },

  openNote: (noteId, grouping = get().selectedGrouping) =>
    get().navigate({ view: "notes", selectedNoteId: noteId, selectedGrouping: grouping }),
}));

// Back/forward/reset reach here from the toolbar and shortcuts. Back and forward
// may land on a note deleted since, so check it exists; `navigate` applies its
// own (possibly just-created) entry unchecked.
nav.subscribe(() => {
  if (!pushing) applyEntry(nav.getState().current, true);
});
