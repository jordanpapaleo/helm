import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../lib/settings";
import { useSettingsStore } from "./settings";

beforeEach(() => {
  localStorage.clear();
  act(() => {
    useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
  });
});

describe("useSettingsStore", () => {
  describe("updateSettings", () => {
    it("partial update: updates only the specified field", () => {
      const { result } = renderHook(() => useSettingsStore());
      act(() => {
        result.current.updateSettings({ autoSaveOnEdit: false });
      });
      expect(result.current.settings.autoSaveOnEdit).toBe(false);
      expect(result.current.settings.autocompleteWikiLinks).toBe(
        DEFAULT_SETTINGS.autocompleteWikiLinks,
      );
      expect(result.current.settings.showNoteCountOnTags).toBe(
        DEFAULT_SETTINGS.showNoteCountOnTags,
      );
      expect(result.current.settings.showArchivedNotes).toBe(DEFAULT_SETTINGS.showArchivedNotes);
    });

    it("drops a saved enableProjects and the old typography keys on load", async () => {
      localStorage.setItem(
        "helm-settings",
        JSON.stringify({ enableProjects: false, noteFont: "serif", fontSize: 20, lineHeight: 2 }),
      );
      vi.resetModules();
      const { useSettingsStore: reloaded } = await import("./settings");
      const loaded = reloaded.getState().settings;
      for (const key of ["enableProjects", "noteFont", "fontSize", "lineHeight"]) {
        expect(loaded).not.toHaveProperty(key);
      }
    });

    it("persists show archived notes, which defaults to off", () => {
      const { result } = renderHook(() => useSettingsStore());
      expect(result.current.settings.showArchivedNotes).toBe(false);
      act(() => {
        result.current.updateSettings({ showArchivedNotes: true });
      });
      expect(result.current.settings.showArchivedNotes).toBe(true);
      const stored = JSON.parse(localStorage.getItem("helm-settings") ?? "{}");
      expect(stored.showArchivedNotes).toBe(true);
    });
  });

  describe("resetSettings", () => {
    it("restores default settings after update", () => {
      const { result } = renderHook(() => useSettingsStore());
      act(() => {
        result.current.updateSettings({ autoSaveOnEdit: false });
      });
      act(() => {
        result.current.resetSettings();
      });
      expect(result.current.settings).toEqual(DEFAULT_SETTINGS);
    });

    it("writes DEFAULT_SETTINGS to localStorage after reset", () => {
      const { result } = renderHook(() => useSettingsStore());
      act(() => {
        result.current.updateSettings({ autoSaveOnEdit: false });
      });
      act(() => {
        result.current.resetSettings();
      });
      expect(JSON.parse(localStorage.getItem("helm-settings") ?? "{}")).toEqual(DEFAULT_SETTINGS);
    });
  });
});
