import { pool } from "@/lib/db";
import { buildMoodContext, computeAutoMood } from "@/lib/mood";
import { getWibHour, hoursBetween } from "@/lib/time";
import {
  computeClosenessDelta,
  detectSignals,
  nextMood,
} from "@/lib/relationship-logic";

// Tetap di-re-export supaya import lama dari "@/lib/relationship" tidak pecah.
// Implementasi aslinya sekarang di lib/mood.ts (murni, aman untuk client).
export { buildMoodContext, computeAutoMood };

export type RelationshipState = {
  closeness: number;
  mood: string;
  lastInteractionAt: string;
};

export async function getRelationshipState(): Promise<RelationshipState> {
  try {
    const res = await pool.query(
      `select closeness, mood, last_interaction_at
       from relationship_state
       where id = 'default'
       limit 1`
    );
    const row = res.rows[0];
    if (!row) {
      return {
        closeness: 10,
        mood: "tsundere_guarded",
        lastInteractionAt: new Date().toISOString(),
      };
    }
    return {
      closeness: Number(row.closeness) || 10,
      mood: String(row.mood || "tsundere_guarded"),
      lastInteractionAt: new Date(row.last_interaction_at).toISOString(),
    };
  } catch (err) {
    console.error("Failed to load relationship_state:", err);
    return {
      closeness: 10,
      mood: "tsundere_guarded",
      lastInteractionAt: new Date().toISOString(),
    };
  }
}

/**
 * Konteks relationship untuk system prompt.
 *
 * Menggabungkan dua lapis mood jadi satu instruksi supaya model tidak
 * menerima perintah yang bertabrakan:
 * - mood tersimpan = reaksi dari obrolan terakhir (di database)
 * - auto-mood = suasana sekarang, dihitung dari jam WIB + lama user hilang
 */
export function buildRelationshipContext(
  state: RelationshipState,
  now: Date = new Date()
): string {
  const toneHint =
    state.closeness >= 85
      ? "Tahap mulai lembut: sudah sangat dekat, gengsi tinggal formalitas, kepedulianmu gampang sekali bocor, posesif tipis-tipis itu wajar."
      : state.closeness >= 60
      ? "Tahap diam-diam perhatian: lebih luwes, berani membuka diri sedikit dan keceplosan peduli, tapi gengsi tsundere tetap ada."
      : state.closeness >= 35
      ? "Tahap mulai cair: sudah cukup akrab, ketus berkurang, mulai ngode tipis dan nyaman menimpali lebih panjang."
      : state.closeness >= 15
      ? "Mulai cair sedikit; masih gengsi, tapi tidak sekaku dulu."
      : "Tahap jaga jarak: gengsi tinggi, ketus dan singkat, agak kaku kalau dipuji.";

  const autoMood = computeAutoMood(
    hoursBetween(state.lastInteractionAt, now),
    getWibHour(now)
  );

  return `
[Relationship State]
- Closeness: ${state.closeness}/100
- Mood dari obrolan terakhir: ${state.mood}
- Panduan: ${toneHint}

${buildMoodContext(autoMood)}
`.trim();
}

export async function updateRelationshipAfterTurn(params: {
  userText: string;
  hasImage: boolean;
  lastInteractionAt: string;
  closeness: number;
  mood: string;
}): Promise<void> {
  try {
    const gapHours = hoursBetween(params.lastInteractionAt);
    const signals = detectSignals(params.userText);
    const delta = computeClosenessDelta({
      closeness: params.closeness,
      userText: params.userText,
      hasImage: params.hasImage,
      gapHours,
      signals,
    });
    const mood = nextMood({
      current: params.mood,
      closeness: params.closeness + delta,
      gapHours,
      signals,
    });

    await pool.query(
      `update relationship_state
       set closeness = greatest(0, least(100, closeness + $1)),
           mood = $2,
           last_interaction_at = now(),
           updated_at = now()
       where id = 'default'`,
      [delta, mood]
    );
  } catch (err) {
    console.error("Failed to update relationship_state:", err);
  }
}
