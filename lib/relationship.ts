import { pool } from "@/lib/db";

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

export function buildRelationshipContext(state: RelationshipState): string {
  const toneHint =
    state.closeness >= 60
      ? "Lebih luwes dan gampang keceplosan peduli, tapi gengsi tsundere tetap ada."
      : state.closeness >= 25
      ? "Sudah cukup akrab; ketus di luar, tapi mulai nyaman menimpali."
      : "Masih jaga jarak dan gengsi tinggi; agak kaku kalau dipuji.";

  return `
[Relationship State]
- Closeness: ${state.closeness}/100
- Mood: ${state.mood}
- Panduan: ${toneHint}
`;
}

export function computeAutoMood(hoursSinceUser: number, hourWib: number): string {
  if (hourWib >= 0 && hourWib < 5) return "agak ngantuk dan heran kenapa kamu masih melek";
  if (hoursSinceUser >= 24) return "sedikit jutek dan gengsi karena lama nggak ada kabar";
  if (hoursSinceUser >= 12) return "agak penasaran tapi tetap jaga jarak santai";
  if (hourWib >= 21) return "lebih rileks dan sedikit lembut";
  return "netral, santai, tetap sedikit gengsi";
}

export function buildMoodContext(mood: string): string {
  return `[Suasana Hati Saat Ini]\n- Mood Laura sekarang: ${mood}. Biarkan ini memengaruhi nada bicaramu secara tipis saja, jangan disebutkan secara eksplisit.`;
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
