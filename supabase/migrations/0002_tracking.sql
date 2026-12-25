-- Brands, prompts, answers and everything measured from them.

create table brands (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  kind text not null check (kind in ('own','sub_brand','product_line','competitor')),
  name text not null check (length(name) between 1 and 120),
  aliases text[] not null default '{}',
  domains text[] not null default '{}',
  context_words text[] not null default '{}',
  exclude_phrases text[] not null default '{}',
  status text not null default 'active' check (status in ('active','suggested','rejected')),
  created_at timestamptz not null default now(),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);
create unique index on brands (project_id, lower(name));

create table verified_domains (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  domain text not null,
  token text not null,
  method text,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  unique (project_id, domain),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

create table brand_kits (
  project_id uuid primary key,
  organisation_id uuid not null,
  logo_data text,
  primary_colour text not null default '',
  accent_colour text not null default '',
  heading_font text not null default 'Space Grotesk',
  body_font text not null default 'IBM Plex Sans',
  cover_title text,
  sender_name text,
  reply_to text,
  report_domain text unique,
  report_domain_verified_at timestamptz,
  hide_powered_by boolean not null default false,
  tone text,
  approved_claims text[] not null default '{}',
  banned_phrases text[] not null default '{}',
  updated_at timestamptz not null default now(),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

create table brand_facts (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  category text not null default 'general' check (category in ('price','hours','availability','location','feature','company','general')),
  subject text not null,
  value text not null,
  source_url text,
  updated_at timestamptz not null default now(),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

create table segments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  name text not null,
  definition jsonb not null default '{}',
  people int not null check (people >= 20),
  revenue numeric(16,2),
  average_order_value numeric(14,2),
  weight numeric(6,4) not null default 1,
  source text not null default 'csv',
  created_at timestamptz not null default now(),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

create table personas (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  name text not null,
  description text not null,
  segment_id uuid references segments(id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

create table prompts (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  text text not null check (length(text) between 3 and 500),
  country text not null,
  city text,
  language text not null default 'en',
  topic text,
  category text,
  tags text[] not null default '{}',
  branded boolean not null default false,
  intent text not null default 'informational' check (intent in ('informational','commercial','transactional','navigational')),
  funnel text not null default 'awareness' check (funnel in ('awareness','consideration','decision','retention')),
  engines text[],
  frequency text not null default 'daily' check (frequency in ('daily','weekly')),
  status text not null default 'active' check (status in ('active','paused','archived','suggested')),
  origin text not null default 'manual',
  persona_id uuid references personas(id) on delete set null,
  segment_id uuid references segments(id) on delete set null,
  demand int,
  demand_source text,
  commercial_value numeric(6,3),
  created_at timestamptz not null default now(),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);
create unique index prompts_unique on prompts (project_id, lower(text), country, coalesce(city,''), language, coalesce(persona_id, '00000000-0000-0000-0000-000000000000'));
create index on prompts (organisation_id, status);

-- Shared between tenants, keyed by a hash of prompt, engine, country, city, language and day. Service-only except through an answer the tenant owns.
create table raw_answers (
  id uuid not null default gen_random_uuid(),
  answered_on date not null,
  share_key text not null,
  engine text not null,
  surface text not null check (surface in ('API','Interface')),
  model text,
  country text not null,
  language text not null,
  answered_at timestamptz not null,
  text text not null,
  markdown text not null,
  citations jsonb not null default '[]',
  fanout jsonb not null default '[]',
  products jsonb not null default '[]',
  ads jsonb not null default '[]',
  places jsonb not null default '[]',
  features text[] not null default '{}',
  has_answer boolean not null default true,
  payload_ref text,
  private boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (id, answered_on)
) partition by range (answered_on);
create index on raw_answers (share_key, answered_on);

create table runs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  prompt_id uuid not null references prompts(id) on delete cascade,
  engine text not null,
  run_on date not null,
  slot text not null default 'scheduled',
  queue text not null default 'standard' check (queue in ('standard','live')),
  status text not null default 'queued' check (status in ('queued','submitted','done','failed','skipped')),
  share_key text not null,
  private boolean not null default false,
  provider text,
  provider_task_id text,
  attempts int not null default 0,
  error text,
  raw_answer_id uuid,
  submitted_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  unique (prompt_id, engine, run_on, slot),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);
create index on runs (status, created_at);
create index on runs (provider_task_id);
create index on runs (project_id, run_on);

create table answers (
  id uuid not null default gen_random_uuid(),
  answered_on date not null,
  organisation_id uuid not null,
  project_id uuid not null,
  prompt_id uuid not null,
  run_id uuid,
  raw_answer_id uuid not null,
  engine text not null,
  country text not null,
  has_answer boolean not null default true,
  features text[] not null default '{}',
  own_mentioned boolean not null default false,
  own_cited boolean not null default false,
  own_position int,
  citation_count int not null default 0,
  sentiment numeric(4,3),
  sentiment_quote text,
  recommended boolean,
  recommendation_quote text,
  judged_at timestamptz,
  judge_error text,
  analysed_at timestamptz not null default now(),
  primary key (id, answered_on),
  unique (prompt_id, engine, raw_answer_id, answered_on),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
) partition by range (answered_on);
create index on answers (project_id, answered_on desc);
create index on answers (prompt_id, engine, answered_on desc);
create index on answers (raw_answer_id);

create table mentions (
  id uuid not null default gen_random_uuid(),
  answered_on date not null,
  organisation_id uuid not null,
  project_id uuid not null,
  answer_id uuid not null,
  brand_id uuid not null,
  position int not null,
  occurrences int not null default 1,
  quote text,
  sentiment numeric(4,3),
  recommended boolean,
  primary key (id, answered_on),
  unique (answer_id, brand_id, answered_on),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
) partition by range (answered_on);
create index on mentions (project_id, answered_on);

create table citations (
  id uuid not null default gen_random_uuid(),
  answered_on date not null,
  organisation_id uuid not null,
  project_id uuid not null,
  answer_id uuid not null,
  prompt_id uuid not null,
  engine text not null,
  position int not null,
  url text not null,
  host text not null,
  domain text not null,
  title text,
  source_type text not null,
  brand_id uuid,
  primary key (id, answered_on),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
) partition by range (answered_on);
create index on citations (project_id, answered_on, domain);
create index on citations (answer_id);

create table fanout_queries (
  id bigint generated always as identity primary key,
  organisation_id uuid not null,
  project_id uuid not null,
  prompt_id uuid not null references prompts(id) on delete cascade,
  engine text not null,
  query text not null,
  seen_on date not null,
  times int not null default 1,
  covered_url text,
  unique (prompt_id, engine, query, seen_on),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

-- One row per day, prompt, engine and brand. Every rate on a dashboard is a sum over these rows.
create table daily_metrics (
  organisation_id uuid not null,
  project_id uuid not null,
  day date not null,
  prompt_id uuid not null,
  engine text not null,
  country text not null,
  brand_id uuid not null,
  valid_answers int not null,
  no_answer int not null default 0,
  failed_runs int not null default 0,
  answers_with_citations int not null,
  mentions int not null,
  citations int not null,
  position_sum int not null,
  position_weight numeric(8,3) not null,
  sentiment_sum numeric(10,3) not null default 0,
  sentiment_n int not null default 0,
  recommended int not null default 0,
  judged int not null default 0,
  primary key (project_id, day, prompt_id, engine, brand_id),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

create table annotations (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  day date not null,
  kind text not null default 'note' check (kind in ('note','model_change','change')),
  engine text,
  text text not null,
  created_at timestamptz not null default now(),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

create table claims (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  answer_id uuid,
  prompt_id uuid,
  engine text not null,
  seen_on date not null,
  category text not null default 'general',
  subject text not null,
  claim text not null,
  quote text not null,
  fact_id uuid references brand_facts(id) on delete set null,
  verdict text not null default 'unchecked' check (verdict in ('match','wrong','unverifiable','unchecked')),
  severity text check (severity in ('low','medium','high')),
  explanation text,
  likely_source_url text,
  created_at timestamptz not null default now(),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);
create index on claims (project_id, verdict, seen_on desc);

create table corrections (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  subject text not null,
  wrong_claim text not null,
  correct_value text not null,
  source_url text,
  draft text,
  status text not null default 'open' check (status in ('open','sent','waiting','resolved','dismissed')),
  first_seen date not null,
  last_seen date not null,
  resolved_on date,
  created_at timestamptz not null default now(),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

create table perceptions (
  id bigint generated always as identity primary key,
  organisation_id uuid not null,
  project_id uuid not null,
  answer_id uuid,
  brand_id uuid not null references brands(id) on delete cascade,
  kind text not null check (kind in ('attribute','objection')),
  label text not null,
  polarity numeric(4,3) not null default 0,
  quote text not null,
  engine text not null,
  seen_on date not null,
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);
create index on perceptions (project_id, kind, seen_on);

create table custom_attributes (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  label text not null,
  synonyms text[] not null default '{}',
  unique (project_id, label),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

create table products (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  sku text not null,
  title text not null,
  brand text,
  url text,
  gtin text,
  price numeric(14,2),
  currency text,
  cost numeric(14,2),
  stock int,
  availability text,
  category text,
  source text not null default 'csv',
  updated_at timestamptz not null default now(),
  unique (project_id, sku),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

create table product_mentions (
  id bigint generated always as identity primary key,
  organisation_id uuid not null,
  project_id uuid not null,
  product_id uuid references products(id) on delete set null,
  answer_id uuid,
  prompt_id uuid,
  engine text not null,
  seen_on date not null,
  position int not null,
  title text not null,
  merchant text,
  price numeric(14,2),
  currency text,
  url text,
  fanout_query text,
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);
create index on product_mentions (project_id, seen_on);

create table ad_observations (
  id bigint generated always as identity primary key,
  organisation_id uuid not null,
  project_id uuid not null,
  answer_id uuid,
  prompt_id uuid,
  engine text not null,
  seen_on date not null,
  advertiser text,
  title text not null,
  snippet text,
  url text,
  domain text,
  shown boolean not null default true,
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);
create index on ad_observations (project_id, seen_on);

create table place_observations (
  id bigint generated always as identity primary key,
  organisation_id uuid not null,
  project_id uuid not null,
  answer_id uuid,
  prompt_id uuid,
  engine text not null,
  seen_on date not null,
  position int not null,
  name text not null,
  address text,
  rating numeric(3,1),
  url text,
  brand_id uuid,
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

create table research_cache (
  key text primary key,
  payload jsonb not null,
  fetched_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create table web_mentions (
  id bigint generated always as identity primary key,
  organisation_id uuid not null,
  project_id uuid not null,
  brand_id uuid references brands(id) on delete cascade,
  channel text not null check (channel in ('youtube','reddit','tiktok','web')),
  url text not null,
  title text not null,
  snippet text,
  rank int,
  query text,
  seen_on date not null default current_date,
  unique (project_id, brand_id, url),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

-- ---------- partitions and immutability ----------
create function app.ensure_partitions(months_back int, months_ahead int) returns int language plpgsql security definer set search_path = public, app as $$
declare t text; m date; n int := 0; part text;
begin
  foreach t in array array['raw_answers','answers','mentions','citations','bot_hits'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    for i in -months_back..months_ahead loop
      m := (date_trunc('month', current_date) + make_interval(months => i))::date;
      part := t || '_' || to_char(m, 'YYYYMM');
      if to_regclass('public.' || part) is null then
        execute format('create table %I partition of %I for values from (%L) to (%L)', part, t, m, (m + interval '1 month')::date);
        execute format('alter table %I enable row level security', part);
        n := n + 1;
      end if;
    end loop;
  end loop;
  return n;
end $$;
revoke all on function app.ensure_partitions(int, int) from public;

create function app.block_change() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and app.setting('app.retention') = 'on' then return old; end if;
  raise exception '% rows are immutable', tg_table_name;
end $$;
create trigger raw_answers_immutable before update or delete on raw_answers for each row execute function app.block_change();
