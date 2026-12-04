import { Icon } from "@iconify/react";
import { Dock, IconButton, type ToolDefinition } from "@jordanpapaleo/voltron-ui";
import React, { useMemo, useState } from "react";
import { buildTree, type TreeNode } from "../../lib/file-tree";
import { folderDropId } from "../../lib/note-drag";
import {
  folderDisplayName,
  normalizePath,
  omitProjectFolders,
  type Project,
} from "../../lib/projects";
import { ALL_NOTES_TOOL } from "../../store/left-dock";
import { useUIStore } from "../../store/ui";
import { NoteDropSurface } from "../layout/NoteDropSurface";
import { NewFolderRow } from "../sidebar/NewFolderRow";
import { RenameInput } from "../sidebar/RenameInput";
import {
  createFolder,
  dismissNewFolder,
  dropNoteOnFolder,
  openNewFolder,
  openProject,
  renameFolder,
  setRenamingFolderPath,
  showGrouping,
  useFolderEditStore,
  useFolderMenu,
} from "./folder-actions";
import { useSidebarScope } from "./sidebar-scope";

function FolderGroupings({
  depth = 0,
  nodes,
  noteCount,
  onContextMenu,
  projects,
}: {
  depth?: number;
  nodes: TreeNode[];
  noteCount: (path: string) => number;
  onContextMenu: (e: React.MouseEvent, folderPath: string) => void;
  projects: Project[];
}) {
  const selectedGrouping = useUIStore((s) => s.selectedGrouping);
  const newFolderParent = useFolderEditStore((s) => s.newFolderParent);
  const renamingFolderPath = useFolderEditStore((s) => s.renamingFolderPath);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const folderNodes = nodes.filter(
    (n): n is Extract<TreeNode, { kind: "folder" }> => n.kind === "folder",
  );

  if (folderNodes.length === 0) return null;

  return (
    <>
      {folderNodes.map((node) => {
        const hasSubfolders = node.children.some((c) => c.kind === "folder");
        const isAddingChild = newFolderParent === node.path;
        // Expand a folder when it is the target of a new-subfolder input so the
        // input is visible, even if the folder currently has no subfolders.
        const isOpen = !collapsed.has(node.path) || isAddingChild;
        const isActive = selectedGrouping.type === "folder" && selectedGrouping.id === node.path;
        const count = noteCount(node.path);
        const isRenaming = renamingFolderPath === node.path;
        const projectRoot = projects.find(
          (project) => normalizePath(project.rootPath) === normalizePath(node.path),
        );
        const label = folderDisplayName(node.path, node.name, projects);

        return (
          <React.Fragment key={node.path}>
            <li>
              <NoteDropSurface
                dropId={folderDropId(node.path)}
                className={`flex w-full items-center gap-1 py-1 text-sm transition-colors ${
                  isActive
                    ? "bg-base-300 text-base-content"
                    : "text-base-content/60 hover:bg-base-200 hover:text-base-content"
                }`}
                style={{ paddingLeft: depth * 12 + 8 }}
                onContextMenu={(e) => onContextMenu(e, node.path)}
                onDropNote={(noteId) => dropNoteOnFolder(noteId, node.path)}
              >
                <button
                  type="button"
                  onClick={() => {
                    setCollapsed((prev) => {
                      const next = new Set(prev);
                      next.has(node.path) ? next.delete(node.path) : next.add(node.path);
                      return next;
                    });
                  }}
                  className="flex h-5 w-5 shrink-0 items-center justify-center"
                  aria-label={isOpen ? "Collapse" : "Expand"}
                >
                  {hasSubfolders && (
                    <Icon
                      icon="uil:angle-right"
                      className={`h-3 w-3 transition-transform ${isOpen ? "rotate-90" : ""}`}
                      aria-hidden="true"
                    />
                  )}
                </button>
                {isRenaming ? (
                  <div className="flex flex-1 min-w-0 items-center gap-1.5 pr-2">
                    <Icon
                      icon={projectRoot ? "uil:briefcase" : "uil:folder"}
                      className="h-3.5 w-3.5 shrink-0 opacity-60"
                      aria-hidden="true"
                    />
                    <RenameInput
                      initial={node.name}
                      onCommit={(value) => {
                        void renameFolder(node.path, value);
                      }}
                      onCancel={() => setRenamingFolderPath(null)}
                      className="flex-1 rounded bg-base-100 px-1 text-sm text-base-content outline outline-1 outline-primary"
                    />
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      projectRoot
                        ? openProject(projectRoot)
                        : showGrouping({ type: "folder", id: node.path })
                    }
                    className="flex flex-1 min-w-0 items-center gap-1.5 pr-2"
                  >
                    <Icon
                      icon={projectRoot ? "uil:briefcase" : "uil:folder"}
                      className="h-3.5 w-3.5 shrink-0 opacity-60"
                      aria-hidden="true"
                    />
                    <span className="flex-1 truncate text-left">{label}</span>
                    {count > 0 && <span className="shrink-0 text-xs opacity-40">{count}</span>}
                  </button>
                )}
              </NoteDropSurface>
            </li>
            {isOpen && isAddingChild && (
              <li>
                <NewFolderRow
                  onCommit={(name) => {
                    void createFolder(node.path, name);
                  }}
                />
              </li>
            )}
            {isOpen && hasSubfolders && (
              <FolderGroupings
                depth={depth + 1}
                nodes={node.children}
                noteCount={noteCount}
                onContextMenu={onContextMenu}
                projects={projects}
              />
            )}
          </React.Fragment>
        );
      })}
    </>
  );
}

