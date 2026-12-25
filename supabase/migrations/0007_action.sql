-- Corrections remember how bad and how common a wrong claim is, and where it probably came from.
alter table corrections add column fact_id uuid references brand_facts(id) on delete set null,
  add column category text not null default 'general',
  add column severity text not null default 'medium' check (severity in ('low','medium','high')),
  add column severity_score numeric(6,2) not null default 0,
  add column answers int not null default 0,
  add column engines text[] not null default '{}',
  add column prompt_ids uuid[] not null default '{}',
  add column source_confirmed boolean not null default false,
  add column source_quote text,
  add column updated_at timestamptz not null default now();
create unique index corrections_once on corrections (project_id, lower(subject), lower(wrong_claim));
alter table claims add column correction_id uuid references corrections(id) on delete set null, add column checked_at timestamptz;
create index claims_unchecked on claims (project_id) where verdict = 'unchecked';

alter table tasks add column correction_id uuid references corrections(id) on delete set null,
  add column trello_url text,
  add column created_by uuid references profiles(id) on delete set null;
alter table recommendations add column link text, add column effort text not null default 'medium' check (effort in ('low','medium','high')),
  add column impact numeric(5,3) not null default 0, add column confidence numeric(5,3) not null default 0;
alter table audit_issues add column area text not null default 'site', add column found text not null default '', add column checked_at timestamptz;
alter table audit_pages add column kind text not null default 'other', add column description text;
alter table audits add column page_limit int, add column created_by uuid;
alter table changes add column prediction jsonb, add column created_by uuid, add column recommendation_id uuid references recommendations(id) on delete set null;
alter table content_items add column instructions text, add column created_by uuid, add column reviewed_by uuid references profiles(id) on delete set null, add column reviewed_at timestamptz;
-- Earlier versions of a draft, so nothing is lost when a section is written again.
create table content_versions (
  id bigint generated always as identity primary key,
  organisation_id uuid not null,
  project_id uuid not null,
  content_id uuid not null references content_items(id) on delete cascade,
  body text not null,
  note text not null default '',
  created_by uuid,
  created_at timestamptz not null default now(),
  foreign key (project_id, organisation_id) references projects(id, organisation_id) on delete cascade
);
create index on content_versions (content_id, id desc);
do $$ begin
  alter table content_versions enable row level security;
  create policy read on content_versions for select to app_user using (project_id = any((select app.readable_projects())::uuid[]));
  create policy write on content_versions for all to app_user using (project_id = any((select app.writable_projects())::uuid[])) with check (project_id = any((select app.writable_projects())::uuid[]));
  grant select, insert, update, delete on content_versions to app_user;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on content_versions from anon, authenticated; end if;
end $$;
