import { reportError } from "../store/toast";

/** Schemes Helm hands to the system: web pages and mail. Anything else is ignored. */
const OPENABLE = /^(https?:|mailto:)/i;

/** Whether `url` is a link Helm will open outside the app. */
export function isOpenableUrl(url: string): boolean {
  return OPENABLE.test(url.trim());
}

/**
 * Open a URL outside Helm: the system browser (or mail app) through the Tauri
 * opener, or a new browser tab when Helm runs without Tauri (dev, tests).
 * Only http(s) and mailto links open; `file:`, `javascript:`, relative paths
 * and the like are ignored. The Helm webview itself never navigates, and a
 * failed open is reported instead of falling back to a window inside the app.
 */
export function openExternalUrl(url: string) {
  const target = url.trim();
  if (!isOpenableUrl(target)) return;
  const tauri = (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  if (!tauri) {
    try {
      window.open(target, "_blank", "noopener,noreferrer");
    } catch {
      // jsdom and a missing popup blocker both leave the href on the link.
    }
    return;
  }
  void import("@tauri-apps/plugin-opener")
    .then(({ openUrl }) => openUrl(target))
    .catch((error) => reportError("Couldn't open the link", error));
}
