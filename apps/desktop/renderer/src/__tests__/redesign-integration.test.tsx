import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthStatus } from '@etd/contracts';
import { App } from '../App';
import { AppProviders } from '../app/AppProviders';
const original = Object.getOwnPropertyDescriptor(window,'etd');
const base: AuthStatus = {mode:'AUTHENTICATED',account:{id:'account-a',email:'a@example.invalid',display_name:'Conta A'},role:'USER',verified_at_utc:null,offline_trust_until_utc:null,reason_code:null};
const signedOut: AuthStatus = {...base,mode:'SIGNED_OUT',account:null};
const empty = {items:[],total:0,limit:20,offset:0};
function deferred<T>() { let resolve!: (v:T)=>void; const promise = new Promise<T>(r=>{resolve=r;}); return {promise,resolve}; }
function setup(initial:AuthStatus=base, aal:'aal1'|'aal2'='aal2') {
 let current=initial;
 const status=vi.fn(()=>Promise.resolve(current));
 const signOut=vi.fn(async()=>{current=signedOut;return current;});
 const api={auth:{status,signOut},admin:{me:vi.fn().mockResolvedValue({role:'MASTER_ADMIN',aal,mfa_required:true})},getPreferences:vi.fn().mockResolvedValue({refresh_seconds:10,mask_bssid:true,manual_retention_days:90}),runtimeStatus:vi.fn().mockResolvedValue({}),dashboard:vi.fn().mockResolvedValue({scans_total:0,observations_total:0,analyses_total:0,suspicion_total:0,inconclusive_total:0,completed_scans:0,failed_scans:0,last_scan:null}),scannerStatus:vi.fn().mockResolvedValue({collector_status:'READY',active_scan_id:null,periodic:{enabled:false,interval_seconds:120}}),modelState:vi.fn().mockResolvedValue({available:false,reason_code:'MODEL_NOT_ACTIVATED'}),wifiInterfaces:vi.fn().mockResolvedValue([]),uiScans:vi.fn().mockResolvedValue(empty),observabilityAlerts:vi.fn().mockResolvedValue({...empty,unread:0})};
 Object.defineProperty(window,'etd',{configurable:true,value:api});
 render(<AppProviders><App/></AppProviders>);
 return {api,setCurrent:(next:AuthStatus)=>{current=next;}};
}
afterEach(()=>{cleanup();if(original)Object.defineProperty(window,'etd',original);else Reflect.deleteProperty(window,'etd');localStorage.clear();});
describe('Redesign final integration boundaries',()=>{
 it('waits for an in-flight status before logout and discards its stale result',async()=>{
   const {api}=setup(); await screen.findByRole('heading',{name:'Dashboard'});
   const pending=deferred<AuthStatus>(); api.auth.status.mockImplementation(()=>pending.promise);
   fireEvent(window,new Event('focus')); fireEvent(window,new Event('focus'));
   expect(api.auth.status).toHaveBeenCalledTimes(2);
   fireEvent.click(screen.getByRole('button',{name:'Menu da conta'}));fireEvent.click(screen.getByRole('button',{name:'Sair'}));
   expect(screen.getByRole('status').textContent).toContain('Encerrando sessão');
   expect(api.auth.signOut).not.toHaveBeenCalled();
   await act(async()=>pending.resolve(base));
   await screen.findByRole('heading',{name:'Acessar conta'});
   expect(api.auth.signOut).toHaveBeenCalledOnce();
   expect(screen.queryByRole('button',{name:'Sair'})).toBeNull();
 });
 it('does not mount importations until aal2 is verified',async()=>{
   const {api}=setup(base,'aal1'); await screen.findByRole('button',{name:'Administração'});
   expect(within(screen.getByRole('button',{name:'Menu da conta'})).getByText('Administrador')).toBeTruthy();
   expect(screen.queryByRole('button',{name:'Laboratório'})).toBeNull();
   expect(screen.queryByRole('button',{name:'Importações'})).toBeNull();
   expect(api.admin.me).toHaveBeenCalled();
 });
 it('hides administration on offline transition and resets the active route',async()=>{
   const {api,setCurrent}=setup(); fireEvent.click(await screen.findByRole('button',{name:'Laboratório'}));
   await screen.findByRole('button',{name:'Importações'});
   fireEvent.click(screen.getByRole('button',{name:'Dashboard'}));
   const previousCalls=api.dashboard.mock.calls.length;
   setCurrent({...base,mode:'OFFLINE_LIMITED'}); fireEvent(window,new Event('focus'));
   await screen.findByText('Sessão local limitada (sem internet)');
   expect(within(screen.getByRole('button',{name:'Menu da conta'})).getByText('Usuário comum')).toBeTruthy();
   expect(screen.queryByRole('button',{name:'Laboratório'})).toBeNull();
   expect(screen.queryByRole('button',{name:'Importações'})).toBeNull();
   expect(screen.queryByRole('button',{name:'Administração'})).toBeNull();
   await waitFor(()=>expect(api.dashboard.mock.calls.length).toBeGreaterThan(previousCalls));
 });
 it('remounts data queries when a new account is observed',async()=>{
   const {api,setCurrent}=setup();
   fireEvent.click(await screen.findByRole('button',{name:'Laboratório'}));
   await screen.findByRole('button',{name:'Importações'});
   const initialMenu=screen.getByRole('button',{name:'Menu da conta'});
   expect(within(initialMenu).getByText('Conta A')).toBeTruthy();
   expect(within(initialMenu).getByText('Administrador')).toBeTruthy();
   expect(within(initialMenu).queryByText('a@example.invalid')).toBeNull();
   fireEvent.click(initialMenu);
   expect(within(document.getElementById(initialMenu.getAttribute('aria-controls')!)!).getByText('a@example.invalid')).toBeTruthy();
   const previousCalls=api.dashboard.mock.calls.length;
   setCurrent({...base,account:{id:'account-b',email:'b@example.invalid',display_name:'Conta B'}});
   fireEvent(window,new Event('focus'));
   // Account-scoped remount must discard the previous open account menu.
   await waitFor(()=>expect(within(screen.getByRole('button',{name:'Menu da conta'})).getByText('Conta B')).toBeTruthy());
   expect(screen.queryByText('a@example.invalid')).toBeNull();
   fireEvent.click(await screen.findByRole('button',{name:'Laboratório'}));
   await screen.findByRole('button',{name:'Importações'});
   const menu=screen.getByRole('button',{name:'Menu da conta'});
   expect(menu.getAttribute('aria-expanded')).toBe('false');
   expect(within(menu).getByText('Conta B')).toBeTruthy();
   expect(within(menu).queryByText('b@example.invalid')).toBeNull();
   fireEvent.click(menu);
   expect(within(document.getElementById(menu.getAttribute('aria-controls')!)!).getByText('b@example.invalid')).toBeTruthy();
   expect(screen.queryByText('a@example.invalid')).toBeNull();
   await waitFor(()=>expect(api.dashboard.mock.calls.length).toBeGreaterThan(previousCalls));
 });
});
