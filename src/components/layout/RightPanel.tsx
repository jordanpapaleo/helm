import { Icon } from "@iconify/react";
import { Dock, type DockTool, type ToolConfig, toolsFor } from "@jordanpapaleo/voltron-ui";
import { terminalTool } from "@jordanpapaleo/voltron-ui/terminal";
import { tauriTerminalBackend } from "@jordanpapaleo/voltron-ui/terminal/tauri";
import { useEffect, useMemo, useRef } from "react";
import { EXTENSION_IDS } from "../../store/extensions";
import { useNoteStore } from "../../store/notes";
import { helmRightDock, NOTE_TOOL, noteIdOf } from "../../store/right-dock";
import { ExtensionPanelHeader } from "../tools/ExtensionPanelHeader";
import { useExtensions } from "../tools/extensions";
import { PinnedNoteView } from "./PinnedNoteView";

/** Voltron's shared terminal engine (tauri-plugin-voltron-terminal). */
const terminalBackend = tauriTerminalBackend();

/** Which tools may go in which region, in "+" order. Notes come from Pin to side, not "+". */
export const HELM_TOOL_CONFIG: ToolConfig = {
  right: [...EXTENSION_IDS, "terminal"],
};

/** Opens enabled tools that have no tab yet; closes tabs of disabled tools. */
function useToolTabs(enabledIds: string[]) {
  const seen = useRef<Set<string> | null>(null);
  const key = enabledIds.join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the enabled list
  useEffect(() => {
    const enabled = new Set(enabledIds);
    const state = helmRightDock.getState();
    const tabs = Object.values(state.groups).flatMap((g) => g.tabs);
    for (const tab of tabs) {
      if (tab.tool !== NOTE_TOOL && !enabled.has(tab.tool)) helmRightDock.closeTab(tab.id);
    }
    const first = seen.current === null;
    const keep = helmRightDock.getState();
    const active = keep.groups[keep.layout.activeId]?.activeTabId ?? null;
    let firstOpened: string | null = null;
    for (const id of enabledIds) {
      if (!tabs.some((t) => t.tool === id)) {
        const opened = helmRightDock.openTool({ id });
        firstOpened ??= opened;
      }
    }
    // On first mount, keep what was showing (or the first tool, as before);
    // later, a newly enabled tool comes forward.
    const show = first ? (active ?? firstOpened) : null;
    if (show) helmRightDock.activateTab(show);
    seen.current = enabled;
  }, [key]);
}

/**
 * Right panel: a Voltron Dock. Pinned notes are Note tabs (closing one
 * unpins it); enabled tools are tool tabs.
 */
export function RightPanel() {
  const notes = useNoteStore((state) => state.notes);
  const vaultPath = useNoteStore(
    (state) => state.vaults.find((vault) => vault.id === state.activeVaultId)?.path,
  );
  // Terminals open in the active vault's folder.
  const terminal = useMemo(
    () => terminalTool({ backend: terminalBackend, scope: "helm", cwd: vaultPath }),
    [vaultPath],
  );
  const extensions = useExtensions();
  const enabled = extensions.filter((tool) => tool.enabled);
  useToolTabs(enabled.map((tool) => tool.id));
  const extensionTools: DockTool[] = extensions.map((tool) => ({
    id: tool.id,
    label: tool.name,
    icon: <Icon icon={tool.icon} className="h-4 w-4" aria-hidden="true" />,
    disabled: tool.enabled ? undefined : "Turn on in Settings → Tools",
  }));
  const tools = toolsFor("right", [...extensionTools, terminal], HELM_TOOL_CONFIG);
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
          const tool = enabled.find((t) => t.id === tab.tool);
          const Panel = tool?.panel;
          return (
            <Dock.Tab
              title={tool?.name ?? tab.tool}
              icon={tool && <Icon icon={tool.icon} className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              {tool && Panel ? (
                <>
                  <ExtensionPanelHeader extension={tool} />
                  <div className="min-h-0 flex-1">
                    <Panel extension={tool} />
                  </div>
                </>
              ) : null}
            </Dock.Tab>
          );
        }}
      </Dock>
    </div>
  );
}
