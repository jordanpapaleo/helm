// Settings window: Voltron's SettingsDialog (sections on the left, content on
// the right) with the shared theme picker and setting controls.
import { Icon } from "@iconify/react";
import {
  orderSettingsSections,
  SettingsDialog,
  SettingToggle,
  type ToolDefinition,
  type ToolSettings,
  themesSettingsSection,
  toolSettingsSections,
  typographySettingsSection,
} from "@jordanpapaleo/voltron-ui";
import { chatTool } from "@jordanpapaleo/voltron-ui/chat";
import { terminalTool } from "@jordanpapaleo/voltron-ui/terminal";
import { useMemo } from "react";
import { chatBackend, chatStore } from "../../lib/chat";
import { terminalBackend } from "../../lib/terminal";
import { THEMES } from "../../lib/themes";
import { HELM_TYPOGRAPHY_DEFAULTS } from "../../lib/typography";
import { useSettingsStore } from "../../store/settings";
import { useThemeStore } from "../../store/theme";
import { reportError } from "../../store/toast";
import { SyncTab } from "./SyncTab";

// ── Icon components ───────────────────────────────────────────────────────────
// Inline SVGs keep this component self-contained with no icon library dependency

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

/** Light themes first, then by name (Helm's existing order). */
const SORTED_THEMES = [...THEMES].sort((a, b) => {
  if (a.colorScheme !== b.colorScheme) return a.colorScheme === "light" ? -1 : 1;
  return a.name.localeCompare(b.name);
});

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
  const { theme, setTheme } = useThemeStore();
  // General, Typography, Themes, Models, Terminal, then Helm's own (Sync).
  const sections = orderSettingsSections<ToolSettings>([
    { id: "general", label: "General", icon: <SlidersIcon />, render: () => <GeneralTab /> },
    typographySettingsSection({ defaults: HELM_TYPOGRAPHY_DEFAULTS }),
    themesSettingsSection({ value: theme.id, onChange: setTheme, themes: SORTED_THEMES }),
    ...toolSections,
    {
      id: "sync",
      label: "Sync",
      icon: <Icon icon="uil:cloud" className="h-4 w-4" aria-hidden="true" />,
      render: () => <SyncTab />,
    },
  ]);
  return (
    <SettingsDialog onClose={onClose} defaultSection={defaultSection}>
      {sections.map((section) => (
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
