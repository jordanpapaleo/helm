import { beforeEach, expect, it } from "vitest";
import { createHelmLayout, dropCenterNotesState, RIGHT_BOUNDS } from "./layout";

beforeEach(() => localStorage.clear());

it("starts with navigation open and the right panel closed", () => {
  expect(createHelmLayout().getState()).toEqual({
    left: { open: true, width: 220 },
    right: { open: false, width: 320 },
  });
});

it("persists toggles and clamped widths", () => {
  const layout = createHelmLayout();
  layout.toggle("right");
  layout.resize("left", 999);
  layout.resize("right", 100);
  expect(createHelmLayout().getState()).toEqual({
    // No fixed maximum; the minimum still holds.
    left: { open: true, width: 999 },
    right: { open: true, width: RIGHT_BOUNDS.min },
  });
});

it("carries over the old helm-layout preferences", () => {
  localStorage.setItem(
    "helm-layout",
    JSON.stringify({
      leftOpen: false,
      rightOpen: true,
      widths: { navigation: 300, notes: 350, right: 400 },
    }),
  );
  expect(createHelmLayout().getState()).toEqual({
    left: { open: false, width: 300 },
    right: { open: true, width: 400 },
  });
});

it("drops the saved center Notes column now that Notes lives in the left dock", () => {
  localStorage.setItem("helm.noteListWidth", "350");
  localStorage.setItem("helm.panes", JSON.stringify({ root: { type: "pane", id: "main" } }));
  dropCenterNotesState();
  expect(localStorage.getItem("helm.noteListWidth")).toBeNull();
  // The center pane layout itself is kept.
  expect(localStorage.getItem("helm.panes")).not.toBeNull();
});

it("recovers from corrupt saved layouts", () => {
  localStorage.setItem("helm.panels", "{broken");
  expect(createHelmLayout().getState().left).toEqual({ open: true, width: 220 });
});
