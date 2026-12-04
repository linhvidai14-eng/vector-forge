-- ============================================================================
-- VectorForge — Production Auth, Atomic Token Metering & Admin RLS Schema
-- Target: Supabase (PostgreSQL 15+)
-- Admins: holi1512@gmail.com, linhvidai14@gmail.com (Unlimited tokens + Admin UI)
-- Economy: 1,000 signup tokens | Auto daily refill up to 300 (non-stacking, VN UTC+7)
-- ============================================================================

-- 1. Private schema for SECURITY DEFINER helpers (never exposed via PostgREST API)
create schema if not exists private;

-- Helper: checks whether the currently authenticated JWT email is a VectorForge Admin
create or replace function private.is_vectorforge_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select lower(coalesce((select auth.jwt() ->> 'email'), '')) in (
    'holi1512@gmail.com',
    'linhvidai14@gmail.com'
  );
$$;

revoke all on function private.is_vectorforge_admin() from PUBLIC;
grant execute on function private.is_vectorforge_admin() to authenticated;

-- 2. Main user profiles & token balance table
create table if not exists public.vf_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  display_name text not null default '',
  avatar_url text not null default '',
  auth_provider text not null default 'email',
  role text not null default 'user' check (role in ('user', 'admin')),
  tokens integer not null default 1000 check (tokens >= 0),
  total_tokens_spent bigint not null default 0,
  total_actions integer not null default 0,
  last_refill_day date not null default ((now() at time zone 'Asia/Ho_Chi_Minh')::date),
  plan_tier text not null default 'free' check (plan_tier in ('free', 'pro', 'unlimited')),
  plan_expires_at timestamptz,
  is_banned boolean not null default false,
  admin_note text not null default '',
  created_at timestamptz not null default now(),
  last_active_at timestamptz not null default now()
);

create index if not exists vf_profiles_email_idx on public.vf_profiles (lower(email));
create index if not exists vf_profiles_created_at_idx on public.vf_profiles (created_at desc);
create index if not exists vf_profiles_last_active_idx on public.vf_profiles (last_active_at desc);

-- 3. Immutable usage audit log table
create table if not exists public.vf_usage_logs (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.vf_profiles (id) on delete cascade,
  user_email text not null,
  action_code text not null,
  action_label text not null,
  cost integer not null,
  balance_after integer not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists vf_usage_logs_user_id_idx on public.vf_usage_logs (user_id, created_at desc);
create index if not exists vf_usage_logs_created_at_idx on public.vf_usage_logs (created_at desc);

-- 4. Strict Row Level Security (RLS)
alter table public.vf_profiles enable row level security;
alter table public.vf_profiles force row level security;

alter table public.vf_usage_logs enable row level security;
alter table public.vf_usage_logs force row level security;

-- Users can ONLY read their own profile; Admins can read ALL profiles.
-- Notice: NO direct INSERT/UPDATE/DELETE policies for authenticated users —
-- ALL balance mutations go strictly through atomic server-side RPCs below!
drop policy if exists "vf_profiles_select_own_or_admin" on public.vf_profiles;
create policy "vf_profiles_select_own_or_admin"
  on public.vf_profiles
  for select
  to authenticated
  using (
    id = (select auth.uid())
    or (select private.is_vectorforge_admin())
  );

drop policy if exists "vf_usage_logs_select_own_or_admin" on public.vf_usage_logs;
create policy "vf_usage_logs_select_own_or_admin"
  on public.vf_usage_logs
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.is_vectorforge_admin())
  );

-- 5. Auto-provision profile on every new signup (Email / Google / Facebook)
create or replace function private.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(coalesce(new.email, ''));
  v_is_admin boolean := v_email in ('holi1512@gmail.com', 'linhvidai14@gmail.com');
  v_provider text := coalesce(new.raw_app_meta_data ->> 'provider', 'email');
  v_name text := coalesce(
    new.raw_user_meta_data ->> 'full_name',
    new.raw_user_meta_data ->> 'name',
    split_part(v_email, '@', 1)
  );
  v_avatar text := coalesce(
    new.raw_user_meta_data ->> 'avatar_url',
    new.raw_user_meta_data ->> 'picture',
    ''
  );
