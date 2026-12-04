import { groupIds } from "@jordanpapaleo/voltron-ui";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, normalizeSettings } from "../../lib/settings";
import { dropCenterNotesState, helmLayout } from "../../store/layout";
import { helmLeftDock, reloadHelmLeftDock } from "../../store/left-dock";
import { useSettingsStore } from "../../store/settings";
import { nav, useUIStore } from "../../store/ui";
import { AppShell } from "./AppShell";

let mounts = 0;
vi.mock("./MainPanel", async () => {
  const { useEffect } = await import("react");
  return {
    MainPanel: () => {
      useEffect(() => {
        mounts++;
      }, []);
      return <textarea aria-label="Editor" defaultValue="Pending edits" />;
    },
  };
});
vi.mock("../left/LeftPanel", () => ({ LeftPanel: () => <div>Navigation</div> }));
vi.mock("../settings/SettingsModal", () => ({ SettingsModal: () => <div>Settings dialog</div> }));
function setWidth(width: number) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  window.dispatchEvent(new Event("resize"));
}

beforeEach(() => {
  setWidth(1600);
  localStorage.clear();
  reloadHelmLeftDock();
  useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
  helmLayout.setOpen("left", true);
  helmLayout.setOpen("right", false);
  useUIStore.setState({ activeView: "notes", settingsOpen: false });
  mounts = 0;
});
it("preserves center edits and history while toggling all four layouts", () => {
  render(<AppShell />);
  const editor = screen.getByRole("textbox");
  fireEvent.change(editor, { target: { value: "Unsaved content" } });
  const history = nav.getState().entries;
  expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();
  for (const name of [
    "Toggle right panel",
    "Toggle left panel",
    "Toggle right panel",
    "Toggle left panel",
  ]) {
    fireEvent.click(screen.getByRole("button", { name }));
    expect(screen.getByRole("textbox")).toBe(editor);
    expect(editor).toHaveValue("Unsaved content");
  }
  expect(mounts).toBe(1);
  expect(nav.getState().entries).toBe(history);
});
it("hosts settings independently of hidden navigation", () => {
  render(<AppShell />);
  fireEvent.click(screen.getByRole("button", { name: "Toggle left panel" }));
  act(() => useUIStore.getState().setSettingsOpen(true));
  expect(screen.getByText("Settings dialog")).toBeInTheDocument();
  expect(screen.queryByText("Navigation")).not.toBeInTheDocument();
  expect(screen.getByRole("navigation", { name: "Sidebar" })).toBeInTheDocument();
});
it("reopens the left panel from the rail and focuses that tool's window", () => {
  render(<AppShell />);
  expect(screen.getByText("Navigation")).toBeInTheDocument();
  expect(screen.queryByRole("navigation", { name: "Sidebar" })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Toggle left panel" }));
  expect(screen.queryByText("Navigation")).not.toBeInTheDocument();
  expect(helmLayout.getState().left?.open).toBe(false);
  const rail = screen.getByRole("navigation", { name: "Sidebar" });

  fireEvent.click(within(rail).getByRole("button", { name: "Eisenhower" }));
  expect(useUIStore.getState().activeView).toBe("eisenhower");
  expect(helmLayout.getState().left?.open).toBe(true);
  expect(helmLeftDock.getState().layout.activeId).toBe("views");
  expect(screen.getByText("Navigation")).toBeInTheDocument();
  expect(screen.queryByRole("navigation", { name: "Sidebar" })).not.toBeInTheDocument();
});

it("reopens on the Notes window from the rail, adding it back when it was closed", () => {
  helmLeftDock.closeTab("notes");
  helmLeftDock.activateGroup("tags");
  render(<AppShell />);
  fireEvent.click(screen.getByRole("button", { name: "Toggle left panel" }));
  fireEvent.click(screen.getByRole("button", { name: "Notes" }));
  expect(helmLayout.getState().left?.open).toBe(true);
  const tools = Object.values(helmLeftDock.getState().groups).flatMap((g) => g.tabs);
  expect(tools.filter((tab) => tab.tool === "notes")).toHaveLength(1);
  // Its own window at the bottom; Tags keeps only its own tab.
  const state = helmLeftDock.getState();
  const last = groupIds(state).at(-1) ?? "";
  expect(state.groups[last]?.tabs.map((tab) => tab.tool)).toEqual(["notes"]);
  expect(state.groups.tags?.tabs.map((tab) => tab.tool)).toEqual(["tags"]);
});

it("has no note list in the main area; the Notes view is the editor alone", () => {
  render(<AppShell />);
  const main = screen.getByRole("main");
  expect(main).toContainElement(screen.getByRole("textbox", { name: "Editor" }));
  expect(screen.queryByRole("separator", { name: "Resize note list" })).not.toBeInTheDocument();
  expect(main).not.toContainElement(screen.getByText("Navigation"));
});

it("loads an old center Notes column and a saved enableProjects: false cleanly", () => {
  localStorage.setItem("helm.noteListWidth", "350");
  dropCenterNotesState();
  useSettingsStore.setState({
    settings: normalizeSettings({ ...DEFAULT_SETTINGS, enableProjects: false }),
  });
  render(<AppShell />);
  expect(localStorage.getItem("helm.noteListWidth")).toBeNull();
  expect(useSettingsStore.getState().settings).not.toHaveProperty("enableProjects");
  expect(screen.getByRole("region", { name: "Note" })).toBeInTheDocument();
});

it("collapses to the shared 52px icon rail", () => {
  render(<AppShell />);
  fireEvent.click(screen.getByRole("button", { name: "Toggle left panel" }));
  expect(screen.getByRole("navigation", { name: "Sidebar" })).toHaveClass("w-[52px]");
});

it("never closes an open side panel in a narrow window", () => {
  helmLayout.setOpen("right", true);
  render(<AppShell />);
  act(() => setWidth(500));
  expect(screen.getByText("Navigation")).toBeInTheDocument();
  expect(screen.getByLabelText("Extension panel")).toBeVisible();
  expect(helmLayout.getState().left?.open).toBe(true);
  // The rail shows only while the left panel is closed.
  expect(screen.queryByRole("navigation", { name: "Sidebar" })).not.toBeInTheDocument();
});

it("keeps the right panel mounted while it is closed", () => {
  render(<AppShell />);
  expect(screen.getByLabelText("Extension panel")).not.toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Toggle right panel" }));
  expect(screen.getByLabelText("Extension panel")).toBeVisible();
  expect(screen.getByRole("button", { name: "Toggle right panel" })).toHaveAttribute(
    "aria-controls",
    "vt-panel-right",
  );
});

it("keeps the icon rail in a narrow window while the left panel is closed", () => {
  render(<AppShell />);
  fireEvent.click(screen.getByRole("button", { name: "Toggle left panel" }));
  act(() => setWidth(500));
  expect(screen.getByRole("navigation", { name: "Sidebar" })).toBeInTheDocument();
});

it("shows the main area as one pane named after the view, with its actions off", () => {
  render(<AppShell />);
  const pane = screen.getByRole("region", { name: "Note" });
  expect(within(pane).getByRole("textbox", { name: "Editor" })).toBeInTheDocument();
  // Hidden, not disabled: the main panel header keeps its title and no controls.
  expect(within(pane.querySelector("header") as HTMLElement).queryAllByRole("button")).toHaveLength(
    0,
  );
  act(() => useUIStore.setState({ activeView: "graph" }));
  expect(screen.getByRole("region", { name: "Link" })).toBeInTheDocument();
  expect(mounts).toBe(1);
});

it("puts Settings in the left panel footer, and in the rail footer while closed", () => {
  render(<AppShell />);
  const footer = document.querySelector("[data-vt-panel-footer]");
  if (!(footer instanceof HTMLElement)) throw new Error("no left panel footer");
  fireEvent.click(within(footer).getByRole("button", { name: "Settings" }));
  expect(screen.getByText("Settings dialog")).toBeInTheDocument();
  act(() => useUIStore.getState().setSettingsOpen(false));
  expect(within(footer).getByRole("button", { name: "Archive" })).toBeInTheDocument();
  expect(within(footer).getByRole("button", { name: "Trash" })).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Toggle left panel" }));
  const railFooter = document.querySelector("[data-vt-rail-footer]");
  if (!(railFooter instanceof HTMLElement)) throw new Error("no rail footer");
  fireEvent.click(within(railFooter).getByRole("button", { name: "Settings" }));
  expect(screen.getByText("Settings dialog")).toBeInTheDocument();
  expect(within(railFooter).queryByRole("button", { name: "Archive" })).not.toBeInTheDocument();
  expect(within(railFooter).queryByRole("button", { name: "Trash" })).not.toBeInTheDocument();
});
