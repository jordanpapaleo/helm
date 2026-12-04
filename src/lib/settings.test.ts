import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, NOTE_CONTENT_STYLE, normalizeSettings } from "./settings";

describe("note content style", () => {
  it("follows the shared Typography variables", () => {
    expect(NOTE_CONTENT_STYLE).toContain("font-family: var(--vt-font-family)");
    expect(NOTE_CONTENT_STYLE).toContain("font-size: var(--vt-font-size)");
    expect(NOTE_CONTENT_STYLE).toContain("line-height: var(--vt-line-height)");
    expect(NOTE_CONTENT_STYLE).not.toContain("--editor-");
  });
});

describe("normalizeSettings", () => {
  it("drops a saved key that is no longer a setting", () => {
    const loaded = normalizeSettings({ pinnedNotesFloat: false, showArchivedNotes: true });
    expect(loaded).not.toHaveProperty("pinnedNotesFloat");
    expect(loaded).toEqual({ ...DEFAULT_SETTINGS, showArchivedNotes: true });
  });

  it("drops the old typography keys (now the shared Typography setting)", () => {
    const loaded = normalizeSettings({ noteFont: "serif", fontSize: 18, lineHeight: 2 });
    for (const key of ["noteFont", "fontSize", "lineHeight"])
      expect(loaded).not.toHaveProperty(key);
    expect(loaded).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
  });

  it("drops a saved enableProjects; Projects are always on", () => {
    for (const enableProjects of [false, true]) {
      const loaded = normalizeSettings({ enableProjects, showArchivedNotes: true });
      expect(loaded).not.toHaveProperty("enableProjects");
      expect(loaded).toEqual({ ...DEFAULT_SETTINGS, showArchivedNotes: true });
    }
  });
});
