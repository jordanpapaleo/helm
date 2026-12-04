import { Icon } from "@iconify/react";
import { Dock, type ToolDefinition } from "@jordanpapaleo/voltron-ui";
import { confirm } from "@tauri-apps/plugin-dialog";
import type React from "react";
import { addVault, removeVault } from "../../hooks/useVault";
import { syncPrefs } from "../../lib/git-sync";
import { syncConnectedVaults } from "../../lib/git-sync-runtime";
import { folderDropId } from "../../lib/note-drag";
import { tauriCommands } from "../../lib/tauri-commands";
import { VAULTS_TOOL } from "../../store/left-dock";
import { useNoteStore } from "../../store/notes";
import { reportError } from "../../store/toast";
import { NoteDropSurface } from "../layout/NoteDropSurface";
import { VaultSyncButton } from "../layout/VaultSyncButton";
import { dropNoteOnFolder, setGroupingInPlace } from "./folder-actions";
import { useSidebarScope } from "./sidebar-scope";

/** The vaults (select, sync, remove, drop a note on the active one) and "+ Add Vault". */
export function VaultsTool() {
  const { vaults, activeVaultId, discoveryNotes } = useSidebarScope();
  const setActiveVaultId = useNoteStore((s) => s.setActiveVaultId);

  function handleVaultClick(id: string) {
    // Clicking the active vault deselects it and returns to All Notes.
    setActiveVaultId(activeVaultId === id ? null : id);
    setGroupingInPlace({ type: "all", id: null });
  }

  async function handleAddVault() {
    try {
      const path = await tauriCommands.openFolderDialog();
      if (path) await addVault(path);
    } catch (e) {
      reportError("Failed to add vault", e);
    }
  }

  async function handleRemoveVault(id: string, e: React.MouseEvent) {
    e.stopPropagation();
    const vault = vaults.find((v) => v.id === id);
    const confirmed = await confirm(`Remove vault "${vault?.name}"? Notes on disk are untouched.`, {
      title: "Remove Vault",
      kind: "warning",
    });
    if (!confirmed) return;
    await removeVault(id);
  }

  return (
    <ul className="min-h-0 flex-1 overflow-y-auto">
      {vaults.map((vault) => (
        <li key={vault.id} className="group">
          <NoteDropSurface
            enabled={activeVaultId === vault.id}
            dropId={folderDropId(vault.path)}
            onDropNote={(noteId) => dropNoteOnFolder(noteId, vault.path)}
            className={`flex items-center gap-2 px-2 py-1.5 text-sm transition-colors ${
              activeVaultId === vault.id
                ? "bg-base-300 text-base-content"
                : "text-base-content/60 hover:bg-base-200 hover:text-base-content"
            }`}
          >
            <button
              type="button"
              className="flex min-w-0 flex-1 items-center gap-2 text-left"
              onClick={() => handleVaultClick(vault.id)}
            >
              <Icon icon="uil:folder" className="h-4 w-4 shrink-0 opacity-70" aria-hidden="true" />
              <span className="flex-1 truncate">{vault.name}</span>
              <span className="text-xs opacity-40">
                {discoveryNotes.filter((n) => n.vaultId === vault.id).length}
              </span>
            </button>
            <VaultSyncButton vault={vault} />
            <button
              type="button"
              onClick={(e) => handleRemoveVault(vault.id, e)}
              title="Remove vault"
              className="btn btn-ghost btn-xs btn-square opacity-0 hover:text-error group-hover:opacity-100"
            >
              <Icon icon="uil:times" className="h-3 w-3" aria-hidden="true" />
            </button>
          </NoteDropSurface>
        </li>
      ))}
      {vaults.filter((vault) => syncPrefs(vault).enabled).length > 1 && activeVaultId === null && (
        <li>
          <button
            type="button"
            onClick={() => {
              void syncConnectedVaults(vaults, "sync");
            }}
            className="flex w-full items-center gap-2 px-2 py-1.5 text-sm text-base-content/70 hover:bg-base-200"
          >
            <Icon icon="uil:sync" className="h-4 w-4" aria-hidden="true" />
            <span>Sync all</span>
          </button>
        </li>
      )}
      <li>
        <button
          type="button"
          onClick={handleAddVault}
          className="flex w-full items-center gap-2 px-2 py-1.5 text-sm text-base-content/50 transition-colors hover:bg-base-200 hover:text-base-content"
        >
          <span className="text-base leading-none">+</span>
          <span>Add Vault</span>
        </button>
      </li>
    </ul>
  );
}

export const vaultsTool: ToolDefinition = {
  id: VAULTS_TOOL,
  label: "Vaults",
  render: () => (
    <Dock.Tab title="Vaults">
      <VaultsTool />
    </Dock.Tab>
  ),
};
