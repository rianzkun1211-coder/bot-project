import { ai, GEMINI_MODEL } from "@/lib/ai";
import { pool } from "@/lib/db";
import { shouldUpdateSummary } from "@/lib/summary-policy";


/** Ringkasan tersimpan untuk satu sesi, atau null kalau belum ada / gagal dibaca. */
export async function getSessionSummary(
  sessionId: string
): Promise<string | null> {
  try {
    const res = await pool.query(
      "select summary from sessions where id = $1 limit 1",
      [sessionId]
    );
    const summary = res.rows[0]?.summary;
    return typeof summary === "string" && summary.trim() ? summary : null;
  } catch (err) {
    console.error("Failed to load session summary:", err);
    return null;
  }
}

/** Ringkasan sesi paling baru beraktivitas (fallback Inspector). */
export async function getLatestSessionSummary(): Promise<string | null> {
  try {
    const res = await pool.query(
      `select s.summary
       from sessions s
       left join messages m on m.session_id = s.id
       group by s.id
       order by coalesce(max(m.created_at), s.created_at) desc
       limit 1`
    );
    const summary = res.rows[0]?.summary;
    return typeof summary === "string" && summary.trim() ? summary : null;
  } catch (err) {
    console.error("Failed to load latest session summary:", err);
    return null;
  }
}

/** Blok konteks ringkasan untuk system prompt. Kosong kalau belum ada ringkasan. */
export function buildSummaryContext(summary: string | null | undefined): string {
  if (!summary?.trim()) return "";
  return `
[Ringkasan Obrolan Sebelumnya]
${summary.trim()}
Pakai ini sebagai latar ingatan saja. Jangan membacakan atau menyebut "ringkasan" ke user, dan kalau isi obrolan terbaru bertentangan dengan ringkasan, ikuti obrolan terbaru.
`.trim();
}

/**
 * Perbarui ringkasan sesi kalau sudah waktunya (lihat lib/summary-policy.ts).
 * Dipanggil dari after() di route chat, jadi tidak memperlambat balasan.
 * Kegagalan di sini tidak boleh menjatuhkan apa pun — cukup dicatat.
 */
export async function maybeUpdateSessionSummary(sessionId: string): Promise<void> {
  try {
    const sessionRes = await pool.query(
      "select summary, summary_updated_at from sessions where id = $1 limit 1",
      [sessionId]
    );
    const previousSummary: string | null = sessionRes.rows[0]?.summary ?? null;
    const summaryUpdatedAt: Date | string | null =
      sessionRes.rows[0]?.summary_updated_at ?? null;

    const countRes = await pool.query(
      `select
         count(*)::int as total,
         count(*) filter (where created_at > $2)::int as since_summary
       from messages
       where session_id = $1`,
      [sessionId, summaryUpdatedAt ?? new Date(0)]
    );
    const total: number = countRes.rows[0]?.total ?? 0;
    const messagesSinceSummary: number = summaryUpdatedAt
      ? countRes.rows[0]?.since_summary ?? 0
      : total;

    if (
      !shouldUpdateSummary({
        totalMessages: total,
        messagesSinceSummary,
        hasSummary: Boolean(previousSummary?.trim()),
      })
    ) {
      return;
    }

    const historyRes = await pool.query(
      `select role, content from (
         select id, role, content from messages
         where session_id = $1
         order by id desc
         limit 30
       ) sub order by id asc`,
      [sessionId]
    );

    const transcript = historyRes.rows
      .map(
        (m: { role: string; content: string }) =>
          `${m.role === "user" ? "User" : "Laura"}: ${m.content.slice(0, 200)}`
      )
      .join("\n");

    const prompt = previousSummary?.trim()
      ? `Perbarui ringkasan percakapan ini. Gabungkan ringkasan lama dengan perkembangan terbaru di transkrip, buang yang sudah tidak relevan. Maksimal 5 kalimat pendek: topik penting, suasana obrolan, rencana/janji/hal yang belum selesai. Jangan mengarang di luar isi transkrip dan ringkasan lama.\n\nRingkasan lama:\n${previousSummary.trim()}\n\nTranskrip terbaru:\n${transcript}`
      : `Ringkas poin-poin penting dari percakapan ini dalam maksimal 4 kalimat pendek (topik yang dibahas, suasana obrolan, rencana/janji yang muncul). Jangan bertele-tele, jangan mengarang di luar isi transkrip.\n\n${transcript}`;

    const res = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: prompt,
      config: { temperature: 0.2 },
    });

    const summary = res.text?.trim();
    if (!summary) return;

    await pool.query(
      "update sessions set summary = $1, summary_updated_at = now() where id = $2",
      [summary, sessionId]
    );
  } catch (err) {
    console.error("Session summary skipped/failed:", err);
  }
}
