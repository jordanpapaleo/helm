import { Icon } from "@iconify/react";
import { Dock, type ToolDefinition } from "@jordanpapaleo/voltron-ui";
import { VIEWS_TOOL } from "../../store/left-dock";
import { useNoteStore } from "../../store/notes";
import { useUIStore, type View } from "../../store/ui";

export const VIEWS: { id: View; label: string; icon: string }[] = [
  { id: "dashboard", label: "Dashboard", icon: "uil:dashboard" },
  { id: "eisenhower", label: "Eisenhower", icon: "uil:apps" },
  { id: "kanban", label: "Kanban", icon: "uil:columns" },
  { id: "graph", label: "Link", icon: "uil:link" },
];

/** Dashboard, Eisenhower, Kanban and Link. A view keeps the note and grouping (and so a project scope). */
export function ViewsTool() {
  const activeView = useUIStore((s) => s.activeView);
  const selectedGrouping = useUIStore((s) => s.selectedGrouping);
  const navigate = useUIStore((s) => s.navigate);
  const selectedNoteId = useNoteStore((s) => s.selectedNoteId);
  return (
    <ul className="min-h-0 flex-1 overflow-y-auto">
      {VIEWS.map((v) => (
        <li key={v.id}>
          <button
            type="button"
            onClick={() => navigate({ view: v.id, selectedNoteId, selectedGrouping })}
            className={`flex w-full items-center gap-2 px-2 py-1.5 text-sm transition-colors ${
              activeView === v.id
                ? "bg-base-300 text-base-content"
                : "text-base-content/60 hover:bg-base-200 hover:text-base-content"
            }`}
          >
            <Icon icon={v.icon} className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{v.label}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export const viewsTool: ToolDefinition = {
  id: VIEWS_TOOL,
  label: "Views",
  render: () => (
    <Dock.Tab title="Views">
      <ViewsTool />
    </Dock.Tab>
  ),
};
