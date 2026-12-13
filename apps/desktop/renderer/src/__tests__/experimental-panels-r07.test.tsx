import { installDialogTestShim } from './r21-dialog-setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { WifiObservation } from '@etd/contracts';
import { ExperimentalModelPanel, ExperimentalScanPanel } from '../modules/model/ExperimentalPanels';
import { ModelPage } from '../modules/model/ModelPage';

const base = {mode:'EXPLORATORY', scientific_approved:false, production_approved:false};
const model = {...base, version:'0.1.0', feature_profile:'radio_frequency_v1',
  features:['rssi_dbm','channel','frequency_mhz'], thresholds:{one_class_svm:1.0,isolation_forest:0.2}};
const loaded = {...model, available:true, reason_code:null};
const unloaded = {...base, available:false, reason_code:'EXPERIMENTAL_MODEL_NOT_LOADED'};
const scanId = '22222222-2222-4222-8222-222222222222';
const observation: WifiObservation = {
  observation_id:'11111111-1111-4111-8111-111111111111', scan_id:scanId,
  captured_at_utc:'2026-12-01T22:00:00Z', platform:'WINDOWS', collector_version:'fixture', interface_id:'fixture',
  ssid:'Rede autorizada', bssid:'02:00:00:00:00:01', signal_dbm:-52, channel:56, frequency_mhz:5280,
  security_protocol:'WPA2', authentication_type:'PSK', cipher:'CCMP', is_connected:false,
  raw_metadata:{}, availability_flags:{}, quality_flags:[], is_cached:false,
};
const analysis = {...model, observation_id:observation.observation_id, scan_id:scanId, eligibility:'ELIGIBLE', missing_reasons:{}, results:{
  one_class_svm:{score:1.1, threshold:1.0, state:'ANOMALY_INDICATION'},
  isolation_forest:{score:0.2, threshold:0.2, state:'NO_ALERT'},
}};
function bridge(experimental: Record<string,unknown>, extra:Record<string,unknown>={}) {
  Object.defineProperty(window,'etd',{configurable:true,value:{experimental,...extra}});
}
installDialogTestShim();
afterEach(()=>{cleanup();vi.restoreAllMocks();});

