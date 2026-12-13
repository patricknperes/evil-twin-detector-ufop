// Deno / Supabase Edge Function. Never deploy a service key to clients.
import { createClient } from 'npm:@supabase/supabase-js@2';

const URL_VALUE = Deno.env.get('SUPABASE_URL') || '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const PERMITTED_ORIGINS = new Set((Deno.env.get('ETD_ALLOWED_ORIGINS') || 'https://localhost,capacitor://localhost')
  .split(',').map((v) => v.trim()).filter(Boolean));
const actions = new Set(['me','users.list','roles.change','settings.list','settings.update',
  'models.list','models.register','models.status','audit.list','imports.authorize','local.authorize']);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const sha = /^[a-f0-9]{64}$/;
const version = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$/;
const keySet = new Set(['min_scan_interval_seconds','max_history_days','allow_historical_import']);
const validObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const boundedInt = (v: unknown, min: number, max: number): v is number =>
  Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
class Failed extends Error {
  constructor(public readonly code: string, public readonly http: number) { super(code); }
}
function validate(action:string, p:Record<string,unknown>) {
  const keys = Object.keys(p);
  const shape=(names:string[])=> {if(keys.some(k=>!names.includes(k)))throw new Failed('INVALID_INPUT',400);};
  if(['me','settings.list','models.list'].includes(action))shape([]);
  if(['users.list','audit.list'].includes(action)){
    shape(['page','limit']);
    if(!boundedInt(p.page,1,10000)||!boundedInt(p.limit,1,50))throw new Failed('INVALID_INPUT',400);
  }
  if(action==='local.authorize'){
    shape(['capability']);
    if(!['science','models','diagnostics','metrics','reports'].includes(String(p.capability)))
      throw new Failed('INVALID_INPUT',400);
  }
  if(action==='imports.authorize'){
    shape(['operation']);
    if(!['upload','list','details','start','cancel','results','export'].includes(String(p.operation)))
      throw new Failed('INVALID_INPUT',400);
  }
  if(action==='roles.change') {
    shape(['user_id','role']);
    if(typeof p.user_id!=='string'||!uuid.test(p.user_id)||!['USER','MASTER_ADMIN'].includes(String(p.role)))
      throw new Failed('INVALID_INPUT',400);
  }
  if(action==='settings.update'){
    shape(['key','value','revision']);
    if(!keySet.has(String(p.key))||!boundedInt(p.revision,1,2**53-1))throw new Failed('INVALID_INPUT',400);
    if(p.key==='allow_historical_import' ? typeof p.value!=='boolean' :
      p.key==='min_scan_interval_seconds' ? !boundedInt(p.value,120,3600) : !boundedInt(p.value,1,3650))
      throw new Failed('INVALID_INPUT',400);
  }
  if(action==='models.register'){
    shape(['version','manifest_sha256']);
    if(typeof p.version!=='string'||!version.test(p.version)||typeof p.manifest_sha256!=='string'||!sha.test(p.manifest_sha256))
      throw new Failed('INVALID_INPUT',400);
  }
  if(action==='models.status'){
    shape(['version','status']);
    if(typeof p.version!=='string'||!version.test(p.version)||!['METADATA_REVIEWED','ARCHIVED'].includes(String(p.status)))
      throw new Failed('INVALID_INPUT',400);
  }
}

function response(status:number, object:unknown, headers:Record<string,string>={}) {
  return new Response(JSON.stringify(object),{status,headers:{'content-type':'application/json; charset=utf-8',
    'cache-control':'no-store','x-content-type-options':'nosniff',...headers}});
}
function errorCode(value: unknown): string {
  const message = value instanceof Error ? value.message : '';
  if(/ETD_LAST_MASTER_DENIED/.test(message))return 'LAST_MASTER_DENIED';
  if(/ETD_SELF_ROLE_CHANGE_DENIED/.test(message))return 'SELF_ROLE_CHANGE_DENIED';
  if(/ETD_REVISION_CONFLICT/.test(message))return 'REVISION_CONFLICT';
  if(/ETD_INVALID_MODEL_TRANSITION/.test(message))return 'INVALID_MODEL_TRANSITION';
  if(/duplicate key/.test(message))return 'DUPLICATE_MODEL';
  return 'ADMIN_OPERATION_FAILED';
}

