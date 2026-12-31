/**
 * Ritme mengetik Laura: jeda berpikir singkat sebelum membalas, dan
 * sesekali balasan pendek terpecah jadi dua bubble seperti orang
 * chat beneran. Topik serius tetap satu bubble utuh.
 */

export function splitBubbles(content: string): string[] {
  const parts = content
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [content];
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
