import { pool } from "@/lib/db";

let ensured: Promise<void> | null = null;

function ensureWorldTable(): Promise<void> {
  ensured ??= pool
    .query(
      `create table if not exists world_state (
         id text primary key,
         location text,
         updated_at timestamptz not null default now()
       )`
    )
    .then(() => undefined);
  return ensured;
}

export async function getStoredLocation(): Promise<{
  location: string | null;
  updatedAt: Date | null;
}> {
  await ensureWorldTable();
  const res = await pool.query(
    "select location, updated_at from world_state where id = 'default' limit 1"
  );
  const row = res.rows[0];
  return {
    location: row?.location ?? null,
    updatedAt: row?.updated_at ? new Date(row.updated_at) : null,
  };
}

export async function saveLocation(location: string): Promise<void> {
  await ensureWorldTable();
  await pool.query(
    `insert into world_state (id, location, updated_at)
     values ('default', $1, now())
     on conflict (id) do update
       set location = excluded.location, updated_at = now()`,
    [location]
  );
}
