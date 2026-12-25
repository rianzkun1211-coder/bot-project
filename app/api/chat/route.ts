import { after } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { pool } from "@/lib/db";
import {
  getRelationshipState,
  buildRelationshipContext,
  updateRelationshipAfterTurn,
} from "@/lib/relationship";
import { SYSTEM_PROMPT } from "@/lib/prompts/laura";
import { buildTimeContext, getUserMemoryContext } from "@/lib/context";
import { extractAndSaveUserMemories } from "@/lib/memory-extractor";
import {
  buildSummaryContext,
  getSessionSummary,
  maybeUpdateSessionSummary,
} from "@/lib/summary";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const BUCKET = "chat-images";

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

    const lower = cleanMessage.toLowerCase();

    const pauseTriggers: { words: string[]; hours: number }[] = [
      { words: ["selamat tidur"], hours: 8 },
      { words: ["lagi di jalan", "lagi otw", "lagi sibuk, lagi kelas"], hours: 3 },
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

    const [relState, userContext, sessionSummary] = await Promise.all([
      getRelationshipState(),
      getUserMemoryContext(),
      getSessionSummary(sessionId),
    ]);
    const timeContext = buildTimeContext(lastUserMessageCreatedAt);
    const relationshipContext = buildRelationshipContext(relState);
    const summaryContext = buildSummaryContext(sessionSummary);
    const systemInstruction = `${SYSTEM_PROMPT}${userContext}\n${timeContext}\n${relationshipContext}\n${summaryContext}`;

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

    // Pekerjaan latar (ekstraksi memori + ringkasan sesi) dijalankan lewat
    // after() supaya tidak memperlambat streaming dan tidak gampang
    // terpotong saat response selesai — beda dengan promise "void" lama.
    // after() didaftarkan sekarang, tapi menunggu stream selesai lewat
    // promise ini karena balasan lengkap baru diketahui di akhir stream.
    let resolveReply!: (reply: string) => void;
    const replyDone = new Promise<string>((resolve) => {
      resolveReply = resolve;
    });

    after(async () => {
      const reply = await replyDone;
      if (!reply.trim()) return;
      await Promise.allSettled([
        extractAndSaveUserMemories({
          userText: cleanMessage,
          assistantReply: reply,
        }),
        maybeUpdateSessionSummary(sessionId),
      ]);
    });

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

          resolveReply(fullReply);
          controller.close();
        } catch (err) {
          resolveReply("");
          controller.error(err);
        }
      },
      cancel() {
        // Client memutus stream di tengah jalan: jangan jalankan
        // pekerjaan latar untuk balasan yang tidak pernah tersimpan.
        resolveReply("");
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
