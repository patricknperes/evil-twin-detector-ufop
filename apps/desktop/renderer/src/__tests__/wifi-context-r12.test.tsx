import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { peerContext, historicalContext, type ContextObservation } from '../shared/utils/wifiContext';
import { assessWifiProtection } from '../shared/utils/wifiProtection';
import { WifiProtectionCell } from '../ui/components/StateTag/WifiProtectionTag';
const base:ContextObservation={observation_id:'a',scan_id:'scan-a',interface_id:'adapter',ssid:'Fixture',bssid:'00:11:22:33:44:55',captured_at_utc:'2026-12-05T12:00:00Z',quality_flags:[],is_cached:false,security_protocol:'WPA2',authentication_type:'PSK',cipher:'CCMP'};
const other=(overrides:Partial<ContextObservation>={}):ContextObservation=>({...base,observation_id:'b',bssid:'00:11:22:33:44:56',...overrides});
const previous=(overrides:Partial<ContextObservation>={}):ContextObservation=>other({bssid:base.bssid,scan_id:'scan-before',captured_at_utc:'2026-12-05T11:00:00Z',...overrides});
afterEach(cleanup);
describe('R12.09 contextual evidence (artificial fixtures)',()=>{
  it('counts distinct BSSIDs, not observations; same settings are not an attack',()=>{
    expect(peerContext(base,[base,other(),other({observation_id:'c'})])).toEqual({otherBssids:1,differentConfiguration:false});
  });
  it('separates positive protection from security differences across peers',()=>{
    const context=peerContext(base,[base,other({security_protocol:'OPEN',authentication_type:'OPEN',cipher:'NONE'})]);
    expect(context).toEqual({otherBssids:1,differentConfiguration:true});
    render(<WifiProtectionCell assessment={assessWifiProtection(base)} context={context} evidenceCodes={[]} administrative={false}/>);
    expect(screen.getByText('Proteção Wi-Fi identificada')).toBeTruthy();
    expect(screen.getByText('Mesmo nome: configurações distintas')).toBeTruthy();
    expect(screen.getByText('Identidade não verificada pela configuração')).toBeTruthy();
  });
  it.each([{scan_id:'different'},{interface_id:'different'},{ssid:'fixture'},{is_cached:true},{is_cached:null},{quality_flags:['bad']},{bssid:base.bssid},{bssid:'ff:ff:ff:ff:ff:ff'},{bssid:null}])('ignores noncomparable peer %j',overrides=>{
    expect(peerContext(base,[other(overrides)])).toEqual({otherBssids:0,differentConfiguration:false});
  });
  it('does not treat missing configuration as a difference',()=>{
    expect(peerContext(base,[other({cipher:null})])).toEqual({otherBssids:1,differentConfiguration:false});
  });
  it('ignores cipher order and normalizes GCMP alias',()=>{
    expect(peerContext({...base,cipher:'GCMP+CCMP'},[other({cipher:'CCMP+GCMP-128'})]).differentConfiguration).toBe(false);
  });
  it('uses earlier comparable records only and ignores newer or wrong adapter',()=>{
    const history=[previous({security_protocol:'OPEN',authentication_type:'OPEN',cipher:'NONE'}),previous({observation_id:'future',captured_at_utc:'2026-12-06T12:00:00Z'}),previous({observation_id:'wrong-adapter',interface_id:'other'})];
    expect(historicalContext(base,history)).toEqual({previousAt:'2026-12-05T11:00:00Z',changed:['Protocolo','Autenticação','Cifra']});
    expect(historicalContext(base,history.slice(1))).toBeNull();
  });
  it('does not compare unknown freshness or incomplete historical configuration',()=>{
    expect(historicalContext({...base,is_cached:null},[previous()])).toBeNull();
    expect(historicalContext(base,[previous({cipher:null})])).toBeNull();
  });
  it('records no difference only for comparable fields, not a verdict',()=>{
    expect(historicalContext(base,[previous()])?.changed).toEqual([]);
  });
});
