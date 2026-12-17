begin;
do $$ begin create domain public."application/vnd.poimay.assets" as bytea; exception when duplicate_object then null; end $$;
create or replace function public.pk_play_manifest(game_id uuid)
returns json language sql stable security invoker set search_path = '' as $$
  with release as materialized (
    select published_at, snapshot::json as doc
    from public.pk_releases where id = game_id
  )
  select json_build_object('version',published_at,'data',doc->>'data','assets',(
    select json_agg(json_build_object(
      'type',split_part(split_part(src,';',1),':',2),
      'bytes',octet_length(bin),'hash',encode(sha256(bin),'hex')
    ) order by n)
    from json_array_elements_text(doc->'assets') with ordinality a(src,n)
    cross join lateral (select decode(split_part(src,',',2),'base64') as bin offset 0) d
  )) from release
$$;
create or replace function public.pk_play_bytes(game_id uuid, version_at timestamptz, slots integer[])
returns public."application/vnd.poimay.assets" language sql stable security invoker set search_path = '' as $$
  select string_agg(decode(split_part(src,',',2),'base64'),''::bytea order by n)
  from public.pk_releases r
  cross join lateral json_array_elements_text(r.snapshot::json->'assets') with ordinality a(src,n)
  where r.id=game_id and r.published_at=version_at and (n-1)=any(slots)
$$;
revoke execute on function public.pk_play_manifest(uuid), public.pk_play_bytes(uuid,timestamptz,integer[]) from public;
grant execute on function public.pk_play_manifest(uuid), public.pk_play_bytes(uuid,timestamptz,integer[]) to anon,authenticated;
notify pgrst,'reload schema';
commit;
