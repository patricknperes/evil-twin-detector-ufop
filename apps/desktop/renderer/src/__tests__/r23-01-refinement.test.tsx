import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { initialNavigation, openContext, returnContext, validContext, visit } from '../app/contextNavigation';
import { DataTable, Pagination } from '../ui/design-system/tables';
import { DetailWorkspace, WorkspaceContext, useCurrentWorkspaceDetail, useRememberedState, type WorkspaceDetail } from '../ui/design-system/workspace';
afterEach(cleanup);
describe('R23.01 — contexto e componentes compartilhados',()=>{
  it('returns to the exact origin, including nested details and saved scroll',()=>{
    const root=visit(initialNavigation,'dashboard');
    const scan=openContext(root,'scan','scan-1',{scroll:240});
    const network=openContext(scan,'networks','obs-1',{detailLabel:'Detalhes da varredura',scroll:320});
    const nested=openContext(network,'networks','obs-2',{detailLabel:'Detalhes da rede',scroll:120});
    expect(returnContext(nested).frame.networkId).toBe('obs-1');
    expect(returnContext(nested).frame.scroll).toBe(120);
    expect(returnContext(nested,1).frame.scanId).toBe('scan-1');
    expect(returnContext(nested,0).frame.key).toBe(root.frame.key);
    expect(returnContext(nested,0).trail).toEqual([]);
  });
  it('drops inaccessible destinations and never follows an invalid breadcrumb',()=>{
    const start=visit(initialNavigation,'science');
    const next=openContext(start,'networks','obs-1',{scroll:4});
    expect(validContext(next,['dashboard','networks']).trail).toEqual([]);
    expect(validContext(next,['dashboard']).frame.route).toBe('dashboard');
    expect(returnContext(start,-1)).toBe(start);
  });
  it('separates independent navigation entries and restores previous inputs',()=>{
    const memory=new Map<string,unknown>();
    function Value(){const [value,setValue]=useRememberedState('query','');return <input aria-label="Pesquisa" value={value} onChange={e=>setValue(e.target.value)}/>;}
    function Host({frameKey}:{frameKey:number}){const [,setDetail]=useState<WorkspaceDetail|null>(null);return <WorkspaceContext.Provider value={{route:'networks',setDetail,memory,frameKey}}><Value key={frameKey}/></WorkspaceContext.Provider>;}
    const ui=render(<Host frameKey={1}/>);fireEvent.change(screen.getByRole('textbox'),{target:{value:'Rede A'}});ui.rerender(<Host frameKey={2}/>);expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('');fireEvent.change(screen.getByRole('textbox'),{target:{value:'Rede B'}});ui.rerender(<Host frameKey={1}/>);expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('Rede A');
  });
  it('displays the shared count footer without unnecessary pagination',()=>{
    const rows=Array.from({length:9},(_,i)=>({id:String(i)}));
    const {container}=render(<DataTable toolbar rows={rows} label="Registros" rowKey={r=>r.id} columns={[{key:'id',label:'ID',render:r=>r.id}]}/>);
    expect(container.querySelector('.etd-table-count-footer')?.textContent).toBe('9 registros');expect(screen.queryByRole('navigation',{name:'Paginação'})).toBeNull();
  });
  it('keeps page-size control when 15 records fit into 20',()=>{
    render(<Pagination total={15} offset={0} limit={20} onChange={()=>{}} onLimitChange={()=>{}}/>);expect(screen.getByRole('navigation',{name:'Paginação'})).toBeTruthy();
  });
  it('publishes detail state so laboratory chrome disappears and returns',()=>{
    function Stage(){const active=useCurrentWorkspaceDetail();const [open,setOpen]=useState(false);return <>{!active&&<h2>Fluxo científico</h2>}<DetailWorkspace ownHeader label="Ambiente" list={<button onClick={()=>setOpen(true)}>Abrir ambiente</button>} detail={open?<button onClick={()=>setOpen(false)}>Fechar ambiente</button>:null} onBack={()=>setOpen(false)}/></>;}
    function Host(){const [currentDetail,setDetail]=useState<WorkspaceDetail|null>(null);return <WorkspaceContext.Provider value={{route:'science',setDetail,currentDetail}}><Stage/></WorkspaceContext.Provider>;}
    render(<Host/>);fireEvent.click(screen.getByRole('button',{name:'Abrir ambiente'}));expect(screen.queryByRole('heading',{name:'Fluxo científico'})).toBeNull();fireEvent.click(screen.getByRole('button',{name:'Fechar ambiente'}));expect(screen.getByRole('heading',{name:'Fluxo científico'})).toBeTruthy();
  });
});
