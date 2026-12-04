// Shared fixtures for the left tools' tests.
import { DEFAULT_SETTINGS } from "../../lib/settings";
import { useNoteStore } from "../../store/notes";
import { useProjectStore } from "../../store/projects";
import { useSettingsStore } from "../../store/settings";
import type { Note, VaultConfig } from "../../types/note";
import { AllNotesTool, NewFolderAction } from "./AllNotesTool";
import { useFolderEditStore } from "./folder-actions";
import { HeaderTool } from "./HeaderTool";
import { NewProjectAction, ProjectsTool } from "./ProjectsTool";
import { TagsTool } from "./TagsTool";
import { VaultsTool } from "./VaultsTool";
import { ViewsTool } from "./ViewsTool";

export const VAULT: VaultConfig = { id: "v1", name: "My Vault", path: "/vault" };

export function makeNote(overrides: Partial<Note> = {}): Note {
  return {
    id: "01JPMXYZ123",
    filePath: "/vault/parent/note.md",
    fileName: "note.md",
    content: "",
    vaultId: "v1",
    frontmatter: {
      id: "01JPMXYZ123",
      title: "Note",
      created: "2026-01-01",
      updated: "2026-01-01",
      tags: [],
      urgent: false,
      important: false,
      state: "Prepare",
      blocked: false,
      links: [],
    },
    ...overrides,
  };
}

export function resetStores() {
  useNoteStore.setState({
    notes: [],
    selectedNoteId: null,
    vaults: [VAULT],
    activeVaultId: "v1",
    tagTree: {},
    searchIndex: null,
    searchQuery: "",
    searchResults: [],
    // A single real folder "parent" with no notes/subfolders inside it.
    knownFolderPaths: ["/vault/parent"],
  });
  useProjectStore.setState({ projects: [] });
  useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
  useFolderEditStore.setState({ newFolderParent: null, renamingFolderPath: null });
}

/**
 * Every navigation tool except Notes, side by side and outside a Dock, with
 * the header actions their windows carry. The tools share state only through
 * stores, so they work wherever their windows are.
 */
export function SidebarTools() {
  return (
    <>
      <HeaderTool />
      <ViewsTool />
      <VaultsTool />
      <NewProjectAction />
      <ProjectsTool />
      <NewFolderAction />
      <AllNotesTool />
      <TagsTool />
    </>
  );
}
