// Settings window: Voltron's SettingsDialog (sections on the left, content on
// the right) with the shared theme picker and setting controls.
import { Icon } from "@iconify/react";
import {
  SettingRange,
  SettingSelect,
  SettingsDialog,
  SettingToggle,
  ThemePicker,
  type ToolDefinition,
  toolSettingsSections,
} from "@jordanpapaleo/voltron-ui";
import { chatTool } from "@jordanpapaleo/voltron-ui/chat";
import { terminalTool } from "@jordanpapaleo/voltron-ui/terminal";
import { useMemo } from "react";
import { chatBackend, chatStore } from "../../lib/chat";
import { isNoteFont, NOTE_FONTS } from "../../lib/settings";
import { terminalBackend } from "../../lib/terminal";
import { THEMES } from "../../lib/themes";
import { useSettingsStore } from "../../store/settings";
import { useThemeStore } from "../../store/theme";
import { reportError } from "../../store/toast";
import { SyncTab } from "./SyncTab";

// ── Icon components ───────────────────────────────────────────────────────────
// Inline SVGs keep this component self-contained with no icon library dependency

function TypographyIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      className="h-4 w-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <polyline points="4 7 4 4 20 4 20 7" />
      <line x1="9" y1="20" x2="15" y2="20" />
      <line x1="12" y1="4" x2="12" y2="20" />
    </svg>
  );
}

function PaletteIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      className="h-4 w-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <circle cx="13.5" cy="6.5" r=".5" fill="currentColor" />
      <circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />
      <circle cx="8.5" cy="7.5" r=".5" fill="currentColor" />
      <circle cx="6.5" cy="12.5" r=".5" fill="currentColor" />
      <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" />
    </svg>
  );
}

function SlidersIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      className="h-4 w-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <line x1="4" y1="21" x2="4" y2="14" />
      <line x1="4" y1="10" x2="4" y2="3" />
      <line x1="12" y1="21" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12" y2="3" />
      <line x1="20" y1="21" x2="20" y2="16" />
      <line x1="20" y1="12" x2="20" y2="3" />
      <line x1="1" y1="14" x2="7" y2="14" />
      <line x1="9" y1="8" x2="15" y2="8" />
      <line x1="17" y1="16" x2="23" y2="16" />
    </svg>
  );
}

// ── Sections ─────────────────────────────────────────────────────────────────

function TypographyTab() {
  const { settings, updateSettings, resetSettings } = useSettingsStore();
  return (
    <>
      <SettingSelect
        label="Font"
        value={settings.noteFont}
        options={NOTE_FONTS.map((font) => ({ value: font.id, label: font.label }))}
        onChange={(next) => {
          if (isNoteFont(next)) updateSettings({ noteFont: next });
        }}
      />
      <SettingRange
        label="Font Size"
        value={settings.fontSize}
        min={12}
        max={24}
        unit="pt"
        onChange={(fontSize) => updateSettings({ fontSize })}
      />
      <SettingRange
        label="Line Height"
        value={settings.lineHeight}
        min={1.2}
        max={2.2}
        step={0.1}
        unit="em"
        onChange={(lineHeight) => updateSettings({ lineHeight })}
      />
      <p
        className="w-full rounded-lg border border-base-300 bg-base-100 px-4 py-3 text-left text-[var(--color-text)]"
        style={{
          fontFamily: "var(--editor-font-family)",
          fontSize: "var(--editor-font-size)",
          lineHeight: "var(--editor-line-height)",
        }}
      >
        The quick brown fox jumps over the lazy dog.
      </p>
      <div className="border-t border-base-300 pt-4">
        <button type="button" onClick={resetSettings} className="btn btn-ghost btn-sm">
          Restore Defaults
        </button>
      </div>
    </>
  );
}

/** Light themes first, then by name (Helm's existing order). */
const SORTED_THEMES = [...THEMES].sort((a, b) => {
  if (a.colorScheme !== b.colorScheme) return a.colorScheme === "light" ? -1 : 1;
  return a.name.localeCompare(b.name);
});

