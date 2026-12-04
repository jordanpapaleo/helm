import { useHistoryShortcuts } from "@jordanpapaleo/voltron-ui";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { AppToolbar } from "../components/layout/AppToolbar";
import type { Note } from "../types/note";
import { useNoteStore } from "./notes";
import { nav, useUIStore } from "./ui";

function makeNote(id: string, title: string, content: string): Note {
  return {
    id,
    filePath: `/work/${id}.md`,
    fileName: `${id}.md`,
    content,
    vaultId: "v1",
    frontmatter: {
      id,
      title,
      created: "2026-01-01T00:00:00Z",
      updated: "2026-01-01T00:00:00Z",
      tags: [],
      urgent: false,
      important: false,
      state: "Prepare",
      blocked: false,
    },
  };
}

const all = { type: "all", id: null } as const;
const entry = (view: "notes" | "kanban", id: string | null) => ({
  view,
  selectedNoteId: id,
  selectedGrouping: all,
});

function Harness() {
  useHistoryShortcuts(nav);
  return (
    <>
      <AppToolbar />
      <input aria-label="field" />
    </>
  );
}

beforeEach(() => {
  useNoteStore.setState({
    notes: [makeNote("a", "A", ""), makeNote("b", "B", "")],
    selectedNoteId: null,
  });
  nav.reset(entry("kanban", null));
  useUIStore.setState({ activeView: "kanban", selectedGrouping: all });
});

describe("Back/Forward history", () => {
  it("steps back and forward, applying view and note", () => {
    act(() => useUIStore.getState().openNote("a"));
    act(() => useUIStore.getState().openNote("b"));
    act(() => {
      nav.back();
    });
    expect(useNoteStore.getState().selectedNoteId).toBe("a");
    act(() => {
      nav.back();
    });
    expect(useUIStore.getState().activeView).toBe("kanban");
    expect(useNoteStore.getState().selectedNoteId).toBeNull();
    act(() => {
      nav.forward();
    });
    expect(useNoteStore.getState().selectedNoteId).toBe("a");
  });

  it("same-entry navigate adds no step but still applies the state", () => {
    act(() => useUIStore.getState().openNote("a"));
    useNoteStore.setState({ selectedNoteId: null });
    act(() => useUIStore.getState().openNote("a"));
    expect(nav.getState().entries).toHaveLength(2);
    expect(useNoteStore.getState().selectedNoteId).toBe("a");
  });

  it("buttons are disabled at the ends and navigate", () => {
    render(<Harness />);
    expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();
    act(() => useUIStore.getState().openNote("a"));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(useUIStore.getState().activeView).toBe("kanban");
    expect(screen.getByRole("button", { name: "Forward" })).toBeEnabled();
  });

  it("⌘← navigates outside inputs but not inside one", () => {
    render(<Harness />);
    act(() => useUIStore.getState().openNote("a"));
    fireEvent.keyDown(screen.getByLabelText("field"), { key: "ArrowLeft", metaKey: true });
    expect(nav.getState().index).toBe(1);
    fireEvent.keyDown(document.body, { key: "ArrowLeft", metaKey: true });
    expect(nav.getState().index).toBe(0);
    expect(useUIStore.getState().activeView).toBe("kanban");
  });

  it("going back to a deleted note shows the empty state instead of crashing", () => {
    act(() => useUIStore.getState().openNote("a"));
    act(() => useUIStore.getState().openNote("b"));
    useNoteStore.setState({ notes: [makeNote("b", "B", "")] });
    expect(() =>
      act(() => {
        nav.back();
      }),
    ).not.toThrow();
    expect(useNoteStore.getState().selectedNoteId).toBeNull();
    expect(useUIStore.getState().activeView).toBe("notes");
  });
});
