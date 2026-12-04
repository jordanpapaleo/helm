import { describe, expect, it } from "vitest";
import {
  applySettings,
  DEFAULT_SETTINGS,
  NOTE_CONTENT_STYLE,
  normalizeSettings,
  noteFontFamily,
} from "./settings";

describe("note font", () => {
  it("defaults to the system face notes already use", () => {
    expect(DEFAULT_SETTINGS.noteFont).toBe("system");
    expect(noteFontFamily("system")).toBe("var(--font-sans)");
    expect(NOTE_CONTENT_STYLE).toContain("font-family: var(--editor-font-family)");
  });

  it("keeps a saved font and drops an unknown one", () => {
    const saved = normalizeSettings({ noteFont: "serif", fontSize: 18 });
    expect(saved.noteFont).toBe("serif");
    expect(saved.fontSize).toBe(18);
    expect(saved.lineHeight).toBe(DEFAULT_SETTINGS.lineHeight);

    expect(normalizeSettings({ fontSize: 18 }).noteFont).toBe("system");
    expect(normalizeSettings({ noteFont: "comic-sans" }).noteFont).toBe("system");
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
  });
});

describe("normalizeSettings", () => {
  it("drops a saved key that is no longer a setting", () => {
    const loaded = normalizeSettings({ pinnedNotesFloat: false, fontSize: 18 });
    expect(loaded).not.toHaveProperty("pinnedNotesFloat");
    expect(loaded).toEqual({ ...DEFAULT_SETTINGS, fontSize: 18 });
  });

  it("drops a saved enableProjects; Projects are always on", () => {
    for (const enableProjects of [false, true]) {
      const loaded = normalizeSettings({ enableProjects, fontSize: 18 });
      expect(loaded).not.toHaveProperty("enableProjects");
      expect(loaded).toEqual({ ...DEFAULT_SETTINGS, fontSize: 18 });
    }
    expect(DEFAULT_SETTINGS).not.toHaveProperty("enableProjects");
  });

  it("applies the font as a note-text custom property", () => {
    applySettings({ ...DEFAULT_SETTINGS, noteFont: "mono" });
    expect(document.documentElement.style.getPropertyValue("--editor-font-family")).toBe(
      noteFontFamily("mono"),
    );

    applySettings(DEFAULT_SETTINGS);
    expect(document.documentElement.style.getPropertyValue("--editor-font-family")).toBe(
      "var(--font-sans)",
    );
  });
});
