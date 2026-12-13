import { installDialogTestShim } from './r21-dialog-setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import type { ModelState } from '../../../electron/preload';
import { ModelPage } from '../modules/model/ModelPage';
import { DiagnosticsPage, interfaceRows } from '../modules/diagnostics/DiagnosticsPage';
const model: ModelState = {available:false,reason_code:'MODEL_NOT_ACTIVATED',model_id:null,model_version:null,feature_schema_version:null,artifact_sha256:null,threshold:null};
const bridge = (value: Record<string,unknown>) => Object.defineProperty(window,'etd',{configurable:true,value});
installDialogTestShim();
afterEach(()=>{cleanup();vi.restoreAllMocks();});
describe('Model and diagnostics v23',()=>{
  it('preserves blocked inference independently of reference lookup failure',async()=>{
    bridge({modelState:vi.fn().mockResolvedValue(model),referenceHistory:vi.fn().mockRejectedValue(new Error('STORAGE_ERROR'))});
    render(<ModelPage refreshSeconds={120} maskBssid/>);
    fireEvent.click(await screen.findByRole('button',{name:'Identificação e integridade'}));
    const detail=within(screen.getByRole('dialog',{name:'Identificação e integridade do artefato'}));
    expect(detail.getByText('MODEL_NOT_ACTIVATED')).toBeTruthy();
    fireEvent.click(detail.getByRole('button',{name:/^Fechar$/}));
    expect(screen.getByText('Inferência bloqueada até existir um modelo científico aprovado e compatível.')).toBeTruthy();
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText('Nenhuma referência confiável registrada.')).toBeNull();
  });
  it('masks reference BSSIDs and preserves a real zero threshold',async()=>{
    bridge({modelState:vi.fn().mockResolvedValue({...model,available:true,reason_code:null,threshold:0}),referenceHistory:vi.fn().mockResolvedValue([{reference_id:'r1',ssid:'Lab',context_id:'c1',version:'1',approved_at_utc:'2026-11-24T01:00:00Z',allowed_bssids:['00:11:22:33:44:55'],expected_security:['WPA2']}])});
    render(<ModelPage refreshSeconds={120} maskBssid/>);
    expect(await screen.findByText('**:**:**:**:44:55')).toBeTruthy();
    expect(screen.queryByText('00:11:22:33:44:55')).toBeNull();
    expect(await screen.findByText('0',{exact:true})).toBeTruthy();
  });
  it('distinguishes unknown radio state from radio disabled',()=>{
    const rows=interfaceRows([null,false,true].map((radio_enabled,i)=>({interface_id:String(i),description:'adapter',state:'unknown',radio_enabled})));
    expect(rows.map(row=>row.radio)).toEqual(['—','Não','Sim']);
  });
  it('keeps runtime data on adapter failure and refreshes read-only queries',async()=>{
    const runtimeStatus=vi.fn().mockResolvedValue({service_version:'2.0',api_version:1,database:'ready',schema_revision:'0006',scans_total:0,observations_total:0});
    const diagnostics=vi.fn().mockResolvedValue({collector:{platform:'WINDOWS',collector_status:'READY',permissions_status:'UNKNOWN'},model,inference:'BLOCKED'});
    const wifiInterfaces=vi.fn().mockRejectedValue(new Error('STORAGE_ERROR'));
    bridge({runtimeStatus,diagnostics,wifiInterfaces});
    render(<DiagnosticsPage refreshSeconds={120}/>);
    expect(await screen.findByText('0006')).toBeTruthy();
    expect(await screen.findByText('UNKNOWN')).toBeTruthy();
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText(/Nenhuma interface foi encontrada/)).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Reconsultar'}));
    await waitFor(()=>expect(runtimeStatus).toHaveBeenCalledTimes(2));
    expect(wifiInterfaces).toHaveBeenCalledTimes(2);
  });
});