/** The All Notes window's header action: New folder at the vault root. */
export function NewFolderAction() {
  const { activeVault } = useSidebarScope();
  const newFolderParent = useFolderEditStore((s) => s.newFolderParent);
  if (!activeVault) return null;
  return (
    <IconButton
      size="sm"
      label="New folder"
      aria-expanded={newFolderParent === activeVault.path}
      // Keeps an open name field from blurring, so a second click can commit it.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        if (newFolderParent === activeVault.path) {
          dismissNewFolder();
          return;
        }
        openNewFolder(activeVault.path);
      }}
    >
      <Icon icon="uil:folder-plus" className="h-3.5 w-3.5" aria-hidden="true" />
    </IconButton>
  );
}

/**
 * All Notes and the vault's folder tree (project folders are under Projects).
 * New folder is in the window header (NewFolderAction).
 */
export function AllNotesTool() {
  const { activeVault, vaultFolderPaths, vaultNotes, vaultProjects } = useSidebarScope();
  const activeView = useUIStore((s) => s.activeView);
  const selectedGrouping = useUIStore((s) => s.selectedGrouping);
  const newFolderParent = useFolderEditStore((s) => s.newFolderParent);
  const { openFolderMenu, menu } = useFolderMenu();

  const tree = useMemo(() => {
    if (!activeVault) return [];
    return omitProjectFolders(
      buildTree(vaultNotes, activeVault.path, vaultFolderPaths),
      vaultProjects,
    );
  }, [vaultNotes, activeVault, vaultFolderPaths, vaultProjects]);

  function noteCount(folderPath: string) {
    const prefix = `${folderPath}/`;
    return vaultNotes.filter((n) => n.filePath.startsWith(prefix)).length;
  }

  if (!activeVault) {
    return <p className="px-2 py-1 text-xs opacity-40">Add a vault to see its notes</p>;
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
      <ul className="py-1">
        <li>
          <button
            type="button"
            onClick={() => showGrouping({ type: "all", id: null })}
            className={`flex w-full items-center gap-2 px-2 py-1.5 text-sm transition-colors ${
              selectedGrouping.type === "all" && activeView === "notes"
                ? "bg-base-300 text-base-content"
                : "text-base-content/60 hover:bg-base-200 hover:text-base-content"
            }`}
          >
            <span className="flex-1 text-left">All Notes</span>
            <span className="text-xs opacity-40">{vaultNotes.length}</span>
          </button>
        </li>

        {newFolderParent === activeVault.path && (
          <li>
            <NewFolderRow
              onCommit={(name) => {
                void createFolder(activeVault.path, name);
              }}
            />
          </li>
        )}

        <FolderGroupings
          nodes={tree}
          noteCount={noteCount}
          onContextMenu={openFolderMenu}
          projects={vaultProjects}
        />
      </ul>

      {menu}
    </div>
  );
}

export const allNotesTool: ToolDefinition = {
  id: ALL_NOTES_TOOL,
  label: "All Notes",
  render: () => (
    <Dock.Tab title="All Notes" actions={<NewFolderAction />}>
      <AllNotesTool />
    </Dock.Tab>
  ),
};
