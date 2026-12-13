import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useState } from 'react';
import { DataTable, Pagination } from '../ui/design-system/tables';
import { DetailWorkspace, WorkspaceContext, workspaceDetailPath, type WorkspaceDetail } from '../ui/design-system/workspace';
afterEach(cleanup);
describe('R23.02: visual regressions',()=>{
 it('does not show a redundant zero count or pager',()=>{
  const view=render(<DataTable<{id:string}> toolbar label="Artefatos" rows={[]} rowKey={r=>r.id} columns={[{key:'id',label:'ID',render:r=>r.id}]} />);
  expect(view.container.querySelector('.etd-table-count-footer')).toBeNull();expect(screen.queryByRole('navigation',{name:'Paginação'})).toBeNull();
  view.rerender(<DataTable<{id:string}> toolbar serverPage label="Artefatos" rows={[]} rowKey={r=>r.id} columns={[{key:'id',label:'ID',render:r=>r.id}]} total={0} pagination={<Pagination total={0} limit={10} offset={0} onChange={()=>{}}/>}/>);
  expect(view.container.querySelector('.etd-table-count-footer')).toBeNull();expect(screen.queryByRole('navigation',{name:'Paginação'})).toBeNull();
 });
 it('restores the environment breadcrumb after closing its nested session',()=>{
  function Environment(){const [session,setSession]=useState(false);return <DetailWorkspace label="Sessão" ownHeader list={<button onClick={()=>setSession(true)}>Abrir sessão</button>} detail={session?<button onClick={()=>setSession(false)}>Fechar sessão</button>:null} onBack={()=>setSession(false)}/>;}
  function Host(){const [detail,setDetail]=useState<WorkspaceDetail|null>(null);const [env,setEnv]=useState(false);return <WorkspaceContext.Provider value={{route:'science',setDetail,currentDetail:detail}}><div data-testid="crumb">{workspaceDetailPath(detail).map(x=>x.label).join(' / ')}</div><DetailWorkspace label="Ambiente" ownHeader list={<button onClick={()=>setEnv(true)}>Abrir ambiente</button>} detail={env?<Environment/>:null} onBack={()=>setEnv(false)}/></WorkspaceContext.Provider>;}
  render(<Host/>);fireEvent.click(screen.getByRole('button',{name:'Abrir ambiente'}));expect(screen.getByTestId('crumb').textContent).toBe('Ambiente');fireEvent.click(screen.getByRole('button',{name:'Abrir sessão'}));expect(screen.getByTestId('crumb').textContent).toBe('Ambiente / Sessão');fireEvent.click(screen.getByRole('button',{name:'Fechar sessão'}));expect(screen.getByTestId('crumb').textContent).toBe('Ambiente');
 });
});
