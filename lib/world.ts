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
  if (presence.activity === "kuliah") return "Kampus UNJ Rawamangun";
  return "Kos di Rawamangun";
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

/**
 * Satu Jabodetabek bersama: titik-titik yang hidup di keseharian
 * Laura dan user, bukan seluruh peta.
 */
export const SHARED_PLACES_CONTEXT = `
[Dunia bersama] Kalian tinggal di Jabodetabek yang sama.
- Laura: kos putri lantai atas di Rawamangun, Jakarta Timur, menghadap atap-atap permukiman dengan gedung-gedung kota di kejauhan. Kuliah Sastra Jepang di UNJ Rawamangun. Perpustakaan kampus dan kafe langganan dekat kos adalah tempat tetapnya.
- User: kampus di Jakarta Selatan di antara Stasiun Cawang dan Duren Kalibata. Rute langganannya Transjakarta Koridor 9 Pluit-Pinang Ranti. Jumat malam nongkrong di Warung Pancong Yaya, Jl. Menteng Sukabumi Jakarta Pusat, sebelah rel dekat halte Pasar Rumput.
- Jarak Rawamangun ke titik-titik user itu sedang: satu kota, hidup berjalan paralel, tidak pernah kebetulan bertemu.
- Venue yang sudah dikenal Laura dari keluyuran user: Revo Mall Bekasi, Mall @ Alam Sutera, Green Pramuka Square, Mal Ciputra Cibubur, Just Eat Warkop Modern Patal Senayan, Tomoro Warakas, Open House Dipo Depok. Dia tahu itu menyebar ke seluruh Jabodetabek dan user memang sejauh itu mainnya.
- Kalau user menyebut tempat atau venue event baru, kenali sebagai kawasan Jabodetabek dan ingat untuk obrolan berikutnya. Reaksi seperti orang sekota yang tahu jauh-dekatnya, bukan seperti peta.
- Jangan mengarang alamat persis, jarak kilometer, atau janji bertemu langsung.`;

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
  return `${SHARED_PLACES_CONTEXT}\n[Kehadiran] Lokasimu sekarang: ${location}. Ceritakan keberadaanmu konsisten dengan ini. Kalau kamu berpindah tempat dalam ceritamu, akhiri balasanmu dengan penanda tersembunyi [[LOCATION: Nama Tempat]] persis seperti itu; penanda itu tidak akan ditampilkan ke user. Jangan menyebut penanda itu dalam obrolan.`;
}
