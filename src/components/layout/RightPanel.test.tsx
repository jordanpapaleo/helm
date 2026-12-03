import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { registerEditorDraft } from "../../lib/editor-draft";
import { useExtensionsStore, validateExtensionPreferences } from "../../store/extensions";
import { useGitSyncStore } from "../../store/git-sync";
import { useNoteStore } from "../../store/notes";
import { pinNoteToSide, usePinnedPanelStore, WRITER_TAB } from "../../store/pinned-panel";
import { helmRightDock } from "../../store/right-dock";
import { useToolsStore } from "../../store/tools";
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
  tauriCommands: { writerSend: vi.fn(), writerCancel: vi.fn() },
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
  usePinnedPanelStore.setState({ noteIds: [], activeId: WRITER_TAB });
  useNoteStore.setState({ notes: [todo, reference, draft], selectedNoteId: "draft" });
  useToolsStore.setState({ writerEnabled: false, settingsSection: "typography" });
  useExtensionsStore.setState(validateExtensionPreferences(null));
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

/** Tab names in strip order. */
function toolbarLabels() {
  const header = screen.getByRole("tablist", { name: "Tabs" }).parentElement as HTMLElement;
  return [...header.querySelectorAll<HTMLElement>('[role="tab"]')].map((tab) => tab.textContent);
}

it("shows an enabled tool's icon and hides it again when disabled", () => {
  render(<RightPanel />);
  expect(screen.queryByRole("tab", { name: "OpenAI Assistant" })).not.toBeInTheDocument();

  act(() => useExtensionsStore.getState().setEnabled("openai-assistant", true));
  expect(screen.getByRole("tab", { name: "OpenAI Assistant" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(screen.getByRole("heading", { name: "OpenAI Assistant" })).toBeInTheDocument();
  expect(screen.queryByText("Open a tool with +")).not.toBeInTheDocument();

  act(() => useExtensionsStore.getState().setEnabled("openai-assistant", false));
  expect(screen.queryByRole("tab", { name: "OpenAI Assistant" })).not.toBeInTheDocument();
  expect(screen.getByText("Open a tool with +")).toBeInTheDocument();
});

it("keeps a tool's settings when it is disabled and enabled again", () => {
  const store = useExtensionsStore.getState();
  store.setEnabled("claude-assistant", true);
  store.configure("claude-assistant", { mode: "api", model: "claude-test" });
  store.setEnabled("claude-assistant", false);
  store.setEnabled("claude-assistant", true);
  expect(useExtensionsStore.getState().settings["claude-assistant"]).toEqual({
    mode: "api",
    model: "claude-test",
  });
});

it("lists note tabs then tool tabs, with no wrench or pin button", async () => {
  useExtensionsStore.getState().setEnabled("claude-assistant", true);
  useExtensionsStore.getState().setEnabled("openai-assistant", true);
  usePinnedPanelStore.setState({ noteIds: ["todo"], activeId: "todo" });
  render(<RightPanel />);
  await screen.findByRole("article", { name: "Pinned note Todo" });
  expect(toolbarLabels()).toEqual(["Todo", "OpenAI Assistant", "Claude Assistant"]);
  expect(screen.queryByRole("button", { name: "Manage tools" })).not.toBeInTheDocument();
});

it("shows one tool panel at a time and keeps pinned notes beside the tools", async () => {
  useExtensionsStore.getState().setEnabled("openai-assistant", true);
  useExtensionsStore.getState().setEnabled("claude-assistant", true);
  usePinnedPanelStore.setState({ noteIds: ["todo"], activeId: "todo" });
  render(<RightPanel />);
  expect(await screen.findByRole("article", { name: "Pinned note Todo" })).toBeInTheDocument();
  expect(screen.getAllByRole("tabpanel")).toHaveLength(1);

  const openai = screen.getByRole("tab", { name: "OpenAI Assistant" });
  fireEvent.click(openai);
  expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
  expect(screen.getByRole("heading", { name: "OpenAI Assistant" })).toBeInTheDocument();
  expect(screen.queryByRole("article", { name: "Pinned note Todo" })).not.toBeInTheDocument();

  openai.focus();
  fireEvent.keyDown(openai, { key: "ArrowRight" });
  expect(screen.getByRole("tab", { name: "Claude Assistant" })).toHaveFocus();
  expect(screen.getByRole("heading", { name: "Claude Assistant" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "OpenAI Assistant" })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("tab", { name: "Todo" }));
  expect(screen.getByRole("article", { name: "Pinned note Todo" })).toHaveTextContent("Buy milk");
  expect(useNoteStore.getState().selectedNoteId).toBe("draft");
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
