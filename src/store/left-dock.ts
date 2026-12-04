// The left panel's Dock: Helm's navigation split into tools, stacked top to
// bottom. The header window is locked; every other window can be closed,
// moved, split and brought back with "+".
import {
  createDock,
  type DockState,
  type DockStore,
  groupIds,
  type LayoutNode,
  stackLayout,
  type ToolConfig,
} from "@jordanpapaleo/voltron-ui";
import { CHAT_TOOL, dropUnknownTabs, TERMINAL_TOOL } from "./right-dock";

export const LEFT_DOCK_KEY = "helm.dock.left";

export const HEADER_TOOL = "header";
export const VIEWS_TOOL = "views";
export const VAULTS_TOOL = "vaults";
export const PROJECTS_TOOL = "projects";
export const ALL_NOTES_TOOL = "all-notes";
export const TAGS_TOOL = "tags";
export const NOTES_TOOL = "notes";

/** The left tools in default (and "+") order. */
export const LEFT_TOOLS = [
  HEADER_TOOL,
  VIEWS_TOOL,
  VAULTS_TOOL,
  PROJECTS_TOOL,
  ALL_NOTES_TOOL,
  TAGS_TOOL,
  NOTES_TOOL,
];

/** The tools in the default left column, top to bottom (Vaults is "+" only). */
const DEFAULT_COLUMN = [VIEWS_TOOL, PROJECTS_TOOL, ALL_NOTES_TOOL, TAGS_TOOL];
/** Seeded heights for DEFAULT_COLUMN: Views small, Projects medium, the rest larger. */
const COLUMN_RATIOS = [1, 3, 5, 5];
/** The column's share of the width; Notes takes the rest. */
const COLUMN_SHARE = 0.5;

/**
 * The default layout: the locked header across the top, and below it two
 * columns side by side, the tools stacked on the left and Notes full height on
 * the right.
 */
function defaultLayout(): DockState {
  const column = stackLayout(
    DEFAULT_COLUMN.map((tool) => ({ id: tool, tool })),
    COLUMN_RATIOS,
  );
  const { root: columnRoot } = column.layout;
  const body: LayoutNode = {
    type: "split",
    id: "body",
    direction: "row",
    children: [
      { ...columnRoot, id: "tools" },
      { type: "pane", id: NOTES_TOOL },
    ],
    sizes: [COLUMN_SHARE, 1 - COLUMN_SHARE],
  };
  return {
    layout: {
      root: {
        type: "split",
        id: "stack",
        direction: "column",
        // The header sizes to its content; this ratio is ignored.
        children: [{ type: "pane", id: HEADER_TOOL }, body],
        sizes: [0.1, 0.9],
      },
      activeId: NOTES_TOOL,
      maximizedId: null,
    },
    groups: {
      ...column.groups,
      [HEADER_TOOL]: { tabs: [HEADER_TAB], activeTabId: HEADER_TOOL },
      [NOTES_TOOL]: {
        tabs: [{ id: NOTES_TOOL, tool: NOTES_TOOL }],
        activeTabId: NOTES_TOOL,
      },
    },
  };
}

/**
 * Which tools may go in which region, in "+" order. The right panel's pinned
 * Note tabs come from Pin to side, not "+"; the locked header is never in "+".
 */
export const HELM_TOOL_CONFIG: ToolConfig = {
  left: LEFT_TOOLS,
  right: [CHAT_TOOL, TERMINAL_TOOL],
};

export const HEADER_TAB = { id: HEADER_TOOL, tool: HEADER_TOOL };

export function createHelmLeftDock(): DockStore {
  const dock = createDock({
    storageKey: LEFT_DOCK_KEY,
    initial: defaultLayout(),
    locked: [HEADER_TAB],
  });
  // A saved window of a tool Helm no longer offers is dropped.
  dropUnknownTabs(dock, new Set(LEFT_TOOLS));
  return dock;
}

export let helmLeftDock = createHelmLeftDock();

/** Tests: start the app's left dock again from what is saved now. */
export function reloadHelmLeftDock(): DockStore {
  helmLeftDock = createHelmLeftDock();
  return helmLeftDock;
}

/**
 * The old "open Notes" action: show the notes list. Focuses the left Notes
 * window, or adds it back when it was closed.
 */
export function revealNotesList(dock: DockStore = helmLeftDock): void {
  if (dock.focusTool(NOTES_TOOL)) return;
  // Re-add it as its own window at the bottom. Opening into the active window
  // would stack it as a tab over the list the user just clicked in.
  const state = dock.getState();
  const bottom = groupIds(state)
    .filter((id) => !state.groups[id]?.tabs.some((tab) => dock.isLocked(tab.tool)))
    .at(-1);
  const id = dock.openTool({ id: NOTES_TOOL }, bottom ? { groupId: bottom } : undefined);
  // An empty bottom window (everything else closed) simply takes it.
  if (bottom && (dock.getState().groups[bottom]?.tabs.length ?? 0) > 1) {
    dock.splitTab(id, "bottom", bottom);
  }
}
