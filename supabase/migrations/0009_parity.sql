-- Research, benchmarks, edge pages, workflows and the tables they need.

-- What a persona says about itself before a question, in its own words.
alter table personas add column voice text;
-- A persona's version of a tracked question points back to the plain one, so the two can be compared.
alter table prompts add column based_on uuid references prompts(id) on delete set null;

-- The words that say what a page is about, used to see whether a page answers a search.
alter table audit_pages add column gist text not null default '';
alter table fanout_queries drop column covered_url;

-- Forum and video pages Google ranks for a tracked question. They come with the AI Overviews check at no extra cost.
alter table raw_answers add column threads jsonb not null default '[]';
create table ranked_threads (
  id bigint generated always as identity primary key,
  organisation_id uuid not null,
  project_id uuid not null,
  prompt_id uuid not null references prompts(id) on delete cascade,
  seen_on date not null,
  channel text not null check (channel in ('reddit','youtube','tiktok','quora','forum')),
  url text not null,
  title text not null,
  snippet text,
  rank int not null,
  cited boolean not null default false,
  own_named boolean not null default false,
  rivals text[] not null default '{}',
  unique (prompt_id, url, seen_on),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);
create index on ranked_threads (project_id, seen_on);

-- Searches for brand mentions that are waiting for a result.
create table lookups (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  brand_id uuid not null references brands(id) on delete cascade,
  channel text not null check (channel in ('youtube','reddit','tiktok','web')),
  query text not null,
  week date not null,
  task_id text,
  status text not null default 'queued' check (status in ('queued','sent','done','failed')),
  error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (project_id, brand_id, channel, week),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);
create index on lookups (status) where status in ('queued','sent');
alter table web_mentions add column first_seen date not null default current_date;
create index on web_mentions (project_id, first_seen);

-- Pooled results by industry. Only totals are kept, and only services can read them.
alter table projects add column sector text;
create table benchmarks (
  sector text not null,
  country text not null,
  day date not null,
  workspaces int not null check (workspaces >= 5),
  answers int not null,
  payload jsonb not null,
  primary key (sector, country, day)
);

alter table products add column description text, add column image_url text, add column shipping text, add column condition text, add column mpn text;

-- The page version served to AI crawlers.
create table edge_settings (
  project_id uuid primary key,
  organisation_id uuid not null,
  token_hash text not null unique,
  enabled boolean not null default true,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);
alter table edge_deployments add column human_text text not null default '', add column notes text[] not null default '{}', add column served int not null default 0, add column last_served_at timestamptz, add column checked_at timestamptz;
create unique index edge_one_live on edge_deployments (project_id, url) where status = 'deployed';

-- Visits that behave like an AI agent using a browser. Counts only: no visitor, address or browser detail.
create table agent_visits (
  organisation_id uuid not null,
  project_id uuid not null,
  day date not null,
  page text not null,
  signs text not null,
  visits int not null default 1,
  primary key (project_id, day, page, signs),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);
alter table projects add column watch_agents boolean not null default false;

alter table workflows add column kind text not null default 'workflow' check (kind in ('workflow','routine')), add column created_by uuid, add column last_run_at timestamptz;
alter table workflow_runs drop constraint workflow_runs_status_check;
alter table workflow_runs add constraint workflow_runs_status_check check (status in ('queued','running','waiting_approval','done','failed','rejected')), add column approved_at timestamptz, add column note text;
create index on workflow_runs (project_id, created_at desc);

do $$
declare
  t text;
  staff text[] := array['edge_settings','lookups'];
begin
  foreach t in array array['ranked_threads','lookups','edge_settings','agent_visits'] loop
    execute format('alter table %I enable row level security', t);
    if t = any(staff) then
      execute format('create policy read on %I for select to app_user using (project_id = any((select app.readable_projects())::uuid[]) and organisation_id = any((select app.staff_orgs())::uuid[]))', t);
    else
      execute format('create policy read on %I for select to app_user using (project_id = any((select app.readable_projects())::uuid[]))', t);
    end if;
    execute format('create policy write on %I for all to app_user using (project_id = any((select app.writable_projects())::uuid[])) with check (project_id = any((select app.writable_projects())::uuid[]))', t);
    execute format('create policy demo on %I for select to app_user using (organisation_id = any((select app.demo_orgs())::uuid[]))', t);
    execute format('grant select, insert, update, delete on %I to app_user', t);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on %I from anon, authenticated', t); end if;
  end loop;
  alter table benchmarks enable row level security;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on benchmarks from anon, authenticated; end if;
end $$;
grant usage on all sequences in schema public to app_user;

-- Which websites sell advertising, from their own public files. The same for everyone.
create table research_ads (
  domain text primary key,
  payload jsonb not null,
  fetched_at timestamptz not null default now()
);
alter table research_ads enable row level security;
create policy read on research_ads for select to app_user using (true);
grant select on research_ads to app_user;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on research_ads from anon, authenticated; end if;
end $$;

-- Activity can be read for one project as well as for the whole workspace.
alter table audit_log add column project_id uuid;
create index on audit_log (project_id, id desc);
alter table agent_messages add column sources jsonb not null default '[]', add column note text;
