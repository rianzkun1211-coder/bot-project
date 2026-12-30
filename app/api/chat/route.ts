import { ai, GEMINI_MODEL } from "@/lib/ai";
import { after } from "next/server";
import { pool } from "@/lib/db";
import {
  getRelationshipState,
  buildRelationshipContext,
  updateRelationshipAfterTurn,
} from "@/lib/relationship";
import { SYSTEM_PROMPT } from "@/lib/prompts/laura";
import { buildTimeContext, getUserMemoryContext } from "@/lib/context";
import { extractAndSaveUserMemories } from "@/lib/memory-extractor";
import { downloadStorageImage } from "@/lib/storage";
import { maybeAutoTitleSession } from "@/lib/sessions";
import {
  buildPresenceReplyContext,
  getPresence,
  type PresenceReplyMode,
} from "@/lib/presence";
import { buildWorldContext, parseLocationMarker } from "@/lib/world";
import { getStoredLocation, saveLocation } from "@/lib/world-server";
import { DOUBLE_BUBBLE_CONTEXT } from "@/lib/typing";
import {
  isStoragePathForSession,
  isUuid,
  MAX_IMAGE_DATA_URL_CHARS,
  MAX_MESSAGE_CHARS,
} from "@/lib/validation";
import {
  buildSummaryContext,
  getSessionSummary,
  maybeUpdateSessionSummary,
} from "@/lib/summary";


type ParsedImage = { mimeType: string; base64: string };

function parseImageDataUrl(dataUrl: unknown): ParsedImage | null {
  if (typeof dataUrl !== "string") return null;
  if (dataUrl.length > MAX_IMAGE_DATA_URL_CHARS) return null;
  const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,(.+)$/i);
  if (!match) return null;
  const mimeType =
    match[1].toLowerCase() === "image/jpg" ? "image/jpeg" : match[1].toLowerCase();
  return { mimeType, base64: match[2] };
}

