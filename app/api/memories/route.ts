import { NextResponse } from "next/server";
import { pool } from "@/lib/db";

export async function GET() {
  try {
    const result = await pool.query(
      `SELECT category, key, content
       FROM user_memories
       ORDER BY category, key
       LIMIT 30`
    );

    return NextResponse.json({ memories: result.rows });
  } catch (err) {
    console.error("Failed to fetch user memories:", err);
    return NextResponse.json({ memories: [] }, { status: 200 });
  }
}
