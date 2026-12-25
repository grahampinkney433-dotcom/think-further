-- Google's own report of clicks and impressions in AI Overviews and AI Mode, from Search Console. An empty page is the whole site.
create table google_ai_daily (
  organisation_id uuid not null,
  project_id uuid not null,
  day date not null,
  page text not null default '',
  clicks int not null default 0,
  impressions int not null default 0,
  primary key (project_id, day, page),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);
-- Whole-site traffic by channel, for comparing AI with everything else and for reconciling.
alter table projects add column public_key text unique default 'pk_' || replace(gen_random_uuid()::text, '-', '');
update projects set public_key = 'pk_' || replace(gen_random_uuid()::text, '-', '') where public_key is null;
alter table projects alter column public_key set not null;

alter table orders add column first_channel text, add column first_engine text;
alter table leads add column first_channel text, add column first_engine text;
alter table integrations add column cursor jsonb not null default '{}';

-- Questions customers really ask, with personal details removed before storage.
create table customer_questions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  source text not null check (source in ('site_search','tickets','reviews','transcripts','search_console','ad_terms','crm')),
  text text not null,
  times int not null default 1,
  used boolean not null default false,
  created_at timestamptz not null default now(),
  unique (project_id, source, text),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);

do $$ declare t text; begin
  foreach t in array array['google_ai_daily','customer_questions'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy read on %I for select to app_user using (project_id = any((select app.readable_projects())::uuid[]))', t);
    execute format('create policy write on %I for all to app_user using (project_id = any((select app.writable_projects())::uuid[])) with check (project_id = any((select app.writable_projects())::uuid[]))', t);
    execute format('grant select, insert, update, delete on %I to app_user', t);
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on google_ai_daily, customer_questions from anon, authenticated;
  end if;
end $$;

-- Some CRMs keep people and deals apart. 'both' is one record that carries a lead through to a sale.
alter table leads add column record text not null default 'both' check (record in ('lead','deal','both'));

-- Converts with the European Central Bank rate for that day, or the last one before it. Null when there is no rate, never a guess.
create function app.convert(amount numeric, src text, dst text, on_day date) returns numeric language sql stable set search_path = public, app as $$
  select case when amount is null then null when src = dst then amount else
    amount
    / case when src = 'EUR' then 1 else (select rate from exchange_rates where base = 'EUR' and quote = src and day <= on_day order by day desc limit 1) end
    * case when dst = 'EUR' then 1 else (select rate from exchange_rates where base = 'EUR' and quote = dst and day <= on_day order by day desc limit 1) end
  end
$$;
grant execute on function app.convert(numeric, text, text, date) to app_user;

-- One reference is one visit. A repeated message must never count an order twice.
delete from touches a using touches b where a.project_id = b.project_id and a.visit_ref = b.visit_ref and a.ctid > b.ctid;
create unique index touches_once on touches (project_id, visit_ref);
