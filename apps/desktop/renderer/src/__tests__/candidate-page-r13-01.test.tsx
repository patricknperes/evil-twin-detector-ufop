import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CandidatePageRequest, ExperimentalEvidencePage, type ExperimentalEvidenceRow } from '../../../electron/experimental-ipc';
import { localAdminCapability } from '../../../electron/permissions';
import { CandidatePageSession } from '../modules/model/CandidatePageSession';
import { EvidenceCell, ObservationEvidenceTable } from '../modules/model/ObservationEvidenceTable';

const base={observation_id:'11111111-1111-4111-8111-111111111111',scan_id:'22222222-2222-4222-8222-222222222222'};
const next={...base,observation_id:'33333333-3333-4333-8333-333333333333'};
const threshold=3.4316514739359705;
const now='2026-12-05T12:00:00Z';
const notAnalyzed:ExperimentalEvidenceRow={...base,candidate:null,candidate_state:'NOT_ANALYZED',reference:null};
const scored:ExperimentalEvidenceRow=ExperimentalEvidencePage.parse({items:[{...base,candidate_state:'SCORED',reference:null,
  candidate:{analyzed_at_utc:now,analysis:{...base,version:'0.2.0-candidate',mode:'EXPLORATORY',scientific_approved:false,production_approved:false,
    feature_profile:'radio_frequency_v1',features:['rssi_dbm','channel','frequency_mhz'],thresholds:{one_class_svm:threshold},missing_reasons:{},eligibility:'ELIGIBLE',results:{one_class_svm:{score:-0.11,threshold,state:'NO_ALERT'}}}}}]}).items[0];
const original=Object.getOwnPropertyDescriptor(window,'etd');
afterEach(()=>{cleanup();if(original)Object.defineProperty(window,'etd',original);else Reflect.deleteProperty(window,'etd');});
const props=(identity:typeof base)=>({observations:[identity],rows:[{id:identity.observation_id}],columns:[],label:'Teste',automatic:true});

describe('R13.01 session-authorized page analysis, artificial fixtures',()=>{
  it('reads by default, evaluates only after consent, preserves consent across pages and hides on role change',async()=>{
    const evidence=vi.fn().mockResolvedValue({items:[notAnalyzed]});
    const evaluatePage=vi.fn().mockResolvedValueOnce({items:[scored]}).mockResolvedValueOnce({items:[{...next,candidate:null,candidate_state:'NOT_AUTHORIZED',reference:null}]});
    const exportCorrelation=vi.fn().mockResolvedValue({saved:true});
    Object.defineProperty(window,'etd',{configurable:true,value:{experimental:{evidence,evaluatePage,exportCorrelation}}});
    const {rerender}=render(<CandidatePageSession><ObservationEvidenceTable {...props(base)} administrative/></CandidatePageSession>);
    await screen.findByText('SVM: Não analisada — execução ainda não solicitada');
    expect(evaluatePage).not.toHaveBeenCalled();
    await act(async()=>{fireEvent.click(screen.getByRole('checkbox',{name:/Analisar automaticamente/}));});
    await screen.findByText('SVM: Sem indício experimental');
    expect(evaluatePage).toHaveBeenCalledWith({observation_ids:[base.observation_id],confirmation:'AUTHORIZED_EXPERIMENTAL_PAGE'});
    expect(screen.getByText(/1 com score SVM/)).toBeTruthy();
    await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Exportar evidências (JSON)'}));});
    expect(exportCorrelation).toHaveBeenCalledWith({observation_ids:[base.observation_id]});
    expect(evaluatePage).toHaveBeenCalledTimes(1);
    rerender(<CandidatePageSession><ObservationEvidenceTable {...props(next)} administrative/></CandidatePageSession>);
    await screen.findByText('SVM: Não analisada — AP não autorizado');
    expect(evaluatePage).toHaveBeenLastCalledWith({observation_ids:[next.observation_id],confirmation:'AUTHORIZED_EXPERIMENTAL_PAGE'});
    rerender(<CandidatePageSession key="common"><ObservationEvidenceTable {...props(next)} administrative={false}/></CandidatePageSession>);
    expect(screen.queryByRole('checkbox',{name:/Analisar automaticamente/})).toBeNull();
    expect(screen.queryByText('SVM: Não analisada — AP não autorizado')).toBeNull();
    expect(evaluatePage).toHaveBeenCalledTimes(2);
  });
  it('shows non-execution reasons and never equates missing score to normal',()=>{
    const {rerender}=render(<EvidenceCell row={{...notAnalyzed,candidate_state:'NOT_AUTHORIZED'}}/>);
    expect(screen.getByText('SVM: Não analisada — AP não autorizado')).toBeTruthy();
    rerender(<EvidenceCell row={{...notAnalyzed,candidate_state:'NOT_LOADED'}}/>);
    expect(screen.getByText('SVM: Não analisada — modelo descarregado ou indisponível')).toBeTruthy();
    expect(screen.queryByText('SVM: Sem indício experimental')).toBeNull();
    rerender(<EvidenceCell row={scored} detailed/>);
    expect(screen.getByText('Análise pelo modelo realizada.')).toBeTruthy();
    expect(screen.getByText(/Score: -0.11000000/)).toBeTruthy();
  });
  it('requires a literal confirmation, distinct bounded IDs and consistent result state',()=>{
    expect(CandidatePageRequest.safeParse({observation_ids:[base.observation_id]}).success).toBe(false);
    expect(CandidatePageRequest.safeParse({observation_ids:[base.observation_id,base.observation_id],confirmation:'AUTHORIZED_EXPERIMENTAL_PAGE'}).success).toBe(false);
    expect(ExperimentalEvidencePage.safeParse({items:[{...notAnalyzed,candidate_state:'SCORED'}]}).success).toBe(false);
    expect(ExperimentalEvidencePage.safeParse({items:[{...scored,candidate_state:'NOT_AUTHORIZED'}]}).success).toBe(false);
    expect(localAdminCapability('/api/v1/model/experimental/evaluate-page')).toBe('models');
  });
});
