import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AuthStatus } from '@etd/contracts';
import { AppProviders } from '../app/AppProviders';
import { visibleRoutes } from '../app/routes';
import { DefaultTemplate } from '../ui/templates/DefaultTemplate/DefaultTemplate';
const auth: AuthStatus = { mode: 'OFFLINE_LIMITED', account: null, role: 'USER', reason_code: null, verified_at_utc: null, offline_trust_until_utc: null };
afterEach(() => { cleanup(); localStorage.clear(); });
function mount() {
  const navigate = vi.fn(), signOut = vi.fn();
  render(<AppProviders><DefaultTemplate items={visibleRoutes(auth.mode,null)} route="dashboard" onNavigate={navigate} auth={auth}
    onSignOut={signOut} serviceState="offline" serviceError="Falha de conexão"><h1>Conteúdo de teste</h1></DefaultTemplate></AppProviders>);
  return { navigate, signOut };
}
describe('ETD application shell', () => {
  it('exposes navigation, current page, local session and backend failure without adding admin routes', () => {
    const { navigate, signOut } = mount();
    expect(screen.getByRole('button', { name: 'Visão geral' }).getAttribute('aria-current')).toBe('page');
    expect(screen.queryByRole('button', { name: 'Administração' })).toBeNull();
    expect(screen.getByRole('banner').querySelector('.etd-app-service')).toBeNull();
    expect(within(screen.getByRole('main')).getByRole('alert').textContent).toContain('Falha de conexão');
    expect(screen.getByText('Serviço local indisponível')).toBeTruthy();
    expect(screen.getByText('Sessão local limitada (sem internet)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Monitoramento'}));
    fireEvent.click(screen.getByRole('button', { name: 'Varreduras' })); expect(navigate).toHaveBeenCalledWith('scan');
    fireEvent.click(screen.getByRole('button',{name:'Menu da conta'}));fireEvent.click(screen.getByRole('button', { name: 'Sair' })); expect(signOut).toHaveBeenCalledOnce();
  });
  it('persists sidebar preference and keeps accessible navigation names', () => {
    mount(); const toggle=screen.getByRole('button', { name: 'Recolher menu lateral' });
    expect(toggle.closest('header')).toBeTruthy();
    expect(screen.getByText('Monitoramento')).toBeTruthy();
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Expandir menu lateral' }).getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Varreduras' })).toBeNull();
    const group=screen.getByRole('button',{name:'Monitoramento'});
    fireEvent.click(group);
    expect(screen.getByRole('button', { name: 'Varreduras' })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('button',{name:'Varreduras'}),{key:'Escape'});
    expect(screen.queryByRole('button',{name:'Varreduras'})).toBeNull();
    expect(document.activeElement).toBe(group);
    expect(localStorage.getItem('etd.appearance.sidebarCollapsed')).toBe('true');
  });
  it('allows access to the main content and theme preference', () => {
    localStorage.setItem('etd.appearance.theme','light'); mount(); expect(screen.getByRole('link', { name: 'Ir para o conteúdo principal' }).getAttribute('href')).toBe('#main-content');
    expect(screen.getByRole('main').id).toBe('main-content');
    expect(screen.queryByRole('combobox', { name: 'Tema' })).toBeNull();
    const toggle=screen.getByRole('button',{name:'Alternar tema'});
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem('etd.appearance.theme')).toBe('dark');
    fireEvent.click(toggle);
    expect(localStorage.getItem('etd.appearance.theme')).toBe('light');
  });
});

