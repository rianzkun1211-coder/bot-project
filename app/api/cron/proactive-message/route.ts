import { ai, GEMINI_MODEL } from "@/lib/ai";
import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import {
  getRelationshipState,
  buildRelationshipContext,
} from "@/lib/relationship";
import { buildLauraPrompt } from "@/lib/prompts/laura";
import { buildTimeContext, getUserMemoryContext } from "@/lib/context";
import {
  decideProactive,
  buildProactiveTriggerLabel,
  PROACTIVE_RULES,
} from "@/lib/proactive";
import { getWibParts, hoursBetween, startOfWibDay } from "@/lib/time";
import { buildSummaryContext, getSessionSummary } from "@/lib/summary";
import { getMostActiveSessionId } from "@/lib/sessions";
import { sendPushToAll } from "@/lib/push";
import { buildPresenceReplyContext, getPresence } from "@/lib/presence";


/**
 * Endpoint pesan proaktif.
 *
 * Yang mengetuk endpoint ini (cron Vercel harian sebagai fallback, plus
 * pinger eksternal tiap jam — lihat docs/PROACTIVE.md) cuma berperan
 * sebagai alarm. Keputusan kirim/tidak ada di lib/proactive.ts.
 *
 * Tambahkan ?dryRun=1 untuk melihat keputusan + alasannya tanpa
 * mengirim pesan dan tanpa memanggil Gemini.
 */
