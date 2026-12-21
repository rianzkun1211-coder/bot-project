import { pool } from "@/lib/db";
import { NextResponse } from "next/server";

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
      "select id, role, content, created_at from messages where session_id = $1 order by id asc",
      [session.id]
    );

    const messages = messagesRes.rows.map((row) => ({
      id: row.id,
      role: row.role,
      content: row.content,
      createdAt: row.created_at ? new Date(row.created_at).toISOString() : undefined,
    }));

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
