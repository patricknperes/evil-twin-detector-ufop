import {afterEach,describe,expect,it,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {DataTable} from '../ui/design-system/tables';
import {FilterButton} from '../ui/design-system/filters';
import {SectionHeader} from '../ui/design-system/SectionHeader';
import {InfoDisclosure} from '../ui/design-system/overlays';
import {NavigationLink,RefreshButton} from '../ui/design-system/actions';
import {ProdFeaturedCard} from '../ui/design-system/ProdFeaturedCard';
import {InlineNotice} from '../ui/design-system/feedback';
import {AccountMenu} from '../ui/design-system/navigation';
afterEach(()=>{cleanup();vi.useRealTimers();});
describe('Shared visual contracts',()=>{
 it('uses the same visible filter label at zero and positive counts',()=>{
   const open=vi.fn();const {rerender}=render(<FilterButton count={0} onClick={open}/>);
   const button=screen.getByRole('button',{name:'Filtrar'});
   expect(button.textContent).toBe('Filtrar');expect(button.querySelector('.etd-filter-count')).toBeNull();
   rerender(<FilterButton count={3} onClick={open}/>);expect(button.textContent).toBe('Filtrar3');fireEvent.click(button);expect(open).toHaveBeenCalledTimes(1);
 });
 it('puts help alongside the heading and navigation in the actions area',()=>{
   const navigate=vi.fn();render(<SectionHeader title="Atividade recente" subtitle="Últimas varreduras" actions={<><InfoDisclosure label="Informações">Ajuda</InfoDisclosure><NavigationLink label="Ver histórico" onClick={navigate}/></>}/>);
   const title=screen.getByRole('heading',{name:'Atividade recente'});expect(title.closest('.etd-page-title-line')?.querySelector('.etd-info-trigger')).toBeTruthy();
   const link=screen.getByRole('button',{name:'Ver histórico'});expect(link.closest('.etd-section-actions')).toBeTruthy();fireEvent.click(link);expect(navigate).toHaveBeenCalledTimes(1);
 });
 it('reserves the lower right action for refresh and disables it during loading',()=>{
   const reload=vi.fn();render(<ProdFeaturedCard title="Histórico" metrics={[{label:'Registros',value:42}]} actions={<RefreshButton loading onClick={reload}/>}><div className="etd-tabs" role="tablist"><button role="tab">Análises</button></div></ProdFeaturedCard>);
   const button=screen.getByRole('button',{name:'Atualizar'}) as HTMLButtonElement;expect(button.closest('.etd-featured-reload')).toBeTruthy();expect(button.disabled).toBe(true);fireEvent.click(button);expect(reload).not.toHaveBeenCalled();expect(screen.getByText('42').closest('.etd-featured-main')).toBeTruthy();
 });
 it('keeps the profile accessible without a hover tooltip',()=>{
   render(<AccountMenu name="Conta de teste" email="test@example.test" session="Sessão autenticada" accountType="Administrador" onSignOut={()=>{}}/>);
   fireEvent.click(screen.getByRole('button',{name:'Menu da conta'}));const role=screen.getByRole('img',{name:'Administrador'});expect(role.hasAttribute('title')).toBe(false);expect(role.hasAttribute('tabindex')).toBe(false);fireEvent.mouseEnter(role);expect(screen.queryByRole('tooltip')).toBeNull();
 });
 it('keeps scientific notices visible without an expiry timer',()=>{
   vi.useFakeTimers();render(<InlineNotice tone="warning">Não confirma ataques nem garante segurança.</InlineNotice>);act(()=>vi.advanceTimersByTime(30000));expect(screen.getByText('Não confirma ataques nem garante segurança.').closest('.etd-inline-notice')).toBeTruthy();
 });
 it('searches loaded rows before pagination and excludes hidden values',()=>{
   vi.useFakeTimers();const rows=Array.from({length:12},(_,i)=>({id:`Registro ${i+1}`,private:'segredo'}));const columns=[{key:'id',label:'Registro',render:(row:typeof rows[number])=>row.id},{key:'private',label:'Interno',defaultHidden:true,render:(row:typeof rows[number])=>row.private}];render(<DataTable toolbar label="Lista" rows={rows} columns={columns} rowKey={r=>r.id}/>);
   const search=screen.getByRole('searchbox');expect(screen.queryByText('Registro 12')).toBeNull();fireEvent.change(search,{target:{value:'Registro 12'}});act(()=>vi.advanceTimersByTime(300));expect(screen.getByText('Registro 12')).toBeTruthy();expect(screen.queryByText('Registro 1')).toBeNull();fireEvent.change(search,{target:{value:'segredo'}});act(()=>vi.advanceTimersByTime(300));expect(screen.getByText('Nenhum registro encontrado')).toBeTruthy();
 });
 it('does not pretend to search a remote page without a supported query',()=>{
   render(<DataTable toolbar serverPage label="Lista" rows={[{id:'r1'}]} columns={[{key:'id',label:'ID',render:r=>r.id}]} rowKey={r=>r.id}/>);expect(screen.queryByRole('searchbox')).toBeNull();
 });
});
