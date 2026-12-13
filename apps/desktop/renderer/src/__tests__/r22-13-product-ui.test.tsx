import {afterEach,describe,expect,it,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import {useState} from 'react';
import {PageTitle} from '../ui/design-system/PageTitle';
import {Tabs} from '../ui/design-system/navigation';
import {FilterDialog,filterCount} from '../ui/design-system/filters';
import {ToastProvider,useToast} from '../ui/design-system/feedback';
import {Input} from '../ui/design-system/fields';
import {installDialogTestShim} from './r21-dialog-setup';
installDialogTestShim();
afterEach(()=>{cleanup();vi.useRealTimers();});
describe('Shared desktop product presentation',()=>{
 it('renders one title and uses the existing accessible tablist inside the contextual header',()=>{
  function Example(){const [value,setValue]=useState('a');return <Tabs featured={{title:'Histórico',metrics:[{label:'Registros',value:12}]}} tabs={[{id:'a',label:'Análises',content:<p>Primeira consulta</p>},{id:'b',label:'Varreduras',content:<p>Segunda consulta</p>}]} value={value} onChange={setValue}/>;}
  const {container}=render(<Example/>);expect(screen.getAllByRole('heading',{name:'Histórico'})).toHaveLength(1);
  const bar=screen.getByRole('tablist');expect(bar.closest('.etd-featured-card')).toBeTruthy();expect(screen.getAllByRole('tablist')).toHaveLength(1);
  expect(container.querySelector('.etd-featured-pattern')?.getAttribute('aria-hidden')).toBe('true');expect(screen.getByText('12')).toBeTruthy();
  fireEvent.keyDown(screen.getByRole('tab',{name:'Análises'}),{key:'ArrowRight'});expect(screen.getByRole('tab',{name:'Varreduras'}).getAttribute('aria-selected')).toBe('true');expect(screen.getByText('Segunda consulta')).toBeTruthy();
 });
 it('renders optional page title actions without creating a second heading',()=>{
  render(<PageTitle title="Coleta científica" actions={<button>Atualizar</button>} status={<span>Treinamento bloqueado</span>}/>);
  expect(screen.getAllByRole('heading')).toHaveLength(1);expect(screen.getByRole('button',{name:'Atualizar'})).toBeTruthy();expect(screen.getByText('Treinamento bloqueado')).toBeTruthy();
 });
 it('counts applied criteria and excludes external search and paging controls',()=>{
  expect(filterCount({status:'COMPLETED',type:'',date:null,query:'Lab',search:'external',page:2,offset:10,sort:'asc',choices:[]})).toBe(2);
  expect(filterCount({status:' ',choices:[],flag:false})).toBe(0);
 });
 it('does not apply filter edits or clearing until the results button is used',()=>{
  const apply=vi.fn();function Example(){const [applied,setApplied]=useState('Lab');const [draft,setDraft]=useState(applied);return <FilterDialog count={Number(Boolean(applied))} onResetDraft={()=>setDraft(applied)} onApply={()=>{setApplied(draft);apply(draft);}} onClearDraft={()=>setDraft('')} onClearApplied={()=>{throw Error('Unexpected immediate clear');}}><Input label="SSID" value={draft} onChange={e=>setDraft(e.target.value)}/></FilterDialog>;}
  render(<Example/>);const trigger=screen.getByRole('button',{name:'Filtrar'});expect(trigger.textContent).toBe('Filtrar1');fireEvent.click(trigger);
  const dialog=screen.getByRole('dialog',{name:'Filtrar'});fireEvent.click(within(dialog).getByRole('button',{name:'Limpar filtros'}));expect(apply).not.toHaveBeenCalled();expect(trigger.textContent).toBe('Filtrar1');
  fireEvent.click(within(dialog).getByRole('button',{name:'Fechar diálogo'}));fireEvent.click(trigger);expect((screen.getByLabelText('SSID') as HTMLInputElement).value).toBe('Lab');
  fireEvent.click(screen.getByRole('button',{name:'Limpar filtros'}));fireEvent.click(screen.getByRole('button',{name:'Ver resultados'}));expect(apply).toHaveBeenCalledWith('');expect(trigger.textContent).toBe('Filtrar');
 });
 it('pauses and automatically dismisses notifications without changing persistent content',()=>{
  vi.useFakeTimers();function Example(){const {notify}=useToast();return <><p>Conteúdo permanente</p><button onClick={()=>notify({title:'Operação concluída',tone:'success'})}>Executar</button></>;}
  const {container}=render(<ToastProvider><Example/></ToastProvider>);fireEvent.click(screen.getByRole('button',{name:'Executar'}));expect(container.querySelector('.etd-toast')).toBeNull();const toast=screen.getByRole('status').closest('.etd-toast')!;expect(toast).toBeTruthy();expect(toast.closest('.etd-toast-area')?.parentElement).toBe(document.body);
  act(()=>vi.advanceTimersByTime(1000));fireEvent.mouseEnter(toast);act(()=>vi.advanceTimersByTime(6000));expect(screen.getByText('Operação concluída')).toBeTruthy();fireEvent.mouseLeave(toast);act(()=>vi.advanceTimersByTime(3000));expect(toast.getAttribute('data-leaving')).toBe('true');act(()=>vi.advanceTimersByTime(180));expect(screen.queryByText('Operação concluída')).toBeNull();expect(screen.getByText('Conteúdo permanente')).toBeTruthy();
 });
});
