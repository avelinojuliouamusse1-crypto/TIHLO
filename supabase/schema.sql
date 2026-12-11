-- TIHLO · base de dados (Supabase). Cole tudo no SQL Editor do Supabase e prima Run.

-- Análises guardadas por cada pessoa
create table if not exists public.analyses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kh text not null,            -- impressão digital da ideia + foco + ativos + local
  idea text not null,
  focus text,
  chips text[] not null default '{}',
  loc text,
  lang text not null default 'pt',
  result jsonb,                -- as 3 rodadas da IA
  plan jsonb,                  -- plano e números, se gerado
  summary jsonb,               -- quadrante, nota e veredicto para a lista do histórico
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, kh)
);
create index if not exists analyses_user_updated on public.analyses (user_id, updated_at desc);

alter table public.analyses enable row level security;
drop policy if exists "ver as minhas" on public.analyses;
drop policy if exists "criar as minhas" on public.analyses;
drop policy if exists "mudar as minhas" on public.analyses;
drop policy if exists "apagar as minhas" on public.analyses;
create policy "ver as minhas" on public.analyses for select using (auth.uid() = user_id);
create policy "criar as minhas" on public.analyses for insert with check (auth.uid() = user_id);
create policy "mudar as minhas" on public.analyses for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "apagar as minhas" on public.analyses for delete using (auth.uid() = user_id);

-- Contador diário de pedidos à IA (só o servidor mexe aqui)
create table if not exists public.usage_counter (
  k text not null,
  day date not null default current_date,
  n integer not null default 0,
  primary key (k, day)
);
alter table public.usage_counter enable row level security; -- sem políticas: nenhuma página lhe chega

create or replace function public.bump_usage(p_key text, p_limit integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare c integer;
begin
  insert into usage_counter (k, day, n) values (p_key, current_date, 1)
  on conflict (k, day) do update set n = usage_counter.n + 1
  returning n into c;
  return c <= p_limit;
end $$;

revoke all on function public.bump_usage(text, integer) from public, anon, authenticated;
grant execute on function public.bump_usage(text, integer) to service_role;
