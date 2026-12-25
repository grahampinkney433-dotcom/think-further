-- Revenue, site, actions, content, reporting.

create table integrations (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  provider text not null,
  status text not null default 'connected' check (status in ('connected','error','disconnected')),
  account_id text,
  account_name text,
  settings jsonb not null default '{}',
  credentials_enc text,
  scopes text[] not null default '{}',
  last_sync_at timestamptz,
  last_error text,
  connected_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (project_id, provider),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

create table referral_daily (
  organisation_id uuid not null,
  project_id uuid not null,
  day date not null,
  source_system text not null check (source_system in ('ga4','adobe','logs','script')),
  channel text not null,
  engine text not null default '',
  landing_page text not null default '',
  sessions int not null default 0,
  key_events numeric(14,2) not null default 0,
  purchases numeric(14,2) not null default 0,
  revenue numeric(16,2) not null default 0,
  currency text not null default 'GBP',
  primary key (project_id, day, source_system, channel, engine, landing_page),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

create table search_daily (
  organisation_id uuid not null,
  project_id uuid not null,
  day date not null,
  query text not null,
  page text not null default '',
  clicks int not null default 0,
  impressions int not null default 0,
  position numeric(6,2),
  primary key (project_id, day, query, page),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

-- First-party script. No cookie, no IP address, no user agent stored.
create table touches (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  visit_ref text not null,
  seen_at timestamptz not null default now(),
  engine text not null,
  channel text not null default 'ai_assistant',
  landing_page text not null,
  referrer_host text,
  consent boolean not null default false,
  unique (project_id, visit_ref, seen_at),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);
create index on touches (project_id, visit_ref);

create table leads (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  external_id text not null,
  source_system text not null,
  created_on date not null,
  person_hash text,
  visit_ref text,
  channel text,
  engine text,
  landing_page text,
  segment text,
  region text,
  stage text not null default 'lead' check (stage in ('lead','qualified','opportunity','won','lost')),
  value numeric(16,2) not null default 0,
  currency text not null default 'GBP',
  closed_on date,
  updated_at timestamptz not null default now(),
  unique (project_id, source_system, external_id),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);
create index on leads (project_id, created_on);

create table orders (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  external_id text not null,
  source_system text not null,
  ordered_at timestamptz not null,
  person_hash text,
  visit_ref text,
  channel text,
  engine text,
  landing_page text,
  is_new_customer boolean,
  segment text,
  region text,
  category text,
  gross numeric(16,2) not null,
  refunded numeric(16,2) not null default 0,
  margin numeric(16,2),
  currency text not null default 'GBP',
  skus text[] not null default '{}',
  updated_at timestamptz not null default now(),
  unique (project_id, source_system, external_id),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);
create index on orders (project_id, ordered_at);

create table declared_sources (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  declared_at timestamptz not null default now(),
  record_ref text,
  record_kind text not null default 'unknown' check (record_kind in ('order','lead','unknown')),
  answer text not null,
  engine text,
  is_ai boolean not null,
  classified_by text not null default 'rule',
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);
create index on declared_sources (project_id, declared_at);
create unique index on declared_sources (project_id, record_kind, record_ref) where record_ref is not null;

create table attribution_settings (
  project_id uuid primary key,
  organisation_id uuid not null,
  currency text not null default 'GBP',
  window_days int not null default 30 check (window_days between 1 and 180),
  model text not null default 'last' check (model in ('first','last','any')),
  include_refunds boolean not null default true,
  click_rate_low numeric(6,5), click_rate_high numeric(6,5),
  conversion_rate_low numeric(6,5), conversion_rate_high numeric(6,5),
  order_value_low numeric(14,2), order_value_high numeric(14,2),
  updated_at timestamptz not null default now(),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

create table exchange_rates (day date not null, base text not null, quote text not null, rate numeric(18,8) not null, primary key (day, base, quote));

create table ad_terms (
  organisation_id uuid not null,
  project_id uuid not null,
  month date not null,
  term text not null,
  campaign text not null default '',
  clicks int not null default 0,
  impressions int not null default 0,
  cost numeric(14,2) not null default 0,
  conversions numeric(14,2) not null default 0,
  conversion_value numeric(16,2) not null default 0,
  currency text not null default 'GBP',
  primary key (project_id, month, term, campaign),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

-- ---------- site ----------
create table audits (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  kind text not null check (kind in ('page','site','access','shopping_agent')),
  target text not null,
  status text not null default 'queued' check (status in ('queued','running','done','failed')),
  score int,
  summary jsonb not null default '{}',
  error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);
create index on audits (project_id, kind, created_at desc);

create table audit_pages (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  audit_id uuid not null references audits(id) on delete cascade,
  url text not null,
  status_code int,
  title text,
  words int,
  score int,
  checks jsonb not null default '[]',
  fetched_at timestamptz not null default now(),
  unique (audit_id, url),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

create table audit_issues (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  url text not null,
  check_id text not null,
  severity text not null check (severity in ('low','medium','high')),
  message text not null,
  fix text not null,
  status text not null default 'open' check (status in ('open','fixed','ignored')),
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  fixed_at timestamptz,
  unique (project_id, url, check_id),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

create table bot_sources (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  kind text not null,
  name text not null,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_received_at timestamptz,
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

create table bot_hits (
  id uuid not null default gen_random_uuid(),
  day date not null,
  organisation_id uuid not null,
  project_id uuid not null,
  hour timestamptz not null,
  bot text not null,
  operator text not null,
  purpose text not null,
  verified text not null check (verified in ('verified','spoofed','unverifiable')),
  path text not null,
  status_code int not null,
  hits int not null,
  primary key (id, day),
  unique (project_id, hour, bot, verified, path, status_code, day),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
) partition by range (day);
create index on bot_hits (project_id, day);

create table edge_deployments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  url text not null,
  version int not null,
  human_text_hash text not null,
  agent_html text not null,
  similarity numeric(5,4) not null,
  status text not null default 'preview' check (status in ('preview','deployed','rolled_back','blocked')),
  blocked_reason text,
  created_by uuid,
  created_at timestamptz not null default now(),
  deployed_at timestamptz,
  unique (project_id, url, version),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

-- ---------- actions and content ----------
create table recommendations (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  key text not null,
  area text not null check (area in ('site','content','earned','accuracy','commerce','paid')),
  title text not null,
  why text not null,
  how text not null,
  evidence jsonb not null default '[]',
  priority numeric(8,3) not null,
  value_low numeric(16,2),
  value_high numeric(16,2),
  status text not null default 'open' check (status in ('open','planned','done','dismissed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, key),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

create table tasks (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  title text not null,
  detail text,
  status text not null default 'todo' check (status in ('todo','doing','done')),
  owner_id uuid references profiles(id) on delete set null,
  due_on date,
  recommendation_id uuid references recommendations(id) on delete set null,
  issue_id uuid references audit_issues(id) on delete set null,
  proof text,
  completed_at timestamptz,
  completed_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

create table outreach (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  domain text not null,
  url text,
  reason text not null,
  cited_answers int not null default 0,
  status text not null default 'to_contact' check (status in ('to_contact','contacted','replied','won','declined')),
  contact text,
  pitch text,
  updated_at timestamptz not null default now(),
  unique (project_id, domain),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

create table changes (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  made_on date not null,
  title text not null,
  url text,
  prompt_ids uuid[] not null,
  control_prompt_ids uuid[] not null default '{}',
  days int not null default 14 check (days between 3 and 60),
  result jsonb,
  measured_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

create table content_items (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  kind text not null check (kind in ('brief','article','optimisation','faq','summary','comparison')),
  title text not null,
  target_url text,
  prompt_ids uuid[] not null default '{}',
  brief jsonb,
  body text not null default '',
  score int,
  score_detail jsonb,
  brand_issues jsonb not null default '[]',
  status text not null default 'draft' check (status in ('draft','review','approved','published')),
  published jsonb not null default '[]',
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

create table workflows (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  name text not null,
  trigger jsonb not null,
  steps jsonb not null,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

create table workflow_runs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  workflow_id uuid not null references workflows(id) on delete cascade,
  batch_id uuid,
  input jsonb not null default '{}',
  status text not null default 'running' check (status in ('running','waiting_approval','done','failed','rejected')),
  step int not null default 0,
  outputs jsonb not null default '[]',
  error text,
  approved_by uuid,
  dedupe_key text unique,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

create table agent_threads (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  user_id uuid not null,
  title text not null default 'New conversation',
  created_at timestamptz not null default now(),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);
create table agent_messages (
  id bigint generated always as identity primary key,
  organisation_id uuid not null,
  project_id uuid not null,
  thread_id uuid not null references agent_threads(id) on delete cascade,
  role text not null check (role in ('user','assistant','action')),
  content text not null,
  tool_calls jsonb not null default '[]',
  pending_action jsonb,
  created_at timestamptz not null default now(),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);
create table agent_memories (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  kind text not null check (kind in ('memory','skill')),
  name text not null,
  content text not null,
  created_at timestamptz not null default now(),
  unique (project_id, kind, name),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

-- ---------- reporting ----------
create table dashboards (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  name text not null,
  kind text not null default 'dashboard' check (kind in ('dashboard','view')),
  config jsonb not null,
  created_by uuid,
  created_at timestamptz not null default now(),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

create table share_links (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  dashboard_id uuid references dashboards(id) on delete cascade,
  token_hash text not null unique,
  password_hash text,
  expires_at timestamptz,
  revoked_at timestamptz,
  views int not null default 0,
  created_by uuid,
  created_at timestamptz not null default now(),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

create table reports (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  name text not null,
  sections text[] not null,
  cadence text not null default 'weekly' check (cadence in ('weekly','monthly','manual')),
  recipients text[] not null default '{}',
  enabled boolean not null default true,
  last_sent_for date,
  created_at timestamptz not null default now(),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

create table alert_rules (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  kind text not null check (kind in ('visibility_drop','competitor_overtakes','new_negative_claim','lost_citation','bot_blocked')),
  threshold numeric(8,3),
  channels text[] not null default '{email}',
  emails text[] not null default '{}',
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  unique (project_id, kind),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);
create table alert_events (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  kind text not null,
  dedupe_key text not null unique,
  title text not null,
  detail text not null,
  link text,
  deliveries jsonb not null default '[]',
  created_at timestamptz not null default now(),
  read_at timestamptz,
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

select app.ensure_partitions(37, 3);
