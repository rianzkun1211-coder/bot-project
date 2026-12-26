import { GoogleGenAI } from "@google/genai";
import { pool } from "@/lib/db";
import { SYSTEM_PROMPT_COMPACT as SYSTEM_PROMPT } from "@/lib/prompts/laura"
import { buildTimeContext, getUserMemoryContext } from "@/lib/context";
import { isUuid, MAX_MESSAGE_CHARS } from "@/lib/validation";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function DELETE(req: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const { searchParams } = new URL(req.url);
    const sessionId = searchParams.get("sessionId");

    if (!id || !isUuid(sessionId)) {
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

    if (!id || !isUuid(sessionId) || typeof content !== "string" || !content.trim()) {
      return Response.json(
        { error: "id, sessionId, dan content wajib diisi." },
        { status: 400 }
      );
    }

    if (content.length > MAX_MESSAGE_CHARS) {
      return Response.json(
        { error: `Pesan terlalu panjang (maksimal ${MAX_MESSAGE_CHARS} karakter).` },
        { status: 413 }
      );
    }

    const cleanContent = content.trim();

    // Transaksi harus berjalan di SATU koneksi yang sama. pool.query()
    // berurutan tidak menjamin itu — "begin" bisa mendarat di koneksi A
    // sementara update/delete-nya di koneksi B, jadi transaksinya semu.
    // Ambil client khusus dari pool untuk seluruh rangkaian ini.
    const client = await pool.connect();
    let target: { id: unknown; role: string; created_at: Date | string };
    try {
      await client.query("begin");

      const targetRes = await client.query(
        `select id, role, created_at from messages
         where id = $1 and session_id = $2
         for update`,
        [id, sessionId]
      );

      target = targetRes.rows[0];
      if (!target) {
        await client.query("rollback");
        return Response.json(
          { error: "Pesan tidak ditemukan." },
          { status: 404 }
        );
      }

      if (target.role !== "user") {
        await client.query("rollback");
        return Response.json(
          { error: "Hanya pesan user yang bisa diedit dan di-refresh." },
          { status: 400 }
        );
      }

      // Update konten pesan user dan hapus semua pesan setelahnya
      // di sesi yang sama, atomik dalam satu transaksi.
      await client.query(
        "update messages set content = $1 where id = $2 and session_id = $3",
        [cleanContent, id, sessionId]
      );

      await client.query(
        "delete from messages where session_id = $1 and id > $2",
        [sessionId, id]
      );

      await client.query("commit");
    } catch (txErr) {
      try {
        await client.query("rollback");
      } catch {
        // Transaksi mungkin sudah tidak aktif (mis. commit yang gagal).
      }
      throw txErr;
    } finally {
      client.release();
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
