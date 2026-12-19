create table public.ml_oauth_states (
  state_hash text primary key check (length(state_hash)=43),
  owner_id uuid not null references auth.users(id) on delete cascade,
  code_verifier text check (code_verifier is null or length(code_verifier)=43),
  expires_at timestamptz not null
);
create index ml_oauth_states_expires_idx on public.ml_oauth_states(expires_at);
create index ml_oauth_states_owner_idx on public.ml_oauth_states(owner_id);
create table public.ml_connection (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  seller_id text not null check (seller_id ~ '^[0-9]+$'),
  sealed_tokens text not null,
  expires_at timestamptz not null,
  scope text not null,
  verified_at timestamptz not null
);
alter table public.ml_oauth_states enable row level security;
alter table public.ml_connection enable row level security;
revoke all privileges on table public.ml_oauth_states,public.ml_connection from public,anon,authenticated;
grant select,insert,update,delete on table public.ml_oauth_states,public.ml_connection to service_role;
