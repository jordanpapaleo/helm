import { Icon } from "@iconify/react";
import { IconButton, PanelToggle, Toolbar, usePanelLayout } from "@jordanpapaleo/voltron-ui";
import { helmLayout } from "../../store/layout";
import { useUIStore } from "../../store/ui";

export function AppToolbar() {
  const { goBack, goForward, navIndex, navHistory } = useUIStore();
  const layout = usePanelLayout(helmLayout);
  return (
    <Toolbar>
      <PanelToggle {...layout.toggle("left")} className="mr-2" />
      <IconButton label="Back" title="Back (⌘←)" disabled={navIndex <= 0} onClick={goBack}>
        <Icon icon="uil:arrow-left" width={24} height={24} aria-hidden="true" />
      </IconButton>
      <IconButton
        label="Forward"
        title="Forward (⌘→)"
        disabled={navIndex >= navHistory.length - 1}
        onClick={goForward}
      >
        <Icon icon="uil:arrow-right" width={24} height={24} aria-hidden="true" />
      </IconButton>
      <Toolbar.DragRegion />
      <PanelToggle {...layout.toggle("right")} />
    </Toolbar>
  );
}
