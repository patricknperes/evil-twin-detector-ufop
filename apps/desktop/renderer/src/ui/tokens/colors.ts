/** ETD Brand Assets v12 — official Pure Monochrome values. */
export const brandColors = {
  "black": "#000000",
  "white": "#FFFFFF"
} as const;
export const neutralColors = {
  "950": "#0A0A0A",
  "900": "#171717",
  "800": "#262626",
  "700": "#404040",
  "600": "#525252",
  "500": "#737373",
  "400": "#A3A3A3",
  "300": "#D4D4D4",
  "200": "#E5E5E5",
  "100": "#F5F5F5",
  "50": "#FAFAFA"
} as const;
export const colorTokens = {
  "light": {
    "background": "#FAFAFA",
    "surface": "#FFFFFF",
    "surface-muted": "#F5F5F5",
    "sidebar": "#F5F5F5",
    "text": "#171717",
    "text-secondary": "#525252",
    "border": "#E5E5E5",
    "control-border": "#737373",
    "hover": "#F5F5F5",
    "selected": "#E5E5E5",
    "primary": "#171717",
    "primary-text": "#FFFFFF",
    "primary-hover": "#404040",
    "focus": "#525252",
    "success": "#166534",
    "success-bg": "#F0FDF4",
    "warning": "#92400E",
    "warning-bg": "#FFFBEB",
    "danger": "#B91C1C",
    "danger-bg": "#FEF2F2",
    "info": "#1D4ED8",
    "info-bg": "#EFF6FF"
  },
  "dark": {
    "background": "#09090B",
    "surface": "#161618",
    "surface-muted": "#1D1D20",
    "sidebar": "#101012",
    "text": "#F4F4F5",
    "text-secondary": "#A1A1AA",
    "border": "#2D2D32",
    "control-border": "#777780",
    "hover": "#222226",
    "selected": "#27272A",
    "primary": "#E4E4E7",
    "primary-text": "#18181B",
    "primary-hover": "#FAFAFA",
    "focus": "#D4D4D8",
    "success": "#86D5A5",
    "success-bg": "#172C20",
    "warning": "#E8BA73",
    "warning-bg": "#302619",
    "danger": "#F3A1A1",
    "danger-bg": "#321C20",
    "info": "#ABC4EE",
    "info-bg": "#1A2638"
  }
} as const;
export type ColorMode = keyof typeof colorTokens;
