import { groupIds } from "@jordanpapaleo/voltron-ui";
import { beforeEach, describe, expect, it } from "vitest";
import {
  createHelmLeftDock,
  HEADER_TOOL,
  HELM_TOOL_CONFIG,
  LEFT_DOCK_KEY,
  LEFT_TOOLS,
  NOTES_TOOL,
  revealNotesList,
  TAGS_TOOL,
} from "./left-dock";

beforeEach(() => localStorage.clear());

/** Each window's tools, top to bottom. */
function windows(dock = createHelmLeftDock()) {
  const state = dock.getState();
  return groupIds(state).map((id) => state.groups[id]?.tabs.map((tab) => tab.tool));
}

describe("helm left dock", () => {
  it("puts the header on top, then a column of tools beside a full-height Notes", () => {
    // Vaults is not in the default; it is still offered by "+".
    expect(windows()).toEqual([
      ["header"],
      ["views"],
      ["projects"],
      ["all-notes"],
      ["tags"],
      ["notes"],
    ]);
    const root = createHelmLeftDock().getState().layout.root;
    if (root.type !== "split") throw new Error("expected a split");
    expect(root.direction).toBe("column");
    const [header, body] = root.children;
    expect(header).toEqual({ type: "pane", id: "header" });
    if (body?.type !== "split") throw new Error("expected a row below the header");
    expect(body.direction).toBe("row");
    const [tools, notes] = body.children;
    expect(notes).toEqual({ type: "pane", id: "notes" });
    if (tools?.type !== "split") throw new Error("expected a column of tools");
    expect(tools.direction).toBe("column");
    expect(tools.children.map((c) => c.id)).toEqual(["views", "projects", "all-notes", "tags"]);
    // Views small, Projects medium, All Notes and Tags larger.
    const [views, projects, allNotes, tags] = tools.sizes as [number, number, number, number];
    expect(views).toBeLessThan(projects);
    expect(projects).toBeLessThan(allNotes);
    expect(projects).toBeLessThan(tags);
    expect(body.sizes[0]).toBeGreaterThan(0);
    expect(body.sizes[1]).toBeGreaterThan(0);
  });

  it("still offers Vaults from + and puts it back as a window", () => {
    const dock = createHelmLeftDock();
    expect(windows(dock).flat()).not.toContain("vaults");
    dock.openTool({ id: "vaults" });
    expect(windows(dock).flat()).toContain("vaults");
  });

  it("offers every left tool, header first, and locks the header", () => {
    expect(HELM_TOOL_CONFIG.left).toEqual(LEFT_TOOLS);
    expect(LEFT_TOOLS[0]).toBe(HEADER_TOOL);
    const dock = createHelmLeftDock();
    expect(dock.isLocked(HEADER_TOOL)).toBe(true);
    expect(dock.isLocked(NOTES_TOOL)).toBe(false);
    dock.closeTab("header");
    expect(windows(dock)[0]).toEqual(["header"]);
  });

  it("puts the header back at the top of a saved dock that lacks it", () => {
    const dock = createHelmLeftDock();
    const state = dock.getState();
    const { header: _header, ...groups } = state.groups;
    const root = state.layout.root;
    if (root.type !== "split") throw new Error("expected a stack");
    localStorage.setItem(
      LEFT_DOCK_KEY,
      JSON.stringify({
        layout: {
          ...state.layout,
          activeId: "notes",
          root: { ...root, children: root.children.slice(1), sizes: root.sizes.slice(1) },
        },
        groups,
      }),
    );
    expect(windows()[0]).toEqual(["header"]);
  });

  it("drops saved windows of tools Helm no longer offers", () => {
    localStorage.setItem(
      LEFT_DOCK_KEY,
      JSON.stringify({
        layout: {
          root: {
            type: "split",
            id: "stack",
            direction: "column",
            sizes: [0.2, 0.4, 0.4],
            children: [
              { type: "pane", id: "header" },
              { type: "pane", id: "old" },
              { type: "pane", id: "notes" },
            ],
          },
          activeId: "notes",
          maximizedId: null,
        },
        groups: {
          header: { tabs: [{ id: "header", tool: "header" }], activeTabId: "header" },
          old: { tabs: [{ id: "old", tool: "writer" }], activeTabId: "old" },
          notes: { tabs: [{ id: "notes", tool: "notes" }], activeTabId: "notes" },
        },
      }),
    );
    expect(windows()).toEqual([["header"], ["notes"]]);
  });

  it("starts from the default stack when the saved dock is unreadable", () => {
    localStorage.setItem(LEFT_DOCK_KEY, "{not json");
    expect(windows()).toHaveLength(6);
  });

  it("focuses the Notes window, or adds it back when it was closed", () => {
    const dock = createHelmLeftDock();
    revealNotesList(dock);
    expect(dock.getState().layout.activeId).toBe("notes");

    dock.closeTab("notes");
    expect(windows(dock).flat()).not.toContain(NOTES_TOOL);
    // The user just clicked in Tags, so Tags is the active window.
    dock.activateGroup("tags");
    revealNotesList(dock);
    // Notes comes back as its own window at the bottom, not as a tab over Tags.
    expect(windows(dock).at(-1)).toEqual([NOTES_TOOL]);
    expect(windows(dock)).toContainEqual([TAGS_TOOL]);
    expect(
      windows(dock)
        .flat()
        .filter((tool) => tool === NOTES_TOOL),
    ).toHaveLength(1);
    revealNotesList(dock);
    expect(
      windows(dock)
        .flat()
        .filter((tool) => tool === NOTES_TOOL),
    ).toHaveLength(1);
  });

  it("re-adds a closed window from its tool", () => {
    const dock = createHelmLeftDock();
    dock.closeTab("tags");
    expect(windows(dock).flat()).not.toContain(TAGS_TOOL);
    dock.openTool({ id: TAGS_TOOL });
    expect(windows(dock).flat()).toContain(TAGS_TOOL);
  });

  it("re-adds Notes into the empty window left after closing every other window", () => {
    const dock = createHelmLeftDock();
    for (const tool of LEFT_TOOLS.slice(1)) dock.closeTab(tool);
    expect(windows(dock)).toEqual([["header"], []]);
    revealNotesList(dock);
    expect(windows(dock)).toEqual([["header"], [NOTES_TOOL]]);
  });
});
