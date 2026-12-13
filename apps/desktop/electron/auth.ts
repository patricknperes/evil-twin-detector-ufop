/** Supabase Auth is owned by Electron main. No access/refresh tokens cross IPC. */
import { app, safeStorage, shell } from 'electron';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { publicIdentityConfig } from './public-config';
import { validatePublicIdentity, validateGoogleAuthorizeUrl } from './identity-config-policy';
import { supportsPersistentEncryptedStorage } from './storage-capability';
import { protocolLaunch } from './protocol-handler';
import { startGoogleLoopback, GOOGLE_PENDING_MS, type GoogleLoopback } from './google-loopback';
import { normalizeMfaQr, parseAuthCallback, type PendingAuthFlow, type AuthActions, type AuthOutcome, type AuthStatus } from '@etd/contracts';

const SCHEME = 'eviltd://auth/callback';
const OFFLINE_TRUST_MS = 12 * 60 * 60 * 1000;
const allowedOfflineWindow = (at:number,now:number=Date.now()) =>
  Number.isFinite(at) && at > 0 && at <= now + 60_000 && now < at + OFFLINE_TRUST_MS;
const MAX_PENDING_MS = 60 * 60 * 1000;
type Account = NonNullable<AuthStatus['account']>;
type Verified = { account: Account; at: number; provider: string };
type Pending = PendingAuthFlow & { provider: string; transport?: 'loopback' };
const blank = (mode: AuthStatus['mode'], reason_code: string | null = null): AuthStatus => ({
  mode, reason_code, account: null, verified_at_utc: null, offline_trust_until_utc: null, role: 'USER',
});

const normalize = (value: string) => value.trim().toLowerCase();
function checkEmail(email: string): string {
  const clean = normalize(email);
  if (clean.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) throw new Error('INVALID_INPUT');
  return clean;
}
function checkPassword(password: string): string {
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) throw new Error('AUTH_PASSWORD_WEAK');
  return password;
}
function failCode(error: unknown): Error {
  const e = error as {status?: number;code?: string;name?: string};
  if (e?.status === 429 || e?.code === 'over_request_rate_limit') return new Error('AUTH_RATE_LIMIT');
  if (e?.code === 'email_not_confirmed') return new Error('EMAIL_NOT_CONFIRMED');
  if (e?.code === 'invalid_credentials') return new Error('INVALID_CREDENTIALS');
  if (e?.code === 'weak_password') return new Error('AUTH_PASSWORD_WEAK');
  if (isNetworkError(e)) return new Error('AUTH_NETWORK_UNAVAILABLE');
  return new Error('AUTH_REQUEST_FAILED');
}
function isNetworkError(error: unknown): boolean {
  const e = error as {status?: number;name?: string};
  return e?.name === 'AuthRetryableFetchError' || e?.status === 0 || (typeof e?.status === 'number' && e.status >= 500);
}

/** OS-backed encrypted document. Never persist plaintext tokens. */
export class MainSecureStorage {
  private memory = new Map<string, string>();
  private writes: Promise<void> = Promise.resolve();

  private storageMode?: Promise<boolean>;
  private persistentStorage = false;
  private filename: string;

  constructor() {
    this.filename = path.join(
      app.getPath('userData'),
      'identity',
      'auth.enc',
    );
  }

  get persistent(): boolean {
    return this.persistentStorage;
  }

  private serialize<T>(op: () => Promise<T>): Promise<T> {
    const next = this.writes.then(op, op);

    this.writes = next.then(
      () => undefined,
      () => undefined,
    );

    return next;
  }

  private resolveStorageMode(): Promise<boolean> {
    if (!this.storageMode) {
      this.storageMode = this.initializeStorageMode();
    }

    return this.storageMode;
  }

  private async initializeStorageMode(): Promise<boolean> {
    const available = await supportsPersistentEncryptedStorage(
      process.platform,
      safeStorage,
    );

    if (available) {
      this.persistentStorage = true;
      return true;
    }

    // Never silently replace an existing encrypted session
    // with volatile storage when encryption is unavailable.
    try {
      await fs.lstat(this.filename);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        this.persistentStorage = false;
        return false;
      }

      throw new Error('AUTH_STORAGE_UNAVAILABLE');
    }

