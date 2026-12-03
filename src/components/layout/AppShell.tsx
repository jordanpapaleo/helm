import {
  AppFrame,
  Main,
  PanelSeparator,
  SidePanel,
  usePanelLayout,
} from "@jordanpapaleo/voltron-ui";
import { useEffect, useState } from "react";
import { installEditorShortcutListener } from "../../lib/editor-shortcuts";
import { helmLayout, NOTE_LIST_BOUNDS, useNoteListWidth } from "../../store/layout";
import { useUIStore } from "../../store/ui";
import { DuplicateIdsAlert } from "../DuplicateIdsAlert";
import { QuickOpen } from "../QuickOpen";
import { SettingsModal } from "../settings/SettingsModal";
import { GlobalNewNoteMenu } from "../sidebar/NewNoteMenu";
import { AppToolbar } from "./AppToolbar";
import { CollapsedSidebar } from "./CollapsedSidebar";
import { LeftColumn } from "./LeftColumn";
import { MainPanel } from "./MainPanel";
import { NoteListPanel } from "./NoteListPanel";
import { RightPanel } from "./RightPanel";

/** Below this window width both side panels hide (Voltron's shared rule). */
export const NARROW_WIDTH = 900;

const SKIPPED_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

/** The Notes view's note list: a resizable column at the start of the main area. */
function NoteListColumn() {
  const { width, resize } = useNoteListWidth();
  const [preview, setPreview] = useState<number | null>(null);
  const shown = preview ?? width;
  return (
    <>
      <div style={{ width: shown }} className="min-h-0 shrink-0 overflow-hidden">
        <NoteListPanel />
      </div>
      <PanelSeparator
        label="Resize note list"
        width={shown}
        bounds={NOTE_LIST_BOUNDS}
        onPreview={setPreview}
        onCommit={resize}
      />
    </>
  );
}

export function AppShell() {
  const { activeView, goBack, goForward, settingsOpen, setSettingsOpen } = useUIStore();
  const layout = usePanelLayout(helmLayout);

  useEffect(() => installEditorShortcutListener(), []);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (!e.metaKey) return;
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;

      // Don't hijack keyboard shortcuts inside editable elements
      const target = e.target as HTMLElement;
      if (target.isContentEditable) return;
      if (SKIPPED_TAGS.has(target.tagName)) return;

      e.preventDefault();
      if (e.key === "ArrowLeft") {
        goBack();
      } else {
        goForward();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [goBack, goForward]);

  return (
    <AppFrame collapseBelow={NARROW_WIDTH}>
      <AppToolbar />
      <DuplicateIdsAlert />
      <AppFrame.Body>
        <SidePanel {...layout.panel("left")} collapsed={<CollapsedSidebar />}>
          <LeftColumn />
        </SidePanel>
        <Main>
          <div className="flex min-h-0 min-w-0 flex-1">
            {activeView === "notes" && <NoteListColumn />}
            <MainPanel />
          </div>
        </Main>
        <SidePanel {...layout.panel("right")} keepMounted>
          <aside aria-label="Extension panel" className="h-full overflow-hidden bg-base-100">
            <RightPanel />
          </aside>
        </SidePanel>
      </AppFrame.Body>
      {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} />}
      <GlobalNewNoteMenu />
      <QuickOpen />
    </AppFrame>
  );
}
