/** Authentication responses contain no provider tokens or refresh credentials. */
export type AuthMode = 'CONFIGURATION_REQUIRED' | 'SIGNED_OUT' | 'EMAIL_VERIFICATION_PENDING' |
  'AUTHENTICATED' | 'OFFLINE_LIMITED' | 'SESSION_EXPIRED' | 'RECOVERY_PASSWORD';
export interface AuthStatus {
  mode: AuthMode;
  account: { id: string; email: string | null; display_name: string | null } | null;
  verified_at_utc: string | null;
  offline_trust_until_utc: string | null;
  reason_code: string | null;
  /** Role is intentionally not sourced from editable user metadata. */
  role: 'USER';
}
export interface AuthOutcome { message_code: 'EMAIL_VERIFICATION_SENT' | 'PASSWORD_RESET_SENT' | 'OAUTH_BROWSER_OPENED' }
export interface AuthActions {
  status: () => Promise<AuthStatus>;
  signIn: (input: {email: string;password: string}) => Promise<AuthStatus>;
  signUp: (input: {name: string;email: string;password: string}) => Promise<AuthOutcome>;
  google: () => Promise<AuthOutcome>;
  resetPassword: (input: {email: string}) => Promise<AuthOutcome>;
  changePassword: (input: {password: string}) => Promise<AuthStatus>;
  signOut: () => Promise<AuthStatus>;
}
