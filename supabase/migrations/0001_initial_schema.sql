create extension if not exists pgcrypto;
create type public.event_status as enum ('scheduled','completed','cancelled');
create type public.reminder_channel as enum ('app','whatsapp','sms');
create type public.reminder_status as enum ('pending','sent','failed');

create table public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  theme_mode text not null default 'system' check (theme_mode in ('system','light','dark')),
  color_palette text not null default 'proton-violet',
  custom_accent text,
  default_view text not null default 'week',
  timezone text not null default 'America/Caracas',
  default_sound text not null default 'minimal',
  custom_sound_url text,
  phone_e164 text,
  whatsapp_enabled boolean not null default false,
  sms_enabled boolean not null default false,
  message_template text not null default 'Recordatorio: {{titulo}} · {{fecha}} {{hora}}'
);
create table public.workplaces (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  color_hex text not null default '#5B8DEF' check (color_hex ~ '^#[0-9A-Fa-f]{6}$'),
  address text,
  is_archived boolean not null default false,
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);
create table public.activity_types (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  icon text not null default 'calendar',
  default_duration_min integer not null default 60 check (default_duration_min between 5 and 1440),
  default_sound text,
  default_channels jsonb not null default '{"app":true,"whatsapp":false,"sms":false}'::jsonb,
  created_at timestamptz not null default now()
);
create table public.events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 180),
  description text not null default '',
  workplace_id uuid references public.workplaces(id) on delete set null,
  activity_type_id uuid references public.activity_types(id) on delete set null,
  start_at timestamptz not null,
  end_at timestamptz not null,
  is_all_day boolean not null default false,
  recurrence_rule text,
  status public.event_status not null default 'scheduled',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint events_valid_range check (end_at > start_at)
);
create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  offset_minutes integer not null default 15 check (offset_minutes >= 0),
  trigger_at timestamptz not null,
  channel public.reminder_channel not null default 'app',
  sound_key text,
  status public.reminder_status not null default 'pending',
  sent_at timestamptz,
  error_message text,
  created_at timestamptz not null default now()
);
create table public.notification_logs (
  id uuid primary key default gen_random_uuid(),
  reminder_id uuid not null references public.reminders(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  channel public.reminder_channel not null,
  status public.reminder_status not null,
  provider_message_id text,
  error_message text,
  created_at timestamptz not null default now(),
  unique(reminder_id, channel)
);
create index events_user_start_idx on public.events(user_id,start_at);
create index reminders_pending_trigger_idx on public.reminders(trigger_at) where status='pending';

alter table public.user_preferences enable row level security;
alter table public.workplaces enable row level security;
alter table public.activity_types enable row level security;
alter table public.events enable row level security;
alter table public.reminders enable row level security;
alter table public.notification_logs enable row level security;

create policy "preferences owner" on public.user_preferences for all using (auth.uid()=user_id) with check (auth.uid()=user_id);
create policy "workplaces owner" on public.workplaces for all using (auth.uid()=user_id) with check (auth.uid()=user_id);
create policy "activity types owner" on public.activity_types for all using (auth.uid()=user_id) with check (auth.uid()=user_id);
create policy "events owner" on public.events for all using (auth.uid()=user_id) with check (auth.uid()=user_id);
create policy "reminders owner" on public.reminders for all using (auth.uid()=user_id) with check (auth.uid()=user_id);
create policy "notification logs owner" on public.notification_logs for select using (auth.uid()=user_id);
create policy "notification logs insert owner" on public.notification_logs for insert with check (auth.uid()=user_id);
