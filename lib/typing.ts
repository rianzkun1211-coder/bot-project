/**
 * Ritme mengetik Laura: jeda berpikir singkat sebelum membalas, dan
 * sesekali balasan pendek terpecah jadi dua bubble seperti orang
 * chat beneran. Topik serius tetap satu bubble utuh.
 */

function hashContent(content: string): number {
  let hash = 0;
  for (let i = 0; i < content.length; i++) {
    hash = (hash * 31 + content.charCodeAt(i)) >>> 0;
  }
  return hash;
}

/**
 * Typo langka yang dikoreksi sendiri, seperti orang chat beneran.
 * Deterministik dari isi pesan supaya tidak berubah tiap render,
 * kira-kira 1 dari 25 balasan pendek. Laura perfeksionis, jadi
 * koreksinya selalu menyusul sebagai bubble "*kata".
 */
export function maybeTypoBubbles(parts: string[]): string[] {
  const joined = parts.join("\n\n");
  if (joined.length > 280 || hashContent(joined) % 25 !== 0) return parts;
  const words = joined.match(/[A-Za-z]{5,}/g);
  if (!words || words.length === 0) return parts;
  const word = words[hashContent(joined) % words.length];
  const at = 1 + (hashContent(word) % (word.length - 2));
  const typo =
    word.slice(0, at) + word[at + 1] + word[at] + word.slice(at + 2);
  if (typo === word) return parts;
  const replaced = joined.replace(word, typo);
  return [...replaced.split(/\n{2,}/), `*${word.toLowerCase()}`];
}

export function splitBubbles(content: string): string[] {
  const parts = content
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean);
  return maybeTypoBubbles(parts.length > 0 ? parts : [content]);
}

/** Jeda sebelum balasan mulai tampil, milidetik. */
export function typingDelayMs(
  activity: "kuliah" | "belajar" | "bebas" | "tidur" | undefined,
  random: () => number = Math.random
): number {
  // Diganggu di kelas atau lagi belajar: dia tidak langsung
  // membalas, ada jeda karena fokusnya terbagi.
  if (activity === "kuliah" || activity === "belajar") {
    return 1800 + Math.floor(random() * 2200);
  }
  // Bebas: jeda manusiawi, tidak instan, tidak lelet.
  return 700 + Math.floor(random() * 900);
}

export const DOUBLE_BUBBLE_CONTEXT =
  "\n[Gaya chat] Sesekali, untuk balasan santai, pecah balasanmu jadi dua pesan pendek yang dipisah baris kosong, seperti orang mengirim dua chat beruntun. Jangan lakukan ini untuk topik serius, penjelasan panjang, atau setiap balasan; kebanyakan balasan tetap satu pesan utuh.";
