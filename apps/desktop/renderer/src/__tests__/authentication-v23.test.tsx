import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AuthActions, AuthStatus } from '@etd/contracts';
import { AppProviders } from '../app/AppProviders';
import { AuthenticationPage } from '../modules/authentication/AuthenticationPage';
import { AuthTemplate } from '../ui/templates/AuthTemplate/AuthTemplate';

const signedOut: AuthStatus = { mode: 'SIGNED_OUT', account: null, role: 'USER', reason_code: null, verified_at_utc: null, offline_trust_until_utc: null };
const signedIn: AuthStatus = { ...signedOut, mode: 'AUTHENTICATED' };
afterEach(() => { cleanup(); localStorage.clear(); });
function mount(state = signedOut) {
  const actions = {
    status: vi.fn().mockResolvedValue(state), signIn: vi.fn().mockResolvedValue(signedIn),
    signUp: vi.fn().mockResolvedValue({ message_code: 'EMAIL_VERIFICATION_SENT' }),
    resetPassword: vi.fn().mockResolvedValue({ message_code: 'PASSWORD_RESET_SENT' }),
    changePassword: vi.fn().mockResolvedValue(signedIn), google: vi.fn().mockResolvedValue({ message_code: 'OAUTH_BROWSER_OPENED' }),
    signOut: vi.fn().mockResolvedValue(signedOut),
  } satisfies AuthActions;
  const onStatus = vi.fn();
  render(<AppProviders><AuthTemplate><AuthenticationPage actions={actions} state={state} onStatus={onStatus}/></AuthTemplate></AppProviders>);
  return { actions, onStatus };
}
const fill = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
describe('ETD desktop authentication presentation', () => {
  it('submits credentials through the existing bridge and allows password visibility', async () => {
    const { actions, onStatus } = mount();
    fill(/^E-mail/, 'research@example.test'); fill(/^Senha/, 'example-password');
    const password = screen.getByLabelText(/^Senha/) as HTMLInputElement;
    expect(password.type).toBe('password');
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar senha' })); expect(password.type).toBe('text');
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar senha' })); expect(password.type).toBe('password');
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    await waitFor(() => expect(onStatus).toHaveBeenCalledWith(signedIn));
    expect(actions.signIn).toHaveBeenCalledWith({ email: 'research@example.test', password: 'example-password' });
    expect(password.value).toBe('');
  });
  it('preserves registration and email confirmation', async () => {
    const { actions } = mount();
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }));
    fill(/^Nome/, 'Researcher'); fill(/^E-mail/, 'research@example.test'); fill(/^Senha/, 'example-password');
    fireEvent.click(screen.getByRole('button', { name: 'Cadastrar' }));
    await screen.findByText('Verifique sua caixa de entrada para confirmar o e-mail.');
    expect(actions.signUp).toHaveBeenCalledWith({ name: 'Researcher', email: 'research@example.test', password: 'example-password' });
  });
  it('requests recovery without asking for a password', async () => {
    const { actions } = mount();
    fireEvent.click(screen.getByRole('button', { name: 'Esqueci minha senha' }));
    expect(screen.queryByLabelText(/^Senha/)).toBeNull();
    fill(/^E-mail/, 'research@example.test'); fireEvent.click(screen.getByRole('button', { name: 'Enviar instruções' }));
    await screen.findByText('Se existir uma conta com este e-mail, as instruções serão enviadas.');
    expect(actions.resetPassword).toHaveBeenCalledWith({ email: 'research@example.test' });
  });
  it('requires a new password during recovery and does not expose login navigation', async () => {
    const { actions, onStatus } = mount({ ...signedOut, mode: 'RECOVERY_PASSWORD' });
    expect(screen.queryByRole('button', { name: 'Voltar ao login' })).toBeNull();
    expect(screen.queryByLabelText(/^E-mail/)).toBeNull();
    fill(/^Nova senha/, 'example-password'); fireEvent.click(screen.getByRole('button', { name: 'Atualizar senha' }));
    await waitFor(() => expect(onStatus).toHaveBeenCalledWith(signedIn));
    expect(actions.changePassword).toHaveBeenCalledWith({ password: 'example-password' });
  });
  it('keeps browser-based Google login and blocks unconfigured identity', async () => {
    const { actions } = mount();
    fireEvent.click(screen.getByRole('button', { name: 'Entrar com Google' }));
    await screen.findByText('Conclua o acesso no navegador do sistema e retorne ao aplicativo.');
    expect(actions.google).toHaveBeenCalledOnce();
    cleanup();
    const unavailable = mount({ ...signedOut, mode: 'CONFIGURATION_REQUIRED' });
    expect((screen.getByRole('button', { name: 'Entrar' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Entrar com Google' }) as HTMLButtonElement).disabled).toBe(true);
    expect(unavailable.actions.google).not.toHaveBeenCalled();
  });
});
