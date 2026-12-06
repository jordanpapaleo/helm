import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useNoteStore } from "../../store/notes";
import { useToastStore } from "../../store/toast";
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

describe("AllNotesTool — no Archive or Trash rows", () => {
  it("leaves Archive and Trash to the left panel footer", () => {
    resetStores();
    render(<SidebarTools />);
    expect(screen.getByRole("button", { name: /^All Notes/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Archive" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Trash" })).not.toBeInTheDocument();
  });
});

describe("AllNotesTool — Copy path", () => {
  function installClipboard(writeText: ReturnType<typeof vi.fn>) {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    resetStores();
    useToastStore.setState({ toasts: [] });
  });

  it("copies a folder's absolute path from its menu", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    installClipboard(writeText);
    render(<SidebarTools />);

    fireEvent.contextMenu(screen.getByText("parent"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Copy path" }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith("/vault/parent"));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("reports a clipboard failure", async () => {
    installClipboard(vi.fn().mockRejectedValue(new Error("denied")));
    render(<SidebarTools />);

    fireEvent.contextMenu(screen.getByText("parent"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Copy path" }));

    await waitFor(() =>
      expect(useToastStore.getState().toasts[0]?.message).toContain("Failed to copy folder path"),
    );
  });
});
