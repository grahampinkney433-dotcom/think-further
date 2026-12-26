-- People who gave an email address for a free check or a trial. Only the platform's own staff can read it.
create table prospects (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  source text not null check (source in ('website_check','app_check','trial')),
  brand text,
  domain text,
  utm jsonb not null default '{}',
  marketing_consent boolean not null default false,
  consent_wording text,
  consent_at timestamptz,
  withdrawn_at timestamptz,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  -- Consent is worth nothing without the words the person agreed to, and when.
  check (not marketing_consent or (consent_wording is not null and consent_at is not null))
);
create index on prospects (created_at desc);
alter table prospects enable row level security;
revoke all on prospects from app_user;

-- token_sealed lets the app email the link and show it in the workspace. The hash is still what opens it.
alter table snapshots add column prospect_id uuid references prospects(id) on delete set null, add column token_sealed text;
create index on snapshots (organisation_id) where organisation_id is not null;
