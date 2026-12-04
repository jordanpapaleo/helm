import { getTypography, TYPOGRAPHY_KEY } from "@jordanpapaleo/voltron-ui";
import { beforeEach, describe, expect, it } from "vitest";
import { HELM_TYPOGRAPHY_DEFAULTS, initTypography } from "./typography";

beforeEach(() => localStorage.clear());

const rootVar = (name: string) => document.documentElement.style.getPropertyValue(name);

describe("Helm typography", () => {
  it("defaults to what notes looked like before: 16px, 1.7, system", () => {
    expect(initTypography()).toEqual(HELM_TYPOGRAPHY_DEFAULTS);
    expect(rootVar("--vt-font-size")).toBe("16px");
    expect(rootVar("--vt-line-height")).toBe("1.7");
    expect(rootVar("--vt-font-family")).toContain("--font-sans");
  });

  it("imports the old saved font, size and line height once", () => {
    localStorage.setItem(
      "helm-settings",
      JSON.stringify({ noteFont: "serif", fontSize: 20, lineHeight: 2, showArchivedNotes: true }),
    );
    expect(initTypography()).toEqual({ font: "serif", fontSize: 20, lineHeight: 2 });
    expect(localStorage.getItem(TYPOGRAPHY_KEY)).not.toBeNull();

    // Later edits to the old blob are not imported again.
    localStorage.setItem("helm-settings", JSON.stringify({ fontSize: 12 }));
    expect(initTypography().fontSize).toBe(20);
    expect(getTypography().font).toBe("serif");
  });

  it("starts from the defaults when the old blob is missing or unreadable", () => {
    localStorage.setItem("helm-settings", "{not json");
    expect(initTypography()).toEqual(HELM_TYPOGRAPHY_DEFAULTS);
  });
});
