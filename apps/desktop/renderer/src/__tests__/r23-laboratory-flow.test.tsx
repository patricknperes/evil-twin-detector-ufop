import { installDialogTestShim } from './r21-dialog-setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import type { LabJob, LabOperation } from '../../../electron/preload';
import { LaboratoryShell } from '../modules/laboratory/LaboratoryShell';
import { WorkspaceContext, type WorkspaceDetail } from '../ui/design-system/workspace';
import { lineage, operationBlock, stageStates, type Stage } from '../modules/laboratory/flow';
import { AppProviders } from '../app/AppProviders';
installDialogTestShim();
const previous=Object.getOwnPropertyDescriptor(window,'etd');
afterEach(()=>{cleanup();if(previous)Object.defineProperty(window,'etd',previous);else Reflect.deleteProperty(window,'etd');});
const dataset='a'.repeat(32),release='b'.repeat(32),other='c'.repeat(32);
function job(id:string,operation:LabOperation,extra:Partial<LabJob>={}):LabJob{return {id,operation,dataset_id:null,release_id:null,status:'SUCCEEDED',created_at:'2026-12-01T12:00:00Z',finished_at:null,result:null,error:null,...extra};}
const d=job(dataset,'assemble',{result:{dataset_purpose:'NORMAL_CAMPAIGN',split:{status:'PLANNED_NOT_APPROVED'}}});
const t=job(release,'train',{dataset_id:dataset});
const linked=(op:LabOperation,id:string,extra:Partial<LabJob>={})=>job(id,op,{dataset_id:dataset,release_id:release,...extra});
const base=[d,t];const selection={dataset,release};
const snap=(jobs:LabJob[])=>({enabled:true,workspace:'fixture',jobs});
describe('R23.00 — fluxo científico integrado',()=>{
  it('não mistura candidatos de datasets diferentes',()=>{
    expect(lineage([...base,job(other,'train',{dataset_id:'unrelated'})],{dataset,release:other}).training).toBeUndefined();
    expect(operationBlock('evaluate-normal',base,{dataset,release:other})).toContain('treinamento concluído');
  });
  it('distingue dataset preparado de revisão validada no treinamento',()=>{
    expect(stageStates(snap([d]),{dataset,release:''},0).datasets.label).toBe('Revisão necessária');
    expect(stageStates(snap(base),selection,0).datasets.label).toBe('Revisão validada no treino');
  });
  it('bloqueia treinamento de laboratório controlado ou particionamento bloqueado',()=>{
    expect(operationBlock('train',[{...d,result:{dataset_purpose:'CONTROLLED_LAB'}}],selection)).toContain('campanha normal');
    expect(operationBlock('train',[{...d,result:{dataset_purpose:'NORMAL_CAMPAIGN',split:{status:'BLOCKED'}}}],selection)).toContain('Particionamento bloqueado');
  });
  it('não usa avaliações de outro candidato para liberar revisão',()=>{
    const jobs=[...base,linked('evaluate-normal','n'),linked('evaluate-labeled','l',{release_id:other}),linked('parity','p')];
    expect(operationBlock('prepare-release',jobs,selection)).toContain('três avaliações');
  });
  it('exige as três avaliações registradas e release revisada antes de fixar',()=>{
    const jobs=[...base,linked('evaluate-normal','n'),linked('evaluate-labeled','l'),linked('parity','p')];
    expect(operationBlock('prepare-release',jobs,selection)).toBe('');
    expect(operationBlock('pin',jobs,selection)).toContain('release revisada');
    expect(operationBlock('pin',[...jobs,linked('prepare-release','r')],selection)).toBe('');
    expect(stageStates(snap([...jobs,linked('prepare-release','r'),linked('pin','x')]),selection,0).model.label).toBe('Fixado / reinício necessário');
    expect(operationBlock('train',jobs,selection)).toContain('Novo treinamento');
  });
  it('bloqueia duplicidade e teste registrado para outro candidato',()=>{
    const jobs=[...base,linked('evaluate-normal','n')];
    expect(operationBlock('evaluate-normal',jobs,selection)).toContain('concluída');
    expect(operationBlock('evaluate-labeled',[...jobs,job(other,'train',{dataset_id:dataset})],{dataset,release:other})).toContain('outro candidato');
  });
  it('distingue execução em curso, erro, ausência de consulta e indisponibilidade',()=>{
    expect(stageStates(snap([{...d,status:'RUNNING'}]),selection,0).datasets.label).toBe('Em execução');
    expect(stageStates(snap([{...d,status:'FAILED'}]),selection,0).datasets.tone).toBe('warning');
    expect(stageStates(null,selection,0).training.label).toBe('Não consultada');
    expect(stageStates({...snap(base),enabled:false},selection,0).model.label).toBe('Indisponível');
  });
  it('mantém o candidato selecionado ao navegar e exige confirmação sem iniciar automaticamente',async()=>{
    const labStart=vi.fn().mockResolvedValue({id:other});
    Object.defineProperty(window,'etd',{configurable:true,value:{labList:vi.fn().mockResolvedValue(snap(base)),labStart}});
    function Shell(){const [route,setRoute]=useState<Stage>('training');const [,setDetail]=useState<WorkspaceDetail|null>(null);return <AppProviders><WorkspaceContext.Provider value={{route,setDetail}}><LaboratoryShell route={route} onNavigate={next=>{if(next==='training'||next==='evaluation'||next==='datasets'||next==='science'||next==='model')setRoute(next);}} refreshSeconds={120} maskBssid/></WorkspaceContext.Provider></AppProviders>;}
    render(<Shell/>);
    fireEvent.click(screen.getByRole('button',{name:'Experimento atual'}));fireEvent.click(screen.getByRole('button',{name:'Alterar'}));
    await screen.findByRole('option',{name:new RegExp(dataset)});
    fireEvent.change(screen.getByLabelText('Dataset do experimento'),{target:{value:dataset}});
    expect((screen.getByLabelText('Treinamento do experimento') as HTMLSelectElement).value).toBe(release);
    fireEvent.click(screen.getByRole('button',{name:'Concluir'}));fireEvent.click(screen.getByRole('button',{name:/^Fechar$/}));
    const stepper=screen.getByRole('navigation',{name:'Fluxo científico'});
    fireEvent.click(within(stepper).getByRole('button',{name:/Avaliação/}));
    fireEvent.click(screen.getByRole('button',{name:'Experimento atual'}));fireEvent.click(screen.getByRole('button',{name:'Alterar'}));
    expect((screen.getByLabelText('Treinamento do experimento') as HTMLSelectElement).value).toBe(release);
    fireEvent.click(screen.getByRole('button',{name:'Concluir'}));fireEvent.click(screen.getByRole('button',{name:/^Fechar$/}));
    expect((screen.getByRole('button',{name:'Executar teste normal independente'}) as HTMLButtonElement).disabled).toBe(true);
    expect(labStart).not.toHaveBeenCalled();
  });
});
