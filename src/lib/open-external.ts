/**
 * Open a URL outside Helm: the system browser (or mail app) through the Tauri
 * opener, or a new browser tab when Helm runs without Tauri (dev, tests).
 * The Helm webview itself never navigates.
 */
export function openExternalUrl(url: string) {
  const tauri = (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  const openInBrowser = () => {
    try {
      window.open(url, "_blank", "noopener,noreferrer");
    } catch {
      // jsdom and a missing popup blocker both leave the href on the link.
    }
  };
  if (!tauri) {
    openInBrowser();
    return;
  }
  void import("@tauri-apps/plugin-opener").then(({ openUrl }) => openUrl(url)).catch(openInBrowser);
}
