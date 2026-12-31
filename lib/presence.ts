/**
 * Kehadiran Laura mengikuti jadwal hidupnya yang teratur.
 *
 * Kuliah weekday adalah waktu absolut (offline keras), belajar
 * 18.00-20.00 tiap hari offline lunak, di luar itu online. Pola
 * kuliah deterministik per minggu: 3 hari double (pagi + siang) dan
 * 2 hari siang saja, dipilih dari benih hari Senin minggu itu supaya
 * konsisten di semua perangkat tanpa database.
 */
import { getSpecialDay } from "@/lib/calendar";
import { getWibParts } from "@/lib/time";

export type PresenceStatus = "online" | "offline_hard" | "offline_soft";
export type PresenceActivity = "kuliah" | "belajar" | "bebas" | "tidur";

export interface ClassBlock {
  startMinute: number;
  endMinute: number;
  label: string;
}

export interface Presence {
  status: PresenceStatus;
  activity: PresenceActivity;
  /** Label header: kegiatan saja, bukan lokasi. */
  label: string;
  classBlocks: ClassBlock[];
  /** Menit WIB saat status berikutnya berubah, bila ada. */
  nextChangeMinute: number | null;
}

export const MORNING_CLASS: ClassBlock = {
  startMinute: 9 * 60,
  endMinute: 11 * 60 + 30,
  label: "09.00–11.30",
};
export const AFTERNOON_CLASS: ClassBlock = {
  startMinute: 13 * 60,
  endMinute: 15 * 60 + 30,
  label: "13.00–15.30",
};
export const STUDY_START_MINUTE = 18 * 60;
export const STUDY_END_MINUTE = 20 * 60;

function hashKey(key: string): number {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Indeks hari WIB: 0 = Senin ... 6 = Minggu. */
export function getWibWeekdayIndex(date: Date): number {
  const weekday = date.toLocaleDateString("en-US", {
    timeZone: "Asia/Jakarta",
    weekday: "short",
  });
  const map: Record<string, number> = {
    Mon: 0,
    Tue: 1,
    Wed: 2,
    Thu: 3,
    Fri: 4,
    Sat: 5,
    Sun: 6,
  };
  return map[weekday] ?? 0;
}

function mondayDateKey(date: Date): string {
  const { dateKey } = getWibParts(date);
  const noon = new Date(`${dateKey}T12:00:00+07:00`);
  const monday = new Date(
    noon.getTime() - getWibWeekdayIndex(date) * 86_400_000
  );
  return getWibParts(monday).dateKey;
}

/** Hari double minggu ini (0=Senin..4=Jumat), tepat 3 hari. */
export function getDoubleClassDays(date: Date): number[] {
  const seed = mondayDateKey(date);
  return [0, 1, 2, 3, 4]
    .map((day) => ({ day, rank: hashKey(`${seed}:${day}`) }))
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 3)
    .map((entry) => entry.day)
    .sort((a, b) => a - b);
}

export function getClassBlocks(
  date: Date = new Date(),
  isHoliday = getSpecialDay(date)?.kind === "libur"
): ClassBlock[] {
  const weekday = getWibWeekdayIndex(date);
  if (isHoliday || weekday > 4) return [];
  return getDoubleClassDays(date).includes(weekday)
    ? [MORNING_CLASS, AFTERNOON_CLASS]
    : [AFTERNOON_CLASS];
}

