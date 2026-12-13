import { installDialogTestShim } from './r21-dialog-setup';
import { cleanup, render, screen, fireEvent, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WifiObservation } from '@etd/contracts';
import { assessWifiProtection, type ProtectionInput } from '../shared/utils/wifiProtection';
import { WifiProtectionCell } from '../ui/components/StateTag/WifiProtectionTag';
import { NetworkPage } from '../modules/networks/NetworkPage';
import { networkRows } from '../modules/networks/networkColumns';
import { observedRows } from '../modules/scans/scanColumns';
const p=(security_protocol:string|null,authentication_type:string|null,cipher:string|null,is_cached:boolean|null=false):ProtectionInput=>({security_protocol,authentication_type,cipher,is_cached});
const obs:WifiObservation={...p('WPA2','PSK','CCMP'),observation_id:'obs-1',scan_id:'scan-1',captured_at_utc:'2026-12-05T12:00:00Z',platform:'WINDOWS',collector_version:'local',interface_id:'adapter',ssid:'Rede fixture',bssid:'00:11:22:33:44:55',signal_dbm:-65,channel:6,frequency_mhz:2437,is_connected:false,raw_metadata:{},availability_flags:{},quality_flags:[]};
const orig=Object.getOwnPropertyDescriptor(window,'etd');
afterEach(()=>{cleanup();if(orig)Object.defineProperty(window,'etd',orig);else Reflect.deleteProperty(window,'etd');});
installDialogTestShim();
describe('R12.08 observed Wi-Fi configuration only',()=>{
  it.each([
    [p('WPA2','PSK','CCMP'),'PROTECTED'],[p('WPA3','SAE','GCMP-256'),'PROTECTED'],
    [p('WPA2','802.1X','CCMP+GCMP-128'),'PROTECTED'],[p('OPEN','OPEN','NONE'),'OPEN'],
    [p('OPEN',null,null),'OPEN'],[p('WPA_LEGACY',null,null),'LEGACY'],[p('WEP',null,null),'LEGACY'],
    [p('WPA2','PSK','CCMP+TKIP'),'LEGACY'],[p('OWE','OWE','CCMP'),'ENHANCED_OPEN'],
    [p('WPA2/WPA3','SAE','CCMP'),'TRANSITION'],[p('WPA2','PSK',null),'INCONCLUSIVE'],
    [p('WPA2',null,'CCMP'),'INCONCLUSIVE'],[p('WPA3','PSK','CCMP'),'INCONCLUSIVE'],
    [p('OPEN','PSK','CCMP'),'INCONCLUSIVE'],[p('RSN_UNKNOWN',null,'CCMP'),'INCONCLUSIVE'],
    [p('WPA2','PSK','CCMP+UNKNOWN'),'INCONCLUSIVE'],[p('WPA2','PSK','CCMP',true),'INCONCLUSIVE'],
    [p(null,null,null),'INCONCLUSIVE'],[p('ENCRYPTED_UNKNOWN',null,null),'INCONCLUSIVE'],
  ] as [ProtectionInput,string][])('classifies %j as %s',(input,state)=>{
    expect(assessWifiProtection(input).state).toBe(state);
  });
  it('does not use an official model-unavailable placeholder as the configuration result, but retains actual official suspicion',()=>{
    const assessment=assessWifiProtection(obs);
    const {rerender}=render(<WifiProtectionCell assessment={assessment} status="CONTEXTO_INSUFICIENTE" evidenceCodes={['MODEL_UNAVAILABLE']} administrative={false}/>);
    expect(screen.getByText('Proteção Wi-Fi identificada')).toBeTruthy();
    expect(screen.queryByText('Sem análise oficial')).toBeNull();
    rerender(<WifiProtectionCell assessment={assessment} status="SUSPEITA" evidenceCodes={[]} administrative={false}/>);
    expect(screen.getByText('Suspeita')).toBeTruthy();
  });
  it('uses identical rules in networks and scans; does not include raw BSSID in a masked row',()=>{
    const items=[{observation:obs,latest_analysis:null}];
    const row=networkRows(items,true)[0];
    expect(row.protection).toEqual(observedRows(items)[0].protection);
    expect(JSON.stringify(row)).not.toContain(obs.bssid!);
  });
  it('shows the result to a common user without invoking experimental IPC',async()=>{
    const evidence=vi.fn();
    Object.defineProperty(window,'etd',{configurable:true,value:{uiNetworks:vi.fn().mockResolvedValue({items:[{observation:obs,latest_analysis:null}],total:1,limit:20,offset:0}),networkDetails:vi.fn().mockResolvedValue({observation:obs,analyses:[],matching_observations:[]}),experimental:{evidence}}});
    render(<NetworkPage refreshSeconds={120} maskBssid selectedId={null} onClearSelection={vi.fn()}/>);
    await screen.findByText('Proteção Wi-Fi identificada');
    expect(screen.queryByRole('button',{name:'Consultar evidências desta página'})).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Mais ações: Detalhes'}));fireEvent.click(screen.getByRole('button',{name:'Visualizar'}));
    const detail=await screen.findByRole('dialog',{name:'Detalhes da rede'});
    const summary=await within(detail).findByText('Avaliação de segurança Wi-Fi — detalhes',{selector:'summary'});
    const disclosure=summary.closest('details');
    expect(disclosure).not.toBeNull();
    fireEvent.click(summary);
    expect(disclosure?.open).toBe(true);
    const content=within(disclosure!);
    expect(content.getByRole('heading',{name:'Avaliação de segurança Wi-Fi'})).toBeTruthy();
    expect(content.getByText(/Isso não comprova legitimidade ou ausência de ataques/,{selector:'p'})).toBeTruthy();
    expect(evidence).not.toHaveBeenCalled();
  });
});
