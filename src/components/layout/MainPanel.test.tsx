import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Profiler } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useVault } from "../../hooks/useVault";
import { readEditorDraft, subscribeEditorDrafts } from "../../lib/editor-draft";
import { parseNote, serializeNote } from "../../lib/note-parser";
import { flushPendingSaves } from "../../lib/pending-saves";
import type { Project } from "../../lib/projects";
import { DEFAULT_SETTINGS } from "../../lib/settings";
import { todayDate } from "../../lib/timestamps";
import { useGitSyncStore } from "../../store/git-sync";
import { useNoteStore } from "../../store/notes";
import { useProjectStore } from "../../store/projects";
import { useSettingsStore } from "../../store/settings";
import { useToastStore } from "../../store/toast";
import { useTrashStore } from "../../store/trash";
import { useUIStore } from "../../store/ui";
import type { Note, VaultConfig } from "../../types/note";
import { NoteEditor } from "../editor/NoteEditor";
import { MainPanel } from "./MainPanel";

vi.mock("../../lib/tauri-commands", () => ({
  tauriCommands: {
    writeNote: vi.fn().mockResolvedValue(undefined),
    snapshotNote: vi.fn().mockResolvedValue(undefined),
    deleteNote: vi.fn().mockResolvedValue(undefined),
    deleteAsset: vi.fn().mockResolvedValue(undefined),
    listNoteHistory: vi.fn().mockResolvedValue([]),
    readNote: vi.fn().mockResolvedValue(""),
    renameNote: vi.fn().mockResolvedValue(undefined),
    savePdfDialog: vi.fn().mockResolvedValue(null),
    getVaults: vi.fn().mockResolvedValue([]),
    listNotes: vi.fn().mockResolvedValue([]),
    listFolders: vi.fn().mockResolvedValue([]),
    listProjectFiles: vi.fn().mockResolvedValue([]),
    watchVault: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (p: string) => `asset://${p}`,
  invoke: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({
  confirm: vi.fn().mockResolvedValue(true),
}));

import { listen } from "@tauri-apps/api/event";
import { requestNotePdfExport } from "../../hooks/usePdfExport";
import { tauriCommands } from "../../lib/tauri-commands";

const VAULT: VaultConfig = { id: "v1", name: "Vault", path: "/vault" };

function makeNote(overrides: Partial<Note> = {}): Note {
  return {
    id: "01JPMXYZ123",
    filePath: "/vault/test.md",
    fileName: "test.md",
    content: "Test content",
    vaultId: "v1",
    frontmatter: {
      id: "01JPMXYZ123",
      title: "Test Note",
      created: "2026-03-13",
      updated: "2026-03-13",
      tags: [],
      urgent: false,
      important: false,
      state: "Doing",
      blocked: false,
      links: [],
    },
    ...overrides,
  };
}

function setup(note: Note, markdownMode: boolean) {
  useSettingsStore.setState({
    settings: { ...DEFAULT_SETTINGS, defaultNoteView: markdownMode ? "markdown" : "editor" },
  });
  useNoteStore.setState({
    notes: [note],
    selectedNoteId: note.id,
    vaults: [VAULT],
    activeVaultId: VAULT.id,
  });
  useUIStore.setState({ activeView: "notes", markdownMode });
  return render(<MainPanel />);
}

function HeaderEchoHarness({ onUpdate }: { onUpdate: () => void }) {
  useVault();
  return (
    <Profiler
      id="header"
      onRender={(_id, phase) => {
        if (phase === "update" || phase === "nested-update") onUpdate();
      }}
    >
      <MainPanel />
    </Profiler>
  );
}

describe("MainPanel.handleSave — no-op when content is unchanged", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does not write the note when the markdown textarea is blurred without edits", () => {
    setup(makeNote(), true);
    const textarea = screen.getByDisplayValue("Test content");

    fireEvent.focus(textarea);
    fireEvent.blur(textarea);

    expect(tauriCommands.writeNote).not.toHaveBeenCalled();
    expect(tauriCommands.snapshotNote).not.toHaveBeenCalled();
    expect(useNoteStore.getState().notes[0].frontmatter.updated).toBe("2026-03-13");
  });

  it("treats content differing only by leading/trailing newlines as unchanged", () => {
    setup(makeNote({ content: "Test content" }), true);
    const textarea = screen.getByDisplayValue("Test content");

    // gray-matter reintroduces a leading \n when parsing a file back, so the
    // editor's round-tripped content routinely differs only at the edges.
    fireEvent.change(textarea, { target: { value: "\nTest content\n\n" } });
    fireEvent.blur(textarea);

    expect(tauriCommands.writeNote).not.toHaveBeenCalled();
    expect(useNoteStore.getState().notes[0].frontmatter.updated).toBe("2026-03-13");
  });

  it("does not write the note when the rich editor is blurred without edits", () => {
    setup(makeNote(), false);
    const editorEl = document.querySelector(".ProseMirror");
    expect(editorEl).toBeTruthy();

    fireEvent.blur(editorEl as Element);

    expect(tauriCommands.writeNote).not.toHaveBeenCalled();
    expect(useNoteStore.getState().notes[0].frontmatter.updated).toBe("2026-03-13");
  });

  it("keeps an urgent toggle that lands while a body save is still writing", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const writes: string[] = [];
    vi.mocked(tauriCommands.writeNote).mockImplementation(async (_path, content) => {
      writes.push(content);
      if (writes.length === 1) await gate;
    });
    try {
      setup(makeNote(), true);
      fireEvent.change(screen.getByDisplayValue("Test content"), {
        target: { value: "Test content edited" },
      });
      fireEvent.blur(screen.getByDisplayValue("Test content edited"));
      await waitFor(() => expect(writes).toHaveLength(1));

      fireEvent.click(screen.getByRole("button", { name: "Urgent" }));
      expect(screen.getByRole("button", { name: "Urgent" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );

      release();
      await waitFor(() => expect(writes.length).toBeGreaterThanOrEqual(2));
      expect(useNoteStore.getState().notes[0].content).toContain("Test content edited");
      expect(useNoteStore.getState().notes[0].frontmatter.urgent).toBe(true);
      expect(screen.getByRole("button", { name: "Urgent" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect(writes.at(-1)).toContain("urgent: true");
      expect(writes.at(-1)).toContain("Test content edited");
    } finally {
      release();
      vi.mocked(tauriCommands.writeNote).mockResolvedValue(undefined);
    }
  });

  it("still saves and bumps `updated` for a genuine content edit", async () => {
    setup(makeNote(), true);
    const textarea = screen.getByDisplayValue("Test content");

    fireEvent.change(textarea, { target: { value: "Test content plus a real edit" } });
    await act(async () => {
      fireEvent.blur(textarea);
    });

    expect(tauriCommands.writeNote).toHaveBeenCalledTimes(1);
    const [filePath, serialized] = vi.mocked(tauriCommands.writeNote).mock.calls[0];
    expect(filePath).toBe("/vault/test.md");
    expect(serialized).toContain("Test content plus a real edit");

    // `updated` is a full UTC timestamp now, so assert the shape plus today's
    // date rather than a bare YYYY-MM-DD equality.
    const stamp = useNoteStore.getState().notes[0].frontmatter.updated;
    expect(stamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    expect(stamp.slice(0, 10)).toBe(todayDate());
    expect(tauriCommands.snapshotNote).toHaveBeenCalledTimes(1);
  });

  it("publishes markdown keystrokes to the live draft before the save debounce", () => {
    setup(makeNote(), true);
    const seen: string[] = [];
    const stop = subscribeEditorDrafts(() => {
      const draft = readEditorDraft("01JPMXYZ123");
      if (draft) seen.push(draft);
    });
    fireEvent.change(screen.getByDisplayValue("Test content"), {
      target: { value: "Test content plus a keystroke" },
    });
    expect(readEditorDraft("01JPMXYZ123")).toBe("Test content plus a keystroke");
    expect(seen.at(-1)).toBe("Test content plus a keystroke");
    expect(tauriCommands.writeNote).not.toHaveBeenCalled();
    stop();
  });

  it("still bumps `updated` for an explicit frontmatter edit", async () => {
    setup(makeNote(), true);

    const urgentToggle = screen.getByLabelText("Urgent");
    await act(async () => {
      fireEvent.click(urgentToggle);
    });

    expect(tauriCommands.writeNote).toHaveBeenCalledTimes(1);
    const stamp = useNoteStore.getState().notes[0].frontmatter.updated;
    expect(stamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    expect(stamp.slice(0, 10)).toBe(todayDate());
    expect(useNoteStore.getState().notes[0].frontmatter.urgent).toBe(true);
  });

  it("updates urgent before the heading write resolves", async () => {
    let releaseWrite: () => void = () => {};
    const writeGate = new Promise<void>((resolve) => {
      releaseWrite = resolve;
    });
    vi.mocked(tauriCommands.writeNote).mockImplementation(() => writeGate);

    setup(makeNote(), true);
    const urgent = screen.getByRole("button", { name: "Urgent" });
    const important = screen.getByRole("button", { name: "Important" });
    expect(urgent).toHaveAttribute("aria-pressed", "false");

    try {
      fireEvent.click(urgent);

      expect(urgent).toHaveAttribute("aria-pressed", "true");
      expect(useNoteStore.getState().notes[0].frontmatter.urgent).toBe(true);

      fireEvent.click(important);
      expect(important).toHaveAttribute("aria-pressed", "true");
      expect(useNoteStore.getState().notes[0].frontmatter.important).toBe(true);

      releaseWrite();
      await waitFor(() => expect(tauriCommands.writeNote).toHaveBeenCalledTimes(2));
      expect(urgent).toHaveAttribute("aria-pressed", "true");
      expect(important).toHaveAttribute("aria-pressed", "true");
    } finally {
      releaseWrite();
      vi.mocked(tauriCommands.writeNote).mockResolvedValue(undefined);
    }
  });

  it("reverts urgent and reports the error when the heading write fails", async () => {
    vi.mocked(tauriCommands.writeNote).mockRejectedValueOnce(new Error("disk full"));
    setup(makeNote(), true);

    fireEvent.click(screen.getByRole("button", { name: "Urgent" }));
    expect(screen.getByRole("button", { name: "Urgent" })).toHaveAttribute("aria-pressed", "true");

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Urgent" })).toHaveAttribute(
        "aria-pressed",
        "false",
      );
    });
    expect(useNoteStore.getState().notes[0].frontmatter.urgent).toBe(false);
    expect(
      useToastStore
        .getState()
        .toasts.some((toast) => toast.message.includes("Failed to save frontmatter")),
    ).toBe(true);
  });

  it("keeps a properties edit on screen while the write is still running", async () => {
    const pending: Array<() => void> = [];
    vi.mocked(tauriCommands.writeNote).mockImplementation(
      () =>
        new Promise((resolve) => {
          pending.push(resolve);
        }),
    );
    try {
      const note = makeNote();
      note.frontmatter.deadline = "2026-04-01";
      note.frontmatter.state = "Prepare";
      setup(note, true);

      fireEvent.click(screen.getByRole("button", { name: "Properties" }));
      const deadline = screen.getByLabelText("deadline");
      const headerState = screen.getByRole("combobox", { name: "State" });
      const panelState = screen.getByRole("combobox", { name: "state" });

      fireEvent.change(deadline, { target: { value: "2026-05-02" } });
      fireEvent.blur(deadline);
      expect((deadline as HTMLInputElement).value).toBe("2026-05-02");
      expect(useNoteStore.getState().notes[0].frontmatter.deadline).toBe("2026-05-02");

      fireEvent.change(panelState, { target: { value: "Done" } });
      expect(headerState).toHaveValue("Done");
      expect(panelState).toHaveValue("Done");
      expect((deadline as HTMLInputElement).value).toBe("2026-05-02");
      expect(useNoteStore.getState().notes[0].frontmatter.state).toBe("Done");

      await waitFor(() => expect(tauriCommands.writeNote).toHaveBeenCalledTimes(1));
      expect(screen.getByLabelText("deadline")).toHaveValue("2026-05-02");
      expect(screen.getByRole("combobox", { name: "State" })).toHaveValue("Done");

      pending[0]?.();
      await waitFor(() => expect(tauriCommands.writeNote).toHaveBeenCalledTimes(2));
      pending[1]?.();
      await waitFor(() => expect(useNoteStore.getState().notes[0].frontmatter.state).toBe("Done"));

      expect(screen.getByLabelText("deadline")).toHaveValue("2026-05-02");
      expect(screen.getByRole("combobox", { name: "State" })).toHaveValue("Done");
      expect(screen.getByRole("combobox", { name: "state" })).toHaveValue("Done");
      expect(useNoteStore.getState().notes[0].frontmatter.deadline).toBe("2026-05-02");
    } finally {
      for (const resolve of pending) resolve();
      vi.mocked(tauriCommands.writeNote).mockResolvedValue(undefined);
    }
  });

  it("does not commit the header when the watcher reloads identical content", async () => {
    const base = makeNote();
    const raw = serializeNote(base);
    const parsed = parseNote(raw, base.filePath);
    const echoed: Note = {
      ...parsed,
      id: base.id,
      vaultId: VAULT.id,
      frontmatter: { ...parsed.frontmatter, id: base.id },
    };
    const handlers = new Map<string, Array<(event: { payload: unknown }) => Promise<void>>>();
    vi.mocked(listen).mockImplementation(async (event, handler) => {
      const key = String(event);
      const list = handlers.get(key) ?? [];
      list.push(handler as (event: { payload: unknown }) => Promise<void>);
      handlers.set(key, list);
      return () => {};
    });
    vi.mocked(tauriCommands.getVaults).mockResolvedValue([VAULT]);
    vi.mocked(tauriCommands.readNote).mockResolvedValue(raw);

    useSettingsStore.setState({
      settings: { ...DEFAULT_SETTINGS, defaultNoteView: "markdown" },
    });
    useNoteStore.setState({
      notes: [echoed],
      selectedNoteId: echoed.id,
      vaults: [VAULT],
      activeVaultId: VAULT.id,
    });
    useUIStore.setState({ activeView: "notes", markdownMode: true });

    let commits = 0;
    const view = render(
      <HeaderEchoHarness
        onUpdate={() => {
          commits += 1;
        }}
      />,
    );
    try {
      await waitFor(() => expect(handlers.get("vault-changed")?.length).toBeGreaterThan(0));
      const icons = [...document.querySelectorAll('[data-testid="note-heading"] svg')];
      expect(icons.length).toBeGreaterThan(0);
      commits = 0;

      const reload = handlers.get("vault-changed") ?? [];
      for (let i = 0; i < 50; i++) {
        await act(async () => {
          await Promise.all(reload.map((handler) => handler({ payload: [echoed.filePath] })));
        });
      }

      expect(commits).toBe(0);
      expect(useNoteStore.getState().notes[0]).toBe(echoed);
      const after = [...document.querySelectorAll('[data-testid="note-heading"] svg')];
      expect(after).toHaveLength(icons.length);
      expect(after.every((node, index) => node === icons[index])).toBe(true);
    } finally {
      view.unmount();
      vi.mocked(listen).mockReset();
      vi.mocked(listen).mockResolvedValue(() => {});
      vi.mocked(tauriCommands.readNote).mockReset();
      vi.mocked(tauriCommands.readNote).mockResolvedValue("");
      vi.mocked(tauriCommands.getVaults).mockResolvedValue([]);
    }
  });
});

describe("MainPanel.handleSave — tags are merged, not recomputed", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function savedTags(): string[] {
    return useNoteStore.getState().notes[0].frontmatter.tags;
  }

  async function edit(from: string, to: string) {
    const el = screen.getByDisplayValue(from);
    fireEvent.change(el, { target: { value: to } });
    await act(async () => {
      fireEvent.blur(el);
    });
  }

  // The real data-loss shape: tags set from the property panel, never written
  // as `#tag` in the body. Recomputing from the body wiped all four.
  it("keeps frontmatter-only tags across a content save", async () => {
    const note = makeNote({ content: "Body with no inline tags" });
    note.frontmatter.tags = ["rfl", "rfl/ux", "rfl/phase", "rfl/ios"];
    setup(note, true);

    await edit("Body with no inline tags", "Body with no inline tags, now edited");

    expect(tauriCommands.writeNote).toHaveBeenCalledTimes(1);
    expect(savedTags()).toEqual(["rfl", "rfl/ux", "rfl/phase", "rfl/ios"]);
    const [, serialized] = vi.mocked(tauriCommands.writeNote).mock.calls[0];
    expect(serialized).toContain("rfl/ios");
  });

  it("removes a tag deleted from the body", async () => {
    const note = makeNote({ content: "Plan #work today" });
    note.frontmatter.tags = ["work", "panel-only"];
    setup(note, true);

    await edit("Plan #work today", "Plan today");

    expect(savedTags()).toEqual(["panel-only"]);
  });

  it("adds a tag typed into the body", async () => {
    const note = makeNote({ content: "Plan today" });
    note.frontmatter.tags = ["panel-only"];
    setup(note, true);

    await edit("Plan today", "Plan #work today");

    expect(savedTags()).toEqual(["panel-only", "work"]);
  });

  it("does not resurrect a tag a bulk delete removed from both places", async () => {
    const note = makeNote({ content: "Plan #work today" });
    note.frontmatter.tags = ["work"];
    const view = setup(note, true);

    await act(async () => {
      await useNoteStore.getState().deleteTag("work");
    });
    expect(savedTags()).toEqual([]);
    expect(useNoteStore.getState().notes[0].content).toBe("Plan today");

    // Reopen the note on the rewritten body — the next editor save must not
    // bring the tag back through the merge.
    view.unmount();
    render(<MainPanel />);
    vi.mocked(tauriCommands.writeNote).mockClear();
    await edit("Plan today", "Plan today, edited");

    expect(savedTags()).toEqual([]);
    const [, serialized] = vi.mocked(tauriCommands.writeNote).mock.calls[0];
    expect(serialized).not.toContain("#work");
  });
});

describe("MainPanel properties — removing the last tag", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  async function removeTag(name: string) {
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: `Remove tag ${name}` }));
    });
  }

  it("saves an empty tag list when the last tag is cleared", async () => {
    const note = makeNote({ content: "Plan #work today" });
    note.frontmatter.tags = ["work"];
    setup(note, true);

    await removeTag("work");

    expect(screen.queryByText("#work")).not.toBeInTheDocument();
    expect(useNoteStore.getState().notes[0].frontmatter.tags).toEqual([]);
    expect(useNoteStore.getState().notes[0].content).toBe("Plan today");
    expect(tauriCommands.writeNote).toHaveBeenCalledTimes(1);
    const [, serialized] = vi.mocked(tauriCommands.writeNote).mock.calls[0];
    expect(serialized).toContain("tags: []");
    expect(serialized).not.toContain("#work");
    // Reading the file back unions frontmatter with inline tags. An empty list
    // only sticks once the body no longer contains the tag.
    expect(parseNote(serialized, note.filePath).frontmatter.tags).toEqual([]);
  });

  it("does not bring the removed tag back on the next edit", async () => {
    const note = makeNote({ content: "Plan #work today" });
    note.frontmatter.tags = ["work"];
    setup(note, true);

    await removeTag("work");
    vi.mocked(tauriCommands.writeNote).mockClear();

    const body = screen.getByDisplayValue("Plan today");
    fireEvent.change(body, { target: { value: "Plan today, edited" } });
    await act(async () => {
      fireEvent.blur(body);
    });

    expect(useNoteStore.getState().notes[0].frontmatter.tags).toEqual([]);
    const [, serialized] = vi.mocked(tauriCommands.writeNote).mock.calls[0];
    expect(parseNote(serialized, note.filePath).frontmatter.tags).toEqual([]);
  });

  it("keeps a tag that is still in the field", async () => {
    const note = makeNote({ content: "Plan #work and #home today" });
    note.frontmatter.tags = ["work", "home"];
    setup(note, true);

    await removeTag("work");

    expect(screen.getByText("#home")).toBeInTheDocument();
    expect(useNoteStore.getState().notes[0].frontmatter.tags).toEqual(["home"]);
    expect(useNoteStore.getState().notes[0].content).toBe("Plan and #home today");
    const [, serialized] = vi.mocked(tauriCommands.writeNote).mock.calls[0];
    expect(parseNote(serialized, note.filePath).frontmatter.tags).toEqual(["home"]);
  });

  it("saves an empty list for a frontmatter-only tag and leaves the body alone", async () => {
    const note = makeNote({ content: "No inline tag here" });
    note.frontmatter.tags = ["work"];
    setup(note, true);

    await removeTag("work");

    expect(useNoteStore.getState().notes[0].frontmatter.tags).toEqual([]);
    expect(useNoteStore.getState().notes[0].content).toBe("No inline tag here");
    const [, serialized] = vi.mocked(tauriCommands.writeNote).mock.calls[0];
    expect(serialized).toContain("tags: []");
    expect(parseNote(serialized, note.filePath).frontmatter.tags).toEqual([]);
    expect(tauriCommands.snapshotNote).not.toHaveBeenCalled();
  });

  it("snapshots the on-disk note before a tag edit rewrites the body", async () => {
    const order: string[] = [];
    vi.mocked(tauriCommands.snapshotNote).mockImplementation(async () => {
      order.push("snapshot");
    });
    vi.mocked(tauriCommands.writeNote).mockImplementation(async () => {
      order.push("write");
    });

    const note = makeNote({ content: "- [ ] #work\n- [x] keep" });
    note.frontmatter.tags = ["work"];
    setup(note, true);

    await removeTag("work");

    expect(useNoteStore.getState().notes[0].content).toBe("- [x] keep");
    expect(useNoteStore.getState().notes[0].frontmatter.tags).toEqual([]);
    expect(order).toEqual(["snapshot", "write"]);
    expect(tauriCommands.snapshotNote).toHaveBeenCalledWith("/vault", note.id, note.filePath);
  });

  it("still saves the rewritten body when the snapshot fails", async () => {
    vi.mocked(tauriCommands.snapshotNote).mockRejectedValue(new Error("history unwritable"));
    const note = makeNote({ content: "- #work\n- keep" });
    note.frontmatter.tags = ["work"];
    setup(note, true);

    await removeTag("work");

    expect(useNoteStore.getState().notes[0].content).toBe("- keep");
    expect(useNoteStore.getState().notes[0].frontmatter.tags).toEqual([]);
    expect(tauriCommands.writeNote).toHaveBeenCalledTimes(1);
  });
});

