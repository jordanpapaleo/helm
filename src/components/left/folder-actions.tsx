// Folder and project actions shared by the Projects and All Notes windows.
// They live in separate dock windows, so the open new-folder field and the
// folder being renamed are kept in a store rather than in one component.
import { confirm } from "@tauri-apps/plugin-dialog";
import type React from "react";
import { useState } from "react";
import { flushSync } from "react-dom";
import { create } from "zustand";
import { createNote } from "../../lib/create-note";
import { joinFolderPath } from "../../lib/file-tree";
import { rememberCreatedFolder } from "../../lib/known-folders";
import { addTagFromDrop, moveNoteToFolder } from "../../lib/note-drop";
import { promoteFolder } from "../../lib/project-actions";
import { isSameOrInside, normalizePath, type Project, pathsOverlap } from "../../lib/projects";
import { tauriCommands } from "../../lib/tauri-commands";
import { listTemplateChoices } from "../../lib/templates";
import { revealNotesList } from "../../store/left-dock";
import { useNoteStore } from "../../store/notes";
import { useProjectStore } from "../../store/projects";
import { reportError } from "../../store/toast";
import { type Grouping, useUIStore } from "../../store/ui";
import { ContextMenu, type ContextMenuItem } from "../sidebar/ContextMenu";
import { commitOpenFolderName, focusNewFolderInput } from "../sidebar/NewFolderRow";
import { useSidebarScope } from "./sidebar-scope";

interface FolderEditState {
  /** The folder whose new-subfolder field is open. */
  newFolderParent: string | null;
  /** The folder being renamed inline. */
  renamingFolderPath: string | null;
}

export const useFolderEditStore = create<FolderEditState>(() => ({
  newFolderParent: null,
  renamingFolderPath: null,
}));

export function setRenamingFolderPath(path: string | null) {
  useFolderEditStore.setState({ renamingFolderPath: path });
}

/**
 * Show a grouping's notes: the Notes view with that grouping, and the left
 * Notes window focused (or added back if it was closed).
 */
export function showGrouping(grouping: Grouping) {
  const { navigate } = useUIStore.getState();
  navigate({
    view: "notes",
    selectedNoteId: useNoteStore.getState().selectedNoteId,
    selectedGrouping: grouping,
  });
  revealNotesList();
}

/** Like showGrouping, without a Back/Forward entry (Archive, Trash, vault switch). */
export function setGroupingInPlace(grouping: Grouping) {
  const { setSelectedGrouping, setView } = useUIStore.getState();
  setSelectedGrouping(grouping);
  setView("notes");
  revealNotesList();
}

export function openProject(project: Project) {
  // The notes captured by a render are stale after an awaited write, so a
  // project created or converted in this click would look like it had no page.
  const mainPage = useNoteStore.getState().notes.find((note) => note.id === project.mainPageId);
  if (!mainPage) {
    reportError("Project main page is missing", new Error(`No note with id ${project.mainPageId}`));
  }
  useUIStore.getState().navigate({
    view: "notes",
    selectedNoteId: mainPage?.id ?? null,
    selectedGrouping: { type: "folder", id: project.rootPath },
  });
  revealNotesList();
}

export function leaveProject() {
  useUIStore.getState().navigate({
    view: "dashboard",
    selectedNoteId: null,
    selectedGrouping: { type: "all", id: null },
  });
}

/** The active vault, or the first one (as New Note does). */
function activeVault() {
  const { vaults, activeVaultId } = useNoteStore.getState();
  return vaults.find((v) => v.id === activeVaultId) ?? vaults[0];
}

export function createNoteInFolder(folderPath: string, templateId: string | null) {
  void createNote({ folderPath, vaultId: activeVault()?.id, templateId });
}

// Show the name field and put the caret in it before the click returns.
// WKWebView ignores a focus() that runs later, outside the user gesture.
export function openNewFolder(parentPath: string) {
  if (useFolderEditStore.getState().newFolderParent !== parentPath && commitOpenFolderName()) {
    return;
  }
  flushSync(() => useFolderEditStore.setState({ newFolderParent: parentPath }));
  focusNewFolderInput();
}

// The New folder button prevents the mousedown from blurring the field, so
// a second click has to commit a typed name itself. A blank field just closes.
export function dismissNewFolder() {
  if (commitOpenFolderName()) return;
  useFolderEditStore.setState({ newFolderParent: null });
}

// Single create-folder path shared by the root "New folder" button and the
// per-folder "New Subfolder" action. Optimistically registers the new path in
// the store so an empty folder shows immediately instead of waiting on the
// filesystem watcher. Folder names are used raw (no slugify).
export async function createFolder(parentPath: string, name: string) {
  if (name) {
    const newPath = joinFolderPath(parentPath, name);
    try {
      await tauriCommands.createFolder(newPath);
      rememberCreatedFolder(newPath);
    } catch (e) {
      reportError("Failed to create folder", e);
    }
  }
  useFolderEditStore.setState({ newFolderParent: null });
}

export async function renameFolder(oldPath: string, newName: string) {
  const trimmed = newName.trim();
  const parent = oldPath.split("/").slice(0, -1).join("/");
  const newPath = parent ? `${parent}/${trimmed}` : trimmed;
  try {
    await useNoteStore.getState().renameFolder(oldPath, newName);
  } catch (e) {
    reportError("Failed to rename folder", e);
    setRenamingFolderPath(null);
    return;
  }
  setRenamingFolderPath(null);
  if (!trimmed || normalizePath(newPath) === normalizePath(oldPath)) return;
  const current = useUIStore.getState().selectedGrouping;
  if (current.type === "folder" && current.id && isSameOrInside(current.id, oldPath)) {
    const id = normalizePath(current.id);
    const old = normalizePath(oldPath);
    const next = normalizePath(newPath);
    useUIStore.getState().setSelectedGrouping({
      type: "folder",
      id: id === old ? next : `${next}${id.slice(old.length)}`,
    });
  }
}

