import { GoogleGenAI } from "@google/genai";
import { pool } from "@/lib/db";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

type ExtractedFact = {
  category: string;
  key: string;
  content: string;
};

export async function extractAndSaveUserMemories(params: {
  userText: string;
  assistantReply: string;
}): Promise<void> {
  const trimmed = params.userText.trim();
  if (trimmed.length < 8) return;

  try {
    const prompt = `Ekstrak fakta personal baru/stabil tentang user dari percakapan ini (hobi, rencana, preferensi, kondisi kerja/kuliah, tokoh/game favorit). Jangan simpan sapaan kosong atau emosi sesaat. Balas HANYA JSON array maksimal 3 item: [{"category":"...","key":"...","content":"..."}]. Kalau tidak ada, balas [].

User: ${trimmed}
Laura: ${params.assistantReply.slice(0, 500)}`;

    const res = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: prompt,
      config: {
        temperature: 0.2,
        responseMimeType: "application/json",
      },
    });

    const raw = res.text?.trim();
    if (!raw) return;

    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;

    for (const item of parsed.slice(0, 3) as ExtractedFact[]) {
      if (
        typeof item?.category !== "string" ||
        typeof item?.key !== "string" ||
        typeof item?.content !== "string"
      ) {
        continue;
      }

      const category = item.category.trim().slice(0, 40);
      const key = item.key.trim().slice(0, 60);
      const content = item.content.trim().slice(0, 300);
      if (!category || !key || !content) continue;

      await pool.query(
        `insert into user_memories (category, key, content, updated_at)
         values ($1, $2, $3, now())
         on conflict (category, key)
         do update set content = excluded.content, updated_at = now()`,
        [category, key, content]
      );
    }
  } catch (err) {
    console.error("Memory extraction skipped/failed:", err);
  }
}