const MARKDOWN_CONTENT = "# Title\n\nSome **bold** words here.";

/**
 * The restore runs inside a requestAnimationFrame so it lands after layout.
 * Frames are captured and flushed by hand rather than waiting on a real one.
 * jsdom also implements none of the geometry ProseMirror reads when it reveals
 * the caret, so the empty list / zero rect a browser returns for an unlaid-out
 * node is supplied — otherwise the real code path throws instead of running.
 */
let frames: FrameRequestCallback[] = [];
const originalElementRects = Element.prototype.getClientRects;
const originalRangeRects = Range.prototype.getClientRects;
const originalRangeBox = Range.prototype.getBoundingClientRect;
const emptyRectList = () => Object.assign([], { item: () => null });
const zeroRect = () =>
  ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0 }) as DOMRect;

function installFrameHarness() {
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
  vi.stubGlobal("cancelAnimationFrame", () => {});
  Element.prototype.getClientRects = emptyRectList as unknown as typeof originalElementRects;
  Range.prototype.getClientRects = emptyRectList as unknown as typeof originalRangeRects;
  Range.prototype.getBoundingClientRect = zeroRect as unknown as typeof originalRangeBox;
}

function removeFrameHarness() {
  vi.unstubAllGlobals();
  Element.prototype.getClientRects = originalElementRects;
  Range.prototype.getClientRects = originalRangeRects;
  Range.prototype.getBoundingClientRect = originalRangeBox;
}

