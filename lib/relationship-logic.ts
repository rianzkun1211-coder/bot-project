/**
 * Logika relationship murni: closeness dan mood.
 *
 * Masalah versi lama:
 * - Closeness naik 1-3 poin TIAP pesan, jadi mentok 100 dalam
 *   sekitar 30-45 pesan.
 * - Mood tersimpan cuma guarded/attentive/sulky dan selalu reset ke
 *   guarded kecuali ada kata sedih atau hilang 24 jam, jadi mood
 *   praktis tidak pernah "naik".
 *
 * Versi ini:
 * - Closeness naik secara probabilistik dari poin kecil yang
 *   melambat di tier tinggi; 100 adalah pencapaian berbulan-bulan.
 * - Mood punya spektrum guarded -> warming -> attentive -> fond
 *   (plus sulky sebagai cabang), bergerak selangkah demi selangkah
 *   dengan inersia, dan closeness menjadi gerbang seberapa lembut
 *   Laura bisa jadi.
 */

export type Mood =
  | "tsundere_guarded"
  | "tsundere_warming"
  | "tsundere_attentive"
  | "tsundere_fond"
  | "tsundere_sulky";

const MOOD_ORDER: Mood[] = [
  "tsundere_guarded",
  "tsundere_warming",
  "tsundere_attentive",
  "tsundere_fond",
];

/** Closeness minimum untuk mencapai tiap tingkat mood. */
const MOOD_GATES: Record<Mood, number> = {
  tsundere_guarded: 0,
  tsundere_warming: 15,
  tsundere_attentive: 0, // perhatian karena user sedih tidak digerbang
  tsundere_fond: 65,
  tsundere_sulky: 0,
};

export type TurnSignals = {
  sad: boolean;
  positive: number;
  strongPositive: boolean;
  rude: boolean;
  personal: boolean;
};

const SAD_WORDS = [
  "capek", "sedih", "gagal", "nangis", "menangis", "sakit", "stres",
  "stress", "cemas", "takut", "kecewa", "patah hati", "sendirian",
  "kesepian", "nyerah", "menyerah", "burnout", "overthinking",
];
const POSITIVE_WORDS = [
  "makasih", "terima kasih", "senang", "seru", "lucu", "gemas",
  "kangen", "sayang", "cinta", "hebat", "keren", "bangga", "nyaman",
  "bahagia", "semangat", "wkwk", "haha", "hehe",
];
const STRONG_POSITIVE_WORDS = ["kangen", "sayang", "cinta", "terima kasih banyak", "makasih banyak"];
const RUDE_WORDS = ["bodoh", "tolol", "diam", "berisik", "nyebelin", "benci kamu", "pergi sana"];
const PERSONAL_WORDS = [
  "aku merasa", "aku takut", "aku pengen", "aku ingin", "mimpiku",
  "keluargaku", "ibuku", "ayahku", "dulu aku", "rahasia",
];

export function detectSignals(userText: string): TurnSignals {
  const text = userText.toLowerCase();
  const count = (words: string[]) =>
    words.reduce((n, w) => (text.includes(w) ? n + 1 : n), 0);
  return {
    sad: count(SAD_WORDS) > 0,
    positive: count(POSITIVE_WORDS),
    strongPositive: count(STRONG_POSITIVE_WORDS) > 0,
    rude: count(RUDE_WORDS) > 0,
    personal: count(PERSONAL_WORDS) > 0,
  };
}

/**
 * Poin closeness mentah untuk satu giliran, sebelum pengali tier.
 * Pesan biasa memberi poin kecil; curhat panjang, foto, dan
 * keterbukaan personal memberi lebih.
 */
export function closenessPoints(params: {
  userText: string;
  hasImage: boolean;
  signals: TurnSignals;
}): number {
  const len = params.userText.trim().length;
  let points = 0.16;
  if (len > 120) points += 0.16;
  else if (len > 50) points += 0.07;
  if (params.hasImage) points += 0.12;
  if (params.signals.personal) points += 0.14;
  if (params.signals.sad) points += 0.1; // berani cerita saat rapuh = percaya
  if (params.signals.strongPositive) points += 0.08;
  return points;
}

/** Semakin dekat, semakin susah makin dekat. */
export function tierMultiplier(closeness: number): number {
  if (closeness < 25) return 1;
  if (closeness < 50) return 0.65;
  if (closeness < 75) return 0.4;
  if (closeness < 90) return 0.22;
  return 0.1;
}

/**
 * Delta closeness integer untuk disimpan. Bagian pecahannya
 * diwujudkan sebagai peluang naik 1, jadi kenaikan terasa organik
 * dan tidak bisa di-farming dengan spam pesan pendek.
 * Hilang lama mengurangi sedikit, sekali saat kembali.
 */
export function computeClosenessDelta(params: {
  closeness: number;
  userText: string;
  hasImage: boolean;
  gapHours: number;
  signals?: TurnSignals;
  random?: () => number;
}): number {
  const signals = params.signals ?? detectSignals(params.userText);
  const points =
    closenessPoints({ ...params, signals }) *
    tierMultiplier(params.closeness);
  const whole = Math.floor(points);
  const fraction = points - whole;
  const random = params.random ?? Math.random;
  let delta = whole + (random() < fraction ? 1 : 0);

  if (params.gapHours >= 24 * 7) delta -= 3;
  else if (params.gapHours >= 72) delta -= 1;

  return delta;
}

/**
 * Mood berikutnya. Bergerak maksimal selangkah naik per giliran,
 * tidak reset karena pesan netral, dan turun hanya karena hilang
 * lama atau diperlakukan kasar.
 */
export function nextMood(params: {
  current: string;
  closeness: number;
  gapHours: number;
  signals: TurnSignals;
}): Mood {
  const { closeness, gapHours, signals } = params;
  const current = (MOOD_ORDER.includes(params.current as Mood) ||
  params.current === "tsundere_sulky"
    ? params.current
    : "tsundere_guarded") as Mood;

  if (signals.rude) return "tsundere_sulky";

  if (gapHours >= 48) {
    // Hilang dua hari lebih: ngambek, kecuali sudah sangat dekat —
    // yang ada malah khawatir.
    return closeness >= 65 ? "tsundere_attentive" : "tsundere_sulky";
  }
  if (gapHours >= 24 && current !== "tsundere_fond") {
    return "tsundere_sulky";
  }

  if (signals.sad) {
    return closeness >= MOOD_GATES.tsundere_fond &&
      (current === "tsundere_attentive" || current === "tsundere_fond")
      ? "tsundere_fond"
      : "tsundere_attentive";
  }

  const warmSignal = signals.strongPositive || signals.positive >= 2;
  if (warmSignal) {
    const idx =
      current === "tsundere_sulky" ? 0 : MOOD_ORDER.indexOf(current);
    const candidate = MOOD_ORDER[Math.min(idx + 1, MOOD_ORDER.length - 1)];
    if (closeness >= MOOD_GATES[candidate]) return candidate;
    return current === "tsundere_sulky" ? "tsundere_guarded" : current;
  }

  // Pesan netral: inersia. Sulky melunak jadi guarded; warming yang
  // ditinggal setengah hari kembali jaga jarak; sisanya bertahan.
  if (current === "tsundere_sulky") return "tsundere_guarded";
  if (current === "tsundere_warming" && gapHours >= 12) {
    return "tsundere_guarded";
  }
  return current;
}
