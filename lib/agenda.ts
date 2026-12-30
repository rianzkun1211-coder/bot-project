/**
 * Agenda harian Laura yang konsisten: dipilih deterministik dari tanggal
 * WIB, jadi sepanjang hari ceritanya sama (pagi bilang ada kelas, sore
 * tetap nyambung), dan berganti sendiri keesokan harinya tanpa database.
 */
import { buildPresenceContext } from "@/lib/presence";

const WEEKDAY_AGENDAS = [
  "di luar jam kuliah, lanjut nugas di perpustakaan",
  "di luar jam kuliah, beres-beres kos dan laundry",
  "pulang kuliah langsung rebahan sebentar sebelum belajar malam",
  "di luar jam kuliah, hangout sebentar sama teman sekelas",
  "di luar jam kuliah, fokus nugas dan baca materi di kos",
  "di luar jam kuliah, santai sambil nyicil tugas dan belanja keperluan kos",
  "di luar jam kuliah, ikut webinar demi sertifikat",
];

const WEEKEND_AGENDAS = [
  "beres-beres kos total, ganti sprei, lalu santai nonton anime",
  "jalan-jalan ke mall sebentar, sekalian cari kue kecil dan macchiato",
  "di kos saja: baca novel, dengar J-pop, dan nyicil tugas santai",
  "hangout sama teman, pulangnya mampir beli keperluan kos",
  "belajar santai di kafe dekat kos sambil ngerjain tugas",
];

const HOLIDAY_AGENDAS = [
  "libur, jadi hari ini santai di kos: beres-beres ringan lalu rebahan",
  "libur, rencananya jalan sebentar cari udara segar dan jajan",
  "libur, dipakai buat nugas yang tertunda biar besok ringan",
];

function hashDateKey(key: string): number {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return hash;
}

export function getDailyAgenda(now: Date = new Date(), isHoliday = false): string {
  const key = now.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
  const weekday = now.toLocaleDateString("en-US", {
    timeZone: "Asia/Jakarta",
    weekday: "short",
  });
  const pool = isHoliday
    ? HOLIDAY_AGENDAS
    : weekday === "Sat" || weekday === "Sun"
      ? WEEKEND_AGENDAS
      : WEEKDAY_AGENDAS;
  return pool[hashDateKey(key) % pool.length];
}

export function buildAgendaContext(now: Date = new Date(), isHoliday = false): string {
  return `- Agenda Laura hari ini: ${getDailyAgenda(now, isHoliday)}. Ceritakan konsisten dengan ini kalau ditanya sedang apa; jangan mengarang agenda lain yang bertabrakan.
${buildPresenceContext(now, isHoliday)}`;
}