begin
  insert into public.vf_profiles (
    id, email, display_name, avatar_url, auth_provider,
    role, tokens, plan_tier, last_refill_day
  ) values (
    new.id,
    v_email,
    v_name,
    v_avatar,
    v_provider,
    case when v_is_admin then 'admin' else 'user' end,
    1000,
    case when v_is_admin then 'unlimited' else 'free' end,
    (now() at time zone 'Asia/Ho_Chi_Minh')::date
  )
  on conflict (id) do update set
    email = excluded.email,
    display_name = coalesce(nullif(excluded.display_name, ''), public.vf_profiles.display_name),
    avatar_url = coalesce(nullif(excluded.avatar_url, ''), public.vf_profiles.avatar_url),
    auth_provider = excluded.auth_provider,
    role = case when v_is_admin then 'admin' else public.vf_profiles.role end,
    plan_tier = case when v_is_admin then 'unlimited' else public.vf_profiles.plan_tier end;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created_vf on auth.users;
create trigger on_auth_user_created_vf
  after insert on auth.users
  for each row execute function private.handle_new_auth_user();

-- 6. RPC: Sync profile + apply daily 300-token non-stacking refill (Vietnam time UTC+7)
create or replace function public.vf_get_my_account()
returns public.vf_profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text := lower(coalesce((select auth.jwt() ->> 'email'), ''));
  v_is_admin boolean := v_email in ('holi1512@gmail.com', 'linhvidai14@gmail.com');
  v_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  v_row public.vf_profiles;
begin
  if v_uid is null then
    raise exception 'UNAUTHORIZED: Bạn cần đăng nhập để sử dụng VectorForge.';
  end if;

  -- Ensure profile row exists even for accounts created before trigger was installed
  insert into public.vf_profiles (
    id, email, display_name, auth_provider, role, tokens, plan_tier, last_refill_day
  ) values (
    v_uid,
    v_email,
    split_part(v_email, '@', 1),
    coalesce((select auth.jwt() -> 'app_metadata' ->> 'provider'), 'email'),
    case when v_is_admin then 'admin' else 'user' end,
    1000,
    case when v_is_admin then 'unlimited' else 'free' end,
    v_today
  )
  on conflict (id) do nothing;

  select * into v_row
  from public.vf_profiles
  where id = v_uid
  for update;

  -- Enforce admin privileges for the 2 designated admin emails
  if v_is_admin and (v_row.role <> 'admin' or v_row.plan_tier <> 'unlimited') then
    update public.vf_profiles
    set role = 'admin', plan_tier = 'unlimited', is_banned = false, last_active_at = now()
    where id = v_uid
    returning * into v_row;
    return v_row;
  end if;

  -- Expire timed Pro/Unlimited plan automatically when past plan_expires_at
  if v_row.plan_tier <> 'free'
     and v_row.role <> 'admin'
     and v_row.plan_expires_at is not null
     and v_row.plan_expires_at < now() then
    update public.vf_profiles
    set plan_tier = 'free', plan_expires_at = null
    where id = v_uid
    returning * into v_row;
  end if;

  -- Daily non-stacking refill: if new VN day and tokens < 300 -> restore to exactly 300
  if v_row.last_refill_day < v_today then
    update public.vf_profiles
    set
      tokens = greatest(tokens, 300),
      last_refill_day = v_today,
      last_active_at = now()
    where id = v_uid
    returning * into v_row;
  else
    update public.vf_profiles
    set last_active_at = now()
    where id = v_uid
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

revoke all on function public.vf_get_my_account() from PUBLIC;
grant execute on function public.vf_get_my_account() to authenticated;

