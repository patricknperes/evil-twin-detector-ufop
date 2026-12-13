import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { DashboardSummary, DesktopBridge } from '../../../electron/preload';
import { DashboardPage } from '../modules/dashboard/DashboardPage';

const summary: DashboardSummary = {scans_total:12,completed_scans:9,failed_scans:1,observations_total:40,analyses_total:10,suspicion_total:2,inconclusive_total:3,last_scan:null};
const zero:DashboardSummary={scans_total:0,completed_scans:0,failed_scans:0,observations_total:0,analyses_total:0,suspicion_total:0,inconclusive_total:0,last_scan:null};
const priorBridge=Object.getOwnPropertyDescriptor(window,'etd');
function setup(overrides:Record<string,unknown>={}) {
 const bridge={dashboard:vi.fn().mockResolvedValue(summary),scannerStatus:vi.fn().mockResolvedValue({collector_status:'READY',active_scan_id:null,periodic:{enabled:false,interval_seconds:120}}),modelState:vi.fn().mockResolvedValue({available:false,reason_code:'MODEL_NOT_ACTIVATED'}),wifiInterfaces:vi.fn().mockResolvedValue([]),uiScans:vi.fn().mockResolvedValue({items:[],total:0,limit:5,offset:0}),startScan:vi.fn(),...overrides};
 Object.defineProperty(window,'etd',{configurable:true,value:bridge as unknown as DesktopBridge});
 const openScan=vi.fn(),openHistory=vi.fn(),openModel=vi.fn();
 render(<DashboardPage administrative={true} refreshSeconds={120} openScan={openScan} openHistory={openHistory} openModel={openModel}/>);
 return {bridge,openScan,openHistory,openModel};
}
afterEach(()=>{cleanup();if(priorBridge)Object.defineProperty(window,'etd',priorBridge);else Reflect.deleteProperty(window,'etd');});
describe('Redesign phase 06',()=>{
 it('preserves the six real indicators without substituting rates or unique networks',async()=>{
  setup();const metrics=await screen.findByLabelText('Indicadores registrados');
  for(const [label,value] of [['Varreduras','12'],['Observações','40'],['Análises','10'],['Suspeitas registradas','2'],['Inconclusivas','3'],['Varreduras com falha','1']]){
   const labelNode=within(metrics).getByText(label,{exact:true});expect(labelNode.parentElement?.querySelector('.etd-metric')?.textContent).toBe(value);
  }
 });
 it('shows loading without manufactured zeroes',async()=>{
  setup({dashboard:vi.fn().mockImplementation(()=>new Promise(()=>{}))});
  expect(screen.getByText('Consultando indicadores…')).toBeTruthy();expect(screen.queryByLabelText('Indicadores registrados')).toBeNull();
  expect(await screen.findByText('Nenhuma atividade recente.')).toBeTruthy();
 });
 it('renders valid zero counts and explicit empty states, not positive chart bars',async()=>{
  setup({dashboard:vi.fn().mockResolvedValue(zero)});const metrics=await screen.findByLabelText('Indicadores registrados');
  expect(metrics.querySelectorAll('.etd-metric').length).toBe(6);expect(Array.from(metrics.querySelectorAll('.etd-metric')).every(e=>e.textContent==='0')).toBe(true);
  expect(screen.getAllByText('Nenhum registro nesta distribuição.').length).toBe(2);
  expect(await screen.findByText('Nenhuma varredura registrada.')).toBeTruthy();expect(await screen.findByText('Nenhum adaptador disponível.')).toBeTruthy();
 });
 it('keeps independent resources available when the summary fails',async()=>{
  setup({dashboard:vi.fn().mockRejectedValue(new Error('STORAGE_ERROR')),wifiInterfaces:vi.fn().mockResolvedValue([{interface_id:'a',description:'Interface independente',state:'CONNECTED',radio_enabled:true}])});
  expect(await screen.findByText('Não foi possível atualizar os indicadores')).toBeTruthy();expect(screen.queryByLabelText('Indicadores registrados')).toBeNull();
  expect(await screen.findByText('Interface independente')).toBeTruthy();expect(screen.getByText('Estado operacional indisponível.')).toBeTruthy();
 });
 it('calls navigation actions without starting a scan; refresh reissues all read-only requests',async()=>{
  const {bridge,openScan,openHistory,openModel}=setup();await screen.findByLabelText('Indicadores registrados');
  fireEvent.click(screen.getByRole('button',{name:'Ir para varreduras'}));fireEvent.click(screen.getByRole('button',{name:/^Ver histórico$/}));fireEvent.click(screen.getByRole('button',{name:'Ver modelo'}));
  expect(openScan).toHaveBeenCalledOnce();expect(openHistory).toHaveBeenCalledOnce();expect(openModel).toHaveBeenCalledOnce();expect(bridge.startScan).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Atualizar'}));await waitFor(()=>{for(const call of [bridge.dashboard,bridge.scannerStatus,bridge.modelState,bridge.wifiInterfaces,bridge.uiScans])expect(call).toHaveBeenCalledTimes(2);});
 });
 it('retains operational state and never calls a model available without the real flag',async()=>{
  setup({scannerStatus:vi.fn().mockResolvedValue({collector_status:'READY',active_scan_id:'scan-a',periodic:{enabled:true,interval_seconds:60}}),modelState:vi.fn().mockResolvedValue({available:true,model_id:'ocsvm',model_version:'v1'})});
  expect(await screen.findByText('Em andamento')).toBeTruthy();
  const periodicCard = screen.getByRole('heading', {name:'Varredura periódica'}).closest('article')!;
  expect(within(periodicCard).getByText('Ativa', {exact:true})).toBeTruthy();
  expect(within(periodicCard).getByText('Intervalo: 60 s', {exact:true})).toBeTruthy();
  const modelCard = screen.getByRole('heading', {name:'Modelo científico oficial'}).closest('article')!;
  expect(within(modelCard).getByText('Disponível', {exact:true})).toBeTruthy();
  expect(within(modelCard).queryByText('Indisponível', {exact:true})).toBeNull();
  expect(screen.queryByText('ocsvm — v1', {exact:true})).toBeNull();
  const info = within(modelCard).getByRole('button', {name:'Informações: Modelo científico oficial'});
  fireEvent.click(info);
  expect(await screen.findByText('ocsvm — v1', {exact:true})).toBeTruthy();
  expect(info.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(screen.getByRole('button', {name:'Fechar informações'}));
  expect(screen.queryByText('ocsvm — v1', {exact:true})).toBeNull();
 });
 it('displays four compact status cards with text and accessible technical information',async()=>{
  setup();const ready=await screen.findByText('Pronto',{exact:true});
  const grid=ready.closest('.etd-operation-status-grid')!;
  const cards=Array.from(grid.querySelectorAll('article'));
  expect(cards).toHaveLength(4);
  expect(cards.map(card=>card.querySelector('.etd-operation-state strong')?.textContent)).toEqual(['Pronto','Inativa','Desativada','Indisponível']);
  expect(cards.map(card=>card.querySelector('.etd-operation-state-dot')?.getAttribute('aria-hidden'))).toEqual(['true','true','true','true']);
  expect(grid.querySelector('.etd-badge')).toBeNull();
  expect(grid.querySelector('.etd-operation-icon')).toBeNull();
  expect(ready.closest('.etd-tone-success')).toBeTruthy();
  expect(within(cards[3]).getByText('Indisponível').closest('.etd-tone-warning')).toBeTruthy();
  expect(within(cards[0]).getByRole('button',{name:'Informações: Coletor'})).toBeTruthy();
 });
 it('withholds invalid counts instead of converting them to zero',async()=>{
  setup({dashboard:vi.fn().mockResolvedValue({...summary,observations_total:-1,scans_total:2.5})});const metrics=await screen.findByLabelText('Indicadores registrados');
  expect(within(metrics).getByText('Observações').parentElement?.querySelector('.etd-metric')?.textContent).toBe('—');expect(screen.getByText('Alguns indicadores estão indisponíveis por contagens inválidas.')).toBeTruthy();expect(screen.queryByLabelText('Contagens por estado de varredura')).toBeNull();
 });
});
