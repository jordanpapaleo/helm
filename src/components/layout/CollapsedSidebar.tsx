import { Icon } from "@iconify/react";
import { IconButton, IconRail, SettingsButton } from "@jordanpapaleo/voltron-ui";
import { helmLayout } from "../../store/layout";
import { helmLeftDock, revealNotesList, VIEWS_TOOL } from "../../store/left-dock";
import { useNoteStore } from "../../store/notes";
import { useUIStore } from "../../store/ui";
import { VIEWS } from "../left/ViewsTool";

/** Reopens the left panel and focuses that tool's window if it is there. */
function reopenLeft(toolId: string) {
  helmLayout.setOpen("left", true);
  helmLeftDock.focusTool(toolId);
}

/**
 * Narrow icon nav shown while the left panel is closed. Choosing a view
 * switches the main panel, then reopens the left panel on its Views window;
 * Notes reopens it on the Notes window (adding it back if it was closed).
 */
export function CollapsedSidebar() {
  const { activeView, selectedGrouping, navigate, setSettingsOpen } = useUIStore();
  const selectedNoteId = useNoteStore((s) => s.selectedNoteId);

  return (
    <IconRail label="Sidebar" footer={<SettingsButton onClick={() => setSettingsOpen(true)} />}>
      {VIEWS.map((view) => {
        const current = activeView === view.id;
        return (
          <IconButton
            key={view.id}
            label={view.label}
            aria-current={current ? "page" : undefined}
            onClick={() => {
              navigate({ view: view.id, selectedNoteId, selectedGrouping });
              reopenLeft(VIEWS_TOOL);
            }}
            className={current ? "text-primary" : ""}
          >
            <Icon icon={view.icon} className="h-5 w-5" aria-hidden="true" />
          </IconButton>
        );
      })}
      <IconButton
        label="Notes"
        onClick={() => {
          helmLayout.setOpen("left", true);
          revealNotesList();
        }}
      >
        <Icon icon="uil:file-alt" className="h-5 w-5" aria-hidden="true" />
      </IconButton>
    </IconRail>
  );
}
