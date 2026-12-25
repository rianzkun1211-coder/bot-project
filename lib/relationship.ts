import { pool } from "@/lib/db";
import { buildMoodContext, computeAutoMood } from "@/lib/mood";
import { getWibHour, hoursBetween } from "@/lib/time";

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
    state.closeness >= 60
      ? "Lebih luwes dan gampang keceplosan peduli, tapi gengsi tsundere tetap ada."
      : state.closeness >= 25
      ? "Sudah cukup akrab; ketus di luar, tapi mulai nyaman menimpali."
      : "Masih jaga jarak dan gengsi tinggi; agak kaku kalau dipuji.";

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
}): Promise<void> {
  try {
    const elapsedHours =
      (Date.now() - new Date(params.lastInteractionAt).getTime()) / 3600000;
    const isLongGap = elapsedHours >= 24;
    const text = params.userText.toLowerCase();

    let delta = 1;
    if (params.hasImage) delta += 1;
    if (text.length > 120) delta += 1;
    if (isLongGap) delta -= 2;

    const nextMood =
      text.includes("capek") || text.includes("sedih") || text.includes("gagal")
        ? "tsundere_attentive"
        : isLongGap
        ? "tsundere_sulky"
        : "tsundere_guarded";

    await pool.query(
      `update relationship_state
       set closeness = greatest(0, least(100, closeness + $1)),
           mood = $2,
           last_interaction_at = now(),
           updated_at = now()
       where id = 'default'`,
      [delta, nextMood]
    );
  } catch (err) {
    console.error("Failed to update relationship_state:", err);
  }
}
