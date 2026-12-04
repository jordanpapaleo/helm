import { Icon } from "@iconify/react";
import { IconButton } from "@jordanpapaleo/voltron-ui";
import { confirm } from "@tauri-apps/plugin-dialog";
import { useMemo, useState } from "react";
import { isArchived } from "../../lib/archive";
import { serializeNote } from "../../lib/note-parser";
import { planTrashRestore, reportPathCollisions } from "../../lib/restore-trash";
import { tauriCommands } from "../../lib/tauri-commands";
import { occupiedNotePaths, useNoteStore } from "../../store/notes";
import { reportError } from "../../store/toast";
import { useTrashStore } from "../../store/trash";
import { useUIStore } from "../../store/ui";
import { ContextMenu } from "../sidebar/ContextMenu";
import { setGroupingInPlace } from "./folder-actions";

async function restoreAll() {
  const items = [...useTrashStore.getState().items];
  if (items.length === 0) return;
  const occupied = occupiedNotePaths();
  // One snapshot per path. The rest stay in Trash with their original content
  // so a later write cannot replace an earlier one and then drop both entries.
  const { restore, held } = planTrashRestore(items, occupied);
  const { addNote } = useNoteStore.getState();
  let failed = 0;
  let lastError: unknown;
  for (const item of restore) {
    try {
      await tauriCommands.writeNote(item.note.filePath, serializeNote(item.note));
      addNote(item.note);
      useTrashStore.getState().removeFromTrash(item.note.id);
    } catch (error) {
      failed += 1;
      lastError = error;
    }
  }
  if (failed > 0) {
    reportError(
      `Failed to restore ${failed} of ${items.length} ${items.length === 1 ? "note" : "notes"}`,
      lastError,
    );
  }
  reportPathCollisions(held);
}

async function deleteAll() {
  const items = useTrashStore.getState().items;
  if (items.length === 0) return;
  const ok = await confirm(
    `Permanently delete all ${items.length} ${
      items.length === 1 ? "note" : "notes"
    } in Trash? This cannot be undone.`,
    { title: "Delete all", kind: "warning" },
  );
  if (!ok) return;
  const removed = useTrashStore.getState().removeAll();
  const selected = useNoteStore.getState().selectedNoteId;
  if (selected && removed.some((item) => item.note.id === selected)) {
    useNoteStore.getState().selectNote(null);
  }
}

/**
 * Archive and Trash as icon buttons in the left panel footer, beside Settings.
 * Each opens its grouping; Trash also has a context menu (Restore all, Delete all).
 */
export function ArchiveTrashButtons() {
  const notes = useNoteStore((s) => s.notes);
  const activeVaultId = useNoteStore((s) => s.activeVaultId);
  const selectedGrouping = useUIStore((s) => s.selectedGrouping);
  const trashCount = useTrashStore((s) => s.items.length);
  const [trashMenu, setTrashMenu] = useState<{ x: number; y: number } | null>(null);

  const archiveCount = useMemo(() => {
    const scoped = activeVaultId ? notes.filter((note) => note.vaultId === activeVaultId) : notes;
    return scoped.filter((note) => isArchived(note.frontmatter)).length;
  }, [activeVaultId, notes]);

  const active = (type: "archive" | "trash") =>
    selectedGrouping.type === type ? "text-primary" : "";

  return (
    <>
      <IconButton
        label="Archive"
        title={archiveCount > 0 ? `Archive (${archiveCount})` : "Archive"}
        aria-pressed={selectedGrouping.type === "archive"}
        className={active("archive")}
        onClick={() => setGroupingInPlace({ type: "archive", id: null })}
      >
        <Icon icon="uil:archive" className="h-5 w-5" aria-hidden="true" />
      </IconButton>
      <IconButton
        label="Trash"
        title={trashCount > 0 ? `Trash (${trashCount})` : "Trash"}
        aria-haspopup="menu"
        aria-pressed={selectedGrouping.type === "trash"}
        className={active("trash")}
        onClick={() => setGroupingInPlace({ type: "trash", id: null })}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setTrashMenu({ x: e.clientX, y: e.clientY });
        }}
        onKeyDown={(e) => {
          if (e.key !== "ContextMenu" && !(e.shiftKey && e.key === "F10")) return;
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          setTrashMenu({ x: rect.left, y: rect.bottom });
        }}
      >
        <Icon icon="uil:trash-alt" className="h-5 w-5" aria-hidden="true" />
      </IconButton>
      {trashMenu && (
        <ContextMenu
          x={trashMenu.x}
          y={trashMenu.y}
          items={[
            {
              kind: "action",
              label: "Restore all",
              onClick: () => {
                void restoreAll();
              },
            },
            {
              kind: "action",
              label: "Delete all",
              danger: true,
              onClick: () => {
                void deleteAll();
              },
            },
          ]}
          onClose={() => setTrashMenu(null)}
        />
      )}
    </>
  );
}
