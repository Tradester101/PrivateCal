// Valida las migraciones contra un Postgres real (PGlite) con un esquema `auth` simulado.
// Uso: npm run test:db
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");
const db = new PGlite();

await db.exec(`
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create role authenticated nologin;
  create role anon nologin;
  create publication supabase_realtime;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable
    as $$ select string_to_array(name, '/') $$;
`);

const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
for (const pass of [1, 2]) {
  for (const f of files) {
    try {
      // PGlite no trae pgcrypto; gen_random_uuid() ya es nativo desde PG13.
      await db.exec(readFileSync(join(dir, f), "utf8").replace(/create extension[^;]*pgcrypto;/i, ""));
    } catch (e) {
      // 0001 no es idempotente a propósito (Supabase aplica cada migración una vez).
      if (pass === 2 && f.startsWith("0001")) continue;
      throw new Error(`${f} (pasada ${pass}): ${e.message}`);
    }
  }
}
console.log(`ok  migraciones aplicadas (${files.length}) y re-ejecutables`);

await db.exec(`grant usage on schema public, auth, storage to authenticated;
  grant all on all tables in schema public to authenticated;
  grant all on all tables in schema storage to authenticated;`);

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
await db.exec(`insert into auth.users(id,email) values ('${A}','a@x.com'),('${B}','b@x.com')`);

async function as(user, fn) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${user}',false)`);
  try { return await fn(); } finally { await db.exec(`reset role`); }
}
const q = (s, p) => db.query(s, p);

// RLS: cada usuario ve solo lo suyo
const wpA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const wpB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
await as(A, () => q(`insert into workplaces(id,user_id,name) values ($1,$2,'Clínica')`, [wpA, A]));
await as(B, () => q(`insert into workplaces(id,user_id,name) values ($1,$2,'Otro')`, [wpB, B]));
const seen = await as(A, () => q(`select id from workplaces`));
assert.deepEqual(seen.rows.map((r) => r.id), [wpA]);
console.log("ok  RLS: A solo ve sus lugares");

await assert.rejects(
  as(A, () => q(`insert into workplaces(user_id,name) values ($1,'Intruso')`, [B])),
  /row-level security/,
);
console.log("ok  RLS: A no puede insertar filas a nombre de B");

// Nuevas columnas + updated_at
const ev = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
await as(A, () =>
  q(
    `insert into events(id,user_id,title,start_at,end_at,workplace_id,location,exdates,checklist)
     values ($1,$2,'Consulta','2026-01-01T10:00Z','2026-01-01T11:00Z',$3,'Sala 2',
             array['2026-01-08T10:00Z']::timestamptz[], '[{"id":"1","text":"x","done":false}]')`,
    [ev, A, wpA],
  ),
);
const before = (await q(`select updated_at from events where id=$1`, [ev])).rows[0].updated_at;
await new Promise((r) => setTimeout(r, 15));
await as(A, () => q(`update events set title='Consulta 2' where id=$1`, [ev]));
const after = (await q(`select updated_at, exdates, checklist from events where id=$1`, [ev])).rows[0];
assert.ok(after.updated_at > before, "updated_at debe avanzar");
assert.equal(after.exdates.length, 1);
assert.equal(after.checklist[0].text, "x");
console.log("ok  location/exdates/checklist y trigger updated_at");

// Un evento no puede apuntar a un lugar de otro usuario
await assert.rejects(
  as(A, () => q(`update events set workplace_id=$1 where id=$2`, [wpB, ev])),
  /no pertenece al usuario/,
);
console.log("ok  evento no puede referenciar lugares ajenos");

// Rango inválido y checklist no-array
await assert.rejects(
  as(A, () => q(`insert into events(user_id,title,start_at,end_at) values ($1,'x','2026-01-01T10:00Z','2026-01-01T09:00Z')`, [A])),
  /events_valid_range/,
);
await assert.rejects(
  as(A, () => q(`update events set checklist='{}'::jsonb where id=$1`, [ev])),
  /events_checklist_is_array/,
);
console.log("ok  restricciones de rango y checklist");

