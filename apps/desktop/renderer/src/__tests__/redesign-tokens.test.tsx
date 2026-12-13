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
