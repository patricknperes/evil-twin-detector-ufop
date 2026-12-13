import {afterEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {useRef,useState,useEffect,type ReactNode} from 'react';
import {DetailWorkspace,WorkspaceContext,WorkspaceTabs,useRememberedState,useWorkspaceVisible,type WorkspaceDetail} from '../ui/design-system/workspace';
import {ScanPage} from '../modules/scans/ScanPage';
import {installDialogTestShim} from './r21-dialog-setup';
installDialogTestShim();
afterEach(()=>{cleanup();vi.restoreAllMocks();});
function Shell({children}:{children:ReactNode}){
 const [detail,setDetail]=useState<WorkspaceDetail|null>(null);
 const memory=useRef(new Map<string,unknown>());
 return <WorkspaceContext.Provider value={{route:'scan',setDetail,memory:memory.current}}>{detail&&<button disabled={detail.blocked} onClick={detail.back}>Breadcrumb: voltar</button>}{children}</WorkspaceContext.Provider>;
}
function Example(){const [open,setOpen]=useState(false);const [filter,setFilter]=useState('');const [busy,setBusy]=useState(false);return <DetailWorkspace label="Detalhes da seleção" list={<><input aria-label="Filtro" value={filter} onChange={e=>setFilter(e.target.value)}/><button onClick={()=>setOpen(true)}>Visualizar</button></>} detail={open?<button onClick={()=>setBusy(v=>!v)}>Alternar operação</button>:null} onBack={()=>setOpen(false)} busy={busy}/>;}
describe('R22 dedicated views',()=>{
 it('replaces the list with a dedicated detail, preserves filters and restores focus on breadcrumb return',()=>{
  render(<Shell><Example/></Shell>);fireEvent.change(screen.getByRole('textbox',{name:'Filtro'}),{target:{value:'Laboratório'}});
  const open=screen.getByRole('button',{name:'Visualizar'});open.focus();fireEvent.click(open);
  expect(screen.getByRole('heading',{name:'Detalhes da seleção'})).toBeTruthy();expect(screen.queryByRole('textbox',{name:'Filtro'})).toBeNull();expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Breadcrumb: voltar'}));expect((screen.getByRole('textbox',{name:'Filtro'}) as HTMLInputElement).value).toBe('Laboratório');expect(document.activeElement).toBe(open);
 });
 it('blocks the detail back controls while an explicit operation is being submitted',()=>{
  render(<Shell><Example/></Shell>);fireEvent.click(screen.getByRole('button',{name:'Visualizar'}));fireEvent.click(screen.getByRole('button',{name:'Alternar operação'}));
  expect((screen.getByRole('button',{name:'Voltar à lista'}) as HTMLButtonElement).disabled).toBe(true);expect((screen.getByRole('button',{name:'Breadcrumb: voltar'}) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button',{name:'Alternar operação'}));fireEvent.click(screen.getByRole('button',{name:'Voltar à lista'}));expect(screen.getByRole('button',{name:'Visualizar'})).toBeTruthy();
 });
 it('mounts tabs on demand and retains the visited form while exposing actual visibility',()=>{
  const record=vi.fn();function Field(){const visible=useWorkspaceVisible();const [text,setText]=useState('');useEffect(()=>{record(visible);},[visible]);return <input aria-label="Descrição" value={text} onChange={e=>setText(e.target.value)}/>;}
  render(<Shell><WorkspaceTabs tabs={[{id:'list',label:'Registros',content:<p>Lista</p>},{id:'form',label:'Configuração',content:<Field/>}]}/></Shell>);
  expect(record).not.toHaveBeenCalled();fireEvent.keyDown(screen.getByRole('tab',{name:'Registros'}),{key:'ArrowRight'});fireEvent.change(screen.getByRole('textbox',{name:'Descrição'}),{target:{value:'Dados'}});expect(record).toHaveBeenLastCalledWith(true);
  fireEvent.click(screen.getByRole('tab',{name:'Registros'}));expect(screen.queryByRole('textbox',{name:'Descrição'})).toBeNull();expect(record).toHaveBeenLastCalledWith(false);
  fireEvent.click(screen.getByRole('tab',{name:'Configuração'}));expect((screen.getByRole('textbox',{name:'Descrição'}) as HTMLInputElement).value).toBe('Dados');
 });
 it('remembers list paging across remounts within the same shell only',()=>{
  function Paging(){const [offset,setOffset]=useRememberedState('offset',0);return <button onClick={()=>setOffset(v=>v+20)}>Página: {offset}</button>;}function Host(){const [visible,setVisible]=useState(true);return <><button onClick={()=>setVisible(v=>!v)}>Alternar lista</button>{visible&&<Paging/>}</>;}
  const first=render(<Shell><Host/></Shell>);fireEvent.click(screen.getByRole('button',{name:'Página: 0'}));fireEvent.click(screen.getByRole('button',{name:'Alternar lista'}));fireEvent.click(screen.getByRole('button',{name:'Alternar lista'}));expect(screen.getByRole('button',{name:'Página: 20'})).toBeTruthy();first.unmount();render(<Shell><Host/></Shell>);expect(screen.getByRole('button',{name:'Página: 0'})).toBeTruthy();
 });
 it('opens scan observations as a dedicated view with the existing authorized query and returns to the record table',async()=>{
  const scan={scan_id:'s1',platform:'WINDOWS',interface_id:'a1',requested_at_utc:'2026-11-24T01:00:00Z',finished_at_utc:'2026-11-24T01:01:00Z',status:'COMPLETED',source:'MANUAL',error_code:null,duration_ms:60000};const page=(items:unknown[])=>({items,total:items.length,limit:10,offset:0});const uiNetworks=vi.fn().mockResolvedValue(page([]));
  Object.defineProperty(window,'etd',{configurable:true,value:{scannerStatus:vi.fn().mockResolvedValue({platform:'WINDOWS',service_available:true,active_scan_id:null,collector_status:'READY',permissions_status:'GRANTED',periodic:{enabled:false,interface_id:null,interval_seconds:180}}),wifiInterfaces:vi.fn().mockResolvedValue([{interface_id:'a1',description:'Adaptador',state:'CONNECTED'}]),uiScans:vi.fn().mockResolvedValue(page([scan])),uiNetworks}});
  render(<Shell><ScanPage administrative refreshSeconds={120} initialScanId={null} onOpenNetwork={vi.fn()}/></Shell>);
  fireEvent.click(await screen.findByRole('button',{name:'Mais ações: Ver observações'}));fireEvent.click(screen.getByRole('button',{name:'Visualizar'}));await waitFor(()=>expect(uiNetworks).toHaveBeenCalledWith({limit:10,offset:0,scan_id:'s1'}));const heading=screen.getByRole('heading',{name:'Detalhes da varredura'});expect(heading).toBeTruthy();const titleLine=heading.parentElement!;const about=within(titleLine).getByRole('button',{name:'Sobre a avaliação'});expect(about).toBeTruthy();expect(screen.getAllByRole('button',{name:'Sobre a avaliação'})).toHaveLength(1);expect(document.querySelector('.etd-monitor-actions .etd-info-trigger')).toBeNull();fireEvent.click(about);expect(screen.getByText('Identificador da varredura')).toBeTruthy();expect(screen.getByText('s1')).toBeTruthy();fireEvent.click(screen.getByRole('button',{name:'Fechar informações'}));expect(screen.queryByRole('table',{name:'Registro das varreduras'})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Voltar à lista'}));expect(screen.getByRole('table',{name:'Registro das varreduras'})).toBeTruthy();
 });
});