    throw new Error('AUTH_STORAGE_UNAVAILABLE');
  }

  private async read(): Promise<Record<string, string>> {
    if (!(await this.resolveStorageMode())) {
      return Object.fromEntries(this.memory);
    }

    try {
      const encrypted = await fs.readFile(this.filename);

      const decrypted = process.platform === 'linux'
        ? {
            result: safeStorage.decryptString(encrypted),
            shouldReEncrypt: false,
          }
        : await safeStorage.decryptStringAsync(encrypted);

      const parsed: unknown = JSON.parse(decrypted.result);

      if (
        !parsed ||
        typeof parsed !== 'object' ||
        Array.isArray(parsed) ||
        Object.values(parsed).some(
          value => typeof value !== 'string',
        )
      ) {
        throw new Error('AUTH_STORAGE_UNAVAILABLE');
      }

      const values = parsed as Record<string, string>;

      if (decrypted.shouldReEncrypt) {
        await this.write(values);
      }

      return values;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return {};
      }

      throw new Error('AUTH_STORAGE_UNAVAILABLE');
    }
  }

  private async write(
    values: Record<string, string>,
  ): Promise<void> {
    if (!(await this.resolveStorageMode())) {
      this.memory = new Map(Object.entries(values));
      return;
    }

    const directory = path.dirname(this.filename);

    const tmp =
      `${this.filename}.${process.pid}.` +
      `${randomBytes(8).toString('hex')}.tmp`;

    try {
      await fs.mkdir(directory, {
        recursive: true,
        mode: 0o700,
      });

      const plaintext = JSON.stringify(values);

      const encrypted = process.platform === 'linux'
        ? safeStorage.encryptString(plaintext)
        : await safeStorage.encryptStringAsync(plaintext);

      await fs.writeFile(tmp, encrypted, {
        mode: 0o600,
        flag: 'wx',
      });

      await fs.rename(tmp, this.filename);

      if (process.platform !== 'win32') {
        await fs.chmod(this.filename, 0o600);
      }
    } catch {
      throw new Error('AUTH_STORAGE_UNAVAILABLE');
    } finally {
      await fs.rm(tmp, {
        force: true,
      }).catch(() => undefined);
    }
  }

  async getItem(key: string): Promise<string | null> {
    return this.serialize(async () => {
      const values = await this.read();

      return values[key] ?? null;
    });
  }

  async setItem(
    key: string,
    value: string,
  ): Promise<void> {
    return this.serialize(async () => {
      const values = await this.read();

      values[key] = value;

      await this.write(values);
    });
  }

  async removeItem(key: string): Promise<void> {
    return this.serialize(async () => {
      const values = await this.read();

      delete values[key];

      await this.write(values);
    });
  }

  async clearIdentity(): Promise<void> {
    return this.serialize(async () => {
      const values = await this.read();

      for (const key of Object.keys(values)) {
        if (
          key.startsWith('sb-') ||
          key.startsWith('etd:')
        ) {
          delete values[key];
        }
      }

      await this.write(values);
    });
  }
}

