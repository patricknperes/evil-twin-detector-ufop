import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { DataTable, Pagination, type Column } from '../ui/design-system/tables';
import { FilterDialog } from '../ui/design-system/filters';
import { useState } from 'react';
import { installDialogTestShim } from './r21-dialog-setup';
installDialogTestShim();
afterEach(cleanup);
const rows=Array.from({length:23},(_,i)=>({id:`r${i+1}`,label:`Registro ${i+1}`}));
const columns:Column<(typeof rows)[number]>[]=[{key:'label',label:'Registro',render:r=>r.label}];
describe('R22.02 shared table pagination',()=>{
 it('shows exactly ten local rows and every remaining record through paging',()=>{
  render(<DataTable toolbar label="Registros" rows={rows} columns={columns} rowKey={r=>r.id}/>);
  const table=screen.getByRole('table',{name:'Registros'});
  expect(within(table).getAllByRole('row')).toHaveLength(11);
  expect(within(table).queryByText('Registro 11')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Próxima'}));
  expect(within(table).getByText('Registro 11')).toBeTruthy();
  expect(within(table).getAllByRole('row')).toHaveLength(11);
  fireEvent.click(screen.getByRole('button',{name:'Próxima'}));
  expect(within(table).getAllByRole('row')).toHaveLength(4);
  expect(within(table).getByText('Registro 23')).toBeTruthy();
 });
 it('uses the Front page-size menu and resets the local offset without losing records',()=>{
  render(<DataTable toolbar label="Registros" rows={rows} columns={columns} rowKey={r=>r.id}/>);
  const table=screen.getByRole('table',{name:'Registros'});
  fireEvent.click(screen.getByRole('button',{name:'Próxima'}));
  expect(within(table).getByText('Registro 11')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Registros por página'}));
  for(const n of [10,20,30])expect(screen.getByRole('button',{name:String(n)})).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'20'}));
  expect(within(table).getAllByRole('row')).toHaveLength(21);
  expect(within(table).getByText('Registro 1')).toBeTruthy();
  expect(screen.getByText('1 - 20 de 23')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Próxima'}));
  expect(within(table).getByText('Registro 23')).toBeTruthy();
  expect(screen.getByText('21 - 23 de 23')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Registros por página'}));
  fireEvent.click(screen.getByRole('button',{name:'30'}));
  expect(within(table).getAllByRole('row')).toHaveLength(24);
  expect(screen.getByText('1 - 23 de 23')).toBeTruthy();
  expect((screen.getByRole('button',{name:'Próxima'}) as HTMLButtonElement).disabled).toBe(true);
 });
 it('does not create local pagination for a server page',()=>{
  render(<DataTable serverPage toolbar label="Página do servidor" total={23} rows={rows.slice(10,20)} columns={columns} rowKey={r=>r.id}/>);
  expect(screen.getByText('Registro 11')).toBeTruthy();
  expect(screen.queryByText(/23 no total/)).toBeNull(); // total appears in the caller-owned paginator
  expect(screen.queryByText(/registro\(s\) nesta página/)).toBeNull();
  expect(screen.queryByRole('navigation',{name:'Paginação'})).toBeNull();
 });
 it('keeps the shared count footer for a complete server result without pagination',()=>{
  const {container}=render(<DataTable serverPage toolbar label="Resultado completo" total={9} rows={rows.slice(0,9)} columns={columns} rowKey={r=>r.id}/>);
  expect(container.querySelector('.etd-table-count-footer')?.textContent).toBe('9 registros');
  expect(screen.queryByRole('navigation',{name:'Paginação'})).toBeNull();
 });
 it('keeps a single count footer when the integrated server paginator is hidden',()=>{
  const {container}=render(<DataTable serverPage toolbar label="Página única" rows={rows.slice(0,9)} columns={columns} rowKey={r=>r.id} pagination={<Pagination total={9} offset={0} limit={10} onChange={vi.fn()}/>}/>);
  expect(container.querySelectorAll('.etd-table-count-footer')).toHaveLength(1);
  expect(screen.getByText('9 registros')).toBeTruthy();
  expect(screen.queryByRole('navigation',{name:'Paginação'})).toBeNull();
 });
 it('does not infer an authoritative total for a server slice without a paginator',()=>{
  const {container}=render(<DataTable serverPage toolbar label="Total desconhecido" rows={rows.slice(10,20)} columns={columns} rowKey={r=>r.id}/>);
  expect(container.querySelector('.etd-table-count-footer')).toBeNull();
  expect(screen.getByText('Registro 11')).toBeTruthy();
  expect(screen.queryByRole('navigation',{name:'Paginação'})).toBeNull();
 });
 it('keeps filter controls in the table toolbar even when no results are available',()=>{
  const apply=vi.fn();
  render(<DataTable serverPage toolbar label="Consulta" total={0} rows={[]} columns={columns} rowKey={r=>r.id} toolbarContent={<FilterDialog count={0} onResetDraft={()=>{}} onApply={apply} onClearDraft={()=>{}} onClearApplied={()=>{}}><p>Critério</p></FilterDialog>}/>);
  const button=screen.getByRole('button',{name:'Filtrar'});expect(button.closest('.etd-table-toolbar')).toBeTruthy();
  fireEvent.click(button);expect(screen.getByRole('dialog',{name:'Filtrar'})).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Ver resultados'}));expect(apply).toHaveBeenCalledTimes(1);
 });
 it('selects only the ten visible local rows and retains other-page selections',()=>{
  function Fixture(){const [keys,setKeys]=useState(['outside']);return <><DataTable label="Seleção" rows={rows} columns={columns} rowKey={r=>r.id} selection={{keys,onChange:setKeys}}/><output>{keys.length}</output></>;}
  const {container}=render(<Fixture/>);fireEvent.click(screen.getByRole('checkbox',{name:'Selecionar registros desta página'}));expect(container.querySelector('output')?.textContent).toBe('11');
  fireEvent.click(screen.getByRole('button',{name:'Próxima'}));fireEvent.click(screen.getByRole('checkbox',{name:'Selecionar registros desta página'}));expect(container.querySelector('output')?.textContent).toBe('21');
 });
});
