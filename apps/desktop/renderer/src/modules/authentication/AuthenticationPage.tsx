import { useEffect, useRef, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { Button } from '../../ui/design-system/actions';
import { Input, PasswordInput } from '../../ui/design-system/fields';
import { Alert, useToast, type ToastInput } from '../../ui/design-system/feedback';
import { useAuthForm, type AuthPanelProps } from '../../../../../../packages/ui-minimal/src/useAuthForm';

const copy = {
  LOGIN: { title: 'Acessar conta', description: 'Entre com sua conta para acessar a aplicação.', submit: 'Entrar' },
  REGISTER: { title: 'Criar conta', description: 'Cadastre seus dados e confirme seu endereço de e-mail.', submit: 'Cadastrar' },
  RESET: { title: 'Recuperar senha', description: 'Informe seu e-mail para solicitar as instruções de recuperação.', submit: 'Enviar instruções' },
  CHANGE: { title: 'Definir nova senha', description: 'Escolha uma senha com pelo menos 12 caracteres.', submit: 'Atualizar senha' },
} as const;

const verificationText = 'Verifique sua caixa de entrada para confirmar o e-mail.';
const modeNotices: Partial<Record<AuthPanelProps['state']['mode'], ToastInput>> = {
  SESSION_EXPIRED: { title: 'Sessão expirada', description: 'Sua sessão expirou ou foi revogada.', tone: 'warning' },
  EMAIL_VERIFICATION_PENDING: { title: 'Confirme seu e-mail', description: verificationText, tone: 'info', duration: 8000 },
};
const reasonNotices: Record<string, ToastInput> = {
  AUTH_NETWORK_UNAVAILABLE: { title: 'Sem conexão', description: 'Conecte-se à internet para concluir a operação de identidade.', tone: 'warning' },
  AUTH_REDIRECT_INVALID: { title: 'Link inválido ou expirado', description: 'O link de retorno é inválido ou expirou. Solicite outro.', tone: 'warning' },
  AUTH_REMOTE_REVOCATION_UNCONFIRMED: { title: 'Sessão encerrada neste dispositivo', description: 'Sessão encerrada neste dispositivo, mas a revogação remota precisa de conexão.', tone: 'warning' },
};

/** Session polling and form navigation must not re-publish an unchanged warning. */
function AuthNotifications({state, notice, error, attempt}: {state: AuthPanelProps['state']; notice: string; error: string; attempt: number}) {
  const {notify, clearScope} = useToast();
  const lastMode = useRef<AuthPanelProps['state']['mode'] | undefined>(undefined);
  const lastReason = useRef<string | null | undefined>(undefined);
  const lastOperation = useRef('');
  useEffect(() => {
    if (lastMode.current === state.mode) return;
    lastMode.current = state.mode;
    clearScope('auth-mode');
    const item = modeNotices[state.mode];
    if (item && item.description !== notice) notify({...item, scope: 'auth-mode'});
  }, [state.mode, notice, notify, clearScope]);
  useEffect(() => {
    if (lastReason.current === state.reason_code) return;
    lastReason.current = state.reason_code;
    clearScope('auth-reason');
    const item = state.reason_code ? reasonNotices[state.reason_code] : undefined;
    if (item) notify({...item, scope: 'auth-reason'});
  }, [state.reason_code, notify, clearScope]);
  useEffect(() => {
    const key = error || notice ? JSON.stringify([attempt, error, notice]) : '';
    if (lastOperation.current === key) return;
    lastOperation.current = key;
    clearScope('auth-operation');
    if (error) notify({title: 'Não foi possível concluir', description: error, tone: 'danger', scope: 'auth-operation'});
    else if (notice) {
      if (notice === verificationText) clearScope('auth-mode');
      const title = notice === verificationText ? 'Confirme seu e-mail'
        : notice.startsWith('Se existir uma conta') ? 'Solicitação enviada'
        : notice.startsWith('Conclua o acesso no navegador') ? 'Continue no navegador'
        : 'Solicitação concluída';
      notify({title, description: notice, tone: 'info', duration: 8000, scope: 'auth-operation'});
    }
  }, [notice, error, attempt, notify, clearScope]);
  return null;
}

export function AuthenticationPage(props: AuthPanelProps) {
  const { state } = props;
  const form = useAuthForm(props);
  const { formMode, working, needsChange } = form;
  const [showPassword, setShowPassword] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousMode = useRef(formMode);
  useEffect(() => {
    if (previousMode.current !== formMode) {
      setShowPassword(false);
      heading.current?.focus();
      previousMode.current = formMode;
    }
  }, [formMode]);
  const unavailable = state.mode === 'CONFIGURATION_REQUIRED';
  const disabled = working || unavailable;
  const hasPassword = formMode !== 'RESET';
  const text = copy[formMode];
  const canReturn = !needsChange && formMode !== 'LOGIN';
  const start = (operation: () => Promise<void>) => {
    if (working) return;
    setShowPassword(false);
    setAttempt(value => value + 1);
    void operation();
  };
  return <>
    <AuthNotifications state={state} notice={form.notice} error={form.error} attempt={attempt}/>
    <section key={formMode} className="etd-auth-card" data-auth-mode={formMode} aria-labelledby="auth-heading">
    <header className="etd-auth-heading">
      <div className="etd-auth-heading-row">
        <h2 ref={heading} id="auth-heading" tabIndex={-1}>{text.title}</h2>
        {canReturn && <Button variant="icon" className="etd-auth-close" aria-label="Voltar ao login" disabled={working} onClick={() => form.update('LOGIN')}><X size={18} aria-hidden="true"/></Button>}
      </div>
      <p>{text.description}</p>
    </header>
    {unavailable && <Alert tone="danger">Autenticação indisponível: configure o endereço do Supabase e a chave pública.</Alert>}
    <form className="etd-auth-form" aria-busy={working} onSubmit={event => { event.preventDefault(); if (!disabled) start(form.submit); }}>
      {formMode === 'REGISTER' && <Input id="auth-name" label="Nome" value={form.name} autoComplete="name" required disabled={working}
        maxLength={100} onChange={event => form.setName(event.target.value)}/>}
      {formMode !== 'CHANGE' && <Input id="auth-email" label="E-mail" type="email" value={form.email} autoComplete="email" required disabled={working}
        maxLength={254} onChange={event => form.setEmail(event.target.value)}/>}
      {hasPassword && <PasswordInput id="auth-password" label={formMode === 'CHANGE' ? 'Nova senha' : 'Senha'}
        visible={showPassword && previousMode.current === formMode} onVisibilityChange={setShowPassword}
        autoComplete={formMode === 'LOGIN' ? 'current-password' : 'new-password'} value={form.password} required disabled={working}
        hint={formMode === 'LOGIN' ? undefined : 'Mínimo de 12 caracteres.'}
        minLength={formMode === 'LOGIN' ? 1 : 12} maxLength={128} onChange={event => form.setPassword(event.target.value)}/>}
      <Button type="submit" disabled={disabled} loading={working}>{text.submit}</Button>
    </form>
    {!needsChange && formMode === 'LOGIN' && <div className="etd-auth-links">
        <div className="etd-auth-divider"><span>ou</span></div>
        <Button variant="secondary" disabled={disabled} onClick={() => { if (!disabled) start(form.google); }}>
          Entrar com Google <ExternalLink size={16} aria-hidden="true"/>
        </Button>
        <div className="etd-auth-link-row">
          <Button variant="ghost" disabled={working} onClick={() => form.update('RESET')}>Esqueci minha senha</Button>
          <Button variant="ghost" disabled={working} onClick={() => form.update('REGISTER')}>Criar conta</Button>
        </div>
    </div>}
    {(needsChange || state.reason_code === 'AUTH_NETWORK_UNAVAILABLE') && <Button variant="ghost" disabled={working} onClick={()=>start(form.cancelRecovery)}>Cancelar e sair</Button>}
    <p className="etd-caption etd-auth-note">{state.mode === 'EMAIL_VERIFICATION_PENDING'
      ? 'Confirme seu e-mail antes de entrar.'
      : formMode === 'RESET' ? 'É necessário estar conectado à internet.'
      : formMode === 'CHANGE' ? 'A atualização de senha exige conexão com a internet.'
      : formMode === 'REGISTER' ? 'A confirmação de e-mail exige conexão com a internet.'
      : 'O acesso com Google e a confirmação de e-mail exigem internet.'}</p>
  </section></>;
}
