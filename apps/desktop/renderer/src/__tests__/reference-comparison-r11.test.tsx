import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReferenceComparison } from '../../../electron/reference-ipc';
import { ReferenceComparisonRequest } from '../../../electron/reference-ipc';
import type { WifiObservation } from '@etd/contracts';
import { ExperimentalScanPanel } from '../modules/model/ExperimentalPanels';
import { ReferenceComparisonPanel } from '../modules/model/ReferenceComparisonPanel';
const observationId='11111111-1111-4111-8111-111111111111', scanId='22222222-2222-4222-8222-222222222222';
const match:ReferenceComparison={observation_id:observationId,scan_id:scanId,compared_at_utc:'2026-12-05T12:00:00Z',
  reference_id:'33333333-3333-4333-8333-333333333333',reference_version:'test',
  reference_approved_at_utc:'2026-12-05T11:00:00Z',status:'MATCH',reasons:[]};
afterEach(()=>{cleanup();vi.restoreAllMocks();});
describe('R11.04 comparison',()=>{
  it('only compares explicitly and shows a non-verdict',async()=>{
    const compare=vi.fn().mockResolvedValue(match);
    render(<ReferenceComparisonPanel observationId={observationId} scanId={scanId} disabled={false} compare={compare}/>);
    expect(compare).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'Comparar com referência vigente'}));
    await screen.findByText('Metadados correspondentes à referência');
    expect(compare).toHaveBeenCalledWith({observation_id:observationId});
    expect(screen.getByText(/Correspondência não comprova legitimidade/)).toBeTruthy();
  });
  it('shows divergence without attack confirmation',async()=>{
    const compare=vi.fn().mockResolvedValue({...match,status:'DIFFERENT',reasons:['BSSID_NOT_IN_APPROVED_REFERENCE']});
    render(<ReferenceComparisonPanel observationId={observationId} scanId={scanId} disabled={false} compare={compare}/>);
    fireEvent.click(screen.getByRole('button',{name:'Comparar com referência vigente'}));
    await screen.findByText('BSSID não consta na referência vigente.');
    expect(screen.getByText('Divergência em relação à referência')).toBeTruthy();
  });
  it('compares the selected observation independently of model scoring',async()=>{
    const compare=vi.fn().mockResolvedValue(match),status=vi.fn(),analyze=vi.fn();
    const observation:WifiObservation={
      observation_id:observationId,scan_id:scanId,captured_at_utc:'2026-12-05T11:30:00Z',
      platform:'WINDOWS',collector_version:'fixture',interface_id:'fixture',
      ssid:'Rede autorizada',bssid:'02:00:00:00:00:01',signal_dbm:-52,channel:56,frequency_mhz:5280,
      security_protocol:'WPA2',authentication_type:'PSK',cipher:'CCMP',is_connected:false,
      raw_metadata:{},availability_flags:{},quality_flags:[],is_cached:false,
    };
    Object.defineProperty(window,'etd',{configurable:true,value:{references:{compare},experimental:{status,analyze}}});
    render(<ExperimentalScanPanel scanId={scanId} observations={[observation]} maskBssid disabled={false}/>);
    expect(compare).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Observação para teste experimental'),{target:{value:observationId}});
    fireEvent.click(screen.getByRole('button',{name:'Comparar com referência vigente'}));
    await screen.findByText('Metadados correspondentes à referência');
    expect(compare).toHaveBeenCalledWith({observation_id:observationId});
    expect(status).not.toHaveBeenCalled();
    expect(analyze).not.toHaveBeenCalled();
  });
  it('blocks disabled comparison and rejects injected request fields',()=>{
    const compare=vi.fn();
    render(<ReferenceComparisonPanel observationId={observationId} scanId={scanId} disabled compare={compare}/>);
    expect((screen.getByRole('button',{name:'Comparar com referência vigente'}) as HTMLButtonElement).disabled).toBe(true);
    expect(compare).not.toHaveBeenCalled();
    expect(ReferenceComparisonRequest.safeParse({observation_id:observationId,ssid:'forged'}).success).toBe(false);
  });
});
