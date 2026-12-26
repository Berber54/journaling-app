/**
 * Appearance: Light, Dark or Automatic (follow the system) — like Apple's
 * Journal, no colour themes. Shared by both processes: the page puts the
 * resolved mode on <html> as data-theme (the palettes are in global.css), and
 * the main process paints the window before any page code runs, so it never
 * flashes the wrong colour at launch.
 *
 * SURFACE_COLORS repeat CSS variables in global.css (--page, --editor,
 * --lock-bg): change them in both places.
 */

export type AppearanceMode = 'system' | 'light' | 'dark';
export type ResolvedAppearance = 'light' | 'dark';

/** app_config key holding the chosen mode (local to this device, not synced). */
export const APPEARANCE_SETTING_KEY = 'appearance';
export const DEFAULT_APPEARANCE: AppearanceMode = 'system';

export const APPEARANCE_OPTIONS: { id: AppearanceMode; label: string }[] = [
  { id: 'system', label: 'Automatic' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
];

/** What is showing under the window's minimise / maximise / close buttons. */
export type ChromeSurface = 'page' | 'editor' | 'lock';

export const SURFACE_COLORS: Record<ResolvedAppearance, Record<ChromeSurface, string>> = {
  light: { page: '#f7f3f4', editor: '#ffffff', lock: '#f4eff2' },
  dark: { page: '#0f0e12', editor: '#0f0e12', lock: '#0f0e12' },
};

/** Glyph colour for the caption buttons on each appearance. */
export const SYMBOL_COLORS: Record<ResolvedAppearance, string> = {
  light: '#1d1d1f',
  dark: '#f5f5f7',
};

/** Height of the title-bar strip, in CSS px. Matches `--titlebar-height`. */
export const TITLEBAR_HEIGHT = 52;

export function isAppearanceMode(value: unknown): value is AppearanceMode {
  return value === 'system' || value === 'light' || value === 'dark';
}

/** Unknown or missing values (including the retired colour-theme ids) mean Automatic. */
export function resolveAppearanceMode(value: unknown): AppearanceMode {
  return isAppearanceMode(value) ? value : DEFAULT_APPEARANCE;
}

export function resolveAppearance(mode: AppearanceMode, systemDark: boolean): ResolvedAppearance {
  if (mode === 'system') return systemDark ? 'dark' : 'light';
  return mode;
}
