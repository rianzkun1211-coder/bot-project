import { pool } from "@/lib/db";
import { NextResponse } from "next/server";
import { signStoragePath } from "@/lib/storage";
import {
  createSession,
  getMostActiveSessionId,
  listSessions,
  sessionExists,
} from "@/lib/sessions";
import { isUuid } from "@/lib/validation";

/**
 * GET /api/sessions                -> sesi paling baru beraktivitas + daftar sesi
 * GET /api/sessions?sessionId=<id> -> sesi itu + daftar sesi
 *   &limit=100&beforeId=<id>       -> halaman riwayat sebelum id itu
 *   &q=<kata>                      -> cari pesan di sesi itu (server-side)
 * POST /api/sessions               -> buat sesi baru
 * DELETE /api/sessions?sessionId=<id>            -> kosongkan isi sesi (reset)
 * DELETE /api/sessions?sessionId=<id>&mode=session -> hapus sesi sekalian
 */
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const requestedId = searchParams.get("sessionId");

    let sessionId: string | null = null;
    if (requestedId) {
      if (!isUuid(requestedId)) {
        return NextResponse.json(
          { error: "sessionId tidak valid." },
          { status: 400 }
        );
      }
      if (!(await sessionExists(requestedId))) {
        return NextResponse.json(
          { error: "Sesi tidak ditemukan." },
          { status: 404 }
        );
      }
      sessionId = requestedId;
    } else {
      sessionId = await getMostActiveSessionId();
      if (!sessionId) {
        sessionId = await createSession("Curhat Bot");
      }
    }

    // Pagination riwayat: ambil halaman terakhir saja (default 100),
    // bukan seluruh isi sesi. beforeId untuk memuat yang lebih lama,
    // q untuk pencarian server-side supaya tetap menjangkau riwayat
    // yang belum termuat di client.
    const limitParam = Number(searchParams.get("limit"));
    const limit =
      Number.isFinite(limitParam) && limitParam > 0
        ? Math.min(Math.floor(limitParam), 200)
        : 100;
    const beforeId = searchParams.get("beforeId");
    const query = searchParams.get("q")?.trim();

    const messagesQuery = query
      ? pool.query(
          `select id, role, content, image_url, is_proactive, created_at
           from messages
           where session_id = $1 and content ilike $2 escape '\\'
           order by id desc
           limit $3`,
          [sessionId, `%${query.replace(/[%_\\]/g, "\\$&")}%`, limit + 1]
        )
      : beforeId && /^\d+$/.test(beforeId)
        ? pool.query(
            `select id, role, content, image_url, is_proactive, created_at
             from messages
             where session_id = $1 and id < $2
             order by id desc
             limit $3`,
            [sessionId, beforeId, limit + 1]
          )
        : pool.query(
            `select id, role, content, image_url, is_proactive, created_at
             from messages
             where session_id = $1
             order by id desc
             limit $2`,
            [sessionId, limit + 1]
          );

    const [messagesRes, sessions] = await Promise.all([
      messagesQuery,
      listSessions(),
    ]);

    const hasMore = messagesRes.rows.length > limit;
    const pageRows = messagesRes.rows.slice(0, limit).reverse();

    // image_url di database adalah storage path, bukan URL siap pakai.
    // Tukar jadi signed URL supaya foto tetap tampil setelah reload,
    // sama seperti badge "Proaktif" yang butuh is_proactive.
    const messages = await Promise.all(
      pageRows.map(async (row) => ({
        id: row.id,
        role: row.role,
        content: row.content,
        imageUrl: row.image_url
          ? row.image_url.startsWith("http") || row.image_url.startsWith("data:")
            ? row.image_url
            : ((await signStoragePath(row.image_url)) ?? undefined)
          : undefined,
        isProactive: Boolean(row.is_proactive),
        createdAt: row.created_at
          ? new Date(row.created_at).toISOString()
          : undefined,
      }))
    );

    return NextResponse.json({
      sessionId,
      messages,
      sessions,
      hasMore,
      oldestId: messages[0]?.id ?? null,
    });
  } catch (error) {
    console.error("Sessions GET error:", error);
    return NextResponse.json(
      { error: "Gagal memuat riwayat dari database." },
      { status: 500 }
    );
  }
}

export async function POST() {
  try {
    const sessionId = await createSession();
    const sessions = await listSessions();
    return NextResponse.json({ sessionId, messages: [], sessions });
  } catch (error) {
    console.error("Sessions POST error:", error);
    return NextResponse.json(
      { error: "Gagal membuat sesi baru." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const sessionId = searchParams.get("sessionId");
    const mode = searchParams.get("mode");

    if (!isUuid(sessionId)) {
      return NextResponse.json(
        { error: "sessionId wajib diisi." },
        { status: 400 }
      );
    }

    if (mode === "session") {
      // Pesan ikut terhapus lewat foreign key cascade; hapus eksplisit
      // juga supaya tetap benar kalau skema live tidak punya cascade.
      await pool.query("delete from messages where session_id = $1", [
        sessionId,
      ]);
      await pool.query("delete from sessions where id = $1", [sessionId]);
    } else {
      await pool.query("delete from messages where session_id = $1", [
        sessionId,
      ]);
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Sessions DELETE error:", error);
    return NextResponse.json(
      { error: "Gagal menghapus riwayat di database." },
      { status: 500 }
    );
  }
}
