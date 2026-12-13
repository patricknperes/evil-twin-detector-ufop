-- SQL Editor: substitua SOMENTE o UUID de exemplo pelo UUID confirmado e com MFA verificado.
-- Revise o projeto antes de executar; não utilize se já existe MASTER_ADMIN.
-- Executar SOMENTE em conexão administrativa segura, após verificar identidade e MFA TOTP.
-- O parâmetro é UUID do provedor auth.users; NÃO é e-mail nem senha.
begin;
select pg_advisory_xact_lock(20261122,9);
-- UUID placeholder intentionally cannot match a real account unless explicitly replaced.
select set_config('etd.bootstrap_target', '00000000-0000-0000-0000-000000000000', true);
do $$
declare target_uuid uuid := current_setting('etd.bootstrap_target')::uuid;
begin
 if exists(select 1 from public.etd_roles where role='MASTER_ADMIN') then
   raise exception 'ETD_MASTER_ALREADY_PROVISIONED';
 end if;
 if not exists(select 1 from auth.users where id=target_uuid and email_confirmed_at is not null) then
   raise exception 'ETD_MASTER_IDENTITY_NOT_CONFIRMED';
 end if;
 if not exists(select 1 from auth.mfa_factors where user_id=target_uuid and status='verified' and factor_type='totp') then
   raise exception 'ETD_MASTER_MFA_NOT_VERIFIED';
 end if;
 insert into public.etd_roles(user_id,role) values(target_uuid,'MASTER_ADMIN');
 insert into public.etd_admin_audit(actor_user_id,action,target_id,permitted,reason_code)
 values(target_uuid,'master.bootstrap',target_uuid::text,true,'OPERATOR_PROVISIONED');
end $$;
commit;
