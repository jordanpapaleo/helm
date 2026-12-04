import { Icon } from "@iconify/react";
import { Dock, IconButton, type ToolDefinition } from "@jordanpapaleo/voltron-ui";
import { useMemo, useState } from "react";
import { createProject } from "../../lib/project-actions";
import { PROJECTS_TOOL } from "../../store/left-dock";
import { reportError } from "../../store/toast";
import { useUIStore } from "../../store/ui";
import { CreateProjectDialog } from "../projects/CreateProjectDialog";
import { ProjectsSidebar } from "../projects/ProjectsSidebar";
import {
  createFolder,
  createNoteInFolder,
  dropNoteOnFolder,
  openProject,
  renameFolder,
  setRenamingFolderPath,
  showGrouping,
  useFolderEditStore,
  useFolderMenu,
} from "./folder-actions";
import { useSidebarScope } from "./sidebar-scope";

/** The Projects window's header action: a briefcase (not "+", which the Dock uses to add tools) opens the New project dialog. */
export function NewProjectAction() {
  const { activeVault } = useSidebarScope();
  const [createOpen, setCreateOpen] = useState(false);

  async function handleCreateProject(name: string, repository: string) {
    if (!activeVault) return;
    setCreateOpen(false);
    try {
      const created = await createProject({
        vaultId: activeVault.id,
        vaultPath: activeVault.path,
        parentPath: activeVault.path,
        name,
        repository,
      });
      openProject(created.project);
    } catch (error) {
      reportError("Failed to create project", error);
    }
  }

  if (!activeVault) return null;
  return (
    <>
      <IconButton size="sm" label="New project" onClick={() => setCreateOpen(true)}>
        <Icon icon="uil:briefcase" className="h-3.5 w-3.5" aria-hidden="true" />
      </IconButton>
      {createOpen && (
        <CreateProjectDialog
          onCancel={() => setCreateOpen(false)}
          onCreate={(name, repository) => {
            void handleCreateProject(name, repository);
          }}
        />
      )}
    </>
  );
}

/** The active vault's projects with their sections. "+" is in the window header. */
export function ProjectsTool() {
  const { activeVault, vaultFolderPaths, vaultNotes, vaultProjects } = useSidebarScope();
  const selectedGrouping = useUIStore((s) => s.selectedGrouping);
  const newFolderParent = useFolderEditStore((s) => s.newFolderParent);
  const renamingFolderPath = useFolderEditStore((s) => s.renamingFolderPath);
  const { openFolderMenu, menu } = useFolderMenu();

  const folderPaths = useMemo(() => {
    const paths = new Set(vaultFolderPaths);
    for (const note of vaultNotes) {
      const parent = note.filePath.split("/").slice(0, -1).join("/");
      if (parent) paths.add(parent);
    }
    return [...paths];
  }, [vaultFolderPaths, vaultNotes]);

  if (!activeVault) {
    return <p className="px-2 py-1 text-xs opacity-40">Add a vault to use projects</p>;
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
      <ProjectsSidebar
        projects={vaultProjects}
        selectedFolder={selectedGrouping.type === "folder" ? selectedGrouping.id : null}
        folderPaths={folderPaths}
        onOpenProject={openProject}
        onOpenFolder={(folderPath) => showGrouping({ type: "folder", id: folderPath })}
        onCreateSectionNote={createNoteInFolder}
        onContextMenu={openFolderMenu}
        onDropNote={dropNoteOnFolder}
        renamingFolderPath={renamingFolderPath}
        onRenameCommit={(oldPath, name) => {
          void renameFolder(oldPath, name);
        }}
        onRenameCancel={() => setRenamingFolderPath(null)}
        newFolderParent={newFolderParent}
        onCreateFolder={(parent, name) => {
          void createFolder(parent, name);
        }}
      />
      {menu}
    </div>
  );
}

export const projectsTool: ToolDefinition = {
  id: PROJECTS_TOOL,
  label: "Projects",
  render: () => (
    <Dock.Tab title="Projects" actions={<NewProjectAction />}>
      <ProjectsTool />
    </Dock.Tab>
  ),
};