// Borrar lugar deja el evento sin lugar (set null)
await as(A, () => q(`delete from workplaces where id=$1`, [wpA]));
assert.equal((await q(`select workplace_id from events where id=$1`, [ev])).rows[0].workplace_id, null);
console.log("ok  on delete set null");

const pub = await q(`select tablename from pg_publication_tables where pubname='supabase_realtime' order by 1`);
assert.deepEqual(pub.rows.map((r) => r.tablename), ["activity_types", "events", "reminders", "user_preferences", "workplaces"]);
console.log("ok  publicación Realtime");

// ---- Fase 3 ----
const ev2 = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
await as(A, () => q(`insert into events(id,user_id,title,start_at,end_at) values ($1,$2,'Cirugía','2026-02-01T10:00Z','2026-02-01T12:00Z')`, [ev2, A]));
const rem = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
await as(A, () => q(`insert into reminders(id,event_id,user_id,offset_minutes,channel,sound_key) values ($1,$2,$3,30,'whatsapp','campana')`, [rem, ev2, A]));
await assert.rejects(as(A, () => q(`insert into reminders(event_id,user_id,offset_minutes,channel) values ($1,$2,30,'whatsapp')`, [ev2, A])), /reminders_unique_rule/);
await assert.rejects(as(A, () => q(`insert into reminders(event_id,user_id,offset_minutes) values ($1,$2,99999)`, [ev2, A])), /reminders_offset_max/);
await assert.rejects(as(B, () => q(`insert into reminders(event_id,user_id,offset_minutes) values ($1,$2,5)`, [ev2, B])), /no pertenece|row-level/);
assert.equal((await as(B, () => q(`select id from reminders`))).rows.length, 0);
console.log("ok  reminders: regla única, tope de 7 días, dueño y RLS");

// Deduplicación por ocurrencia (rol de servicio = superusuario, salta RLS)
const occ = "2026-02-01T10:00:00Z";
await q(`insert into notification_logs(reminder_id,user_id,channel,status,occurrence_start) values ($1,$2,'whatsapp','pending',$3)`, [rem, A, occ]);
await assert.rejects(q(`insert into notification_logs(reminder_id,user_id,channel,status,occurrence_start) values ($1,$2,'whatsapp','pending',$3)`, [rem, A, occ]), /once_per_occurrence/);
await q(`insert into notification_logs(reminder_id,user_id,channel,status,occurrence_start) values ($1,$2,'whatsapp','sent','2026-02-08T10:00:00Z')`, [rem, A]);
console.log("ok  notification_logs: un envío por ocurrencia (series permiten varios)");

// Teléfono E.164 y plantilla
await as(A, () => q(`insert into user_preferences(user_id,phone_e164) values ($1,'+584121234567')`, [A]));
await assert.rejects(as(A, () => q(`update user_preferences set phone_e164='0414-123' where user_id=$1`, [A])), /phone_e164/);
console.log("ok  teléfono E.164");

// Storage: bucket privado y aislamiento por carpeta
const bucket = (await q(`select public, file_size_limit from storage.buckets where id='custom-sounds'`)).rows[0];
assert.equal(bucket.public, false); assert.equal(Number(bucket.file_size_limit), 1048576);
await as(A, () => q(`insert into storage.objects(bucket_id,name) values ('custom-sounds', $1)`, [A + "/custom.mp3"]));
await assert.rejects(as(A, () => q(`insert into storage.objects(bucket_id,name) values ('custom-sounds', $1)`, [B + "/x.mp3"])), /row-level security/);
assert.equal((await as(B, () => q(`select 1 from storage.objects where bucket_id='custom-sounds'`))).rows.length, 0);
console.log("ok  bucket custom-sounds privado, 1 MB, aislado por carpeta");
await db.close();
