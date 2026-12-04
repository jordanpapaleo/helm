import { invoke } from "@tauri-apps/api/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useGitSyncStore } from "../store/git-sync";
import { useNoteStore } from "../store/notes";
import type { Note } from "../types/note";
import { snapshotExternalChange, snapshotExternalDelete } from "./external-history";
import { parseNote, serializeNote } from "./note-parser";
import { clearOwnWrites } from "./own-writes";
import { saveNoteContent } from "./save-note";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const ID = "01EXTERNALHISTORY0000001";

function makeNote(content = "Helm body"): Note {
  return {
    id: ID,
    filePath: "/vault/plan.md",
    fileName: "plan.md",
    content,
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
}

function disk(note: Note): { content: string; note: Note } {
  const content = serializeNote(note);
  return { content, note: { ...parseNote(content, note.filePath), vaultId: note.vaultId } };
}

function callsTo(command: string) {
  return vi.mocked(invoke).mock.calls.filter(([name]) => name === command);
}

beforeEach(() => {
  vi.mocked(invoke).mockReset();
  vi.mocked(invoke).mockImplementation(async (command: string) => {
    if (command === "read_note") return serializeNote(makeNote());
    return undefined;
  });
  clearOwnWrites();
  useGitSyncStore.setState({ byVaultId: {}, barrierPaths: [], heldNoteIds: [], heldDrafts: {} });
  useNoteStore.getState().setNotes([]);
  useNoteStore.setState({ vaults: [{ id: "v1", name: "Vault", path: "/vault" }] });
  // Load through the same parse path the vault scanner uses.
  useNoteStore.getState().setNotes([disk(makeNote()).note]);
});

describe("snapshotExternalChange", () => {
  it("snapshots Helm's last-known content once when another process edits the file", () => {
    const before = useNoteStore.getState().notes[0];
    const changed = disk({ ...makeNote("Agent rewrote this"), frontmatter: before.frontmatter });

    snapshotExternalChange(changed.note, changed.content);

    expect(callsTo("snapshot_note_content")).toEqual([
      [
        "snapshot_note_content",
        { vaultPath: "/vault", noteId: ID, content: serializeNote(before) },
      ],
    ]);
  });

  it("snapshots a frontmatter-only external change", () => {
    const before = useNoteStore.getState().notes[0];
    const changed = disk({
      ...before,
      frontmatter: { ...before.frontmatter, tags: ["agent"] },
    });

    snapshotExternalChange(changed.note, changed.content);

    expect(callsTo("snapshot_note_content")).toHaveLength(1);
  });

  it("does not snapshot when the on-disk content matches the store", () => {
    const same = disk(useNoteStore.getState().notes[0]);

    snapshotExternalChange(same.note, same.content);

    expect(callsTo("snapshot_note_content")).toHaveLength(0);
  });

  it("ignores edge newlines the parser adds back", () => {
    const before = useNoteStore.getState().notes[0];
    const padded = disk({ ...before, content: `\n${before.content}\n\n` });

    snapshotExternalChange(padded.note, padded.content);

    expect(callsTo("snapshot_note_content")).toHaveLength(0);
  });

  it("does not snapshot a file Helm has not loaded (new note)", () => {
    const fresh = disk({ ...makeNote("new"), filePath: "/vault/new.md", fileName: "new.md" });

    snapshotExternalChange(fresh.note, fresh.content);

    expect(callsTo("snapshot_note_content")).toHaveLength(0);
  });

  it("does not snapshot when the note's vault is unknown", () => {
    useNoteStore.setState({ vaults: [] });
    const changed = disk(makeNote("Agent rewrote this"));

    snapshotExternalChange(changed.note, changed.content);

    expect(callsTo("snapshot_note_content")).toHaveLength(0);
  });

  it("does not double-snapshot Helm's own save when its watcher echo arrives", async () => {
    const before = useNoteStore.getState().notes[0];

    expect(await saveNoteContent(before, "Typed in Helm")).toBe("saved");
    const [, written] = callsTo("write_note")[0] as [string, { content: string }];
    const echo = { ...parseNote(written.content, before.filePath), vaultId: "v1" };
    snapshotExternalChange(echo, written.content);

    // The save path snapshots the file itself; the echo adds nothing.
    expect(callsTo("snapshot_note")).toHaveLength(1);
    expect(callsTo("snapshot_note_content")).toHaveLength(0);
  });

  it("recognizes Helm's own write even before the store catches up", async () => {
    const before = useNoteStore.getState().notes[0];
    const next = { ...before, frontmatter: { ...before.frontmatter, urgent: true } };
    const { tauriCommands } = await import("./tauri-commands");

    // A frontmatter write whose watcher event lands before updateNote runs.
    await tauriCommands.writeNote(next.filePath, serializeNote(next));
    const echo = disk(next);
    snapshotExternalChange(echo.note, echo.content);

    expect(callsTo("snapshot_note_content")).toHaveLength(0);
  });

  it("never throws when the snapshot command fails", async () => {
    vi.mocked(invoke).mockRejectedValue(new Error("disk full"));
    const changed = disk(makeNote("Agent rewrote this"));

    expect(() => snapshotExternalChange(changed.note, changed.content)).not.toThrow();
    await Promise.resolve();
  });
});

describe("snapshotExternalDelete", () => {
  it("force-snapshots the last-known content when the file disappears externally", () => {
    const before = useNoteStore.getState().notes[0];

    snapshotExternalDelete(before.filePath);

    expect(callsTo("snapshot_note_content")).toEqual([
      [
        "snapshot_note_content",
        { vaultPath: "/vault", noteId: ID, content: serializeNote(before), minAgeSecs: 0 },
      ],
    ]);
  });

  it("does nothing when Helm already removed the note (its own delete or rename)", () => {
    useNoteStore.getState().setNotes([]);

    snapshotExternalDelete("/vault/plan.md");

    expect(callsTo("snapshot_note_content")).toHaveLength(0);
  });
});

describe("snapshotExternalDelete after Helm's own removal", () => {
  it("skips a path Helm deleted itself while the note was still loaded", async () => {
    const { tauriCommands } = await import("./tauri-commands");
    // resolve-duplicates deletes the file before it updates the store.
    await tauriCommands.deleteNote("/vault/plan.md");

    snapshotExternalDelete("/vault/plan.md");

    expect(callsTo("snapshot_note_content")).toHaveLength(0);
  });

  it("skips the old path of a rename Helm made", async () => {
    const { tauriCommands } = await import("./tauri-commands");
    await tauriCommands.renameNote("/vault/plan.md", "/vault/renamed.md");

    snapshotExternalDelete("/vault/plan.md");

    expect(callsTo("snapshot_note_content")).toHaveLength(0);
  });
});

describe("external change after a Helm write", () => {
  it("force-snapshots the version Helm saved when an agent edits 10s later", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const before = useNoteStore.getState().notes[0];
      expect(await saveNoteContent(before, "Typed in Helm")).toBe("saved");
      const [, written] = callsTo("write_note")[0] as [string, { content: string }];

      vi.setSystemTime(Date.now() + 10_000);
      const agent = disk({ ...useNoteStore.getState().notes[0], content: "Agent rewrote this" });
      snapshotExternalChange(agent.note, agent.content);

      // The exact text Helm wrote, forced past the 5-minute window.
      expect(callsTo("snapshot_note_content")).toEqual([
        [
          "snapshot_note_content",
          { vaultPath: "/vault", noteId: ID, content: written.content, minAgeSecs: 0 },
        ],
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("still forces after the own-write echo window has passed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const before = useNoteStore.getState().notes[0];
      await saveNoteContent(before, "Typed in Helm");

      vi.setSystemTime(Date.now() + 10 * 60_000);
      const agent = disk({ ...useNoteStore.getState().notes[0], content: "Agent rewrote this" });
      snapshotExternalChange(agent.note, agent.content);

      const [[, args]] = callsTo("snapshot_note_content") as [string, { minAgeSecs?: number }][];
      expect(args.minAgeSecs).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps normal coalescing for agent edit after agent edit", async () => {
    const { applyChangedFile } = await import("../hooks/useVault");
    const first = disk({ ...useNoteStore.getState().notes[0], content: "Agent edit one" });
    snapshotExternalChange(first.note, first.content);
    await applyChangedFile(first.note);

    const second = disk({ ...useNoteStore.getState().notes[0], content: "Agent edit two" });
    snapshotExternalChange(second.note, second.content);

    // Both use the default 5-minute window, so Rust keeps one snapshot.
    const calls = callsTo("snapshot_note_content") as [string, { minAgeSecs?: number }][];
    expect(calls).toHaveLength(2);
    expect(calls.every(([, args]) => args.minAgeSecs === undefined)).toBe(true);
  });

  it("coalesces an agent edit that follows an agent edit of Helm-saved text", async () => {
    const before = useNoteStore.getState().notes[0];
    await saveNoteContent(before, "Typed in Helm");
    const { applyChangedFile } = await import("../hooks/useVault");
    const first = disk({ ...useNoteStore.getState().notes[0], content: "Agent edit one" });
    snapshotExternalChange(first.note, first.content);
    await applyChangedFile(first.note);
    const second = disk({ ...useNoteStore.getState().notes[0], content: "Agent edit two" });
    snapshotExternalChange(second.note, second.content);

    const calls = callsTo("snapshot_note_content") as [string, { minAgeSecs?: number }][];
    expect(calls.map(([, args]) => args.minAgeSecs)).toEqual([0, undefined]);
  });

  it("forces an external delete of Helm-saved text with the exact written content", async () => {
    const before = useNoteStore.getState().notes[0];
    await saveNoteContent(before, "Typed in Helm");
    const [, written] = callsTo("write_note")[0] as [string, { content: string }];

    snapshotExternalDelete(before.filePath);

    const [[, args]] = callsTo("snapshot_note_content") as [string, { content: string }][];
    expect(args.content).toBe(written.content);
  });
});
