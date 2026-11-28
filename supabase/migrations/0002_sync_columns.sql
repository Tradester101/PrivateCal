-- PrivateCal · Fase 2: columnas que usa la app, trigger de updated_at,
-- índices y publicación Realtime. Es idempotente (se puede ejecutar dos veces).

-- 1) Columnas del evento que la interfaz ya maneja ---------------------------
alter table public.events
  add column if not exists location text not null default '',
  add column if not exists exdates timestamptz[] not null default '{}',
  add column if not exists checklist jsonb not null default '[]'::jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'events_checklist_is_array') then
    alter table public.events
      add constraint events_checklist_is_array check (jsonb_typeof(checklist) = 'array');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'events_location_len') then
    alter table public.events
      add constraint events_location_len check (char_length(location) <= 240);
  end if;
end $$;

-- La vista "auto" existe en la app; la columna ya la acepta (sin CHECK restrictivo).
alter table public.user_preferences
  add column if not exists updated_at timestamptz not null default now();

-- 2) updated_at siempre lo fija el servidor ---------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists events_set_updated_at on public.events;
create trigger events_set_updated_at
  before update on public.events
  for each row execute function public.set_updated_at();

drop trigger if exists user_preferences_set_updated_at on public.user_preferences;
create trigger user_preferences_set_updated_at
  before update on public.user_preferences
  for each row execute function public.set_updated_at();

-- 3) Integridad entre tablas del mismo usuario -------------------------------
-- Impide que un evento apunte a un lugar o tipo de OTRO usuario
-- (la RLS por sí sola no revisa las claves foráneas).
create or replace function public.check_event_refs_same_owner()
returns trigger
language plpgsql
as $$
begin
  if new.workplace_id is not null and not exists (
    select 1 from public.workplaces w where w.id = new.workplace_id and w.user_id = new.user_id
  ) then
    raise exception 'workplace_id no pertenece al usuario' using errcode = '23514';
  end if;
  if new.activity_type_id is not null and not exists (
    select 1 from public.activity_types t where t.id = new.activity_type_id and t.user_id = new.user_id
  ) then
    raise exception 'activity_type_id no pertenece al usuario' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists events_check_refs on public.events;
create trigger events_check_refs
  before insert or update of workplace_id, activity_type_id, user_id on public.events
  for each row execute function public.check_event_refs_same_owner();

-- 4) Índices -----------------------------------------------------------------
create index if not exists workplaces_user_idx on public.workplaces(user_id);
create index if not exists activity_types_user_idx on public.activity_types(user_id);
create index if not exists events_workplace_idx on public.events(workplace_id);
create index if not exists events_type_idx on public.events(activity_type_id);
create index if not exists reminders_event_idx on public.reminders(event_id);

-- 5) Realtime: la app escucha cambios de otros dispositivos ----------------
do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['events', 'workplaces', 'activity_types', 'user_preferences'] loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
      ) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;
