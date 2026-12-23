import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { pool } from "@/lib/db";
import {
  getRelationshipState,
  buildRelationshipContext,
} from "@/lib/relationship";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

function getWibParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return {
    dateKey: `${map.year}-${map.month}-${map.day}`,
    hour: Number(map.hour),
    minute: Number(map.minute),
  };
}

export async function GET(req: Request) {
  const auth = req.headers.get("authorization");
  const expected = process.env.CRON_SECRET
    ? `Bearer ${process.env.CRON_SECRET}`
    : null;

  if (!expected || auth !== expected) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const wib = getWibParts();
    // Hindari jam tidur (23:00 - 05:59 WIB)
    if (wib.hour < 6 || wib.hour >= 23) {
      return NextResponse.json({ skipped: "quiet_hours", wib });
    }

    const sessionRes = await pool.query(
      "select id from sessions order by created_at desc limit 1"
    );
    const sessionId = sessionRes.rows[0]?.id;
    if (!sessionId) {
      return NextResponse.json({ skipped: "no_session" });
    }

    const rel = await getRelationshipState();
    const stateRes = await pool.query(
      "select last_proactive_at, proactive_paused_until from relationship_state where id = 'default' limit 1"
    );
    const lastProactiveAt = stateRes.rows[0]?.last_proactive_at
      ? new Date(stateRes.rows[0].last_proactive_at)
      : null;
    const pausedUntil = stateRes.rows[0]?.proactive_paused_until
      ? new Date(stateRes.rows[0].proactive_paused_until)
      : null;

    // Hormati trigger-word "sibuk / jangan ganggu" dari user
    if (pausedUntil && Date.now() < pausedUntil.getTime()) {
      return NextResponse.json({ skipped: "paused_by_user", pausedUntil });
    }

    // Cooldown normal 2 jam antar auto-message
    if (lastProactiveAt && Date.now() - lastProactiveAt.getTime() < 2 * 3600e3) {
      return NextResponse.json({ skipped: "cooldown" });
    }

    // Cooldown minimal 18 jam antar auto-message
    if (lastProactiveAt && Date.now() - lastProactiveAt.getTime() < 18 * 3600e3) {
      return NextResponse.json({ skipped: "cooldown" });
    }

    const hoursSinceUser =
      (Date.now() - new Date(rel.lastInteractionAt).getTime()) / 3600e3;
    const isMorningWindow = wib.hour >= 6 && wib.hour <= 9;
    const isIdlePing = hoursSinceUser >= 24;

    if (!isMorningWindow && !isIdlePing) {
      return NextResponse.json({ skipped: "condition_not_met", hoursSinceUser });
    }

    const triggerType = isIdlePing ? "idle" : "morning";

    const triggerLabel =
      triggerType === "idle"
        ? `Celetukan singkat karena user sudah menghilang sekitar ${Math.floor(hoursSinceUser)} jam.`
        : "Sapaan pagi singkat ala tsundere (nggak usah lebay, tetap gengsi tapi peduli).";

    const memRes = await pool.query(
      "select category, content from user_memories order by category, key"
    );
    const memText =
      memRes.rows.length > 0
        ? `\nFakta user:\n${memRes.rows
            .map((r: { category: string; content: string }) => `- [${r.category}] ${r.content}`)
            .join("\n")}`
        : "";

    const prompt = `Kamu Laura (teman perempuan tsundere, pakai aku/kamu, tanpa narasi *aksi*). Kirim 1 pesan pembuka singkat (1-3 kalimat) untuk chat.
Konteks: ${triggerLabel}
${buildRelationshipContext(rel)}${memText}`;

    const aiRes = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: prompt,
      config: { temperature: 0.9 },
    });

    const text = aiRes.text?.trim();
    if (!text) {
      return NextResponse.json({ skipped: "empty_model_output" });
    }

    await pool.query(
      `insert into messages (session_id, role, content, is_proactive)
       values ($1, 'assistant', $2, true)`,
      [sessionId, text]
    );

    await pool.query(
      `update relationship_state
       set last_proactive_at = now(), updated_at = now()
       where id = 'default'`,
    );

    return NextResponse.json({ ok: true, trigger: triggerType });
  } catch (err) {
    console.error("Proactive cron error:", err);
    return NextResponse.json({ error: "Cron failed" }, { status: 500 });
  }
}
