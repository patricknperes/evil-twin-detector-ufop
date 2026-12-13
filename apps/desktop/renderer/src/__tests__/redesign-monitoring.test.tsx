import { installDialogTestShim } from './r21-dialog-setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ScanSession, WifiObservation, DetectionResult, AnalysisEvidence } from '@etd/contracts';
import type { ScannerState } from '../../../electron/preload';
import { ScanPage } from '../modules/scans/ScanPage';
import { NetworkPage } from '../modules/networks/NetworkPage';
import { HistoryPage } from '../modules/history/HistoryPage';
const scan:ScanSession={scan_id:'s1',platform:'WINDOWS',interface_id:'adapter-1',requested_at_utc:'2026-11-24T01:00:00Z',finished_at_utc:null,status:'RUNNING',source:'MANUAL',error_code:null,duration_ms:null};
const observation:WifiObservation={observation_id:'o1',scan_id:'s1',captured_at_utc:scan.requested_at_utc,platform:'WINDOWS',collector_version:'v23',interface_id:'adapter-1',ssid:'Lab',bssid:'00:11:22:33:44:55',signal_dbm:null,channel:161,frequency_mhz:5805,security_protocol:'WPA2',authentication_type:'PSK',cipher:'CCMP',is_connected:false,is_cached:null,raw_metadata:{bss_freshness_evidence:'BSS_HOST_TIMESTAMP_BEFORE_SCAN'},availability_flags:{},quality_flags:[]};
const analysis:DetectionResult={analysis_id:'a1',observation_id:'o1',reference_id:'r1',analyzed_at_utc:scan.requested_at_utc,origin:'LIVE_SCAN',status:'SUSPEITA',eligibility:'ELIGIBLE',anomaly_score:0,threshold:0.5,model_id:'ocsvm',model_version:'v1',artifact_sha256:'hash-demo',feature_values:{rssi:null},evidence_codes:['DEMO'],explanation:'Observação anômala.',processing_ms:0};
const evidence:AnalysisEvidence={analysis_id:'a1',evidence:[{code:'DEMO',title:'Descrição',detail:'Evidência observacional',kind:'OBSERVAVEL'}],explanation_scope:'OBSERVATIONAL_NOT_CAUSAL',feature_duration_ms:0,inference_duration_ms:null,processing_duration_ms:0};
const page=<T,>(items:T[],total=items.length)=>({items,total,limit:10,offset:0});
const scanner:ScannerState={platform:'WINDOWS',service_available:true,active_scan_id:'s1',active_interface_id:'adapter-1',collector_status:'READY',collector_reason_code:null,permissions_status:'GRANTED',permissions_reason_code:null,last_scan_id:'s1',periodic:{enabled:false,interface_id:null,interval_seconds:180}};
const adapter={interface_id:'adapter-1',description:'Adaptador',state:'CONNECTED',radio_enabled:true};
function bridge(value:Record<string,unknown>){Object.defineProperty(window,'etd',{configurable:true,value});}
afterEach(()=>{cleanup();vi.restoreAllMocks();});
installDialogTestShim();
describe('ETD monitoring redesign',()=>{
  it('groups both scan modes and shared collector conditions in one operational surface',async()=>{
    const startScan=vi.fn(),configurePeriodic=vi.fn();
    bridge({startScan,configurePeriodic,scannerStatus:vi.fn().mockResolvedValue({...scanner,active_scan_id:null,active_interface_id:null,permissions_status:'UNKNOWN',permissions_reason_code:'WINDOWS_LOCATION_PERMISSION_RUNTIME',periodic:{enabled:false,interface_id:null,interval_seconds:120}}),wifiInterfaces:vi.fn().mockResolvedValue([adapter]),uiScans:vi.fn().mockResolvedValue(page([])),uiNetworks:vi.fn().mockResolvedValue(page([]))});
    const view=render(<ScanPage administrative refreshSeconds={120} onOpenNetwork={vi.fn()} initialScanId={null}/>);
    await screen.findByText('Aguardando início');
    const panel=view.container.querySelector<HTMLElement>('.etd-scan-operation-panel')!;
    expect(view.container.querySelectorAll('.etd-scan-operation-panel')).toHaveLength(1);
    const manual=within(panel).getByRole('region',{name:'Varredura manual'});
    const periodic=within(panel).getByRole('region',{name:'Varredura periódica'});
    expect(within(manual).getByRole('button',{name:'Nova varredura'})).toBeTruthy();
    expect(within(periodic).getByRole('button',{name:'Configurar varredura automática'})).toBeTruthy();
    expect(within(periodic).getByText('120 s')).toBeTruthy();
    expect(within(periodic).getByText('Desativada')).toBeTruthy();
    const health=panel.querySelector<HTMLElement>('.etd-scan-operation-health')!;
    expect(within(health).getByText('Disponível').classList.contains('etd-tone-success')).toBe(true);
    expect(within(health).getByText('Não confirmado').classList.contains('etd-tone-neutral')).toBe(true);
    expect(screen.queryByText(/WINDOWS_LOCATION_PERMISSION_RUNTIME/)).toBeNull();
    fireEvent.click(within(health).getByRole('button',{name:'Informações do coletor'}));
    expect(screen.getByText(/WINDOWS_LOCATION_PERMISSION_RUNTIME/)).toBeTruthy();
    expect(startScan).not.toHaveBeenCalled();expect(configurePeriodic).not.toHaveBeenCalled();
  });
  it('does not expose technical reason codes in the public operational disclosure',async()=>{
    bridge({scannerStatus:vi.fn().mockResolvedValue({...scanner,active_scan_id:null,active_interface_id:null,collector_reason_code:'private-collector-code',permissions_status:'UNKNOWN',permissions_reason_code:'private-permission-code'}),wifiInterfaces:vi.fn().mockResolvedValue([adapter]),uiScans:vi.fn().mockResolvedValue(page([])),uiNetworks:vi.fn().mockResolvedValue(page([]))});
    render(<ScanPage refreshSeconds={120} onOpenNetwork={vi.fn()} initialScanId={null}/>);
    await screen.findByText('Aguardando início');
    fireEvent.click(screen.getByRole('button',{name:'Informações do coletor'}));
    expect(screen.getByText(/Permissões não confirmadas não equivalem/)).toBeTruthy();
    expect(screen.queryByText(/private-(collector|permission)-code/)).toBeNull();
    expect(document.body.innerHTML).not.toContain('private-collector-code');
    expect(document.body.innerHTML).not.toContain('private-permission-code');
  });
  it('preserves the cancel command and disables starting an active scan',async()=>{
    const cancelScan=vi.fn().mockResolvedValue({});const startScan=vi.fn();
    bridge({cancelScan,startScan,scannerStatus:vi.fn().mockResolvedValue(scanner),wifiInterfaces:vi.fn().mockResolvedValue([adapter]),uiScans:vi.fn().mockResolvedValue(page([scan])),uiNetworks:vi.fn().mockResolvedValue(page([]))});
    render(<ScanPage administrative={true} refreshSeconds={120} onOpenNetwork={vi.fn()} initialScanId={null}/>);
    fireEvent.click(screen.getByRole('button',{name:'Nova varredura'}));await screen.findByText('Adaptador (CONNECTED)');
    expect((screen.getByRole('button',{name:'Iniciar varredura'}) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button',{name:'Fechar diálogo'}));await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Cancelar varredura'}));});
    await waitFor(()=>expect(cancelScan).toHaveBeenCalledWith({scan_id:'s1'}));
    expect(startScan).not.toHaveBeenCalled();
  });
  it('submits periodic settings with the selected adapter and interval only after saving',async()=>{
    const configurePeriodic=vi.fn().mockResolvedValue({enabled:true,interface_id:'adapter-1',interval_seconds:240});
    bridge({configurePeriodic,scannerStatus:vi.fn().mockResolvedValue({...scanner,active_scan_id:null}),wifiInterfaces:vi.fn().mockResolvedValue([adapter]),uiScans:vi.fn().mockResolvedValue(page([])),uiNetworks:vi.fn().mockResolvedValue(page([]))});
    render(<ScanPage administrative={true} refreshSeconds={120} onOpenNetwork={vi.fn()} initialScanId={null}/>);
    const config=screen.getByRole('button',{name:'Configurar varredura automática'}) as HTMLButtonElement;await waitFor(()=>expect(config.disabled).toBe(false));fireEvent.click(config);fireEvent.click(screen.getByLabelText('Ativar'));
    fireEvent.change(screen.getByLabelText('Intervalo (segundos)',{exact:false}),{target:{value:'240'}});
    expect(configurePeriodic).not.toHaveBeenCalled();await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Salvar'}));});
    await waitFor(()=>expect(configurePeriodic).toHaveBeenCalledWith({enabled:true,interface_id:'adapter-1',interval_seconds:240}));
  });
  it('opens observations by scan id and forwards the observation id',async()=>{
    const uiNetworks=vi.fn().mockResolvedValue(page([{observation,latest_analysis:analysis}]));const open=vi.fn();
    bridge({scannerStatus:vi.fn().mockResolvedValue(scanner),wifiInterfaces:vi.fn().mockResolvedValue([adapter]),uiScans:vi.fn().mockResolvedValue(page([scan])),uiNetworks});
    render(<ScanPage administrative={true} refreshSeconds={120} onOpenNetwork={open} initialScanId={null}/>);
    fireEvent.click(await screen.findByRole('button',{name:'Mais ações: Ver observações'}));fireEvent.click(screen.getByRole('button',{name:'Visualizar'}));
    const table=await screen.findByRole('table',{name:'Observações da varredura selecionada'});
    expect(uiNetworks).toHaveBeenCalledWith({limit:10,offset:0,scan_id:'s1'});
    expect(screen.queryByRole('button',{name:'Identificador da varredura'})).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Sobre a avaliação'}));
    const identifier=screen.getByText('Identificador da varredura').closest('.etd-scan-info-id')!;
    expect(within(identifier as HTMLElement).getByText('s1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Fechar informações'}));
    fireEvent.click(within(table).getByRole('button',{name:'Mais ações: Detalhes'}));fireEvent.click(screen.getByRole('button',{name:'Visualizar'}));expect(open).toHaveBeenCalledWith('o1');
    await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Fechar'}));});expect(screen.queryByRole('table',{name:'Observações da varredura selecionada'})).toBeNull();
  });
  it('keeps server pagination and masks identifiers in both table and detail',async()=>{
    const uiNetworks=vi.fn().mockResolvedValue(page([{observation,latest_analysis:null}],41));const networkDetails=vi.fn().mockResolvedValue({observation,analyses:[analysis],matching_observations:[]});const clear=vi.fn();
    bridge({uiNetworks,networkDetails});
    const view=render(<NetworkPage administrative={true} refreshSeconds={120} maskBssid selectedId={null} onClearSelection={clear}/>);
    await screen.findByText('**:**:**:**:44:55');expect(view.container.innerHTML.includes(observation.bssid!)).toBe(false);
    fireEvent.click(screen.getByRole('button',{name:'Próxima'}));await waitFor(()=>expect(uiNetworks).toHaveBeenLastCalledWith({limit:10,offset:10}));
    fireEvent.click(await screen.findByRole('button',{name:'Mais ações: Detalhes'}));fireEvent.click(screen.getByRole('button',{name:'Visualizar'}));await within(screen.getByRole('dialog',{name:'Detalhes da rede'})).findByText('**:**:**:**:44:55');
    expect(networkDetails).toHaveBeenCalledWith({observation_id:'o1'});expect(view.container.innerHTML.includes(observation.bssid!)).toBe(false);
    expect(screen.getByText(/possível cache\./)).toBeTruthy();expect(screen.getByText('Anomalia estatística não confirma a existência de um Evil Twin.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Voltar à lista'}));expect(clear).toHaveBeenCalled();
  });
  it('preserves detailed analysis evidence and opens the associated observation',async()=>{
    const open=vi.fn();const analysisDetails=vi.fn().mockResolvedValue(analysis);const analysisEvidence=vi.fn().mockResolvedValue(evidence);
    bridge({uiAnalyses:vi.fn().mockResolvedValue(page([analysis])),analysisDetails,analysisEvidence});
    render(<HistoryPage administrative={true} refreshSeconds={120} openNetwork={open} openScan={vi.fn()}/>);
    fireEvent.click(await screen.findByRole('button',{name:'Mais ações: Detalhes'}));fireEvent.click(screen.getByRole('button',{name:'Visualizar'}));await screen.findByText('Descrição: Evidência observacional');
    expect(analysisDetails).toHaveBeenCalledWith({analysis_id:'a1'});expect(analysisEvidence).toHaveBeenCalledWith({analysis_id:'a1'});
    expect(screen.getByText('Uma anomalia não confirma um ataque Evil Twin.')).toBeTruthy();fireEvent.click(screen.getByRole('button',{name:'Ver rede associada'}));expect(open).toHaveBeenCalledWith('o1');
    fireEvent.click(screen.getByRole('button',{name:'Voltar ao histórico'}));await screen.findByRole('table',{name:'Análises registradas'});
  });
  it('preserves the scan status filter and server offset',async()=>{
    const uiScans=vi.fn().mockResolvedValue(page([scan],41));
    bridge({scannerStatus:vi.fn().mockResolvedValue(scanner),wifiInterfaces:vi.fn().mockResolvedValue([adapter]),uiScans,uiNetworks:vi.fn().mockResolvedValue(page([]))});
    render(<ScanPage administrative={true} refreshSeconds={120} onOpenNetwork={vi.fn()} initialScanId={null}/>);
    await screen.findByRole('table',{name:'Registro das varreduras'});fireEvent.click(screen.getByRole('button',{name:'Filtrar'}));fireEvent.change(screen.getByLabelText('Estado'),{target:{value:'FAILED'}});
    fireEvent.click(screen.getByRole('button',{name:'Ver resultados'}));await waitFor(()=>expect(uiScans).toHaveBeenLastCalledWith({limit:10,offset:0,status:'FAILED'}));
    await screen.findByRole('table',{name:'Registro das varreduras'});fireEvent.click(screen.getByRole('button',{name:'Próxima'}));await waitFor(()=>expect(uiScans).toHaveBeenLastCalledWith({limit:10,offset:10,status:'FAILED'}));
  });
  it('preserves UTC filters and clears them when switching history type',async()=>{
    const uiAnalyses=vi.fn().mockResolvedValue(page([]));const uiScans=vi.fn().mockResolvedValue(page([scan]));const openScan=vi.fn();
    bridge({uiAnalyses,uiScans});render(<HistoryPage administrative={true} refreshSeconds={120} openNetwork={vi.fn()} openScan={openScan}/>);
    await screen.findByText('Nenhum registro para os filtros.');fireEvent.click(screen.getByRole('button',{name:'Filtrar'}));fireEvent.change(screen.getByLabelText('SSID ou BSSID'),{target:{value:'Lab'}});
    fireEvent.change(screen.getByLabelText('Desde (UTC)'),{target:{value:'2026-11-24'}});fireEvent.change(screen.getByLabelText('Estado'),{target:{value:'SUSPEITA'}});
    fireEvent.click(screen.getByRole('button',{name:'Ver resultados'}));await waitFor(()=>expect(uiAnalyses).toHaveBeenLastCalledWith({limit:10,offset:0,status:'SUSPEITA',date_from:'2026-11-24',query:'Lab'}));
    fireEvent.click(screen.getByRole('button',{name:/^Varreduras$/}));await waitFor(()=>expect(uiScans).toHaveBeenLastCalledWith({limit:10,offset:0}));
    fireEvent.click(screen.getByRole('button',{name:'Filtrar'}));expect(screen.queryByLabelText('SSID ou BSSID')).toBeNull();fireEvent.click(screen.getByRole('button',{name:'Fechar diálogo'}));fireEvent.click(await screen.findByRole('button',{name:'Mais ações: Ver observações'}));fireEvent.click(screen.getByRole('button',{name:'Visualizar'}));expect(openScan).toHaveBeenCalledWith('s1');
  });
  it('does not present query errors as empty results',async()=>{
    bridge({uiNetworks:vi.fn().mockRejectedValue(new Error('STORAGE_ERROR'))});render(<NetworkPage administrative={true} refreshSeconds={120} maskBssid selectedId={null} onClearSelection={vi.fn()}/>);
    await screen.findByRole('alert');expect(screen.queryByText('Nenhuma observação corresponde aos filtros.')).toBeNull();
  });
});