export class DesktopIdentity implements AuthActions {
  private client: SupabaseClient | null = null;
  private storage = new MainSecureStorage();
  private current: AuthStatus = blank('SIGNED_OUT');
  private verified: Verified | null = null;
  private recovery = false;
  private providerOrigin = '';
  private lastCheck = 0;
  private redirectRegistered = false;
  private googleLoopback: GoogleLoopback | undefined;
  cancelGoogle():void { this.googleLoopback?.close();this.googleLoopback=undefined; }
  reportRedirectFailure():void {
    if(!this.localAllowed()) this.current={...this.current,reason_code:'AUTH_REDIRECT_INVALID'};
  }
  constructor() {
    try {
      const {supabaseUrl,publishableKey} = publicIdentityConfig();
      const config = validatePublicIdentity(supabaseUrl,publishableKey);
      this.providerOrigin=config.supabaseUrl;
      this.client = createClient(config.supabaseUrl,config.publishableKey,{auth:{flowType:'pkce',detectSessionInUrl:false,
        persistSession:true,autoRefreshToken:true,storage:this.storage}});
    } catch {this.current=blank('CONFIGURATION_REQUIRED','AUTH_NOT_CONFIGURED');}
  }
  async initialize(): Promise<void> {
    if(!this.client) return;
    // In Windows development, the system handler must launch Electron with
    // dist-electron/main.js as its first argument. Otherwise Windows treats the
    // secret-bearing callback URL as the app path and shows "Unable to find app".
    const launch = protocolLaunch(process.platform, app.isPackaged, process.execPath, __filename,
      process.env.ETD_RENDERER_URL);
    this.redirectRegistered = launch
      ? app.setAsDefaultProtocolClient('eviltd', launch.executable, launch.args)
      : app.setAsDefaultProtocolClient('eviltd');
    try {
      const saved=await this.storage.getItem('etd:verified');
      if(saved){const value=JSON.parse(saved) as Verified;
        if(value?.account?.id && typeof value.at === 'number' && value.provider===this.providerOrigin) this.verified=value;}
      this.recovery=(await this.storage.getItem('etd:recovery'))===this.providerOrigin;
      await this.status();
    } catch {this.current=blank('SIGNED_OUT','AUTH_STORAGE_UNAVAILABLE');}
  }
  private account(user: {id:string;email?:string;user_metadata?:Record<string,unknown>}):Account {
    const display=user.user_metadata?.full_name;
    return {id:user.id,email:user.email??null,display_name:typeof display==='string'?display.slice(0,100):null};
  }
  private authorized(mode: 'AUTHENTICATED' | 'OFFLINE_LIMITED' | 'RECOVERY_PASSWORD', verified:Verified): AuthStatus {
    return {mode,account:verified.account,role:'USER',reason_code: mode==='OFFLINE_LIMITED'?'AUTH_OFFLINE_LIMITED':
      !this.storage.persistent?'STORAGE_VOLATILE':null,
      verified_at_utc:new Date(verified.at).toISOString(),
      offline_trust_until_utc:new Date(verified.at+OFFLINE_TRUST_MS).toISOString()};
  }
  localAllowed(): boolean {
    return !this.recovery && (this.current.mode==='AUTHENTICATED' || this.current.mode==='OFFLINE_LIMITED') &&
      !!this.verified && allowedOfflineWindow(this.verified.at);
  }
  async status():Promise<AuthStatus> {
    if(!this.client) return this.current;
    if(this.current.mode==='AUTHENTICATED' && this.localAllowed() && Date.now()-this.lastCheck < 90_000) return this.current;
    try {
      const {data:local,error:localError}=await this.client.auth.getSession();
      if(localError && isNetworkError(localError)) return this.offlineStatus();
      if(!local.session && !this.verified){
        if(this.recovery) await this.invalidate();
        return this.current=blank(this.current.mode==='EMAIL_VERIFICATION_PENDING'?'EMAIL_VERIFICATION_PENDING':'SIGNED_OUT',this.current.reason_code==='AUTH_REDIRECT_INVALID'?'AUTH_REDIRECT_INVALID':null);
      }
      const {data,error}=await this.client.auth.getUser();
      if(error) {
        if(isNetworkError(error)) return this.offlineStatus();
        await this.invalidate();
        return this.current=blank('SESSION_EXPIRED','AUTH_SESSION_EXPIRED');
      }
      if(!data.user){await this.invalidate();return this.current=blank('SIGNED_OUT');}
      const verified={account:this.account(data.user),at:Date.now(),provider:this.providerOrigin};
      this.verified=verified;this.lastCheck=Date.now();
      await this.storage.setItem('etd:verified',JSON.stringify(verified));
      return this.current=this.authorized(this.recovery?'RECOVERY_PASSWORD':'AUTHENTICATED',verified);
    }catch(e) {
      if ((e as Error).message==='AUTH_STORAGE_UNAVAILABLE') return this.current=blank('SIGNED_OUT','AUTH_STORAGE_UNAVAILABLE');
      return this.offlineStatus();
    }
  }
  private offlineStatus(): AuthStatus {
    if(this.recovery) return this.current=this.verified
      ? {...this.authorized('RECOVERY_PASSWORD',this.verified),reason_code:'AUTH_NETWORK_UNAVAILABLE'}
      : blank('SESSION_EXPIRED','AUTH_NETWORK_UNAVAILABLE');
    if(this.verified && allowedOfflineWindow(this.verified.at))
      return this.current=this.authorized('OFFLINE_LIMITED',this.verified);
    return this.current=blank('SESSION_EXPIRED','AUTH_SESSION_EXPIRED');
  }
  private async invalidate(): Promise<void> {
    this.verified=null;this.lastCheck=0;this.recovery=false;
    await this.storage.removeItem('etd:verified');
    await this.storage.removeItem('etd:recovery');
  }
  private async accepted(user:{id:string;email?:string;user_metadata?:Record<string,unknown>}): Promise<AuthStatus> {
    await this.storage.removeItem('etd:recovery');
    this.recovery=false;
    const verified={account:this.account(user),at:Date.now(),provider:this.providerOrigin};this.verified=verified;this.lastCheck=Date.now();
    await this.storage.setItem('etd:verified',JSON.stringify(verified));
    return this.current=this.authorized('AUTHENTICATED',verified);
  }
  async signIn(input:{email:string;password:string}):Promise<AuthStatus> {
    if(!this.client) throw Error('AUTH_NOT_CONFIGURED');
    if(this.localAllowed() || this.recovery) throw Error('AUTH_SIGNOUT_REQUIRED');
    const {data,error}=await this.client.auth.signInWithPassword({email:checkEmail(input.email),password:input.password});
    if(error || !data.user || !data.session) throw failCode(error);
    this.cancelGoogle();
    await this.storage.removeItem('etd:pending');
    return this.accepted(data.user);
  }
  private async prepareRedirect(purpose:Pending['purpose']):Promise<string> {
    if(this.localAllowed() || this.recovery) throw Error('AUTH_SIGNOUT_REQUIRED');
    this.cancelGoogle();
    if(!this.redirectRegistered) throw Error('AUTH_REDIRECT_INVALID');
    const nonce=randomBytes(24).toString('base64url');
    const pending:Pending={nonce,purpose,expires:Date.now()+MAX_PENDING_MS,provider:this.providerOrigin};
    await this.storage.setItem('etd:pending',JSON.stringify(pending));
    return `${SCHEME}?nonce=${nonce}`;
  }
  async signUp(input:{name:string;email:string;password:string}):Promise<AuthOutcome> {
    if(!this.client) throw Error('AUTH_NOT_CONFIGURED');
    if(!input.name.trim()||input.name.length>100) throw Error('INVALID_INPUT');
    const redirect=await this.prepareRedirect('SIGNUP');
    const {data,error}=await this.client.auth.signUp({email:checkEmail(input.email),password:checkPassword(input.password),
      options:{emailRedirectTo:redirect,data:{full_name:input.name.trim()}}});
    if(error) throw failCode(error);
    if(data.session){await this.client.auth.signOut({scope:'local'});throw Error('AUTH_EMAIL_CONFIRMATION_REQUIRED');}
    this.current=blank('EMAIL_VERIFICATION_PENDING');return {message_code:'EMAIL_VERIFICATION_SENT'};
  }
  async resetPassword(input:{email:string}):Promise<AuthOutcome> {
    if(!this.client) throw Error('AUTH_NOT_CONFIGURED');
    const redirect=await this.prepareRedirect('RESET');
    const {error}=await this.client.auth.resetPasswordForEmail(checkEmail(input.email),{redirectTo:redirect});
    if(error) throw failCode(error);
    return {message_code:'PASSWORD_RESET_SENT'};
  }
  async google(onCallback?: (raw:string)=>Promise<void>):Promise<AuthOutcome> {
    if(!this.client) throw Error('AUTH_NOT_CONFIGURED');
    if(this.localAllowed() || this.recovery) throw Error('AUTH_SIGNOUT_REQUIRED');
    this.cancelGoogle();
    const nonce=randomBytes(24).toString('base64url');
    const pending:Pending={nonce,purpose:'OAUTH',expires:Date.now()+GOOGLE_PENDING_MS,provider:this.providerOrigin,transport:'loopback'};
    try {
      this.googleLoopback=await startGoogleLoopback(nonce,onCallback ?? (async raw=>{await this.handleCallback(raw,'loopback');}),
        ()=>this.reportRedirectFailure()).catch(()=>{throw Error('AUTH_BROWSER_UNAVAILABLE');});
      await this.storage.setItem('etd:pending',JSON.stringify(pending));
      const {data,error}=await this.client.auth.signInWithOAuth({provider:'google',options:{redirectTo:this.googleLoopback.redirect,skipBrowserRedirect:true}});
      if(error || !data.url) throw failCode(error);
      try {await shell.openExternal(validateGoogleAuthorizeUrl(data.url,this.providerOrigin));}
      catch {throw Error('AUTH_BROWSER_UNAVAILABLE');}
    } catch(e) {
      this.cancelGoogle();await this.storage.removeItem('etd:pending');
      throw e;
    }
    return {message_code:'OAUTH_BROWSER_OPENED'};
  }
  async handleCallback(raw:string, transport:'native'|'loopback'='native'):Promise<AuthStatus> {
    if(!this.client) throw Error('AUTH_NOT_CONFIGURED');
    let pending:Pending|null=null;
    try {const saved=await this.storage.getItem('etd:pending');pending=saved?JSON.parse(saved) as Pending:null;} catch{}
    if((pending?.transport ?? 'native')!==transport || (transport==='loopback' && pending?.purpose!=='OAUTH'))
      throw Error('AUTH_REDIRECT_INVALID');
    const {code,purpose}=parseAuthCallback(raw,pending?.provider===this.providerOrigin?pending:null);
    await this.storage.removeItem('etd:pending'); // a code is single-use; prevent replay
    if(purpose==='RESET') {
      await this.storage.setItem('etd:recovery',this.providerOrigin);
      this.recovery=true;
      this.current=blank('SIGNED_OUT');
    }
    const {data,error}=await this.client.auth.exchangeCodeForSession(code);
    if(error || !data.user || !data.session) throw failCode(error);
    // Keep recovery marker until password update, explicit logout or confirmed invalid session.
    if(purpose==='RESET') {
      this.verified={account:this.account(data.user),at:Date.now(),provider:this.providerOrigin};
      await this.storage.setItem('etd:verified',JSON.stringify(this.verified));
      return this.current=this.authorized('RECOVERY_PASSWORD',this.verified);
    }
    return this.accepted(data.user);
  }
  async changePassword(input:{password:string}):Promise<AuthStatus> {
    if(!this.client || !this.verified || !this.recovery || this.current.mode!=='RECOVERY_PASSWORD') throw Error('AUTH_SESSION_EXPIRED');
    const verified=await this.client.auth.getUser();
    if(verified.error || verified.data.user?.id!==this.verified.account.id) throw Error('AUTH_SESSION_EXPIRED');
    const {data,error}=await this.client.auth.updateUser({password:checkPassword(input.password)});
    if(error || !data.user) throw failCode(error);
    return this.accepted(data.user);
  }
  /** Admin API: always live verified session; no remote action is permitted with offline trust. */
  async adminRequest(action:string,payload:Record<string,unknown>={}):Promise<unknown>{
    if(!this.client||this.current.mode!=='AUTHENTICATED')throw Error('ADMIN_ONLINE_REQUIRED');
    const accountId=this.verified?.account.id;
    const {data:sessionData,error:sessionError}=await this.client.auth.getSession();
    const session=sessionData.session;
    if(sessionError||!session||session.user.id!==accountId)throw Error('AUTH_SESSION_EXPIRED');
    const {data:user,error:userError}=await this.client.auth.getUser(session.access_token);
    if(userError||!user.user||user.user.id!==accountId||this.verified?.account.id!==accountId||this.current.mode!=='AUTHENTICATED')throw Error('AUTH_SESSION_EXPIRED');
    const {data,error}=await this.client.functions.invoke('etd-admin',{headers:{Authorization:`Bearer ${session.access_token}`},body:{action,payload}});
    if(this.verified?.account.id!==accountId||this.current.mode!=='AUTHENTICATED')throw Error('AUTH_SESSION_EXPIRED');
    if(error){
      const ctx=error as {context?:Response};
      if(ctx.context && typeof ctx.context.json==='function'){
        const body=await ctx.context.json().catch(()=>null) as {error?:{code?:string}}|null;
        if(body?.error?.code)throw Error(body.error.code);
      }
      throw Error('ADMIN_UNAVAILABLE');
    }
    return data;
  }
  async mfaFactors():Promise<{factor_ids:string[]}>{
    if(!this.client||this.current.mode!=='AUTHENTICATED')throw Error('ADMIN_ONLINE_REQUIRED');
    const {data,error}=await this.client.auth.mfa.listFactors();
    if(error||!data)throw Error('MFA_UNAVAILABLE');
    return {factor_ids:data.totp.filter(x=>x.status==='verified').map(x=>x.id)};
  }
  async mfaEnroll():Promise<{factor_id:string;qr_code:string}>{
    if(!this.client||this.current.mode!=='AUTHENTICATED')throw Error('ADMIN_ONLINE_REQUIRED');
    const friendlyName='Evil Twin Detector';
    // A previous QR conversion error can leave a Supabase TOTP factor unverified.
    // Only remove this app's UNVERIFIED attempts. Never touch verified factors.
    const {data:factors,error:listError}=await this.client.auth.mfa.listFactors();
    if(listError||!factors)throw Error('MFA_UNAVAILABLE');
    const abandoned=factors.all.filter(f=>f.factor_type==='totp' && f.status==='unverified' &&
      (f.friendly_name===friendlyName || f.friendly_name==='Evil Twin Detector 2.0'));
    for(const factor of abandoned){
      const {error}=await this.client.auth.mfa.unenroll({factorId:factor.id});
      if(error)throw Error('MFA_PENDING_CLEANUP_FAILED');
    }
    const {data,error}=await this.client.auth.mfa.enroll({factorType:'totp',friendlyName});
    if(error||!data?.totp?.qr_code)throw Error('MFA_ENROLL_FAILED');
    try {
      const qr=normalizeMfaQr(data.totp.qr_code);
      return {factor_id:data.id,qr_code:qr};
    } catch {
      // An unusable QR must not leave another orphaned unverified factor.
      const {error:cleanupError}=await this.client.auth.mfa.unenroll({factorId:data.id});
      if(cleanupError)throw Error('MFA_PENDING_CLEANUP_FAILED');
      throw Error('MFA_ENROLL_UNSUPPORTED_QR');
    }
  }
  async mfaVerify(input:{factor_id:string;code:string}):Promise<unknown>{
    if(!this.client||this.current.mode!=='AUTHENTICATED')throw Error('ADMIN_ONLINE_REQUIRED');
    if(!/^[0-9a-f-]{36}$/i.test(input.factor_id)||!/^[0-9]{6}$/.test(input.code))throw Error('MFA_INVALID_CODE');
    const challenge=await this.client.auth.mfa.challenge({factorId:input.factor_id});
    if(challenge.error||!challenge.data?.id)throw Error('MFA_CHALLENGE_FAILED');
    const answer=await this.client.auth.mfa.verify({factorId:input.factor_id,challengeId:challenge.data.id,code:input.code});
    if(answer.error||!answer.data)throw Error('MFA_INVALID_CODE');
    return this.adminRequest('me');
  }

  async signOut():Promise<AuthStatus> {
    this.cancelGoogle();
    let remoteRevocationUnconfirmed=false;
    if(this.client) {
      try {const {error}=await this.client.auth.signOut({scope:'global'});
        remoteRevocationUnconfirmed=!!error;} catch {remoteRevocationUnconfirmed=true;}
      try {await this.client.auth.signOut({scope:'local'});} catch {}
    }
    this.verified=null;this.lastCheck=0;this.recovery=false;
    this.current=blank('SIGNED_OUT',remoteRevocationUnconfirmed?'AUTH_REMOTE_REVOCATION_UNCONFIRMED':null);
    try { await this.storage.clearIdentity(); } catch { this.client=null;return this.current=blank('CONFIGURATION_REQUIRED','AUTH_STORAGE_UNAVAILABLE'); }
    return this.current;
  }
}