export async function POST(req: Request) {
  try {
    const { sessionId, message, imageData, storagePath, retry, retryMessageId, forceReply } =
      await req.json();

    if (!isUuid(sessionId)) {
      return Response.json(
        { error: "sessionId tidak valid." },
        { status: 400 }
      );
    }

    if (typeof message === "string" && message.length > MAX_MESSAGE_CHARS) {
      return Response.json(
        { error: `Pesan terlalu panjang (maksimal ${MAX_MESSAGE_CHARS} karakter).` },
        { status: 413 }
      );
    }

    if (
      typeof imageData === "string" &&
      imageData.length > MAX_IMAGE_DATA_URL_CHARS
    ) {
      return Response.json(
        { error: "Gambar terlalu besar." },
        { status: 413 }
      );
    }

    // storagePath dari client hanya boleh menunjuk folder sesi ini
    // sendiri; selain itu tolak, jangan diam-diam diunduh.
    if (
      storagePath !== undefined &&
      storagePath !== null &&
      storagePath !== "" &&
      !isStoragePathForSession(storagePath, sessionId)
    ) {
      return Response.json(
        { error: "storagePath tidak valid untuk sesi ini." },
        { status: 400 }
      );
    }

    let cleanMessage = typeof message === "string" ? message.trim() : "";
    let parsedImage =
      parseImageDataUrl(imageData) ??
      (typeof storagePath === "string" && storagePath
        ? await downloadStorageImage(storagePath)
        : null);

    // Retry balasan yang gagal: kalau pesan user-nya sudah tersimpan,
    // pakai ulang baris itu — jangan insert duplikat. Isi pesan dan
    // fotonya diambil dari database/storage, bukan dari kiriman client
    // (imageUrl di client bisa berupa signed URL yang tidak bisa
    // di-parse sebagai data URL).
    const isRetry =
      retry === true &&
      (typeof retryMessageId === "string" || typeof retryMessageId === "number") &&
      String(retryMessageId).length > 0;

    let existingRetry: {
      id: unknown;
      content: string;
      image_url: string | null;
      created_at: string | Date | null;
    } | null = null;

    if (isRetry) {
      const existingRes = await pool.query(
        `select id, content, image_url, created_at from messages
         where id = $1 and session_id = $2 and role = 'user'
         limit 1`,
        [retryMessageId, sessionId]
      );
      existingRetry = existingRes.rows[0] ?? null;
      if (!existingRetry) {
        return Response.json(
          { error: "Pesan yang mau di-retry tidak ditemukan." },
          { status: 404 }
        );
      }
      cleanMessage =
        existingRetry.content === "[Mengirim foto]" ? "" : existingRetry.content;
      if (existingRetry.image_url) {
        parsedImage =
          (await downloadStorageImage(existingRetry.image_url)) ?? parsedImage;
      }
    }

    if (!existingRetry && !cleanMessage && !parsedImage) {
      return Response.json(
        { error: "sessionId dan message atau gambar wajib diisi." },
        { status: 400 }
      );
    }

    const dbContent = cleanMessage || "[Mengirim foto]";
    const dbImageUrl = typeof storagePath === "string" && storagePath ? storagePath : null;

    // Ambil waktu pesan user sebelumnya (sebelum pesan ini) untuk
    // konteks jeda waktu. Pada retry, "sebelumnya" berarti sebelum
    // pesan yang di-retry, bukan pesan itu sendiri.
    const prevUserRes = existingRetry
      ? await pool.query(
          `select created_at from messages
           where session_id = $1 and role = 'user' and id < $2
           order by id desc
           limit 1`,
          [sessionId, existingRetry.id]
        )
      : await pool.query(
          `select created_at from messages
           where session_id = $1 and role = 'user'
           order by id desc
           limit 1`,
          [sessionId]
        );

    const lastUserMessageCreatedAt: Date | string | null =
      prevUserRes.rows[0]?.created_at ?? null;

    let userMessageId: unknown;
    if (existingRetry) {
      userMessageId = existingRetry.id;
    } else {
      const insertedUser = await pool.query(
        `insert into messages (session_id, role, content, image_url)
         values ($1, 'user', $2, $3) returning id`,
        [sessionId, dbContent, dbImageUrl]
      );
      userMessageId = insertedUser.rows[0]?.id;
      // Sesi baru berjudul bawaan: ganti dengan potongan pesan pertama.
      if (cleanMessage) {
        await maybeAutoTitleSession(sessionId, cleanMessage);
      }
    }

    // Kehadiran: saat kuliah pesan mengantre, kecuali user memaksa
    // balas sekarang atau ini retry dari antrean itu sendiri.
    const presence = getPresence();
    const isForcedReply = forceReply === true;
    if (
      presence.status === "offline_hard" &&
      !existingRetry &&
      !isForcedReply
    ) {
      return Response.json(
        {
          queued: true,
          userMessageId: userMessageId ? String(userMessageId) : null,
          presence,
        },
        { status: 202 }
      );
    }

    // Pada retry, trigger pause tidak diterapkan ulang: pesan aslinya
    // sudah pernah memicunya, dan retry bukan pesan baru dari user.
    const lower = existingRetry ? "" : cleanMessage.toLowerCase();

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


    const historyRes = existingRetry
      ? await pool.query(
          `select role, content, image_url from (
             select id, role, content, image_url from messages
             where session_id = $1 and id <= $2
             order by id desc
             limit 20
           ) sub order by id asc`,
          [sessionId, existingRetry.id]
        )
      : await pool.query(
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

    const [relState, userContext, sessionSummary, storedWorld] =
      await Promise.all([
        getRelationshipState(),
        getUserMemoryContext(),
        getSessionSummary(sessionId),
        getStoredLocation().catch(() => ({ location: null, updatedAt: null })),
      ]);
    // Pesan user barusan sudah tersimpan di atas, jadi penilaian pola
    // muncul kesiangan bisa melihatnya sebagai kemunculan hari ini,
    // dan hitungan pesan sejak tengah malam untuk pamit tidur
    // termasuk pesan ini.
    const timeContext = await buildTimeContext(lastUserMessageCreatedAt, {
      includeLateAppearance: true,
      includeGoodnight: true,
    });
    const relationshipContext = buildRelationshipContext(relState);
    const summaryContext = buildSummaryContext(sessionSummary);
    const retryAgeMinutes = existingRetry?.created_at
      ? (Date.now() - new Date(existingRetry.created_at).getTime()) / 60_000
      : 0;
    const replyMode: PresenceReplyMode | null =
      presence.status === "offline_hard"
        ? "forced"
        : presence.activity === "belajar"
          ? "study"
          : existingRetry && retryAgeMinutes >= 10
            ? "waited"
            : null;
    const presenceContext = replyMode
      ? buildPresenceReplyContext(replyMode, relState.closeness)
      : "";
    const worldContext = buildWorldContext(
      storedWorld.location,
      storedWorld.updatedAt
    );
    const systemInstruction = `${SYSTEM_PROMPT}${userContext}\n${timeContext}\n${relationshipContext}\n${summaryContext}${presenceContext}${worldContext}${DOUBLE_BUBBLE_CONTEXT}`;

    const stream = await ai.models.generateContentStream({
      model: GEMINI_MODEL,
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
          // Tahan ekor stream supaya penanda lokasi tersembunyi tidak
          // sempat tampil ke user sebelum bisa dibuang.
          let held = "";
          for await (const chunk of stream) {
            if (chunk.text) {
              fullReply += chunk.text;
              held += chunk.text;
              if (held.length > 80) {
                const flush = held.slice(0, held.length - 80);
                held = held.slice(held.length - 80);
                controller.enqueue(encoder.encode(flush));
              }
            }
          }
          const { cleanText, location } = parseLocationMarker(fullReply);
          const heldClean = parseLocationMarker(held).cleanText;
          if (heldClean) controller.enqueue(encoder.encode(heldClean));
          fullReply = cleanText;
          if (location) {
            await saveLocation(location).catch(() => undefined);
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
              closeness: relState.closeness,
              mood: relState.mood,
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
