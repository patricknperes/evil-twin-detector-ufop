import {afterEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {useRef,useState,type ReactNode} from 'react';
import {WorkspaceContext,type WorkspaceDetail} from '../ui/design-system/workspace';
import {Pagination} from '../ui/design-system/tables';
import {HistoryPage} from '../modules/history/HistoryPage';
import {DatasetsPage,TrainingPage,EvaluationPage} from '../modules/laboratory/LaboratoryPages';
import {ObservabilityPage} from '../modules/observability/ObservabilityPage';
import {installDialogTestShim} from './r21-dialog-setup';
installDialogTestShim();
const previous=Object.getOwnPropertyDescriptor(window,'etd');
function bridge(value:unknown){Object.defineProperty(window,'etd',{configurable:true,value});}
afterEach(()=>{cleanup();if(previous)Object.defineProperty(window,'etd',previous);else Reflect.deleteProperty(window,'etd');});
function Shell({children}:{children:ReactNode}){const [,setDetail]=useState<WorkspaceDetail|null>(null);const memory=useRef(new Map<string,unknown>());return <WorkspaceContext.Provider value={{route:'history',setDetail,memory:memory.current}}>{children}</WorkspaceContext.Provider>;}
const page={items:[],total:0,limit:10,offset:0};
describe('R22.11 layouts desktop',()=>{
 it('uses one history tab bar and queries the correct record types',async()=>{
  const uiAnalyses=vi.fn().mockResolvedValue(page),uiScans=vi.fn().mockResolvedValue(page),history=vi.fn().mockResolvedValue({...page,supported:true});
  bridge({uiAnalyses,uiScans,wifiInterfaces:vi.fn().mockResolvedValue([]),experimental:{history}});
  render(<Shell><HistoryPage administrative refreshSeconds={120} openNetwork={vi.fn()} openScan={vi.fn()}/></Shell>);
  await waitFor(()=>expect(uiAnalyses).toHaveBeenCalledWith({limit:10,offset:0}));
  expect(screen.getAllByRole('tablist')).toHaveLength(1);expect(screen.getAllByRole('tab')).toHaveLength(3);
  expect(screen.queryByRole('tab',{name:'Registros oficiais'})).toBeNull();expect(history).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('tab',{name:'Varreduras'}));await waitFor(()=>expect(uiScans).toHaveBeenCalledWith({limit:10,offset:0}));
  fireEvent.click(screen.getByRole('tab',{name:'Resultados experimentais'}));await waitFor(()=>expect(history).toHaveBeenCalledWith(expect.objectContaining({administrative:true,alerts_only:false,offset:0})));expect(screen.getAllByRole('tablist')).toHaveLength(1);
 });
 it('does not invent experimental availability without the bridge',async()=>{
  bridge({uiAnalyses:vi.fn().mockResolvedValue(page)});
  render(<Shell><HistoryPage refreshSeconds={120} openNetwork={vi.fn()} openScan={vi.fn()}/></Shell>);
  expect(screen.getAllByRole('tab')).toHaveLength(2);expect(screen.queryByRole('tab',{name:'Resultados experimentais'})).toBeNull();
  await screen.findByText('Nenhum registro para os filtros.');
 });
 it('hides the footer for up to ten records and retains actual next-page navigation',()=>{
  const onChange=vi.fn();const {rerender}=render(<Pagination total={2} limit={10} offset={0} onChange={onChange}/>);
  expect(screen.queryByText('2 registros')).toBeNull();expect(screen.queryByRole('navigation',{name:'Paginação'})).toBeNull();
  rerender(<Pagination total={10} limit={10} offset={0} onChange={onChange}/>);expect(screen.queryByRole('navigation',{name:'Paginação'})).toBeNull();expect(onChange).not.toHaveBeenCalled();
  rerender(<Pagination total={8} limit={5} offset={0} onChange={onChange}/>);expect(screen.getByRole('navigation',{name:'Paginação'})).toBeTruthy();expect(screen.getByText('1 - 5 de 8')).toBeTruthy();
  rerender(<Pagination total={12} limit={10} offset={0} onChange={onChange}/>);fireEvent.click(screen.getByRole('button',{name:'Próxima'}));expect(onChange).toHaveBeenCalledWith(10);
 });
 it.each([{Component:DatasetsPage,action:'Preparar dataset'},{Component:TrainingPage,action:'Iniciar treinamento'},{Component:EvaluationPage,action:'Executar etapa selecionada'}])('keeps scientific configuration and jobs together without automatic execution: $action',async({Component,action})=>{
  const labStart=vi.fn();bridge({labList:vi.fn().mockResolvedValue({enabled:true,workspace:'fixture',jobs:[]}),labStart});
  render(<Shell><Component onNavigate={vi.fn()}/></Shell>);
  await screen.findByText('Nenhuma execução registrada nesta instalação.');expect(screen.queryByRole('tablist')).toBeNull();expect(screen.getByRole('heading',{name:'Execuções registradas'})).toBeTruthy();expect((screen.getByRole('button',{name:action}) as HTMLButtonElement).disabled).toBe(true);expect(labStart).not.toHaveBeenCalled();
 });
 it('keeps report export explicit and requires confirmation for unmasked identifiers',async()=>{
  const exportReport=vi.fn(),alerts=vi.fn();bridge({observabilityOverview:vi.fn().mockRejectedValue(Error('fixture')),observabilityPerformance:vi.fn().mockResolvedValue(page),observabilityAlerts:alerts,exportReport});
  render(<Shell><ObservabilityPage administrative view="metrics" refreshSeconds={120}/></Shell>);
  await screen.findByText('Falha ao consultar métricas locais.');expect(screen.queryByRole('tablist')).toBeNull();expect(alerts).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Exportar relatório'}));const dialog=screen.getByRole('dialog',{name:'Exportar relatório'});expect(exportReport).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole('checkbox',{name:'Mascarar SSID e BSSID'}));fireEvent.click(within(dialog).getByRole('button',{name:'Salvar CSV/PDF'}));await within(dialog).findByText('Confirme a exportação de SSID e BSSID sem máscara.');expect(exportReport).not.toHaveBeenCalled();
 });
});
