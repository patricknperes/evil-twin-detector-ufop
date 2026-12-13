/** Android identity: PKCE on Supabase; sessions encrypted with Android Keystore bridge. */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { App as CapacitorApp } from '@capacitor/app';
import { normalizeMfaQr, parseAuthCallback, type PendingAuthFlow, type AuthActions, type AuthOutcome, type AuthStatus } from '@etd/contracts';
import { mobile, isAndroidNative } from './native';

const REDIRECT = 'eviltd://auth/callback';
const WINDOW_MS = 12 * 60 * 60 * 1000;
const allowedOfflineWindow = (at:number,now:number=Date.now()) =>
  Number.isFinite(at) && at > 0 && at <= now + 60_000 && now < at + WINDOW_MS;
type Account = NonNullable<AuthStatus['account']>;
type Verified = {account:Account;at:number};
type Pending = PendingAuthFlow;
const empty=(mode:AuthStatus['mode'],reason_code:string|null=null):AuthStatus=>({
  mode,reason_code,role:'USER',account:null,verified_at_utc:null,offline_trust_until_utc:null,
});
function isNetwork(error:unknown):boolean {
  const e=error as {name?:string;status?:number};
  return e?.name==='AuthRetryableFetchError'||e?.status===0||(typeof e?.status==='number'&&e.status>=500);
}
function requestError(error:unknown):Error {
  const e=error as {code?:string;status?:number};
  if(e?.status===429||e?.code==='over_request_rate_limit')return Error('AUTH_RATE_LIMIT');
  if(e?.code==='email_not_confirmed')return Error('EMAIL_NOT_CONFIRMED');
  if(e?.code==='invalid_credentials')return Error('INVALID_CREDENTIALS');
  if(e?.code==='weak_password')return Error('AUTH_PASSWORD_WEAK');
  if(isNetwork(error))return Error('AUTH_NETWORK_UNAVAILABLE');
  return Error('AUTH_REQUEST_FAILED');
}
const emailValid=(email:string)=>{const s=email.trim().toLowerCase();
  if(s.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s))throw Error('INVALID_INPUT');return s;};
