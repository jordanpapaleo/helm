/**
 * Note files this window changed recently through `tauriCommands`. The vault
 * watcher reports Helm's own writes, deletes, and renames back as events;
 * matching against these lists tells them apart from changes made by another
 * process (an agent in the vault folder, another editor, a sync pull).
 */
const OWN_CHANGE_TTL_MS = 120_000;
const OWN_CHANGE_MAX = 200;

type Entry = { key: string; at: number };

const writes: Entry[] = [];
/**
 * The last content Helm wrote to each path, kept until overwritten. Unlike
 * the 2-minute echo list, this answers "did Helm write the version that an
 * external edit just replaced?" however long ago the save was.
 */
const lastWriteByPath = new Map<string, string>();
const removals: Entry[] = [];

function prune(list: Entry[], now: number) {
  while (
    list.length > 0 &&
    (now - list[0].at > OWN_CHANGE_TTL_MS || list.length > OWN_CHANGE_MAX)
  ) {
    list.shift();
  }
}

function record(list: Entry[], key: string) {
  const now = Date.now();
  list.push({ key, at: now });
  prune(list, now);
}

function has(list: Entry[], key: string): boolean {
  prune(list, Date.now());
  return list.some((entry) => entry.key === key);
}

/** Helm is about to write `content` to a note file. */
export function recordOwnWrite(content: string, filePath?: string): void {
  record(writes, content);
  if (filePath !== undefined) lastWriteByPath.set(filePath, content);
}

/** The last content Helm wrote to `filePath`, if any. */
export function lastOwnWrite(filePath: string): string | undefined {
  return lastWriteByPath.get(filePath);
}

/** Helm renamed a note file; its last write now lives at the new path. */
export function moveOwnWrite(oldPath: string, newPath: string): void {
  const content = lastWriteByPath.get(oldPath);
  lastWriteByPath.delete(oldPath);
  if (content !== undefined) lastWriteByPath.set(newPath, content);
}

/** True when `content` is exactly what this window wrote in the last two minutes. */
export function isOwnWrite(content: string): boolean {
  return has(writes, content);
}

/** Helm is about to delete `filePath` or rename it away. */
export function recordOwnRemoval(filePath: string): void {
  record(removals, filePath);
}

/** True when this window deleted or renamed away `filePath` in the last two minutes. */
export function isOwnRemoval(filePath: string): boolean {
  return has(removals, filePath);
}

/** Test helper. */
export function clearOwnWrites(): void {
  writes.length = 0;
  lastWriteByPath.clear();
  removals.length = 0;
}
