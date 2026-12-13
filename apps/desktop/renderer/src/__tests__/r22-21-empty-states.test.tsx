import {afterEach,describe,expect,it,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {EmptyState} from '../ui/design-system/surfaces';
import {MonitoringEmpty} from '../ui/design-system/monitoring';
import {DataTable, type Column} from '../ui/design-system/tables';
import type {EmptyIllustrationId} from '../ui/design-system/EmptyIllustration';
afterEach(()=>{cleanup();vi.useRealTimers();});
const ids:EmptyIllustrationId[]=['search','networks','scans','history','experimental','alerts'];
const columns:Column<{id:string;name:string}>[]=[{key:'name',label:'Nome',render:row=>row.name}];
const rows=[{id:'1',name:'Rede A'}];
describe('AF133 illustrated table empty states',()=>{
 it('provides all six matched theme asset pairs as decorative images',()=>{
  const {container}=render(<>{ids.map(id=><EmptyState key={id} illustration={id} title={id}/>)}</>);
  for(const id of ids){const art=container.querySelector(`[data-empty-art="${id}"]`)!;expect(art).toBeTruthy();expect(art.getAttribute('aria-hidden')).toBe('true');const imgs=art.querySelectorAll('img');expect(imgs).toHaveLength(2);expect(imgs[0].getAttribute('src')).not.toBe(imgs[1].getAttribute('src'));expect(imgs[0].alt).toBe('');expect(imgs[1].alt).toBe('');}
 });
 it('retains the original icon for errors, permissions and unmodified empty states',()=>{
  const {container,rerender}=render(<EmptyState kind="error" illustration="search" title="Falha"/>);expect(container.querySelector('[data-empty-art]')).toBeNull();expect(container.querySelector('svg')).toBeTruthy();expect(screen.getByText('Falha')).toBeTruthy();rerender(<EmptyState kind="permission" illustration="history"/>);expect(container.querySelector('[data-empty-art]')).toBeNull();rerender(<EmptyState/>);expect(container.querySelector('[data-empty-art]')).toBeNull();
 });
 it('uses the history artwork in the existing monitoring wrapper and preserves its text',()=>{
  const {container}=render(<MonitoringEmpty illustration="history">Nenhuma outra observação</MonitoringEmpty>);expect(container.querySelector('[data-empty-art="history"]')).toBeTruthy();expect(screen.getByText('Nenhuma outra observação')).toBeTruthy();expect(screen.getByRole('status')).toBeTruthy();
 });
 it('changes only the empty state when locally filtering a populated table',()=>{
  vi.useFakeTimers();const {container}=render(<DataTable toolbar label="Redes" rows={rows} columns={columns} rowKey={r=>r.id}/>);expect(screen.getByText('Rede A')).toBeTruthy();expect(container.querySelector('[data-empty-art]')).toBeNull();fireEvent.change(screen.getByRole('searchbox'),{target:{value:'Inexistente'}});act(()=>vi.advanceTimersByTime(300));expect(container.querySelector('[data-empty-art="search"]')).toBeTruthy();expect(screen.getByText('Nenhum registro encontrado')).toBeTruthy();fireEvent.change(screen.getByRole('searchbox'),{target:{value:''}});act(()=>vi.advanceTimersByTime(300));expect(screen.getByText('Rede A')).toBeTruthy();expect(container.querySelector('[data-empty-art]')).toBeNull();
 });
 it('does not confuse a loading or failed table with a successful empty response',()=>{
  const props={label:'Redes',rows:[],columns,rowKey:(r:{id:string})=>r.id,empty:<MonitoringEmpty illustration="networks">Nenhuma rede</MonitoringEmpty>};const {container,rerender}=render(<DataTable {...props} loading/>);expect(container.querySelector('[data-empty-art]')).toBeNull();rerender(<DataTable {...props} error="Falha de consulta"/>);expect(container.querySelector('[data-empty-art]')).toBeNull();expect(screen.getByText('Falha de consulta')).toBeTruthy();rerender(<DataTable {...props}/>);expect(container.querySelector('[data-empty-art="networks"]')).toBeTruthy();
 });
});
