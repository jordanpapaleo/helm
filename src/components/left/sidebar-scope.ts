// What the left tools show: the active vault (or the first one) and its notes,
// folders and projects. Every tool reads the same stores, so the windows agree
// wherever they sit in the dock.
import { useMemo } from "react";
import { visibleNotes } from "../../lib/archive";
import { folderPathsInVault } from "../../lib/file-tree";
import { projectForPath } from "../../lib/projects";
import { useNoteStore } from "../../store/notes";
import { useProjectStore } from "../../store/projects";
import { useSettingsStore } from "../../store/settings";
import { useUIStore } from "../../store/ui";

export function useSidebarScope() {
  const notes = useNoteStore((s) => s.notes);
  const vaults = useNoteStore((s) => s.vaults);
  const activeVaultId = useNoteStore((s) => s.activeVaultId);
  const knownFolderPaths = useNoteStore((s) => s.knownFolderPaths);
  const showArchivedNotes = useSettingsStore((s) => s.settings.showArchivedNotes);
  const projects = useProjectStore((s) => s.projects);

  const activeVault = vaults.find((v) => v.id === activeVaultId) ?? vaults[0];

  const discoveryNotes = useMemo(
    () => visibleNotes(notes, showArchivedNotes),
    [notes, showArchivedNotes],
  );

  const vaultFolderPaths = useMemo(
    () => (activeVault ? folderPathsInVault(knownFolderPaths, activeVault.path) : []),
    [knownFolderPaths, activeVault],
  );

  const vaultNotes = useMemo(
    () =>
      activeVaultId ? discoveryNotes.filter((n) => n.vaultId === activeVaultId) : discoveryNotes,
    [discoveryNotes, activeVaultId],
  );

  const vaultProjects = useMemo(
    () => (activeVault ? projects.filter((project) => project.vaultId === activeVault.id) : []),
    [activeVault, projects],
  );

  return {
    notes,
    vaults,
    activeVaultId,
    activeVault,
    projects,
    discoveryNotes,
    vaultFolderPaths,
    vaultNotes,
    vaultProjects,
  };
}

/** The project the current grouping is inside, if any. */
export function useScopedProject() {
  const { vaultProjects } = useSidebarScope();
  const selectedGrouping = useUIStore((s) => s.selectedGrouping);
  return selectedGrouping.type === "folder" && selectedGrouping.id
    ? projectForPath(selectedGrouping.id, vaultProjects)
    : null;
}
