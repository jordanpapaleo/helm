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

const MAX_HISTORY = 100;

function entriesAreEqual(a: NavEntry, b: NavEntry): boolean {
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

  navHistory: NavEntry[];
  navIndex: number;
  navigate: (entry: NavEntry) => void;
  /**
   * Show a note in the editor, as clicking it in the note list does. Keeps the
   * current grouping unless one is given.
   */
  openNote: (noteId: string, grouping?: Grouping) => void;
  goBack: () => void;
  goForward: () => void;
}

const initialEntry: NavEntry = {
  view: "dashboard",
  selectedNoteId: null,
  selectedGrouping: { type: "all", id: null },
};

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

  navHistory: [initialEntry],
  navIndex: 0,

  navigate: (entry) => {
    const { navHistory, navIndex } = get();
    const current = navHistory[navIndex];

    // Skip duplicate pushes — just apply the state change and return
    if (current && entriesAreEqual(current, entry)) {
      set({
        activeView: entry.view,
        selectedGrouping: entry.selectedGrouping,
      });
      useNoteStore.getState().selectNote(entry.selectedNoteId);
      return;
    }

    // Slice off forward history, push new entry, cap at max
    const trimmed = navHistory.slice(0, navIndex + 1);
    trimmed.push(entry);
    const capped = trimmed.length > MAX_HISTORY ? trimmed.slice(-MAX_HISTORY) : trimmed;

    set({
      activeView: entry.view,
      selectedGrouping: entry.selectedGrouping,
      navHistory: capped,
      navIndex: capped.length - 1,
    });
    useNoteStore.getState().selectNote(entry.selectedNoteId);
  },

  openNote: (noteId, grouping = get().selectedGrouping) =>
    get().navigate({ view: "notes", selectedNoteId: noteId, selectedGrouping: grouping }),

  goBack: () => {
    const { navHistory, navIndex } = get();
    if (navIndex <= 0) return;
    const newIndex = navIndex - 1;
    const entry = navHistory[newIndex];
    set({
      navIndex: newIndex,
      activeView: entry.view,
      selectedGrouping: entry.selectedGrouping,
    });
    useNoteStore.getState().selectNote(entry.selectedNoteId);
  },

  goForward: () => {
    const { navHistory, navIndex } = get();
    if (navIndex >= navHistory.length - 1) return;
    const newIndex = navIndex + 1;
    const entry = navHistory[newIndex];
    set({
      navIndex: newIndex,
      activeView: entry.view,
      selectedGrouping: entry.selectedGrouping,
    });
    useNoteStore.getState().selectNote(entry.selectedNoteId);
  },
}));
