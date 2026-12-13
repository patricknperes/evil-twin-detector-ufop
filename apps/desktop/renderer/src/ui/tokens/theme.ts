import { brandColors, neutralColors, colorTokens, type ColorMode } from './colors';
import { fontFamilies, typeScale } from './typography';
import { iconTokens } from './icons';

export const spacing = { unit: 4, annotation: 3, xxs: 4, xs: 8, compact: 10, sm: 12, text: 14, md: 16, medium: 20, lg: 24, xl: 32, page: 40, xxl: 48, bottom: 64, fab: 96 } as const;
export const dimensions = { radius: 8, cardPadding: 24, field: 40, sidebar: 248, focusWidth: 2, focusOffset: 2, targetMin: 24, smallButton: 34 } as const;

/** Single source of CSS variables; compatibility aliases refer to the official tokens. */
export function themeVariables(mode: ColorMode): Record<string, string> {
  const p = colorTokens[mode];
  const variables: Record<string, string> = {};
  for (const [key, value] of Object.entries(p)) variables[`--etd-${key}`] = value;
  for (const [key, value] of Object.entries(neutralColors)) variables[`--etd-neutral-${key}`] = value;
  for (const [key, value] of Object.entries(typeScale)) {
    variables[`--etd-type-${key}-size`] = `${value.size / 16}rem`;
    variables[`--etd-type-${key}-weight`] = String(value.weight);
    variables[`--etd-type-${key}-leading`] = String(value.lineHeight / value.size);
  }
  for (const [key, value] of Object.entries(iconTokens.sizesPx)) variables[`--etd-icon-${key}`] = `${value}px`;
  for (const [key, value] of Object.entries(spacing)) variables[`--etd-spacing-${key}`] = `${value}px`;
  return { ...variables,
    '--etd-icon-stroke': String(iconTokens.strokeWidth), '--etd-target-recommended': `${iconTokens.recommendedTargetPx}px`,
    '--etd-black': brandColors.black, '--etd-white': brandColors.white,
    '--etd-font-sans': fontFamilies.sans, '--etd-font-mono': fontFamilies.mono,
    '--etd-font': fontFamilies.sans, '--etd-mono': fontFamilies.mono,
    '--etd-overlay': mode === 'dark' ? p['surface-muted'] : p.surface,
    '--etd-action': p.primary,
    '--etd-action-text': p['primary-text'],
    '--etd-action-hover': p['primary-hover'],
    '--etd-accent': mode === 'dark' ? p.focus : p.primary,
    '--etd-bg': p.background, '--etd-surface-secondary': p['surface-muted'], '--etd-muted': p['text-secondary'], '--etd-error': p.danger,
    '--etd-radius': `${dimensions.radius}px`, '--etd-small-button': `${dimensions.smallButton}px`, '--etd-card-padding': `${dimensions.cardPadding}px`, '--etd-field': `${dimensions.field}px`,
    '--etd-sidebar-width': `${dimensions.sidebar}px`, '--etd-focus-width': `${dimensions.focusWidth}px`, '--etd-focus-offset': `${dimensions.focusOffset}px`,
    '--etd-body-size': `${typeScale.body.size / 16}rem`, '--etd-caption-size': `${typeScale.caption.size / 16}rem`,
    '--etd-h1-size': `${typeScale.h1.size / 16}rem`, '--etd-h2-size': `${typeScale.h2.size / 16}rem`, '--etd-h3-size': `${typeScale.h3.size / 16}rem`,
  };
}