function flushFrames() {
  // Restoring can schedule follow-up work, so drain until quiet.
  for (let guard = 0; guard < 10 && frames.length > 0; guard++) {
    const pending = frames;
    frames = [];
    act(() => {
      for (const cb of pending) cb(0);
    });
  }
}

// TipTap re-renders asynchronously once the editor mounts and takes focus, so the
// toggles are wrapped to keep React's act() bookkeeping quiet.
function clickToggleToEditor() {
  act(() => {
    fireEvent.click(screen.getByTitle("Switch to editor"));
  });
}

function clickToggleToMarkdown() {
  act(() => {
    fireEvent.click(screen.getByTitle("Switch to Markdown"));
  });
}

// Most tests want the whole restore to have happened; the scroll tests need to
// supply layout numbers to the incoming surface first, so they flush by hand.
function toggleToEditor() {
  clickToggleToEditor();
  flushFrames();
}

function toggleToMarkdown() {
  clickToggleToMarkdown();
  flushFrames();
}

// getByDisplayValue collapses whitespace, so it cannot match multi-line markdown.
function textarea(): HTMLTextAreaElement {
  const el = document.querySelector("textarea");
  if (!el) throw new Error("markdown textarea is not mounted");
  return el;
}

describe("MainPanel — the markdown view follows external writes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useGitSyncStore.setState({
      byVaultId: {},
      barrierPaths: [],
      heldNoteIds: [],
      heldDrafts: {},
    });
  });

  // An external write is anything that rewrites the open note's body without
  // going through the textarea: the MCP server, Claude Code, the file watcher,
  // or a bulk tag operation in the store.
  function externalWrite(content: string) {
    act(() => {
      const note = useNoteStore.getState().notes[0];
      useNoteStore.getState().updateNote({ ...note, content });
    });
  }

  it("shows a body that was rewritten underneath it", () => {
    setup(makeNote({ content: "Original body" }), true);

    externalWrite("Rewritten by Claude Code");

    expect(textarea().value).toBe("Rewritten by Claude Code");
  });

  it("does not write the stale body back on blur after an external write", async () => {
    setup(makeNote({ content: "Original body" }), true);

    externalWrite("Rewritten by Claude Code");
    await act(async () => {
      fireEvent.blur(textarea());
    });

    // Blur used to flush the pre-write text, silently reverting the change.
    expect(tauriCommands.writeNote).not.toHaveBeenCalled();
    expect(useNoteStore.getState().notes[0].content).toBe("Rewritten by Claude Code");
  });

  it("ignores its own save coming back around through the store", async () => {
    setup(makeNote({ content: "Original body" }), true);

    fireEvent.change(textarea(), { target: { value: "Original body, edited" } });
    await act(async () => {
      fireEvent.blur(textarea());
    });

    expect(tauriCommands.writeNote).toHaveBeenCalledTimes(1);
    expect(textarea().value).toBe("Original body, edited");
  });

  it("keeps a queued markdown edit when an earlier save lands", async () => {
    let releaseA: () => void = () => {};
    let releaseB: () => void = () => {};
    const gateA = new Promise<void>((resolve) => {
      releaseA = resolve;
    });
    const gateB = new Promise<void>((resolve) => {
      releaseB = resolve;
    });
    let writes = 0;
    vi.mocked(tauriCommands.writeNote).mockImplementation(() => {
      writes += 1;
      return writes === 1 ? gateA : gateB;
    });
    try {
      setup(makeNote({ content: "Original body" }), true);
      fireEvent.change(textarea(), { target: { value: "Body A" } });
      await act(async () => {
        fireEvent.blur(textarea());
      });
      expect(writes).toBe(1);

      fireEvent.change(textarea(), { target: { value: "Body B" } });
      await act(async () => {
        fireEvent.blur(textarea());
      });
      expect(writes).toBe(1);

      await act(async () => {
        releaseA();
      });
      expect(textarea().value).toBe("Body B");

      fireEvent.change(textarea(), { target: { value: `${textarea().value} plus` } });
      await act(async () => {
        fireEvent.blur(textarea());
      });
      await act(async () => {
        releaseB();
      });
      expect(textarea().value).toBe("Body B plus");
      expect(useNoteStore.getState().notes[0].content).toBe("Body B plus");
    } finally {
      releaseA();
      releaseB();
      vi.mocked(tauriCommands.writeNote).mockResolvedValue(undefined);
    }
  });

  it("adopts a bulk tag delete that rewrites the open note", async () => {
    const note = makeNote({ content: "Plan #work today" });
    note.frontmatter.tags = ["work"];
    setup(note, true);

    await act(async () => {
      await useNoteStore.getState().deleteTag("work");
    });

    expect(textarea().value).toBe("Plan today");

    vi.mocked(tauriCommands.writeNote).mockClear();
    await act(async () => {
      fireEvent.blur(textarea());
    });

    // The stale textarea used to blur "#work" straight back onto disk, which is
    // what made the bulk tag delete impossible to validate by hand.
    expect(tauriCommands.writeNote).not.toHaveBeenCalled();
    expect(useNoteStore.getState().notes[0].content).toBe("Plan today");
    expect(useNoteStore.getState().notes[0].frontmatter.tags).toEqual([]);
  });

  it("keeps unsaved local edits rather than discarding them for an external write", () => {
    setup(makeNote({ content: "Original body" }), true);

    // Typing starts a 1s debounce; nothing has reached disk yet.
    fireEvent.change(textarea(), { target: { value: "Half-typed sentence" } });
    externalWrite("Rewritten by Claude Code");

    expect(textarea().value).toBe("Half-typed sentence");
  });

  it("preserves the caret across an adopted external change", () => {
    setup(makeNote({ content: "Original body" }), true);
    const caret = "Original ".length;
    const el = textarea();
    el.focus();
    el.setSelectionRange(caret, caret);

    externalWrite("Original body with more text appended");

    expect(textarea().selectionStart).toBe(caret);
  });

  it("clamps the caret when the external body is shorter", () => {
    setup(makeNote({ content: "Original body" }), true);
    const el = textarea();
    el.focus();
    el.setSelectionRange(13, 13);

    externalWrite("Tiny");

    expect(textarea().value).toBe("Tiny");
    expect(textarea().selectionStart).toBe(4);
  });

  it("still loads the other note's body when switching notes", () => {
    const first = makeNote({ content: "First body" });
    const second = makeNote({
      id: "01JPMXYZ456",
      filePath: "/vault/other.md",
      fileName: "other.md",
      content: "Second body",
      frontmatter: { ...makeNote().frontmatter, id: "01JPMXYZ456", title: "Other" },
    });
    setup(first, true);
    act(() => {
      useNoteStore.setState({ notes: [first, second] });
    });

    act(() => {
      useNoteStore.getState().selectNote(second.id);
    });
    expect(textarea().value).toBe("Second body");

    act(() => {
      useNoteStore.getState().selectNote(first.id);
    });
    expect(textarea().value).toBe("First body");
  });

  it("does not write a markdown edit over a pulled note, and keeps it after leaving", async () => {
    const note = makeNote({ content: "Original body" });
    setup(note, true);

    fireEvent.change(textarea(), { target: { value: "Half-typed sentence" } });
    externalWrite("Pulled from the other computer");

    expect(textarea().value).toBe("Half-typed sentence");
    expect(useGitSyncStore.getState().isHeld(note.id)).toBe(true);

    await act(async () => {
      fireEvent.blur(textarea());
    });
    expect(tauriCommands.writeNote).not.toHaveBeenCalled();
    expect(useNoteStore.getState().notes[0].content).toBe("Pulled from the other computer");

    const pulled = useNoteStore.getState().notes[0];
    const second = makeNote({
      id: "01JPMXYZ456",
      filePath: "/vault/other.md",
      fileName: "other.md",
      content: "Second body",
      frontmatter: { ...makeNote().frontmatter, id: "01JPMXYZ456", title: "Other" },
    });
    act(() => {
      useNoteStore.setState({ notes: [pulled, second] });
      useNoteStore.getState().selectNote(second.id);
    });
    expect(useGitSyncStore.getState().isHeld(note.id)).toBe(false);
    expect(useGitSyncStore.getState().heldDraft(note.id)).toBe("Half-typed sentence");

    act(() => {
      useNoteStore.getState().selectNote(note.id);
    });
    expect(textarea().value).toBe("Half-typed sentence");
    expect(useGitSyncStore.getState().isHeld(note.id)).toBe(false);

    fireEvent.change(textarea(), { target: { value: "Half-typed sentence plus" } });
    await act(async () => {
      fireEvent.blur(textarea());
    });
    expect(tauriCommands.writeNote).toHaveBeenCalled();
    const saved = String(vi.mocked(tauriCommands.writeNote).mock.calls.at(-1)?.[1]);
    expect(saved).toContain("Half-typed sentence plus");
  });
});

