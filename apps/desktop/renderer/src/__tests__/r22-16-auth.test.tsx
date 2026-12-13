import {afterEach, describe, expect, it, vi} from 'vitest';
import {act, cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import type {AuthActions, AuthStatus} from '@etd/contracts';
import {AppProviders} from '../app/AppProviders';
import {AuthenticationPage} from '../modules/authentication/AuthenticationPage';
import {AuthTemplate} from '../ui/templates/AuthTemplate/AuthTemplate';

const signedOut: AuthStatus = {mode:'SIGNED_OUT',account:null,role:'USER',reason_code:null,verified_at_utc:null,offline_trust_until_utc:null};
function setup(state: AuthStatus = signedOut) {
  const actions: AuthActions = {
    status: vi.fn().mockResolvedValue(state), signIn: vi.fn().mockResolvedValue(state),
    signUp: vi.fn().mockResolvedValue({message_code:'EMAIL_VERIFICATION_SENT'}),
    resetPassword: vi.fn().mockResolvedValue({message_code:'PASSWORD_RESET_SENT'}),
    changePassword: vi.fn().mockResolvedValue(state),
    google: vi.fn().mockResolvedValue({message_code:'OAUTH_BROWSER_OPENED'}), signOut: vi.fn().mockResolvedValue(signedOut),
  };
  const onStatus=vi.fn();
  const view=(value:AuthStatus)=><AppProviders><AuthTemplate><AuthenticationPage state={value} actions={actions} onStatus={onStatus}/></AuthTemplate></AppProviders>;
  return {...render(view(state)),view,actions};
}
afterEach(()=>{cleanup();vi.useRealTimers();localStorage.clear();});

describe('Authentication layout and feedback',()=>{
  it('places the return action in the header of both secondary forms and preserves focus and email',()=>{
    setup();
    fireEvent.change(screen.getByLabelText(/^E-mail/),{target:{value:'research@example.test'}});
    for (const [action,title,mode] of [['Criar conta','Criar conta','REGISTER'],['Esqueci minha senha','Recuperar senha','RESET']]) {
      const oldCard=screen.getByRole('region',{name:'Acessar conta'});
      fireEvent.click(screen.getByRole('button',{name:action}));
      const card=screen.getByRole('region',{name:title});
      const heading=screen.getByRole('heading',{name:title});
      const close=screen.getByRole('button',{name:'Voltar ao login'});
      expect(card.getAttribute('data-auth-mode')).toBe(mode);
      expect(card).not.toBe(oldCard);
      expect(close.closest('header')).toBe(heading.closest('header'));
      expect(document.activeElement).toBe(heading);
      expect((screen.getByLabelText(/^E-mail/) as HTMLInputElement).value).toBe('research@example.test');
      fireEvent.click(close);
      expect(document.activeElement).toBe(screen.getByRole('heading',{name:'Acessar conta'}));
    }
  });
  it('shows the expired-link warning outside the form without reissuing it on navigation or polling',()=>{
    const state:AuthStatus={...signedOut,reason_code:'AUTH_REDIRECT_INVALID'};
    const {rerender,view}=setup(state);
    const message=screen.getByText('O link de retorno é inválido ou expirou. Solicite outro.');
    expect(message.closest('.etd-toast-area')).toBeTruthy();
    expect(message.closest('.etd-auth-card')).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Dispensar: Link inválido ou expirado'}));
    fireEvent.click(screen.getByRole('button',{name:'Criar conta'}));
    rerender(view({...state}));
    expect(screen.queryByText(message.textContent!)).toBeNull();
  });
  it('expires the floating warning automatically',()=>{
    vi.useFakeTimers();
    setup({...signedOut,reason_code:'AUTH_REDIRECT_INVALID'});
    expect(screen.getByText('Link inválido ou expirado')).toBeTruthy();
    act(()=>{vi.advanceTimersByTime(8000);});
    act(()=>{vi.advanceTimersByTime(180);});
    expect(screen.queryByText('Link inválido ou expirado')).toBeNull();
    expect(screen.getByRole('heading',{name:'Acessar conta'})).toBeTruthy();
  });
  it('keeps password visibility accessible without a native tooltip',()=>{
    setup();
    const toggle=screen.getByRole('button',{name:'Mostrar senha'});
    expect(toggle.hasAttribute('title')).toBe(false);
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(toggle.closest('.etd-password-wrap')).toBeTruthy();
    fireEvent.click(toggle);
    expect((screen.getByLabelText(/^Senha/) as HTMLInputElement).type).toBe('text');
    expect(screen.getByRole('button',{name:'Ocultar senha'}).getAttribute('aria-pressed')).toBe('true');
  });
  it('keeps the actual recovery lock and confirmation behavior',async()=>{
    const {actions}=setup({...signedOut,mode:'RECOVERY_PASSWORD'});
    expect(screen.queryByRole('button',{name:'Voltar ao login'})).toBeNull();
    expect(screen.queryByLabelText(/^E-mail/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Nova senha/),{target:{value:'example-password'}});
    fireEvent.click(screen.getByRole('button',{name:'Atualizar senha'}));
    await waitFor(()=>expect(actions.changePassword).toHaveBeenCalledWith({password:'example-password'}));
    expect(actions.signIn).not.toHaveBeenCalled();
  });
  it('keeps configuration failure visible and sign-in blocked',()=>{
    setup({...signedOut,mode:'CONFIGURATION_REQUIRED'});
    const warning=screen.getByText(/Autenticação indisponível/);
    expect(warning.closest('.etd-auth-card')).toBeTruthy();
    expect((screen.getByRole('button',{name:'Entrar'}) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button',{name:'Entrar com Google'}) as HTMLButtonElement).disabled).toBe(true);
  });
});