describe('R21.02 sidebar and header refinements', () => {
  it('expands and collapses real parent groups without inventing routes', () => {
    const {navigate}=mount();
    const group=screen.getByRole('button',{name:'Monitoramento'});
    expect(group.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(group);
    expect(group.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(group);
    expect(group.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('button',{name:'Varreduras'})).toBeNull();
    expect(screen.queryByRole('button',{name:'Laboratório'})).toBeNull();
    expect(screen.queryByRole('button',{name:'Administração'})).toBeNull();
    fireEvent.click(group);
    fireEvent.click(screen.getByRole('button',{name:'Varreduras'}));
    expect(navigate).toHaveBeenCalledWith('scan');
    expect(group.getAttribute('aria-expanded')).toBe('true');
  });
  it('uses compact parent flyouts, preserves permissions and dismisses on navigation', () => {
    localStorage.setItem('etd.appearance.sidebarCollapsed','true');
    const {navigate}=mount();
    const monitoring=screen.getByRole('button',{name:'Monitoramento'});
    expect(screen.queryByRole('button',{name:'Varreduras'})).toBeNull();
    expect(screen.queryByRole('button',{name:'Laboratório'})).toBeNull();
    fireEvent.click(monitoring);
    expect(monitoring.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByRole('button',{name:'Varreduras'}));
    expect(navigate).toHaveBeenCalledWith('scan');
    expect(monitoring.getAttribute('aria-expanded')).toBe('false');
    const system=screen.getByRole('button',{name:'Sistema'});
    fireEvent.click(monitoring);
    expect(monitoring.getAttribute('aria-expanded')).toBe('true');
    fireEvent.pointerDown(system);
    fireEvent.click(system);
    expect(monitoring.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('button',{name:'Configurações'})).toBeTruthy();
    expect(screen.queryByRole('button',{name:'Diagnósticos'})).toBeNull();
    fireEvent.pointerDown(document.body);
    expect(system.getAttribute('aria-expanded')).toBe('false');
  });
  it('keeps the selected child visible after a route change and marks its parent when closed', () => {
    const navigate=vi.fn(), signOut=vi.fn();
    const shell=(route:'dashboard'|'scan'|'networks'|'settings')=><AppProviders><DefaultTemplate items={visibleRoutes(auth.mode,null)} route={route} onNavigate={navigate} auth={auth} onSignOut={signOut} serviceState="online" serviceError={null}><h1>Conteúdo</h1></DefaultTemplate></AppProviders>;
    const view=render(shell('dashboard'));
    const group=screen.getByRole('button',{name:'Monitoramento'});
    const system=screen.getByRole('button',{name:'Sistema'});
    fireEvent.click(group);
    fireEvent.click(screen.getByRole('button',{name:'Varreduras'}));
    view.rerender(shell('scan'));
    expect(group.getAttribute('data-active')).toBe('true');
    expect(group.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button',{name:'Varreduras'}).getAttribute('aria-current')).toBe('page');
    fireEvent.click(screen.getByRole('button',{name:'Redes Wi-Fi'}));
    view.rerender(shell('networks'));
    expect(group.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button',{name:'Redes Wi-Fi'}).getAttribute('aria-current')).toBe('page');
    fireEvent.click(system);
    expect(group.getAttribute('aria-expanded')).toBe('false');
    expect(group.getAttribute('data-active')).toBe('true');
    expect(system.getAttribute('aria-expanded')).toBe('true');
    expect(screen.queryByRole('button',{name:'Varreduras'})).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Configurações'}));
    view.rerender(shell('settings'));
    expect(system.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button',{name:'Configurações'}).getAttribute('aria-current')).toBe('page');
    expect(group.getAttribute('data-active')).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Recolher menu lateral'}));
    expect(screen.getByRole('button',{name:'Sistema'}).getAttribute('data-active')).toBe('true');
    expect(screen.queryByRole('button',{name:'Configurações'})).toBeNull();
  });
  it('notifies service failure without a permanent header indicator and clears the toast on recovery', () => {
    const navigate=vi.fn(), signOut=vi.fn();
    const shell=(offline:boolean)=><AppProviders><DefaultTemplate items={visibleRoutes(auth.mode,null)} route="dashboard" onNavigate={navigate} auth={auth} onSignOut={signOut} serviceState={offline?'offline':'online'} serviceError={offline?'Falha de conexão':null}><h1>Conteúdo</h1></DefaultTemplate></AppProviders>;
    const view=render(shell(false));
    expect(screen.getByRole('banner').querySelector('.etd-app-service')).toBeNull();
    expect(screen.queryByText('Serviço local indisponível')).toBeNull();
    view.rerender(shell(true));
    expect(screen.getByText('Serviço local indisponível')).toBeTruthy();
    expect(within(screen.getByRole('main')).getByRole('alert').textContent).toContain('Falha de conexão');
    view.rerender(shell(false));
    expect(screen.queryByText('Serviço local indisponível')).toBeNull();
    expect(within(screen.getByRole('main')).queryByRole('alert')).toBeNull();
  });
});


describe('R21.04 accordion navigation',()=>{
  it('keeps only one group expanded, stays open on selection and supports Escape',()=>{
    const {navigate}=mount();const monitoring=screen.getByRole('button',{name:'Monitoramento'});const system=screen.getByRole('button',{name:'Sistema'});
    expect(monitoring.getAttribute('aria-expanded')).toBe('false');expect(system.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(monitoring);expect(screen.getByRole('button',{name:'Varreduras'})).toBeTruthy();
    fireEvent.click(system);expect(monitoring.getAttribute('aria-expanded')).toBe('false');
    fireEvent.keyDown(screen.getByRole('button',{name:'Configurações'}),{key:'Escape'});expect(system.getAttribute('aria-expanded')).toBe('false');expect(document.activeElement).toBe(system);
    fireEvent.click(system);fireEvent.click(screen.getByRole('button',{name:'Configurações'}));
    expect(system.getAttribute('aria-expanded')).toBe('true');expect(navigate).toHaveBeenCalledWith('settings');
  });
});

  it('starts closed even when a child route is already selected',()=>{
    render(<AppProviders><DefaultTemplate items={visibleRoutes(auth.mode,null)} route="scan" onNavigate={vi.fn()} auth={auth} onSignOut={vi.fn()} serviceState="online" serviceError={null}><h1>Conteúdo</h1></DefaultTemplate></AppProviders>);
    const monitoring=screen.getByRole('button',{name:'Monitoramento'});
    expect(monitoring.getAttribute('aria-expanded')).toBe('false');
    expect(monitoring.getAttribute('data-active')).toBe('true');
    fireEvent.click(monitoring);
    expect(screen.getByRole('button',{name:'Varreduras'}).getAttribute('aria-current')).toBe('page');
    fireEvent.click(monitoring);
    expect(monitoring.getAttribute('aria-expanded')).toBe('false');
  });


describe('R21.05 header account identity',()=>{
  it('shows the name and account type in the trigger and keeps the email in the opened menu',()=>{
    const name='Pessoa com nome completo muito extenso para o cabeçalho';
    const email='nome.com.email.muito.longo@example.invalid';
    const accountAuth:AuthStatus={...auth,account:{id:'account-test',display_name:name,email}};
    const signOut=vi.fn();
    render(<AppProviders><DefaultTemplate items={visibleRoutes(accountAuth.mode,null)} route="dashboard" onNavigate={vi.fn()} auth={accountAuth} onSignOut={signOut} serviceState="online" serviceError={null}><h1>Conteúdo</h1></DefaultTemplate></AppProviders>);
    const trigger=screen.getByRole('button',{name:'Menu da conta'});
    expect(within(trigger).getByText(name).className).toBe('etd-account-name');
    expect(within(trigger).getByText('Usuário comum').className).toBe('etd-account-role');
    expect(within(trigger).queryByText(email)).toBeNull();
    expect(trigger.title).toBe(`${name} — Usuário comum`);
    fireEvent.click(trigger);
    const panel=document.getElementById(trigger.getAttribute('aria-controls')!)!;
    expect(within(panel).getByText(name)).toBeTruthy();
    expect(within(panel).getByText(email)).toBeTruthy();
    fireEvent.keyDown(within(panel).getByRole('button',{name:'Sair'}),{key:'Escape'});
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger);
    expect(signOut).not.toHaveBeenCalled();
  });
  it('does not invent an email or a name when the account profile is missing',()=>{
    mount();
    const trigger=screen.getByRole('button',{name:'Menu da conta'});
    expect(within(trigger).getByText('Conta verificada')).toBeTruthy();
    expect(within(trigger).getByText('Usuário comum')).toBeTruthy();
    fireEvent.click(trigger);
    expect(within(document.getElementById(trigger.getAttribute('aria-controls')!)!).getByText('E-mail indisponível')).toBeTruthy();
  });
});


describe('R22.03 global shell',()=>{
  it('keeps closing groups inert and removes them from the accessibility tree immediately',()=>{
    mount();const monitoring=screen.getByRole('button',{name:'Monitoramento'});const system=screen.getByRole('button',{name:'Sistema'});
    const panel=document.getElementById(monitoring.getAttribute('aria-controls')!)!;
    expect(panel.hasAttribute('inert')).toBe(true);
    fireEvent.click(monitoring);expect(panel.hasAttribute('inert')).toBe(false);
    expect(panel.getAttribute('data-expanded')).toBe('true');
    fireEvent.click(system);expect(panel.getAttribute('data-expanded')).toBe('false');
    expect(panel.hasAttribute('inert')).toBe(true);expect(panel.getAttribute('aria-hidden')).toBe('true');
    expect(screen.queryByRole('button',{name:'Varreduras'})).toBeNull();
    expect(panel.querySelector('button')?.tabIndex).toBe(-1);
  });
  it('keeps the footer outside the bounded sidebar slot when expanding and collapsing',()=>{
    mount();
    const footer=screen.getByRole('contentinfo');const content=footer.parentElement!;const shell=content.parentElement!;
    expect(content.classList.contains('etd-shell-main')).toBe(true);
    const sidebar=document.getElementById('desktop-sidebar')!;
    const slot=sidebar.parentElement!;
    expect(slot.classList.contains('etd-app-sidebar-slot')).toBe(true);
    expect(slot.parentElement).toBe(shell);expect(slot.contains(footer)).toBe(false);
    expect(sidebar.classList.contains('etd-nav-compact')).toBe(false);
    fireEvent.click(screen.getByRole('button',{name:'Recolher menu lateral'}));
    expect(sidebar.classList.contains('etd-nav-compact')).toBe(true);
    expect(footer.parentElement).toBe(content);
    fireEvent.click(screen.getByRole('button',{name:'Expandir menu lateral'}));
    expect(sidebar.classList.contains('etd-nav-compact')).toBe(false);
    expect(footer.parentElement).toBe(content);
  });
  it('uses the institutional footer across the shell, with no version',()=>{
    mount();const footer=screen.getByRole('contentinfo');
    expect(footer.textContent).toBe('Evil Twin Detector | Universidade Federal de Ouro Preto — UFOP');
    expect(footer.parentElement?.classList.contains('etd-shell-main')).toBe(true);
    expect(screen.getByRole('button',{name:'Início'}).querySelector('svg')?.getAttribute('fill')).toBe('currentColor');
  });
});
