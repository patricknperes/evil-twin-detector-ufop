import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BackIconButton, FloatingAddButton } from '../ui/design-system/actions';
import { InfoDisclosure, RowViewAction } from '../ui/design-system/overlays';
import { FilterButton } from '../ui/design-system/filters';
import { DataTable, Pagination } from '../ui/design-system/tables';
import { StatusBadge } from '../ui/design-system/feedback';
afterEach(cleanup);
describe('R22.04 compact component contracts',()=>{
  it('keeps filter action accessible and shows only the count with active filters',()=>{
    const open=vi.fn();render(<FilterButton count={2} onClick={open}/>);
    const button=screen.getByRole('button',{name:'Filtrar'});
    expect(button.textContent).toBe('Filtrar2');expect(button.title).toContain('2');
    fireEvent.click(button);expect(open).toHaveBeenCalledTimes(1);
  });
  it('selects an actual backend offset and displays the final partial page',()=>{
    const change=vi.fn();const {rerender}=render(<Pagination total={836} offset={0} limit={10} onChange={change}/>);
    fireEvent.click(screen.getByRole('button',{name:'Selecionar página'}));
    expect(change).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'84'}));expect(change).toHaveBeenCalledTimes(1);expect(change).toHaveBeenCalledWith(830);
    rerender(<Pagination total={836} offset={830} limit={10} onChange={change}/>);
    expect(screen.getByText('831 - 836 de 836')).toBeTruthy();expect((screen.getByRole('button',{name:'Próxima'}) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button',{name:'Anterior'}));expect(change).toHaveBeenLastCalledWith(820);
  });
  it('omits the visible action header and does not invoke view until selected',()=>{
    const view=vi.fn();render(<DataTable label="Lista" rows={[{id:'r1'}]} rowKey={r=>r.id} columns={[{key:'id',label:'Registro',render:r=>r.id},{key:'action',label:'Ação',render:()=> <RowViewAction context="Registro" onSelect={view}/>}]}/>);
    expect(screen.getByRole('columnheader',{name:'Ações do registro'}).textContent).toBe('');
    const menu=screen.getByRole('button',{name:'Mais ações: Registro'});fireEvent.click(menu);expect(view).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'Visualizar'}));expect(view).toHaveBeenCalledTimes(1);
  });
  it('reveals information on demand and closes it with Escape',()=>{
    render(<InfoDisclosure label="Informações científicas">Não comprova legitimidade.</InfoDisclosure>);
    expect(screen.queryByText('Não comprova legitimidade.')).toBeNull();const trigger=screen.getByRole('button',{name:'Informações científicas'});
    fireEvent.click(trigger);expect(screen.getByText('Não comprova legitimidade.')).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('button',{name:'Fechar informações'}),{key:'Escape'});expect(screen.queryByText('Não comprova legitimidade.')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
  it('preserves disabled creation actions and the accessible return control',()=>{
    const add=vi.fn(),back=vi.fn();render(<><FloatingAddButton disabled onClick={add}>Novo ambiente</FloatingAddButton><BackIconButton onClick={back}/></>);
    fireEvent.click(screen.getByRole('button',{name:'Novo ambiente'}));expect(add).not.toHaveBeenCalled();
    const close=screen.getByRole('button',{name:'Voltar à lista'});expect(close.textContent).toBe('');fireEvent.click(close);expect(back).toHaveBeenCalledTimes(1);
  });
  it('keeps neutral security classification and its explanation accessible',()=>{
    render(<StatusBadge tone="neutral" description="A identidade da rede não foi comprovada.">Não verificada</StatusBadge>);
    const tag=screen.getByText('Não verificada');expect(tag.getAttribute('tabindex')).toBe('0');expect(tag.getAttribute('aria-describedby')).toBeTruthy();
    expect(tag.className).toContain('etd-tone-neutral');
  });
});
