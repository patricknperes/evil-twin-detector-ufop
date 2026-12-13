import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { DataTable } from '../ui/design-system/tables';
import { WorkspaceContext, type WorkspaceDetail } from '../ui/design-system/workspace';
import { ExperimentalHistory } from '../modules/model/ExperimentalHistory';
import { DashboardPage } from '../modules/dashboard/DashboardPage';

afterEach(cleanup);
const row = { analysis:{observation_id:'obs-1',scan_id:'scan-1',version:'0.2.0-candidate',eligibility:'ELIGIBLE',results:{one_class_svm:{score:-0.107676391234,threshold:3.43165147,state:'NO_ALERT'}}},analyzed_at_utc:'2026-12-05T03:00:00Z',ssid:'Rede teste',rssi_dbm:-64,channel:153 };
function HistoryHarness({administrative=false}:{administrative?:boolean}) {
  const [detail,setDetail]=useState<WorkspaceDetail|null>(null);
  return <WorkspaceContext.Provider value={{route:'dashboard',setDetail}}><output aria-label="Detalhe ativo">{detail?.label??'Lista'}</output><ExperimentalHistory view="dashboard" administrative={administrative} refreshSeconds={120}/></WorkspaceContext.Provider>;
}
function bridge(experimental:Record<string,unknown>){Object.defineProperty(window,'etd',{configurable:true,value:{experimental}});}
describe('R22.08 page composition',()=>{
  it('keeps configuration external and integrates pagination into the table surface without losing density or local paging',()=>{
    const rows=Array.from({length:12},(_,i)=>({id:`r-${i+1}`}));
    render(<DataTable label="Registros" toolbar rows={rows} rowKey={r=>r.id} columns={[{key:'id',label:'Registro',render:r=>r.id}]}/>);
    const table=screen.getByRole('table');const surface=table.closest('.etd-complex-table')!;
    const control=screen.getByRole('button',{name:'Densidade da tabela'});const pager=screen.getByRole('navigation',{name:'Paginação'});
    expect(surface.contains(control)).toBe(false);expect(surface.contains(pager)).toBe(true);
    expect(control.closest('.etd-table-section')).toBe(surface.parentElement);
    expect(within(table).getAllByRole('row')).toHaveLength(11);
    fireEvent.click(control);fireEvent.click(screen.getByRole('button',{name:'Confortável'}));expect(surface.getAttribute('data-density')).toBe('comfortable');
    fireEvent.click(screen.getByRole('button',{name:'Próxima'}));expect(within(table).getAllByRole('row')).toHaveLength(3);expect(within(table).getByText('r-12')).toBeTruthy();
  });
  it('opens experimental details on the selected page and preserves exact scientific scores for administrators',async()=>{
    const history=vi.fn().mockImplementation(async(q:{alerts_only:boolean;offset:number})=>q.alerts_only?{total:1,items:[]}:{total:12,items:[row]});
    const exportHistory=vi.fn().mockResolvedValue({saved:true});bridge({history,exportHistory});
    render(<HistoryHarness administrative/>);
    await screen.findByText('Rede teste');fireEvent.click(screen.getByRole('button',{name:'Próxima'}));
    await waitFor(()=>expect(history).toHaveBeenCalledWith({limit:10,offset:10,alerts_only:false,administrative:true}));
    fireEvent.click(screen.getByRole('button',{name:/Mais ações: Resultado experimental/}));fireEvent.click(screen.getByRole('button',{name:'Visualizar'}));
    const details=await screen.findByRole('region',{name:'Resultado experimental selecionado'});
    expect(within(details).getByText(String(row.analysis.results.one_class_svm.score))).toBeTruthy();
    expect(within(details).getByText('Não aplicado ao modelo experimental')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();expect(screen.getByLabelText('Detalhe ativo').textContent).toBe('Detalhes do resultado experimental');
    fireEvent.click(within(details).getByRole('button',{name:'Voltar à lista'}));
    expect(screen.getByText('11 - 12 de 12')).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Exportar página experimental (JSON)'}));await waitFor(()=>expect(exportHistory).toHaveBeenCalledWith({limit:10,offset:10,alerts_only:false}));
  });
  it('does not expose administrative scores or export in ordinary user details',async()=>{
    bridge({history:vi.fn().mockResolvedValue({total:1,items:[row]}),exportHistory:vi.fn()});render(<HistoryHarness/>);
    await screen.findByText('Rede teste');expect(screen.queryByRole('button',{name:/Exportar página experimental/})).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:/Mais ações: Resultado experimental/}));fireEvent.click(screen.getByRole('button',{name:'Visualizar'}));
    const details=await screen.findByRole('region',{name:'Resultado experimental selecionado'});
    expect(within(details).queryByText('One-Class SVM',{exact:true})).toBeNull();expect(details.textContent).not.toContain(String(row.analysis.results.one_class_svm.score));
    fireEvent.click(within(details).getByRole('button',{name:'Sobre a avaliação'}));expect(screen.getByText(/não confirmam ataques nem garantem a segurança da rede/i,{selector:'.etd-info-copy'})).toBeTruthy();
  });
  it('does not hide a legacy Isolation Forest indication behind a negative SVM result',async()=>{
    const legacy={...row,analysis:{...row.analysis,version:'0.1.0',results:{...row.analysis.results,isolation_forest:{score:1,threshold:0.2,state:'ANOMALY_INDICATION'}}}};
    bridge({history:vi.fn().mockResolvedValue({total:1,items:[legacy]})});render(<HistoryHarness administrative/>);
    expect(await screen.findByRole('button',{name:'Resultado experimental: Indício de anomalia'})).toBeTruthy();
  });
  it('displays the real operating state, keeps technical reason accessible and preserves navigation',async()=>{
    const openScan=vi.fn(),openHistory=vi.fn(),openModel=vi.fn();
    Object.defineProperty(window,'etd',{configurable:true,value:{dashboard:vi.fn().mockResolvedValue({scans_total:0,observations_total:0,analyses_total:0,suspicion_total:0,inconclusive_total:0,completed_scans:0,failed_scans:0,last_scan:null}),scannerStatus:vi.fn().mockResolvedValue({collector_status:'READY',collector_reason_code:null,active_scan_id:null,periodic:{enabled:false,interval_seconds:120}}),modelState:vi.fn().mockResolvedValue({available:false,reason_code:'MODEL_NOT_ACTIVATED'}),wifiInterfaces:vi.fn().mockResolvedValue([]),uiScans:vi.fn().mockResolvedValue({total:0,items:[]})}});
    render(<DashboardPage administrative refreshSeconds={120} openScan={openScan} openHistory={openHistory} openModel={openModel}/>);
    const op=screen.getByRole('region',{name:'Operação'});expect(await within(op).findByText('Pronto')).toBeTruthy();expect(within(op).getByText('Indisponível')).toBeTruthy();
    fireEvent.click(within(op).getByRole('button',{name:'Informações: Modelo científico oficial'}));expect(screen.getByText('MODEL_NOT_ACTIVATED')).toBeTruthy();
    fireEvent.click(within(op).getByRole('button',{name:'Ir para varreduras'}));expect(openScan).toHaveBeenCalledOnce();
  });
});
