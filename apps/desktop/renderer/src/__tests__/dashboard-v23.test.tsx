import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { DashboardSummary, DesktopBridge } from '../../../electron/preload';
import { DashboardPage } from '../modules/dashboard/DashboardPage';
import { dashboardDistributions } from '../modules/dashboard/dashboardMetrics';

const summary: DashboardSummary = { scans_total: 12, completed_scans: 9, failed_scans: 1,
  observations_total: 40, analyses_total: 10, suspicion_total: 2, inconclusive_total: 3, last_scan: null };
const scan = { scan_id: 'scan-1', interface_id: 'adapter-1', requested_at_utc: '2026-11-24T01:00:00Z', source: 'MANUAL', status: 'COMPLETED', error_code: null };
function setup(overrides: Record<string, unknown> = {}) {
  const bridge = { dashboard: vi.fn().mockResolvedValue(summary),
    scannerStatus: vi.fn().mockResolvedValue({ collector_status: 'READY', active_scan_id: null, periodic: { enabled: false, interval_seconds: 120 } }),
    modelState: vi.fn().mockResolvedValue({ available: false, reason_code: 'MODEL_NOT_ACTIVATED' }),
    wifiInterfaces: vi.fn().mockResolvedValue([{ interface_id: 'adapter-1', description: 'Adaptador de teste', state: 'CONNECTED', radio_enabled: true }]),
    uiScans: vi.fn().mockResolvedValue({ items: [scan], total: 1, limit: 5, offset: 0 }), startScan: vi.fn(), ...overrides };
  Object.defineProperty(window, 'etd', { configurable: true, value: bridge as unknown as DesktopBridge });
  const openScanDetails = vi.fn();
  render(<DashboardPage administrative={true} refreshSeconds={120} openScan={vi.fn()} openHistory={vi.fn()} openModel={vi.fn()} openScanDetails={openScanDetails}/>);
  return { bridge, openScanDetails };
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
describe('Dashboard v23', () => {
  it('does not classify residual analyses as normal or safe', () => {
    const data = dashboardDistributions(summary);
    expect(data.scans.map(item => item.value)).toEqual([9, 1, 2]);
    expect(data.analyses.map(item => item.value)).toEqual([2, 3, 5]);
    expect(data.analyses[2].label).toBe('Outros resultados');
  });
  it('renders actual counts, adapters and recent activity without starting a scan', async () => {
    const { bridge, openScanDetails } = setup();
    expect(await screen.findByLabelText('Indicadores registrados')).toBeTruthy();
    expect(await screen.findByLabelText('Contagens por resultado de análise')).toBeTruthy();
    const recent=await screen.findByRole('list',{name:'Varreduras recentes'});
    expect(await within(recent).findByText('Adaptador de teste',{exact:true})).toBeTruthy();
    expect(within(recent).getAllByRole('listitem')).toHaveLength(1);
    fireEvent.click(await screen.findByRole('button', { name: /Mais ações: Detalhes da varredura/ }));
    expect(openScanDetails).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'Visualizar'}));
    expect(openScanDetails).toHaveBeenCalledWith('scan-1');
    expect(bridge.uiScans).toHaveBeenCalledWith({ limit: 5, offset: 0 });
    expect(bridge.startScan).not.toHaveBeenCalled();
  });
  it('keeps real summary when an independent adapter query fails', async () => {
    setup({ wifiInterfaces: vi.fn().mockRejectedValue(new Error('STORAGE_ERROR')) });
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByLabelText('Indicadores registrados')).toBeTruthy();
    expect(screen.queryByText('Nenhum adaptador disponível.')).toBeNull();
  });
  it('withholds inconsistent charts instead of clamping invalid totals', async () => {
    setup({ dashboard: vi.fn().mockResolvedValue({ ...summary, analyses_total: 1 }) });
    expect(await screen.findByText('Contagens inconsistentes; gráfico indisponível.')).toBeTruthy();
    expect(screen.queryByLabelText('Contagens por resultado de análise')).toBeNull();
  });
});
