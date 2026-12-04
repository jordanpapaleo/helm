import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { resetChats } from "../../lib/chat";
import { registerEditorDraft } from "../../lib/editor-draft";
import { useGitSyncStore } from "../../store/git-sync";
import { useNoteStore } from "../../store/notes";
import { NO_NOTE_TAB, pinNoteToSide, usePinnedPanelStore } from "../../store/pinned-panel";
import { helmRightDock } from "../../store/right-dock";
import { useUIStore } from "../../store/ui";
import type { Note } from "../../types/note";
import { RightPanel } from "./RightPanel";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
// The real xterm runs here (it lives in Voltron's dependencies); give jsdom what it needs.
window.matchMedia ??= ((query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addListener() {},
  removeListener() {},
  addEventListener() {},
  removeEventListener() {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;

vi.mock("../../lib/tauri-commands", () => ({
  tauriCommands: {},
}));
vi.mock("../../lib/mermaid", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/mermaid")>()),
  renderMermaid: vi.fn().mockResolvedValue("<svg></svg>"),
}));

function makeNote(id: string, title: string, content: string): Note {
  return {
    id,
    filePath: `/vault/${id}.md`,
    fileName: `${id}.md`,
    content,
    vaultId: "vault",
    frontmatter: {
      id,
      title,
      created: "2026-10-20T00:00:00Z",
      updated: "2026-10-20T00:00:00Z",
      tags: [],
      urgent: false,
      important: false,
      state: "Prepare",
      blocked: false,
      links: [],
    },
  };
}

const todo = makeNote("todo", "Todo", "- [ ] Buy milk\n- [x] Outline the chapter");
const reference = makeNote("reference", "Reference", "The vault password hint is the first ship.");
const draft = makeNote("draft", "Draft", "Working draft.");

beforeEach(() => {
  localStorage.clear();
  for (const group of Object.values(helmRightDock.getState().groups)) {
    for (const tab of group.tabs) helmRightDock.closeTab(tab.id);
  }
  usePinnedPanelStore.setState({ noteIds: [], activeId: NO_NOTE_TAB });
  useNoteStore.setState({ notes: [todo, reference, draft], selectedNoteId: "draft" });
  useGitSyncStore.setState({ heldDrafts: {} });
  useUIStore.setState({ activeView: "notes", selectedGrouping: { type: "all", id: null } });
});

it("shows the empty dock with no wrench or Manage tools when nothing is pinned or enabled", () => {
  render(<RightPanel />);
  expect(screen.getByText("Open a tool with +")).toBeInTheDocument();
  expect(screen.queryAllByRole("tab")).toHaveLength(0);
  expect(screen.queryByRole("button", { name: "Manage tools" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Pin to side" })).not.toBeInTheDocument();
});

it("pins notes as tabs and keeps the pinned note while another note changes", async () => {
  render(<RightPanel />);
  act(() => pinNoteToSide("draft"));
  expect(await screen.findByRole("tab", { name: "Draft" })).toHaveAttribute(
    "aria-selected",
    "true",
  );

  act(() => {
    useNoteStore.setState({ selectedNoteId: "todo" });
    pinNoteToSide("todo");
  });
  expect(screen.getByRole("tab", { name: "Todo" })).toHaveAttribute("aria-selected", "true");
  expect(await screen.findByRole("article", { name: "Pinned note Todo" })).toHaveTextContent(
    "Buy milk",
  );
  expect(useNoteStore.getState().selectedNoteId).toBe("todo");

  fireEvent.click(screen.getByRole("tab", { name: "Draft" }));
  expect(screen.getByRole("article", { name: "Pinned note Draft" })).toHaveTextContent(
    "Working draft.",
  );
  expect(useNoteStore.getState().selectedNoteId).toBe("todo");

  act(() => {
    useNoteStore.setState({
      notes: [todo, reference, { ...draft, content: "A sentence typed in the editor." }],
      selectedNoteId: "draft",
    });
  });
  fireEvent.click(screen.getByRole("tab", { name: "Todo" }));
  const pinned = screen.getByRole("article", { name: "Pinned note Todo" });
  expect(pinned).toHaveTextContent("Buy milk");
  expect(pinned).toHaveTextContent("Outline the chapter");
  expect(pinned).not.toHaveTextContent("A sentence typed in the editor.");
});

it("shows a pinned note's unsaved draft and not another note's draft", async () => {
  const unregisterPinned = registerEditorDraft("reference", () => "Unsaved hint about the ship");
  usePinnedPanelStore.setState({ noteIds: ["reference", "todo"], activeId: "reference" });
  render(<RightPanel />);
  expect(await screen.findByRole("article", { name: "Pinned note Reference" })).toHaveTextContent(
    "Unsaved hint about the ship",
  );
  unregisterPinned();
  const unregisterOther = registerEditorDraft("draft", () => "Typed into a different note");
  await waitFor(() =>
    expect(screen.getByRole("article", { name: "Pinned note Reference" })).toHaveTextContent(
      "The vault password hint is the first ship.",
    ),
  );
  expect(screen.queryByText("Typed into a different note")).not.toBeInTheDocument();
  unregisterOther();
});

it("moves between tabs from the keyboard and unpins back to the tool host", async () => {
  usePinnedPanelStore.setState({ noteIds: ["todo", "reference"], activeId: "todo" });
  render(<RightPanel />);
  const todoTab = await screen.findByRole("tab", { name: "Todo" });
  todoTab.focus();
  fireEvent.keyDown(todoTab, { key: "ArrowRight" });
  const referenceTab = screen.getByRole("tab", { name: "Reference" });
  expect(referenceTab).toHaveFocus();
  expect(referenceTab).toHaveAttribute("aria-selected", "true");
  await waitFor(() =>
    expect(screen.getByRole("article", { name: "Pinned note Reference" })).toHaveTextContent(
      "first ship",
    ),
  );

  fireEvent.click(screen.getByRole("button", { name: "Unpin Reference" }));
  expect(screen.queryByRole("tab", { name: "Reference" })).not.toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "Todo" })).toHaveAttribute("aria-selected", "true");
  fireEvent.click(screen.getByRole("button", { name: "Unpin Todo" }));
  expect(screen.getByText("Open a tool with +")).toBeInTheDocument();
  expect(screen.queryAllByRole("tab")).toHaveLength(0);
});

it("shows a preserved sync draft instead of the externally loaded note", async () => {
  usePinnedPanelStore.setState({ noteIds: ["reference"], activeId: "reference" });
  useNoteStore.setState({
    notes: [todo, { ...reference, content: "External rewrite" }, draft],
    selectedNoteId: "draft",
  });
  const unregister = registerEditorDraft("reference", () => "Live keystrokes");
  render(<RightPanel />);
  expect(await screen.findByRole("article", { name: "Pinned note Reference" })).toHaveTextContent(
    "Live keystrokes",
  );
  act(() => {
    useGitSyncStore.getState().preserveHeldDraft("reference", "Local edits that must stay");
  });
  unregister();
  await waitFor(() =>
    expect(screen.getByRole("article", { name: "Pinned note Reference" })).toHaveTextContent(
      "Local edits that must stay",
    ),
  );
  expect(screen.queryByText("External rewrite")).not.toBeInTheDocument();
  act(() => useGitSyncStore.getState().clearHeldDraft("reference"));
  await waitFor(() =>
    expect(screen.getByRole("article", { name: "Pinned note Reference" })).toHaveTextContent(
      "External rewrite",
    ),
  );
});

it("drops saved assistant tabs", async () => {
  const saved = {
    layout: helmRightDock.getState().layout,
    groups: {
      main: {
        activeTabId: "openai-assistant-1",
        tabs: [
          { id: "openai-assistant-1", tool: "openai-assistant" },
          { id: "claude-assistant-1", tool: "claude-assistant" },
          { id: "terminal-1", tool: "terminal" },
        ],
      },
    },
  };
  localStorage.setItem("helm.dock.right", JSON.stringify(saved));
  invoke.mockImplementation(async (cmd: string) =>
    cmd === "plugin:voltron-terminal|open" ? { id: "t1", title: "zsh" } : [],
  );
  // A fresh module graph reads the saved dock the way an app start does.
  vi.resetModules();
  const { RightPanel: FreshRightPanel } = await import("./RightPanel");
  render(<FreshRightPanel />);
  expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Terminal"]);
  expect(screen.queryByText(/assistant/i)).not.toBeInTheDocument();
  const stored = JSON.parse(localStorage.getItem("helm.dock.right") ?? "{}");
  expect(JSON.stringify(stored)).not.toMatch(/assistant/);
});

it("offers Terminal under +, opening a shell in the active vault's folder", async () => {
  invoke.mockImplementation(async (cmd: string) =>
    cmd === "plugin:voltron-terminal|open"
      ? { id: "t1", title: "zsh" }
      : cmd.endsWith("|list")
        ? []
        : "",
  );
  useNoteStore.setState({
    vaults: [{ id: "v1", name: "helm", path: "/Users/me/Desktop/helm" }] as never,
    activeVaultId: "v1",
  });
  render(<RightPanel />);
  fireEvent.click(screen.getByRole("button", { name: "Add tool" }));
  const items = screen.getAllByRole("menuitem").map((m) => m.textContent);
  expect(items.at(-1)).toBe("Terminal");
  fireEvent.click(screen.getByRole("menuitem", { name: "Terminal" }));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("plugin:voltron-terminal|open", {
      scope: "helm",
      cwd: "/Users/me/Desktop/helm",
      command: null,
    }),
  );
});

