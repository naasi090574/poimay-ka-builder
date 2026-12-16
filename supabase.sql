-- Поймай-ка! Установка в пустой проект nhruzmshflvowjrnfbvo. Уже установлено в рабочей базе.
begin;
create table public.pk_games (
 id uuid primary key,
 owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 revision uuid not null,
 payload text not null,
 resources text not null default '[]',
 updated_at timestamptz not null default now()
);
create index pk_games_owner on public.pk_games(owner_id);
create table public.pk_releases (
 id uuid primary key references public.pk_games(id) on delete cascade,
 snapshot text not null,
 published_at timestamptz not null default now()
);
alter table public.pk_games enable row level security;
alter table public.pk_releases enable row level security;
revoke all on public.pk_games,public.pk_releases from public,anon,authenticated;
grant usage on schema public to anon,authenticated;
grant select,insert,delete on public.pk_games to authenticated;
grant update (revision,payload,resources,updated_at) on public.pk_games to authenticated;
grant select on public.pk_releases to anon,authenticated;
grant insert,delete on public.pk_releases to authenticated;
grant update (snapshot,published_at) on public.pk_releases to authenticated;
create policy own_games on public.pk_games for all to authenticated
 using (owner_id=(select auth.uid()) and coalesce((select auth.jwt()->>'is_anonymous'),'false')='false')
 with check (owner_id=(select auth.uid()) and coalesce((select auth.jwt()->>'is_anonymous'),'false')='false');
create policy play_games on public.pk_releases for select to anon,authenticated using (true);
create policy publish_game on public.pk_releases for insert to authenticated
 with check (exists (select 1 from public.pk_games g where g.id=pk_releases.id and g.owner_id=(select auth.uid())));
create policy change_release on public.pk_releases for update to authenticated
 using (exists (select 1 from public.pk_games g where g.id=pk_releases.id and g.owner_id=(select auth.uid())))
 with check (exists (select 1 from public.pk_games g where g.id=pk_releases.id and g.owner_id=(select auth.uid())));
create policy remove_release on public.pk_releases for delete to authenticated
 using (exists (select 1 from public.pk_games g where g.id=pk_releases.id and g.owner_id=(select auth.uid())));
notify pgrst, 'reload schema';
commit;