export async function deleteFolder(folderPath: string) {
  const name = folderPath.split("/").pop();
  const ok = await confirm(`Delete folder "${name}" and all its contents? This cannot be undone.`, {
    title: "Delete Folder",
    kind: "warning",
  });
  if (!ok) return;
  const { notes, selectedNoteId, selectNote, removeNote } = useNoteStore.getState();
  for (const n of notes) {
    if (n.filePath.startsWith(`${folderPath}/`)) {
      if (n.id === selectedNoteId) selectNote(null);
      removeNote(n.id);
    }
  }
  try {
    await tauriCommands.deleteFolder(folderPath);
  } catch (e) {
    reportError("Failed to delete folder", e);
    return;
  }
  const { knownFolderPaths, setKnownFolderPaths } = useNoteStore.getState();
  setKnownFolderPaths(knownFolderPaths.filter((path) => !isSameOrInside(path, folderPath)));
  const projects = useProjectStore.getState();
  projects.setProjects(
    projects.projects.filter((project) => !isSameOrInside(project.rootPath, folderPath)),
  );
  const current = useUIStore.getState().selectedGrouping;
  if (current.type === "folder" && current.id && isSameOrInside(current.id, folderPath)) {
    useUIStore.getState().setSelectedGrouping({ type: "all", id: null });
  }
}

export async function promoteToProject(folderPath: string) {
  const vault = activeVault();
  if (!vault) return;
  try {
    const created = await promoteFolder({
      vaultId: vault.id,
      vaultPath: vault.path,
      folderPath,
    });
    openProject(created.project);
  } catch (error) {
    reportError("Failed to promote folder", error);
  }
}

/** A note dropped on a folder, project folder or vault row moves into it. */
export function dropNoteOnFolder(noteId: string, folderPath: string) {
  const note = useNoteStore.getState().notes.find((item) => item.id === noteId);
  if (!note) return;
  void moveNoteToFolder(note, folderPath);
}

/** Puts a folder's absolute path on the clipboard. */
export function copyFolderPath(folderPath: string) {
  void (async () => {
    try {
      await navigator.clipboard.writeText(folderPath);
    } catch (error) {
      reportError("Failed to copy folder path", error);
    }
  })();
}

/** A note dropped on a tag gets that tag. */
export function dropNoteOnTag(noteId: string, tagPath: string) {
  const note = useNoteStore.getState().notes.find((item) => item.id === noteId);
  if (!note) return;
  void addTagFromDrop(note, tagPath);
}

/**
 * The folder right-click menu (New Note Here, New Subfolder, Rename, Copy
 * path, Convert to Project, Delete). Returns the handler to open it and the menu to render.
 */
export function useFolderMenu() {
  const [menu, setMenu] = useState<{ x: number; y: number; folderPath: string } | null>(null);
  const { notes, vaults, activeVault: vault, projects } = useSidebarScope();
  const newFolderParent = useFolderEditStore((s) => s.newFolderParent);

  function canPromote(folderPath: string): boolean {
    if (!vault) return false;
    if (normalizePath(folderPath) === normalizePath(vault.path)) return false;
    return !projects.some((project) => pathsOverlap(folderPath, project.rootPath));
  }

  // Built on each render so a rename, unflag, or deletion updates an open menu
  // instead of leaving a stale id that createNote would treat as a blank note.
  function items(folderPath: string): ContextMenuItem[] {
    return [
      {
        kind: "submenu",
        label: "New Note Here",
        items: [
          { label: "Blank", onClick: () => createNoteInFolder(folderPath, null) },
          ...listTemplateChoices(notes, vaults).map((choice) => ({
            label: choice.label,
            onClick: () => createNoteInFolder(folderPath, choice.id),
          })),
        ],
      },
      {
        kind: "action",
        label: "New Subfolder",
        onClick: () => {
          if (newFolderParent === folderPath) {
            dismissNewFolder();
            return;
          }
          setGroupingInPlace({ type: "folder", id: folderPath });
          openNewFolder(folderPath);
        },
      },
      {
        kind: "action",
        label: "Rename",
        onClick: () => setRenamingFolderPath(folderPath),
      },
      {
        kind: "action",
        label: "Copy path",
        onClick: () => copyFolderPath(folderPath),
      },
      ...(canPromote(folderPath)
        ? [
            {
              kind: "action" as const,
              label: "Convert to Project",
              onClick: () => {
                void promoteToProject(folderPath);
              },
            },
          ]
        : []),
      { kind: "separator" },
      {
        kind: "action",
        label: "Delete",
        danger: true,
        onClick: () => {
          void deleteFolder(folderPath);
        },
      },
    ];
  }

  function openFolderMenu(e: React.MouseEvent, folderPath: string) {
    e.preventDefault();
    e.stopPropagation();
    setMenu({ x: e.clientX, y: e.clientY, folderPath });
  }

  const element = menu ? (
    <ContextMenu
      x={menu.x}
      y={menu.y}
      items={items(menu.folderPath)}
      onClose={() => setMenu(null)}
    />
  ) : null;

  return { openFolderMenu, menu: element };
}