const VAULT = "/Users/me/Desktop/helm";

function activeVault() {
  useNoteStore.setState({
    vaults: [{ id: "v1", name: "helm", path: VAULT }] as never,
    activeVaultId: "v1",
  });
}

/** The chat plugin's commands, answered like the engine would. */
function chatPlugin() {
  const chat = {
    id: "c1",
    scope: "helm",
    title: "New chat",
    runtime: "claude-code",
    runtimeSessionId: null,
    model: null,
    connection: null,
    status: "idle",
    primaryFolder: VAULT,
    folders: [],
    updatedAt: "2026-12-03T09:00:00Z",
    extra: {},
  };
  invoke.mockImplementation(async (cmd: string) => {
    switch (cmd) {
      case "plugin:voltron-chat|chat_create":
      case "plugin:voltron-chat|chat_get":
        return chat;
      case "plugin:voltron-chat|agents_status":
        return {
          claude: { installed: false, path: null, version: null, loggedIn: false },
          codex: { installed: false, version: null, signedIn: false, plan: null, models: [] },
        };
      default:
        return [];
    }
  });
}

const calls = (cmd: string) => invoke.mock.calls.filter(([c]) => c === cmd);

it("Chat is first under + and creates a chat in the active vault", async () => {
  resetChats();
  chatPlugin();
  activeVault();
  render(<RightPanel />);
  fireEvent.click(screen.getByRole("button", { name: "Add tool" }));
  expect(screen.getAllByRole("menuitem")[0]).toHaveTextContent("Chat");
  fireEvent.click(screen.getByRole("menuitem", { name: "Chat" }));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith(
      "plugin:voltron-chat|chat_create",
      expect.objectContaining({ scope: "helm", primary: VAULT }),
    ),
  );
  expect(await screen.findByRole("tab", { name: "New chat" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

it("with all vaults shown, Chat starts new chats in the first vault", async () => {
  resetChats();
  chatPlugin();
  activeVault();
  useNoteStore.setState({ activeVaultId: null });
  render(<RightPanel />);
  fireEvent.click(screen.getByRole("button", { name: "Add tool" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Chat" }));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith(
      "plugin:voltron-chat|chat_create",
      expect.objectContaining({ scope: "helm", primary: VAULT }),
    ),
  );
});

it("no Chat without a vault", () => {
  useNoteStore.setState({ vaults: [], activeVaultId: null } as never);
  render(<RightPanel />);
  fireEvent.click(screen.getByRole("button", { name: "Add tool" }));
  const items = screen.getAllByRole("menuitem").map((m) => m.textContent);
  expect(items).not.toContain("Chat");
});

it("a Chat tab reopens its chat after remount", async () => {
  resetChats();
  chatPlugin();
  activeVault();
  invoke.mockClear();
  const first = render(<RightPanel />);
  fireEvent.click(screen.getByRole("button", { name: "Add tool" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Chat" }));
  await waitFor(() => expect(calls("plugin:voltron-chat|chat_create")).toHaveLength(1));
  await waitFor(() => expect(calls("plugin:voltron-chat|chat_get")).toHaveLength(1));
  first.unmount();

  // Reopening the app: a fresh engine and store, the saved dock.
  resetChats();
  invoke.mockClear();
  render(<RightPanel />);
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("plugin:voltron-chat|chat_get", { id: "c1" }),
  );
  expect(calls("plugin:voltron-chat|chat_create")).toHaveLength(0);
});

it("a Chat tab waits for a vault instead of going blank", async () => {
  resetChats();
  chatPlugin();
  activeVault();
  render(<RightPanel />);
  fireEvent.click(screen.getByRole("button", { name: "Add tool" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Chat" }));
  await waitFor(() => expect(calls("plugin:voltron-chat|chat_create")).toHaveLength(1));
  act(() => useNoteStore.setState({ vaults: [], activeVaultId: null } as never));
  expect(await screen.findByText("Open a vault to use Chat.")).toBeInTheDocument();
});
