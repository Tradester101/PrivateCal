-- PrivateCal · Fase 3: recordatorios como reglas, registro de envíos con deduplicación
-- por ocurrencia y bucket privado para el sonido personalizado. Idempotente.

-- 1) `reminders` pasa a ser una REGLA ("avisar X minutos antes por este canal").
--    El estado de cada envío (pendiente/enviado/fallido) vive en notification_logs,
--    porque una serie recurrente genera un envío distinto por cada ocurrencia.
drop index if exists public.reminders_pending_trigger_idx;
alter table public.reminders
  drop column if exists trigger_at,
  drop column if exists status,
  drop column if exists sent_at,
  drop column if exists error_message;

alter table public.reminders
  drop constraint if exists reminders_offset_max,
  add constraint reminders_offset_max check (offset_minutes <= 10080);  -- hasta 7 días antes

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'reminders_unique_rule') then
    alter table public.reminders add constraint reminders_unique_rule unique (event_id, offset_minutes, channel);
  end if;
end $$;

-- La regla debe pertenecer al mismo usuario que el evento.
create or replace function public.check_reminder_owner()
returns trigger
language plpgsql
as $$
begin
  if not exists (select 1 from public.events e where e.id = new.event_id and e.user_id = new.user_id) then
    raise exception 'event_id no pertenece al usuario' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists reminders_check_owner on public.reminders;
create trigger reminders_check_owner
  before insert or update of event_id, user_id on public.reminders
  for each row execute function public.check_reminder_owner();

-- 2) notification_logs: un registro por (regla, ocurrencia). Es la barrera anti-duplicados.
alter table public.notification_logs
  add column if not exists occurrence_start timestamptz,
  add column if not exists attempts integer not null default 1,
  add column if not exists updated_at timestamptz not null default now();

update public.notification_logs set occurrence_start = created_at where occurrence_start is null;
alter table public.notification_logs alter column occurrence_start set not null;

alter table public.notification_logs drop constraint if exists notification_logs_reminder_id_channel_key;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'notification_logs_once_per_occurrence') then
    alter table public.notification_logs
      add constraint notification_logs_once_per_occurrence unique (reminder_id, occurrence_start);
  end if;
end $$;

drop trigger if exists notification_logs_set_updated_at on public.notification_logs;
create trigger notification_logs_set_updated_at
  before update on public.notification_logs
  for each row execute function public.set_updated_at();

create index if not exists notification_logs_status_idx on public.notification_logs(status, updated_at);

-- 3) Preferencias nuevas: validación del teléfono y plantilla.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'user_preferences_phone_e164') then
    alter table public.user_preferences
      add constraint user_preferences_phone_e164 check (phone_e164 is null or phone_e164 ~ '^\+[1-9][0-9]{7,14}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'user_preferences_template_len') then
    alter table public.user_preferences
      add constraint user_preferences_template_len check (char_length(message_template) between 1 and 500);
  end if;
end $$;

-- 4) Storage: bucket privado para el sonido personalizado (≤ 1 MB, mp3/wav).
--    Cada usuario solo toca su carpeta `<user_id>/…`.
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('custom-sounds', 'custom-sounds', false, 1048576,
            array['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/wave'])
    on conflict (id) do update
      set public = false, file_size_limit = 1048576,
          allowed_mime_types = array['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/wave'];

    drop policy if exists "custom sounds read own" on storage.objects;
    drop policy if exists "custom sounds insert own" on storage.objects;
    drop policy if exists "custom sounds update own" on storage.objects;
    drop policy if exists "custom sounds delete own" on storage.objects;

    create policy "custom sounds read own" on storage.objects for select to authenticated
      using (bucket_id = 'custom-sounds' and (storage.foldername(name))[1] = auth.uid()::text);
    create policy "custom sounds insert own" on storage.objects for insert to authenticated
      with check (bucket_id = 'custom-sounds' and (storage.foldername(name))[1] = auth.uid()::text);
    create policy "custom sounds update own" on storage.objects for update to authenticated
      using (bucket_id = 'custom-sounds' and (storage.foldername(name))[1] = auth.uid()::text);
    create policy "custom sounds delete own" on storage.objects for delete to authenticated
      using (bucket_id = 'custom-sounds' and (storage.foldername(name))[1] = auth.uid()::text);
  end if;
end $$;

-- 5) Realtime para recordatorios (otros dispositivos ven los cambios).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'reminders') then
    alter publication supabase_realtime add table public.reminders;
  end if;
end $$;