-- 7. RPC: Atomic server-side token consumption (prevents DevTools tampering & race conditions)
create or replace function public.vf_consume_tokens(
  p_action_code text,
  p_action_label text,
  p_cost integer,
  p_metadata jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.vf_profiles;
  v_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  v_eff_cost integer := greatest(0, coalesce(p_cost, 0));
  v_is_unlimited boolean := false;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'reason', 'NOT_AUTHENTICATED');
  end if;

  -- Sync + refill first under row lock
  v_row := public.vf_get_my_account();

  select * into v_row
  from public.vf_profiles
  where id = v_uid
  for update;

  if v_row.is_banned then
    return jsonb_build_object('ok', false, 'reason', 'BANNED', 'balance', v_row.tokens);
  end if;

  v_is_unlimited := (
    v_row.role = 'admin'
    or v_row.plan_tier = 'unlimited'
    or (v_row.plan_tier = 'pro' and (v_row.plan_expires_at is null or v_row.plan_expires_at >= now()))
  );

  if v_is_unlimited then
    update public.vf_profiles
    set total_actions = total_actions + 1, last_active_at = now(), last_refill_day = v_today
    where id = v_uid
    returning * into v_row;

    insert into public.vf_usage_logs (user_id, user_email, action_code, action_label, cost, balance_after, metadata)
    values (v_uid, v_row.email, p_action_code, p_action_label, 0, v_row.tokens, coalesce(p_metadata, '{}'::jsonb));

    return jsonb_build_object('ok', true, 'unlimited', true, 'balance', v_row.tokens, 'cost', 0);
  end if;

  if v_row.tokens < v_eff_cost then
    return jsonb_build_object(
      'ok', false,
      'reason', 'INSUFFICIENT_TOKENS',
      'balance', v_row.tokens,
      'required', v_eff_cost
    );
  end if;

  update public.vf_profiles
  set
    tokens = tokens - v_eff_cost,
    total_tokens_spent = total_tokens_spent + v_eff_cost,
    total_actions = total_actions + 1,
    last_active_at = now()
  where id = v_uid
  returning * into v_row;

  insert into public.vf_usage_logs (user_id, user_email, action_code, action_label, cost, balance_after, metadata)
  values (v_uid, v_row.email, p_action_code, p_action_label, v_eff_cost, v_row.tokens, coalesce(p_metadata, '{}'::jsonb));

  return jsonb_build_object('ok', true, 'unlimited', false, 'balance', v_row.tokens, 'cost', v_eff_cost);
end;
$$;

revoke all on function public.vf_consume_tokens(text, text, integer, jsonb) from PUBLIC;
grant execute on function public.vf_consume_tokens(text, text, integer, jsonb) to authenticated;

-- 8. Admin RPCs (strictly gated by private.is_vectorforge_admin())
create or replace function public.vf_admin_list_users()
returns setof public.vf_profiles
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_vectorforge_admin()) then
    raise exception 'FORBIDDEN: Chỉ tài khoản Admin mới được xem danh sách người dùng.';
  end if;
  return query
    select * from public.vf_profiles
    order by last_active_at desc nulls last, created_at desc
    limit 500;
end;
$$;

revoke all on function public.vf_admin_list_users() from PUBLIC;
grant execute on function public.vf_admin_list_users() to authenticated;

create or replace function public.vf_admin_update_user(
  p_target_id uuid,
  p_add_tokens integer default 0,
  p_set_tokens integer default null,
  p_plan_tier text default null,
  p_extend_days integer default null,
  p_is_banned boolean default null,
  p_admin_note text default null
)
returns public.vf_profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.vf_profiles;
  v_next_expires timestamptz;
begin
  if not (select private.is_vectorforge_admin()) then
    raise exception 'FORBIDDEN: Chỉ Admin mới có quyền cập nhật tài khoản.';
  end if;

  select * into v_row from public.vf_profiles where id = p_target_id for update;
  if not found then
    raise exception 'USER_NOT_FOUND';
  end if;

  if p_extend_days is not null and p_extend_days > 0 then
    v_next_expires := greatest(coalesce(v_row.plan_expires_at, now()), now()) + make_interval(days => p_extend_days);
  elsif p_plan_tier = 'free' then
    v_next_expires := null;
  elsif p_plan_tier = 'unlimited' then
    v_next_expires := null;
  else
    v_next_expires := v_row.plan_expires_at;
  end if;

  update public.vf_profiles
  set
    tokens = greatest(0, coalesce(p_set_tokens, tokens + coalesce(p_add_tokens, 0))),
    plan_tier = coalesce(p_plan_tier, plan_tier),
    plan_expires_at = v_next_expires,
    is_banned = coalesce(p_is_banned, is_banned),
    admin_note = coalesce(p_admin_note, admin_note)
  where id = p_target_id
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.vf_admin_update_user(uuid, integer, integer, text, integer, boolean, text) from PUBLIC;
grant execute on function public.vf_admin_update_user(uuid, integer, integer, text, integer, boolean, text) to authenticated;

create or replace function public.vf_admin_recent_logs(p_limit integer default 80)
returns setof public.vf_usage_logs
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_vectorforge_admin()) then
    raise exception 'FORBIDDEN: Chỉ Admin mới được xem nhật ký hệ thống.';
  end if;
  return query
    select * from public.vf_usage_logs
    order by created_at desc
    limit greatest(1, least(coalesce(p_limit, 80), 300));
end;
$$;

revoke all on function public.vf_admin_recent_logs(integer) from PUBLIC;
grant execute on function public.vf_admin_recent_logs(integer) to authenticated;