describe("MainPanel — cursor position survives the markdown/editor toggle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    installFrameHarness();
  });

  afterEach(removeFrameHarness);

  it("returns the caret to the same word after a markdown → editor → markdown round trip", () => {
    setup(makeNote({ content: MARKDOWN_CONTENT }), true);
    const start = MARKDOWN_CONTENT.indexOf("words");

    const before = textarea();
    before.focus();
    before.setSelectionRange(start, start);

    toggleToEditor();
    expect(document.querySelector(".ProseMirror")).toBeTruthy();

    toggleToMarkdown();
    const after = textarea();
    expect(after.selectionStart).toBe(start);
    // The caret has to be usable, not merely correct.
    expect(document.activeElement).toBe(after);
  });

  it("keeps the caret at the end of the document across the toggle", () => {
    setup(makeNote({ content: MARKDOWN_CONTENT }), true);
    const end = MARKDOWN_CONTENT.length;

    const before = textarea();
    before.setSelectionRange(end, end);

    toggleToEditor();
    toggleToMarkdown();

    expect(textarea().selectionStart).toBe(end);
  });

  it("lands after the heading marker, not before it", () => {
    setup(makeNote({ content: MARKDOWN_CONTENT }), true);
    // "# " has no counterpart in the rich-text view, so the editor only knows
    // "start of the heading text". Coming back it must skip the marker.
    const title = MARKDOWN_CONTENT.indexOf("Title");
    textarea().setSelectionRange(title, title);

    toggleToEditor();
    toggleToMarkdown();

    expect(textarea().selectionStart).toBe(title);
  });

  it("focuses the markdown textarea when arriving from the editor", () => {
    setup(makeNote({ content: MARKDOWN_CONTENT }), false);

    toggleToMarkdown();

    const after = textarea();
    expect(document.activeElement).toBe(after);
    expect(after.selectionStart).toBeGreaterThanOrEqual(0);
  });

  it("does not save the note just because the cursor was restored", () => {
    setup(makeNote({ content: MARKDOWN_CONTENT }), true);
    const start = MARKDOWN_CONTENT.indexOf("bold");
    textarea().setSelectionRange(start, start);

    toggleToEditor();
    toggleToMarkdown();

    expect(tauriCommands.writeNote).not.toHaveBeenCalled();
    expect(tauriCommands.snapshotNote).not.toHaveBeenCalled();
    expect(useNoteStore.getState().notes[0].frontmatter.updated).toBe("2026-03-13");
  });

  it("does not restore a stale cursor when the note changes", () => {
    const first = makeNote({ content: MARKDOWN_CONTENT });
    const second = makeNote({
      id: "01JPMXYZ456",
      filePath: "/vault/other.md",
      fileName: "other.md",
      content: "Another note entirely",
      frontmatter: { ...makeNote().frontmatter, id: "01JPMXYZ456", title: "Other" },
    });
    setup(first, true);
    act(() => {
      useNoteStore.setState({ notes: [first, second] });
    });

    const start = MARKDOWN_CONTENT.indexOf("words");
    textarea().setSelectionRange(start, start);
    toggleToEditor();

    act(() => {
      useNoteStore.getState().selectNote(second.id);
    });

    const other = screen.getByDisplayValue("Another note entirely") as HTMLTextAreaElement;
    expect(other.selectionStart).toBe(0);

    // …and coming back to the first note must not resurrect it either.
    act(() => {
      useNoteStore.getState().selectNote(first.id);
    });
    expect(textarea().selectionStart).toBe(0);
  });

  it("keeps a locked note read-only and toggleable", () => {
    const locked = makeNote({ content: MARKDOWN_CONTENT });
    locked.frontmatter.locked = true;
    setup(locked, true);

    const start = MARKDOWN_CONTENT.indexOf("words");
    textarea().setSelectionRange(start, start);

    toggleToEditor();
    expect(document.querySelector(".ProseMirror")).toBeTruthy();

    toggleToMarkdown();
    const after = textarea();
    expect(after.readOnly).toBe(true);
    expect(after.selectionStart).toBe(start);
    expect(tauriCommands.writeNote).not.toHaveBeenCalled();
  });

  it("sets the selection before focusing, so the browser reveals the caret", () => {
    // Focusing a text control reveals its *cached* selection. Focusing first and
    // then moving the caret leaves the view at the top with the caret off-screen
    // — the original bug. jsdom does no layout, so the ordering is the part that
    // can be pinned here; the scrolling itself was verified in a real browser.
    setup(makeNote({ content: MARKDOWN_CONTENT }), false);
    const select = vi.spyOn(HTMLTextAreaElement.prototype, "setSelectionRange");
    const focus = vi.spyOn(HTMLTextAreaElement.prototype, "focus");

    toggleToMarkdown();

    expect(select).toHaveBeenCalled();
    expect(focus).toHaveBeenCalled();
    expect(select.mock.invocationCallOrder[0]).toBeLessThan(focus.mock.invocationCallOrder[0]);
    select.mockRestore();
    focus.mockRestore();
  });

  it("keeps the find bar working across the toggle", () => {
    setup(makeNote({ content: MARKDOWN_CONTENT }), true);
    fireEvent.keyDown(document, { key: "f", metaKey: true });
    expect(screen.getByPlaceholderText("Find")).toBeTruthy();

    toggleToEditor();
    expect(screen.getByPlaceholderText("Find")).toBeTruthy();

    toggleToMarkdown();
    expect(screen.getByPlaceholderText("Find")).toBeTruthy();
  });
});

