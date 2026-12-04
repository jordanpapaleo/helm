import { allLoadedNotes, sameFrontmatter, useNoteStore } from "../store/notes";
import type { Note } from "../types/note";
import { normalizeContent, parseNote, serializeNote } from "./note-parser";
import { isOwnRemoval, isOwnWrite, lastOwnWrite } from "./own-writes";
import { tauriCommands } from "./tauri-commands";

/**
 * Note history for edits Helm did not make. Helm snapshots before its own
 * writes and the MCP server before its writes; anything else that rewrites or
 * deletes a note file (an agent working in the vault folder, another editor,
 * a git pull) would otherwise lose the previous version. The previous version
 * is the one Helm last loaded, so it is serialized from the notes store.
 *
 * When that version is one Helm wrote itself, it is the user's own work and
 * may be younger than the 5-minute coalescing window (the save's pre-write
 * snapshot holds the version before it). It is forced into history with the
 * exact text Helm wrote. Consecutive external edits (agent after agent) keep
 * the normal window so a busy agent cannot flood the 50-snapshot history.
 */

function loadedAt(filePath: string): Note | undefined {
  return allLoadedNotes().find((note) => note.filePath === filePath);
}

function vaultPathOf(note: Note): string | null {
  return useNoteStore.getState().vaults.find((vault) => vault.id === note.vaultId)?.path ?? null;
}

/** Round-trip through the file format so in-memory defaults (`links: undefined` vs `[]`) compare equal. */
function canonical(note: Note): Note {
  return parseNote(serializeNote(note), note.filePath);
}

function sameVersion(left: Note, right: Note): boolean {
  const a = canonical(left);
  const b = canonical(right);
  return (
    normalizeContent(a.content) === normalizeContent(b.content) &&
    sameFrontmatter(a.frontmatter, b.frontmatter)
  );
}

/** The exact text Helm wrote when the store copy is still that version, else null. */
function helmWrittenText(previous: Note): string | null {
  const written = lastOwnWrite(previous.filePath);
  if (written === undefined) return null;
  return sameVersion(parseNote(written, previous.filePath), previous) ? written : null;
}

function snapshot(previous: Note, force: boolean) {
  const vaultPath = vaultPathOf(previous);
  if (!vaultPath || !previous.id) return;
  const helmText = helmWrittenText(previous);
  const content = helmText ?? serializeNote(previous);
  const minAgeSecs = force || helmText !== null ? 0 : undefined;
  // Snapshotting must never block the store update, sync or async.
  try {
    tauriCommands.snapshotNoteContent(vaultPath, previous.id, content, minAgeSecs).catch(() => {});
  } catch {
    /* ignore */
  }
}

/**
 * Call with the file the watcher just read, before it replaces the store copy.
 * Snapshots the store copy when the file changed and Helm did not write it.
 * Coalesced like every other snapshot (one per 5 minutes per note).
 */
export function snapshotExternalChange(next: Note, diskContent: string): void {
  if (isOwnWrite(diskContent)) return;
  const previous = loadedAt(next.filePath);
  if (!previous) return;
  if (sameVersion(previous, next)) return;
  snapshot(previous, false);
}

/**
 * Call when the watcher reports a note file gone, before it leaves the store.
 * Helm's own deletes and renames are registered (see own-writes), so a note
 * still loaded at this path was removed by another process.
 * Forced (min age 0): a delete is the last chance to keep the content.
 */
export function snapshotExternalDelete(filePath: string): void {
  if (isOwnRemoval(filePath)) return;
  const previous = loadedAt(filePath);
  if (!previous) return;
  snapshot(previous, true);
}
