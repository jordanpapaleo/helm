import { Dock, type ToolDefinition, toolsFor } from "@jordanpapaleo/voltron-ui";
import { HELM_TOOL_CONFIG, helmLeftDock } from "../../store/left-dock";
import { allNotesTool } from "./AllNotesTool";
import { headerTool } from "./HeaderTool";
import { notesTool } from "./NotesTool";
import { projectsTool } from "./ProjectsTool";
import { tagsTool } from "./TagsTool";
import { vaultsTool } from "./VaultsTool";
import { viewsTool } from "./ViewsTool";

const LEFT_TOOL_DEFINITIONS: ToolDefinition[] = [
  headerTool,
  viewsTool,
  vaultsTool,
  projectsTool,
  allNotesTool,
  tagsTool,
  notesTool,
];

/**
 * The left panel: a Voltron Dock (the same component as the right panel) of
 * Helm's navigation tools, stacked top to bottom with compact window labels.
 * The header window is locked; "+" adds any other tool back.
 */
export function LeftPanel() {
  const tools = toolsFor("left", LEFT_TOOL_DEFINITIONS, HELM_TOOL_CONFIG);
  // Every left tool renders its own window; other saved tabs are dropped when the dock loads.
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col p-1">
      <Dock dock={helmLeftDock} tools={tools} compact>
        {(tab) => <Dock.Tab title={tab.tool}>{null}</Dock.Tab>}
      </Dock>
    </div>
  );
}