/**
 * jsdom performs no layout: every element reports scrollHeight/clientHeight of 0,
 * so nothing ever overflows and no real scrolling can be observed here. What these
 * tests check is the handover *wiring* — that the outgoing surface's position is
 * measured, carried across the toggle, and applied to the incoming surface's
 * scroller using the arithmetic in Voltron's `scroll-fraction`. The layout numbers
 * are supplied by hand. Whether the resulting view looks right to a reader needs a
 * human in the real app.
 */
function stubScroller(
  el: Element,
  { scrollHeight, clientHeight, scrollTop = 0 }: Record<string, number>,
  onScroll?: (value: number) => void,
) {
  let top = scrollTop;
  Object.defineProperty(el, "scrollHeight", { get: () => scrollHeight, configurable: true });
  Object.defineProperty(el, "clientHeight", { get: () => clientHeight, configurable: true });
  Object.defineProperty(el, "scrollTop", {
    get: () => top,
    set: (v: number) => {
      top = v;
      onScroll?.(v);
    },
    configurable: true,
  });
}

// The editor's own wrapper is the scroller, not MainPanel's outer div.
function editorScroller(): Element {
  const el = document.querySelector(".ProseMirror")?.closest(".overflow-y-auto");
  if (!el) throw new Error("editor scroller is not mounted");
  return el;
}

describe("MainPanel — scroll position survives the markdown/editor toggle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    installFrameHarness();
  });

  afterEach(removeFrameHarness);

  it("carries the reading position from the markdown view into the editor", () => {
    setup(makeNote({ content: MARKDOWN_CONTENT }), true);
    // A quarter of the way through the markdown source.
    stubScroller(textarea(), { scrollHeight: 3000, clientHeight: 300, scrollTop: 675 });

    clickToggleToEditor();
    // The rich-text view renders the same document much taller.
    stubScroller(editorScroller(), { scrollHeight: 5100, clientHeight: 300 });
    flushFrames();

    // Same fraction through the document (0.25), not the same pixel offset.
    expect(editorScroller().scrollTop).toBe(1200);
  });

  it("carries the reading position from the editor back into the markdown view", () => {
    setup(makeNote({ content: MARKDOWN_CONTENT }), false);
    stubScroller(editorScroller(), { scrollHeight: 5100, clientHeight: 300, scrollTop: 1200 });

    clickToggleToMarkdown();
    stubScroller(textarea(), { scrollHeight: 3000, clientHeight: 300 });
    flushFrames();

    expect(textarea().scrollTop).toBe(675);
  });

  it("leaves the incoming view alone when the outgoing content did not overflow", () => {
    setup(makeNote({ content: MARKDOWN_CONTENT }), true);
    // Content fits: there is no reading position worth restoring.
    stubScroller(textarea(), { scrollHeight: 300, clientHeight: 300, scrollTop: 0 });

    clickToggleToEditor();
    stubScroller(editorScroller(), { scrollHeight: 5100, clientHeight: 300, scrollTop: 0 });
    flushFrames();

    expect(editorScroller().scrollTop).toBe(0);
  });

  it("restores the view before placing the caret, so the caret reveal wins", () => {
    // The invariant depends on this order: the view is put back first, then the
    // caret is placed, so the browser/ProseMirror only scrolls if the restored
    // view does not already show the caret. Reversing it is what left the user
    // looking at the top of the note with the caret at the bottom.
    setup(makeNote({ content: MARKDOWN_CONTENT }), false);
    stubScroller(editorScroller(), { scrollHeight: 5100, clientHeight: 300, scrollTop: 1200 });

    clickToggleToMarkdown();
    const ta = textarea();
    const order: string[] = [];
    // Record against the element's own scrollTop, which is what the stub defines.
    stubScroller(ta, { scrollHeight: 3000, clientHeight: 300 }, (v) =>
      order.push(`scrollTop=${v}`),
    );
    const select = vi
      .spyOn(HTMLTextAreaElement.prototype, "setSelectionRange")
      .mockImplementation(() => {
        order.push("setSelectionRange");
      });
    const focus = vi.spyOn(HTMLTextAreaElement.prototype, "focus").mockImplementation(() => {
      order.push("focus");
    });

    flushFrames();

    expect(order).toEqual(["scrollTop=675", "setSelectionRange", "focus"]);
    select.mockRestore();
    focus.mockRestore();
  });

  it("does not carry a scroll position across a note switch", () => {
    const first = makeNote({ content: MARKDOWN_CONTENT });
    const second = makeNote({
      id: "01JPMXYZ456",
      filePath: "/vault/other.md",
      fileName: "other.md",
      content: "Another note entirely",
      frontmatter: { ...makeNote().frontmatter, id: "01JPMXYZ456", title: "Other" },
    });
    setup(first, true);
    act(() => {
      useNoteStore.setState({ notes: [first, second] });
    });
    stubScroller(textarea(), { scrollHeight: 3000, clientHeight: 300, scrollTop: 675 });
    clickToggleToEditor();

    act(() => {
      useNoteStore.getState().selectNote(second.id);
    });
    const other = textarea();
    stubScroller(other, { scrollHeight: 3000, clientHeight: 300, scrollTop: 0 });
    flushFrames();

    expect(other.scrollTop).toBe(0);
  });
});

