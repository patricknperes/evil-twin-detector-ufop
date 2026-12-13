import {afterEach,describe,expect,it,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import {useState} from 'react';
import {ProdFeaturedCard} from '../ui/design-system/ProdFeaturedCard';
import {AccountMenu} from '../ui/design-system/navigation';
import {InfoTooltip} from '../ui/design-system/overlays';
import {RefreshButton} from '../ui/design-system/actions';
import {DataTable,TableSearch} from '../ui/design-system/tables';
import {FilterButton} from '../ui/design-system/filters';
import {themeVariables} from '../ui/tokens/theme';

afterEach(()=>{cleanup();vi.useRealTimers();});
describe('Shared layout and account presentation',()=>{
 it('separates contextual status, title, indicators and actions without duplicating a heading',()=>{
  const {container}=render(<ProdFeaturedCard title="Administração" eyebrow="Perfil administrativo" status={<span>MFA verificado</span>} metrics={[{label:'Registros',value:2}]} actions={<RefreshButton label="Revalidar acesso" onClick={()=>{}}/>}/>);
  expect(screen.getAllByRole('heading',{name:'Administração'})).toHaveLength(1);
  expect(screen.getByText('MFA verificado').closest('.etd-featured-context')).toBeTruthy();
  expect(screen.getByText('2').closest('.etd-featured-metrics')).toBeTruthy();
  expect(screen.getByRole('button',{name:'Revalidar acesso'}).closest('.etd-featured-actions')).toBeTruthy();
  expect(container.querySelector('.etd-feature-marker')).toBeTruthy();
 });
 it('keeps the role icon next to the name and removes only the redundant authenticated-session text',()=>{
  const {rerender}=render(<AccountMenu name="Conta de teste" email="test@example.test" session="Sessão autenticada" accountType="Administrador" onSignOut={()=>{}}/>);
  fireEvent.click(screen.getByRole('button',{name:'Menu da conta'}));
  const menu=document.querySelector('.etd-account-menu') as HTMLElement;
  const icon=within(menu).getByRole('img',{name:'Administrador'});
  expect(icon.closest('.etd-account-menu-identity')).toBeTruthy();expect(icon.classList.contains('etd-account-profile-admin')).toBe(true);
  expect(within(menu).queryByText('Sessão autenticada')).toBeNull();expect(within(menu).getByText('test@example.test')).toBeTruthy();
  rerender(<AccountMenu name="Conta de teste" email="test@example.test" session="Sessão local limitada (sem internet)" accountType="Usuário comum" onSignOut={()=>{}}/>);
  expect(within(menu).getByRole('img',{name:'Usuário comum'}).classList.contains('etd-account-profile-admin')).toBe(false);
  expect(within(menu).getByText('Sessão local limitada (sem internet)')).toBeTruthy();
 });
 it('keeps search and filter on the left and refresh after column and density tools',()=>{
  const {container}=render(<DataTable toolbar label="Registros" columns={[{key:'id',label:'ID',render:r=>r.id}]} rows={[{id:'r1'}]} rowKey={r=>r.id} toolbarContent={<><RefreshButton/><TableSearch value="" onSearch={()=>{}}/><FilterButton count={2} onClick={()=>{}}/></>}/>);
  expect(screen.getByRole('searchbox').closest('.etd-table-toolbar-left')).toBeTruthy();
  expect(screen.getByRole('button',{name:'Filtrar'}).closest('.etd-table-toolbar-left')).toBeTruthy();
  const right=container.querySelector('.etd-table-toolbar-right')!;
  expect(right.lastElementChild).toBe(screen.getByRole('button',{name:'Atualizar'}));
  expect(within(right as HTMLElement).getByRole('button',{name:'Colunas visíveis'})).toBeTruthy();
 });
 it('commits only the latest search after typing and supports clearing',()=>{
  vi.useFakeTimers();const onSearch=vi.fn();function Demo(){const [value,setValue]=useState('');return <TableSearch value={value} onSearch={q=>{setValue(q);onSearch(q);}}/>;}
  render(<Demo/>);const input=screen.getByRole('searchbox');fireEvent.change(input,{target:{value:'L'}});act(()=>vi.advanceTimersByTime(150));fireEvent.change(input,{target:{value:'Lab'}});act(()=>vi.advanceTimersByTime(299));expect(onSearch).not.toHaveBeenCalled();act(()=>vi.advanceTimersByTime(1));expect(onSearch).toHaveBeenCalledWith('Lab');
  fireEvent.change(input,{target:{value:''}});act(()=>vi.advanceTimersByTime(300));expect(onSearch).toHaveBeenLastCalledWith('');
 });
 it('shows contextual text on hover and preserves the click disclosure',()=>{
  render(<InfoTooltip label="Informações: Operação" text="Informação complementar"/>);const trigger=screen.getByRole('button',{name:'Informações: Operação'});
  expect(screen.queryByText('Informação complementar')).toBeNull();fireEvent.mouseEnter(trigger);expect(screen.getByRole('tooltip').textContent).toBe('Informação complementar');
  fireEvent.click(trigger);expect(screen.queryByRole('tooltip')).toBeNull();expect(screen.getByText('Informação complementar')).toBeTruthy();
  fireEvent.keyDown(screen.getByRole('button',{name:'Fechar informações'}),{key:'Escape'});expect(screen.queryByText('Informação complementar')).toBeNull();
 });
 it('uses the existing semantic colors and consolidated sizing in both themes',()=>{
  for(const mode of ['light','dark'] as const){const vars=themeVariables(mode);expect(vars['--etd-spacing-page']).toBe('40px');expect(vars['--etd-spacing-bottom']).toBe('64px');expect(vars['--etd-type-h1-size']).toBe('1.5rem');expect(vars['--etd-body-size']).toBe('0.875rem');expect(vars['--etd-info']).toBeTruthy();}
 });
});
