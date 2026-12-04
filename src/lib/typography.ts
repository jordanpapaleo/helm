// Helm's note typography is Voltron's shared Typography setting. Helm only
// supplies its defaults (so notes look as they always did) and a one-time
// import of the font, size and line height it used to save in `helm-settings`.
import {
  applyTypography,
  type TypographyFont,
  type TypographyValues,
} from "@jordanpapaleo/voltron-ui";

export const HELM_TYPOGRAPHY_DEFAULTS: TypographyValues = {
  font: "system",
  fontSize: 16,
  lineHeight: 1.7,
};

const OLD_SETTINGS_KEY = "helm-settings";

/** The typography saved by older versions in `helm-settings`, or null. */
export function migrateHelmTypography(): Partial<TypographyValues> | null {
  const raw = localStorage.getItem(OLD_SETTINGS_KEY);
  if (!raw) return null;
  const old: unknown = JSON.parse(raw);
  if (typeof old !== "object" || old === null) return null;
  const { noteFont, fontSize, lineHeight } = old as Record<string, unknown>;
  const found: Partial<TypographyValues> = {};
  if (typeof noteFont === "string") found.font = noteFont as TypographyFont;
  if (typeof fontSize === "number") found.fontSize = fontSize;
  if (typeof lineHeight === "number") found.lineHeight = lineHeight;
  return found;
}

/** Call once at boot, before the first render. */
export function initTypography(): TypographyValues {
  return applyTypography({
    defaults: HELM_TYPOGRAPHY_DEFAULTS,
    migrateFrom: migrateHelmTypography,
  });
}
