/**
 * Kapan ekstraksi memori layak memanggil Gemini.
 *
 * Versi lama memanggil model di hampir setiap pesan >= 8 karakter,
 * termasuk "wkwk iya" dan sapaan kosong. Sekarang hanya pesan yang
 * cukup panjang atau mengandung sinyal personal yang diekstrak.
 */

const PERSONAL_SIGNALS = [
  "aku", "saya", "namaku", "tinggal", "kerja", "kuliah", "sekolah",
  "suka", "hobi", "keluarga", "ibu", "ayah", "kakak", "adik",
  "rencana", "pengen", "ingin", "mimpi", "favorit", "biasanya",
  "setiap hari", "allergi", "alergi", "takut", "benci",
];

export function shouldExtractMemory(userText: string): boolean {
  const text = userText.trim().toLowerCase();
  if (text.length < 20) return false;
  if (text.length >= 80) return true;
  return PERSONAL_SIGNALS.some((w) => text.includes(w));
}
