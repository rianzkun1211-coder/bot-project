import { pool } from "@/lib/db";
import { NextResponse } from "next/server";
import { signStoragePath } from "@/lib/storage";

export async function GET() {
  try {
    const sessionsRes = await pool.query(
      "select id, title, created_at from sessions order by created_at desc limit 1"
    );

    let session = sessionsRes.rows[0];
    if (!session) {
      const created = await pool.query(
        "insert into sessions (title) values ($1) returning id, title, created_at",
        ["Curhat Bot"]
      );
      session = created.rows[0];
    }

    const messagesRes = await pool.query(
      "select id, role, content, image_url, is_proactive, created_at from messages where session_id = $1 order by id asc",
      [session.id]
    );

    // image_url di database adalah storage path, bukan URL siap pakai.
    // Tukar jadi signed URL supaya foto tetap tampil setelah reload,
    // sama seperti badge "Proaktif" yang butuh is_proactive.
    const messages = await Promise.all(
      messagesRes.rows.map(async (row) => ({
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
      sessionId: session.id,
      messages,
    });
  } catch (error) {
    console.error("Sessions GET error:", error);
    return NextResponse.json(
      { error: "Gagal memuat riwayat dari database." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const sessionId = searchParams.get("sessionId");

    if (!sessionId) {
      return NextResponse.json(
        { error: "sessionId wajib diisi." },
        { status: 400 }
      );
    }

    await pool.query("delete from messages where session_id = $1", [
      sessionId,
    ]);

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Sessions DELETE error:", error);
    return NextResponse.json(
      { error: "Gagal menghapus riwayat di database." },
      { status: 500 }
    );
  }
}