const passwordValid=(p:string)=>{if(p.length<12||p.length>128)throw Error('AUTH_PASSWORD_WEAK');return p;};
function nonce():string {const bytes=new Uint8Array(24);crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
const secure = {
  getItem:async(key:string):Promise<string|null> => (await mobile.secureGet({key})).value,
  setItem:async(key:string,value:string):Promise<void> => {await mobile.secureSet({key,value});},
  removeItem:async(key:string):Promise<void> => {await mobile.secureDelete({key});},
};

export class AndroidIdentity implements AuthActions {
  private client:SupabaseClient|null=null;
  private current:AuthStatus=empty('SIGNED_OUT');
  private verified:Verified|null=null;
  private recovery=false;
  private checkedAt=0;
  private callbackBusy=false;
  private subscriber:((status:AuthStatus)=>void)|null=null;
  constructor(){
    if(!isAndroidNative()){this.current=empty('CONFIGURATION_REQUIRED','AUTH_NOT_CONFIGURED');return;}
    const raw=import.meta.env.VITE_ETD_SUPABASE_URL?.trim()||'';
    const key=import.meta.env.VITE_ETD_SUPABASE_PUBLISHABLE_KEY?.trim()||'';
    try{const url=new URL(raw);
      if(url.protocol!=='https:'||!url.host.endsWith('.supabase.co')||url.port||!key||key.length<16)throw Error();
      this.client=createClient(url.href.replace(/\/$/,''),key,{auth:{flowType:'pkce',detectSessionInUrl:false,
        persistSession:true,autoRefreshToken:true,storage:secure}});
    }catch{this.current=empty('CONFIGURATION_REQUIRED','AUTH_NOT_CONFIGURED');}
  }
  async initialize(onStatus:(status:AuthStatus)=>void):Promise<AuthStatus>{
    this.subscriber=onStatus;
    if(!this.client)return this.current;
    const saved=await secure.getItem('etd:verified');
    if(saved) {try{const value=JSON.parse(saved) as Verified;
      if(value.account?.id&&typeof value.at==='number')this.verified=value;}catch{}}
    await CapacitorApp.addListener('appUrlOpen',({url})=>{void this.handleCallback(url).catch(()=>{
      this.current={...this.current,reason_code:'AUTH_REDIRECT_INVALID'};this.subscriber?.(this.current);
    });});
    const launch=await CapacitorApp.getLaunchUrl();
    if(launch?.url?.startsWith(REDIRECT)){
      await this.handleCallback(launch.url).catch(()=>undefined);
    }
    return this.status();
  }
  private visible(mode:'AUTHENTICATED'|'OFFLINE_LIMITED'|'RECOVERY_PASSWORD',v:Verified):AuthStatus{
    return {mode,account:v.account,role:'USER',reason_code:mode==='OFFLINE_LIMITED'?'AUTH_OFFLINE_LIMITED':null,
      verified_at_utc:new Date(v.at).toISOString(),offline_trust_until_utc:new Date(v.at+WINDOW_MS).toISOString()};
  }
  private user(user:{id:string;email?:string;user_metadata?:Record<string,unknown>}):Account{
    const name=user.user_metadata?.full_name;
    return {id:user.id,email:user.email??null,display_name:typeof name==='string'?name.slice(0,100):null};
  }
  private allowed():boolean{return !!this.verified&&allowedOfflineWindow(this.verified.at)&&
    ['AUTHENTICATED','OFFLINE_LIMITED'].includes(this.current.mode);}
  private async bindNative():Promise<void>{
    if(!this.verified)return;
    const session=await this.client?.auth.getSession().catch(()=>null);
    const token=session?.data.session?.access_token || undefined;
    await mobile.bindIdentity({accountId:this.verified.account.id,
      trustUntilUtc:new Date(this.verified.at+WINDOW_MS).toISOString(),...(token ? {accessToken:token} : {}),
      projectUrl:import.meta.env.VITE_ETD_SUPABASE_URL,publishableKey:import.meta.env.VITE_ETD_SUPABASE_PUBLISHABLE_KEY});
  }
  private async accept(user:{id:string;email?:string;user_metadata?:Record<string,unknown>}):Promise<AuthStatus>{
    this.recovery=false;this.verified={account:this.user(user),at:Date.now()};this.checkedAt=Date.now();
    await secure.setItem('etd:verified',JSON.stringify(this.verified));
    await this.bindNative();
    this.current=this.visible('AUTHENTICATED',this.verified);this.subscriber?.(this.current);return this.current;
  }
  private async offline():Promise<AuthStatus>{
    if(this.verified&&allowedOfflineWindow(this.verified.at)){
      try {
        await this.bindNative();
        this.current=this.visible('OFFLINE_LIMITED',this.verified);
      } catch {
        // A stale JS identity cannot bypass the independent Keystore trust gate.
        await mobile.unbindIdentity().catch(()=>undefined);
        this.current=empty('SESSION_EXPIRED','AUTH_NATIVE_REVERIFY_REQUIRED');
      }
    }else{
      await mobile.unbindIdentity().catch(()=>undefined);
      this.current=empty('SESSION_EXPIRED','AUTH_SESSION_EXPIRED');
    }
    this.subscriber?.(this.current);return this.current;
  }
  async status():Promise<AuthStatus>{
    if(!this.client)return this.current;
    if(this.recovery&&this.verified)return this.current=this.visible('RECOVERY_PASSWORD',this.verified);
    if(this.allowed()&&Date.now()-this.checkedAt<90_000)return this.current;
    try{
      const {data:cached,error:sessionError}=await this.client.auth.getSession();
      if(sessionError&&isNetwork(sessionError))return this.offline();
      if(!cached.session&&!this.verified){this.current=empty(this.current.mode==='EMAIL_VERIFICATION_PENDING'?'EMAIL_VERIFICATION_PENDING':'SIGNED_OUT',this.current.reason_code==='AUTH_REDIRECT_INVALID'?'AUTH_REDIRECT_INVALID':null);this.subscriber?.(this.current);return this.current;}
      const {data,error}=await this.client.auth.getUser();
      if(error){if(isNetwork(error))return this.offline();
        await this.clearLocal();this.current=empty('SESSION_EXPIRED','AUTH_SESSION_EXPIRED');return this.current;}
      if(!data.user){await this.clearLocal();return this.current=empty('SIGNED_OUT');}
      return this.accept(data.user);
    }catch(e){if((e as Error).message==='AUTH_STORAGE_UNAVAILABLE')throw e;return this.offline();}
  }
  async signIn(input:{email:string;password:string}):Promise<AuthStatus>{
    if(!this.client)throw Error('AUTH_NOT_CONFIGURED');
    const {data,error}=await this.client.auth.signInWithPassword({email:emailValid(input.email),password:input.password});
    if(error||!data.user||!data.session)throw requestError(error);
    return this.accept(data.user);
  }
  private async newRedirect(purpose:Pending['purpose']):Promise<string>{
    const value=nonce();await secure.setItem('etd:pending',JSON.stringify({nonce:value,purpose,expires:Date.now()+60*60*1000}));
    return `${REDIRECT}?nonce=${value}`;
  }
  async signUp(input:{name:string;email:string;password:string}):Promise<AuthOutcome>{
    if(!this.client)throw Error('AUTH_NOT_CONFIGURED');
    if(!input.name.trim()||input.name.length>100)throw Error('INVALID_INPUT');
    const redirect=await this.newRedirect('SIGNUP');
    const {data,error}=await this.client.auth.signUp({email:emailValid(input.email),password:passwordValid(input.password),
      options:{emailRedirectTo:redirect,data:{full_name:input.name.trim()}}});
    if(error)throw requestError(error);
    if(data.session){await this.client.auth.signOut({scope:'local'});throw Error('AUTH_EMAIL_CONFIRMATION_REQUIRED');}
    this.current=empty('EMAIL_VERIFICATION_PENDING');return {message_code:'EMAIL_VERIFICATION_SENT'};
  }
  async google():Promise<AuthOutcome>{
    if(!this.client)throw Error('AUTH_NOT_CONFIGURED');
    const redirect=await this.newRedirect('OAUTH');
    const {data,error}=await this.client.auth.signInWithOAuth({provider:'google',options:{redirectTo:redirect,skipBrowserRedirect:true}});
    if(error||!data.url)throw requestError(error);
    const url=new URL(data.url);const project=new URL(import.meta.env.VITE_ETD_SUPABASE_URL);
    if(url.origin!==project.origin||!url.pathname.startsWith('/auth/v1/authorize'))throw Error('AUTH_BROWSER_UNAVAILABLE');
    await mobile.openAuthUrl({url:data.url});return {message_code:'OAUTH_BROWSER_OPENED'};
  }
  async resetPassword(input:{email:string}):Promise<AuthOutcome>{
    if(!this.client)throw Error('AUTH_NOT_CONFIGURED');
    const redirect=await this.newRedirect('RESET');
    const {error}=await this.client.auth.resetPasswordForEmail(emailValid(input.email),{redirectTo:redirect});
    if(error)throw requestError(error);return {message_code:'PASSWORD_RESET_SENT'};
  }
  private async handleCallback(raw:string):Promise<void>{
    if(!this.client||this.callbackBusy||!raw.startsWith(REDIRECT))return;
    this.callbackBusy=true;
    try{const pendingRaw=await secure.getItem('etd:pending');
      const pending=pendingRaw?JSON.parse(pendingRaw) as Pending:null;
      const {code,purpose}=parseAuthCallback(raw,pending);await secure.removeItem('etd:pending');
      const {data,error}=await this.client.auth.exchangeCodeForSession(code);
      if(error||!data.user||!data.session)throw requestError(error);
      if(purpose==='RESET'){
        this.recovery=true;this.verified={account:this.user(data.user),at:Date.now()};
        await secure.setItem('etd:verified',JSON.stringify(this.verified));
        await mobile.unbindIdentity(); // A password-reset link cannot grant scan access.
        this.current=this.visible('RECOVERY_PASSWORD',this.verified);this.subscriber?.(this.current);
      }else await this.accept(data.user);
    }finally{this.callbackBusy=false;}
  }
  async changePassword(input:{password:string}):Promise<AuthStatus>{
    if(!this.client||!this.verified)throw Error('AUTH_SESSION_EXPIRED');
    const {data,error}=await this.client.auth.updateUser({password:passwordValid(input.password)});
    if(error||!data.user)throw requestError(error);return this.accept(data.user);
  }
  private async clearLocal():Promise<void>{
    await mobile.unbindIdentity();await mobile.secureClear();this.verified=null;this.recovery=false;this.checkedAt=0;
  }
  /** Admin API: always live verified session; no remote action is permitted with offline trust. */
  async adminRequest(action:string,payload:Record<string,unknown>={}):Promise<unknown>{
    if(!this.client||this.current.mode!=='AUTHENTICATED')throw Error('ADMIN_ONLINE_REQUIRED');
    const {data:user,error:userError}=await this.client.auth.getUser();
    if(userError||!user.user||user.user.id!==this.verified?.account.id)throw Error('AUTH_SESSION_EXPIRED');
    const {data,error}=await this.client.functions.invoke('etd-admin',{body:{action,payload}});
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
    const {data,error}=await this.client.auth.mfa.enroll({factorType:'totp',friendlyName:'Evil Twin Detector'});
    if(error||!data?.totp?.qr_code)throw Error('MFA_ENROLL_FAILED');
    const qr=normalizeMfaQr(data.totp.qr_code);
    return {factor_id:data.id,qr_code:qr};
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

  async signOut():Promise<AuthStatus>{
    let remoteRevocationUnconfirmed=false;
    if(this.client){try{const {error}=await this.client.auth.signOut({scope:'global'});remoteRevocationUnconfirmed=!!error;}catch{remoteRevocationUnconfirmed=true;}
      try{await this.client.auth.signOut({scope:'local'});}catch{}}
    await this.clearLocal();this.current=empty('SIGNED_OUT',remoteRevocationUnconfirmed?'AUTH_REMOTE_REVOCATION_UNCONFIRMED':null);this.subscriber?.(this.current);return this.current;
  }
}
export const androidIdentity = new AndroidIdentity();
