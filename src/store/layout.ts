// Panel layout. Side panels (open/width) are shared Voltron state; the note
// list's width (Notes view, inside the main area) is Helm's own.
import {
  type Bounds,
  clampWidth,
  createPaneLayout,
  createPanelLayout,
  singlePane,
} from "@jordanpapaleo/voltron-ui";
import { create } from "zustand";

export const NAV_BOUNDS: Bounds = { min: 180, max: Number.POSITIVE_INFINITY, initial: 220 };
export const RIGHT_BOUNDS: Bounds = { min: 240, max: Number.POSITIVE_INFINITY, initial: 320 };
export const NOTE_LIST_BOUNDS: Bounds = { min: 200, max: 480, initial: 260 };

const NOTE_LIST_KEY = "helm.noteListWidth";

/** The pre-Voltron `helm-layout` save: `{ leftOpen, rightOpen, widths: { navigation, notes, right } }`. */
function readOldLayout(): {
  leftOpen?: unknown;
  rightOpen?: unknown;
  widths?: Record<string, unknown>;
} | null {
  try {
    const old = JSON.parse(localStorage.getItem("helm-layout") ?? "null");
    return old && typeof old === "object" ? old : null;
  } catch {
    return null;
  }
}

export function createHelmLayout() {
  return createPanelLayout({
    storageKey: "helm.panels",
    left: { bounds: NAV_BOUNDS },
    right: { bounds: RIGHT_BOUNDS, open: false },
    migrate: () => {
      const old = readOldLayout();
      if (!old) return null;
      return {
        left: { open: old.leftOpen, width: old.widths?.navigation },
        right: { open: old.rightOpen, width: old.widths?.right },
      };
    },
  });
}

export const helmLayout = createHelmLayout();

interface NoteListWidthStore {
  width: number;
  resize: (width: number) => void;
}

function loadNoteListWidth(): number {
  try {
    const saved = localStorage.getItem(NOTE_LIST_KEY);
    if (saved !== null) return clampWidth(JSON.parse(saved), NOTE_LIST_BOUNDS);
  } catch {
    return NOTE_LIST_BOUNDS.initial;
  }
  return clampWidth(readOldLayout()?.widths?.notes, NOTE_LIST_BOUNDS);
}

export function createNoteListWidthStore() {
  return create<NoteListWidthStore>((set) => ({
    width: loadNoteListWidth(),
    resize: (value) => {
      const width = clampWidth(value, NOTE_LIST_BOUNDS);
      set({ width });
      try {
        localStorage.setItem(NOTE_LIST_KEY, JSON.stringify(width));
      } catch {
        /* Width stays usable in memory when storage is unavailable. */
      }
    },
  }));
}

export const useNoteListWidth = createNoteListWidthStore();

/** The center pane workspace. One pane for now; splitting arrives per content type. */
export const helmPanes = createPaneLayout({
  storageKey: "helm.panes",
  initial: singlePane("main"),
});
