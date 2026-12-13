import { installDialogTestShim } from './r21-dialog-setup';
/** Prepared component checks. Deliberately not executed until integrated validation phase. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { DesktopBridge } from '../../../electron/preload';
import { DashboardPage } from '../ui/DashboardPage';
import { NetworkPage } from '../ui/NetworkPage';
import { SettingsPage } from '../ui/SettingsPage';

const bridge = (overrides: Record<string, unknown>) => {
  Object.defineProperty(window, 'etd', { configurable: true, value: overrides as unknown as DesktopBridge });
};
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

installDialogTestShim();
describe('Phase 06 desktop low-fidelity interface', () => {
  it('renders zero values as real empty state, not as an error or fictional alert', async () => {
    bridge({
      wifiInterfaces: vi.fn().mockResolvedValue([]),
      uiScans: vi.fn().mockResolvedValue({ items: [], total: 0, limit: 5, offset: 0 }),
      dashboard: vi.fn().mockResolvedValue({ scans_total: 0, observations_total: 0,
        analyses_total: 0, suspicion_total: 0, inconclusive_total: 0,
        completed_scans: 0, failed_scans: 0, last_scan: null }),
      scannerStatus: vi.fn().mockResolvedValue({ active_scan_id: null,
        periodic: { enabled: false, interval_seconds: 180 }, collector_status: 'UNAVAILABLE',
        collector_reason_code: 'NO_WIFI_ADAPTER' }),
      modelState: vi.fn().mockResolvedValue({ available: false, reason_code: 'MODEL_NOT_ACTIVATED' }),
    });
    render(<DashboardPage administrative={true} refreshSeconds={120} openScan={() => {}} openHistory={() => {}} openModel={() => {}} />);
    expect(await screen.findByText('Nenhuma varredura registrada.')).toBeTruthy();
    const modelCard = screen.getByRole('heading', { name: 'Modelo científico oficial' }).closest('article')!;
    expect(within(modelCard).getByText('Indisponível', { exact: true })).toBeTruthy();
    expect(within(modelCard).queryByText('Disponível', { exact: true })).toBeNull();
    expect(within(modelCard).getByText('Avaliação por regras disponível.')).toBeTruthy();
    expect(screen.queryByText('MODEL_NOT_ACTIVATED', { exact: true })).toBeNull();
    const info = within(modelCard).getByRole('button', { name: 'Informações: Modelo científico oficial' });
    fireEvent.click(info);
    expect(await screen.findByText('MODEL_NOT_ACTIVATED', { exact: true })).toBeTruthy();
    expect(info.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Fechar informações' }));
    expect(screen.queryByText('MODEL_NOT_ACTIVATED', { exact: true })).toBeNull();
  });

  it('submits server-side network filters and preserves an empty result', async () => {
    const uiNetworks = vi.fn().mockResolvedValue({ items: [], total: 0, offset: 0, limit: 20 });
    bridge({ uiNetworks });
    render(<NetworkPage administrative={true} maskBssid refreshSeconds={120} selectedId={null} onClearSelection={() => {}}/>);
    await screen.findByText('Nenhuma observação corresponde aos filtros.');
    fireEvent.click(screen.getByRole('button',{name:'Filtrar'}));fireEvent.change(screen.getByLabelText('SSID ou BSSID'), { target: { value: 'Laboratorio' } });
    fireEvent.click(screen.getByText('Ver resultados'));
    await waitFor(() => expect(uiNetworks).toHaveBeenCalledWith(expect.objectContaining({ query: 'Laboratorio' })));
  });

  it('persists preferences only after clicking Save', async () => {
    const getPreferences = vi.fn().mockResolvedValue({ refresh_seconds: 10, mask_bssid: true, manual_retention_days: 90 });
    const savePreferences = vi.fn().mockImplementation(async value => value);
    bridge({ getPreferences, savePreferences });
    render(<SettingsPage administrative={true} refreshSeconds={120} onPreferencesSaved={() => {}}/>);
    const refreshField = await screen.findByLabelText(/Atualização da interface \(segundos\)/);
    await waitFor(() => expect((refreshField as HTMLInputElement).disabled).toBe(false));
    fireEvent.change(refreshField, { target: { value: '15' } });
    expect(savePreferences).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Salvar preferências'));
    await waitFor(() => expect(savePreferences).toHaveBeenCalledWith(expect.objectContaining({ refresh_seconds: 15 })));
  });

  it('shows backend failure instead of invented dashboard data', async () => {
    bridge({ dashboard: vi.fn().mockRejectedValue(new Error('STORAGE_ERROR')),
      wifiInterfaces: vi.fn().mockResolvedValue([]),
      uiScans: vi.fn().mockResolvedValue({ items: [], total: 0, limit: 5, offset: 0 }),
      scannerStatus: vi.fn().mockResolvedValue({}), modelState: vi.fn().mockResolvedValue({}) });
    render(<DashboardPage administrative={true} refreshSeconds={120} openScan={() => {}} openHistory={() => {}} openModel={() => {}}/>);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByLabelText('Indicadores registrados')).toBeNull();
  });
});
