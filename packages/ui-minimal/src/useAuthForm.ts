import { useState } from 'react';
import type { AuthActions, AuthStatus } from '../../contracts/src/auth';

type FormMode = 'LOGIN' | 'REGISTER' | 'RESET' | 'CHANGE';
const message: Record<string, string> = {
  EMAIL_VERIFICATION_SENT: 'Verifique sua caixa de entrada para confirmar o e-mail.',
  PASSWORD_RESET_SENT: 'Se existir uma conta com este e-mail, as instruções serão enviadas.',
  OAUTH_BROWSER_OPENED: 'Conclua o acesso no navegador do sistema e retorne ao aplicativo.',
};
export const authMessage = (error: unknown): string => {
  const raw = error instanceof Error ? error.message : String(error);
  const code = raw.match(/(?:^|[ :])([A-Z][A-Z0-9_]+)$/)?.[1] ?? raw;
  const codes: Record<string, string> = {
    AUTH_SIGNOUT_REQUIRED: 'Encerre a sessão atual antes de acessar outra conta.',
    AUTH_NOT_CONFIGURED: 'Configure o projeto Supabase antes de utilizar contas.',
    INVALID_CREDENTIALS: 'E-mail ou senha incorretos, ou conta ainda não verificada.',
    EMAIL_NOT_CONFIRMED: 'Confirme seu endereço de e-mail antes de entrar.',
    AUTH_RATE_LIMIT: 'Muitas tentativas. Tente novamente mais tarde.',
    AUTH_NETWORK_UNAVAILABLE: 'Sem conexão com o provedor de identidade.',
    AUTH_SESSION_EXPIRED: 'Sessão expirada ou revogada. Entre novamente.',
    AUTH_REDIRECT_INVALID: 'Link inválido ou expirado. Solicite outro link.',
    AUTH_STORAGE_UNAVAILABLE: 'Armazenamento seguro indisponível neste dispositivo.',
    AUTH_BROWSER_UNAVAILABLE: 'Não foi possível abrir o navegador de autenticação.',
    AUTH_PASSWORD_WEAK: 'Use uma senha longa (mínimo de 12 caracteres).',
    AUTH_EMAIL_CONFIRMATION_REQUIRED: 'Habilite a confirmação de e-mail no projeto Supabase.',
  };
  return codes[code] ?? 'Não foi possível concluir a operação de identidade. Tente novamente.';
};

export interface AuthPanelProps {
  actions: AuthActions; state: AuthStatus; onStatus: (value: AuthStatus)=>void;
}

export function useAuthForm({actions, state, onStatus}: AuthPanelProps) {
  const [mode,setMode]=useState<FormMode>('LOGIN');
  const [name,setName]=useState('');
  const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');
  const [working,setWorking]=useState(false);
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const needsChange = state.mode === 'RECOVERY_PASSWORD';
  const formMode: FormMode = needsChange ? 'CHANGE' : mode;
  const update = (next:FormMode) => {setMode(next);setError('');setNotice('');setPassword('');};
  async function perform(fn:()=>Promise<unknown>) {
    setWorking(true);setError('');setNotice('');
    try {
      const result=await fn();
      setPassword('');
      if(result && typeof result==='object' && 'mode' in result) onStatus(result as AuthStatus);
      if(result && typeof result==='object' && 'message_code' in result) {
        const code = (result as {message_code: string}).message_code;
        setNotice(message[code] ?? 'Solicitação enviada.');
      }
      if(formMode==='CHANGE') setNotice('Senha atualizada.');
    } catch(e) {setError(authMessage(e));}
    finally {setWorking(false);}
  }
  const submit = () => perform(() => {
    if(formMode==='LOGIN') return actions.signIn({email,password});
    if(formMode==='REGISTER') return actions.signUp({name,email,password});
    if(formMode==='RESET') return actions.resetPassword({email});
    return actions.changePassword({password});
  });
  const google = () => perform(() => actions.google());
  const cancelRecovery = () => perform(() => actions.signOut());
  return {formMode, needsChange, name, setName, email, setEmail, password, setPassword, working, notice, error, update, submit, google, cancelRecovery};
}