describe("MainPanel archive", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
  });

  it("archives in place and keeps the note open", async () => {
    const note = makeNote();
    note.frontmatter = {
      ...note.frontmatter,
      tags: ["work"],
      links: ["01OTHER"],
      state: "Doing",
    };
    setup(note, true);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Archive note" }));
    });

    const saved = useNoteStore.getState().notes[0];
    expect(saved.id).toBe(note.id);
    expect(saved.filePath).toBe(note.filePath);
    expect(saved.content).toBe(note.content);
    expect(saved.frontmatter.archived).toBe(true);
    expect(saved.frontmatter.state).toBe("Doing");
    expect(saved.frontmatter.tags).toEqual(["work"]);
    expect(saved.frontmatter.links).toEqual(["01OTHER"]);
    expect(useNoteStore.getState().selectedNoteId).toBe(note.id);
    expect(tauriCommands.deleteNote).not.toHaveBeenCalled();
    expect(tauriCommands.writeNote).toHaveBeenCalledWith(
      note.filePath,
      expect.stringContaining("archived: true"),
    );
    expect(screen.getByRole("button", { name: "Unarchive note" })).toBeInTheDocument();
    expect(screen.getByText("Archived")).toBeInTheDocument();
  });

  it("unarchives without changing workflow metadata", async () => {
    const note = makeNote();
    note.frontmatter = { ...note.frontmatter, archived: true, state: "Maintain", tags: ["ref"] };
    setup(note, true);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Unarchive note" }));
    });

    const saved = useNoteStore.getState().notes[0].frontmatter;
    expect(saved.archived).toBe(false);
    expect(saved.state).toBe("Maintain");
    expect(saved.tags).toEqual(["ref"]);
  });

  it("still opens a hidden archived note and withholds the action when locked", () => {
    const note = makeNote();
    note.frontmatter = { ...note.frontmatter, archived: true, locked: true, title: "Old Decision" };
    setup(note, true);

    expect(screen.getByRole("heading", { name: "Old Decision" })).toBeInTheDocument();
    expect(screen.getByText("Archived")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Unarchive note" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Archive note" })).not.toBeInTheDocument();
  });
});

describe("MainPanel title rename", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
  });

  it("renames the file when the header title is saved and keeps the note id", async () => {
    const note = makeNote();
    note.frontmatter = { ...note.frontmatter, tags: ["ai-skills/skill"] };
    setup(note, true);

    expect(screen.getByText("#ai-skills/skill")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Edit title" }));
    const input = screen.getByRole("textbox", { name: "Note title" });
    fireEvent.change(input, { target: { value: "New Title" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(tauriCommands.renameNote).toHaveBeenCalledWith(
        "/vault/test.md",
        "/vault/new-title.md",
      );
    });
    expect(tauriCommands.writeNote).toHaveBeenCalledWith(
      "/vault/test.md",
      expect.stringContaining("New Title"),
    );
    const saved = useNoteStore.getState().notes[0];
    expect(saved.id).toBe(note.id);
    expect(saved.frontmatter.id).toBe(note.id);
    expect(saved.frontmatter.title).toBe("New Title");
    expect(saved.filePath).toBe("/vault/new-title.md");
    expect(saved.fileName).toBe("new-title.md");
    expect(saved.content).toBe(note.content);
    expect(screen.getByRole("heading", { name: "New Title" })).toBeInTheDocument();
  });

  it("keeps the old title when the new file name already belongs to another note", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    useToastStore.setState({ toasts: [] });
    const note = makeNote();
    const other = makeNote({
      id: "01OTHER",
      filePath: "/vault/new-title.md",
      fileName: "new-title.md",
      content: "occupied",
    });
    other.frontmatter = { ...other.frontmatter, id: "01OTHER", title: "Already There" };
    setup(note, true);
    act(() => {
      useNoteStore.getState().setNotes([note, other]);
      useNoteStore.getState().selectNote(note.id);
    });

    fireEvent.click(screen.getByRole("button", { name: "Edit title" }));
    const input = screen.getByRole("textbox", { name: "Note title" });
    fireEvent.change(input, { target: { value: "New Title" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual([
        "Failed to rename note: /vault/new-title.md already has a note",
      ]);
    });
    expect(tauriCommands.writeNote).not.toHaveBeenCalled();
    expect(tauriCommands.renameNote).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Test Note" })).toBeInTheDocument();
    const saved = useNoteStore.getState().notes.find((item) => item.id === note.id);
    expect(saved?.frontmatter.title).toBe("Test Note");
    expect(saved?.filePath).toBe("/vault/test.md");
    expect(useNoteStore.getState().notes.find((item) => item.id === "01OTHER")?.content).toBe(
      "occupied",
    );
  });

  it("does not persist a rejected title from a flag write that was still queued", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    useToastStore.setState({ toasts: [] });
    let releaseFirstWrite: () => void = () => {};
    const firstWrite = new Promise<void>((resolve) => {
      releaseFirstWrite = resolve;
    });
    const writes: Array<{ path: string; content: string }> = [];
    vi.mocked(tauriCommands.writeNote).mockImplementation(async (path, content) => {
      writes.push({ path, content });
      if (writes.length === 1) await firstWrite;
    });

    const note = makeNote();
    const other = makeNote({
      id: "01OTHER",
      filePath: "/vault/new-title.md",
      fileName: "new-title.md",
      content: "occupied",
    });
    other.frontmatter = { ...other.frontmatter, id: "01OTHER", title: "Already There" };
    setup(note, true);
    act(() => {
      useNoteStore.getState().setNotes([note, other]);
      useNoteStore.getState().selectNote(note.id);
    });

    try {
      fireEvent.click(screen.getByRole("button", { name: "Urgent" }));
      await waitFor(() => expect(writes).toHaveLength(1));
      // This flag write stays queued behind the urgent write, so it reads the
      // store only after the title edit. A rejected title must not be there.
      fireEvent.click(screen.getByRole("button", { name: "Important" }));

      fireEvent.click(screen.getByRole("button", { name: "Edit title" }));
      const input = screen.getByRole("textbox", { name: "Note title" });
      fireEvent.change(input, { target: { value: "New Title" } });
      fireEvent.keyDown(input, { key: "Enter" });
      releaseFirstWrite();

      await waitFor(() => expect(writes.length).toBeGreaterThan(1));
      await waitFor(() => {
        expect(
          useNoteStore.getState().notes.find((item) => item.id === note.id)?.frontmatter.title,
        ).toBe("Test Note");
      });

      const saved = useNoteStore.getState().notes.find((item) => item.id === note.id);
      expect(saved?.frontmatter.urgent).toBe(true);
      expect(saved?.frontmatter.important).toBe(true);
      expect(saved?.filePath).toBe("/vault/test.md");
      const persisted = writes.filter((write) => write.path === "/vault/test.md");
      expect(persisted.at(-1)?.content).toContain("title: Test Note");
      expect(persisted.at(-1)?.content).not.toContain("New Title");
      expect(persisted.some((write) => write.content.includes("New Title"))).toBe(false);
    } finally {
      releaseFirstWrite();
      vi.mocked(tauriCommands.writeNote).mockResolvedValue(undefined);
    }
  });

  it("keeps a checkbox change that lands while the title rename is still saving", async () => {
    let releaseRenameWrite: () => void = () => {};
    const renameWriteGate = new Promise<void>((resolve) => {
      releaseRenameWrite = resolve;
    });
    const writes: Array<{ path: string; content: string }> = [];
    vi.mocked(tauriCommands.writeNote).mockImplementation(async (path, content) => {
      writes.push({ path, content });
      if (writes.length === 1) await renameWriteGate;
    });

    const note = makeNote();
    setup(note, true);

    try {
      fireEvent.click(screen.getByRole("button", { name: "Edit title" }));
      const input = screen.getByRole("textbox", { name: "Note title" });
      fireEvent.change(input, { target: { value: "New Title" } });
      // Blur starts the rename. The flush await yields before the file is
      // written, so this click is already in the store when the rename writes.
      fireEvent.blur(input);
      fireEvent.click(screen.getByLabelText("Urgent"));

      await waitFor(() => expect(writes).toHaveLength(1));
      expect(writes[0]?.path).toBe("/vault/test.md");
      expect(writes[0]?.content).toContain("New Title");
      expect(writes[0]?.content).toContain("urgent: true");

      releaseRenameWrite();

      await waitFor(() => {
        const saved = useNoteStore.getState().notes[0];
        expect(saved.frontmatter.title).toBe("New Title");
        expect(saved.frontmatter.urgent).toBe(true);
        expect(saved.filePath).toBe("/vault/new-title.md");
        expect(saved.id).toBe(note.id);
      });

      expect(tauriCommands.renameNote).toHaveBeenCalledWith(
        "/vault/test.md",
        "/vault/new-title.md",
      );
      const followUp = writes[writes.length - 1];
      expect(followUp?.path).toBe("/vault/new-title.md");
      expect(followUp?.content).toContain("New Title");
      expect(followUp?.content).toContain("urgent: true");
      expect(
        writes.some(
          (write) =>
            write.path === "/vault/new-title.md" && write.content.includes("title: Test Note"),
        ),
      ).toBe(false);
    } finally {
      releaseRenameWrite();
      vi.mocked(tauriCommands.writeNote).mockResolvedValue(undefined);
    }
  });

  it("keeps frontmatter a pending save flushed when the title is renamed", async () => {
    const note = makeNote({ content: "Test content" });
    setup(note, true);

    // Leave the body save inside the debounce window. Do not blur the textarea:
    // blur would write before the title snapshot is taken, which hides the bug.
    fireEvent.change(screen.getByDisplayValue("Test content"), {
      target: { value: "Test content #alpha" },
    });
    expect(tauriCommands.writeNote).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Edit title" }));
    const input = screen.getByRole("textbox", { name: "Note title" });
    fireEvent.change(input, { target: { value: "New Title" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(tauriCommands.renameNote).toHaveBeenCalledWith(
        "/vault/test.md",
        "/vault/new-title.md",
      );
    });

    const written = vi
      .mocked(tauriCommands.writeNote)
      .mock.calls.filter(([path]) => path === "/vault/test.md")
      .at(-1)?.[1];
    if (!written) throw new Error("rename did not write the old path");
    const frontmatter = written.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
    const saved = parseNote(written, "/vault/test.md");

    expect(saved.frontmatter.title).toBe("New Title");
    expect(saved.content).toContain("#alpha");
    expect(frontmatter).toContain("alpha");
    expect(saved.frontmatter.updated).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    expect(useNoteStore.getState().notes[0].frontmatter.tags).toContain("alpha");
    expect(useNoteStore.getState().notes[0].filePath).toBe("/vault/new-title.md");
  });

  it("does not rename the file when the title edit is cancelled", () => {
    const note = makeNote();
    setup(note, true);

    fireEvent.click(screen.getByRole("button", { name: "Edit title" }));
    const input = screen.getByRole("textbox", { name: "Note title" });
    fireEvent.change(input, { target: { value: "New Title" } });
    fireEvent.keyDown(input, { key: "Escape" });

    expect(tauriCommands.renameNote).not.toHaveBeenCalled();
    expect(tauriCommands.writeNote).not.toHaveBeenCalled();
    expect(useNoteStore.getState().notes[0].filePath).toBe(note.filePath);
    expect(useNoteStore.getState().notes[0].frontmatter.title).toBe("Test Note");
    expect(useNoteStore.getState().notes[0].id).toBe(note.id);
    expect(screen.getByRole("heading", { name: "Test Note" })).toBeInTheDocument();
  });
});

