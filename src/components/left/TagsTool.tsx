import { Icon } from "@iconify/react";
import { Dock, type ToolDefinition } from "@jordanpapaleo/voltron-ui";
import { confirm } from "@tauri-apps/plugin-dialog";
import React, { useMemo, useState } from "react";
import { tagDropId } from "../../lib/note-drag";
import { normalizeTagName, noteMatchesTag, tagMatches } from "../../lib/tags";
import { TAGS_TOOL } from "../../store/left-dock";
import { buildTagTree, type TagNode, useNoteStore } from "../../store/notes";
import { reportError } from "../../store/toast";
import { useUIStore } from "../../store/ui";
import { NoteDropSurface } from "../layout/NoteDropSurface";
import { ContextMenu, type ContextMenuItem } from "../sidebar/ContextMenu";
import { RenameInput } from "../sidebar/RenameInput";
import { dropNoteOnTag, showGrouping } from "./folder-actions";
import { useSidebarScope } from "./sidebar-scope";

function totalNotes(node: TagNode): number {
  const childCount = Object.values(node.children).reduce(
    (sum, child) => sum + totalNotes(child),
    0,
  );
  return node.notes.length + childCount;
}

function TagGroupings({
  tags,
  parentPath = "",
  depth = 0,
  onContextMenu,
  renamingTag,
  onRenameCommit,
  onRenameCancel,
}: {
  tags: Record<string, TagNode>;
  parentPath?: string;
  depth?: number;
  onContextMenu: (e: React.MouseEvent, tagPath: string) => void;
  renamingTag: string | null;
  /** `newName` is the leaf name; the parent path is preserved by the caller. */
  onRenameCommit: (tagPath: string, newName: string) => void;
  onRenameCancel: () => void;
}) {
  const selectedGrouping = useUIStore((s) => s.selectedGrouping);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const entries = Object.entries(tags).sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) return null;

  return (
    <>
      {entries.map(([name, node]) => {
        const fullPath = parentPath ? `${parentPath}/${name}` : name;
        const isActive = selectedGrouping.type === "tag" && selectedGrouping.id === fullPath;
        const hasChildren = Object.keys(node.children).length > 0;
        const isOpen = !collapsed.has(fullPath);
        const count = totalNotes(node);
        const isRenaming = renamingTag === fullPath;

        return (
          <React.Fragment key={fullPath}>
            <li>
              <NoteDropSurface
                dropId={tagDropId(fullPath)}
                className={`flex w-full items-center gap-1 py-1 text-sm transition-colors ${
                  isActive
                    ? "bg-base-300 text-base-content"
                    : "text-base-content/60 hover:bg-base-200 hover:text-base-content"
                }`}
                style={{ paddingLeft: depth * 12 + 8 }}
                onContextMenu={(e) => onContextMenu(e, fullPath)}
                onDropNote={(noteId) => dropNoteOnTag(noteId, fullPath)}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (hasChildren) {
                      setCollapsed((prev) => {
                        const next = new Set(prev);
                        next.has(fullPath) ? next.delete(fullPath) : next.add(fullPath);
                        return next;
                      });
                    }
                  }}
                  className="flex h-5 w-5 shrink-0 items-center justify-center"
                  aria-label={isOpen ? "Collapse" : "Expand"}
                >
                  {hasChildren && (
                    <Icon
                      icon="uil:angle-right"
                      className={`h-3 w-3 transition-transform ${isOpen ? "rotate-90" : ""}`}
                      aria-hidden="true"
                    />
                  )}
                </button>
                {isRenaming ? (
                  <div className="flex flex-1 min-w-0 items-center gap-1.5 pr-2">
                    <span className="text-base-content/40">#</span>
                    <RenameInput
                      initial={name}
                      onCommit={(value) => onRenameCommit(fullPath, value)}
                      onCancel={onRenameCancel}
                      className="flex-1 rounded bg-base-100 px-1 text-sm text-base-content outline outline-1 outline-primary"
                    />
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => showGrouping({ type: "tag", id: fullPath })}
                    className="flex flex-1 min-w-0 items-center gap-1.5 pr-2"
                  >
                    <span className="text-base-content/40">#</span>
                    <span className="flex-1 truncate text-left">{name}</span>
                    {count > 0 && <span className="shrink-0 text-xs opacity-40">{count}</span>}
                  </button>
                )}
              </NoteDropSurface>
            </li>
            {isOpen && hasChildren && (
              <TagGroupings
                tags={node.children}
                parentPath={fullPath}
                depth={depth + 1}
                onContextMenu={onContextMenu}
                renamingTag={renamingTag}
                onRenameCommit={onRenameCommit}
                onRenameCancel={onRenameCancel}
              />
            )}
          </React.Fragment>
        );
      })}
    </>
  );
}

