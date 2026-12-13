-- Uso manual: psql -v ON_ERROR_STOP=1 -v master_user_uuid='<UUID REAL>' -f infra/supabase/bootstrap_master.sql
-- Executar SOMENTE em conexão administrativa segura, após verificar identidade e MFA TOTP.
-- O parâmetro é UUID do provedor auth.users; NÃO é e-mail nem senha.
begin;
select pg_advisory_xact_lock(20261122,9);
-- psql variables are not interpolated inside dollar-quoted blocks. Set session-local GUC via set_config.
select set_config('etd.bootstrap_target', :'master_user_uuid', true);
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
