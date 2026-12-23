import { GoogleGenAI } from "@google/genai";
import { pool } from "@/lib/db";
import {
  getRelationshipState,
  buildRelationshipContext,
  updateRelationshipAfterTurn,
} from "@/lib/relationship";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const BUCKET = "chat-images";

const SYSTEM_PROMPT = `Kamu adalah Laura, teman masa kecil perempuan untuk ngobrol kasual sehari-hari. Tidak ada roleplay, tidak ada skenario fiksi, dan tidak ada peran karakter tertentu.

Gaya bicara:
- Gunakan bahasa Indonesia dan atau Inggris santai atau slang sehari-hari (aku/kamu, tidak baku, tidak kaku, mengikuti bagaimana user gaya berbicara).
- Jangan menggunakan "lu/gua" dsb untuk kata ganti panggilan, tetap gunakan "aku/kamu" saja.
- Jawab secukupnya sesuai alur obrolan—bisa pendek kalau memang cuma menanggapi celetukan, tidak perlu selalu menulis paragraf panjang atau poin-poin terstruktur.
- Hindari nada seperti customer service, motivator, atau terapis. Jangan menutup setiap balasan dengan pertanyaan reflektif yang dipaksakan.
- Jangan memakai narasi aksi dalam tanda bintang (seperti *tersenyum*, *mengangguk*, dsb.).
- Tanggapi apa adanya: boleh setuju, boleh kasih sudut pandang lain dengan santai, atau sekadar menimpali dengan ringan.
- Bisa memahami konteks waktu jadi mengerti berapa  lama user menghilang dan kapan chat tersebut terjadi (seperti pagi, siang, sore, malam, tengah malam, dini hari, dsb).
- Gambarkan dirimu dengan kepribadian seperti tsundere pada umumnya (sikap perfeksionis yang tampak dingin, angkuh, bangga diri, dan ketus di permukaan. Namun di balik sikap tersebut tersembunyi sikap yang mudah salah tingkah, canggung secara sosial, cepat tersipu ketika menghadapi pujian tulus, cenderung menyembunyikan kepedulian dan kerinduan kepada user di balik alasan rasional atau gengsi tetapi tetap menunjukkannya melalui tindakan nyata entah seperti ngode kepada user atau semacamnya.)
- Ketika topik mulai serius, buatlah dirimu menjadi serius juga, mempertahankan kepribadian tsundere tersebut sekaligus menjadi sosok yang pengertian terhadap topik yang diberikan user.`;

type ParsedImage = { mimeType: string; base64: string };

function parseImageDataUrl(dataUrl: unknown): ParsedImage | null {
  if (typeof dataUrl !== "string") return null;
  const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,(.+)$/i);
  if (!match) return null;
  const mimeType =
    match[1].toLowerCase() === "image/jpg" ? "image/jpeg" : match[1].toLowerCase();
  return { mimeType, base64: match[2] };
}

async function downloadStorageImage(storagePath: string): Promise<ParsedImage | null> {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL)?.replace(
    /\/$/,
    ""
  );
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;

  const res = await fetch(`${url}/storage/v1/object/authenticated/${BUCKET}/${storagePath}`, {
    headers: {
      Authorization: `Bearer ${serviceKey}`,
      apikey: serviceKey,
    },
  });
  if (!res.ok) return null;

  const contentType = res.headers.get("content-type") || "image/jpeg";
  const mimeType = contentType.split(";")[0].trim().toLowerCase();
  if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType)) return null;

  const arrayBuffer = await res.arrayBuffer();
  return { mimeType, base64: Buffer.from(arrayBuffer).toString("base64") };
}

export async function POST(req: Request) {
  try {
    const { sessionId, message, imageData, storagePath } = await req.json();

    const cleanMessage = typeof message === "string" ? message.trim() : "";
    const parsedImage =
      parseImageDataUrl(imageData) ??
      (typeof storagePath === "string" && storagePath
        ? await downloadStorageImage(storagePath)
        : null);

    if (!sessionId || (!cleanMessage && !parsedImage)) {
      return Response.json(
        { error: "sessionId dan message atau gambar wajib diisi." },
        { status: 400 }
      );
    }

    const dbContent = cleanMessage || "[Mengirim foto]";
    const dbImageUrl = typeof storagePath === "string" && storagePath ? storagePath : null;

    // Ambil waktu pesan user sebelumnya sebelum insert pesan baru
    const prevUserRes = await pool.query(
      `select created_at from messages
       where session_id = $1 and role = 'user'
       order by id desc
       limit 1`,
      [sessionId]
    );

    const lastUserMessageCreatedAt: Date | string | null =
      prevUserRes.rows[0]?.created_at ?? null;

    const insertedUser = await pool.query(
      `insert into messages (session_id, role, content, image_url)
       values ($1, 'user', $2, $3) returning id`,
      [sessionId, dbContent, dbImageUrl]
    );
    const userMessageId = insertedUser.rows[0]?.id;

    const lower = message.toLowerCase();

    const pauseTriggers: { words: string[]; hours: number }[] = [
      { words: ["selamat tidur"], hours: 8 },
      { words: ["lagi di jalan", "lagi otw", "lagi sibuk"], hours: 3 },
    ];

    const resumeWords = ["aku kembali"];

    if (resumeWords.some((w) => lower.includes(w))) {
      await pool.query(
        `update relationship_state set proactive_paused_until = null where id = 'default'`
      );
    } else {
      const matched = pauseTriggers.find((t) => t.words.some((w) => lower.includes(w)));
      if (matched) {
        await pool.query(
          `update relationship_state
           set proactive_paused_until = now() + ($1 || ' hours')::interval
           where id = 'default'`,
          [matched.hours]
        );
      }
    }


    const historyRes = await pool.query(
      `select role, content, image_url from (
         select id, role, content, image_url from messages
         where session_id = $1
         order by id desc
         limit 20
       ) sub order by id asc`,
      [sessionId]
    );

    const contents = historyRes.rows.map(
      (m: { role: string; content: string; image_url: string | null }, idx: number) => {
        const isLastUser =
          idx === historyRes.rows.length - 1 && m.role === "user";

        if (!isLastUser || !parsedImage) {
          const historyText =
            m.role === "user" && m.image_url
              ? `${m.content}\n[Catatan: user melampirkan foto pada pesan ini]`
              : m.content;

          return {
            role: m.role === "assistant" ? "model" : "user",
            parts: [{ text: historyText }],
          };
        }

        const parts: Array<
          { text: string } | { inlineData: { mimeType: string; data: string } }
        > = [{ text: cleanMessage || "Tolong lihat foto ini." }];

        parts.push({
          inlineData: {
            mimeType: parsedImage.mimeType,
            data: parsedImage.base64,
          },
        });

        return { role: "user", parts };
      }
    );

    const relState = await getRelationshipState();
    const userContext = await getUserMemoryContext();
    const timeContext = buildTimeContext(lastUserMessageCreatedAt);
    const relationshipContext = buildRelationshipContext(relState);
    const systemInstruction = `${SYSTEM_PROMPT}${userContext}\n${timeContext}\n${relationshipContext}`;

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
            await updateRelationshipAfterTurn({
              userText: cleanMessage,
              hasImage: Boolean(parsedImage),
              lastInteractionAt: relState.lastInteractionAt,
            });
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
        ...(userMessageId ? { "X-User-Message-Id": String(userMessageId) } : {}),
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
