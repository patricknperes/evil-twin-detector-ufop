import { installDialogTestShim } from './r21-dialog-setup';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ScannerState } from '../../../electron/preload';
import { ScanPage } from '../modules/scans/ScanPage';

const referenceTitle = 'Referências confiáveis';
const candidateTitle = 'Inferência periódica experimental';
const token = '11111111-1111-4111-8111-111111111111';
const scanner: ScannerState = {
  platform:'WINDOWS', service_available:true, active_scan_id:null, active_interface_id:null,
  collector_status:'READY', collector_reason_code:null, permissions_status:'GRANTED',
  permissions_reason_code:null, last_scan_id:null,
  periodic:{enabled:false,interface_id:null,interval_seconds:120},
};
const adapters = [
  {interface_id:'adapter-1',description:'Adaptador 1',state:'CONNECTED',radio_enabled:true},
  {interface_id:'adapter-2',description:'Adaptador 2',state:'CONNECTED',radio_enabled:true},
];
function mockBridge() {
  const monitorLatest = vi.fn().mockResolvedValue(null);
  const start = vi.fn().mockResolvedValue({token,started_at_utc:'2026-12-05T12:00:00Z'});
  const poll = vi.fn().mockResolvedValue(null);
  const stop = vi.fn().mockResolvedValue({stopped:true});
  const empty = {items:[],total:0,limit:20,offset:0};
  const scannerStatus = vi.fn().mockResolvedValue(scanner);
  const startScan = vi.fn();
  Object.defineProperty(window,'etd',{configurable:true,value:{
    scannerStatus, wifiInterfaces:vi.fn().mockResolvedValue(adapters),
    uiScans:vi.fn().mockResolvedValue(empty), uiNetworks:vi.fn().mockResolvedValue(empty),
    references:{monitorLatest}, experimental:{candidateMonitor:{start,poll,stop}}, startScan,
  }});
  return {monitorLatest,start,poll,stop,scannerStatus,startScan};
}
function assertOneOfEach() {
  expect(screen.getAllByRole('heading',{name:referenceTitle})).toHaveLength(1);
  expect(screen.getAllByRole('heading',{name:candidateTitle})).toHaveLength(1);
}
afterEach(()=>{cleanup();vi.useRealTimers();vi.restoreAllMocks();});
installDialogTestShim();
describe('R11.05.02a simultaneous scan monitors',()=>{
  it('keeps distinct React identities across activation, refresh and adapter changes',async()=>{
    vi.useFakeTimers();
    const errors = vi.spyOn(console,'error');
    const bridge = mockBridge();
    await act(async()=>{render(<ScanPage administrative refreshSeconds={15} onOpenNetwork={vi.fn()} initialScanId={null}/>);});
    assertOneOfEach();
    expect(bridge.monitorLatest).not.toHaveBeenCalled();
    expect(bridge.start).not.toHaveBeenCalled();
    await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Ativar acompanhamento de referências'}));});
    fireEvent.click(screen.getByRole('button',{name:'Ativar inferência periódica experimental'}));
    expect(bridge.start).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('checkbox',{name:/Confirmo a análise/}));
    await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Confirmar ativação'}));});
    assertOneOfEach();
    expect(bridge.monitorLatest).toHaveBeenCalledTimes(1);
    expect(bridge.start).toHaveBeenCalledTimes(1);
    expect(bridge.poll).toHaveBeenCalledTimes(1);
    await act(async()=>{await vi.advanceTimersByTimeAsync(15000);});
    assertOneOfEach();
    expect(bridge.monitorLatest).toHaveBeenCalledTimes(2);
    expect(bridge.poll).toHaveBeenCalledTimes(2);
    const refreshCount = bridge.scannerStatus.mock.calls.length;
    await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Atualizar'}));});
    expect(bridge.scannerStatus.mock.calls.length).toBeGreaterThan(refreshCount);
    assertOneOfEach();
    expect(screen.getByText('Acompanhamento ativo',{exact:true})).toBeTruthy();
    expect(screen.getByText('Inferência periódica experimental ativa',{exact:true})).toBeTruthy();
    await act(async()=>{fireEvent.change(screen.getByRole('combobox',{name:'Interface Wi-Fi do acompanhamento'}),{target:{value:'adapter-2'}});});
    assertOneOfEach();
    expect(screen.getByText('Acompanhamento desativado',{exact:true})).toBeTruthy();
    expect(screen.getByText('Inferência periódica experimental desativada',{exact:true})).toBeTruthy();
    const referenceCalls = bridge.monitorLatest.mock.calls.length;
    const candidateCalls = bridge.poll.mock.calls.length;
    await act(async()=>{await vi.advanceTimersByTimeAsync(30000);});
    assertOneOfEach();
    expect(bridge.monitorLatest).toHaveBeenCalledTimes(referenceCalls);
    expect(bridge.poll).toHaveBeenCalledTimes(candidateCalls);
    expect(bridge.startScan).not.toHaveBeenCalled();
    expect(errors.mock.calls.some(args=>args.some(arg=>/same key|duplicate key|unique ["']key["'] prop/i.test(String(arg))))).toBe(false);
  });
  it('does not mount either administrative panel in the ordinary profile',async()=>{
    const bridge=mockBridge();
    render(<ScanPage administrative={false} refreshSeconds={120} onOpenNetwork={vi.fn()} initialScanId={null}/>);
    fireEvent.click(screen.getByRole('button',{name:'Nova varredura'}));await screen.findByText('Adaptador 1',{exact:true});fireEvent.click(screen.getByRole('button',{name:'Fechar diálogo'}));
    expect(screen.queryByRole('heading',{name:referenceTitle})).toBeNull();
    expect(screen.queryByRole('heading',{name:candidateTitle})).toBeNull();
    expect(bridge.monitorLatest).not.toHaveBeenCalled();
    expect(bridge.start).not.toHaveBeenCalled();
  });
});
