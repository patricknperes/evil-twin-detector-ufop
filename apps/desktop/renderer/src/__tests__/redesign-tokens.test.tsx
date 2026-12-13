import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AppProviders, useAppearance } from '../app/AppProviders';
import { themeVariables } from '../ui/tokens/theme';
import { colorTokens } from '../ui/tokens/colors';
import { typeScale } from '../ui/tokens/typography';
import { BrandLogo } from '../ui/components/BrandLogo/BrandLogo';
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); });
function Probe() { const { mode, setPreference } = useAppearance(); return <><span>{mode}</span><button onClick={() => setPreference('dark')}>Escuro</button><button onClick={() => setPreference('system')}>Sistema</button><BrandLogo /></>; }
describe('ETD official foundations', () => {
  for (const mode of ['light', 'dark'] as const) it(`applies every ${mode} official color to the document`, () => {
    localStorage.setItem('etd.appearance.theme', mode);
    render(<AppProviders><Probe /></AppProviders>);
    const css = document.documentElement.style;
    for (const [key, value] of Object.entries(colorTokens[mode])) expect(css.getPropertyValue(`--etd-${key}`)).toBe(value);
    expect(css.getPropertyValue('--etd-body-size')).toBe(`${typeScale.body.size / 16}rem`);
    expect(css.getPropertyValue('--etd-font')).toContain('Geist Variable');
    expect(themeVariables(mode)['--etd-error']).toBe(colorTokens[mode].danger);
  });
  it('maintains readable dark surfaces, status colors and primary actions', () => {
    const p=colorTokens.dark, vars=themeVariables('dark');
    expect(p.background).toBe('#09090B');expect(p.surface).toBe('#161618');expect(p['surface-muted']).toBe('#1D1D20');expect(p.sidebar).toBe('#101012');expect(p.selected).toBe('#27272A');
    expect(p.primary).toBe('#E4E4E7');expect(p['primary-text']).toBe('#18181B');expect(p.focus).toBe('#D4D4D8');
    expect(vars['--etd-action']).toBe(p.primary);expect(vars['--etd-action-text']).toBe(p['primary-text']);expect(vars['--etd-accent']).toBe(p.focus);
    const luminance=(hex:string)=>{const channels=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return .2126*channels[0]+.7152*channels[1]+.0722*channels[2];};
    const contrast=(a:string,b:string)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
    for(const surface of [p.background,p.surface,p['surface-muted'],p.sidebar,p.hover,p.selected]){
      expect(contrast(p.text,surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p['text-secondary'],surface)).toBeGreaterThanOrEqual(4.5);
    }
    for(const tone of ['success','warning','danger','info'] as const)expect(contrast(p[tone],p[`${tone}-bg`])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(vars['--etd-action-text'],vars['--etd-action'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(vars['--etd-action-text'],vars['--etd-action-hover'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(p['primary-text'],p.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(p['primary-text'],p['primary-hover'])).toBeGreaterThanOrEqual(4.5);
    for(const surface of [p.background,p.surface,p['surface-muted'],p.sidebar,p.selected]){
      expect(contrast(p['control-border'],surface)).toBeGreaterThanOrEqual(3);
      expect(contrast(p.focus,surface)).toBeGreaterThanOrEqual(3);
    }
    expect(themeVariables('light')['--etd-action']).toBe(colorTokens.light.primary);
  });
  it('restores prior theme variables when the provider unmounts', () => {
    const root = document.documentElement;
    root.style.setProperty('--etd-primary', 'original', 'important');
    const originalPriority = root.style.getPropertyPriority('--etd-primary');
    const view = render(<AppProviders><Probe /></AppProviders>);
    view.unmount();
    expect(root.style.getPropertyValue('--etd-primary')).toBe('original');
    expect(root.style.getPropertyPriority('--etd-primary')).toBe(originalPriority);
    root.style.removeProperty('--etd-primary');
  });
  it('changes root theme, logo and persisted preference without reloading', () => {
    localStorage.setItem('etd.appearance.theme', 'light');
    render(<AppProviders><Probe /></AppProviders>);
    const logo = screen.getByRole('img', { name: 'Evil Twin Detector' });
    const light = logo.getAttribute('src');
    expect(document.documentElement.dataset.etdTheme).toBe('light');
    fireEvent.click(screen.getByText('Escuro'));
    expect(document.documentElement.dataset.etdTheme).toBe('dark');
    expect(logo.getAttribute('src')).not.toBe(light);
    expect(localStorage.getItem('etd.appearance.theme')).toBe('dark');
  });
  it('honors system preference and follows system changes', () => {
    let listener: ((event: { matches: boolean }) => void) | undefined;
    let matches = true;
    vi.stubGlobal('matchMedia', vi.fn(() => ({ get matches() { return matches; }, media: '(prefers-color-scheme: dark)', addEventListener: (_: string, fn: typeof listener) => { listener = fn; }, removeEventListener: vi.fn() })));
    render(<AppProviders><Probe /></AppProviders>);
    expect(document.documentElement.dataset.etdTheme).toBe('dark');
    expect(listener).toBeTypeOf('function');
    act(() => { matches = false; listener?.({ matches }); });
    expect(document.documentElement.dataset.etdTheme).toBe('light');
  });
});
