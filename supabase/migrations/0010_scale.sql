-- Found by the 500-workspace load test: lookups that read a whole table once the tables were large.
create index if not exists cost_ledger_reference_idx on cost_ledger (reference) where reference is not null;
create index if not exists credit_ledger_reference_idx on credit_ledger (reference) where reference is not null;

create index if not exists runs_share_key_idx on runs (share_key, status);

-- Every foreign key gets an index, so reading one project's rows and deleting a workspace never scan a table.
do $$
declare fk record;
begin
  for fk in
    select c.conrelid::regclass as tbl,
      (select string_agg(quote_ident(a.attname), ', ' order by (a.attname <> 'project_id'), a.attnum) from pg_attribute a where a.attrelid = c.conrelid and a.attnum = any(c.conkey)) as cols
    from pg_constraint c join pg_class t on t.oid = c.conrelid
    where c.contype = 'f' and c.conparentid = 0 and c.connamespace = 'public'::regnamespace and not t.relispartition
      and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indpred is null and (i.indkey::int2[])[0] = any(c.conkey))
  loop
    execute format('create index on %s (%s)', fk.tbl, fk.cols);
  end loop;
end $$;
