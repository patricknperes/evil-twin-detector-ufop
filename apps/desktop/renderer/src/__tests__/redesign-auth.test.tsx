import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AuthActions, AuthStatus } from '@etd/contracts';
import { App } from '../App';
import { AppProviders } from '../app/AppProviders';
import { AuthenticationPage } from '../modules/authentication/AuthenticationPage';
import { AuthTemplate } from '../ui/templates/AuthTemplate/AuthTemplate';
import { AuthSplash } from '../ui/templates/AuthTemplate/AuthSplash';

const signedOut: AuthStatus = { mode: 'SIGNED_OUT', account: null, role: 'USER', reason_code: null, verified_at_utc: null, offline_trust_until_utc: null };
const priorBridge = Object.getOwnPropertyDescriptor(window, 'etd');
afterEach(() => { cleanup(); localStorage.clear(); if (priorBridge) Object.defineProperty(window, 'etd', priorBridge); else Reflect.deleteProperty(window, 'etd'); });
function actions(state = signedOut): AuthActions {
  return { status: vi.fn().mockResolvedValue(state), signIn: vi.fn().mockResolvedValue(state), signUp: vi.fn().mockResolvedValue({message_code:'EMAIL_VERIFICATION_SENT'}), resetPassword: vi.fn().mockResolvedValue({message_code:'PASSWORD_RESET_SENT'}), changePassword: vi.fn().mockResolvedValue(state), google: vi.fn().mockResolvedValue({message_code:'OAUTH_BROWSER_OPENED'}), signOut: vi.fn().mockResolvedValue(state) };
}
function bridge(value: unknown) { Object.defineProperty(window, 'etd', {configurable:true,value}); }
function mount(a = actions(), state = signedOut) { return render(<AppProviders><AuthTemplate><AuthenticationPage actions={a} state={state} onStatus={vi.fn()}/></AuthTemplate></AppProviders>); }
describe('Redesign phase 05', () => {
  it('shows the branded anomaly loader with an accessible status and no fake progress', () => {
    render(<AppProviders><AuthSplash/></AppProviders>);
    expect(screen.getByRole('img',{name:'Evil Twin Detector'})).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('Consultando identidade');
    expect(screen.queryByRole('progressbar')).toBeNull();
  });
  it('transitions directly from pending lookup to login without invoking protected IPC', async () => {
    let finish!: (value: AuthStatus)=>void;
    const status=vi.fn(()=>new Promise<AuthStatus>(resolve=>{finish=resolve;}));
    const getPreferences=vi.fn(),runtimeStatus=vi.fn(),observabilityAlerts=vi.fn();
    bridge({auth:{...actions(),status},getPreferences,runtimeStatus,observabilityAlerts});
    render(<AppProviders><App/></AppProviders>);
    expect(screen.getByRole('status').textContent).toContain('Consultando identidade');
    await act(async()=>finish(signedOut));
    await screen.findByRole('heading',{name:'Acessar conta'});
    expect(getPreferences).not.toHaveBeenCalled();expect(runtimeStatus).not.toHaveBeenCalled();expect(observabilityAlerts).not.toHaveBeenCalled();
  });
  it('shows lookup failure without a spinner or a sign-in bypass', async () => {
    bridge({auth:{...actions(),status:vi.fn().mockRejectedValue(new Error('unavailable'))}});
    render(<AppProviders><App/></AppProviders>);
    await screen.findByRole('alert');
    expect(screen.getByRole('alert').textContent).toContain('Falha ao consultar sessão.');
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('button',{name:'Entrar'})).toBeNull();
  });
  it('does not spin forever when the secure desktop bridge is absent', async () => {
    bridge(undefined);render(<AppProviders><App/></AppProviders>);
    await screen.findByText('A ponte segura do desktop não está disponível.');
    expect(screen.queryByRole('status')).toBeNull();
  });
  it('hides the password on submit, disables repeated actions and retains the existing error message', async () => {
    let fail!: (error:Error)=>void;
    const a=actions();a.signIn=vi.fn(()=>new Promise<AuthStatus>((_resolve,reject)=>{fail=reject;}));
    mount(a);
    fireEvent.change(screen.getByLabelText(/^E-mail/),{target:{value:'research@example.test'}});
    const password=screen.getByLabelText(/^Senha/) as HTMLInputElement;
    fireEvent.change(password,{target:{value:'example-password'}});
    fireEvent.click(screen.getByRole('button',{name:'Mostrar senha'}));
    expect(password.type).toBe('text');
    fireEvent.click(screen.getByRole('button',{name:'Entrar'}));
    expect(password.type).toBe('password');
    expect((screen.getByRole('button',{name:'Processando…'}) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button',{name:'Entrar com Google'}) as HTMLButtonElement).disabled).toBe(true);
    await act(async()=>fail(new Error('INVALID_CREDENTIALS')));
    await screen.findByText('E-mail ou senha incorretos, ou conta ainda não verificada.');
    expect((screen.getByRole('button',{name:'Entrar'}) as HTMLButtonElement).disabled).toBe(false);
    expect(a.signIn).toHaveBeenCalledOnce();
  });
  it('resets password visibility and focuses the heading when the form changes', () => {
    mount();
    fireEvent.click(screen.getByRole('button',{name:'Mostrar senha'}));
    fireEvent.click(screen.getByRole('button',{name:'Criar conta'}));
    expect((screen.getByLabelText(/^Senha/) as HTMLInputElement).type).toBe('password');
    expect(document.activeElement).toBe(screen.getByRole('heading',{name:'Criar conta'}));
    expect((screen.getByLabelText(/^Senha/) as HTMLInputElement).minLength).toBe(12);
  });
  it('preserves appearance preference and displays verified session warnings', async () => {
    localStorage.setItem('etd.appearance.theme','light');
    mount(actions(),{...signedOut,mode:'SESSION_EXPIRED',reason_code:'AUTH_REDIRECT_INVALID'});
    expect(screen.getByText('Sua sessão expirou ou foi revogada.')).toBeTruthy();
    const redirectWarning='O link de retorno \u00e9 inv\u00e1lido ou expirou. Solicite outro.';
    expect(screen.queryByText(redirectWarning)).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Dispensar: Sess\u00e3o expirada'}));
    expect(screen.queryByText('Sua sess\u00e3o expirou ou foi revogada.')).toBeNull();
    expect(await screen.findByText(redirectWarning)).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Alternar tema'}));
    await waitFor(()=>expect(document.documentElement.getAttribute('data-etd-theme')).toBe('dark'));
    expect(localStorage.getItem('etd.appearance.theme')).toBe('dark');
  });
});
