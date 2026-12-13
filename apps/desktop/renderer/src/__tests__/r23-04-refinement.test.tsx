import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { ConfirmDialog, Dialog, InfoDisclosure, NoticeGroup } from '../ui/design-system/overlays';
import { SectionHeader } from '../ui/design-system/SectionHeader';
import { WorkspaceContext, WorkspaceTabs, type WorkspaceDetail } from '../ui/design-system/workspace';
import { installDialogTestShim } from './r21-dialog-setup';
installDialogTestShim();afterEach(cleanup);

describe('R23.04 — refinamentos compartilhados',()=>{
 it('groups notices and preserves the exact text, without automatic actions',()=>{
   render(<NoticeGroup items={[{title:'Controle do teste',content:'Aviso integral de acesso único',warning:true},{title:'Bloqueio',content:'Dataset necessário'}]}/>);
   expect(screen.queryByText('Dataset necessário')).toBeNull();
   fireEvent.click(screen.getByRole('button',{name:'Avisos (2)'}));
   const d=screen.getByRole('dialog',{name:'Avisos e informações'});
   expect(d.parentElement).toBe(document.body);
   expect(within(d).getByText('Aviso integral de acesso único')).toBeTruthy();
   expect(within(d).getByText('Dataset necessário')).toBeTruthy();
   fireEvent.click(within(d).getByRole('button',{name:/^Fechar$/}));
   expect(screen.queryByText('Dataset necessário')).toBeNull();
 });
 it('keeps a single informational disclosure and groups adjacent header help',()=>{
   const view=render(<SectionHeader title="Requisitos" actions={<InfoDisclosure label="Primeiro">Texto A</InfoDisclosure>}/>);
   expect(screen.getByRole('button',{name:'Primeiro'})).toBeTruthy();
   view.rerender(<SectionHeader title="Requisitos" actions={<><InfoDisclosure label="Primeiro">Texto A</InfoDisclosure><InfoDisclosure label="Segundo">Texto B</InfoDisclosure></>}/>);
   fireEvent.click(screen.getByRole('button',{name:'Avisos (2)'}));
   expect(within(screen.getByRole('dialog',{name:'Avisos e informações'})).getByText('Texto B')).toBeTruthy();
 });
 it('keeps nested confirmation content in the body and never confirms on cancel',()=>{
   const confirmed=vi.fn();
   function Host(){const [open,setOpen]=useState(false);const [confirm,setConfirm]=useState(false);return <><button onClick={()=>setOpen(true)}>Experimento atual</button><Dialog open={open} title="Experimento atual" onOpenChange={setOpen}><button onClick={()=>setConfirm(true)}>Novo experimento</button></Dialog><ConfirmDialog open={confirm} title="Iniciar novo experimento?" description="A seleção será limpa." emphasis="Nova preparação" onOpenChange={setConfirm} onConfirm={()=>{confirmed();setConfirm(false);setOpen(false);}}/></>;}
   render(<Host/>);fireEvent.click(screen.getByRole('button',{name:'Experimento atual'}));fireEvent.click(screen.getByRole('button',{name:'Novo experimento'}));
   let d=screen.getByRole('dialog',{name:'Iniciar novo experimento?'});expect(within(d).getByText('A seleção será limpa.').closest('.etd-dialog-body')).toBeTruthy();
   fireEvent.click(within(d).getByRole('button',{name:'Cancelar'}));expect(confirmed).not.toHaveBeenCalled();
   fireEvent.click(within(screen.getByRole('dialog',{name:'Experimento atual'})).getByRole('button',{name:'Novo experimento'}));d=screen.getByRole('dialog',{name:'Iniciar novo experimento?'});fireEvent.click(within(d).getByRole('button',{name:'Confirmar'}));expect(confirmed).toHaveBeenCalledTimes(1);
 });
 it('marks the selected tool after reopening and keeps the original icon',()=>{
   function Host(){const [value,setValue]=useState('model');const [,setDetail]=useState<WorkspaceDetail|null>(null);return <WorkspaceContext.Provider value={{route:'model',setDetail}}><WorkspaceTabs tabs={[{id:'config',label:'Configuração',content:'Configuração'},{id:'other',label:'Modelo local e ferramentas',content:value}]} group={{id:'other',label:'Modelo local e ferramentas',value,onChange:setValue,options:[{id:'model',label:'Modelo local'},{id:'research',label:'Pesquisa'}]}}/></WorkspaceContext.Provider>;}
   render(<Host/>);const trigger=screen.getByRole('button',{name:'Modelo local e ferramentas'});
   fireEvent.click(trigger);expect(trigger.getAttribute('aria-expanded')).toBe('true');fireEvent.click(screen.getByRole('button',{name:'Pesquisa'}));expect(trigger.getAttribute('aria-expanded')).toBe('false');
   fireEvent.click(trigger);const selected=screen.getByRole('button',{name:'Pesquisa'});expect(selected.getAttribute('aria-current')).toBe('page');expect(selected.querySelectorAll('svg')).toHaveLength(2);expect(screen.getByRole('button',{name:'Modelo local'}).getAttribute('aria-current')).toBeNull();
 });
});