/**
 * Commit an inline tag rename. Like folder rename, the input holds the *leaf*
 * name, so the parent path is preserved: renaming the "project" row under
 * "work" to "alpha" produces "work/alpha". Descendants follow automatically
 * (see renameTag in the notes store).
 */
async function renameTag(tagPath: string, newLeafName: string) {
  const leaf = normalizeTagName(newLeafName);
  if (!leaf) return;
  const parent = tagPath.split("/").slice(0, -1).join("/");
  const newTag = parent ? `${parent}/${leaf}` : leaf;
  if (newTag === tagPath) return;

  try {
    await useNoteStore.getState().renameTag(tagPath, newTag);
  } catch (e) {
    reportError("Failed to rename tag", e);
    return;
  }

  // Follow the renamed tag if it (or one of its descendants) was selected.
  const current = useUIStore.getState().selectedGrouping;
  if (current.type === "tag" && current.id && tagMatches(current.id, tagPath)) {
    useUIStore
      .getState()
      .setSelectedGrouping({ type: "tag", id: newTag + current.id.slice(tagPath.length) });
  }
}

async function deleteTag(tagPath: string) {
  const affected = useNoteStore.getState().notes.filter((n) => noteMatchesTag(n, tagPath)).length;
  const ok = await confirm(
    `Remove #${tagPath} — and any tags nested under it — from ${affected} note${
      affected === 1 ? "" : "s"
    }? The tag is deleted from the note text as well. This cannot be undone.`,
    { title: "Delete Tag", kind: "warning" },
  );
  if (!ok) return;

  try {
    await useNoteStore.getState().deleteTag(tagPath);
  } catch (e) {
    reportError("Failed to delete tag", e);
    return;
  }

  const current = useUIStore.getState().selectedGrouping;
  if (current.type === "tag" && current.id && tagMatches(current.id, tagPath)) {
    useUIStore.getState().setSelectedGrouping({ type: "all", id: null });
  }
}

/** The tag tree of visible notes: open, rename, delete, and drop a note to tag it. */
export function TagsTool() {
  const { activeVault, discoveryNotes } = useSidebarScope();
  const tagTree = useMemo(() => buildTagTree(discoveryNotes), [discoveryNotes]);
  const [renamingTag, setRenamingTag] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: ContextMenuItem[] } | null>(null);

  function openTagMenu(e: React.MouseEvent, tagPath: string) {
    e.preventDefault();
    e.stopPropagation();
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        { kind: "action", label: "Rename Tag", onClick: () => setRenamingTag(tagPath) },
        { kind: "separator" },
        {
          kind: "action",
          label: "Delete Tag",
          danger: true,
          onClick: () => {
            void deleteTag(tagPath);
          },
        },
      ],
    });
  }

  if (!activeVault) {
    return <p className="px-2 py-1 text-xs opacity-40">Add a vault to see its tags</p>;
  }
  if (Object.keys(tagTree).length === 0) {
    return <p className="px-2 py-1 text-xs opacity-40">No tags</p>;
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
      <ul className="py-1">
        <TagGroupings
          tags={tagTree}
          onContextMenu={openTagMenu}
          renamingTag={renamingTag}
          onRenameCommit={(tagPath, name) => {
            setRenamingTag(null);
            void renameTag(tagPath, name);
          }}
          onRenameCancel={() => setRenamingTag(null)}
        />
      </ul>
      {menu && (
        <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />
      )}
    </div>
  );
}

export const tagsTool: ToolDefinition = {
  id: TAGS_TOOL,
  label: "Tags",
  render: () => (
    <Dock.Tab title="Tags">
      <TagsTool />
    </Dock.Tab>
  ),
};