describe("MainPanel note file identity", () => {
  const original = "/vault/01kx1aket8krs5hvrjsjrwc8rz.md";
  const slug = "/vault/compass.md";

  function installFiles(paths: string[]) {
    const files = new Map(paths.map((path) => [path, "body"]));
    vi.mocked(tauriCommands.readNote).mockImplementation(async (path: string) => {
      const body = files.get(path);
      if (body === undefined) throw new Error(`missing ${path}`);
      return body;
    });
    vi.mocked(tauriCommands.writeNote).mockImplementation(async (path: string, content: string) => {
      files.set(path, content);
    });
    return files;
  }

  afterEach(() => {
    vi.mocked(tauriCommands.readNote).mockResolvedValue("");
    vi.mocked(tauriCommands.writeNote).mockResolvedValue(undefined);
    vi.mocked(tauriCommands.renameNote).mockResolvedValue(undefined);
  });

  it("leaves one file when a queued urgent toggle races a rename", async () => {
    const files = installFiles([original]);
    let releaseRename: () => void = () => {};
    const renameGate = new Promise<void>((resolve) => {
      releaseRename = resolve;
    });
    // The store adopts the slug when renameNote resolves. This gate resolves
    // without moving the original, which is the window that created compass.md.
    vi.mocked(tauriCommands.renameNote).mockImplementation(async () => {
      await renameGate;
    });

    const note = makeNote({
      filePath: original,
      fileName: "01kx1aket8krs5hvrjsjrwc8rz.md",
    });
    note.frontmatter = { ...note.frontmatter, title: "Note" };
    setup(note, true);

    fireEvent.click(screen.getByRole("button", { name: "Edit title" }));
    const input = screen.getByRole("textbox", { name: "Note title" });
    fireEvent.change(input, { target: { value: "Compass" } });
    fireEvent.blur(input);

    await waitFor(() => expect(tauriCommands.renameNote).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Urgent" }));
    releaseRename();

    await waitFor(() => {
      expect(useNoteStore.getState().notes[0].frontmatter.urgent).toBe(true);
      expect(useNoteStore.getState().notes[0].frontmatter.title).toBe("Compass");
    });
    expect([...files.keys()]).toEqual([original]);
    expect(files.get(original)).toContain("urgent: true");
    expect(files.get(original)).not.toContain("deadline:");
    expect(files.has(slug)).toBe(false);
  });

  it("does not create a slug file when a watcher retargets a pending save", async () => {
    const files = installFiles([original]);
    let releaseWrite: () => void = () => {};
    const writeGate = new Promise<void>((resolve) => {
      releaseWrite = resolve;
    });
    let writes = 0;
    vi.mocked(tauriCommands.writeNote).mockImplementation(async (path: string, content: string) => {
      writes += 1;
      if (writes === 1) await writeGate;
      files.set(path, content);
    });

    const note = makeNote({
      filePath: original,
      fileName: "01kx1aket8krs5hvrjsjrwc8rz.md",
    });
    setup(note, true);
    fireEvent.click(screen.getByRole("button", { name: "Urgent" }));
    await waitFor(() => expect(writes).toBe(1));

    const current = useNoteStore.getState().notes[0];
    await act(async () => {
      useNoteStore.getState().updateNote({
        ...current,
        filePath: slug,
        fileName: "compass.md",
      });
    });
    fireEvent.click(screen.getByRole("button", { name: "Important" }));
    releaseWrite();

    await waitFor(() => expect(writes).toBe(2));
    expect([...files.keys()]).toEqual([original]);
    expect(files.get(original)).toContain("important: true");
    expect(files.has(slug)).toBe(false);
    expect(useNoteStore.getState().notes[0].filePath).toBe(original);
  });

  it("writes a pending body save to the original file when the watcher changes the path", async () => {
    const files = installFiles([original]);
    const note = makeNote({
      filePath: original,
      fileName: "01kx1aket8krs5hvrjsjrwc8rz.md",
      content: "Test content",
    });
    setup(note, true);
    const box = document.querySelector("textarea");
    if (!box) throw new Error("missing markdown box");
    fireEvent.change(box, { target: { value: "Test content\u00a0" } });

    const current = useNoteStore.getState().notes[0];
    await act(async () => {
      useNoteStore.getState().updateNote({
        ...current,
        filePath: slug,
        fileName: "compass.md",
      });
    });
    await act(async () => {
      await flushPendingSaves();
    });

    expect([...files.keys()]).toEqual([original]);
    expect(files.get(original)).toContain("\u00a0");
    expect(files.has(slug)).toBe(false);
    expect(useNoteStore.getState().notes[0].filePath).toBe(original);
  });

  it("does not serialize a cleared deadline or team", async () => {
    installFiles(["/vault/test.md"]);
    const note = makeNote();
    note.frontmatter = {
      ...note.frontmatter,
      deadline: "2026-04-01",
      team: "Ada" as unknown as string[],
    };
    setup(note, true);
    vi.mocked(tauriCommands.writeNote).mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Properties" }));

    const deadline = screen.getByLabelText("deadline");
    fireEvent.change(deadline, { target: { value: "" } });
    fireEvent.blur(deadline);
    const team = screen.getByLabelText("team");
    fireEvent.change(team, { target: { value: "" } });
    fireEvent.blur(team);

    await waitFor(() => expect(tauriCommands.writeNote).toHaveBeenCalledTimes(2));
    const yaml = vi.mocked(tauriCommands.writeNote).mock.calls.at(-1)?.[1] ?? "";
    expect(yaml).not.toContain("deadline:");
    expect(yaml).not.toContain("team:");
    expect(useNoteStore.getState().notes[0].frontmatter.deadline).toBeUndefined();
    expect(useNoteStore.getState().notes[0].frontmatter.team).toBeUndefined();
  });
});

describe("MainPanel deleted notes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useTrashStore.setState({ items: [] });
    useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
  });

  function openDeleted() {
    const note = makeNote({ content: "deleted body" });
    note.frontmatter = { ...note.frontmatter, title: "Gone" };
    useNoteStore.setState({
      notes: [],
      selectedNoteId: note.id,
      vaults: [VAULT],
      activeVaultId: VAULT.id,
    });
    useTrashStore.setState({
      items: [{ note, deletedAt: "2026-04-01T00:00:00.000Z" }],
    });
    useUIStore.setState({ activeView: "notes", markdownMode: true });
    useSettingsStore.setState({
      settings: { ...DEFAULT_SETTINGS, defaultNoteView: "markdown" },
    });
    render(<MainPanel />);
    return note;
  }

  it("shows a deleted note on the note screen and restores it", async () => {
    const note = openDeleted();

    expect(screen.getByRole("heading", { name: "Gone" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit title" })).not.toBeInTheDocument();
    expect(screen.getByDisplayValue("deleted body")).toHaveProperty("readOnly", true);
    expect(screen.getByText("This note is in Trash.")).toBeInTheDocument();
    expect(screen.getByLabelText("State")).toBeDisabled();

    fireEvent.change(screen.getByDisplayValue("deleted body"), {
      target: { value: "should not save" },
    });
    fireEvent.blur(screen.getByDisplayValue("deleted body"));
    expect(tauriCommands.writeNote).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    });

    expect(tauriCommands.writeNote).toHaveBeenCalledWith(
      note.filePath,
      expect.stringContaining("deleted body"),
    );
    expect(useTrashStore.getState().items).toEqual([]);
    expect(useNoteStore.getState().notes.map((item) => item.id)).toEqual([note.id]);
    expect(useNoteStore.getState().selectedNoteId).toBe(note.id);
    expect(screen.queryByText("This note is in Trash.")).not.toBeInTheDocument();
  });

  it("removes a deleted note from the note screen when it is deleted permanently", async () => {
    openDeleted();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    });

    expect(useTrashStore.getState().items).toEqual([]);
    expect(useNoteStore.getState().selectedNoteId).toBeNull();
    expect(screen.getByText("Select a note to start editing")).toBeInTheDocument();
    expect(tauriCommands.writeNote).not.toHaveBeenCalled();
  });

  it("does not let find, replace, or formatting commands change a deleted note", async () => {
    const note = openDeleted();

    fireEvent.keyDown(document, { key: "f", metaKey: true });
    expect(screen.getByPlaceholderText("Find")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "f", metaKey: true });
    expect(screen.queryByPlaceholderText("Replace")).not.toBeInTheDocument();

    // Replace is hidden, not disabled, while the note is read-only.
    expect(screen.queryByRole("button", { name: /expand replace/i })).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Replace")).not.toBeInTheDocument();

    const body = screen.getByDisplayValue("deleted body");
    if (!(body instanceof HTMLTextAreaElement)) throw new Error("expected a textarea");
    body.focus();
    body.setSelectionRange(0, "deleted".length);
    fireEvent.keyDown(body, { key: "b", metaKey: true });
    expect(body).toHaveValue("deleted body");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    });
    fireEvent.blur(screen.getByDisplayValue("deleted body"));

    const written = vi.mocked(tauriCommands.writeNote).mock.calls.map((call) => String(call[1]));
    expect(written.length).toBeGreaterThan(0);
    expect(written.every((markdown) => markdown.includes("deleted body"))).toBe(true);
    expect(written.some((markdown) => markdown.includes("**deleted"))).toBe(false);
    expect(useNoteStore.getState().notes.find((item) => item.id === note.id)?.content).toBe(
      "deleted body",
    );
  });

  it("ignores heading and paragraph commands while a deleted note is open in the editor", async () => {
    const handlers = new Map<string, (event: { payload?: unknown }) => void>();
    vi.mocked(listen).mockImplementation(async (event, handler) => {
      handlers.set(String(event), handler as (event: { payload?: unknown }) => void);
      return () => {};
    });

    const note = makeNote({ content: "deleted body" });
    note.frontmatter = { ...note.frontmatter, title: "Gone" };
    useNoteStore.setState({
      notes: [],
      selectedNoteId: note.id,
      vaults: [VAULT],
      activeVaultId: VAULT.id,
    });
    useTrashStore.setState({
      items: [{ note, deletedAt: "2026-04-01T00:00:00.000Z" }],
    });
    useSettingsStore.setState({
      settings: { ...DEFAULT_SETTINGS, defaultNoteView: "editor" },
    });
    useUIStore.setState({ activeView: "notes", markdownMode: false });
    render(<MainPanel />);

    await waitFor(() => expect(handlers.has("format-heading")).toBe(true));
    handlers.get("format-heading")?.({ payload: 1 });
    handlers.get("format-paragraph")?.({});

    const editor = document.querySelector(".ProseMirror");
    expect(editor?.querySelector("h1, h2, h3")).toBeNull();
    expect(editor?.textContent).toContain("deleted body");
    vi.mocked(listen).mockResolvedValue(() => {});
  });

  it("leaves a deleted note in Trash when its path is already used", async () => {
    const deleted = openDeleted();
    const live = makeNote({
      id: "01LIVE0000000000000000001",
      filePath: deleted.filePath,
      fileName: deleted.fileName,
      content: "live body",
    });
    live.frontmatter = { ...live.frontmatter, id: live.id, title: "Live" };
    act(() => {
      useNoteStore.setState({
        notes: [live],
        selectedNoteId: deleted.id,
        vaults: [VAULT],
        activeVaultId: VAULT.id,
      });
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    });

    expect(tauriCommands.writeNote).not.toHaveBeenCalled();
    expect(useTrashStore.getState().items.map((item) => item.note.id)).toEqual([deleted.id]);
    expect(useNoteStore.getState().notes.map((item) => item.content)).toEqual(["live body"]);
  });

  it("leaves a deleted note in Trash when a duplicate-ID copy holds its path", async () => {
    const deleted = openDeleted();
    const keeper = makeNote({ id: "01DUP0000000000000000001", filePath: "/vault/plan.md" });
    keeper.frontmatter = { ...keeper.frontmatter, id: keeper.id };
    const copy = { ...keeper, filePath: deleted.filePath, fileName: deleted.fileName };
    act(() => {
      useNoteStore.getState().setNotes([keeper, copy]);
      useNoteStore.setState({
        selectedNoteId: deleted.id,
        vaults: [VAULT],
        activeVaultId: VAULT.id,
      });
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    });

    expect(tauriCommands.writeNote).not.toHaveBeenCalled();
    expect(useTrashStore.getState().items.map((item) => item.note.id)).toEqual([deleted.id]);
    expect(useNoteStore.getState().duplicateGroups[0]?.copies).toEqual([copy]);
    act(() => useNoteStore.setState({ duplicateGroups: [] }));
  });
});

