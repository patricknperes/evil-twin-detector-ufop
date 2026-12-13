import { installDialogTestShim } from './r21-dialog-setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { WifiObservation } from '@etd/contracts';
import { networkRows } from '../modules/networks/networkColumns';
import { SignalStrength, signalLevel } from '../ui/components/SignalStrength/SignalStrength';
import { ScanPage } from '../modules/scans/ScanPage';
import { NetworkPage } from '../modules/networks/NetworkPage';
const observation: WifiObservation = { observation_id: 'obs-1', scan_id: 'scan-1', captured_at_utc: '2026-11-24T01:00:00Z',
  platform: 'WINDOWS', collector_version: '2.0.0-v22', interface_id: 'adapter-1', ssid: 'Lab', bssid: '00:11:22:33:44:55',
  signal_dbm: null, channel: 161, frequency_mhz: 5805, security_protocol: 'WPA2', authentication_type: 'PSK', cipher: 'CCMP',
  is_connected: false, is_cached: null, raw_metadata: {}, availability_flags: {}, quality_flags: [] };
const page = { items: [], total: 0, limit: 10, offset: 0 };
function setBridge(value: Record<string, unknown>) { Object.defineProperty(window, 'etd', { configurable: true, value }); }
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
installDialogTestShim();
describe('Operational interface v23', () => {
  it('masks the BSSID before the grid receives its rows', () => {
    const masked = networkRows([{ observation, latest_analysis: null }], true)[0];
    expect(masked.bssid).toBe('**:**:**:**:44:55');
    expect(JSON.stringify(masked)).not.toContain(observation.bssid!);
    expect(networkRows([{ observation, latest_analysis: null }], false)[0].bssid).toBe(observation.bssid);
  });
  it('preserves unavailable RSSI and displays measured dBm', () => {
    expect(signalLevel(null)).toBe('Indisponível');
    expect(signalLevel(-82)).toBe('Fraco');
    const { rerender } = render(<SignalStrength dbm={null}/>);
    expect(screen.getByTitle('RSSI indisponível')).toBeTruthy();
    rerender(<SignalStrength dbm={-64}/>);
    expect(screen.getByText('-64 dBm')).toBeTruthy();
  });
  it('does not trigger a scan on mount; only explicit start invokes the bridge', async () => {
    const startScan = vi.fn().mockResolvedValue({ scan_id: 'scan-1' });
    setBridge({ startScan, scannerStatus: vi.fn().mockResolvedValue({ collector_status: 'READY', active_scan_id: null,
      periodic: { enabled: false, interface_id: null, interval_seconds: 180 } }),
      wifiInterfaces: vi.fn().mockResolvedValue([{ interface_id: 'adapter-1', description: 'Adaptador', state: 'CONNECTED' }]),
      uiScans: vi.fn().mockResolvedValue(page), uiNetworks: vi.fn().mockResolvedValue(page) });
    render(<ScanPage administrative={true} refreshSeconds={120} onOpenNetwork={vi.fn()} initialScanId={null}/>);
    fireEvent.click(screen.getByRole('button',{name:'Nova varredura'}));await screen.findByText('Adaptador (CONNECTED)');
    const startButton = screen.getByRole('button', { name: 'Iniciar varredura' }) as HTMLButtonElement;
    expect((screen.getByLabelText('Interface Wi-Fi') as HTMLSelectElement).value).toBe('adapter-1');
    expect(startButton.disabled).toBe(false);
    expect(startScan).not.toHaveBeenCalled();
    fireEvent.click(startButton);
    await waitFor(() => expect(startScan).toHaveBeenCalledWith({ interface_id: 'adapter-1' }));
    expect(startScan).toHaveBeenCalledTimes(1);
  });
  it('keeps manual start blocked when no Wi-Fi adapter is available', async () => {
    const startScan = vi.fn();
    setBridge({ startScan, scannerStatus: vi.fn().mockResolvedValue({ collector_status: 'READY', active_scan_id: null,
      periodic: { enabled: false, interface_id: null, interval_seconds: 180 } }),
      wifiInterfaces: vi.fn().mockResolvedValue([]),
      uiScans: vi.fn().mockResolvedValue(page), uiNetworks: vi.fn().mockResolvedValue(page) });
    render(<ScanPage administrative={true} refreshSeconds={120} onOpenNetwork={vi.fn()} initialScanId={null}/>);
    fireEvent.click(screen.getByRole('button',{name:'Nova varredura'}));await screen.findByText('Nenhuma interface disponível');
    const button = screen.getByRole('button', { name: 'Iniciar varredura' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(startScan).not.toHaveBeenCalled();
  });
  it('uses the explicitly selected adapter instead of the initial default', async () => {
    const startScan = vi.fn().mockResolvedValue({ scan_id: 'scan-2' });
    setBridge({ startScan, scannerStatus: vi.fn().mockResolvedValue({ collector_status: 'READY', active_scan_id: null,
      periodic: { enabled: false, interface_id: null, interval_seconds: 180 } }),
      wifiInterfaces: vi.fn().mockResolvedValue([
        { interface_id: 'adapter-1', description: 'Adaptador', state: 'CONNECTED' },
        { interface_id: 'adapter-2', description: 'Segundo adaptador', state: 'CONNECTED' },
      ]), uiScans: vi.fn().mockResolvedValue(page), uiNetworks: vi.fn().mockResolvedValue(page) });
    render(<ScanPage administrative={true} refreshSeconds={120} onOpenNetwork={vi.fn()} initialScanId={null}/>);
    fireEvent.click(screen.getByRole('button',{name:'Nova varredura'}));await screen.findByText('Segundo adaptador (CONNECTED)');
    fireEvent.change(screen.getByLabelText('Interface Wi-Fi'), { target: { value: 'adapter-2' } });
    expect(startScan).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Iniciar varredura' }));
    await waitFor(() => expect(startScan).toHaveBeenCalledWith({ interface_id: 'adapter-2' }));
    expect(startScan).toHaveBeenCalledTimes(1);
  });
  it('applies and clears filters through the backend', async () => {
    const uiNetworks = vi.fn().mockResolvedValue(page);
    setBridge({ uiNetworks });
    render(<NetworkPage administrative={true} refreshSeconds={120} maskBssid selectedId={null} onClearSelection={vi.fn()}/>);
    await screen.findByText('Nenhuma observação corresponde aos filtros.');
    fireEvent.click(screen.getByRole('button',{name:'Filtrar'}));fireEvent.change(screen.getByLabelText('SSID ou BSSID'), { target: { value: 'Lab' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ver resultados' }));
    await waitFor(() => expect(uiNetworks).toHaveBeenLastCalledWith({ query: 'Lab', limit: 10, offset: 0 }));
    fireEvent.click(screen.getByRole('button', { name: 'Filtrar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    await waitFor(() => expect(uiNetworks).toHaveBeenLastCalledWith({ query: 'Lab', limit: 10, offset: 0 }));
    fireEvent.click(screen.getByRole('button', { name: 'Ver resultados' }));
    await waitFor(() => expect(uiNetworks).toHaveBeenLastCalledWith({ limit: 10, offset: 0 }));
  });
});