describe('R07 experimental panels',()=>{
  it('loads and unloads explicitly and shows the frozen thresholds',async()=>{
    const load=vi.fn().mockResolvedValue(loaded), unload=vi.fn().mockResolvedValue(unloaded);
    bridge({status:vi.fn().mockResolvedValue(unloaded),load,unload});
    render(<ExperimentalModelPanel/>);
    await screen.findByText('Modelo experimental não carregado');
    fireEvent.click(screen.getByRole('button',{name:'Carregar modelo experimental'}));
    await screen.findByText('Modelo experimental carregado');
    expect(load).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button',{name:'Detalhes do modelo'}));
    const detail=within(screen.getByRole('dialog',{name:'Identificação e características do modelo'}));
    expect(detail.getByText('0.2',{exact:true})).toBeTruthy();
    fireEvent.click(detail.getByRole('button',{name:/^Fechar$/}));
    fireEvent.click(screen.getByRole('button',{name:'Descarregar modelo experimental'}));
    await screen.findByText('Modelo experimental não carregado');
    expect(unload).toHaveBeenCalledTimes(1);
  });
  it('does not query experimental state on the model page without administrative access',async()=>{
    const status=vi.fn().mockResolvedValue(loaded);
    bridge({status},{modelState:vi.fn().mockResolvedValue({available:false,reason_code:'MODEL_NOT_ACTIVATED',model_id:null,model_version:null,feature_schema_version:null,artifact_sha256:null,threshold:null}),referenceHistory:vi.fn().mockResolvedValue([])});
    render(<ModelPage refreshSeconds={120} maskBssid administrative={false}/>);
    fireEvent.click(await screen.findByRole('button',{name:'Identificação e integridade'}));
    const detail=within(screen.getByRole('dialog',{name:'Identificação e integridade do artefato'}));
    expect(detail.getByText('MODEL_NOT_ACTIVATED')).toBeTruthy();
    fireEvent.click(detail.getByRole('button',{name:/^Fechar$/}));
    expect(status).not.toHaveBeenCalled();
    expect(screen.queryByText('Modelo experimental local')).toBeNull();
  });
  it('scores an explicitly selected observation and preserves the experimental distinction',async()=>{
    const analyze=vi.fn().mockResolvedValue(analysis);
    bridge({status:vi.fn().mockResolvedValue(loaded),analyze});
    render(<ExperimentalScanPanel scanId={scanId} observations={[observation]} maskBssid disabled={false}/>);
    fireEvent.change(screen.getByLabelText('Observação para teste experimental'),{target:{value:observation.observation_id}});
    fireEvent.click(screen.getByRole('button',{name:'Analisar observação experimental'}));
    await screen.findByText(/Indício de anomalia$/);
    expect(analyze).toHaveBeenCalledWith({observation_id:observation.observation_id});
    expect(screen.getByText(/0.20000000 \/ 0.20000000 — Sem alerta/)).toBeTruthy();
    // The full scientific disclaimer is opened by the contextual icon.
    expect(screen.queryByText(/não integram o histórico ou os alertas oficiais/)).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Uso experimental administrativo'}));
    expect(await screen.findByText(/não integram o histórico ou os alertas oficiais/)).toBeTruthy();
    expect(analyze).toHaveBeenCalledTimes(1);
  });
  it('does not score ineligible observations',async()=>{
    bridge({status:vi.fn().mockResolvedValue(loaded),analyze:vi.fn().mockResolvedValue({...analysis,eligibility:'INSUFFICIENT_CONTEXT',missing_reasons:{freshness:'CACHED_OBSERVATION'},results:{}})});
    render(<ExperimentalScanPanel scanId={scanId} observations={[observation]} maskBssid disabled={false}/>);
    fireEvent.change(screen.getByLabelText('Observação para teste experimental'),{target:{value:observation.observation_id}});
    fireEvent.click(screen.getByRole('button',{name:'Analisar observação experimental'}));
    await screen.findByText(/INSUFFICIENT_CONTEXT: CACHED_OBSERVATION/);
    expect(screen.queryByText(/Indício de anomalia$/)).toBeNull();
  });
  it('blocks scoring before load and excludes observations from other scans',async()=>{
    const analyze=vi.fn();
    bridge({status:vi.fn().mockResolvedValue(unloaded),analyze});
    render(<ExperimentalScanPanel scanId={scanId} observations={[observation,{...observation,observation_id:'33333333-3333-4333-8333-333333333333',scan_id:'44444444-4444-4444-8444-444444444444',ssid:'Outro scan'}]} maskBssid disabled={false}/>);
    expect(screen.queryByText(/Outro scan/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Observação para teste experimental'),{target:{value:observation.observation_id}});
    fireEvent.click(screen.getByRole('button',{name:'Analisar observação experimental'}));
    await screen.findByText('Carregue o modelo experimental na página Modelos.');
    await waitFor(()=>expect(analyze).not.toHaveBeenCalled());
  });
});

describe('R08 automatic and batch controls',()=>{
  it('requires an explicit click to activate automatic scoring',async()=>{
    const setAuto=vi.fn().mockResolvedValue({enabled:true});
    bridge({status:vi.fn().mockResolvedValue(loaded),autoStatus:vi.fn().mockResolvedValue({enabled:false}),setAuto});
    render(<ExperimentalModelPanel/>);
    const button=await screen.findByRole('button',{name:'Ativar análise automática'});
    expect(setAuto).not.toHaveBeenCalled();
    fireEvent.click(button);
    await screen.findByRole('button',{name:'Desativar análise automática'});
    expect(setAuto).toHaveBeenCalledWith({enabled:true});
  });
  it('requests a complete authorized batch by scan id, not only visible rows',async()=>{
    const batch=vi.fn().mockResolvedValue({processed:6,skipped_unauthorized:2});
    const analyzed=vi.fn();
    bridge({batch});
    render(<ExperimentalScanPanel scanId={scanId} observations={[observation]} maskBssid disabled={false} onAnalyzed={analyzed}/>);
    fireEvent.click(screen.getByRole('button',{name:'Analisar varredura completa (APs autorizados)'}));
    await screen.findByText(/Não autorizadas ignoradas: 2/);
    expect(batch).toHaveBeenCalledWith({scan_id:scanId});
    expect(analyzed).toHaveBeenCalledTimes(1);
  });
});
