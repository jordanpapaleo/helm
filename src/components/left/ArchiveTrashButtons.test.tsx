import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useNoteStore } from "../../store/notes";
import { useTrashStore } from "../../store/trash";
import { useUIStore } from "../../store/ui";
import type { Note } from "../../types/note";
import { ArchiveTrashButtons } from "./ArchiveTrashButtons";
import { makeNote, resetStores } from "./test-fixtures";

vi.mock("../../lib/tauri-commands", () => ({
  tauriCommands: {
    writeNote: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({
  confirm: vi.fn().mockResolvedValue(true),
}));

import { confirm } from "@tauri-apps/plugin-dialog";
import { tauriCommands } from "../../lib/tauri-commands";

describe("ArchiveTrashButtons", () => {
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

  it("opens archived notes from an archive icon, with the count in its tooltip", () => {
    useNoteStore.setState({
      notes: [listed("live", "Live"), listed("old", "Old", true)],
    });
    render(<ArchiveTrashButtons />);

    const archive = screen.getByRole("button", { name: "Archive" });
    expect(archive).toHaveAttribute("title", "Archive (1)");
    expect(archive).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(archive);
    expect(useUIStore.getState().activeView).toBe("notes");
    expect(useUIStore.getState().selectedGrouping).toEqual({ type: "archive", id: null });
    expect(screen.getByRole("button", { name: "Archive" })).toHaveAttribute("aria-pressed", "true");
  });

  it("opens Trash, shows it active, and puts the count in the tooltip", () => {
    useTrashStore.setState({
      items: [{ note: listed("a", "Alpha"), deletedAt: "2026-04-01T00:00:00.000Z" }],
    });
    render(<ArchiveTrashButtons />);

    const trash = screen.getByRole("button", { name: "Trash" });
    expect(trash).toHaveAttribute("title", "Trash (1)");
    fireEvent.click(trash);
    expect(useUIStore.getState().selectedGrouping).toEqual({ type: "trash", id: null });
    expect(screen.getByRole("button", { name: "Trash" })).toHaveAttribute("aria-pressed", "true");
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
    render(<ArchiveTrashButtons />);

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
    render(<ArchiveTrashButtons />);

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
    render(<ArchiveTrashButtons />);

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
    render(<ArchiveTrashButtons />);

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
    render(<ArchiveTrashButtons />);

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
    render(<ArchiveTrashButtons />);

    fireEvent.contextMenu(screen.getByRole("button", { name: "Trash" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete all" }));

    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(useTrashStore.getState().items).toHaveLength(1);
  });
});