export async function GET(req: Request) {
  const auth = req.headers.get("authorization");
  const expected = process.env.CRON_SECRET
    ? `Bearer ${process.env.CRON_SECRET}`
    : null;

  if (!expected || auth !== expected) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const dryRun = ["1", "true"].includes(
    new URL(req.url).searchParams.get("dryRun") ?? ""
  );

  try {
    const now = new Date();
    const wib = getWibParts(now);

    // Pesan proaktif masuk ke sesi yang terakhir beraktivitas,
    // bukan sesi kosong yang baru dibuat.
    const sessionId = await getMostActiveSessionId();
    if (!sessionId) {
      return NextResponse.json({ skipped: "no_session", dryRun });
    }

    const presence = getPresence(now);

    // Antrean kuliah: kalau kelas sudah selesai dan pesan terakhir
    // user belum terbalas, balas sekarang dari latar + push, tanpa
    // menunggu halaman chat dibuka. dryRun tidak memproses antrean.
    if (!dryRun && presence.status !== "offline_hard") {
      const queuedRes = await pool.query(
        `select id, content, created_at from messages
         where session_id = $1 and role = 'user'
           and created_at < now() - interval '5 minutes'
           and not exists (
             select 1 from messages a
             where a.session_id = $1 and a.role = 'assistant' and a.id > messages.id
           )
         order by id desc limit 1`,
        [sessionId]
      );
      const queued = queuedRes.rows[0];
      if (queued) {
        const relForQueue = await getRelationshipState();
        const [userContext, summary] = await Promise.all([
          getUserMemoryContext(20),
          getSessionSummary(sessionId),
        ]);
        const timeContext = await buildTimeContext(queued.created_at);
        const systemInstruction = buildLauraPrompt({
          extraContext: `${buildRelationshipContext(relForQueue, now)}\n${buildSummaryContext(summary)}${userContext}\n${timeContext}${buildPresenceReplyContext("waited", relForQueue.closeness)}`,
        });
        const historyRes = await pool.query(
          `select role, content from (
             select id, role, content from messages
             where session_id = $1 order by id desc limit 20
           ) sub order by id asc`,
          [sessionId]
        );
        const aiRes = await ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: historyRes.rows.map(
            (m: { role: string; content: string }) => ({
              role: m.role === "assistant" ? "model" : "user",
              parts: [{ text: m.content }],
            })
          ),
          config: { systemInstruction, temperature: 0.9 },
        });
        const text = aiRes.text?.trim();
        if (text) {
          // Cek ulang sebelum insert: halaman chat mungkin sudah
          // membalas antrean yang sama barusan.
          const recheck = await pool.query(
            `select 1 from messages
             where session_id = $1 and role = 'assistant' and id > $2 limit 1`,
            [sessionId, queued.id]
          );
          if (!recheck.rows[0]) {
            await pool.query(
              `insert into messages (session_id, role, content)
               values ($1, 'assistant', $2)`,
              [sessionId, text]
            );
            await sendPushToAll({
              title: "Laura",
              body: text.slice(0, 140),
              url: "/",
            });
            return NextResponse.json({ ok: true, queuedReply: true });
          }
        }
      }
    }

    const [rel, stateRes, countRes] = await Promise.all([
      getRelationshipState(),
      pool.query(
        "select last_proactive_at, proactive_paused_until from relationship_state where id = 'default' limit 1"
      ),
      pool.query(
        `select count(*)::int as total from messages
         where session_id = $1 and is_proactive = true and created_at >= $2`,
        [sessionId, startOfWibDay(now)]
      ),
    ]);

    const lastProactiveAt: Date | null = stateRes.rows[0]?.last_proactive_at
      ? new Date(stateRes.rows[0].last_proactive_at)
      : null;
    const pausedUntil: Date | null = stateRes.rows[0]?.proactive_paused_until
      ? new Date(stateRes.rows[0].proactive_paused_until)
      : null;
    const proactiveCountToday: number = countRes.rows[0]?.total ?? 0;
    const hoursSinceUser = hoursBetween(rel.lastInteractionAt, now);

    const decision = decideProactive({
      hourWib: wib.hour,
      hoursSinceUser,
      lastProactiveAt,
      pausedUntil,
      proactiveCountToday,
      now,
      minuteWib: wib.hour * 60 + wib.minute,
      presenceActivity: presence.activity,
      lastClassEndMinute:
        presence.classBlocks.length > 0
          ? presence.classBlocks[presence.classBlocks.length - 1].endMinute
          : null,
    });

    if (dryRun) {
      return NextResponse.json({
        dryRun: true,
        decision,
        inputs: {
          wib,
          hoursSinceUser: Number(hoursSinceUser.toFixed(2)),
          proactiveCountToday,
          lastProactiveAt,
          pausedUntil,
        },
      });
    }

    if (decision.action === "skip") {
      return NextResponse.json({
        skipped: decision.reason,
        detail: decision.detail,
      });
    }

    // Klaim slot proaktif secara atomik sebelum memanggil Gemini.
    // Kalau dua ping datang bersamaan (mis. cron Vercel + pinger eksternal
    // di jam yang sama), hanya satu yang lolos update ini; yang lain
    // melihat last_proactive_at sudah segar dan berhenti di sini.
    const claimRes = await pool.query(
      `update relationship_state
       set last_proactive_at = now(), updated_at = now()
       where id = 'default'
         and (last_proactive_at is null
              or last_proactive_at <= now() - ($1 || ' hours')::interval)
       returning last_proactive_at`,
      [PROACTIVE_RULES.cooldownHours]
    );
    const claimedAt: Date | null = claimRes.rows[0]?.last_proactive_at
      ? new Date(claimRes.rows[0].last_proactive_at)
      : null;

    if (!claimedAt) {
      return NextResponse.json({
        skipped: "already_claimed",
        detail:
          "Ping lain baru saja mengambil slot proaktif, atau baris relationship_state 'default' tidak ada.",
      });
    }

    // Kalau generate/insert gagal, kembalikan last_proactive_at ke nilai
    // sebelumnya supaya Laura tidak terkunci cooldown 3 jam padahal
    // pesannya tidak pernah terkirim.
    const releaseClaim = async () => {
      try {
        await pool.query(
          `update relationship_state
           set last_proactive_at = $1, updated_at = now()
           where id = 'default' and last_proactive_at = $2`,
          [lastProactiveAt, claimedAt]
        );
      } catch (err) {
        console.error("Failed to release proactive claim:", err);
      }
    };

    try {
      const triggerType = decision.trigger;
      const includeLore =
        triggerType === "medium_idle" || triggerType === "long_idle";
      const [userContext, summary] = await Promise.all([
        getUserMemoryContext(20),
        getSessionSummary(sessionId),
      ]);
      const timeContext = await buildTimeContext(rel.lastInteractionAt);
      const relationshipContext = buildRelationshipContext(rel, now);
      const summaryContext = buildSummaryContext(summary);

      const systemInstruction = buildLauraPrompt({
        includeLore,
        extraContext: `${relationshipContext}\n${summaryContext}${userContext}\n${timeContext}`,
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
        `Konteks: ${buildProactiveTriggerLabel(triggerType, hoursSinceUser, rel.closeness)}`,
        recentTranscript ? `\nCuplikan obrolan terakhir:\n${recentTranscript}` : "",
      ].join("\n");

      const aiRes = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: prompt,
        config: {
          systemInstruction,
          temperature: 0.9,
        },
      });

      const text = aiRes.text?.trim();
      if (!text) {
        await releaseClaim();
        return NextResponse.json({ skipped: "empty_model_output" });
      }

      await pool.query(
        `insert into messages (session_id, role, content, is_proactive)
         values ($1, 'assistant', $2, true)`,
        [sessionId, text]
      );

      // Colek perangkatnya juga; kegagalan push tidak membatalkan pesan.
      await sendPushToAll({
        title: "Laura",
        body: text.slice(0, 140),
        url: "/",
      });

      return NextResponse.json({
        ok: true,
        trigger: triggerType,
        reason: decision.reason,
      });
    } catch (err) {
      await releaseClaim();
      throw err;
    }
  } catch (err) {
    console.error("Proactive cron error:", err);
    return NextResponse.json({ error: "Cron failed" }, { status: 500 });
  }
}
