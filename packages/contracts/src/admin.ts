/** Server-verified role and AAL; never derive privileges from editable metadata. */
export type Role = 'USER' | 'MASTER_ADMIN';
export type Aal = 'aal1' | 'aal2';
export interface AdminMe { role:Role; aal:Aal; mfa_required:boolean }
export interface MfaEnrollment { factor_id:string; qr_code:string }
export interface AdminUser {id:string;email:string|null;display_name?:string|null;created_at:string;email_confirmed:boolean;role:Role}
export interface AdminUsers {users:AdminUser[];page:number;limit:number;has_more:boolean}
export interface GlobalSetting {setting_key:'min_scan_interval_seconds'|'max_history_days'|'allow_historical_import';
 setting_value:number|boolean;revision:number;modified_at:string}
export interface ModelCatalogItem {model_version:string;manifest_sha256:string;
 status:'DRAFT'|'METADATA_REVIEWED'|'ARCHIVED';created_at:string;updated_at:string}
export interface AdminAuditItem {event_id:string;occurred_at:string;actor_user_id:string|null;
 action:string;target_id:string|null;permitted:boolean;reason_code:string|null}
export interface AdminActions {
 me():Promise<AdminMe>;
 mfaFactors():Promise<{factor_ids:string[]}>;
 mfaEnroll():Promise<MfaEnrollment>;
 mfaVerify(input:{factor_id:string;code:string}):Promise<AdminMe>;
 users(input:{page:number;limit:number}):Promise<AdminUsers>;
 changeRole(input:{user_id:string;role:Role}):Promise<{updated:true}>;
 settings():Promise<{items:GlobalSetting[]}>;
 saveSetting(input:{key:GlobalSetting['setting_key'];value:boolean|number;revision:number}):Promise<{revision:number}>;
 models():Promise<{items:ModelCatalogItem[]}>;
 registerModel(input:{version:string;manifest_sha256:string}):Promise<{registered:true}>;
 changeModel(input:{version:string;status:'METADATA_REVIEWED'|'ARCHIVED'}):Promise<{updated:true}>;
 audit(input:{page:number;limit:number}):Promise<{items:AdminAuditItem[];page:number;limit:number}>;
}
