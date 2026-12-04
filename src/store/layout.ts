// Panel layout. Side panels (open/width) are shared Voltron state.
import {
  type Bounds,
  createPaneLayout,
  createPanelLayout,
  singlePane,
} from "@jordanpapaleo/voltron-ui";

export const NAV_BOUNDS: Bounds = { min: 180, max: Number.POSITIVE_INFINITY, initial: 220 };
export const RIGHT_BOUNDS: Bounds = { min: 240, max: Number.POSITIVE_INFINITY, initial: 320 };
/** The old center note list's saved width (see dropCenterNotesState). */
const NOTE_LIST_KEY = "helm.noteListWidth";

/** The pre-Voltron `helm-layout` save: `{ leftOpen, rightOpen, widths: { navigation, right } }`. */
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

/**
 * The center Notes column (the note list beside the editor) moved to the left
 * dock's Notes window. Its saved width is dropped so it is not carried forever.
 */
export function dropCenterNotesState(): void {
  try {
    localStorage.removeItem(NOTE_LIST_KEY);
  } catch {
    /* Nothing to drop when storage is unavailable. */
  }
}

dropCenterNotesState();

/** The center pane workspace. One pane for now; splitting arrives per content type. */
export const helmPanes = createPaneLayout({
  storageKey: "helm.panes",
  initial: singlePane("main"),
});