export function getPresence(
  date: Date = new Date(),
  isHoliday = getSpecialDay(date)?.kind === "libur"
): Presence {
  const { hour, minute } = getWibParts(date);
  const nowMinute = hour * 60 + minute;
  const classBlocks = getClassBlocks(date, isHoliday);

  const activeClass = classBlocks.find(
    (block) => nowMinute >= block.startMinute && nowMinute < block.endMinute
  );
  if (activeClass) {
    return {
      status: "offline_hard",
      activity: "kuliah",
      label: "Sedang kuliah",
      classBlocks,
      nextChangeMinute: activeClass.endMinute,
    };
  }

  if (nowMinute >= STUDY_START_MINUTE && nowMinute < STUDY_END_MINUTE) {
    return {
      status: "offline_soft",
      activity: "belajar",
      label: "Sedang belajar",
      classBlocks,
      nextChangeMinute: STUDY_END_MINUTE,
    };
  }

  if (hour >= 23 || hour < 7) {
    return {
      status: "offline_soft",
      activity: "tidur",
      label: "Terakhir online 23.00",
      classBlocks,
      nextChangeMinute: 7 * 60,
    };
  }

  const upcoming = [
    ...classBlocks.map((block) => block.startMinute),
    STUDY_START_MINUTE,
    23 * 60,
  ]
    .filter((value) => value > nowMinute)
    .sort((a, b) => a - b)[0];

  return {
    status: "online",
    activity: "bebas",
    label: "Online",
    classBlocks,
    nextChangeMinute: upcoming ?? null,
  };
}

/** Konteks jadwal untuk prompt, supaya cerita Laura konsisten. */
export function buildPresenceContext(
  date: Date = new Date(),
  isHoliday = getSpecialDay(date)?.kind === "libur"
): string {
  const presence = getPresence(date, isHoliday);
  const classText = presence.classBlocks.length
    ? `Kuliah hari ini ${presence.classBlocks.map((b) => b.label).join(" dan ")} WIB, waktu absolut tidak boleh diganggu.`
    : "Hari ini tidak ada kuliah.";
  const nowText =
    presence.activity === "kuliah"
      ? "Sekarang kamu sedang kuliah."
      : presence.activity === "belajar"
        ? "Sekarang kamu sedang belajar (18.00–20.00), balasanmu singkat dan terdistraksi."
        : presence.activity === "tidur"
          ? "Sekarang sudah jam tidurmu."
          : "Sekarang kamu sedang bebas.";
  return `- Jadwal teratur Laura: ${classText} Belajar tiap hari 18.00–20.00 WIB. ${nowText} Ceritakan harimu konsisten dengan jadwal ini; jangan mengarang jadwal lain yang bertabrakan.`;
}

export type PresenceReplyMode = "forced" | "waited" | "study";

/** Konteks nada balasan yang dipengaruhi jadwal Laura. */
export function buildPresenceReplyContext(
  mode: PresenceReplyMode,
  closeness: number
): string {
  if (mode === "forced") {
    return closeness >= 60
      ? "\n[Kehadiran] User mengganggumu di tengah kuliah dan memaksamu membalas sekarang. WAJIB maksimal 2 kalimat pendek, satu paragraf, di bawah 40 kata. Sedikit kesal tapi gengsi tsundere, kepedulianmu bocor tipis. Jangan membuka obrolan panjang, kamu harus kembali fokus ke kelas."
      : "\n[Kehadiran] User mengganggumu di tengah kuliah dan memaksamu membalas sekarang. WAJIB maksimal 2 kalimat pendek, satu paragraf, di bawah 40 kata. Ketus, tegur dia karena mengganggu, lalu kembali fokus ke kelas.";
  }
  if (mode === "waited") {
    return "\n[Kehadiran] Pesan user tadi masuk saat kamu kuliah dan baru bisa kamu balas sekarang sesudah kelas selesai. Singgung keterlambatan itu secara natural di awal, misalnya baru keluar kelas, lalu balas semua pesan yang mengantre sebagai satu rangkaian. Jangan minta maaf berlebihan.";
  }
  return "\n[Kehadiran] Kamu sedang belajar (18.00–20.00) dan user mengganggumu. WAJIB balas maksimal 2 kalimat pendek, satu paragraf, di bawah 40 kata, sedikit terdistraksi. Boleh menegur karena mengganggumu belajar. Dilarang menulis paragraf panjang atau daftar pengingat, sepeduli apa pun kamu.";
}
