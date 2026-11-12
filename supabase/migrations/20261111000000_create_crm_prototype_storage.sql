create table if not exists public.crm_records (
  collection_key text not null check (collection_key ~ '^[a-z0-9][a-z0-9_-]{1,63}$'),
  record_key text not null,
  payload jsonb not null,
  row_version bigint not null default 1 check (row_version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (collection_key, record_key)
);
create index if not exists crm_records_collection_updated_idx on public.crm_records (collection_key, updated_at desc);
alter table public.crm_records enable row level security;
create policy "crm prototype shared read" on public.crm_records for select to anon, authenticated using (true);
create policy "crm prototype shared insert" on public.crm_records for insert to anon, authenticated with check (true);
create policy "crm prototype shared update" on public.crm_records for update to anon, authenticated using (true) with check (true);
create policy "crm prototype shared delete" on public.crm_records for delete to anon, authenticated using (true);
grant select, insert, update, delete on public.crm_records to anon, authenticated;

create table if not exists public.crm_events (
  id bigint generated always as identity primary key,
  collection_key text not null,
  record_key text not null,
  action text not null check (action in ('insert','update','delete')),
  payload jsonb,
  created_at timestamptz not null default now()
);
create index if not exists crm_events_lookup_idx on public.crm_events (collection_key, record_key, created_at desc);
alter table public.crm_events enable row level security;
create policy "crm prototype shared events read" on public.crm_events for select to anon, authenticated using (true);
create policy "crm prototype shared events insert" on public.crm_events for insert to anon, authenticated with check (true);
grant select, insert on public.crm_events to anon, authenticated;
