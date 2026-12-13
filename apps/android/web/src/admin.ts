import type { AdminActions, AdminMe, AdminUsers, GlobalSetting, ModelCatalogItem, AdminAuditItem } from '@etd/contracts';
import { androidIdentity } from './auth';
const request=async<T>(action:string,payload:Record<string,unknown>={}):Promise<T>=>
  androidIdentity.adminRequest(action,payload) as Promise<T>;
export const androidAdmin:AdminActions={
  me:()=>request<AdminMe>('me'),
  mfaFactors:()=>androidIdentity.mfaFactors(),
  mfaEnroll:()=>androidIdentity.mfaEnroll(),
  mfaVerify:input=>androidIdentity.mfaVerify(input) as Promise<AdminMe>,
  users:input=>request<AdminUsers>('users.list',input),
  changeRole:input=>request<{updated:true}>('roles.change',input),
  settings:()=>request<{items:GlobalSetting[]}>('settings.list'),
  saveSetting:input=>request<{revision:number}>('settings.update',input),
  models:()=>request<{items:ModelCatalogItem[]}>('models.list'),
  registerModel:input=>request<{registered:true}>('models.register',input),
  changeModel:input=>request<{updated:true}>('models.status',input),
  audit:input=>request<{items:AdminAuditItem[];page:number;limit:number}>('audit.list',input),
};
