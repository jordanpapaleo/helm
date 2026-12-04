import {
  AppFrame,
  Main,
  Pane,
  PaneWorkspace,
  SettingsButton,
  SidePanel,
  useHistoryShortcuts,
  usePanelLayout,
} from "@jordanpapaleo/voltron-ui";
import { installEditorShortcutListener } from "@jordanpapaleo/voltron-ui/markdown";
import { useEffect } from "react";
import { helmLayout, helmPanes } from "../../store/layout";
import { useNoteStore } from "../../store/notes";
import { nav, useUIStore, type View } from "../../store/ui";
import { DuplicateIdsAlert } from "../DuplicateIdsAlert";
import { ArchiveTrashButtons } from "../left/ArchiveTrashButtons";
import { LeftPanel } from "../left/LeftPanel";
import { QuickOpen } from "../QuickOpen";
import { SettingsModal } from "../settings/SettingsModal";
import { GlobalNewNoteMenu } from "../sidebar/NewNoteMenu";
import { AppToolbar } from "./AppToolbar";
import { CollapsedSidebar } from "./CollapsedSidebar";
import { MainPanel } from "./MainPanel";
import { RightPanel } from "./RightPanel";

/**
 * Pane titles match the view names in the nav. The Notes view is the open
 * note; its list is the left dock's Notes window.
 */
const VIEW_TITLES: Record<View, string> = {
  notes: "Note",
  dashboard: "Dashboard",
  eisenhower: "Eisenhower",
  kanban: "Kanban",
  graph: "Link",
};

function useSelectedNoteTitle(): string | undefined {
  return useNoteStore(
    (s) => s.notes.find((n) => n.frontmatter.id === s.selectedNoteId)?.frontmatter.title,
  );
}

export function AppShell() {
  const { activeView, settingsOpen, setSettingsOpen, settingsSection } = useUIStore();
  const layout = usePanelLayout(helmLayout);
  const noteTitle = useSelectedNoteTitle();

  useEffect(() => installEditorShortcutListener(), []);

  useHistoryShortcuts(nav);

  return (
    <AppFrame>
      <AppToolbar />
      <DuplicateIdsAlert />
      <AppFrame.Body>
        <SidePanel
          {...layout.panel("left")}
          collapsed={<CollapsedSidebar />}
          footer={
            <>
              <SettingsButton onClick={() => setSettingsOpen(true)} />
              <ArchiveTrashButtons />
            </>
          }
        >
          <LeftPanel />
        </SidePanel>
        <Main className="p-1">
          <PaneWorkspace layout={helmPanes} controls="none">
            {() => (
              <Pane
                title={VIEW_TITLES[activeView]}
                context={activeView === "notes" ? noteTitle : undefined}
              >
                <div className="flex min-h-0 min-w-0 flex-1">
                  <MainPanel />
                </div>
              </Pane>
            )}
          </PaneWorkspace>
        </Main>
        <SidePanel {...layout.panel("right")} keepMounted>
          <aside aria-label="Extension panel" className="h-full overflow-hidden bg-base-100">
            <RightPanel />
          </aside>
        </SidePanel>
      </AppFrame.Body>
      {settingsOpen && (
        <SettingsModal
          defaultSection={settingsSection ?? undefined}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      <GlobalNewNoteMenu />
      <QuickOpen />
    </AppFrame>
  );
}
