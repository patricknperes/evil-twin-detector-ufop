import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { DataTable, TableText } from '../ui/design-system/tables';
import { AccountMenu } from '../ui/design-system/navigation';
import { RowViewAction } from '../ui/design-system/overlays';
afterEach(cleanup);
describe('R22.07 presentation contracts',()=>{
  it('keeps the full authorized text and column header in the DOM and tooltip',()=>{
    const full='Rede de laboratório com nome longo';
    render(<DataTable label="Redes" rows={[{id:'r',name:full,bssid:'**:**:**:**:44:55'}]} rowKey={r=>r.id} columns={[{key:'name',label:'Identificação completa da rede',render:r=>r.name},{key:'bssid',label:'Identificador',render:r=>r.bssid}]}/>);
    expect(screen.getByText(full).getAttribute('title')).toBe(full);
    expect(screen.getByText('Identificação completa da rede').getAttribute('title')).toBe('Identificação completa da rede');
    expect(screen.getByText('**:**:**:**:44:55').getAttribute('title')).toBe('**:**:**:**:44:55');
    expect(screen.queryByText('00:11:22:33:44:55')).toBeNull();
  });
  it('exposes a clipped value to keyboard focus without duplicating text until opened',()=>{
    const value='Valor completo para consulta';render(<TableText value={value}/>);
    const label=screen.getByText(value);
    Object.defineProperty(label,'clientWidth',{configurable:true,value:40});Object.defineProperty(label,'scrollWidth',{configurable:true,value:160});
    expect(screen.queryByRole('tooltip')).toBeNull();fireEvent.focus(label);
    expect(screen.getByRole('tooltip').textContent).toBe(value);
    fireEvent.keyDown(label,{key:'Escape'});expect(screen.queryByRole('tooltip')).toBeNull();
  });
  it('keeps contextual actions functional inside a text-truncating table',()=>{
    const view=vi.fn();render(<DataTable label="Registros" rows={[{id:'r'}]} rowKey={r=>r.id} columns={[{key:'id',label:'ID',render:r=>r.id},{key:'action',label:'Ações',render:()=> <RowViewAction context="Registro" onSelect={view}/>}]}/>);
    fireEvent.click(screen.getByRole('button',{name:'Mais ações: Registro'}));expect(view).not.toHaveBeenCalled();fireEvent.click(screen.getByRole('button',{name:'Visualizar'}));expect(view).toHaveBeenCalledOnce();
  });
  it('uses the first display-name letter, not the first two email characters',()=>{
    render(<AccountMenu name="Patrick Peres" email="other@example.test" session="Sessão autenticada" accountType="Administrador" onSignOut={vi.fn()}/>);
    const trigger=screen.getByRole('button',{name:'Menu da conta'});
    expect(trigger.querySelector('.etd-account-avatar')?.textContent).toBe('P');
    expect(within(trigger).queryByText('other@example.test')).toBeNull();
    fireEvent.click(trigger);expect(screen.getByText('other@example.test')).toBeTruthy();
  });
});
