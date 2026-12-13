import { installDialogTestShim } from './r21-dialog-setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ModelState } from '../../../electron/preload';
import { ModelPage } from '../modules/model/ModelPage';

const model: ModelState = {available:true,reason_code:null,model_id:'demo-model',model_version:'v1',feature_schema_version:'radio_frequency_v1',artifact_sha256:'a'.repeat(64),threshold:-0.125};
const ref = {reference_id:'ref-demo',ssid:'Lab',context_id:'ctx',version:'1',approved_at_utc:'2026-11-24T01:00:00Z',allowed_bssids:['00:11:22:33:44:55'],expected_security:['WPA2'],frozen:true,approved_by:'operator'};
function bridge(value: Record<string,unknown>) {Object.defineProperty(window,'etd',{configurable:true,value});}
installDialogTestShim();
afterEach(()=>{cleanup();vi.restoreAllMocks();});
describe('Model redesign',()=>{
  it('preserves exact metadata and a negative threshold',async()=>{
    bridge({modelState:vi.fn().mockResolvedValue(model),referenceHistory:vi.fn().mockResolvedValue([])});
    render(<ModelPage refreshSeconds={120} maskBssid/>);
    expect(await screen.findByText('-0.125',{exact:true})).toBeTruthy();
    expect(screen.queryByText('demo-model',{exact:true})).toBeNull();
    fireEvent.click(await screen.findByRole('button',{name:'Identificação e integridade'}));
    const detail = within(screen.getByRole('dialog',{name:'Identificação e integridade do artefato'}));
    for(const value of ['demo-model','v1','radio_frequency_v1','a'.repeat(64)]) expect(detail.getByText(value,{exact:true})).toBeTruthy();
    fireEvent.click(detail.getByRole('button',{name:/^Fechar$/}));
    expect(screen.getByText(/A disponibilidade não confirma/)).toBeTruthy();
  });
  it('refreshes both original read-only queries',async()=>{
    const modelState=vi.fn().mockResolvedValue(model),referenceHistory=vi.fn().mockResolvedValue([ref]);bridge({modelState,referenceHistory});
    render(<ModelPage refreshSeconds={120} maskBssid/>);await screen.findByText('Lab');
    fireEvent.click(screen.getByRole('button',{name:'Atualizar'}));
    await waitFor(()=>expect(modelState).toHaveBeenCalledTimes(2));expect(referenceHistory).toHaveBeenCalledTimes(2);
  });
  it('distinguishes model error from an empty reference history',async()=>{
    bridge({modelState:vi.fn().mockRejectedValue(new Error('STORAGE_ERROR')),referenceHistory:vi.fn().mockResolvedValue([])});
    render(<ModelPage refreshSeconds={120} maskBssid/>);
    expect(await screen.findByRole('alert')).toBeTruthy();expect(await screen.findByText('Nenhuma referência confiável registrada.')).toBeTruthy();
    expect(screen.queryByText('Indisponível',{exact:true})).toBeNull();
  });
  it('shows a frozen revision without implying active approval and masks identifiers',async()=>{
    bridge({modelState:vi.fn().mockResolvedValue(model),referenceHistory:vi.fn().mockResolvedValue([ref])});
    const view=render(<ModelPage refreshSeconds={120} maskBssid/>);
    expect(await screen.findByText('**:**:**:**:44:55')).toBeTruthy();expect(screen.queryByText('00:11:22:33:44:55')).toBeNull();
    expect(screen.getByText('Sim',{exact:true})).toBeTruthy();expect(screen.getByText(/não implica que a referência continue ativa/)).toBeTruthy();
    view.rerender(<ModelPage refreshSeconds={120} maskBssid={false}/>);expect(await screen.findByText('00:11:22:33:44:55')).toBeTruthy();
  });
  it('shows missing metadata as unavailable without generating scores',async()=>{
    bridge({modelState:vi.fn().mockResolvedValue({...model,available:false,threshold:null,artifact_sha256:null,reason_code:'MODEL_NOT_ACTIVATED'}),referenceHistory:vi.fn().mockResolvedValue([])});
    render(<ModelPage refreshSeconds={120} maskBssid/>);
    expect(await screen.findByText('Indisponível',{exact:true})).toBeTruthy();
    fireEvent.click(await screen.findByRole('button',{name:'Identificação e integridade'}));
    const detail=within(screen.getByRole('dialog',{name:'Identificação e integridade do artefato'}));
    expect(detail.getByText('MODEL_NOT_ACTIVATED')).toBeTruthy();
    expect(detail.getAllByText('—',{exact:true}).length).toBeGreaterThan(0);
    fireEvent.click(detail.getByRole('button',{name:/^Fechar$/}));
    expect(screen.getByText('Indisponível',{exact:true})).toBeTruthy();expect(screen.queryByText('0',{exact:true})).toBeNull();
  });
  it('documents external evaluation without exposing an executable action or fabricated metrics',async()=>{
    bridge({modelState:vi.fn().mockResolvedValue(model),referenceHistory:vi.fn().mockResolvedValue([])});
    render(<ModelPage refreshSeconds={120} maskBssid/>);await screen.findByText('-0.125',{exact:true});
    fireEvent.click(screen.getByRole('button',{name:'Limitações da avaliação científica'}));expect(screen.getByText(/não disponibilizam métricas de avaliação/,{selector:'.etd-info-copy'})).toBeTruthy();fireEvent.click(screen.getByRole('button',{name:'Fechar informações'}));
    fireEvent.click(screen.getByRole('button',{name:'Ferramentas científicas'}));
    const tools=within(screen.getByRole('dialog',{name:'Etapas e ferramentas científicas'}));
    expect(tools.getByText('python scripts/ml_cli.py evaluate-normal --help')).toBeTruthy();
    expect(tools.queryByRole('button',{name:/treinar|avaliar|ativar|aprovar|revogar/i})).toBeNull();
    fireEvent.click(tools.getByRole('button',{name:/^Fechar$/}));
    fireEvent.click(screen.getByRole('button',{name:'Governança de referências confiáveis'}));
    const governance=within(screen.getByRole('dialog',{name:'Governança de referências confiáveis'}));
    expect(governance.getByText('python scripts/reference_cli.py --help')).toBeTruthy();
    expect(governance.queryByRole('button',{name:/treinar|avaliar|ativar|aprovar|revogar/i})).toBeNull();
    fireEvent.click(governance.getByRole('button',{name:/^Fechar$/}));
    expect(screen.queryByRole('button',{name:/treinar|avaliar|ativar|aprovar|revogar/i})).toBeNull();
  });
});
