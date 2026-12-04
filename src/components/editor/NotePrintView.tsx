import {
  isMermaidLanguage,
  MarkdownEditor,
  type MarkdownEditorHandle,
  MermaidThemeOverride,
} from "@jordanpapaleo/voltron-ui/markdown";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { printTheme } from "../../lib/pdf-export";
import { useThemeStore } from "../../store/theme";
import type { Note } from "../../types/note";
import { InlineTagExtension } from "./InlineTag";
import { WikiLinkExtension } from "./WikiLink";

interface NotePrintViewProps {
  note: Note;
  /** Called once the note, and every diagram in it, has finished rendering. */
  onReady: () => void;
}

/**
 * A read-only render of a note that only exists in print media, so the
 * platform print engine sees the note as the editor shows it — with none of
 * the app around it and regardless of whether markdown mode is on. Dark
 * themes print on the light palette (see `printTheme`).
 */
export function NotePrintView({ note, onReady }: NotePrintViewProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const theme = printTheme(useThemeStore((s) => s.theme));
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;

  const extensions = useMemo(() => [InlineTagExtension, WikiLinkExtension], []);
  // The same shared editor the note view uses, read-only.
  const [handle, setHandle] = useState<MarkdownEditorHandle | null>(null);
  const editor = handle?.editor ?? null;

  useEffect(() => {
    const root = rootRef.current;
    if (!editor || !root) return;

    let expected = 0;
    editor.state.doc.descendants((node) => {
      if (node.type.name === "codeBlock" && isMermaidLanguage(node.attrs.language)) {
        if (node.textContent.trim()) expected++;
      }
    });

    let settled = false;
    let frame = 0;
    const check = () => {
      if (settled) return;
      if (root.querySelectorAll(".vt-md-mermaid").length < expected) return;
      if (root.querySelector('.vt-md-mermaid[data-state="pending"]')) return;
      settled = true;
      observer.disconnect();
      // Fonts and the injected SVGs must be laid out before the page is printed.
      const fonts = document.fonts?.ready ?? Promise.resolve();
      fonts.then(() => {
        frame = requestAnimationFrame(() => onReadyRef.current());
      });
    };
    const observer = new MutationObserver(check);
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-state"],
    });
    check();
    return () => {
      settled = true;
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [editor]);

  return createPortal(
    <div ref={rootRef} className="print-root" data-theme={theme.id} aria-hidden="true">
      <h1 className="print-title">{note.frontmatter.title || "Untitled"}</h1>
      <MermaidThemeOverride.Provider value={theme}>
        <MarkdownEditor
          value={note.content}
          readOnly
          extensions={extensions}
          onReady={setHandle}
          label={`${note.frontmatter.title || "Untitled"} print`}
          className="h-auto"
          contentClassName="prose max-w-none w-full text-[var(--color-text)]"
        />
      </MermaidThemeOverride.Provider>
    </div>,
    document.body,
  );
}