Deno.serve(async(req)=>{
  const origin=req.headers.get('origin');
  if(origin&&!PERMITTED_ORIGINS.has(origin))return response(403,{error:{code:'ORIGIN_DENIED'}});
  const cors:Record<string,string>=origin?{
    'access-control-allow-origin':origin,'vary':'Origin',
    'access-control-allow-headers':'authorization, apikey, content-type, x-client-info',
    'access-control-allow-methods':'POST, OPTIONS'}:{};
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:{...cors,'cache-control':'no-store'}});
  if(req.method!=='POST')return response(405,{error:{code:'METHOD_NOT_ALLOWED'}},cors);
  if(!URL_VALUE||!SERVICE_KEY)return response(503,{error:{code:'ADMIN_NOT_CONFIGURED'}},cors);
  if(Number(req.headers.get('content-length')||'0')>16_384)return response(413,{error:{code:'PAYLOAD_TOO_LARGE'}},cors);
  const bearer=req.headers.get('authorization')||'';
  if(!/^Bearer [A-Za-z0-9_.-]{30,12000}$/.test(bearer))return response(401,{error:{code:'AUTH_REQUIRED'}},cors);
  const jwt=bearer.slice(7);
  const server=createClient(URL_VALUE,SERVICE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
  let actor:string|null=null;
  let action='';
  try {
    // Auth server checks the session; getClaims independently verifies JWT's signed AAL claim.
    const [{data:userData,error:userError},{data:claimsData,error:claimsError}]=await Promise.all([
      server.auth.getUser(jwt),server.auth.getClaims(jwt),
    ]);
    if(userError||!userData.user||claimsError||!claimsData?.claims ||
       userData.user.id!==claimsData.claims.sub)throw new Failed('AUTH_INVALID',401);
    actor=userData.user.id;
    const text=await req.text();
    if(text.length>16_384)throw new Failed('PAYLOAD_TOO_LARGE',413);
    let body:unknown;
    try{body=JSON.parse(text);}catch{throw new Failed('INVALID_JSON',400);}
    if(!validObject(body)||Object.keys(body).some(k=>!['action','payload'].includes(k))||
       typeof body.action!=='string'||!actions.has(body.action)||
       (body.payload!==undefined&&!validObject(body.payload)))throw new Failed('INVALID_INPUT',400);
    action=body.action;
    const p=(body.payload||{}) as Record<string,unknown>;
    validate(action,p);
    const {data:roleData,error:roleError}=await server.from('etd_roles').select('role').eq('user_id',actor).maybeSingle();
    if(roleError)throw new Failed('ADMIN_UNAVAILABLE',503);
    const role=roleData?.role==='MASTER_ADMIN'?'MASTER_ADMIN':'USER';
    const aal=claimsData.claims.aal==='aal2'?'aal2':'aal1';
    if(action==='me')return response(200,{role,aal,mfa_required:role==='MASTER_ADMIN'&&aal!=='aal2'},cors);
    if(role!=='MASTER_ADMIN')throw new Failed('ADMIN_FORBIDDEN',403);
    if(aal!=='aal2')throw new Failed('MFA_REQUIRED',403);
    // Revalidation is mandatory; no admin functionality during offline/local trust.
    if(action==='local.authorize'){
      return response(200,{permitted:true,actor_user_id:actor,capability:p.capability},cors);
    }
    if(action==='imports.authorize'){
      // MASTER_ADMIN + AAL2 were verified above for this request. Global switch is
      // server-authoritative: it starts disabled until the operator enables it.
      const {data:flag,error:flagError}=await server.from('etd_global_settings')
        .select('setting_value').eq('setting_key','allow_historical_import').single();
      if(flagError||!flag)throw new Failed('ADMIN_UNAVAILABLE',503);
      if(flag.setting_value!==true)throw new Failed('IMPORT_DISABLED_BY_POLICY',403);
      if(['upload','start','cancel','export'].includes(String(p.operation))){
        const {error:auditError}=await server.from('etd_admin_audit').insert({actor_user_id:actor,
          action:'imports.authorize',target_id:String(p.operation),permitted:true,reason_code:null});
        if(auditError)throw new Failed('AUDIT_WRITE_FAILED',503);
      }
      return response(200,{permitted:true,actor_user_id:actor,operation:p.operation},cors);
    }
    if(action==='users.list'){
      const {data,error}=await server.auth.admin.listUsers({page:p.page as number,perPage:p.limit as number});
      if(error||!data)throw new Failed('ADMIN_UNAVAILABLE',503);
      const ids=data.users.map(u=>u.id);
      const roles=ids.length?await server.from('etd_roles').select('user_id,role').in('user_id',ids):{data:[],error:null};
      if(roles.error)throw new Failed('ADMIN_UNAVAILABLE',503);
      const roleMap=new Map((roles.data||[]).map(r=>[r.user_id,r.role]));
      return response(200,{page:p.page,limit:p.limit,users:data.users.map(u=>({
        id:u.id,email:u.email||null,display_name:typeof u.user_metadata?.full_name==='string'?u.user_metadata.full_name.trim().slice(0,100)||null:null,created_at:u.created_at,email_confirmed:!!u.email_confirmed_at,
        role:roleMap.get(u.id)==='MASTER_ADMIN'?'MASTER_ADMIN':'USER'})),
        has_more:data.users.length===(p.limit as number)},cors);
    }
    if(action==='roles.change'){
      const {error}=await server.rpc('etd_change_role',{p_actor:actor,p_target:p.user_id,p_role:p.role});
      if(error)throw new Failed(errorCode(error),errorCode(error)==='ADMIN_OPERATION_FAILED'?500:409);
      return response(200,{updated:true},cors);
    }
    if(action==='settings.list'){
      const {data,error}=await server.from('etd_global_settings').select('setting_key,setting_value,revision,modified_at').order('setting_key');
      if(error)throw new Failed('ADMIN_UNAVAILABLE',503);
      return response(200,{items:data},cors);
    }
    if(action==='settings.update'){
      const {data,error}=await server.rpc('etd_set_global_setting',{
        p_actor:actor,p_key:p.key,p_value:p.value,p_revision:p.revision});
      if(error)throw new Failed(errorCode(error),errorCode(error)==='REVISION_CONFLICT'?409:500);
      return response(200,{revision:data},cors);
    }
    if(action==='models.list'){
      const {data,error}=await server.from('etd_model_catalog').select('model_version,manifest_sha256,status,created_at,updated_at')
        .order('created_at',{ascending:false}).limit(100);
      if(error)throw new Failed('ADMIN_UNAVAILABLE',503);
      return response(200,{items:data},cors);
    }
    if(action==='models.register'){
      const {error}=await server.rpc('etd_register_model',{
        p_actor:actor,p_version:p.version,p_sha:p.manifest_sha256});
      if(error)throw new Failed(errorCode(error),409);
      return response(201,{registered:true},cors);
    }
    if(action==='models.status'){
      const {error}=await server.rpc('etd_change_model_status',{
        p_actor:actor,p_version:p.version,p_status:p.status});
      if(error)throw new Failed(errorCode(error),409);
      return response(200,{updated:true},cors);
    }
    if(action==='audit.list'){
      const start=((p.page as number)-1)*(p.limit as number);
      const {data,error}=await server.from('etd_admin_audit')
        .select('event_id,occurred_at,actor_user_id,action,target_id,permitted,reason_code')
        .order('occurred_at',{ascending:false}).order('event_id',{ascending:false})
        .range(start,start+(p.limit as number)-1);
      if(error)throw new Failed('ADMIN_UNAVAILABLE',503);
      return response(200,{items:data,page:p.page,limit:p.limit},cors);
    }
    throw new Failed('INVALID_ACTION',400);
  }catch(e){
    const fail=e instanceof Failed?e:new Failed('ADMIN_UNAVAILABLE',503);
    // Log denials when actor was cryptographically authenticated. Never store request bodies or tokens.
    if(actor&&action&&action!=='me'){
      await server.from('etd_admin_audit').insert({actor_user_id:actor,action:action.slice(0,80),
        target_id:null,permitted:false,reason_code:fail.code}).then(()=>undefined,()=>undefined);
    }
    return response(fail.http,{error:{code:fail.code}},cors);
  }
});
