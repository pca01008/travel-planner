-- Run on the shared trip schema in Supabase SQL Editor. Safe to repeat.
-- Retain public viewing, editor-only history and RPC saves. No row changes.
begin;

alter table public.trip_documents enable row level security;
alter table public.trip_editors enable row level security;
alter table public.trip_document_versions enable row level security;

revoke all on public.trip_documents, public.trip_editors, public.trip_document_versions
  from public, anon, authenticated;
grant select on public.trip_documents to anon, authenticated;
grant select (id, trip_id, content, note, content_size, created_at)
  on public.trip_document_versions to authenticated;

revoke all on function public.set_trip_document_updated_at() from public, anon, authenticated;
revoke all on function public.is_trip_editor(text) from public, anon, authenticated;
grant execute on function public.is_trip_editor(text) to authenticated;

do $permissions$
declare
  version_sequence regclass := pg_get_serial_sequence('public.trip_document_versions', 'id');
begin
  -- Only the save function's owner needs this sequence.
  if version_sequence is not null then
    execute format('revoke all on sequence %s from public, anon, authenticated', version_sequence);
  end if;

  -- Support both sides of the optional 20261216 metadata upgrade.
  if to_regprocedure('public.save_trip_document(text,jsonb,bigint,text,jsonb)') is not null then
    grant select (revision, summary) on public.trip_document_versions to authenticated;
    revoke all on function public.save_trip_document(text,jsonb,bigint,text,jsonb) from public, anon, authenticated;
    grant execute on function public.save_trip_document(text,jsonb,bigint,text,jsonb) to authenticated;
  end if;
  if to_regprocedure('public.save_trip_document(text,jsonb,bigint,text)') is not null then
    revoke all on function public.save_trip_document(text,jsonb,bigint,text) from public, anon, authenticated;
    grant execute on function public.save_trip_document(text,jsonb,bigint,text) to authenticated;
  end if;
end;
$permissions$;

commit;
