import { Icon } from "@iconify/react";
import { IconButton, IconRail, SettingsButton } from "@jordanpapaleo/voltron-ui";
import { useNoteStore } from "../../store/notes";
import { useUIStore, type View } from "../../store/ui";

const VIEWS: { id: View; label: string; icon: string }[] = [
  { id: "dashboard", label: "Dashboard", icon: "uil:dashboard" },
  { id: "eisenhower", label: "Eisenhower", icon: "uil:apps" },
  { id: "kanban", label: "Kanban", icon: "uil:columns" },
  { id: "graph", label: "Link", icon: "uil:link" },
];

/**
 * Narrow icon nav that stays when the left panel is toggled closed.
 * Choosing a view switches the main panel and leaves the rail collapsed.
 */
export function CollapsedSidebar() {
  const { activeView, selectedGrouping, navigate, setSettingsOpen } = useUIStore();
  const selectedNoteId = useNoteStore((s) => s.selectedNoteId);

  return (
    <IconRail label="Sidebar">
      {VIEWS.map((view) => {
        const current = activeView === view.id;
        return (
          <IconButton
            key={view.id}
            label={view.label}
            aria-current={current ? "page" : undefined}
            onClick={() => navigate({ view: view.id, selectedNoteId, selectedGrouping })}
            className={current ? "text-primary" : ""}
          >
            <Icon icon={view.icon} className="h-5 w-5" aria-hidden="true" />
          </IconButton>
        );
      })}
      <IconRail.Spacer />
      <SettingsButton onClick={() => setSettingsOpen(true)} />
    </IconRail>
  );
}
