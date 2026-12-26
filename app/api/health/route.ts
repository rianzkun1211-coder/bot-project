import { NextResponse } from "next/server";
import { pool } from "@/lib/db";

/**
 * Cek kesehatan app + database. Terlindung auth cookie oleh proxy,
 * jadi hanya bisa dibuka setelah login.
 */
export async function GET() {
  const startedAt = Date.now();
  try {
    await pool.query("select 1");
    return NextResponse.json({
      ok: true,
      db: "up",
      dbLatencyMs: Date.now() - startedAt,
    });
  } catch (error) {
    console.error("Health check DB error:", error);
    return NextResponse.json(
      { ok: false, db: "down", dbLatencyMs: Date.now() - startedAt },
      { status: 503 }
    );
  }
}
