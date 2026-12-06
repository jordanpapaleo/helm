import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "../../lib/projects";
import { useNoteStore } from "../../store/notes";
import { useProjectStore } from "../../store/projects";
import { useUIStore } from "../../store/ui";
import { makeNote, resetStores, SidebarTools } from "./test-fixtures";

// Tauri file I/O is mocked; these tests exercise the sidebar UI + store wiring,
// not the Rust side.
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

import { tauriCommands } from "../../lib/tauri-commands";

describe("ProjectsTool — projects", () => {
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

  beforeEach(() => {
    vi.clearAllMocks();
    resetStores();
  });

  it("always shows project navigation and opens the main page", () => {
    useProjectStore.setState({ projects: [kitchen] });
    useNoteStore.setState({
      notes: [
        makeNote({
          id: kitchen.mainPageId,
          filePath: "/vault/kitchen/kitchen.md",
          fileName: "kitchen.md",
          frontmatter: {
            id: kitchen.mainPageId,
            title: "Kitchen",
            created: "2026-01-01",
            updated: "2026-01-01",
            tags: [],
            urgent: false,
            important: false,
            state: "",
            blocked: false,
            unmanaged: true,
          },
        }),
      ],
    });

    render(<SidebarTools />);
    expect(screen.getByTestId("projects-nav")).toBeInTheDocument();
    expect(screen.queryByText("Context / Docs")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Expand Kitchen" }));
    expect(screen.getByText("Context / Docs")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Kitchen" }));
    expect(useNoteStore.getState().selectedNoteId).toBe(kitchen.mainPageId);
    expect(useUIStore.getState().selectedGrouping).toEqual({
      type: "folder",
      id: kitchen.rootPath,
    });
    expect(screen.getByRole("button", { name: "Leave project" })).toBeInTheDocument();
  });

  it("scopes the main views to the project and leaves back to the unscoped vault", () => {
    useProjectStore.setState({ projects: [kitchen] });
    useNoteStore.setState({
      notes: [
        makeNote({
          id: kitchen.mainPageId,
          filePath: "/vault/kitchen/kitchen.md",
          fileName: "kitchen.md",
          frontmatter: {
            id: kitchen.mainPageId,
            title: "Kitchen",
            created: "2026-01-01",
            updated: "2026-01-01",
            tags: [],
            urgent: false,
            important: false,
            state: "",
            blocked: false,
            unmanaged: true,
          },
        }),
      ],
    });
    useUIStore.setState({
      activeView: "notes",
      selectedGrouping: { type: "all", id: null },
    });

    render(<SidebarTools />);
    expect(screen.queryByRole("button", { name: "Leave project" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Kitchen" }));
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    expect(useUIStore.getState().activeView).toBe("dashboard");
    expect(useUIStore.getState().selectedGrouping).toEqual({
      type: "folder",
      id: kitchen.rootPath,
    });

    fireEvent.click(screen.getByRole("button", { name: "Leave project" }));
    expect(useUIStore.getState().activeView).toBe("dashboard");
    expect(useUIStore.getState().selectedGrouping).toEqual({ type: "all", id: null });
    expect(screen.queryByRole("button", { name: "Leave project" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Eisenhower" }));
    fireEvent.click(screen.getByRole("button", { name: "Kanban" }));
    expect(useUIStore.getState().selectedGrouping).toEqual({ type: "all", id: null });
    expect(useUIStore.getState().activeView).toBe("kanban");
  });

  it("lists each project once under Projects and keeps other folders in Folders", () => {
    useProjectStore.setState({ projects: [{ ...kitchen, name: "kitchen" }] });
    useNoteStore.setState({
      notes: [
        makeNote({
          id: "ideas",
          filePath: "/vault/kitchen/ideas.md",
          fileName: "ideas.md",
          frontmatter: {
            ...makeNote().frontmatter,
            id: "ideas",
            title: "Ideas",
          },
        }),
        makeNote({
          id: "loose",
          filePath: "/vault/archive/loose.md",
          fileName: "loose.md",
          frontmatter: {
            ...makeNote().frontmatter,
            id: "loose",
            title: "Loose",
          },
        }),
      ],
      knownFolderPaths: ["/vault/kitchen", "/vault/kitchen/context", "/vault/archive"],
    });

    render(<SidebarTools />);

    const projectsNav = screen.getByTestId("projects-nav");
    expect(within(projectsNav).getByText("kitchen")).toBeInTheDocument();
    expect(within(projectsNav).queryByText("archive")).not.toBeInTheDocument();
    expect(screen.getAllByText("kitchen")).toHaveLength(1);
    expect(screen.getByText("archive")).toBeInTheDocument();
    expect(screen.queryByText("context")).not.toBeInTheDocument();
  });

  it("converts a folder from the right-click menu and keeps the notes already in it", async () => {
    const existing = makeNote({
      id: "ideas",
      filePath: "/vault/renovation/ideas.md",
      fileName: "ideas.md",
      content: "Already organized.",
      frontmatter: {
        ...makeNote().frontmatter,
        id: "ideas",
        title: "Ideas",
      },
    });
    useNoteStore.setState({
      notes: [existing],
      knownFolderPaths: ["/vault/renovation", "/vault/archive"],
    });

    render(<SidebarTools />);

    fireEvent.contextMenu(screen.getByText("renovation"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Convert to Project" }));

    await waitFor(() => {
      expect(useProjectStore.getState().projects.map((project) => project.rootPath)).toEqual([
        "/vault/renovation",
      ]);
    });

    const project = useProjectStore.getState().projects[0];
    expect(project).toBeDefined();
    expect(useNoteStore.getState().selectedNoteId).toBe(project?.mainPageId);
    expect(useNoteStore.getState().notes.some((note) => note.id === project?.mainPageId)).toBe(
      true,
    );

    const kept = useNoteStore.getState().notes.find((note) => note.id === existing.id);
    expect(kept?.filePath).toBe("/vault/renovation/ideas.md");
    expect(kept?.content).toBe("Already organized.");
    const written = vi.mocked(tauriCommands.writeNote).mock.calls.map((call) => call[0]);
    expect(written).not.toContain(existing.filePath);
    expect(tauriCommands.createFolder).not.toHaveBeenCalledWith("/vault/renovation");

    const projectsNav = screen.getByTestId("projects-nav");
    expect(within(projectsNav).getByText("renovation")).toBeInTheDocument();
    expect(screen.getAllByText("renovation")).toHaveLength(1);
    expect(screen.getByText("archive")).toBeInTheDocument();
  });

  it("does not offer conversion for a folder that already contains a project", () => {
    useProjectStore.setState({
      projects: [
        {
          ...kitchen,
          name: "kitchen",
          rootPath: "/vault/home/kitchen",
          metaPath: "/vault/home/kitchen/helm-project.json",
        },
      ],
    });
    useNoteStore.setState({
      notes: [
        makeNote({
          id: "ideas",
          filePath: "/vault/home/kitchen/ideas.md",
          fileName: "ideas.md",
          frontmatter: {
            ...makeNote().frontmatter,
            id: "ideas",
            title: "Ideas",
          },
        }),
        makeNote({
          id: "loose",
          filePath: "/vault/home/loose.md",
          fileName: "loose.md",
          frontmatter: {
            ...makeNote().frontmatter,
            id: "loose",
            title: "Loose",
          },
        }),
      ],
      knownFolderPaths: ["/vault/home", "/vault/home/kitchen"],
    });

    render(<SidebarTools />);

    expect(screen.getAllByText("kitchen")).toHaveLength(1);
    fireEvent.contextMenu(screen.getByText("home"));
    expect(screen.queryByRole("menuitem", { name: "Convert to Project" })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Rename" })).toBeInTheDocument();
  });

  function showKitchenProject() {
    useProjectStore.setState({ projects: [{ ...kitchen, name: "kitchen" }] });
    useNoteStore.setState({
      notes: [
        makeNote({
          id: "ideas",
          filePath: "/vault/kitchen/ideas.md",
          fileName: "ideas.md",
          content: "Tile samples.",
          frontmatter: {
            ...makeNote().frontmatter,
            id: "ideas",
            title: "Ideas",
          },
        }),
      ],
      knownFolderPaths: ["/vault/kitchen", "/vault/archive"],
    });
  }

  it("copies a project folder's path from its menu", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    showKitchenProject();
    render(<SidebarTools />);

    fireEvent.contextMenu(within(screen.getByTestId("projects-nav")).getByText("kitchen"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Copy path" }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith("/vault/kitchen"));
  });

  it("renames a project from the Projects menu and keeps it out of Folders", async () => {
    showKitchenProject();
    render(<SidebarTools />);

    const projectsNav = screen.getByTestId("projects-nav");
    fireEvent.contextMenu(within(projectsNav).getByText("kitchen"));
    expect(screen.getByRole("menuitem", { name: "New Subfolder" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Rename" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Delete" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Convert to Project" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    const input = await screen.findByDisplayValue("kitchen");
    fireEvent.change(input, { target: { value: "pantry" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() =>
      expect(tauriCommands.renameFolder).toHaveBeenCalledWith("/vault/kitchen", "/vault/pantry"),
    );
    expect(useProjectStore.getState().projects[0]?.rootPath).toBe("/vault/pantry");
    expect(useNoteStore.getState().notes[0]?.filePath).toBe("/vault/pantry/ideas.md");
    expect(within(screen.getByTestId("projects-nav")).getByText("pantry")).toBeInTheDocument();
    expect(screen.getAllByText("pantry")).toHaveLength(1);
    expect(screen.queryByText("kitchen")).not.toBeInTheDocument();
    expect(screen.getByText("archive")).toBeInTheDocument();
  });

  it("adds a subfolder on the project and does not list that folder twice", async () => {
    showKitchenProject();
    render(<SidebarTools />);

    fireEvent.contextMenu(within(screen.getByTestId("projects-nav")).getByText("kitchen"));
    fireEvent.click(screen.getByRole("menuitem", { name: "New Subfolder" }));
    const input = await screen.findByPlaceholderText("folder name");
    fireEvent.change(input, { target: { value: "samples" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() =>
      expect(tauriCommands.createFolder).toHaveBeenCalledWith("/vault/kitchen/samples"),
    );
    const projectsNav = screen.getByTestId("projects-nav");
    expect(within(projectsNav).getByText("samples")).toBeInTheDocument();
    expect(screen.getAllByText("samples")).toHaveLength(1);
    expect(within(projectsNav).queryByText("archive")).not.toBeInTheDocument();
    expect(screen.getByText("archive")).toBeInTheDocument();
  });

  it("creates a blank or template note in the chosen project section", async () => {
    useProjectStore.setState({ projects: [kitchen] });
    useNoteStore.setState({
      notes: [
        makeNote({
          id: "tmpl",
          filePath: "/vault/bug.md",
          fileName: "bug.md",
          content: "Steps to reproduce.",
          frontmatter: {
            ...makeNote().frontmatter,
            id: "tmpl",
            title: "Bug report",
            important: true,
            template: true,
          },
        }),
      ],
    });

    render(<SidebarTools />);
    fireEvent.click(screen.getByRole("button", { name: "Expand Kitchen" }));
    const projectsNav = screen.getByTestId("projects-nav");

    fireEvent.click(
      within(projectsNav).getByRole("button", { name: "New note in Kitchen Features" }),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Bug report" }));

    await waitFor(() => expect(tauriCommands.writeNote).toHaveBeenCalledTimes(1));
    const feature = useNoteStore
      .getState()
      .notes.find((note) => note.filePath.startsWith("/vault/kitchen/features/"));
    expect(feature?.frontmatter.title).toBe("Bug report");
    expect(feature?.content).toBe("Steps to reproduce.");
    expect(feature?.frontmatter.template).toBe(false);
    expect(feature?.frontmatter.important).toBe(false);
    expect(feature?.frontmatter.unmanaged).toBeUndefined();
    expect(feature?.frontmatter.state).toBe("Prepare");
    expect(useNoteStore.getState().notes.find((note) => note.id === "tmpl")?.content).toBe(
      "Steps to reproduce.",
    );

    fireEvent.click(
      within(projectsNav).getByRole("button", { name: "New note in Kitchen Context / Docs" }),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Bug report" }));
    await waitFor(() => expect(tauriCommands.writeNote).toHaveBeenCalledTimes(2));
    const context = useNoteStore
      .getState()
      .notes.find((note) => note.filePath.startsWith("/vault/kitchen/context/"));
    expect(context?.frontmatter.title).toBe("Bug report");
    expect(context?.frontmatter.unmanaged).toBe(true);
    expect(context?.frontmatter.state).toBe("");

    fireEvent.click(within(projectsNav).getByRole("button", { name: "New note in Kitchen Bugs" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Blank" }));
    await waitFor(() => expect(tauriCommands.writeNote).toHaveBeenCalledTimes(3));
    const bug = useNoteStore
      .getState()
      .notes.find((note) => note.filePath.startsWith("/vault/kitchen/bugs/"));
    expect(bug?.frontmatter.title).toBe("Untitled");
    expect(bug?.frontmatter.state).toBe("Prepare");
    expect(bug?.frontmatter.unmanaged).toBeUndefined();
    expect(bug?.content).toBe("");
  });

  it("deletes a project from the Projects menu", async () => {
    showKitchenProject();
    useUIStore.setState({ selectedGrouping: { type: "folder", id: "/vault/kitchen" } });
    render(<SidebarTools />);

    fireEvent.contextMenu(within(screen.getByTestId("projects-nav")).getByText("kitchen"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));

    await waitFor(() => expect(tauriCommands.deleteFolder).toHaveBeenCalledWith("/vault/kitchen"));
    expect(useProjectStore.getState().projects).toEqual([]);
    expect(screen.queryByText("kitchen")).not.toBeInTheDocument();
    expect(screen.getByText("archive")).toBeInTheDocument();
    expect(useUIStore.getState().selectedGrouping).toEqual({ type: "all", id: null });
    expect(useNoteStore.getState().notes).toEqual([]);
  });
});
