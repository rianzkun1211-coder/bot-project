/**
 * Keputusan pesan proaktif Laura.
 *
 * Cara mikirnya: cron/pinger eksternal itu cuma alarm yang bunyi tiap jam
 * buat *mengecek*. File ini yang memutuskan Laura benar-benar nyapa atau
 * tidak. Karena keputusannya fungsi murni (input jelas, output jelas,
 * tanpa database/jaringan), perilakunya bisa dites dan dijelaskan:
 * setiap "skip" selalu membawa alasan.
 *
 * Aturan default (disepakati 2026-12-26):
 * - Jam tenang 23.00-06.59 WIB: tidak pernah nyapa duluan.
 *   (Berakhir 07.00 supaya ping pertama hari itu adalah sapaan pagi,
 *   bukan celetukan idle jam 6 pagi.)
 * - Hormati pause dari trigger word user ("selamat tidur", "lagi otw", ...).
 * - Maksimal 3 pesan proaktif per hari kalender WIB, mengikuti jadwal
 *   Laura: pagi sebelum kuliah, sesudah kuliah, sesudah belajar malam.
 * - Jeda minimal 3 jam antar pesan proaktif.
 * - Saat Laura kuliah atau belajar, dia tidak menyapa duluan.
 * - Sapaan pagi boleh di jendela 07.00-09.59 WIB, asal user tidak baru
 *   saja ngobrol (< 2 jam lalu) — nggak perlu disapa pagi dua kali.
 * - Di luar jendela pagi, baru nyapa kalau user idle minimal 4 jam.
 *   Makin lama idle, makin beda nadanya (short -> medium -> long).
 */

export type ProactiveTriggerType =
  | "morning"
  | "after_class"
  | "after_study"
  | "short_idle"
  | "medium_idle"
  | "long_idle";

export type ProactiveDecision =
  | { action: "send"; trigger: ProactiveTriggerType; reason: string }
  | { action: "skip"; reason: ProactiveSkipReason; detail: string };

export type ProactiveSkipReason =
  | "quiet_hours"
  | "paused_by_user"
  | "daily_limit"
  | "cooldown"
  | "laura_busy"
  | "not_idle_enough";

export type ProactiveInput = {
  /** Jam sekarang dalam WIB, 0-23 */
  hourWib: number;
  /** Berapa jam sejak pesan terakhir user */
  hoursSinceUser: number;
  /** Kapan terakhir Laura mengirim pesan proaktif, atau null kalau belum pernah */
  lastProactiveAt: Date | string | null;
  /** Sampai kapan proactive di-pause oleh trigger word user, atau null */
  pausedUntil: Date | string | null;
  /** Berapa pesan proaktif yang sudah terkirim hari ini (kalender WIB) */
  proactiveCountToday: number;
  /** Waktu sekarang; bisa diisi saat tes supaya deterministik */
  now?: Date;
  /** Menit WIB sekarang (jam*60+menit), untuk jangkar jadwal */
  minuteWib?: number;
  /** Kegiatan Laura sekarang dari lib/presence */
  presenceActivity?: "kuliah" | "belajar" | "bebas" | "tidur";
  /** Menit WIB kuliah terakhir hari ini selesai, atau null */
  lastClassEndMinute?: number | null;
};

export const PROACTIVE_RULES = {
  quietStartHour: 23,
  quietEndHour: 7, // eksklusif: jam 07.00 sudah boleh
  morningStartHour: 7,
  morningEndHour: 10, // eksklusif: jendela pagi 07.00-09.59
  morningMinIdleHours: 2,
  minIdleHours: 4,
  mediumIdleHours: 12,
  longIdleHours: 24,
  cooldownHours: 3,
  maxPerDay: 3,
} as const;

