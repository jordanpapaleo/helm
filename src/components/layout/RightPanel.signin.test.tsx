import { render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useNoteStore } from "../../store/notes";
import { useUIStore } from "../../store/ui";
import { RightPanel } from "./RightPanel";

const { chatToolSpy } = vi.hoisted(() => ({ chatToolSpy: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("../../lib/tauri-commands", () => ({ tauriCommands: {} }));
vi.mock("@jordanpapaleo/voltron-ui/chat", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@jordanpapaleo/voltron-ui/chat")>();
  return {
    ...actual,
    chatTool: (options: Parameters<typeof actual.chatTool>[0]) => {
      chatToolSpy(options);
      return actual.chatTool(options);
    },
  };
});

it("the chat model picker's sign-in opens Settings on Models", () => {
  useNoteStore.setState({
    vaults: [{ id: "v", name: "V", path: "/vault" }],
    activeVaultId: "v",
  } as never);
  useUIStore.setState({ settingsOpen: false, settingsSection: null });
  render(<RightPanel />);
  const options = chatToolSpy.mock.calls.at(-1)?.[0];
  options.onSignIn();
  expect(useUIStore.getState().settingsOpen).toBe(true);
  expect(useUIStore.getState().settingsSection).toBe("models");
});
