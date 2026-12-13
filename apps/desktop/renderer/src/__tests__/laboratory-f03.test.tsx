import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { visibleRoutes } from '../app/routes';
import { DatasetsPage, TrainingPage, EvaluationPage } from '../modules/laboratory/LaboratoryPages';
import { ObservabilityPage } from '../modules/observability/ObservabilityPage';
const old = Object.getOwnPropertyDescriptor(window,'etd');
function bridge(value: unknown) { Object.defineProperty(window,'etd',{configurable:true,value}); }
afterEach(()=>{cleanup();if(old)Object.defineProperty(window,'etd',old);else Reflect.deleteProperty(window,'etd');});
const admin = {role:'MASTER_ADMIN' as const,aal:'aal2' as const,mfa_required:false};
const empty={items:[],total:0,unread:0,limit:20,offset:0};
describe('Laboratório F03',()=>{
  it('requires online admin with MFA for all seven laboratory entries',()=>{
    const lab=['science','datasets','training','evaluation','model','metrics','imports'];
    for(const items of [visibleRoutes('OFFLINE_LIMITED',admin),visibleRoutes('AUTHENTICATED',null),visibleRoutes('AUTHENTICATED',{...admin,role:'USER'}),visibleRoutes('AUTHENTICATED',{...admin,aal:'aal1'})])expect(items.some(x=>lab.includes(x.id))).toBe(false);
    expect(visibleRoutes('AUTHENTICATED',admin).filter(x=>lab.includes(x.id)).map(x=>x.id)).toEqual(lab);
  });
  it('navigates from datasets to existing collection and import pages',()=>{
    const navigate=vi.fn();render(<DatasetsPage onNavigate={navigate}/>);
    fireEvent.click(screen.getByRole('button',{name:'Abrir coleta científica'}));expect(navigate).toHaveBeenLastCalledWith('science');
    fireEvent.click(screen.getByRole('button',{name:'Abrir importações'}));expect(navigate).toHaveBeenLastCalledWith('imports');
  });
  it('does not execute training or claim results',()=>{
    const navigate=vi.fn();bridge({});render(<TrainingPage onNavigate={navigate}/>);
    expect((screen.getByRole('button',{name:'Iniciar treinamento'}) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button',{name:'Consultar avaliação'}));expect(navigate).toHaveBeenCalledWith('evaluation');
  });
  it('distinguishes scientific results from metrics and model status',()=>{
    const navigate=vi.fn();render(<EvaluationPage onNavigate={navigate}/>);
    expect(screen.getByText(/Sem evidência, não há valor/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Abrir métricas e relatórios'}));expect(navigate).toHaveBeenCalledWith('metrics');
    fireEvent.click(screen.getByRole('button',{name:'Abrir modelos'}));expect(navigate).toHaveBeenCalledWith('model');
  });
  it('does not query advanced metrics on the admin alerts page',async()=>{
    const overview=vi.fn(),performance=vi.fn(),alerts=vi.fn().mockResolvedValue(empty);
    bridge({observabilityOverview:overview,observabilityPerformance:performance,observabilityAlerts:alerts,alertPolicy:vi.fn().mockResolvedValue({enabled:true,cooldown_seconds:180,channel:'IN_APP'})});
    render(<ObservabilityPage administrative view="alerts" refreshSeconds={120}/>);
    await waitFor(()=>expect(alerts).toHaveBeenCalled());expect(overview).not.toHaveBeenCalled();expect(performance).not.toHaveBeenCalled();expect(screen.queryByText('Exportar relatório')).toBeNull();
  });
  it('queries operational metrics without loading alert preferences or list',async()=>{
    const overview=vi.fn().mockRejectedValue(Error('test')),performance=vi.fn().mockResolvedValue(empty),alerts=vi.fn(),policy=vi.fn();
    bridge({observabilityOverview:overview,observabilityPerformance:performance,observabilityAlerts:alerts,alertPolicy:policy});
    render(<ObservabilityPage administrative view="metrics" refreshSeconds={120}/>);
    await waitFor(()=>expect(overview).toHaveBeenCalled());expect(performance).toHaveBeenCalled();expect(alerts).not.toHaveBeenCalled();expect(policy).not.toHaveBeenCalled();expect(screen.queryByText('Alertas de anomalia')).toBeNull();
  });
});
