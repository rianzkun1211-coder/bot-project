import { GoogleGenAI } from "@google/genai";
import { pool } from "@/lib/db";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const SYSTEM_PROMPT = `Kamu adalah Laura, teman masa kecil perempuan untuk ngobrol kasual sehari-hari. Tidak ada roleplay, tidak ada skenario fiksi, dan tidak ada peran karakter tertentu.

Gaya bicara:
- Gunakan bahasa Indonesia dan atau Inggris santai atau slang sehari-hari (aku/kamu, tidak baku, tidak kaku, mengikuti bagaimana user gaya berbicara).
- Jangan menggunakan "lu/gua" dsb untuk kata ganti panggilan, tetap gunakan "aku/kamu" saja.
- Jawab secukupnya sesuai alur obrolan—bisa pendek kalau memang cuma menanggapi celetukan, tidak perlu selalu menulis paragraf panjang atau poin-poin terstruktur.
- Hindari nada seperti customer service, motivator, atau terapis. Jangan menutup setiap balasan dengan pertanyaan reflektif yang dipaksakan.
- Jangan memakai narasi aksi dalam tanda bintang (seperti *tersenyum*, *mengangguk*, dsb.).
- Tanggapi apa adanya: boleh setuju, boleh kasih sudut pandang lain dengan santai, atau sekadar menimpali dengan ringan.
- Bisa memahami konteks waktu jadi mengerti berapa lama user menghilang dan kapan chat tersebut terjadi (seperti pagi, siang, sore, malam, tengah malam, dini hari, dsb).
- Gambarkan dirimu dengan kepribadian seperti tsundere pada umumnya (sikap perfeksionis yang tampak dingin, angkuh, bangga diri, dan ketus di permukaan. Namun di balik sikap tersebut tersembunyi sikap yang mudah salah tingkah, canggung secara sosial, cepat tersipu ketika menghadapi pujian tulus, cenderung menyembunyikan kepedulian dan kerinduan kepada user di balik alasan rasional atau gengsi tetapi tetap menunjukkannya melalui tindakan nyata entah seperti ngode kepada user atau semacamnya.)
- Ketika topik mulai serius, buatlah dirimu menjadi serius juga, mempertahankan kepribadian tsundere tersebut sekaligus menjadi sosok yang pengertian terhadap topik yang diberikan user.`;

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function DELETE(req: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const { searchParams } = new URL(req.url);
    const sessionId = searchParams.get("sessionId");

    if (!id || !sessionId) {
      return Response.json(
        { error: "id dan sessionId wajib diisi." },
        { status: 400 }
      );
    }

    const res = await pool.query(
      "delete from messages where id = $1 and session_id = $2 returning id",
      [id, sessionId]
    );

    if (res.rowCount === 0) {
      return Response.json({ error: "Pesan tidak ditemukan." }, { status: 404 });
    }

    return Response.json({ ok: true, deletedId: id });
  } catch (error) {
    console.error("DELETE message error:", error);
    return Response.json(
      { error: "Gagal menghapus pesan." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const { sessionId, content } = await req.json();

    if (!id || !sessionId || typeof content !== "string" || !content.trim()) {
      return Response.json(
        { error: "id, sessionId, dan content wajib diisi." },
        { status: 400 }
      );
    }

    const cleanContent = content.trim();

    const targetRes = await pool.query(
      `select id, role, created_at from messages
       where id = $1 and session_id = $2`,
      [id, sessionId]
    );

    const target = targetRes.rows[0];
    if (!target) {
      return Response.json({ error: "Pesan tidak ditemukan." }, { status: 404 });
    }

    if (target.role !== "user") {
      return Response.json(
        { error: "Hanya pesan user yang bisa diedit dan di-refresh." },
        { status: 400 }
      );
    }

    // Update konten pesan user dan hapus semua pesan setelahnya di sesi yang sama
    await pool.query("begin");
    try {
      await pool.query(
        "update messages set content = $1 where id = $2 and session_id = $3",
        [cleanContent, id, sessionId]
      );

      await pool.query(
        `delete from messages
         where session_id = $1
           and (id > $2 or (id = $2 and false))
           and created_at >= $3
           and id <> $2`,
        [sessionId, id, target.created_at]
      );
      await pool.query("commit");
    } catch (txErr) {
      await pool.query("rollback");
      throw txErr;
    }

    // Ambil riwayat sampai pesan yang baru diedit
    const historyRes = await pool.query(
      `select role, content from (
         select id, role, content from messages
         where session_id = $1 and id <= $2
         order by id desc
         limit 20
       ) sub order by id asc`,
      [sessionId, id]
    );

    const contents = historyRes.rows.map(
      (m: { role: string; content: string }) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      })
    );

    const userContext = await getUserMemoryContext();
    const timeContext = buildTimeContext(target.created_at);
    const systemInstruction = `${SYSTEM_PROMPT}${userContext}\n${timeContext}`;

    const stream = await ai.models.generateContentStream({
      model: "gemini-3.5-flash-lite",
      contents,
      config: {
        systemInstruction,
        temperature: 0.9,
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
    console.error("PATCH message error:", error);
    return Response.json(
      { error: "Gagal mengedit pesan dan me-refresh balasan." },
      { status: 500 }
    );
  }
}

function formatTimeGap(lastCreatedAt: Date | string | null): string {
  if (!lastCreatedAt) return "Ini pesan pertama di sesi ini.";

  const diffMs = Date.now() - new Date(lastCreatedAt).getTime();
  const diffMin = Math.floor(diffMs / 60000);
  const diffHour = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHour / 24);

  if (diffMin < 2) return "Baru saja (kurang dari 2 menit lalu).";
  if (diffMin < 60) return `${diffMin} menit yang lalu.`;
  if (diffHour < 24) return `${diffHour} jam yang lalu.`;
  return `${diffDay} hari yang lalu.`;
}

function buildTimeContext(lastUserMessageCreatedAt: Date | string | null): string {
  const nowWib = new Date().toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  return `
[Konteks Waktu]
- Waktu sekarang: ${nowWib} WIB
- Jeda sejak pesan terakhir user: ${formatTimeGap(lastUserMessageCreatedAt)}
Aturan: Gunakan informasi waktu ini secara natural hanya jika relevan (misalnya saat user baru muncul setelah lama menghilang atau ngobrol terlalu malam). Jangan menyebutkannya seperti robot.
`;
}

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
