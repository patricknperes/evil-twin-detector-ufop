import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { WorkspaceContext } from '../ui/design-system/workspace';
import { CandidatePageSession } from '../modules/model/CandidatePageSession';
import { installDialogTestShim } from './r21-dialog-setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExperimentalEvidencePage, ExperimentalEvidenceRequest, type ExperimentalEvidenceRow } from '../../../electron/experimental-ipc';
import { localAdminCapability } from '../../../electron/permissions';
import { EvidenceCell, ObservationEvidenceTable } from '../modules/model/ObservationEvidenceTable';
import { StateTag } from '../ui/components/StateTag/StateTag';
const observation_id='11111111-1111-4111-8111-111111111111';
const scan_id='22222222-2222-4222-8222-222222222222';
const other_id='33333333-3333-4333-8333-333333333333';
const now='2026-12-05T12:00:00Z';
const threshold=3.4316514739359705;
const base={observation_id,scan_id};
const result=ExperimentalEvidencePage.parse({items:[{...base,
  candidate:{analyzed_at_utc:now,analysis:{...base,version:'0.2.0-candidate',mode:'EXPLORATORY',scientific_approved:false,
    production_approved:false,feature_profile:'radio_frequency_v1',features:['rssi_dbm','channel','frequency_mhz'],
    thresholds:{one_class_svm:threshold},missing_reasons:{},eligibility:'ELIGIBLE',
    results:{one_class_svm:{score:-0.11,threshold,state:'NO_ALERT'}}}},
  reference:{...base,compared_at_utc:now,reference_id:other_id,reference_version:'fixture',reference_approved_at_utc:now,
    status:'DIFFERENT',reasons:['BSSID_NOT_IN_APPROVED_REFERENCE']}}]});
