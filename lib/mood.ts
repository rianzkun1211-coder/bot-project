/**
 * Mood Laura: dua lapis yang sengaja dipisah.
 *
 * 1. Mood tersimpan di database (mis. "tsundere_guarded") adalah reaksi
 *    dari obrolan terakhir, diperbarui tiap user mengirim pesan.
 * 2. Auto-mood di file ini adalah suasana *sekarang*, dihitung dari jam
 *    WIB dan berapa lama user hilang. Ini tidak disimpan ke database,
 *    karena suasana berubah mengikuti waktu walaupun tidak ada chat baru.
 *
 * File ini murni (pure) dan tidak mengimpor database, jadi aman dipakai
 * komponen client untuk menampilkan label mood.
 */

export function computeAutoMood(hoursSinceUser: number, hourWib: number): string {
  if (hourWib >= 0 && hourWib < 5)
    return "agak ngantuk dan heran kenapa kamu masih melek";
  if (hoursSinceUser >= 24)
    return "sedikit jutek dan gengsi karena lama nggak ada kabar";
  if (hoursSinceUser >= 12)
    return "agak penasaran tapi tetap jaga jarak santai";
  if (hourWib >= 21) return "lebih rileks dan sedikit lembut";
  return "netral, santai, tetap sedikit gengsi";
}

export function buildMoodContext(mood: string): string {
  return `[Suasana Hati Saat Ini]\n- Mood Laura sekarang: ${mood}. Biarkan ini memengaruhi nada bicaramu secara tipis saja, jangan disebutkan secara eksplisit.`;
}

const MOOD_LABELS: Record<string, string> = {
  tsundere_guarded: "Jaga jarak",
  tsundere_warming: "Mulai cair",
  tsundere_attentive: "Diam-diam perhatian",
  tsundere_fond: "Mulai lembut",
  tsundere_sulky: "Ngambek tipis",
};

/** Label mood yang enak dibaca manusia, untuk UI (header & inspector). */
export function formatMoodLabel(mood: string): string {
  return MOOD_LABELS[mood] ?? mood;
}
