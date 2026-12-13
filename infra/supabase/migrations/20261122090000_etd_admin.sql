-- Executar pelo Supabase CLI com acesso de migração (nunca pelo cliente).
-- Identidade em auth.users. Papéis NÃO dependem de user_metadata nem de app_metadata editáveis.
create type public.etd_user_role as enum ('USER', 'MASTER_ADMIN');
create type public.etd_model_catalog_status as enum ('DRAFT','METADATA_REVIEWED','ARCHIVED');

create table public.etd_roles (
 user_id uuid primary key references auth.users(id) on delete cascade,
 role public.etd_user_role not null default 'USER',
 assigned_by uuid references auth.users(id) on delete set null,
 assigned_at timestamptz not null default now()
);
create index etd_roles_role_idx on public.etd_roles(role);
create table public.etd_global_settings (
 setting_key text primary key check (setting_key in ('min_scan_interval_seconds','max_history_days','allow_historical_import')),
 setting_value jsonb not null,
 revision bigint not null default 1 check (revision>0),
 modified_at timestamptz not null default now(),
 modified_by uuid references auth.users(id) on delete set null
);
insert into public.etd_global_settings(setting_key,setting_value) values
 ('min_scan_interval_seconds','120'::jsonb),
 ('max_history_days','365'::jsonb),
 ('allow_historical_import','false'::jsonb);
create table public.etd_model_catalog (
 model_version text primary key check (length(model_version) between 1 and 120),
 manifest_sha256 text not null check (manifest_sha256 ~ '^[0-9a-f]{64}$'),
 status public.etd_model_catalog_status not null default 'DRAFT',
 created_at timestamptz not null default now(),
 created_by uuid not null references auth.users(id),
 updated_at timestamptz not null default now(),
 updated_by uuid not null references auth.users(id)
);
create table public.etd_admin_audit (
 event_id uuid primary key default gen_random_uuid(),
 occurred_at timestamptz not null default now(),
 actor_user_id uuid null references auth.users(id) on delete set null,
 action text not null check (length(action) between 2 and 80),
 target_id text null check (length(target_id) <= 160),
 permitted boolean not null,
 reason_code text null check(length(reason_code)<=80)
);
create index etd_admin_audit_time_idx on public.etd_admin_audit (occurred_at desc, event_id desc);
create index etd_admin_audit_actor_idx on public.etd_admin_audit (actor_user_id, occurred_at desc);

-- Sem políticas permissivas: nenhuma tabela administrativa disponível a clientes comuns.
alter table public.etd_roles enable row level security;
alter table public.etd_global_settings enable row level security;
alter table public.etd_model_catalog enable row level security;
alter table public.etd_admin_audit enable row level security;
revoke all on public.etd_roles, public.etd_global_settings, public.etd_model_catalog, public.etd_admin_audit from anon, authenticated, public;
grant select, insert, update, delete on public.etd_roles, public.etd_global_settings, public.etd_model_catalog to service_role;
grant select, insert on public.etd_admin_audit to service_role;

create function public.etd_audit_immutable() returns trigger language plpgsql
 set search_path = '' as $$ begin raise exception 'ETD_AUDIT_IMMUTABLE'; end $$;
create trigger etd_audit_no_mutation before update or delete on public.etd_admin_audit
 for each row execute function public.etd_audit_immutable();

-- Chamadas apenas pelo service_role, depois da verificação JWT+AAL2+papel na Edge Function.
-- Rechecagem de papel/guardas transacionais no banco; nenhuma função recebe JWT autodeclarado.
create function public.etd_change_role(p_actor uuid,p_target uuid,p_role public.etd_user_role)
returns void language plpgsql security definer set search_path = '' as $$
declare old_role public.etd_user_role;
begin
 perform pg_catalog.pg_advisory_xact_lock(20261122,9);
 if not exists(select 1 from public.etd_roles where user_id=p_actor and role='MASTER_ADMIN')
 then raise exception 'ETD_FORBIDDEN'; end if;
 if p_actor=p_target then raise exception 'ETD_SELF_ROLE_CHANGE_DENIED'; end if;
 if not exists(select 1 from auth.users where id=p_target) then raise exception 'ETD_TARGET_NOT_FOUND'; end if;
 select role into old_role from public.etd_roles where user_id=p_target;
 if old_role='MASTER_ADMIN' and p_role='USER' and
    (select count(*) from public.etd_roles where role='MASTER_ADMIN') <= 1
 then raise exception 'ETD_LAST_MASTER_DENIED';end if;
 insert into public.etd_roles(user_id,role,assigned_by) values(p_target,p_role,p_actor)
 on conflict (user_id) do update set role=excluded.role, assigned_by=excluded.assigned_by, assigned_at=now();
 insert into public.etd_admin_audit(actor_user_id,action,target_id,permitted)
 values(p_actor,'role.change',p_target::text,true);
