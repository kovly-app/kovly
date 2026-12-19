-- Kovly — le carnet à distance.
-- À coller une seule fois dans Supabase : SQL Editor → New query → coller → Run.
-- La table est fermée (RLS sans règle) : on n'y accède que par les deux fonctions ci-dessous,
-- et il faut connaître l'identifiant secret du couple (généré sur vos téléphones) pour lire ses notes.

create table if not exists public.kovly_notes (
  id         bigint generated always as identity primary key,
  couple     text        not null check (char_length(couple) between 20 and 64),
  author     text        not null check (char_length(author) between 8 and 64),
  nid        text        not null unique check (char_length(nid) between 8 and 64),
  kind       text        not null check (kind in ('ans', 'ask', 'persona')),
  ref        text        not null check (char_length(ref) <= 200),
  body       jsonb       not null check (octet_length(body::text) <= 6000),
  created_at timestamptz not null default now()
);
create index if not exists kovly_notes_couple_id on public.kovly_notes (couple, id);
alter table public.kovly_notes enable row level security;
revoke all on public.kovly_notes from anon, authenticated;

create or replace function public.kovly_post(p_couple text, p_author text, p_nid text, p_kind text, p_ref text, p_body jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.kovly_notes (couple, author, nid, kind, ref, body)
  values (p_couple, p_author, p_nid, p_kind, p_ref, p_body)
  on conflict (nid) do nothing;
$$;

create or replace function public.kovly_fetch(p_couple text, p_after bigint default 0)
returns table (id bigint, nid text, author text, kind text, ref text, body jsonb, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select n.id, n.nid, n.author, n.kind, n.ref, n.body, n.created_at
  from public.kovly_notes n
  where n.couple = p_couple and n.id > p_after
  order by n.id
  limit 500;
$$;

revoke all on function public.kovly_post(text, text, text, text, text, jsonb) from public;
revoke all on function public.kovly_fetch(text, bigint) from public;
grant execute on function public.kovly_post(text, text, text, text, text, jsonb) to anon;
grant execute on function public.kovly_fetch(text, bigint) to anon;
