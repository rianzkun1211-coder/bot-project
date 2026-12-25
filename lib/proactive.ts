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
 * - Maksimal 2 pesan proaktif per hari kalender WIB.
 * - Jeda minimal 6 jam antar pesan proaktif.
 * - Sapaan pagi boleh di jendela 07.00-09.59 WIB, asal user tidak baru
 *   saja ngobrol (< 2 jam lalu) — nggak perlu disapa pagi dua kali.
 * - Di luar jendela pagi, baru nyapa kalau user idle minimal 4 jam.
 *   Makin lama idle, makin beda nadanya (short -> medium -> long).
 */

export type ProactiveTriggerType =
  | "morning"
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
  cooldownHours: 6,
  maxPerDay: 2,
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
  hoursSinceUser: number
): string {
  const roundedHours = Math.floor(hoursSinceUser);
  switch (trigger) {
    case "long_idle":
      return `User sudah menghilang sekitar ${roundedHours} jam (lebih dari sehari). Kirim celetukan tsundere yang agak nyindir atau ngomel kecil karena lama nggak ada kabar, tapi tetap tersirat khawatir/peduli dan gengsi mengakuinya.`;
    case "morning":
      return "Sapaan pagi singkat ala tsundere. Nggak usah lebay atau terlalu manis—cukup nyapa, nanya udah bangun/siap beraktivitas belum, tetap ada sedikit gengsi tapi peduli.";
    case "medium_idle":
      return `Sudah sekitar ${roundedHours} jam nggak ngobrol. Kirim pesan singkat yang kesannya sekadar ngecek atau iseng nyapa, padahal sebenarnya agak kangen/nyariin.`;
    case "short_idle":
      return `Baru sekitar ${roundedHours} jam nggak ada chat (bukan menghilang lama, JANGAN ngomel kayak ditinggal seharian). Kirim celetukan santai/gabut aja, misalnya nanya lagi ngapain atau komen singkat.`;
  }
}
