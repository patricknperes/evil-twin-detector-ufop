import React from 'react';
import { useAuthForm, type AuthPanelProps } from './useAuthForm';
export { authMessage } from './useAuthForm';

export function AuthPanel(props: AuthPanelProps) {
  const {state} = props;
  const {formMode, needsChange, name, setName, email, setEmail, password, setPassword, working, notice, error, update, submit, google} = useAuthForm(props);
  return <section className="auth-panel" aria-label="Identidade">
    <h2>{formMode==='LOGIN'?'Acessar conta':formMode==='REGISTER'?'Criar conta':formMode==='RESET'?'Recuperar senha':'Definir nova senha'}</h2>
    {state.mode === 'CONFIGURATION_REQUIRED' && <p role="alert">Autenticação indisponível: configure o endereço do Supabase e a chave pública.</p>}
    {state.mode === 'SESSION_EXPIRED' && <p role="alert">Sua sessão expirou ou foi revogada.</p>}
    {state.reason_code==='AUTH_REDIRECT_INVALID' && <p role="alert">O link de retorno é inválido ou expirou. Solicite outro.</p>}
    {state.reason_code==='AUTH_REMOTE_REVOCATION_UNCONFIRMED' && <p role="alert">Sessão encerrada neste dispositivo, mas a revogação remota precisa de conexão.</p>}
    {notice && <p role="status">{notice}</p>}{error && <p role="alert">{error}</p>}
    <form onSubmit={event=>{event.preventDefault(); void submit();}}>
      {formMode==='REGISTER' && <label>Nome<input value={name} maxLength={100} autoComplete="name" onChange={e=>setName(e.target.value)} required /></label>}
      {formMode!=='CHANGE' && <label>E-mail<input type="email" value={email} autoComplete="email" maxLength={254} onChange={e=>setEmail(e.target.value)} required /></label>}
      {(formMode==='LOGIN'||formMode==='REGISTER'||formMode==='CHANGE') &&
        <label>{formMode==='CHANGE'?'Nova senha':'Senha'}<input type="password" autoComplete={formMode==='LOGIN'?'current-password':'new-password'}
          minLength={formMode==='LOGIN'?1:12} maxLength={128} value={password} onChange={e=>setPassword(e.target.value)} required /></label>}
      <button disabled={working || state.mode==='CONFIGURATION_REQUIRED'} type="submit">{working?'Processando…':formMode==='LOGIN'?'Entrar':formMode==='REGISTER'?'Cadastrar':formMode==='RESET'?'Enviar instruções':'Atualizar senha'}</button>
    </form>
    {!needsChange && <div className="auth-links">
      {formMode!=='LOGIN' && <button disabled={working} type="button" onClick={()=>update('LOGIN')}>Voltar ao login</button>}
      {formMode==='LOGIN' && <><button disabled={working} type="button" onClick={()=>update('REGISTER')}>Criar conta</button>
        <button disabled={working} type="button" onClick={()=>update('RESET')}>Esqueci minha senha</button>
        <button disabled={working || state.mode==='CONFIGURATION_REQUIRED'} type="button" onClick={()=>void google()}>Entrar com Google</button></>}
    </div>}
    <small>A verificação de e-mail e o login Google exigem conexão com a internet.</small>
  </section>;
}
