import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../../lib/settings";
import { useNoteStore } from "../../store/notes";
import { useSettingsStore } from "../../store/settings";
import { useUIStore } from "../../store/ui";
import type { Note } from "../../types/note";
import { TagsTool } from "./TagsTool";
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

describe("Left tools — archived note counts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStores();
    useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
  });

  function listed(id: string, title: string, tags: string[], archived = false): Note {
    const base = makeNote();
    return {
      ...base,
      id,
      filePath: `/vault/${id}.md`,
      fileName: `${id}.md`,
      frontmatter: { ...base.frontmatter, id, title, tags, archived },
    };
  }

  it("omits archived notes from vault, all-notes, and tag counts", () => {
    useNoteStore.setState({
      notes: [listed("live", "Live", ["home"]), listed("old", "Old", ["work"], true)],
    });
    render(<SidebarTools />);

    const allNotes = screen.getByText("All Notes").parentElement;
    expect(allNotes).toHaveTextContent("1");
    expect(screen.getByText("home")).toBeInTheDocument();
    expect(screen.queryByText("work")).not.toBeInTheDocument();
  });

  it("counts archived notes when the setting is on", () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, showArchivedNotes: true } });
    useNoteStore.setState({
      notes: [listed("live", "Live", ["home"]), listed("old", "Old", ["work"], true)],
    });
    render(<SidebarTools />);

    expect(screen.getByText("All Notes").parentElement).toHaveTextContent("2");
    expect(screen.getByText("work")).toBeInTheDocument();
  });
});

describe("TagsTool — context menu", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStores();
    useUIStore.setState({ selectedGrouping: { type: "tag", id: "work/old" } });
  });

  function tagged(): Note {
    const base = makeNote();
    return { ...base, frontmatter: { ...base.frontmatter, tags: ["work/old"] } };
  }

  it("renames a nested tag by its leaf and follows the selection", async () => {
    const renameTag = vi.fn().mockResolvedValue(undefined);
    useNoteStore.setState({ notes: [tagged()], renameTag });
    render(<TagsTool />);

    fireEvent.contextMenu(screen.getByText("old"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename Tag" }));
    const input = await screen.findByDisplayValue("old");
    fireEvent.change(input, { target: { value: "new" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => expect(renameTag).toHaveBeenCalledWith("work/old", "work/new"));
    await waitFor(() =>
      expect(useUIStore.getState().selectedGrouping).toEqual({ type: "tag", id: "work/new" }),
    );
  });

  it("deletes a tag after confirming and clears its selection", async () => {
    const deleteTag = vi.fn().mockResolvedValue(undefined);
    useNoteStore.setState({ notes: [tagged()], deleteTag });
    render(<TagsTool />);

    fireEvent.contextMenu(screen.getByText("old"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete Tag" }));

    await waitFor(() => expect(deleteTag).toHaveBeenCalledWith("work/old"));
    await waitFor(() =>
      expect(useUIStore.getState().selectedGrouping).toEqual({ type: "all", id: null }),
    );
  });
});
