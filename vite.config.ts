/// <reference types="vitest" />

import voltronDevReload from "@jordanpapaleo/voltron-ui/vite";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(async () => ({
  // voltronDevReload: reload when the linked Voltron UI stylesheet changes (dev only).
  plugins: [react(), tailwindcss(), voltronDevReload()],
  // Voltron UI is linked from ../voltron-ui during development; use one React,
  // and one TipTap/ProseMirror: Helm's own editor extensions (WikiLink,
  // InlineTag) must share the `markdown` entry's @tiptap/core and prosemirror.
  resolve: {
    dedupe: [
      "react",
      "react-dom",
      "@tauri-apps/api",
      "@tiptap/core",
      "@tiptap/pm",
      "@tiptap/react",
      "@tiptap/starter-kit",
      "@tiptap/extension-code-block-lowlight",
      "@tiptap/extension-highlight",
      "@tiptap/extension-image",
      "@tiptap/extension-paragraph",
      "@tiptap/extension-placeholder",
      "@tiptap/extension-table",
      "@tiptap/extension-table-cell",
      "@tiptap/extension-table-header",
      "@tiptap/extension-table-row",
      "@tiptap/extension-task-item",
      "@tiptap/extension-task-list",
      "tiptap-markdown",
      "markdown-it",
      "markdown-it-task-lists",
      "lowlight",
      "mermaid",
      "dompurify",
      "prosemirror-model",
      "prosemirror-state",
      "prosemirror-view",
      "prosemirror-transform",
      "prosemirror-markdown",
    ],
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1430,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1431,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      // `.claude/worktrees` holds full checkouts of this repo (agent worktrees).
      // Without this, edits in a worktree look like source edits and full-reload the app.
      ignored: ["**/src-tauri/**", "**/.history/**", "**/.claude/**"],
    },
  },
  test: {
    // Run the linked Voltron UI through Vite so mocks and dedupe apply to it too.
    server: { deps: { inline: [/@jordanpapaleo\/voltron-ui/, /voltron-ui\/dist/] } },
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    globals: true,
  },
}));
