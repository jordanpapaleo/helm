import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "../../lib/projects";
import { normalizeSettings } from "../../lib/settings";
import { helmLeftDock, reloadHelmLeftDock } from "../../store/left-dock";
import { useNoteStore } from "../../store/notes";
import { useProjectStore } from "../../store/projects";
import { useSettingsStore } from "../../store/settings";
import { useUIStore } from "../../store/ui";
import { LeftPanel } from "./LeftPanel";
import { makeNote, resetStores } from "./test-fixtures";

vi.mock("../../lib/tauri-commands", () => ({
  tauriCommands: {
    createFolder: vi.fn().mockResolvedValue(undefined),
    renameFolder: vi.fn().mockResolvedValue(undefined),
    renameNote: vi.fn().mockResolvedValue(undefined),
    writeNote: vi.fn().mockResolvedValue(undefined),
    writeTextFile: vi.fn().mockResolvedValue(undefined),
    listProjectFiles: vi.fn().mockResolvedValue([]),
    deleteFolder: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({
  confirm: vi.fn().mockResolvedValue(true),
}));

vi.mock("../../hooks/useVault", () => ({
  addVault: vi.fn(),
  removeVault: vi.fn(),
}));

const kitchen: Project = {
  id: "01PROJECT0000000000000001",
  name: "Kitchen",
  mainPageId: "01MAINPAGE000000000000001",
  status: "active",
  repository: null,
  links: [],
  rootPath: "/vault/kitchen",
  metaPath: "/vault/kitchen/helm-project.json",
  vaultId: "v1",
  vaultPath: "/vault",
};

/** The dock's windows, top to bottom, by their region names. */
function windowNames(): string[] {
  return [...document.querySelectorAll("[data-vt-dock-group] > section")].map(
    (section) => section.getAttribute("aria-label") ?? "",
  );
}

function windowFrame(name: string): HTMLElement {
  const frame = screen.getByRole("region", { name }).closest("[data-vt-dock-group]");
  if (!(frame instanceof HTMLElement)) throw new Error(`no window ${name}`);
  return frame;
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  reloadHelmLeftDock();
  resetStores();
  useUIStore.setState({ activeView: "dashboard", selectedGrouping: { type: "all", id: null } });
});

describe("left panel dock", () => {
  it("shows Header, Views, Vaults, Projects, All Notes, Tags and Notes top to bottom", () => {
    render(<LeftPanel />);
    expect(windowNames()).toEqual([
      "Helm",
      "Views",
      "Vaults",
      "Projects",
      "All Notes",
      "Tags",
      "Notes",
    ]);
    // Stacked single-tab windows use the compact label header.
    expect(windowFrame("Notes")).toHaveAttribute("data-vt-dock-header", "compact");
    expect(screen.queryByText("Folders")).not.toBeInTheDocument();
  });

  it("locks the header: no tab, close button or drag handle, and no drops", () => {
    render(<LeftPanel />);
    const header = windowFrame("Helm");
    expect(header).toHaveAttribute("data-vt-dock-header", "none");
    expect(header).toHaveAttribute("data-vt-no-drop");
    expect(within(header).queryByRole("tab")).not.toBeInTheDocument();
    // No window controls (its own content, like Settings, is the only thing in it).
    for (const name of [/^Close/, "Add tool", "Expand group", "Move group", /^Split/]) {
      expect(within(header).queryByRole("button", { name })).not.toBeInTheDocument();
    }
    expect(screen.queryByRole("button", { name: "Close Helm" })).not.toBeInTheDocument();
    // The model refuses to close or move it too.
    helmLeftDock.closeTab("header");
    helmLeftDock.moveGroup("header", "notes", "bottom");
    expect(windowNames()[0]).toBe("Helm");
  });

  it("sizes the header to its content and keeps Settings out of the dock", () => {
    render(<LeftPanel />);
    expect(windowFrame("Helm")).toHaveAttribute("data-vt-dock-size", "content");
    const body = document.querySelector('[data-vt-dock-tab="header"]');
    if (!(body instanceof HTMLElement)) throw new Error("no header body");
    expect(within(body).getByText("Helm")).toHaveClass("font-semibold", "px-2", "py-2");
    // No fill classes: its height is its content's.
    expect(body.firstElementChild).not.toHaveClass("flex-1");
    expect(body.firstElementChild).not.toHaveClass("h-full");
    // Settings is the left panel's footer (AppShell), not a dock window's content.
    expect(screen.queryByRole("button", { name: "Settings" })).not.toBeInTheDocument();
  });

  it("gives stacked windows a compact header with a drag grip", () => {
    render(<LeftPanel />);
    expect(within(windowFrame("Notes")).getByRole("button", { name: "Move group" })).toBeVisible();
  });

  it("puts New folder in the All Notes window header and New project in Projects'", () => {
    render(<LeftPanel />);
    const allNotesHeader = windowFrame("All Notes").querySelector("[data-vt-dock-compact]");
    if (!(allNotesHeader instanceof HTMLElement)) throw new Error("no All Notes header");
    fireEvent.click(within(allNotesHeader).getByRole("button", { name: "New folder" }));
    expect(screen.getByRole("textbox", { name: "Folder name" })).toBeInTheDocument();
    // The first row of the window is All Notes itself, with no folder button on it.
    const allNotesRow = screen.getByRole("button", { name: /^All Notes/ });
    expect(allNotesRow.parentElement?.querySelector('[aria-label="New folder"]')).toBeNull();

    const projectsHeader = windowFrame("Projects").querySelector("[data-vt-dock-compact]");
    if (!(projectsHeader instanceof HTMLElement)) throw new Error("no Projects header");
    fireEvent.click(within(projectsHeader).getByRole("button", { name: "New project" }));
    expect(screen.getByRole("dialog", { name: "New project" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "New project" })).toHaveLength(1);
  });

  it("keeps the header when every other window is closed, and + brings windows back", () => {
    render(<LeftPanel />);
    for (const name of ["Views", "Vaults", "Projects", "All Notes", "Tags", "Notes"]) {
      fireEvent.click(screen.getByRole("button", { name: `Close ${name}` }));
    }
    expect(windowNames()[0]).toBe("Helm");
    expect(screen.getByText("Open a tool with +")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add tool" }));
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: /Vaults/ }));
    expect(windowNames()).toEqual(["Helm", "Vaults"]);
  });

  it("asks for a vault in Tags, All Notes and Projects when there is none", () => {
    useNoteStore.setState({ vaults: [], activeVaultId: null });
    render(<LeftPanel />);
    expect(screen.getByText("Add a vault to see its tags")).toBeInTheDocument();
    expect(screen.getByText("Add a vault to see its notes")).toBeInTheDocument();
    expect(screen.getByText("Add a vault to use projects")).toBeInTheDocument();
  });

  it("closes Tags and adds it back from +", () => {
    useNoteStore.setState({
      notes: [makeNote({ frontmatter: { ...makeNote().frontmatter, tags: ["home"] } })],
    });
    render(<LeftPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Close Tags" }));
    expect(windowNames()).not.toContain("Tags");
    expect(screen.queryByText("home")).not.toBeInTheDocument();

    fireEvent.click(within(windowFrame("Notes")).getByRole("button", { name: "Add tool" }));
    const menu = screen.getByRole("menu");
    // The locked header is never offered.
    expect(within(menu).queryByRole("menuitem", { name: /Helm/ })).not.toBeInTheDocument();
    fireEvent.click(within(menu).getByRole("menuitem", { name: /Tags/ }));
    expect(windowNames()).toContain("Tags");
    expect(screen.getByText("home")).toBeInTheDocument();
  });

  it("shows Leave project in the header inside a project", () => {
    useProjectStore.setState({ projects: [kitchen] });
    render(<LeftPanel />);
    const header = () => {
      const body = document.querySelector('[data-vt-dock-tab="header"]');
      if (!(body instanceof HTMLElement)) throw new Error("no header body");
      return body;
    };
    expect(within(header()).queryByRole("button", { name: "Leave project" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Kitchen" }));
    expect(useUIStore.getState().selectedGrouping).toEqual({
      type: "folder",
      id: kitchen.rootPath,
    });
    fireEvent.click(within(header()).getByRole("button", { name: "Leave project" }));
    expect(useUIStore.getState().selectedGrouping).toEqual({ type: "all", id: null });
    expect(useUIStore.getState().activeView).toBe("dashboard");
    expect(within(header()).queryByRole("button", { name: "Leave project" })).toBeNull();
  });

  it("focuses the Notes window when a grouping opens, adding it back if it was closed", () => {
    render(<LeftPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Close Notes" }));
    expect(windowNames()).not.toContain("Notes");

    // A real click activates the window it lands in first.
    const allNotes = screen.getByRole("button", { name: /^All Notes/ });
    fireEvent.pointerDown(allNotes);
    fireEvent.focus(allNotes);
    fireEvent.click(allNotes);
    expect(useUIStore.getState().activeView).toBe("notes");
    expect(windowNames().filter((name) => name === "Notes")).toHaveLength(1);
    expect(windowNames().at(-1)).toBe("Notes");
    // The window that was clicked still shows its list.
    expect(windowNames()).toContain("All Notes");
    expect(screen.getByRole("button", { name: /^All Notes/ })).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Search notes" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^All Notes/ }));
    expect(windowNames().filter((name) => name === "Notes")).toHaveLength(1);
  });

  it("shows Projects for a saved enableProjects: false and an old center Notes column", () => {
    localStorage.setItem("helm-settings", JSON.stringify({ enableProjects: false }));
    localStorage.setItem("helm.noteListWidth", "350");
    useSettingsStore.setState({
      settings: normalizeSettings(JSON.parse(localStorage.getItem("helm-settings") ?? "{}")),
    });
    useProjectStore.setState({ projects: [kitchen] });
    render(<LeftPanel />);
    expect(windowNames()).toContain("Projects");
    expect(within(screen.getByTestId("projects-nav")).getByText("Kitchen")).toBeInTheDocument();
    expect(windowNames().filter((name) => name === "Notes")).toHaveLength(1);
  });
});
