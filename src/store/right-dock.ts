// The right panel's Dock. Pinned notes are Note tabs and enabled tools are
// tool tabs. Pins and Note tabs are kept in sync by ./pinned-panel.
import { createDock, emptyDock } from "@jordanpapaleo/voltron-ui";

export const NOTE_TOOL = "note";
export const noteTabId = (noteId: string) => `note-${noteId}`;

export const helmRightDock = createDock({
  storageKey: "helm.dock.right",
  initial: emptyDock("main"),
});

/** The note a Note tab shows. */
export function noteIdOf(data: unknown): string | null {
  const id = (data as { noteId?: unknown } | undefined)?.noteId;
  return typeof id === "string" ? id : null;
}
