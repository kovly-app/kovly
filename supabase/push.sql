-- Kovly — notifications push. À coller une seule fois : SQL Editor → New query → coller → Run.
-- (À faire après carnet.sql.)

alter table public.kovly_notes add column if not exists pushed boolean not null default false;

-- Un abonnement par téléphone (l'adresse de notification fournie par Apple / Google / Mozilla).
create table if not exists public.kovly_push (
  endpoint   text primary key check (endpoint like 'https://%' and char_length(endpoint) <= 1000),
  couple     text not null check (char_length(couple) between 20 and 64),
  author     text not null check (char_length(author) between 8 and 64),
  name       text not null default '' check (char_length(name) <= 40),
  sub        jsonb not null check (octet_length(sub::text) <= 2000),
  updated_at timestamptz not null default now()
);
create index if not exists kovly_push_couple on public.kovly_push (couple);
alter table public.kovly_push enable row level security;
revoke all on public.kovly_push from anon, authenticated;

-- L'app enregistre (ou met à jour) l'abonnement de ce téléphone.
create or replace function public.kovly_push_save(p_couple text, p_author text, p_name text, p_sub jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.kovly_push (endpoint, couple, author, name, sub)
  values (p_sub->>'endpoint', p_couple, p_author, left(coalesce(p_name, ''), 40), p_sub)
  on conflict (endpoint) do update
    set couple = excluded.couple, author = excluded.author, name = excluded.name, sub = excluded.sub, updated_at = now();
$$;

-- L'app retire l'abonnement (notifications désactivées).
create or replace function public.kovly_push_forget(p_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from public.kovly_push where endpoint = p_endpoint;
$$;

-- Réservé à la fonction d'envoi : marque la note comme notifiée (une seule fois, si elle a moins de 15 min)
-- et renvoie les téléphones de l'autre personne du couple.
create or replace function public.kovly_push_job(p_nid text)
returns table (endpoint text, sub jsonb, kind text, sender text)
language sql security definer set search_path = public as $$
  with n as (
    update public.kovly_notes set pushed = true
    where nid = p_nid and not pushed and created_at > now() - interval '15 minutes'
    returning couple, author, kind
  )
  select p.endpoint, p.sub, n.kind,
         coalesce((select s.name from public.kovly_push s where s.couple = n.couple and s.author = n.author order by s.updated_at desc limit 1), '')
  from n join public.kovly_push p on p.couple = n.couple and p.author <> n.author;
$$;

create or replace function public.kovly_push_drop(p_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from public.kovly_push where endpoint = p_endpoint;
$$;

revoke all on function public.kovly_push_save(text, text, text, jsonb) from public;
revoke all on function public.kovly_push_forget(text) from public;
revoke all on function public.kovly_push_job(text) from public;
revoke all on function public.kovly_push_drop(text) from public;
grant execute on function public.kovly_push_save(text, text, text, jsonb) to anon;
grant execute on function public.kovly_push_forget(text) to anon;
grant execute on function public.kovly_push_job(text) to service_role;
grant execute on function public.kovly_push_drop(text) to service_role;
