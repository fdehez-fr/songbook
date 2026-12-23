-- SongBook : à coller dans Supabase (projet de la Discothèque) → SQL Editor → New query, puis « Run ».
-- Les tables de la Discothèque ne sont pas touchées.

-- 1. Les personnes autorisées (ajoutez l'adresse de chaque copain ici ou plus tard dans Table Editor)
create table if not exists public.songbook_members (email text primary key);
insert into public.songbook_members (email) values
  ('fdehez@yahoo.fr')
on conflict do nothing;
alter table public.songbook_members enable row level security;

create or replace function public.is_songbook_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.songbook_members where lower(email) = lower(auth.jwt() ->> 'email'));
$$;

drop policy if exists "songbook : chacun voit sa ligne" on public.songbook_members;
create policy "songbook : chacun voit sa ligne" on public.songbook_members
  for select to authenticated using (lower(email) = lower(auth.jwt() ->> 'email'));

-- 2. Les morceaux
create table if not exists public.songbook_songs (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.songbook_songs enable row level security;
drop policy if exists "songbook : membres" on public.songbook_songs;
create policy "songbook : membres" on public.songbook_songs
  for all to authenticated using (public.is_songbook_member()) with check (public.is_songbook_member());

create or replace function public.songbook_patch(p_id text, p_patch jsonb) returns void
language sql security invoker set search_path = public as $$
  update public.songbook_songs
     set data = (select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
                   from jsonb_each(data || p_patch) e
                  where not (jsonb_typeof(e.value) = 'object' and e.value ? '__delete__')),
         updated_at = now()
   where id = p_id;
$$;

grant select on public.songbook_members to authenticated;
grant select, insert, update, delete on public.songbook_songs to authenticated;
grant execute on function public.is_songbook_member() to authenticated;
grant execute on function public.songbook_patch(text, jsonb) to authenticated;

-- 3. Les fichiers (backings, PDF, pochettes, patchs) : privés, réservés aux membres
insert into storage.buckets (id, name, public, file_size_limit) values ('songbook', 'songbook', false, 52428800)
on conflict (id) do nothing;

drop policy if exists "songbook : lire" on storage.objects;
create policy "songbook : lire" on storage.objects
  for select to authenticated using (bucket_id = 'songbook' and public.is_songbook_member());
drop policy if exists "songbook : ajouter" on storage.objects;
create policy "songbook : ajouter" on storage.objects
  for insert to authenticated with check (bucket_id = 'songbook' and public.is_songbook_member());
drop policy if exists "songbook : modifier" on storage.objects;
create policy "songbook : modifier" on storage.objects
  for update to authenticated using (bucket_id = 'songbook' and public.is_songbook_member());
drop policy if exists "songbook : supprimer" on storage.objects;
create policy "songbook : supprimer" on storage.objects
  for delete to authenticated using (bucket_id = 'songbook' and public.is_songbook_member());
