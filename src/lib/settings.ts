/**
 * Inline style for note body surfaces (editor, markdown source, print, pinned notes).
 * The shared Typography setting (Voltron UI) sets the app font, size and line height,
 * notes included; this style makes the note surfaces read the same variables.
 * Code blocks keep `--font-mono`.
 */
export const NOTE_CONTENT_STYLE = [
  "font-family: var(--vt-font-family)",
  "font-size: var(--vt-font-size)",
  "line-height: var(--vt-line-height)",
].join("; ");

export interface Settings {
  autocompleteWikiLinks: boolean;
  autoSaveOnEdit: boolean;
  showNoteCountOnTags: boolean;
  /** When false, archived notes are hidden from discovery views. */
  showArchivedNotes: boolean;
  defaultNoteView: "editor" | "markdown";
}

export const DEFAULT_SETTINGS: Settings = {
  autocompleteWikiLinks: true,
  autoSaveOnEdit: true,
  showNoteCountOnTags: true,
  showArchivedNotes: false,
  defaultNoteView: "editor",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Merge a persisted blob with defaults. Keys that are not settings (including
 * the old font, fontSize and lineHeight, now the shared Typography setting) are
 * dropped so a value saved by an older version is not written back.
 */
export function normalizeSettings(value: unknown): Settings {
  if (!isRecord(value)) return { ...DEFAULT_SETTINGS };
  const known = Object.fromEntries(
    Object.entries(value).filter(([key]) => Object.hasOwn(DEFAULT_SETTINGS, key)),
  ) as Partial<Settings>;
  return { ...DEFAULT_SETTINGS, ...known };
}
