import { pool } from "@/lib/db";

/**
 * Query sesi bersama.
 *
 * "Sesi aktif" di seluruh app artinya sesi dengan aktivitas terakhir
 * paling baru (pesan terakhir), bukan sesi yang paling baru dibuat —
 * supaya membuat sesi kosong lalu kembali ke sesi lama tidak memindahkan
 * target pesan proaktif dan ringkasan Inspector ke sesi kosong itu.
 */

export type SessionListItem = {
  id: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
  preview: string | null;
  messageCount: number;
};

const MOST_ACTIVE_ORDER = `coalesce(max(m.created_at), s.created_at) desc`;

export async function listSessions(limit = 50): Promise<SessionListItem[]> {
  const res = await pool.query(
    `select s.id, s.title, s.created_at,
            coalesce(max(m.created_at), s.created_at) as updated_at,
            count(m.id)::int as message_count,
            (select content from messages
             where session_id = s.id
             order by id desc limit 1) as preview
     from sessions s
     left join messages m on m.session_id = s.id
     group by s.id
     order by ${MOST_ACTIVE_ORDER}
     limit $1`,
    [limit]
  );
  return res.rows.map((row) => ({
    id: row.id,
    title: row.title ?? null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    preview:
      typeof row.preview === "string"
        ? row.preview.slice(0, 80)
        : null,
    messageCount: row.message_count ?? 0,
  }));
}

/** Id sesi paling baru beraktivitas, atau null kalau belum ada sesi. */
export async function getMostActiveSessionId(): Promise<string | null> {
  const res = await pool.query(
    `select s.id
     from sessions s
     left join messages m on m.session_id = s.id
     group by s.id
     order by ${MOST_ACTIVE_ORDER}
     limit 1`
  );
  return res.rows[0]?.id ?? null;
}

export async function createSession(title = "Obrolan baru"): Promise<string> {
  const res = await pool.query(
    "insert into sessions (title) values ($1) returning id",
    [title]
  );
  return res.rows[0].id;
}

export async function sessionExists(sessionId: string): Promise<boolean> {
  const res = await pool.query("select 1 from sessions where id = $1", [
    sessionId,
  ]);
  return res.rows.length > 0;
}

/** Judul bawaan yang boleh diganti otomatis oleh pesan pertama user. */
export const DEFAULT_SESSION_TITLES = ["Curhat Bot", "Obrolan baru", "Sesi Baru"];

/**
 * Beri judul sesi dari pesan pertama user, hanya kalau judulnya masih
 * bawaan. Kegagalan di sini tidak boleh menjatuhkan chat.
 */
export async function maybeAutoTitleSession(
  sessionId: string,
  firstUserText: string
): Promise<void> {
  const title = firstUserText.trim().replace(/\s+/g, " ").slice(0, 48);
  if (!title) return;
  try {
    await pool.query(
      `update sessions set title = $1
       where id = $2 and (title is null or title = any($3))`,
      [title, sessionId, DEFAULT_SESSION_TITLES]
    );
  } catch (err) {
    console.error("Failed to auto-title session:", err);
  }
}