function ThemesTab() {
  const { theme, setTheme } = useThemeStore();
  return <ThemePicker value={theme.id} onChange={setTheme} themes={SORTED_THEMES} />;
}

function GeneralTab() {
  const { settings, updateSettings } = useSettingsStore();
  return (
    <>
      <SettingToggle
        label="Autocomplete WikiLinks"
        checked={settings.autocompleteWikiLinks}
        onChange={(v) => updateSettings({ autocompleteWikiLinks: v })}
      />
      <SettingToggle
        label="Auto-save on edit"
        checked={settings.autoSaveOnEdit}
        onChange={(v) => updateSettings({ autoSaveOnEdit: v })}
      />
      <SettingToggle
        label="Show note count on tags"
        checked={settings.showNoteCountOnTags}
        onChange={(v) => updateSettings({ showNoteCountOnTags: v })}
      />
      <SettingToggle
        label="Show archived notes"
        checked={settings.showArchivedNotes}
        onChange={(v) => updateSettings({ showArchivedNotes: v })}
      />
      <SettingToggle
        label="Enable Projects"
        checked={settings.enableProjects}
        onChange={(v) => updateSettings({ enableProjects: v })}
      />
      <SettingToggle
        label="Default to Markdown view"
        checked={settings.defaultNoteView === "markdown"}
        onChange={(v) => updateSettings({ defaultNoteView: v ? "markdown" : "editor" })}
      />
    </>
  );
}

// ── Tool sections ────────────────────────────────────────────────────────────

const toolIcon = (name: string) => <Icon icon={name} className="h-4 w-4" aria-hidden="true" />;

/**
 * Settings that come with Voltron's tools: the Chat tool brings Models, the
 * Terminal tool brings Terminal. Only their `settings` are used here.
 */
function helmToolSettings() {
  const chat = chatTool({
    backend: chatBackend(),
    store: chatStore(),
    scope: "helm",
    appName: "Helm",
    onError: reportError,
  });
  const terminal = terminalTool({ backend: terminalBackend, scope: "helm" });
  const tools: ToolDefinition[] = [
    {
      ...chat,
      settings: chat.settings && { ...chat.settings, icon: toolIcon("uil:brackets-curly") },
    },
    {
      ...terminal,
      settings: terminal.settings && { ...terminal.settings, icon: toolIcon("uil:window") },
    },
  ];
  return toolSettingsSections(tools);
}

// ── Dialog ───────────────────────────────────────────────────────────────────

interface SettingsModalProps {
  onClose: () => void;
  /** Section to show first, e.g. "models" (unknown ids fall back to the first). */
  defaultSection?: string;
}

export function SettingsModal({ onClose, defaultSection }: SettingsModalProps) {
  const toolSections = useMemo(helmToolSettings, []);
  return (
    <SettingsDialog onClose={onClose} defaultSection={defaultSection}>
      <SettingsDialog.Section id="typography" label="Typography" icon={<TypographyIcon />}>
        <TypographyTab />
      </SettingsDialog.Section>
      <SettingsDialog.Section id="themes" label="Themes" icon={<PaletteIcon />}>
        <ThemesTab />
      </SettingsDialog.Section>
      <SettingsDialog.Section id="general" label="General" icon={<SlidersIcon />}>
        <GeneralTab />
      </SettingsDialog.Section>
      <SettingsDialog.Section
        id="sync"
        label="Sync"
        icon={<Icon icon="uil:cloud" className="h-4 w-4" aria-hidden="true" />}
      >
        <SyncTab />
      </SettingsDialog.Section>
      {toolSections.map((section) => (
        <SettingsDialog.Section
          key={section.id}
          id={section.id}
          label={section.label}
          icon={section.icon}
        >
          {section.render()}
        </SettingsDialog.Section>
      ))}
    </SettingsDialog>
  );
}
