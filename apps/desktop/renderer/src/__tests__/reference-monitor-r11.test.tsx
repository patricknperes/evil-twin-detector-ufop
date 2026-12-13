import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReferenceMonitorPanel } from '../modules/model/ReferenceMonitorPanel';
import { ReferenceMonitorRequest, ReferenceMonitorSnapshotSchema, type ReferenceMonitorSnapshot } from '../../../electron/reference-ipc';

const scanId='11111111-1111-4111-8111-111111111111';
const now='2026-12-05T12:00:00Z';
const snapshot:ReferenceMonitorSnapshot={scan_id:scanId,source:'PERIODIC',requested_at_utc:now,
  finished_at_utc:now,compared_at_utc:now,counts:{MATCH:0,DIFFERENT:1,NO_REFERENCE:0,INSUFFICIENT_CONTEXT:0},total:1,
  divergences:[{observation_id:'22222222-2222-4222-8222-222222222222',scan_id:scanId,
    compared_at_utc:now,reference_id:'33333333-3333-4333-8333-333333333333',reference_version:'v1',
    reference_approved_at_utc:now,ssid:'Rede de teste',status:'DIFFERENT',reasons:['BSSID_NOT_IN_APPROVED_REFERENCE']}]};
afterEach(()=>{cleanup();vi.useRealTimers();});
describe('R11.05.01 reference monitor',()=>{
  it('requires explicit activation, polls and stops without starting a scan',async()=>{
    vi.useFakeTimers();
    const monitor=vi.fn().mockResolvedValueOnce(null).mockResolvedValue(snapshot);
    render(<ReferenceMonitorPanel interfaceId="fixture" monitor={monitor}/>);
    expect(monitor).not.toHaveBeenCalled();
    await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Ativar acompanhamento de referências'}));});
    expect(monitor).toHaveBeenCalledTimes(1);
    expect(monitor.mock.calls[0][0].interface_id).toBe('fixture');
    await act(async()=>{await vi.advanceTimersByTimeAsync(15000);});
    expect(monitor).toHaveBeenCalledTimes(2);
    expect(screen.getByText(/Divergência cadastral identificada/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Desativar acompanhamento de referências'}));
    await act(async()=>{await vi.advanceTimersByTimeAsync(30000);});
    expect(monitor).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/Divergência cadastral identificada/)).toBeNull();
  });
  it('stops and discards stale data after an authorization or service failure',async()=>{
    vi.useFakeTimers();
    const monitor=vi.fn().mockResolvedValueOnce(snapshot).mockRejectedValue(new Error('ADMIN_AUTH_CONTEXT_CHANGED'));
    render(<ReferenceMonitorPanel interfaceId="fixture" monitor={monitor}/>);
    await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Ativar acompanhamento de referências'}));});
    expect(screen.getByText(/Divergência cadastral identificada/)).toBeTruthy();
    await act(async()=>{await vi.advanceTimersByTimeAsync(15000);});
    expect(screen.getByText(/Acompanhamento interrompido/)).toBeTruthy();
    expect(screen.queryByText(/Divergência cadastral identificada/)).toBeNull();
    await act(async()=>{await vi.advanceTimersByTimeAsync(30000);});
    expect(monitor).toHaveBeenCalledTimes(2);
  });
  it('exports an explicit new query for the displayed scan',async()=>{
    const monitor=vi.fn().mockResolvedValue(snapshot);
    const exportSnapshot=vi.fn().mockResolvedValue({saved:true});
    render(<ReferenceMonitorPanel interfaceId="fixture" monitor={monitor} exportSnapshot={exportSnapshot}/>);
    await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Ativar acompanhamento de referências'}));});
    expect(exportSnapshot).not.toHaveBeenCalled();
    await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Exportar nova consulta desta varredura (JSON)'}));});
    expect(exportSnapshot).toHaveBeenCalledWith({scan_id:scanId});
    expect(screen.getByText('Comparação atual exportada em JSON.')).toBeTruthy();
  });
  it('validates the request and snapshot count and scan consistency',()=>{
    expect(ReferenceMonitorRequest.safeParse({interface_id:'fixture',after:now}).success).toBe(true);
    expect(ReferenceMonitorRequest.safeParse({interface_id:'fixture',after:now,model:'R10'}).success).toBe(false);
    expect(ReferenceMonitorSnapshotSchema.safeParse(snapshot).success).toBe(true);
    expect(ReferenceMonitorSnapshotSchema.safeParse({...snapshot,total:2}).success).toBe(false);
    expect(ReferenceMonitorSnapshotSchema.safeParse({...snapshot,divergences:[{...snapshot.divergences[0],scan_id:'44444444-4444-4444-8444-444444444444'}]}).success).toBe(false);
  });
});
