import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { serializeNote } from "../lib/note-parser";
import type { Note } from "../types/note";

type Handler = (event: { payload: unknown }) => unknown;
const handlers = new Map<string, Handler>();

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (event: string, handler: Handler) => {
    handlers.set(event, handler);
    return () => handlers.delete(event);
  }),
}));

const ID = "01VAULTHISTORY0000000001";
const before: Note = {
  id: ID,
  filePath: "/vault/plan.md",
  fileName: "plan.md",
  content: "Helm body",
  vaultId: "v1",
  frontmatter: {
    id: ID,
    title: "Plan",
    created: "2026-07-01T00:00:00Z",
    updated: "2026-07-01T00:00:00Z",
    tags: [],
    urgent: false,
    important: false,
    state: "Doing",
    blocked: false,
  },
};
let onDisk = serializeNote(before);
const snapshotNoteContent = vi.fn().mockResolvedValue(undefined);

vi.mock("../lib/tauri-commands", () => ({
  tauriCommands: {
    getVaults: vi.fn().mockResolvedValue([{ id: "v1", name: "vault", path: "/vault" }]),
    getVaultPath: vi.fn().mockResolvedValue(null),
    listNotes: vi.fn(async () => [
      { path: "/vault/plan.md", fileName: "plan.md", content: onDisk },
    ]),
    listFolders: vi.fn().mockResolvedValue([]),
    listProjectFiles: vi.fn().mockResolvedValue([]),
    watchVault: vi.fn().mockResolvedValue(undefined),
    readNote: vi.fn(async () => onDisk),
    writeNote: vi.fn().mockResolvedValue(undefined),
    snapshotNoteContent: (...args: unknown[]) => snapshotNoteContent(...args),
  },
}));

vi.mock("../lib/git-sync-runtime", () => ({
  startupVault: vi.fn().mockResolvedValue(undefined),
  noteVaultMutated: vi.fn(),
}));

import { useNoteStore } from "../store/notes";
import { useVault } from "./useVault";

async function mount() {
  const { result } = renderHook(() => useVault());
  await waitFor(() => expect(result.current.loading).toBe(false));
  await waitFor(() => expect(handlers.has("vault-note-deleted")).toBe(true));
}

describe("useVault keeps history for external changes", () => {
  beforeEach(() => {
    handlers.clear();
    snapshotNoteContent.mockClear();
    onDisk = serializeNote(before);
    useNoteStore.setState({ notes: [], duplicateGroups: [], vaults: [] });
  });

  it("snapshots the loaded version before applying an external edit", async () => {
    await mount();
    const loaded = serializeNote(useNoteStore.getState().notes[0]);
    onDisk = serializeNote({ ...before, content: "Agent rewrote this" });

    await handlers.get("vault-changed")?.({ payload: ["/vault/plan.md"] });

    expect(snapshotNoteContent).toHaveBeenCalledTimes(1);
    expect(snapshotNoteContent).toHaveBeenCalledWith("/vault", ID, loaded, undefined);
    expect(useNoteStore.getState().notes[0].content.trim()).toBe("Agent rewrote this");
  });

  it("does not snapshot a watcher event whose content is unchanged", async () => {
    await mount();

    await handlers.get("vault-changed")?.({ payload: ["/vault/plan.md"] });

    expect(snapshotNoteContent).not.toHaveBeenCalled();
  });

  it("force-snapshots a note deleted by another process", async () => {
    await mount();
    const loaded = serializeNote(useNoteStore.getState().notes[0]);

    await handlers.get("vault-note-deleted")?.({ payload: ["/vault/plan.md"] });

    expect(snapshotNoteContent).toHaveBeenCalledWith("/vault", ID, loaded, 0);
    expect(useNoteStore.getState().notes).toHaveLength(0);
  });
});
