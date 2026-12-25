-- Tenancy, access helpers, billing and platform tables.
-- Every tenant query runs as `app_user`. The roles behind Supabase's Data API (`anon`, `authenticated`) get no grants.

create extension if not exists pgcrypto;
create schema if not exists app;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'app_user') then create role app_user nologin; end if;
end $$;
grant app_user to current_user;
grant usage on schema public, app to app_user;

-- ---------- tenancy ----------
create table profiles (
  id uuid primary key,
  email text not null unique,
  name text,
  home_role text not null default 'owner' check (home_role in ('owner','marketer','agency','ecommerce')),
  is_platform_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create table organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  billing_email text,
  currency text not null default 'GBP',
  is_demo boolean not null default false,
  retention_months int check (retention_months between 1 and 36),
  sso_domain text unique,
  sso_required boolean not null default false,
  onboarding jsonb not null default '{}',
  created_at timestamptz not null default now(),
  delete_after timestamptz
);

create table projects (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisations(id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  domain text not null,
  country text not null default 'GB',
  language text not null default 'en',
  industry text,
  engines text[] not null default '{chatgpt,gemini,ai_overviews,ai_mode,perplexity}',
  score_weights jsonb,
  kind text not null default 'client' check (kind in ('client','pitch')),
  benchmark_opt_in boolean not null default false,
  timezone text not null default 'Europe/London',
  created_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (id, organisation_id)
);
create index on projects (organisation_id);

create table members (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisations(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  role text not null check (role in ('owner','admin','editor','viewer','client')),
  project_ids uuid[],
  created_at timestamptz not null default now(),
  unique (organisation_id, user_id),
  check (role <> 'client' or project_ids is not null)
);
create index on members (user_id);

create table invites (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisations(id) on delete cascade,
  email text not null,
  role text not null check (role in ('admin','editor','viewer','client')),
  project_ids uuid[],
  token_hash text not null unique,
  invited_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz
);

-- ---------- session helpers ----------
create function app.setting(k text) returns text language sql stable as $$ select nullif(current_setting(k, true), '') $$;
create function app.uid() returns uuid language sql stable as $$ select app.setting('app.user_id')::uuid $$;

create function app.scoped_org() returns uuid language sql stable as $$ select app.setting('app.org_id')::uuid $$;
create function app.scoped_projects() returns uuid[] language sql stable as $$ select app.setting('app.project_ids')::uuid[] $$;

create function app.orgs_for(roles text[]) returns uuid[] language sql stable security definer set search_path = public, app as $$
  select coalesce(array_agg(organisation_id), '{}') from members where user_id = app.uid() and role = any(roles)
$$;

create function app.readable_orgs() returns uuid[] language sql stable security definer set search_path = public, app as $$
  select case when app.scoped_org() is not null then array[app.scoped_org()]
    else app.orgs_for('{owner,admin,editor,viewer,client}') end
$$;
create function app.staff_orgs() returns uuid[] language sql stable security definer set search_path = public, app as $$
  select case when app.scoped_org() is not null then '{}'::uuid[] else app.orgs_for('{owner,admin,editor,viewer}') end
$$;
create function app.writable_orgs() returns uuid[] language sql stable security definer set search_path = public, app as $$
  select case when app.scoped_org() is not null
    then case when app.setting('app.can_write') = '1' and app.scoped_projects() is null then array[app.scoped_org()] else '{}'::uuid[] end
    else app.orgs_for('{owner,admin,editor}') end
$$;
create function app.admin_orgs() returns uuid[] language sql stable security definer set search_path = public, app as $$
  select case when app.scoped_org() is not null then '{}'::uuid[] else app.orgs_for('{owner,admin}') end
$$;

create function app.projects_for(roles text[]) returns uuid[] language sql stable security definer set search_path = public, app as $$
  select coalesce(array_agg(p.id), '{}') from projects p
  where case when app.scoped_org() is not null
    then p.organisation_id = app.scoped_org() and (app.scoped_projects() is null or p.id = any(app.scoped_projects()))
    else exists (select 1 from members m where m.user_id = app.uid() and m.organisation_id = p.organisation_id
      and m.role = any(roles) and (m.project_ids is null or p.id = any(m.project_ids))) end
$$;
create function app.readable_projects() returns uuid[] language sql stable security definer set search_path = public, app as $$
  select app.projects_for('{owner,admin,editor,viewer,client}')
$$;
create function app.writable_projects() returns uuid[] language sql stable security definer set search_path = public, app as $$
  select case when app.scoped_org() is not null and app.setting('app.can_write') is distinct from '1' then '{}'::uuid[]
    else app.projects_for('{owner,admin,editor}') end
$$;

-- ---------- billing ----------
create table subscriptions (
  organisation_id uuid primary key references organisations(id) on delete cascade,
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  plan text not null default 'starter',
  status text not null default 'none'
    check (status in ('none','incomplete','trialing','active','past_due','unpaid','canceled','paused')),
  trial_ends_at timestamptz,
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  past_due_since timestamptz,
  cancelled_at timestamptz,
  trial_reminder_sent_at timestamptz,
  last_event_at timestamptz,
  updated_at timestamptz not null default now()
);

create table trial_claims (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('domain','card')),
  value text not null,
  organisation_id uuid references organisations(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (kind, value)
);

create table stripe_events (
  id text primary key,
  type text not null,
  created_at timestamptz not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  outcome text
);

create table usage_counters (
  organisation_id uuid not null references organisations(id) on delete cascade,
  period date not null,
  metric text not null,
  used bigint not null default 0,
  primary key (organisation_id, period, metric)
);

create table credit_ledger (
  id bigint generated always as identity primary key,
  organisation_id uuid not null references organisations(id) on delete cascade,
  period date not null,
  action text not null,
  credits int not null,
  user_id uuid,
  reference text,
  created_at timestamptz not null default now()
);
create index on credit_ledger (organisation_id, period);

create table cost_ledger (
  id bigint generated always as identity primary key,
  organisation_id uuid references organisations(id) on delete set null,
  project_id uuid,
  feature text not null,
  provider text not null,
  engine text,
  kind text not null default 'extra' check (kind in ('scheduled','extra','platform')),
  cost_usd numeric(14,8) not null,
  estimated boolean not null default false,
  units jsonb not null default '{}',
  reference text,
  created_at timestamptz not null default now()
);
create index on cost_ledger (organisation_id, created_at);
create index on cost_ledger (created_at);

create table platform_flags (key text primary key, value jsonb not null, updated_at timestamptz not null default now(), updated_by uuid);
insert into platform_flags (key, value) values ('kill_switch', 'false');

create table platform_alerts (
  id bigint generated always as identity primary key,
  key text not null unique,
  message text not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

-- ---------- platform ----------
create table api_keys (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisations(id) on delete cascade,
  name text not null,
  prefix text not null,
  key_hash text not null unique,
  scopes text[] not null default '{read}',
  project_ids uuid[],
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

create table webhook_endpoints (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisations(id) on delete cascade,
  kind text not null default 'webhook' check (kind in ('webhook','slack')),
  url_enc text not null,
  url_hint text not null,
  secret_enc text,
  created_at timestamptz not null default now(),
  disabled_at timestamptz,
  failures int not null default 0
);

create table audit_log (
  id bigint generated always as identity primary key,
  organisation_id uuid not null references organisations(id) on delete cascade,
  user_id uuid,
  actor text not null default 'user',
  action text not null,
  target text,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index on audit_log (organisation_id, created_at desc);

create table email_log (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid references organisations(id) on delete cascade,
  dedupe_key text unique,
  to_email text not null,
  template text not null,
  subject text not null,
  html text,
  status text not null default 'queued',
  provider_id text,
  error text,
  created_at timestamptz not null default now()
);

create table rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits int not null default 0,
  primary key (key, window_start)
);

create table job_runs (
  id bigint generated always as identity primary key,
  name text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ok boolean,
  detail jsonb
);
create index on job_runs (name, started_at desc);

create table snapshots (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  brand text not null,
  domain text not null,
  country text not null default 'GB',
  prompts jsonb not null,
  status text not null default 'queued' check (status in ('queued','running','done','failed')),
  result jsonb,
  utm jsonb not null default '{}',
  source text not null default 'app',
  organisation_id uuid references organisations(id) on delete set null,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index on snapshots (domain, created_at desc);
