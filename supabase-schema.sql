-- Run this entire script in Supabase Dashboard > SQL Editor > New query.
-- The server uses the service-role key privately; NEVER put that key in browser code.
create extension if not exists pgcrypto;

create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password_hash text not null,
  role text not null default 'user' check (role in ('user','admin')),
  created_at timestamptz not null default now()
);

create table if not exists public.settings (
  key text primary key,
  value text not null
);
insert into public.settings(key,value) values
  ('subscription_price','29900'), ('subscription_cycle','month')
on conflict (key) do nothing;

create table if not exists public.signals (
  id uuid primary key default gen_random_uuid(),
  symbol text not null,
  side text not null check (side in ('BUY','SELL','WAIT')),
  interval text not null check (interval in ('1m','5m','15m','1d')),
  entry numeric,
  stop numeric,
  target numeric,
  status text not null default 'review',
  created_at timestamptz not null default now(),
  source text not null default 'admin-reviewed'
);
create index if not exists signals_created_at_idx on public.signals(created_at desc);

-- Enable RLS and deny direct browser access. The Express server accesses tables
-- using the private service-role key stored only in Render environment secrets.
alter table public.users enable row level security;
alter table public.settings enable row level security;
alter table public.signals enable row level security;
