// The right panel's Dock. Pinned notes are Note tabs; Chat and Terminal are
// tool tabs. Pins and Note tabs are kept in sync by ./pinned-panel.
import { createDock, type DockStore, emptyDock } from "@jordanpapaleo/voltron-ui";

export const NOTE_TOOL = "note";
export const noteTabId = (noteId: string) => `note-${noteId}`;

export const CHAT_TOOL = "chat";
export const TERMINAL_TOOL = "terminal";
/** Every tool a right-panel tab can belong to. */
const KNOWN_TOOLS: ReadonlySet<string> = new Set([NOTE_TOOL, CHAT_TOOL, TERMINAL_TOOL]);

/** Closes saved tabs whose tool no longer exists (e.g. the removed assistants). */
export function dropUnknownTabs(dock: DockStore, known: ReadonlySet<string> = KNOWN_TOOLS) {
  const tabs = Object.values(dock.getState().groups).flatMap((group) => group.tabs);
  for (const tab of tabs) if (!known.has(tab.tool)) dock.closeTab(tab.id);
}

export function createHelmRightDock(): DockStore {
  const dock = createDock({ storageKey: "helm.dock.right", initial: emptyDock("main") });
  dropUnknownTabs(dock);
  return dock;
}

export const helmRightDock = createHelmRightDock();

/** The note a Note tab shows. */
export function noteIdOf(data: unknown): string | null {
  const id = (data as { noteId?: unknown } | undefined)?.noteId;
  return typeof id === "string" ? id : null;
}
