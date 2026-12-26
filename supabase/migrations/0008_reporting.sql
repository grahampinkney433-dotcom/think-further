-- Reports: scheduled PDFs and the Monday brief share one table. What was sent is kept, so an old report never changes.
alter table reports add column kind text not null default 'report' check (kind in ('report','brief')),
  add column filter jsonb not null default '{}',
  add column intro text,
  add column include_revenue boolean not null default true,
  add column attach_pdf boolean not null default true,
  add column created_by uuid;
create unique index reports_one_brief on reports (project_id) where kind = 'brief';
create index on reports (enabled, cadence);
create table report_runs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  report_id uuid not null references reports(id) on delete cascade,
  period_from date not null,
  period_to date not null,
  blocks jsonb not null,
  deliveries jsonb not null default '[]',
  created_at timestamptz not null default now(),
  unique (report_id, period_from, period_to),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);
create index on report_runs (project_id, created_at desc);

-- A shared link shows revenue only when the person sharing it says so.
alter table share_links add column name text not null default '', add column show_revenue boolean not null default false, add column last_viewed_at timestamptz, add column hint text not null default '';
alter table dashboards add column updated_at timestamptz not null default now();

-- A prospect's project stops tracking by itself, so a pitch never eats a client's prompts for long.
alter table projects add column pitch_ends_on date;

alter table annotations add column created_by uuid;

do $$ begin
  alter table report_runs enable row level security;
  create policy read on report_runs for select to app_user using (project_id = any((select app.readable_projects())::uuid[]) and organisation_id = any((select app.staff_orgs())::uuid[]));
  create policy write on report_runs for all to app_user using (project_id = any((select app.writable_projects())::uuid[])) with check (project_id = any((select app.writable_projects())::uuid[]));
  grant select, insert, update, delete on report_runs to app_user;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on report_runs from anon, authenticated; end if;
  create policy demo on report_runs for select to app_user using (organisation_id = any((select app.demo_orgs())::uuid[]));
end $$;

-- Projects made before this file get a Monday brief too.
insert into reports (organisation_id, project_id, name, sections, cadence, recipients, kind)
  select p.organisation_id, p.id, 'Monday brief', '{}', 'weekly', case when o.billing_email is null then '{}' else array[o.billing_email] end, 'brief'
  from projects p join organisations o on o.id = p.organisation_id where not o.is_demo on conflict do nothing;