const row=result.items[0];
const props={observations:[base],rows:[{id:observation_id}],columns:[],label:'Teste'};
const original=Object.getOwnPropertyDescriptor(window,'etd');
function bridge(evidence:unknown){Object.defineProperty(window,'etd',{configurable:true,value:{experimental:{evidence}}});}
afterEach(()=>{cleanup();if(original)Object.defineProperty(window,'etd',original);else Reflect.deleteProperty(window,'etd');});
installDialogTestShim();
describe('R12 evidence projection',()=>{
  it('preserves divergent reference and no-indication SVM as separate outcomes',()=>{
    render(<EvidenceCell row={row}/>);
    expect(screen.getByText('Referência: Divergência cadastral')).toBeTruthy();
    expect(screen.getByText('SVM: Sem indício experimental')).toBeTruthy();
  });
  it('never calls unscored data normal and displays explicit incomplete context',()=>{
    const empty:ExperimentalEvidenceRow={...base,candidate:null,reference:null};
    const {rerender}=render(<EvidenceCell row={empty}/>);
    expect(screen.getByText('SVM: Sem resultado registrado')).toBeTruthy();
    expect(screen.getByText('Referência: Comparação não realizada')).toBeTruthy();
    const incomplete=ExperimentalEvidencePage.parse({items:[{...row,candidate:{...row.candidate,
      analysis:{...row.candidate!.analysis,eligibility:'INSUFFICIENT_CONTEXT',results:{}}}}]}).items[0];
    rerender(<EvidenceCell row={incomplete}/>);
    expect(screen.getByText('SVM: Contexto insuficiente')).toBeTruthy();
  });
  it('only queries explicitly, hides results when the page or role changes',async()=>{
    const evidence=vi.fn().mockResolvedValue(result);bridge(evidence);
    const {rerender}=render(<ObservationEvidenceTable {...props} administrative/>);
    expect(evidence).not.toHaveBeenCalled();
    await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Consultar evidências desta página'}));});
    expect(evidence).toHaveBeenCalledWith({observation_ids:[observation_id]});
    expect(screen.getByText('SVM: Sem indício experimental')).toBeTruthy();
    rerender(<ObservationEvidenceTable {...props} administrative observations={[{observation_id:other_id,scan_id}]} rows={[{id:other_id}]}/>);
    expect(screen.queryByText('SVM: Sem indício experimental')).toBeNull();
    rerender(<ObservationEvidenceTable {...props} administrative={false}/>);
    expect(screen.queryByText('Evidências locais')).toBeNull();
    expect(screen.queryByRole('button',{name:'Consultar evidências desta página'})).toBeNull();
    expect(evidence).toHaveBeenCalledTimes(1);
  });
  it('keeps the experimental warning beside the scientific research action without starting a query',()=>{
    const evidence=vi.fn();bridge(evidence);
    const {rerender}=render(<WorkspaceContext.Provider value={{route:'networks',setDetail:vi.fn()}}><ObservationEvidenceTable {...props} administrative/></WorkspaceContext.Provider>);
    const research=screen.getByRole('button',{name:'Pesquisa científica'});
    const warning=screen.getByRole('button',{name:'Aviso experimental'});
    expect(research.nextElementSibling?.contains(warning)).toBe(true);
    fireEvent.click(warning);
    const notice=screen.getByLabelText('Mensagens recentes');
    expect(within(notice).getByText('A ausência de indícios não garante segurança. Uma divergência não confirma ataque. Os resultados experimentais não alteram o histórico nem os alertas oficiais.')).toBeTruthy();
    expect(screen.queryByRole('dialog',{name:'Avisos e informações'})).toBeNull();
    fireEvent.click(research);
    const dialog=screen.getByRole('dialog',{name:'Pesquisa científica'});
    expect(within(dialog).getByRole('button',{name:'Consultar evidências desta página'})).toBeTruthy();
    expect(within(dialog).queryByRole('button',{name:'Aviso experimental'})).toBeNull();
    const information=within(dialog).getByRole('button',{name:'Informações da pesquisa científica'});
    expect(information.closest('.etd-dialog-footer')).toBeTruthy();
    fireEvent.click(information);
    expect(within(dialog).getByText('Ferramentas experimentais restritas à sessão administrativa.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button',{name:'Fechar informações'}));
    expect(evidence).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button',{name:/^Fechar$/}));
    rerender(<WorkspaceContext.Provider value={{route:'networks',setDetail:vi.fn()}}><ObservationEvidenceTable {...props} administrative={false}/></WorkspaceContext.Provider>);
    expect(screen.queryByRole('button',{name:'Pesquisa científica'})).toBeNull();
    expect(screen.queryByRole('button',{name:'Aviso experimental'})).toBeNull();
  });
  it('places help and subtitle in the automatic analysis heading',async()=>{
    const evidence=vi.fn().mockResolvedValue(result);
    Object.defineProperty(window,'etd',{configurable:true,value:{experimental:{evidence,evaluatePage:vi.fn(),status:vi.fn(),analyze:vi.fn()}}});
    render(<CandidatePageSession><ObservationEvidenceTable {...props} administrative automatic allowInference renderSummary={()=>null}/></CandidatePageSession>);
    const header=screen.getByRole('heading',{name:'Análise automática'}).closest('header')!;
    expect(within(header).getByRole('button',{name:'Como as evidências são consultadas'})).toBeTruthy();
    expect(header.querySelector('.etd-section-subtitle')?.textContent).toBe('Analisar automaticamente os APs autorizados nesta sessão administrativa.');
    expect(screen.getAllByRole('button',{name:'Como as evidências são consultadas'})).toHaveLength(1);
    await act(async()=>{});
  });
  it('rejects a mismatched scan and does not display an old result after an error',async()=>{
    const evidence=vi.fn().mockResolvedValueOnce(result).mockResolvedValueOnce({items:[{...row,scan_id:other_id}]});bridge(evidence);
    render(<ObservationEvidenceTable {...props} administrative/>);
    await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Consultar evidências desta página'}));});
    expect(screen.getByText('SVM: Sem indício experimental')).toBeTruthy();
    await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Consultar evidências desta página'}));});
    expect(screen.queryByText('SVM: Sem indício experimental')).toBeNull();
    expect(screen.getByText(/Não foi possível consultar as evidências/)).toBeTruthy();
  });
  it('runs the frozen candidate explicitly only for an administrative single-observation detail',async()=>{
    const evidence=vi.fn().mockResolvedValue(result), analyze=vi.fn().mockResolvedValue(row.candidate!.analysis), status=vi.fn().mockResolvedValue({available:true,version:'0.2.0-candidate'});
    Object.defineProperty(window,'etd',{configurable:true,value:{experimental:{evidence,analyze,status}}});
    const {rerender}=render(<ObservationEvidenceTable {...props} administrative allowInference/>);
    expect(analyze).not.toHaveBeenCalled();
    await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Executar SVM experimental nesta observação'}));});
    expect(analyze).toHaveBeenCalledWith({observation_id});
    expect(evidence).toHaveBeenCalledWith({observation_ids:[observation_id]});
    expect(screen.getByText(/Score: -0.11000000/)).toBeTruthy();
    expect(screen.getByText('BSSID não consta na referência vigente.')).toBeTruthy();
    rerender(<ObservationEvidenceTable {...props} administrative={false} allowInference/>);
    expect(screen.queryByRole('button',{name:'Executar SVM experimental nesta observação'})).toBeNull();
    expect(screen.queryByText(/Score: -0.11000000/)).toBeNull();
  });
  it('does not query or score an unauthorized observation after backend rejection',async()=>{
    const evidence=vi.fn(), analyze=vi.fn().mockRejectedValue(new Error('EXPERIMENTAL_AP_NOT_AUTHORIZED')), status=vi.fn().mockResolvedValue({available:true,version:'0.2.0-candidate'});
    Object.defineProperty(window,'etd',{configurable:true,value:{experimental:{evidence,analyze,status}}});
    render(<ObservationEvidenceTable {...props} administrative allowInference/>);
    await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Executar SVM experimental nesta observação'}));});
    expect(evidence).not.toHaveBeenCalled();
    expect(screen.getByText(/não está cadastrado como AP autorizado/)).toBeTruthy();
  });
  it('validates identities, version and size and keeps admin route protection',()=>{
    expect(ExperimentalEvidencePage.safeParse({items:[{...row,scan_id:other_id}]}).success).toBe(false);
    expect(ExperimentalEvidenceRequest.safeParse({observation_ids:[observation_id,observation_id]}).success).toBe(false);
    expect(ExperimentalEvidenceRequest.safeParse({observation_ids:[]}).success).toBe(false);
    expect(localAdminCapability('/api/v1/model/experimental/evidence')).toBe('models');
  });
  it('distinguishes unavailable official analysis from real official suspicion',()=>{
    const {rerender}=render(<StateTag status="CONTEXTO_INSUFICIENTE" publicView evidenceCodes={['MODEL_NOT_ACTIVATED']}/>);
    expect(screen.getByText('Sem análise oficial')).toBeTruthy();
    rerender(<StateTag status="SUSPEITA" publicView evidenceCodes={[]}/>);
    expect(screen.getByText('Suspeita')).toBeTruthy();
  });
});
