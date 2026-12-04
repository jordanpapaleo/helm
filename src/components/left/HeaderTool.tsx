import { Icon } from "@iconify/react";
import { Dock, type ToolDefinition } from "@jordanpapaleo/voltron-ui";
import { HEADER_TOOL } from "../../store/left-dock";
import { leaveProject } from "./folder-actions";
import { useScopedProject } from "./sidebar-scope";

/**
 * The locked top window: "⚓ Helm", plus "Leave project" inside a project. A
 * locked window sizes to its content, so this has no fill or fixed height.
 */
export function HeaderTool() {
  const scopedProject = useScopedProject();
  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-2 px-2 py-2 font-semibold">
        <img
          src="/app-icon.png"
          alt=""
          width={24}
          height={24}
          className="h-6 w-6 shrink-0 rounded-md"
        />
        Helm
      </div>
      {scopedProject && (
        <button
          type="button"
          onClick={leaveProject}
          className="flex w-full items-center gap-2 px-2 py-1.5 text-sm text-base-content transition-colors hover:bg-base-200"
        >
          <Icon icon="uil:arrow-left" className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Leave project</span>
        </button>
      )}
    </div>
  );
}

export const headerTool: ToolDefinition = {
  id: HEADER_TOOL,
  label: "Helm",
  locked: true,
  render: () => (
    <Dock.Tab title="Helm">
      <HeaderTool />
    </Dock.Tab>
  ),
};
