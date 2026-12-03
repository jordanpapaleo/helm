import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { helmLayout } from "../../store/layout";
import { useUIStore } from "../../store/ui";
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
vi.mock("./LeftColumn", () => ({ LeftColumn: () => <div>Navigation</div> }));
vi.mock("./NoteListPanel", () => ({ NoteListPanel: () => <div>Note list</div> }));
vi.mock("../settings/SettingsModal", () => ({ SettingsModal: () => <div>Settings dialog</div> }));
function setWidth(width: number) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  window.dispatchEvent(new Event("resize"));
}

beforeEach(() => {
  setWidth(1600);
  localStorage.clear();
  helmLayout.setOpen("left", true);
  helmLayout.setOpen("right", false);
  useUIStore.setState({ activeView: "notes", settingsOpen: false });
  mounts = 0;
});
it("preserves center edits and history while toggling all four layouts", () => {
  render(<AppShell />);
  const editor = screen.getByRole("textbox");
  fireEvent.change(editor, { target: { value: "Unsaved content" } });
  const history = useUIStore.getState().navHistory;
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
  expect(useUIStore.getState().navHistory).toBe(history);
});
it("hosts settings independently of hidden navigation", () => {
  render(<AppShell />);
  fireEvent.click(screen.getByRole("button", { name: "Toggle left panel" }));
  act(() => useUIStore.getState().setSettingsOpen(true));
  expect(screen.getByText("Settings dialog")).toBeInTheDocument();
  expect(screen.queryByText("Navigation")).not.toBeInTheDocument();
  expect(screen.getByRole("navigation", { name: "Sidebar" })).toBeInTheDocument();
});
it("keeps the collapsed sidebar nav usable when the left panel is closed", () => {
  render(<AppShell />);
  expect(screen.getByText("Navigation")).toBeInTheDocument();
  expect(screen.queryByRole("navigation", { name: "Sidebar" })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Toggle left panel" }));
  expect(screen.queryByText("Navigation")).not.toBeInTheDocument();
  // The note list is part of the main area now, so it stays when navigation closes.
  expect(screen.getByText("Note list")).toBeInTheDocument();
  expect(helmLayout.getState().left?.open).toBe(false);

  fireEvent.click(screen.getByRole("button", { name: "Eisenhower" }));
  expect(useUIStore.getState().activeView).toBe("eisenhower");
  expect(helmLayout.getState().left?.open).toBe(false);
  expect(screen.getByRole("button", { name: "Eisenhower" })).toHaveAttribute(
    "aria-current",
    "page",
  );

  fireEvent.click(screen.getByRole("button", { name: "Toggle left panel" }));
  expect(screen.getByText("Navigation")).toBeInTheDocument();
  expect(screen.queryByText("Note list")).not.toBeInTheDocument();
  expect(screen.queryByRole("navigation", { name: "Sidebar" })).not.toBeInTheDocument();
  expect(useUIStore.getState().activeView).toBe("eisenhower");
});

it("shows the note list in the main area on Notes, with its own resize handle", () => {
  render(<AppShell />);
  const main = screen.getByRole("main");
  const list = screen.getByText("Note list");
  expect(main).toContainElement(list);
  expect(main).toContainElement(screen.getByRole("textbox", { name: "Editor" }));
  expect(screen.getByRole("separator", { name: "Resize note list" })).toBeInTheDocument();
  expect(main).not.toContainElement(screen.getByText("Navigation"));
});

it("has no note list outside the Notes view, and keeps the editor mounted across views", () => {
  render(<AppShell />);
  act(() => useUIStore.setState({ activeView: "kanban" }));
  expect(screen.queryByText("Note list")).not.toBeInTheDocument();
  expect(screen.queryByRole("separator", { name: "Resize note list" })).not.toBeInTheDocument();
  act(() => useUIStore.setState({ activeView: "notes" }));
  expect(mounts).toBe(1);
});

it("collapses to the shared 52px icon rail", () => {
  render(<AppShell />);
  fireEvent.click(screen.getByRole("button", { name: "Toggle left panel" }));
  expect(screen.getByRole("navigation", { name: "Sidebar" })).toHaveClass("w-[52px]");
});

it("hides both side panels below 900px and brings them back", () => {
  helmLayout.setOpen("right", true);
  render(<AppShell />);
  act(() => setWidth(899));
  expect(screen.queryByText("Navigation")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Extension panel")).not.toBeVisible();
  act(() => setWidth(900));
  expect(screen.getByText("Navigation")).toBeInTheDocument();
  expect(screen.getByLabelText("Extension panel")).toBeVisible();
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

it("keeps the icon rail below 900px so navigation stays reachable", () => {
  render(<AppShell />);
  act(() => setWidth(899));
  expect(screen.getByRole("navigation", { name: "Sidebar" })).toBeInTheDocument();
});

it("shows the app name at the top of the left nav", async () => {
  vi.resetModules();
  vi.doUnmock("./LeftColumn");
  const { LeftColumn } = await import("./LeftColumn");
  render(<LeftColumn />);
  const nav = screen.getByRole("navigation", { name: "Navigation" });
  expect(within(nav).getByText("Helm")).toHaveClass("font-semibold", "px-2", "py-2");
});

it("shows the main area as one pane named after the view, with its actions off", () => {
  render(<AppShell />);
  const pane = screen.getByRole("region", { name: "Notes" });
  expect(within(pane).getByText("Note list")).toBeInTheDocument();
  expect(within(pane).getByRole("textbox", { name: "Editor" })).toBeInTheDocument();
  for (const name of ["Split right", "Split down", "Expand pane", "Close pane"]) {
    expect(within(pane).getByRole("button", { name })).toBeDisabled();
  }
  act(() => useUIStore.setState({ activeView: "graph" }));
  expect(screen.getByRole("region", { name: "Link" })).toBeInTheDocument();
  expect(mounts).toBe(1);
});
