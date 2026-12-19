-- Only for nhruzmshflvowjrnfbvo. Create pk_pages_token in Vault first.
-- Fine-grained GitHub token: poimay-ka-builder only, Actions: write.
begin;
create extension if not exists pg_net;
create schema if not exists pk_private;
revoke all on schema pk_private from public,anon,authenticated;
create table if not exists pk_private.dispatch (
 game uuid primary key, stamp timestamptz not null, request_id bigint,
 requested timestamptz not null default clock_timestamp(), failed boolean not null default false
);
revoke all on pk_private.dispatch from public,anon,authenticated;
do $$
begin
 if not exists(select 1 from vault.decrypted_secrets where name='pk_pages_token' and length(decrypted_secret)>10)
 then raise exception 'Missing Vault secret pk_pages_token'; end if;
 if has_table_privilege('authenticated','net.http_request_queue','select') or has_table_privilege('anon','net.http_request_queue','select')
 then raise exception 'Restrict client access to net.http_request_queue first'; end if;
end $$;

create or replace function pk_private.notify_pages() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 target uuid:=coalesce(new.id,old.id);
 version_time timestamptz:=coalesce(new.published_at,old.published_at);
 request bigint;
begin

  select net.http_post(
   url:='https://api.github.com/repos/naasi090574/poimay-ka-builder/actions/workflows/pages.yml/dispatches',
   headers:=jsonb_build_object('Authorization','Bearer '||decrypted_secret,'Accept','application/vnd.github+json',
    'Content-Type','application/json','User-Agent','poimay-pages'),
   body:='{"ref":"main"}'::jsonb,timeout_milliseconds:=10000
  ) into request from vault.decrypted_secrets where name='pk_pages_token' limit 1;
 insert into pk_private.dispatch(game,stamp,request_id,failed)
 values(target,version_time,request,request is null)
 on conflict(game) do update set stamp=excluded.stamp, request_id=excluded.request_id,
 requested=clock_timestamp(),failed=excluded.failed;
 return null;
exception when others then
 -- A delivery outage must never roll back a game.
 raise warning 'Pages dispatch failed (%)',sqlstate;
 return null;
end $$;
revoke all on function pk_private.notify_pages() from public,anon,authenticated;
drop trigger if exists pk_pages_dispatch on public.pk_releases;
create trigger pk_pages_dispatch after insert or update or delete on public.pk_releases
 for each row execute function pk_private.notify_pages();

create or replace function public.pk_delivery(game uuid,stamp timestamptz) returns text
language sql stable security definer set search_path='' as $$
 select case
  when d.failed then 'Сервер не смог отправить запрос сборки.'
  when r.status_code between 200 and 299 then 'accepted'
  when r.timed_out then 'GitHub не ответил на запрос запуска.'
  when r.error_msg is not null then 'Ошибка соединения сервера с GitHub.'
  when r.status_code is not null then 'GitHub отклонил запуск (HTTP '||r.status_code||').'
  when now()-d.requested>interval '1 minute' then 'Подтверждение запуска от GitHub не получено.'
 end
 from pk_private.dispatch d left join net._http_response r on r.id=d.request_id
 join public.pk_games g on g.id=d.game
 where d.game=$1 and d.stamp=$2 and g.owner_id=auth.uid()
$$;
revoke all on function public.pk_delivery(uuid,timestamptz) from public,anon;
grant execute on function public.pk_delivery(uuid,timestamptz) to authenticated;
commit;