describe("MainPanel PDF export request", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("runs the existing export for the note the list menu asked for", async () => {
    vi.mocked(tauriCommands.savePdfDialog).mockResolvedValue(null);
    setup(makeNote(), true);
    await act(async () => {
      requestNotePdfExport("01JPMXYZ123");
    });
    await waitFor(() => {
      expect(tauriCommands.savePdfDialog).toHaveBeenCalledWith("Test Note.pdf");
    });
  });
});

describe("NoteEditor markdown mode", () => {
  it("uses the note font variables instead of a fixed monospace face", () => {
    render(<NoteEditor note={makeNote({ content: "hello" })} onSave={vi.fn()} mode="source" />);
    const box = screen.getByRole("textbox", { name: "Markdown source" });
    expect(box).toHaveClass("vt-text", "prose");
  });

  it("refuses Replace while locked and replaces again after unlock", () => {
    vi.useFakeTimers();
    try {
      const onSave = vi.fn();
      const note = makeNote({ content: "deleted body" });
      const find = {
        open: true,
        expanded: true,
        allowReplace: true,
        onExpand: vi.fn(),
        onClose: vi.fn(),
      };
      const view = render(
        <NoteEditor note={note} onSave={onSave} mode="source" locked find={find} />,
      );
      // Read-only: the Replace row is not offered at all.
      expect(screen.queryByPlaceholderText("Replace")).not.toBeInTheDocument();

      view.rerender(<NoteEditor note={note} onSave={onSave} mode="source" find={find} />);
      fireEvent.change(screen.getByPlaceholderText("Find"), { target: { value: "deleted" } });
      fireEvent.change(screen.getByPlaceholderText("Replace"), { target: { value: "replaced" } });
      fireEvent.click(screen.getByRole("button", { name: "Replace All" }));
      act(() => {
        vi.advanceTimersByTime(2000);
      });
      expect(screen.getByDisplayValue("replaced body")).toBeInTheDocument();
      expect(onSave).toHaveBeenCalledWith("replaced body");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("MainPanel — locked project overview", () => {
  const kitchen: Project = {
    id: "01PROJECT0000000000000001",
    name: "Kitchen",
    mainPageId: "01JPMXYZ123",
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
    useProjectStore.setState({ projects: [] });
    useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
  });

  it("does not write overview fields on a locked main page", () => {
    const note = makeNote({
      filePath: "/vault/kitchen/kitchen.md",
      fileName: "kitchen.md",
    });
    note.frontmatter = { ...note.frontmatter, locked: true, unmanaged: true, state: "" };
    useProjectStore.setState({ projects: [kitchen] });
    useSettingsStore.setState({
      settings: { ...DEFAULT_SETTINGS, defaultNoteView: "markdown" },
    });
    useNoteStore.setState({
      notes: [note],
      selectedNoteId: note.id,
      vaults: [VAULT],
      activeVaultId: VAULT.id,
    });
    useUIStore.setState({ activeView: "notes", markdownMode: true });
    render(<MainPanel />);

    const purpose = screen.getByLabelText("Purpose");
    expect(purpose).toBeDisabled();
    fireEvent.change(purpose, { target: { value: "Should not save" } });
    fireEvent.blur(purpose);
    expect(tauriCommands.writeNote).not.toHaveBeenCalled();
  });
});
