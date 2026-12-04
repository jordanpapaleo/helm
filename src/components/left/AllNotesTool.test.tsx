import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useNoteStore } from "../../store/notes";
import { useTrashStore } from "../../store/trash";
import { useUIStore } from "../../store/ui";
import type { Note } from "../../types/note";
import { makeNote, resetStores, SidebarTools, VAULT } from "./test-fixtures";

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

import { confirm } from "@tauri-apps/plugin-dialog";
import { tauriCommands } from "../../lib/tauri-commands";

describe("AllNotesTool — New Subfolder (Bug A)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStores();
  });

  it("keeps the name field when opening it blurs the empty input", () => {
    render(
      <StrictMode>
        <SidebarTools />
      </StrictMode>,
    );

    fireEvent.click(screen.getByRole("button", { name: "New folder" }));
    const input = screen.getByPlaceholderText("folder name");
    fireEvent.blur(input);

    expect(input).toBeInTheDocument();
    expect(tauriCommands.createFolder).not.toHaveBeenCalled();
  });

  it("closes the name field when New folder is clicked again", () => {
    render(<SidebarTools />);

    const button = screen.getByRole("button", { name: "New folder" });
    fireEvent.click(button);
    expect(screen.getByRole("textbox", { name: "Folder name" })).toBeInTheDocument();

    fireEvent.click(button);
    expect(screen.queryByRole("textbox", { name: "Folder name" })).not.toBeInTheDocument();
    expect(tauriCommands.createFolder).not.toHaveBeenCalled();
  });

  it("creates a typed name when New folder is clicked again", async () => {
    render(<SidebarTools />);

    const button = screen.getByRole("button", { name: "New folder" });
    fireEvent.click(button);
    fireEvent.change(screen.getByRole("textbox", { name: "Folder name" }), {
      target: { value: "recipes" },
    });
    fireEvent.click(button);

    await waitFor(() => expect(tauriCommands.createFolder).toHaveBeenCalledWith("/vault/recipes"));
    expect(useNoteStore.getState().knownFolderPaths).toContain("/vault/recipes");
  });

  it("creates a folder from the New folder button on the All Notes row and shows it", async () => {
    render(<SidebarTools />);

    fireEvent.click(screen.getByRole("button", { name: "New folder" }));
    const input = screen.getByRole("textbox", { name: "Folder name" });
    fireEvent.change(input, { target: { value: "recipes" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => expect(tauriCommands.createFolder).toHaveBeenCalledWith("/vault/recipes"));
    expect(useNoteStore.getState().knownFolderPaths).toContain("/vault/recipes");
    expect(screen.getByText("recipes")).toBeInTheDocument();
  });

  it("creates a folder when the vault path has a trailing slash", async () => {
    useNoteStore.setState({
      vaults: [{ ...VAULT, path: "/vault/" }],
      knownFolderPaths: ["/vault/parent"],
    });
    render(<SidebarTools />);

    fireEvent.click(screen.getByRole("button", { name: "New folder" }));
    const input = screen.getByRole("textbox", { name: "Folder name" });
    fireEvent.change(input, { target: { value: "recipes" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => expect(tauriCommands.createFolder).toHaveBeenCalledWith("/vault/recipes"));
    expect(screen.getByText("recipes")).toBeInTheDocument();
  });

  it("cancels an empty name on Escape without creating a folder", () => {
    render(<SidebarTools />);

    fireEvent.click(screen.getByRole("button", { name: "New folder" }));
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Folder name" }), { key: "Escape" });

    expect(screen.queryByRole("textbox", { name: "Folder name" })).not.toBeInTheDocument();
    expect(tauriCommands.createFolder).not.toHaveBeenCalled();
  });

  it("creates a folder when the name field is left with text", async () => {
    render(<SidebarTools />);

    fireEvent.click(screen.getByRole("button", { name: "New folder" }));
    const input = screen.getByRole("textbox", { name: "Folder name" });
    fireEvent.change(input, { target: { value: "  recipes  " } });
    fireEvent.blur(input);

    await waitFor(() => expect(tauriCommands.createFolder).toHaveBeenCalledWith("/vault/recipes"));
    await waitFor(() =>
      expect(screen.queryByRole("textbox", { name: "Folder name" })).not.toBeInTheDocument(),
    );
  });

  it("renders an inline input under a non-root folder and creates the subfolder", async () => {
    render(<SidebarTools />);

    const folder = screen.getByText("parent");
    fireEvent.contextMenu(folder);

    fireEvent.click(screen.getByText("New Subfolder"));

    // Input appears (childless folder is expanded to show it).
    const input = await screen.findByPlaceholderText("folder name");

    fireEvent.change(input, { target: { value: "child" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() =>
      expect(tauriCommands.createFolder).toHaveBeenCalledWith("/vault/parent/child"),
    );

    // Optimistic store update makes the new empty folder visible immediately.
    expect(useNoteStore.getState().knownFolderPaths).toContain("/vault/parent/child");
    await waitFor(() => expect(screen.getByText("child")).toBeInTheDocument());
  });
});

describe("AllNotesTool — Folder Rename (Bug B)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStores();
    useNoteStore.setState({ notes: [makeNote()] });
  });

  it("renames a folder and rewrites child note paths", async () => {
    render(<SidebarTools />);

    fireEvent.contextMenu(screen.getByText("parent"));
    fireEvent.click(screen.getByText("Rename"));

    const input = await screen.findByDisplayValue("parent");
    fireEvent.change(input, { target: { value: "renamed" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() =>
      expect(tauriCommands.renameFolder).toHaveBeenCalledWith("/vault/parent", "/vault/renamed"),
    );

    await waitFor(() =>
      expect(useNoteStore.getState().notes[0].filePath).toBe("/vault/renamed/note.md"),
    );
    expect(useNoteStore.getState().knownFolderPaths).toContain("/vault/renamed");
  });
});

describe("AllNotesTool — New Note Here", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStores();
  });

  it("offers Blank and templates, and creates the chosen template in that folder", async () => {
    useNoteStore.setState({
      notes: [
        makeNote({
          id: "tmpl",
          filePath: "/other/bug.md",
          fileName: "bug.md",
          content: "template body",
          vaultId: "v-other",
          frontmatter: {
            id: "tmpl",
            title: "Bug report",
            created: "2026-01-01",
            updated: "2026-01-01",
            tags: ["eng"],
            urgent: false,
            important: true,
            state: "Prepare",
            blocked: false,
            links: [],
            template: true,
          },
        }),
      ],
      vaults: [VAULT, { id: "v-other", name: "Other", path: "/other" }],
    });
    render(<SidebarTools />);

    fireEvent.contextMenu(screen.getByText("parent"));
    fireEvent.click(screen.getByRole("menuitem", { name: "New Note Here" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Bug report" }));

    await waitFor(() => expect(tauriCommands.writeNote).toHaveBeenCalledTimes(1));
    const [filePath, raw] = vi.mocked(tauriCommands.writeNote).mock.calls[0] ?? [];
    expect(filePath?.startsWith("/vault/parent/")).toBe(true);
    expect(filePath).not.toContain("/other/");
    expect(raw).toContain("template body");
    expect(raw).toContain("title: Bug report");
    expect(raw).toContain("template: false");
    expect(raw).not.toContain("important: true");
    expect(raw).toMatch(/^important: false$/m);
    expect(useNoteStore.getState().notes.find((n) => n.id === "tmpl")?.content).toBe(
      "template body",
    );
  });

  it("refreshes an open submenu when a template is renamed, unflagged, or deleted", async () => {
    const template = makeNote({
      id: "tmpl",
      filePath: "/other/bug.md",
      fileName: "bug.md",
      content: "template body",
      vaultId: "v-other",
      frontmatter: {
        id: "tmpl",
        title: "Bug report",
        created: "2026-01-01",
        updated: "2026-01-01",
        tags: ["eng"],
        urgent: false,
        important: false,
        state: "Prepare",
        blocked: false,
        template: true,
      },
    });
    useNoteStore.setState({
      notes: [template],
      vaults: [VAULT, { id: "v-other", name: "Other", path: "/other" }],
    });
    render(<SidebarTools />);

    fireEvent.contextMenu(screen.getByText("parent"));
    fireEvent.click(screen.getByRole("menuitem", { name: "New Note Here" }));
    expect(screen.getByRole("menuitem", { name: "Bug report" })).toBeInTheDocument();

    const renamed = {
      ...template,
      frontmatter: { ...template.frontmatter, title: "Defect" },
    };
    await act(async () => {
      useNoteStore.setState({ notes: [renamed] });
    });
    expect(screen.queryByRole("menuitem", { name: "Bug report" })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Defect" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("menuitem", { name: "Defect" }));
    await waitFor(() => expect(tauriCommands.writeNote).toHaveBeenCalledTimes(1));
    const [, renamedRaw] = vi.mocked(tauriCommands.writeNote).mock.calls[0] ?? [];
    expect(renamedRaw).toContain("title: Defect");
    expect(renamedRaw).toContain("template body");

    fireEvent.contextMenu(screen.getByText("parent"));
    fireEvent.click(screen.getByRole("menuitem", { name: "New Note Here" }));
    await act(async () => {
      useNoteStore.setState({
        notes: useNoteStore
          .getState()
          .notes.map((note) =>
            note.id === "tmpl"
              ? { ...note, frontmatter: { ...note.frontmatter, template: false } }
              : note,
          ),
      });
    });
    expect(screen.queryByRole("menuitem", { name: "Defect" })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Blank" })).toBeInTheDocument();

    await act(async () => {
      useNoteStore.setState({
        notes: useNoteStore.getState().notes.filter((note) => note.id !== "tmpl"),
      });
    });
    expect(screen.queryByRole("menuitem", { name: "Defect" })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Blank" })).toBeInTheDocument();
  });
});

describe("AllNotesTool — archive and trash", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStores();
    useUIStore.setState({
      activeView: "dashboard",
      selectedGrouping: { type: "all", id: null },
    });
    useTrashStore.setState({ items: [] });
    vi.mocked(confirm).mockResolvedValue(true);
  });

  function listed(id: string, title: string, archived = false): Note {
    const base = makeNote();
    return {
      ...base,
      id,
      filePath: `/vault/${id}.md`,
      fileName: `${id}.md`,
      content: `${title} body`,
      frontmatter: { ...base.frontmatter, id, title, archived },
    };
  }

  it("opens archived notes from an archive icon and shows how many there are", () => {
    useNoteStore.setState({
      notes: [listed("live", "Live"), listed("old", "Old", true)],
    });
    render(<SidebarTools />);

    const archive = screen.getByRole("button", { name: "Archive" });
    expect(archive).toHaveTextContent("1");
    fireEvent.click(archive);
    expect(useUIStore.getState().activeView).toBe("notes");
    expect(useUIStore.getState().selectedGrouping).toEqual({ type: "archive", id: null });
  });

  it("restores every trashed note from the trash icon menu", async () => {
    const alpha = listed("a", "Alpha");
    const beta = listed("b", "Beta");
    useTrashStore.setState({
      items: [
        { note: alpha, deletedAt: "2026-04-01T00:00:00.000Z" },
        { note: beta, deletedAt: "2026-04-02T00:00:00.000Z" },
      ],
    });
    render(<SidebarTools />);

    fireEvent.contextMenu(screen.getByRole("button", { name: "Trash" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Restore all" }));

    await waitFor(() => expect(useTrashStore.getState().items).toEqual([]));
    expect(tauriCommands.writeNote).toHaveBeenCalledWith(
      "/vault/a.md",
      expect.stringContaining("Alpha"),
    );
    expect(tauriCommands.writeNote).toHaveBeenCalledWith(
      "/vault/b.md",
      expect.stringContaining("Beta"),
    );
    expect(
      useNoteStore
        .getState()
        .notes.map((note) => note.id)
        .sort(),
    ).toEqual(["a", "b"]);
  });

  it("keeps a second snapshot in Trash when Restore all would overwrite its path", async () => {
    const newest = listed("new", "Newest");
    const older = listed("old", "Older");
    newest.content = "newest body";
    older.filePath = newest.filePath;
    older.fileName = newest.fileName;
    older.content = "older body that must survive";
    useTrashStore.setState({
      items: [
        { note: newest, deletedAt: "2026-04-02T00:00:00.000Z" },
        { note: older, deletedAt: "2026-04-01T00:00:00.000Z" },
      ],
    });
    render(<SidebarTools />);

    fireEvent.contextMenu(screen.getByRole("button", { name: "Trash" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Restore all" }));

    await waitFor(() => expect(tauriCommands.writeNote).toHaveBeenCalledTimes(1));
    expect(tauriCommands.writeNote).toHaveBeenCalledWith(
      newest.filePath,
      expect.stringContaining("newest body"),
    );
    const written = vi.mocked(tauriCommands.writeNote).mock.calls.map((call) => String(call[1]));
    expect(written.some((markdown) => markdown.includes("older body that must survive"))).toBe(
      false,
    );
    expect(useNoteStore.getState().notes.map((note) => note.id)).toEqual(["new"]);
    expect(useTrashStore.getState().items.map((item) => item.note.content)).toEqual([
      "older body that must survive",
    ]);
  });

  it("does not overwrite a live note when Restore all hits its path", async () => {
    const live = listed("live", "Live");
    live.content = "live body";
    const trashed = listed("gone", "Gone");
    trashed.filePath = live.filePath;
    trashed.fileName = live.fileName;
    trashed.content = "trashed body";
    useNoteStore.setState({ notes: [live] });
    useTrashStore.setState({
      items: [{ note: trashed, deletedAt: "2026-04-01T00:00:00.000Z" }],
    });
    render(<SidebarTools />);

    fireEvent.contextMenu(screen.getByRole("button", { name: "Trash" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Restore all" }));

    await waitFor(() =>
      expect(useTrashStore.getState().items.map((item) => item.note.id)).toEqual(["gone"]),
    );
    expect(tauriCommands.writeNote).not.toHaveBeenCalled();
    expect(useNoteStore.getState().notes.map((note) => note.content)).toEqual(["live body"]);
    expect(useTrashStore.getState().items[0]?.note.content).toBe("trashed body");
  });

  it("does not overwrite a duplicate-ID copy when Restore all hits its path", async () => {
    const keeper = listed("dup", "Plan");
    const copy = { ...listed("dup", "Plan"), filePath: "/vault/plan copy.md" };
    copy.content = "copy body";
    const trashed = listed("gone", "Gone");
    trashed.filePath = copy.filePath;
    trashed.fileName = "plan copy.md";
    useNoteStore.getState().setNotes([keeper, copy]);
    useTrashStore.setState({
      items: [{ note: trashed, deletedAt: "2026-04-01T00:00:00.000Z" }],
    });
    render(<SidebarTools />);

    fireEvent.contextMenu(screen.getByRole("button", { name: "Trash" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Restore all" }));

    await waitFor(() =>
      expect(useTrashStore.getState().items.map((item) => item.note.id)).toEqual(["gone"]),
    );
    expect(tauriCommands.writeNote).not.toHaveBeenCalled();
    expect(useNoteStore.getState().duplicateGroups[0]?.copies).toEqual([copy]);
    useNoteStore.setState({ duplicateGroups: [] });
  });

  it("permanently deletes every trashed note after confirmation", async () => {
    const alpha = listed("a", "Alpha");
    useNoteStore.setState({ selectedNoteId: "a" });
    useTrashStore.setState({
      items: [{ note: alpha, deletedAt: "2026-04-01T00:00:00.000Z" }],
    });
    render(<SidebarTools />);

    fireEvent.contextMenu(screen.getByRole("button", { name: "Trash" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete all" }));

    await waitFor(() => expect(useTrashStore.getState().items).toEqual([]));
    expect(confirm).toHaveBeenCalled();
    expect(tauriCommands.writeNote).not.toHaveBeenCalled();
    expect(useNoteStore.getState().selectedNoteId).toBeNull();
  });

  it("leaves trash in place when delete all is cancelled", async () => {
    vi.mocked(confirm).mockResolvedValueOnce(false);
    const alpha = listed("a", "Alpha");
    useTrashStore.setState({
      items: [{ note: alpha, deletedAt: "2026-04-01T00:00:00.000Z" }],
    });
    render(<SidebarTools />);

    fireEvent.contextMenu(screen.getByRole("button", { name: "Trash" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete all" }));

    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(useTrashStore.getState().items).toHaveLength(1);
  });
});
