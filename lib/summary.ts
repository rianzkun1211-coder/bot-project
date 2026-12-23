import { GoogleGenAI } from "@google/genai";
import { pool } from "@/lib/db";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

export async function maybeUpdateSessionSummary(sessionId: string): Promise<void> {
  try {
    const countRes = await pool.query(
      "select count(*)::int as total from messages where session_id = $1",
      [sessionId]
    );
    const total: number = countRes.rows[0]?.total ?? 0;

    // Update tiap kelipatan 20 pesan saja biar hemat token
    if (total < 20 || total % 20 !== 0) return;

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
      .map((m: { role: string; content: string }) =>
        `${m.role === "user" ? "User" : "Laura"}: ${m.content.slice(0, 200)}`
          )
      .join("\n");

    const res = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: `Ringkas poin-poin penting dari percakapan ini dalam maksimal 4 kalimat pendek (topik yang dibahas, suasana obrolan, rencana/janji yang muncul). Jangan bertele-tele.\n\n${transcript}`,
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
