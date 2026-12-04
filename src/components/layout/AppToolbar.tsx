import { HistoryButtons, PanelToggle, Toolbar, usePanelLayout } from "@jordanpapaleo/voltron-ui";
import { helmLayout } from "../../store/layout";
import { nav } from "../../store/ui";

export function AppToolbar() {
  const layout = usePanelLayout(helmLayout);
  return (
    <Toolbar>
      <PanelToggle {...layout.toggle("left")} className="mr-2" />
      <HistoryButtons history={nav} />
      <Toolbar.DragRegion />
      <PanelToggle {...layout.toggle("right")} />
    </Toolbar>
  );
}
