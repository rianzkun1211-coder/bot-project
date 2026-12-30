/**
 * Lokasi dunia Laura: dia tahu sedang di mana, dan lokasinya berubah
 * mengikuti jadwal serta ceritanya sendiri lewat penanda tersembunyi.
 */
import { getPresence, type Presence } from "@/lib/presence";

export const LOCATION_TTL_MINUTES = 75;

const LOCATION_MARKER = /\[\[LOCATION:\s*([^\]]{1,60})\]\]/i;

export function defaultLocation(
  date: Date = new Date(),
  presence: Presence = getPresence(date)
): string {
  if (presence.activity === "kuliah") return "Kampus";
  if (presence.activity === "belajar" || presence.activity === "tidur") {
    return "Kos";
  }
  const hour = date.getHours();
  return hour >= 20 ? "Kos" : "Kos";
}

export function parseLocationMarker(text: string): {
  cleanText: string;
  location: string | null;
} {
  const match = text.match(LOCATION_MARKER);
  return {
    cleanText: text.replace(LOCATION_MARKER, "").trimEnd(),
    location: match ? match[1].trim() : null,
  };
}

export function isLocationFresh(
  updatedAt: Date | string | null,
  now: Date = new Date()
): boolean {
  if (!updatedAt) return false;
  const ageMinutes =
    (now.getTime() - new Date(updatedAt).getTime()) / 60_000;
  return ageMinutes < LOCATION_TTL_MINUTES;
}

export function buildWorldContext(
  storedLocation: string | null,
  storedUpdatedAt: Date | string | null,
  date: Date = new Date()
): string {
  const presence = getPresence(date);
  const location =
    storedLocation && isLocationFresh(storedUpdatedAt, date)
      ? storedLocation
      : defaultLocation(date, presence);
  return `\n[Kehadiran] Lokasimu sekarang: ${location}. Ceritakan keberadaanmu konsisten dengan ini. Kalau kamu berpindah tempat dalam ceritamu, akhiri balasanmu dengan penanda tersembunyi [[LOCATION: Nama Tempat]] persis seperti itu; penanda itu tidak akan ditampilkan ke user. Jangan menyebut penanda itu dalam obrolan.`;
}
