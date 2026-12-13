import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AppProviders } from '../app/AppProviders';
import { colorTokens } from '../ui/tokens/colors';
import { themeVariables, spacing } from '../ui/tokens/theme';
import { Empty, Notice, Pagination, StateTag, MetricCard } from '../ui/common';
afterEach(() => { cleanup(); localStorage.clear(); });
describe('ETD visual foundation', () => {
  it('uses semantic palettes in both modes', () => {
    for (const mode of ['light', 'dark'] as const) {
      const css = themeVariables(mode);
      expect(css['--etd-primary']).toBe(colorTokens[mode].primary);
      expect(css['--etd-surface']).toBe(colorTokens[mode].surface);
      expect(css['--etd-spacing-md']).toBe(`${spacing.unit * 4}px`);
    }
  });
  it('preserves zero metrics and inconclusive status', () => {
    render(<AppProviders><MetricCard label="Observações" value={0}/><StateTag status="CONTEXTO_INSUFICIENTE"/><Empty>Nenhum registro.</Empty></AppProviders>);
    expect(screen.getByText('0')).toBeTruthy();
    expect(screen.getByText('Contexto insuficiente')).toBeTruthy();
    expect(screen.getByText('Nenhum registro.')).toBeTruthy();
  });
  it('keeps errors accessible and pagination explicit', () => {
    const change = vi.fn();
    render(<AppProviders><Notice kind="error">Falha</Notice><Pagination total={41} limit={20} offset={0} onChange={change}/></AppProviders>);
    expect(screen.getByRole('alert').textContent).toContain('Falha');
    expect((screen.getByRole('button', { name: 'Anterior' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Próxima' }));
    expect(change).toHaveBeenCalledWith(20);
  });
});
