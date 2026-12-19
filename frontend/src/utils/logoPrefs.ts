export type LogoShape = "original" | "rounded" | "circle";

export interface LogoDisplayPrefs {
  shape: LogoShape;
  sizePx: number;
}

const STORAGE_KEY = "smf_logo_display_prefs_v1";

export const DEFAULT_LOGO_PREFS: LogoDisplayPrefs = {
  shape: "original",
  sizePx: 88,
};

export function loadLogoDisplayPrefs(): LogoDisplayPrefs {
  if (typeof window === "undefined") return DEFAULT_LOGO_PREFS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_LOGO_PREFS;
    const parsed = JSON.parse(raw) as Partial<LogoDisplayPrefs>;
    const shape: LogoShape =
      parsed.shape === "rounded" || parsed.shape === "circle" || parsed.shape === "original"
        ? parsed.shape
        : "original";
    const sizeNum = Number(parsed.sizePx);
    const sizePx = Number.isFinite(sizeNum)
      ? Math.min(140, Math.max(40, Math.round(sizeNum)))
      : DEFAULT_LOGO_PREFS.sizePx;
    return { shape, sizePx };
  } catch {
    return DEFAULT_LOGO_PREFS;
  }
}

export function saveLogoDisplayPrefs(prefs: LogoDisplayPrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

export function logoShapeClass(shape: LogoShape): string {
  if (shape === "circle") return "rounded-full";
  if (shape === "rounded") return "rounded-xl";
  return "rounded-none";
}
