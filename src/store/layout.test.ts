import { beforeEach, expect, it } from "vitest";
import { createHelmLayout, createNoteListWidthStore, RIGHT_BOUNDS } from "./layout";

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
  expect(createNoteListWidthStore().getState().width).toBe(350);
});

it("persists and clamps the note list width", () => {
  createNoteListWidthStore().getState().resize(9999);
  expect(createNoteListWidthStore().getState().width).toBe(480);
});

it("recovers from corrupt saved layouts", () => {
  localStorage.setItem("helm.panels", "{broken");
  localStorage.setItem("helm.noteListWidth", "{broken");
  expect(createHelmLayout().getState().left).toEqual({ open: true, width: 220 });
  expect(createNoteListWidthStore().getState().width).toBe(260);
});
