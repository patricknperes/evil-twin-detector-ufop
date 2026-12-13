import { installDialogTestShim } from './r21-dialog-setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AlertEvent, DetectionResult, WifiObservation } from '@etd/contracts';
import { DashboardPage } from '../modules/dashboard/DashboardPage';
import { HistoryPage } from '../modules/history/HistoryPage';
import { NetworkPage } from '../modules/networks/NetworkPage';
import { ScanPage } from '../modules/scans/ScanPage';
import { SettingsPage } from '../modules/settings/SettingsPage';
import { AlertList } from '../modules/observability/alerts/AlertList';
const date='2026-11-24T12:00:00Z';
const empty={items:[],total:0,limit:20,offset:0};
const page=<T,>(items:T[])=>({...empty,items,total:items.length});
const observation: WifiObservation={observation_id:'obs-1',scan_id:'scan-1',captured_at_utc:date,platform:'WINDOWS',collector_version:'private-collector',interface_id:'private-interface',ssid:'Rede de teste',bssid:'00:11:22:33:44:55',signal_dbm:-55,channel:6,frequency_mhz:2437,security_protocol:'WPA2',authentication_type:'PSK',cipher:'CCMP',is_connected:false,is_cached:null,raw_metadata:{},availability_flags:{},quality_flags:[]};
const analysis: DetectionResult={analysis_id:'analysis-1',observation_id:'obs-1',reference_id:'private-reference',analyzed_at_utc:date,origin:'LIVE_SCAN',status:'SUSPEITA',eligibility:'ELIGIBLE',anomaly_score:1.5,threshold:0.5,model_id:'private-model',model_version:'private-version',artifact_sha256:'private-hash',feature_values:{rssi:1},evidence_codes:['BSSID_NOT_IN_APPROVED_REFERENCE'],explanation:'private-explanation',processing_ms:2};
const alert: AlertEvent={alert_id:'alert-1',analysis_id:analysis.analysis_id,observation_id:analysis.observation_id,reference_id:'private-reference',created_at_utc:date,acknowledged_at_utc:null,state:'NEW',model_version:'private-version',message:'private-message',evidence:[{code:'BSSID_NOT_IN_APPROVED_REFERENCE',title:'private-title',detail:'private-detail',kind:'OBSERVAVEL'}]};
const original=Object.getOwnPropertyDescriptor(window,'etd');
function bridge(value:unknown){Object.defineProperty(window,'etd',{configurable:true,value});}
afterEach(()=>{cleanup();if(original)Object.defineProperty(window,'etd',original);else Reflect.deleteProperty(window,'etd');});
installDialogTestShim();
describe('F02 public product',()=>{
  it('uses only operational model availability, and navigation does not start a scan',async()=>{
    const modelState=vi.fn(),startScan=vi.fn(),openScan=vi.fn();
    bridge({modelState,startScan,runtimeStatus:vi.fn().mockResolvedValue({model_available:false}),dashboard:vi.fn().mockResolvedValue({scans_total:0,observations_total:0,suspicion_total:0}),scannerStatus:vi.fn().mockResolvedValue({collector_status:'READY',active_scan_id:null,periodic:{enabled:false}}),uiScans:vi.fn().mockResolvedValue(empty)});
    render(<DashboardPage refreshSeconds={120} openScan={openScan} openHistory={vi.fn()} openModel={vi.fn()}/>);
    const info=await screen.findByRole('button',{name:'Limitações da avaliação'});
    const modelStateRow=screen.getByText('Modelo oficial',{exact:true}).parentElement!;
    expect(within(modelStateRow).getByText('Indisponível',{exact:true})).toBeTruthy();
    const rulesStateRow=screen.getByText('Avaliação por regras',{exact:true}).parentElement!;
    expect(within(rulesStateRow).getByText('Disponível',{exact:true})).toBeTruthy();
    expect(info.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText(/A avaliação por regras da configuração Wi-Fi está disponível/)).toBeNull();
    fireEvent.mouseEnter(info);
    const preview=screen.getByRole('tooltip');
    expect(preview.textContent).toContain('A avaliação por regras da configuração Wi-Fi está disponível');
    expect(preview.textContent).toContain('O modelo oficial não está ativo.');
    expect(preview.textContent).toContain('A criptografia não garante a segurança da rede.');
    expect(preview.textContent).toContain('Os resultados não confirmam ataques nem garantem a segurança da rede.');
    expect(preview.textContent).not.toContain('Monitoramento experimental ativo');
    fireEvent.mouseLeave(info);
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.click(info);
    const explanation=await screen.findByText(/A avaliação por regras da configuração Wi-Fi está disponível/);
    expect(explanation.textContent).toContain('O modelo oficial não está ativo.');
    expect(explanation.textContent).toContain('A criptografia não garante a segurança da rede.');
    expect(info.getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(screen.getByRole('button',{name:'Fechar informações'}),{key:'Escape'});
    expect(screen.queryByText(/A avaliação por regras da configuração Wi-Fi está disponível/)).toBeNull();
    expect(info.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(info);
    expect(screen.queryByText('Ver modelo')).toBeNull();expect(screen.queryByText('Distribuição das análises')).toBeNull();expect(modelState).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'Ir para varreduras'}));expect(openScan).toHaveBeenCalledOnce();expect(startScan).not.toHaveBeenCalled();
  });
  it('keeps scan actions functional without exposing technical collector codes',async()=>{
    const startScan=vi.fn().mockResolvedValue({scan_id:'scan-1'});
    bridge({startScan,scannerStatus:vi.fn().mockResolvedValue({collector_status:'READY',collector_reason_code:'private-code',permissions_status:'GRANTED',active_scan_id:null,periodic:{enabled:false,interval_seconds:180}}),wifiInterfaces:vi.fn().mockResolvedValue([{interface_id:'adapter',description:'Adaptador de teste',state:'CONNECTED'}]),uiScans:vi.fn().mockResolvedValue(empty),uiNetworks:vi.fn().mockResolvedValue(empty)});
    render(<ScanPage refreshSeconds={120} initialScanId={null} onOpenNetwork={vi.fn()}/>);
    fireEvent.click(screen.getByRole('button',{name:'Nova varredura'}));await screen.findByText('Adaptador de teste');expect(screen.queryByText(/private-code/)).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Iniciar varredura'}));await waitFor(()=>expect(startScan).toHaveBeenCalledWith({interface_id:'adapter'}));
  });
  it('shows network details and masked identifier without scientific fields',async()=>{
    bridge({uiNetworks:vi.fn().mockResolvedValue(page([{observation,latest_analysis:analysis}])),networkDetails:vi.fn().mockResolvedValue({observation,analyses:[analysis],matching_observations:[]})});
    const view=render(<NetworkPage maskBssid refreshSeconds={120} selectedId={null} onClearSelection={vi.fn()}/>);
    fireEvent.click(await screen.findByRole('button',{name:'Mais ações: Detalhes'}));
    fireEvent.click(screen.getByRole('button',{name:'Visualizar'}));
    const dialog=screen.getByRole('dialog',{name:'Detalhes da rede'});
    const details=within(dialog);
    expect(await details.findByRole('heading',{name:/^Rede de teste$/})).toBeTruthy();
    // The SSID is also intentionally available in the technical disclosure.
    fireEvent.click(details.getByText('Dados da varredura e características técnicas',{exact:true}));
    expect(details.getByText('**:**:**:**:44:55')).toBeTruthy();
    expect(details.getByText('Forte')).toBeTruthy();
    expect(dialog.textContent).not.toContain(observation.bssid);
    fireEvent.click(details.getByText('Registros da análise oficial',{exact:true}));
    expect(view.container.textContent).not.toContain('private-');
    expect(dialog.textContent).not.toContain('private-');
    expect(screen.queryByText('Escore / limiar')).toBeNull();
    expect(details.getByText(/Foi observado um ponto de acesso diferente/)).toBeTruthy();
  });
  it('does not request technical evidence or display the score in personal history',async()=>{
    const analysisEvidence=vi.fn();bridge({uiAnalyses:vi.fn().mockResolvedValue(page([analysis])),analysisDetails:vi.fn().mockResolvedValue(analysis),analysisEvidence});
    const view=render(<HistoryPage refreshSeconds={120} openNetwork={vi.fn()} openScan={vi.fn()}/>);
    fireEvent.click(await screen.findByRole('button',{name:'Mais ações: Detalhes'}));fireEvent.click(screen.getByRole('button',{name:'Visualizar'}));await screen.findByText(/Foram observadas alterações/);
    expect(analysisEvidence).not.toHaveBeenCalled();expect(view.container.textContent).not.toContain('private-');expect(screen.queryByText('Escore')).toBeNull();
  });
  it('provides alert guidance and retains real transitions and exact navigation',()=>{
    const handle=vi.fn(),open=vi.fn();const view=render(<AlertList items={[alert]} busy={false} onHandle={handle} onOpenNetwork={open}/>);
    fireEvent.click(screen.getByRole('button',{name:'Entender alerta'}));expect(screen.getByText(/Confirme o nome da rede/)).toBeTruthy();
    expect(view.container.textContent).not.toContain('private-');fireEvent.click(screen.getByRole('button',{name:'Ver rede'}));expect(open).toHaveBeenCalledWith('obs-1');
    fireEvent.click(screen.getByRole('button',{name:'Marcar como lido'}));expect(handle).toHaveBeenCalledWith(alert,'ACKNOWLEDGED');
  });
  it('keeps preferences and enables explicit personal cleanup after F05 protection',async()=>{
    const purgeHistory=vi.fn(),savePreferences=vi.fn().mockImplementation(async p=>p);bridge({purgeHistory,savePreferences,getPreferences:vi.fn().mockResolvedValue({refresh_seconds:10,mask_bssid:true,manual_retention_days:90})});
    render(<SettingsPage refreshSeconds={120} onPreferencesSaved={vi.fn()}/>);const field=screen.getByLabelText(/Atualização da interface/);
    await waitFor(()=>expect((field as HTMLInputElement).disabled).toBe(false));fireEvent.change(field,{target:{value:'15'}});fireEvent.click(screen.getByRole('button',{name:'Salvar preferências'}));
    await waitFor(()=>expect(savePreferences).toHaveBeenCalledWith({refresh_seconds:15,mask_bssid:true,manual_retention_days:90}));expect(screen.queryByRole('button',{name:'Excluir registros antigos'})).toBeNull();expect(purgeHistory).not.toHaveBeenCalled();
  });
});
