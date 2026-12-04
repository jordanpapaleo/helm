import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const openUrl = vi.fn();
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: (url: string) => openUrl(url) }));

import { useToastStore } from "../store/toast";
import { isOpenableUrl, openExternalUrl } from "./open-external";

type TauriWindow = Window & { __TAURI_INTERNALS__?: unknown };

describe("openExternalUrl", () => {
  let open: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    open = vi.spyOn(window, "open").mockImplementation(() => null);
    openUrl.mockReset();
    useToastStore.setState({ toasts: [] });
  });
  afterEach(() => {
    open.mockRestore();
    delete (window as TauriWindow).__TAURI_INTERNALS__;
    vi.restoreAllMocks();
  });

  it("opens only http(s) and mailto links", () => {
    expect(isOpenableUrl("https://example.com")).toBe(true);
    expect(isOpenableUrl("HTTP://example.com")).toBe(true);
    expect(isOpenableUrl("mailto:me@example.com")).toBe(true);
    for (const url of [
      "file:///etc/passwd",
      "javascript:alert(1)",
      "notes/other.md",
      "asset://x",
    ]) {
      expect(isOpenableUrl(url)).toBe(false);
      openExternalUrl(url);
    }
    expect(open).not.toHaveBeenCalled();
  });

  it("uses a browser tab without Tauri", () => {
    openExternalUrl("https://example.com");
    expect(open).toHaveBeenCalledWith("https://example.com", "_blank", "noopener,noreferrer");
  });

  it("uses the Tauri opener, and reports a failure instead of opening inside the app", async () => {
    (window as TauriWindow).__TAURI_INTERNALS__ = {};
    openUrl.mockRejectedValueOnce(new Error("not allowed"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    openExternalUrl("mailto:me@example.com");
    await vi.waitFor(() =>
      expect(useToastStore.getState().toasts.map((t) => t.message)).toContain(
        "Couldn't open the link: not allowed",
      ),
    );
    expect(openUrl).toHaveBeenCalledWith("mailto:me@example.com");
    expect(open).not.toHaveBeenCalled();
  });
});