end $$;

create function public.etd_set_global_setting(p_actor uuid,p_key text,p_value jsonb,p_revision bigint)
returns bigint language plpgsql security definer set search_path = '' as $$
declare next_revision bigint;
begin
 if not exists(select 1 from public.etd_roles where user_id=p_actor and role='MASTER_ADMIN')
 then raise exception 'ETD_FORBIDDEN'; end if;
 if not (p_key='min_scan_interval_seconds' and jsonb_typeof(p_value)='number' and
           p_value::text ~ '^[0-9]+$' and (p_value::text)::integer between 120 and 3600
       or p_key='max_history_days' and jsonb_typeof(p_value)='number' and
           p_value::text ~ '^[0-9]+$' and (p_value::text)::integer between 1 and 3650
       or p_key='allow_historical_import' and jsonb_typeof(p_value)='boolean')
 then raise exception 'ETD_INVALID_SETTING'; end if;
 update public.etd_global_settings set setting_value=p_value, revision=revision+1,
 modified_at=now(),modified_by=p_actor where setting_key=p_key and revision=p_revision
 returning revision into next_revision;
 if next_revision is null then raise exception 'ETD_REVISION_CONFLICT'; end if;
 insert into public.etd_admin_audit(actor_user_id,action,target_id,permitted)
 values(p_actor,'settings.update',p_key,true);
 return next_revision;
end $$;

create function public.etd_register_model(p_actor uuid,p_version text,p_sha text)
returns void language plpgsql security definer set search_path = '' as $$
begin
 if not exists(select 1 from public.etd_roles where user_id=p_actor and role='MASTER_ADMIN')
 then raise exception 'ETD_FORBIDDEN'; end if;
 if p_version !~ '^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$' or p_sha !~ '^[0-9a-f]{64}$'
 then raise exception 'ETD_INVALID_MODEL_METADATA';end if;
 insert into public.etd_model_catalog(model_version,manifest_sha256,created_by,updated_by)
 values(p_version,p_sha,p_actor,p_actor);
 insert into public.etd_admin_audit(actor_user_id,action,target_id,permitted)
 values(p_actor,'models.register',p_version,true);
end $$;

create function public.etd_change_model_status(p_actor uuid,p_version text,p_status public.etd_model_catalog_status)
returns void language plpgsql security definer set search_path = '' as $$
begin
 if not exists(select 1 from public.etd_roles where user_id=p_actor and role='MASTER_ADMIN')
 then raise exception 'ETD_FORBIDDEN'; end if;
 if p_status='DRAFT' then raise exception 'ETD_INVALID_MODEL_TRANSITION';end if;
 update public.etd_model_catalog set status=p_status,updated_at=now(),updated_by=p_actor
 where model_version=p_version and status='DRAFT';
 if not found then raise exception 'ETD_INVALID_MODEL_TRANSITION';end if;
 insert into public.etd_admin_audit(actor_user_id,action,target_id,permitted)
 values(p_actor,'models.status',p_version,true);
end $$;

revoke all on function public.etd_change_role(uuid,uuid,public.etd_user_role) from public, anon, authenticated;
revoke all on function public.etd_set_global_setting(uuid,text,jsonb,bigint) from public,anon,authenticated;
revoke all on function public.etd_register_model(uuid,text,text) from public,anon,authenticated;
revoke all on function public.etd_change_model_status(uuid,text,public.etd_model_catalog_status) from public,anon,authenticated;
grant execute on function public.etd_change_role(uuid,uuid,public.etd_user_role) to service_role;
grant execute on function public.etd_set_global_setting(uuid,text,jsonb,bigint) to service_role;
grant execute on function public.etd_register_model(uuid,text,text) to service_role;
grant execute on function public.etd_change_model_status(uuid,text,public.etd_model_catalog_status) to service_role;
