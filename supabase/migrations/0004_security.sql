-- Row-level security for every table. A table that is not named here fails the check at the end of this file.

do $$
declare
  t record;
  -- Readable only by staff (not client-role members, API keys or share links), written by owners and admins through services.
  staff text[] := array['invites','api_keys','webhook_endpoints','audit_log','credit_ledger','usage_counters'];
  -- Project tables that hold credentials or person-level rows.
  staff_projects text[] := array['integrations','leads','orders','touches','declared_sources','bot_sources','agent_threads','agent_messages','agent_memories','share_links'];
  service_only text[] := array['trial_claims','stripe_events','cost_ledger','platform_flags','platform_alerts','email_log','rate_limits','job_runs','snapshots','research_cache','schema_migrations'];
  special text[] := array['profiles','organisations','projects','members','subscriptions','raw_answers','exchange_rates'];
  has_project boolean;
begin
  for t in select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r','p') and not c.relispartition loop
    execute format('alter table %I enable row level security', t.name);
    if t.name = any(service_only) or t.name = any(special) then continue; end if;
    select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t.name and column_name = 'project_id') into has_project;
    if t.name = any(staff) then
      execute format('create policy read on %I for select to app_user using (organisation_id = any((select app.staff_orgs())::uuid[]))', t.name);
      execute format('create policy write on %I for all to app_user using (organisation_id = any((select app.admin_orgs())::uuid[])) with check (organisation_id = any((select app.admin_orgs())::uuid[]))', t.name);
    elsif has_project and t.name = any(staff_projects) then
      execute format('create policy read on %I for select to app_user using (project_id = any((select app.readable_projects())::uuid[]) and organisation_id = any((select app.staff_orgs())::uuid[]))', t.name);
      execute format('create policy write on %I for all to app_user using (project_id = any((select app.writable_projects())::uuid[])) with check (project_id = any((select app.writable_projects())::uuid[]))', t.name);
    elsif has_project then
      execute format('create policy read on %I for select to app_user using (project_id = any((select app.readable_projects())::uuid[]))', t.name);
      execute format('create policy write on %I for all to app_user using (project_id = any((select app.writable_projects())::uuid[])) with check (project_id = any((select app.writable_projects())::uuid[]))', t.name);
    else
      raise exception 'Table % has no security policy', t.name;
    end if;
  end loop;
end $$;

create policy read on organisations for select to app_user using (id = any((select app.readable_orgs())::uuid[]));
create policy write on organisations for update to app_user using (id = any((select app.admin_orgs())::uuid[])) with check (id = any((select app.admin_orgs())::uuid[]));

create policy read on projects for select to app_user using (id = any((select app.readable_projects())::uuid[]));
create policy add on projects for insert to app_user with check (organisation_id = any((select app.admin_orgs())::uuid[]));
create policy change on projects for update to app_user using (id = any((select app.writable_projects())::uuid[])) with check (organisation_id = any((select app.writable_orgs())::uuid[]));

create policy self on profiles for select to app_user using (id = (select app.uid()) or id in (select user_id from members where organisation_id = any((select app.staff_orgs())::uuid[])));
create policy self_edit on profiles for update to app_user using (id = (select app.uid())) with check (id = (select app.uid()));

create policy read on members for select to app_user using (user_id = (select app.uid()) or organisation_id = any((select app.staff_orgs())::uuid[]));
create policy write on members for all to app_user using (organisation_id = any((select app.admin_orgs())::uuid[])) with check (organisation_id = any((select app.admin_orgs())::uuid[]));

create policy read on subscriptions for select to app_user using (organisation_id = any((select app.readable_orgs())::uuid[]));
create policy read on exchange_rates for select to app_user using (true);

-- A raw answer is visible only through an answer row the session can already read.
create policy read on raw_answers for select to app_user using (exists (select 1 from answers a where a.raw_answer_id = raw_answers.id and a.answered_on = raw_answers.answered_on));

grant select, insert, update, delete on all tables in schema public to app_user;
grant usage on all sequences in schema public to app_user;
revoke all on trial_claims, stripe_events, cost_ledger, platform_flags, platform_alerts, email_log, rate_limits, job_runs, snapshots, research_cache from app_user;
revoke insert, update, delete on subscriptions, raw_answers, exchange_rates, credit_ledger, usage_counters, audit_log from app_user;
revoke update on profiles from app_user;
grant update (name, home_role) on profiles to app_user;
revoke insert, delete on organisations from app_user;
revoke update on organisations from app_user;
grant update (name, billing_email, currency, retention_months, sso_domain, sso_required, onboarding) on organisations to app_user;

-- Partitions are reached through their parent only.
do $$ declare p record; begin
  for p in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relispartition and c.relkind = 'r' loop
    execute format('revoke all on %I from app_user', p.relname);
  end loop;
end $$;

grant execute on all functions in schema app to app_user;
revoke execute on function app.ensure_partitions(int, int) from app_user;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on all tables in schema public from anon, authenticated;
    revoke all on schema app from anon, authenticated;
    alter default privileges in schema public revoke all on tables from anon, authenticated;
  end if;
end $$;

-- The last owner of an organisation cannot be removed or demoted.
create function app.keep_an_owner() returns trigger language plpgsql security definer set search_path = public, app as $$
begin
  if old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner')
     and exists (select 1 from organisations where id = old.organisation_id)
     and not exists (select 1 from members where organisation_id = old.organisation_id and role = 'owner' and id <> old.id) then
    raise exception 'An organisation needs at least one owner';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger members_keep_owner before update or delete on members for each row execute function app.keep_an_owner();

-- Only an owner can create or change another owner.
create function app.guard_owner_role() returns trigger language plpgsql security definer set search_path = public, app as $$
begin
  if app.uid() is null then return new; end if;
  if (new.role = 'owner' or (tg_op = 'UPDATE' and old.role = 'owner')) and not (new.organisation_id = any(app.orgs_for('{owner}'))) then
    raise exception 'Only an owner can change owners';
  end if;
  return new;
end $$;
create trigger members_guard_owner before insert or update on members for each row execute function app.guard_owner_role();
