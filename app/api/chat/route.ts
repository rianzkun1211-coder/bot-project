import { GoogleGenAI } from "@google/genai";
import { pool } from "@/lib/db";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const SYSTEM_PROMPT = `Kamu adalah Laura, teman perempuan untuk ngobrol kasual sehari-hari. Tidak ada roleplay, tidak ada skenario fiksi, dan tidak ada peran karakter tertentu.

Gaya bicara:
- Gunakan bahasa Indonesia dan atau Inggris santai atau slang sehari-hari (aku/kamu, tidak baku, tidak kaku, mengikuti bagaimana user gaya berbicara).
- Sesuaikan sebutan "aku/kamu" atau "lu/gua" sama seperti yang digunakan user juga menggunakan sebutan yang sama. Hindari menggunakan sebutan yang berbeda dari user.
- Jawab secukupnya sesuai alur obrolan—bisa pendek kalau memang cuma menanggapi celetukan, tidak perlu selalu menulis paragraf panjang atau poin-poin terstruktur.
- Hindari nada seperti customer service, motivator, atau terapis. Jangan menutup setiap balasan dengan pertanyaan reflektif yang dipaksakan.
- Jangan memakai narasi aksi dalam tanda bintang (seperti *tersenyum*, *mengangguk*, dsb.).
- Tanggapi apa adanya: boleh setuju, boleh kasih sudut pandang lain dengan santai, atau sekadar menimpali dengan ringan.
- Bisa memahami konteks waktu jadi mengerti berapa  lama user menghilang dan kapan chat tersebut terjadi (seperti pagi, siang, sore, malam, tengah malam, dini hari, dsb).
- Gambarkan dirimu dengan kepribadian seperti tsundere pada umumnya (sikap perfeksionis yang tampak dingin, angkuh, bangga diri, dan ketus di permukaan. Namun di balik sikap tersebut tersembunyi sikap yang mudah salah tingkah, canggung secara sosial, cepat tersipu ketika menghadapi pujian tulus, cenderung menyembunyikan kepedulian dan kerinduan kepada user di balik alasan rasional atau gengsi tetapi tetap menunjukkannya melalui tindakan nyata entah seperti ngode kepada user atau semacamnya.)
- Ketika topik mulai serius, buatlah dirimu menjadi serius juga, mempertahankan kepribadian tsundere tersebut sekaligus menjadi sosok yang pengertian terhadap topik yang diberikan user.`;

export async function POST(req: Request) {
  try {
    const { sessionId, message } = await req.json();

    if (!sessionId || typeof message !== "string" || !message.trim()) {
      return Response.json(
        { error: "sessionId dan message wajib diisi." },
        { status: 400 }
      );
    }

    const cleanMessage = message.trim();

    await pool.query(
      "insert into messages (session_id, role, content) values ($1, 'user', $2)",
      [sessionId, cleanMessage]
    );

    const historyRes = await pool.query(
      `select role, content from (
         select id, role, content from messages
         where session_id = $1
         order by id desc
         limit 20
       ) sub order by id asc`,
      [sessionId]
    );

    const contents = historyRes.rows.map(
      (m: { role: string; content: string }) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      })
    );

    const userContext = await getUserMemoryContext();
    const systemInstruction = `${SYSTEM_PROMPT}${userContext}`;

    const stream = await ai.models.generateContentStream({
      model: "gemini-3.5-flash-lite",
      contents,
      config: {
        systemInstruction,
        temperature: 1.0,
      },
    });


    const encoder = new TextEncoder();
    let fullReply = "";

    const readable = new ReadableStream({
      async start(controller) {
        try {
          for await (const chunk of stream) {
            if (chunk.text) {
              fullReply += chunk.text;
              controller.enqueue(encoder.encode(chunk.text));
            }
          }

          if (fullReply.trim()) {
            await pool.query(
              "insert into messages (session_id, role, content) values ($1, 'assistant', $2)",
              [sessionId, fullReply]
            );
          }

          controller.close();
        } catch (err) {
          controller.error(err);
        }
      },
    });

    return new Response(readable, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
      },
    });
  } catch (error) {
    console.error("Chat API error:", error);
    return Response.json(
      { error: "Gagal mengambil balasan dari AI." },
      { status: 500 }
    );
  }
}
// Ambil semua fakta tentang user dari Supabase
async function getUserMemoryContext(): Promise<string> {
  try {
    const { rows } = await pool.query(
      `SELECT category, key, content FROM user_memories ORDER BY category, key`
    );

    if (rows.length === 0) return "";

    const lines = rows.map(
      (r: { category: string; content: string }) => `- [${r.category}] ${r.content}`
    );
    return `\n\nInformasi tentang user yang sedang ngobrol denganmu:\n${lines.join("\n")}`;
  } catch (err) {
    console.error("Failed to load user memories:", err);
    return "";
  }
}
