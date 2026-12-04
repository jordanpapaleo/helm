import { Dock, type ToolConfig, toolsFor } from "@jordanpapaleo/voltron-ui";
import { chatTool } from "@jordanpapaleo/voltron-ui/chat";
import { terminalTool } from "@jordanpapaleo/voltron-ui/terminal";
import { useMemo } from "react";
import { chatBackend, chatStore } from "../../lib/chat";
import { terminalBackend } from "../../lib/terminal";
import { useNoteStore } from "../../store/notes";
import {
  CHAT_TOOL,
  helmRightDock,
  NOTE_TOOL,
  noteIdOf,
  TERMINAL_TOOL,
} from "../../store/right-dock";
import { reportError } from "../../store/toast";
import { useUIStore } from "../../store/ui";
import { PinnedNoteView } from "./PinnedNoteView";

/** Which tools may go in which region, in "+" order. Notes come from Pin to side, not "+". */
export const HELM_TOOL_CONFIG: ToolConfig = {
  right: [CHAT_TOOL, TERMINAL_TOOL],
};

/**
 * Right panel: a Voltron Dock. Pinned notes are Note tabs (closing one
 * unpins it); Chat and Terminal are tool tabs.
 */
export function RightPanel() {
  const notes = useNoteStore((state) => state.notes);
  // The active vault, or the first one when all vaults are shown (as New Note does).
  const vaultPath = useNoteStore(
    (state) =>
      (state.vaults.find((vault) => vault.id === state.activeVaultId) ?? state.vaults[0])?.path,
  );
  // Terminals open in the active vault's folder.
  const terminal = useMemo(
    () => terminalTool({ backend: terminalBackend, scope: "helm", cwd: vaultPath }),
    [vaultPath],
  );
  // Voltron's Chat: each tab is one chat, started in the vault active when it
  // was opened (a chat keeps its folder). Offered only while a vault is open.
  const chat = useMemo(
    () =>
      vaultPath
        ? [
            chatTool({
              backend: chatBackend(),
              store: chatStore(),
              scope: "helm",
              defaultFolder: vaultPath,
              appName: "Helm",
              onError: reportError,
              onSignIn: () => useUIStore.getState().openSettings("models"),
            }),
          ]
        : [],
    [vaultPath],
  );
  const tools = toolsFor("right", [...chat, terminal], HELM_TOOL_CONFIG);
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col p-1">
      <Dock dock={helmRightDock} tools={tools}>
        {(tab) => {
          if (tab.tool === NOTE_TOOL) {
            const noteId = noteIdOf(tab.data) ?? "";
            const title = notes.find((n) => n.id === noteId)?.frontmatter.title || "Untitled";
            return (
              <Dock.Tab title={title} closeLabel={`Unpin ${title}`}>
                <PinnedNoteView noteId={noteId} />
              </Dock.Tab>
            );
          }
          if (tab.tool === CHAT_TOOL) {
            // Chat tabs render through the Chat tool; it is gone only while no vault is open.
            const title = (tab.data as { title?: string } | undefined)?.title || "Chat";
            return (
              <Dock.Tab title={title}>
                <p className="flex flex-1 items-center justify-center p-6 text-sm opacity-70">
                  Open a vault to use Chat.
                </p>
              </Dock.Tab>
            );
          }
          // A tab whose tool is not offered (Terminal always is; Chat needs a vault) has no content.
          return <Dock.Tab title={tab.tool}>{null}</Dock.Tab>;
        }}
      </Dock>
    </div>
  );
}
