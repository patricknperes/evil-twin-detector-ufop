import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { AuthStatus } from '@etd/contracts';
import { AppProviders } from '../app/AppProviders';
import { visibleRoutes, type Route } from '../app/routes';
import { DefaultTemplate } from '../ui/templates/DefaultTemplate/DefaultTemplate';
import { colorTokens } from '../ui/tokens/colors';
import { dimensions, themeVariables } from '../ui/tokens/theme';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const cssPath = [
  resolve(process.cwd(), 'renderer/src/styles.css'),
  resolve(process.cwd(), 'src/styles.css'),
  resolve(
    process.cwd(),
    'apps/desktop/renderer/src/styles.css'
  ),
].find(file => existsSync(file));

if (!cssPath) {
  throw new Error('ETD styles.css não encontrado.');
}

const nativeCss = readFileSync(cssPath, 'utf8');
const auth: AuthStatus = { mode: 'OFFLINE_LIMITED', account: null, role: 'USER', reason_code: null, verified_at_utc: null, offline_trust_until_utc: null };
afterEach(() => { cleanup(); localStorage.clear(); });
function luminance(hex: string) {
  const rgb = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255)
    .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
}
function contrast(a: string, b: string) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
function shell(route: Route) {
  return <AppProviders><DefaultTemplate items={visibleRoutes('AUTHENTICATED',{role:'MASTER_ADMIN',aal:'aal2',mfa_required:false})} route={route} auth={auth} onNavigate={vi.fn()} onSignOut={vi.fn()}
    serviceState="online" serviceError={null}><h1>Conteúdo</h1></DefaultTemplate></AppProviders>;
}
describe('ETD accessibility foundation', () => {
  it('keeps text and semantic colors at 4.5:1 or better on the three base surfaces', () => {
    for (const p of Object.values(colorTokens)) {
      for (const foreground of [p.text, p['text-secondary'], p.primary, p.success, p.warning, p.danger, p.info]) {
        for (const background of [p.background, p.surface, p['surface-muted']]) expect(contrast(foreground, background)).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast(p.primary, p['primary-text'])).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('keeps control outlines above 3:1 and exposes reduced motion and focus tokens', () => {
    for (const mode of ['light', 'dark'] as const) {
      const p = colorTokens[mode];
      for (const surface of [p.background, p.surface, p['surface-muted']]) expect(contrast(p['control-border'], surface)).toBeGreaterThanOrEqual(3);
      expect(nativeCss).toContain('@media (prefers-reduced-motion: reduce)');
      expect(themeVariables(mode)['--etd-focus-width']).toBe('2px');
      expect(nativeCss).toContain('@media (forced-colors: active)');
    }
    expect(dimensions.smallButton).toBeGreaterThanOrEqual(dimensions.targetMin);
  });
  it('moves keyboard focus to the main landmark using the skip link', () => {
    render(shell('dashboard'));
    fireEvent.click(screen.getByRole('link', { name: 'Ir para o conteúdo principal' }));
    expect(document.activeElement).toBe(screen.getByRole('main', { name: 'Visão geral' }));
  });
  it('updates the main landmark and focuses it after navigation without stealing focus on initial render', () => {
    const view = render(shell('dashboard'));
    fireEvent.click(screen.getByRole('button',{name:'Monitoramento'}));
    const link = screen.getByRole('button', { name: 'Varreduras' });
    link.focus();
    expect(document.activeElement).toBe(link);
    view.rerender(shell('scan'));
    expect(document.activeElement).toBe(screen.getByRole('main', { name: 'Varreduras' }));
  });
});