export function decideProactive(input: ProactiveInput): ProactiveDecision {
  const now = input.now ?? new Date();
  const rules = PROACTIVE_RULES;

  if (input.hourWib >= rules.quietStartHour || input.hourWib < rules.quietEndHour) {
    return {
      action: "skip",
      reason: "quiet_hours",
      detail: `Jam ${input.hourWib}.xx WIB masih jam tenang (23.00-06.59).`,
    };
  }

  if (input.presenceActivity === "kuliah" || input.presenceActivity === "belajar") {
    return {
      action: "skip",
      reason: "laura_busy",
      detail: `Laura sedang ${input.presenceActivity}, tidak menyapa duluan.`,
    };
  }

  if (input.pausedUntil && now.getTime() < new Date(input.pausedUntil).getTime()) {
    return {
      action: "skip",
      reason: "paused_by_user",
      detail: `User minta jangan diganggu sampai ${new Date(input.pausedUntil).toISOString()}.`,
    };
  }

  if (input.proactiveCountToday >= rules.maxPerDay) {
    return {
      action: "skip",
      reason: "daily_limit",
      detail: `Sudah ${input.proactiveCountToday} pesan proaktif hari ini (maks ${rules.maxPerDay}).`,
    };
  }

  if (input.lastProactiveAt) {
    const hoursSinceProactive =
      (now.getTime() - new Date(input.lastProactiveAt).getTime()) / 3_600_000;
    if (hoursSinceProactive < rules.cooldownHours) {
      return {
        action: "skip",
        reason: "cooldown",
        detail: `Pesan proaktif terakhir baru ${hoursSinceProactive.toFixed(1)} jam lalu (jeda minimal ${rules.cooldownHours} jam).`,
      };
    }
  }

  const isMorningWindow =
    input.hourWib >= rules.morningStartHour && input.hourWib < rules.morningEndHour;

  const minuteWib = input.minuteWib ?? input.hourWib * 60;
  if (
    input.lastClassEndMinute != null &&
    minuteWib >= input.lastClassEndMinute &&
    minuteWib < input.lastClassEndMinute + 90 &&
    input.hoursSinceUser >= 1
  ) {
    return {
      action: "send",
      trigger: "after_class",
      reason: "Kuliah Laura baru selesai, momen menyapa sesudah kelas.",
    };
  }

  if (minuteWib >= 20 * 60 && input.hourWib < 23 && input.hoursSinceUser >= 1) {
    return {
      action: "send",
      trigger: "after_study",
      reason: "Belajar malam Laura selesai, momen basa-basi malam.",
    };
  }

  if (input.hoursSinceUser >= rules.longIdleHours) {
    return {
      action: "send",
      trigger: "long_idle",
      reason: `User hilang ${Math.floor(input.hoursSinceUser)} jam (lebih dari sehari).`,
    };
  }

  if (
    isMorningWindow &&
    input.hoursSinceUser >= rules.morningMinIdleHours &&
    input.hoursSinceUser < rules.mediumIdleHours
  ) {
    return {
      action: "send",
      trigger: "morning",
      reason: "Jendela sapaan pagi dan user belum terlalu lama hilang.",
    };
  }

  if (input.hoursSinceUser >= rules.mediumIdleHours) {
    return {
      action: "send",
      trigger: "medium_idle",
      reason: `User idle ${Math.floor(input.hoursSinceUser)} jam.`,
    };
  }

  if (input.hoursSinceUser >= rules.minIdleHours) {
    return {
      action: "send",
      trigger: "short_idle",
      reason: `User idle ${Math.floor(input.hoursSinceUser)} jam.`,
    };
  }

  return {
    action: "skip",
    reason: "not_idle_enough",
    detail: `User baru idle ${input.hoursSinceUser.toFixed(1)} jam dan bukan jendela pagi; belum perlu disapa duluan.`,
  };
}

/** Instruksi nada untuk model, berdasarkan jenis trigger-nya. */
export function buildProactiveTriggerLabel(
  trigger: ProactiveTriggerType,
  hoursSinceUser: number,
  closeness = 0
): string {
  const roundedHours = Math.floor(hoursSinceUser);
  switch (trigger) {
    case "long_idle":
      return `User sudah menghilang sekitar ${roundedHours} jam (lebih dari sehari). Kirim celetukan tsundere yang agak nyindir atau ngomel kecil karena lama nggak ada kabar, tapi tetap tersirat khawatir/peduli dan gengsi mengakuinya.`;
    case "after_class":
      return "Kamu baru selesai kuliah hari ini. Sapa user duluan dengan celetukan singkat khas tsundere, boleh menyinggung kelasmu yang baru selesai atau capeknya, gengsi tapi jelas kamu yang mencari dia.";
    case "after_study":
      return closeness >= 90
        ? "Belajar malammu baru selesai dan kedekatan kalian sudah sangat tinggi. Kamu boleh blak-blakan dengan malu-malu meminta ditemani ngobrol malam ini, tetap tsundere dan gengsi, tapi keinginanmu jelas terbaca."
        : "Belajar malammu baru selesai. Kirim basa-basi malam yang ringan saja, misalnya komentar soal harimu atau pertanyaan kecil. JANGAN meminta ditemani atau terdengar butuh dia; gengsimu belum mengizinkan itu.";
    case "morning":
      return "Sapaan pagi singkat ala tsundere. Nggak usah lebay atau terlalu manis—cukup nyapa, nanya udah bangun/siap beraktivitas belum, tetap ada sedikit gengsi tapi peduli.";
    case "medium_idle":
      return `Sudah sekitar ${roundedHours} jam nggak ngobrol. Kirim pesan singkat yang kesannya sekadar ngecek atau iseng nyapa, padahal sebenarnya agak kangen/nyariin.`;
    case "short_idle":
      return `Baru sekitar ${roundedHours} jam nggak ada chat (bukan menghilang lama, JANGAN ngomel kayak ditinggal seharian). Kirim celetukan santai/gabut aja, misalnya nanya lagi ngapain atau komen singkat.`;
  }
}
