import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, type Settings } from "../../lib/settings";
import { useSettingsStore } from "../../store/settings";
import { SettingsModal } from "./SettingsModal";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke, convertFileSrc: (p: string) => p }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

beforeEach(() => {
  localStorage.clear();
  useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
});

function openGeneralTab() {
  render(<SettingsModal onClose={() => {}} />);
  fireEvent.click(screen.getByRole("tab", { name: "General" }));
}

describe("SettingsModal note font", () => {
  it("round-trips the choice and Restore Defaults clears it", () => {
    render(<SettingsModal onClose={() => {}} />);
    fireEvent.click(screen.getByRole("tab", { name: "Typography" }));

    const font = screen.getByLabelText("Font");
    expect(font.tagName).toBe("SELECT");
    font.focus();
    expect(font).toHaveFocus();
    expect(font).toHaveValue("system");

    fireEvent.change(font, { target: { value: "serif" } });
    expect(useSettingsStore.getState().settings.noteFont).toBe("serif");
    expect(JSON.parse(localStorage.getItem("helm-settings") ?? "{}").noteFont).toBe("serif");
    expect(document.documentElement.style.getPropertyValue("--editor-font-family")).toContain(
      "Georgia",
    );

    fireEvent.change(font, { target: { value: "papyrus" } });
    expect(useSettingsStore.getState().settings.noteFont).toBe("serif");

    fireEvent.click(screen.getByRole("button", { name: "Restore Defaults" }));
    expect(useSettingsStore.getState().settings.noteFont).toBe(DEFAULT_SETTINGS.noteFont);
    expect(font).toHaveValue("system");
    expect(JSON.parse(localStorage.getItem("helm-settings") ?? "{}").noteFont).toBe("system");
    expect(document.documentElement.style.getPropertyValue("--editor-font-family")).toBe(
      "var(--font-sans)",
    );
  });
});

describe("SettingsModal layout", () => {
  it("uses the shared Settings layout: sections on the left, the chosen one on the right", () => {
    render(<SettingsModal onClose={() => {}} />);
    expect(screen.getByRole("dialog", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole("tablist", { name: "Settings sections" })).toHaveAttribute(
      "aria-orientation",
      "vertical",
    );
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Typography",
      "Themes",
      "General",
      "Sync",
      "Models",
      "Terminal",
    ]);
    fireEvent.click(screen.getByRole("tab", { name: "Typography" }));
    expect(screen.getByRole("heading", { name: "Typography" })).toBeInTheDocument();
    expect(screen.getByText("The quick brown fox jumps over the lazy dog.")).toBeInTheDocument();
    for (const name of ["Font Size", "Line Height"]) {
      expect(screen.getByRole("slider", { name })).toBeInTheDocument();
    }
  });

  it("has no Tools section", () => {
    render(<SettingsModal onClose={() => {}} />);
    expect(screen.queryByRole("tab", { name: "Tools" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Typography",
      "Themes",
      "General",
      "Sync",
      "Models",
      "Terminal",
    ]);
    expect(screen.getByRole("heading", { name: "Typography" })).toBeInTheDocument();
  });

  it("uses the shared theme picker, light themes first", () => {
    render(<SettingsModal onClose={() => {}} />);
    fireEvent.click(screen.getByRole("tab", { name: "Themes" }));
    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(15);
    expect(radios[0]).toHaveAccessibleName("CMYK");
    fireEvent.click(screen.getByRole("radio", { name: "Nord" }));
    expect(document.documentElement.getAttribute("data-theme")).toBe("nord");
  });
});

describe("SettingsModal General tab toggles", () => {
  it("renders each setting as a labeled DaisyUI toggle at its default", () => {
    openGeneralTab();

    const rows: Array<{ name: string; checked: boolean }> = [
      { name: "Autocomplete WikiLinks", checked: true },
      { name: "Auto-save on edit", checked: true },
      { name: "Show note count on tags", checked: true },
      { name: "Show archived notes", checked: false },
      { name: "Enable Projects", checked: false },
      { name: "Default to Markdown view", checked: false },
    ];

    expect(screen.queryByRole("switch", { name: /pinned notes float/i })).toBeNull();

    for (const row of rows) {
      const toggle = screen.getByRole("switch", { name: row.name });
      expect(toggle).toHaveClass("toggle");
      expect(toggle).toHaveProperty("checked", row.checked);
    }
  });

  it("persists each toggle through the same settings fields", () => {
    openGeneralTab();

    fireEvent.click(screen.getByRole("switch", { name: "Autocomplete WikiLinks" }));
    fireEvent.click(screen.getByRole("switch", { name: "Auto-save on edit" }));
    fireEvent.click(screen.getByRole("switch", { name: "Show note count on tags" }));
    fireEvent.click(screen.getByRole("switch", { name: "Show archived notes" }));
    fireEvent.click(screen.getByRole("switch", { name: "Enable Projects" }));
    fireEvent.click(screen.getByRole("switch", { name: "Default to Markdown view" }));

    const settings = useSettingsStore.getState().settings;
    expect(settings).toMatchObject({
      autocompleteWikiLinks: false,
      autoSaveOnEdit: false,
      showNoteCountOnTags: false,
      showArchivedNotes: true,
      enableProjects: true,
      defaultNoteView: "markdown",
    } satisfies Partial<Settings>);
    expect(JSON.parse(localStorage.getItem("helm-settings") ?? "{}")).toMatchObject({
      autocompleteWikiLinks: false,
      autoSaveOnEdit: false,
      showNoteCountOnTags: false,
      showArchivedNotes: true,
      enableProjects: true,
      defaultNoteView: "markdown",
    });

    fireEvent.click(screen.getByRole("switch", { name: "Default to Markdown view" }));
    expect(useSettingsStore.getState().settings.defaultNoteView).toBe("editor");
  });

  it("toggles a setting from the keyboard", async () => {
    const user = userEvent.setup();
    openGeneralTab();

    const toggle = screen.getByRole("switch", { name: "Show archived notes" });
    toggle.focus();
    expect(toggle).toHaveFocus();
    await user.keyboard(" ");
    expect(useSettingsStore.getState().settings.showArchivedNotes).toBe(true);
    expect(toggle).toBeChecked();
  });
});

describe("SettingsModal tool sections", () => {
  it("has Models and Terminal sections", async () => {
    invoke.mockImplementation(async (cmd: string) =>
      cmd === "plugin:voltron-chat|agents_status"
        ? {
            claude: {
              installed: true,
              path: "/opt/homebrew/bin/claude",
              version: "2.1.328",
              loggedIn: false,
              authMethod: null,
              email: null,
              plan: null,
              loginExpiresAt: null,
            },
            codex: { installed: false, version: null, signedIn: false, plan: null, models: [] },
          }
        : [],
    );
    render(<SettingsModal onClose={() => {}} />);
    expect(screen.getByRole("tab", { name: "Terminal" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Models" }));
    const claude = await screen.findByRole("region", { name: "Claude Code" });
    expect(await within(claude).findByText("Not signed in")).toBeInTheDocument();
    expect(within(claude).getByText(/Helm runs your Claude Code/)).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith("plugin:voltron-chat|agents_status", {});
  });
});

it("opens on the requested section", () => {
  render(<SettingsModal onClose={() => {}} defaultSection="models" />);
  expect(screen.getByRole("tab", { name: "Models" })).toHaveAttribute("aria-selected", "true");
});
