-- The demo workspace is made up, and everyone signed in may look round it. Nobody belongs to it, so nobody can change it.
create function app.demo_orgs() returns uuid[] language sql stable security definer set search_path = public, app as $$
  select case when app.uid() is null or app.scoped_org() is not null then '{}'::uuid[] else (select coalesce(array_agg(id), '{}') from organisations where is_demo) end
$$;
create or replace function app.readable_orgs() returns uuid[] language sql stable security definer set search_path = public, app as $$
  select case when app.scoped_org() is not null then array[app.scoped_org()]
    else app.orgs_for('{owner,admin,editor,viewer,client}') || app.demo_orgs() end
$$;
create or replace function app.readable_projects() returns uuid[] language sql stable security definer set search_path = public, app as $$
  select app.projects_for('{owner,admin,editor,viewer,client}') || (select coalesce(array_agg(id), '{}') from projects where organisation_id = any(app.demo_orgs()))
$$;
grant execute on function app.demo_orgs() to app_user;
do $$ declare t text; begin
  foreach t in array array['integrations','leads','orders','touches','declared_sources','bot_sources'] loop
    execute format('create policy demo on %I for select to app_user using (organisation_id = any((select app.demo_orgs())::uuid[]))', t);
  end loop;
end $$;
