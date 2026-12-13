import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WifiObservation } from '@etd/contracts';
import { R19ResearchPanel } from '../modules/model/R19ResearchPanel';
import { R19HistoryPanel } from '../modules/model/R19HistoryPanel';
import { getBundle, hasResearchBundle, replayR12, replayLocal } from '../shared/utils/r19Research';

const original=Object.getOwnPropertyDescriptor(window,'etd');
afterEach(()=>{cleanup();if(original)Object.defineProperty(window,'etd',original);else Reflect.deleteProperty(window,'etd');});
const obs=(i:number):WifiObservation=>({observation_id:`artificial-${i}`,scan_id:`scan-${i}`,captured_at_utc:new Date(1796460000000+30000*i).toISOString(),platform:'WINDOWS',collector_version:'fixture',interface_id:'fixture-monitor',ssid:'FIXTURE_ONLY',bssid:'02:00:00:00:00:01',signal_dbm:-60,channel:6,frequency_mhz:2437,security_protocol:'WPA2',authentication_type:'PSK',cipher:'CCMP',is_connected:false,raw_metadata:{},availability_flags:{},quality_flags:[],is_cached:false});
const rows=Array.from({length:6},(_,i)=>obs(i));
const details={observation:rows[5],matching_observations:rows.slice(0,5),analyses:[]};
const setWindow=(status:string)=>{
  const evidence=vi.fn().mockResolvedValue({items:rows.map(r=>({observation_id:r.observation_id,scan_id:r.scan_id,reference:{status,reference_id:'fixture-reference',reference_version:'1'},correlation:{quality:'COMPARABLE'},candidate:null,candidate_state:'NOT_ANALYZED'}))});
  const analyze=vi.fn();Object.defineProperty(window,'etd',{configurable:true,value:{experimental:{evidence,analyze}}});return {evidence,analyze};
};
describe.skipIf(hasResearchBundle())('Research bundle absent',()=>{
  it('does not return fabricated research results',()=>{
    expect(hasResearchBundle()).toBe(false);
    expect(()=>getBundle()).toThrow(/Pacote de pesquisa não incluído/);
    expect(()=>replayR12()).toThrow(/Pacote de pesquisa não incluído/);
    expect(()=>replayLocal(rows.map(r=>({time:Date.parse(r.captured_at_utc),rssi:-60})))).toThrow(/Pacote de pesquisa não incluído/);
  });
  it('displays unavailability instead of retrospective results',()=>{
    render(<R19ResearchPanel/>);
    expect(screen.getByText(/Pacote de pesquisa Random Forest não incluído.*não altera o parecer da rede/)).toBeTruthy();
    expect(screen.getByRole('heading',{name:'Avaliação indisponível'}).closest('.etd-empty-illustrated')).toBeTruthy();
    expect(screen.queryByRole('button',{name:'Reproduzir avaliação offline'})).toBeNull();
  });
  it('does not query historical evidence without the research bundle',()=>{
    const {evidence,analyze}=setWindow('MATCH');render(<R19HistoryPanel details={details}/>);
    expect(screen.getByText(/Pacote de pesquisa Random Forest não incluído.*não altera o parecer da rede/)).toBeTruthy();
    expect(screen.getByRole('heading',{name:'Avaliação indisponível'}).closest('.etd-empty-illustrated')).toBeTruthy();
    expect(screen.queryByRole('button',{name:'Reproduzir histórico autorizado'})).toBeNull();
    expect(evidence).not.toHaveBeenCalled();expect(analyze).not.toHaveBeenCalled();
  });
});
describe.skipIf(!hasResearchBundle())('R19 research only',()=>{
  it('recomputes and presents the real R12 retrospective endpoint',()=>{
    render(<R19ResearchPanel/>);fireEvent.click(screen.getByRole('button',{name:'Reproduzir avaliação offline'}));
    expect(screen.getByText(/Reprodução numérica confirmada/)).toBeTruthy();
    expect(screen.getByText('99,34% (754/759)')).toBeTruthy();
    expect(screen.getByText(/Períodos positivos sinalizados: 24\/24/)).toBeTruthy();
  });
  it('requires consent, read-only matching reference and never requests SVM',async()=>{
    const {evidence,analyze}=setWindow('NO_REFERENCE');render(<R19HistoryPanel details={details}/>);
    const b=screen.getByRole('button',{name:'Reproduzir histórico autorizado'}) as HTMLButtonElement;expect(b.disabled).toBe(true);expect(evidence).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('checkbox'));fireEvent.click(b);await screen.findByText(/Não avaliado\./);expect(evidence).toHaveBeenCalledTimes(1);expect(analyze).not.toHaveBeenCalled();
  });
  it('analyzes a fixed enrollment and never presents a legitimacy guarantee',async()=>{
    const {analyze}=setWindow('MATCH');render(<R19HistoryPanel details={details}/>);fireEvent.click(screen.getByRole('checkbox'));fireEvent.click(screen.getByRole('button',{name:'Reproduzir histórico autorizado'}));
    await screen.findByText(/Sem indício experimental de alteração de rádio\. A identidade permanece não comprovada\./);
    expect(screen.getByText(/6 registros comparáveis: 5 para referência, 1 posteriores/)).toBeTruthy();expect(analyze).not.toHaveBeenCalled();
  });
});
