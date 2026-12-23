import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { pool } from "@/lib/db";
import {
  getRelationshipState,
  buildRelationshipContext,
} from "@/lib/relationship";
import { buildLauraPrompt } from "@/lib/prompts/laura";
import { buildTimeContext, getUserMemoryContext } from "@/lib/context";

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

    const roundedHours = Math.floor(hoursSinceUser);

    let triggerType: "morning" | "short_idle" | "medium_idle" | "long_idle";
    let triggerLabel: string;

    if (isIdlePing && hoursSinceUser >= 24) {
      triggerType = "long_idle";
      triggerLabel = `User sudah menghilang sekitar ${roundedHours} jam (lebih dari sehari). Kirim celetukan tsundere yang agak nyindir atau ngomel kecil karena lama nggak ada kabar, tapi tetap tersirat khawatir/peduli dan gengsi mengakuinya.`;
    } else if (isMorningWindow && hoursSinceUser < 12) {
      triggerType = "morning";
      triggerLabel =
        "Sapaan pagi singkat ala tsundere. Nggak usah lebay atau terlalu manis—cukup nyapa, nanya udah bangun/siap beraktivitas belum, tetap ada sedikit gengsi tapi peduli.";
    } else if (hoursSinceUser >= 6) {
      triggerType = "medium_idle";
      triggerLabel = `Sudah sekitar ${roundedHours} jam nggak ngobrol. Kirim pesan singkat yang kesannya sekadar ngecek atau iseng nyapa, padahal sebenarnya agak kangen/nyariin.`;
    } else {
      triggerType = "short_idle";
      triggerLabel = `Baru sekitar ${roundedHours} jam nggak ada chat (bukan menghilang lama, JANGAN ngomel kayak ditinggal seharian). Kirim celetukan santai/gabut aja, misalnya nanya lagi ngapain atau komen singkat.`;
    }

    const includeLore =
      triggerType === "medium_idle" || triggerType === "long_idle";
    const userContext = await getUserMemoryContext(20);
    const timeContext = buildTimeContext(rel.lastInteractionAt);
    const relationshipContext = buildRelationshipContext(rel);

    const systemInstruction = buildLauraPrompt({
      includeLore,
      extraContext: `${relationshipContext}${userContext}\n${timeContext}`,
    });

    const recentRes = await pool.query(
      `select role, content from (
         select id, role, content from messages
         where session_id = $1
         order by id desc
         limit 6
       ) sub order by id asc`,
      [sessionId]
    );

    const recentTranscript = recentRes.rows
      .map(
        (m: { role: string; content: string }) =>
          `${m.role === "user" ? "User" : "Laura"}: ${m.content.slice(0, 180)}`
      )
      .join("\n");

    const prompt = [
      "Kirim 1 pesan chat pembuka yang natural dan singkat (1-2 kalimat saja, maksimal 3 kalimat kalau perlu).",
      "Jika jam saat ini sudah malam (20:00-22:59 WIB), sesuaikan nada biar lebih santai/mengantuk.",
      "Jika relevan, selipkan follow-up tipis dari obrolan terakhir di bawah (jangan dipaksakan kalau cuma sapaan).",
      `Konteks: ${triggerLabel}`,
      recentTranscript ? `\nCuplikan obrolan terakhir:\n${recentTranscript}` : "",
    ].join("\n");

    const aiRes = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: prompt,
      config: {
        systemInstruction,
        temperature: 0.9,
      },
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
       where id = 'default'`
    );

    return NextResponse.json({ ok: true, trigger: triggerType });
  } catch (err) {
    console.error("Proactive cron error:", err);
    return NextResponse.json({ error: "Cron failed" }, { status: 500 });
  }
}
