import { describe, expect, test } from "bun:test";
import { decideProactive, type ProactiveInput } from "../lib/proactive";
import { computeAutoMood, formatMoodLabel } from "../lib/mood";
import { shouldUpdateSummary } from "../lib/summary-policy";
import { getWibParts, hoursBetween, startOfWibDay } from "../lib/time";
import { encodeStoragePath } from "../lib/storage";

// "Sekarang" tetap supaya tes deterministik: Sabtu 2026-12-26 16.00 WIB.
const NOW = new Date("2026-12-26T16:00:00+07:00");

function input(overrides: Partial<ProactiveInput> = {}): ProactiveInput {
  return {
    hourWib: 16,
    hoursSinceUser: 5,
    lastProactiveAt: null,
    pausedUntil: null,
    proactiveCountToday: 0,
    now: NOW,
    ...overrides,
  };
}

describe("decideProactive", () => {
  test("jam tenang: malam dan sebelum jam 7 pagi tidak pernah nyapa", () => {
    expect(decideProactive(input({ hourWib: 23, hoursSinceUser: 30 }))).toEqual(
      expect.objectContaining({ action: "skip", reason: "quiet_hours" })
    );
    expect(decideProactive(input({ hourWib: 6, hoursSinceUser: 30 }))).toEqual(
      expect.objectContaining({ action: "skip", reason: "quiet_hours" })
    );
  });

  test("sapaan pagi di jendela 07.00-09.59 kalau user sudah idle cukup lama", () => {
    expect(decideProactive(input({ hourWib: 7, hoursSinceUser: 8 }))).toEqual(
      expect.objectContaining({ action: "send", trigger: "morning" })
    );
  });

  test("tidak menyapa pagi kalau user baru saja ngobrol", () => {
    expect(decideProactive(input({ hourWib: 8, hoursSinceUser: 0.5 }))).toEqual(
      expect.objectContaining({ action: "skip", reason: "not_idle_enough" })
    );
  });

  test("nada naik kelas mengikuti lama idle: short -> medium -> long", () => {
    expect(decideProactive(input({ hoursSinceUser: 5 }))).toEqual(
      expect.objectContaining({ action: "send", trigger: "short_idle" })
    );
    expect(decideProactive(input({ hoursSinceUser: 13 }))).toEqual(
      expect.objectContaining({ action: "send", trigger: "medium_idle" })
    );
    expect(decideProactive(input({ hoursSinceUser: 30 }))).toEqual(
      expect.objectContaining({ action: "send", trigger: "long_idle" })
    );
    // Pagi pun, kalau sudah hilang 13 jam, nadanya medium bukan sapaan pagi.
    expect(
      decideProactive(input({ hourWib: 8, hoursSinceUser: 13 }))
    ).toEqual(expect.objectContaining({ action: "send", trigger: "medium_idle" }));
  });

  test("belum idle 4 jam di luar jendela pagi: diam dulu", () => {
    expect(decideProactive(input({ hoursSinceUser: 3 }))).toEqual(
      expect.objectContaining({ action: "skip", reason: "not_idle_enough" })
    );
  });

  test("pause dari trigger word user selalu dihormati", () => {
    expect(
      decideProactive(
        input({
          hourWib: 7,
          hoursSinceUser: 8,
          pausedUntil: new Date("2026-12-26T20:00:00+07:00"),
        })
      )
    ).toEqual(expect.objectContaining({ action: "skip", reason: "paused_by_user" }));
  });

  test("maksimal 3 pesan proaktif per hari", () => {
    expect(decideProactive(input({ proactiveCountToday: 3 }))).toEqual(
      expect.objectContaining({ action: "skip", reason: "daily_limit" })
    );
  });

  test("jeda minimal 3 jam antar pesan proaktif", () => {
    expect(
      decideProactive(
        input({ lastProactiveAt: new Date("2026-12-26T14:00:00+07:00") })
      )
    ).toEqual(expect.objectContaining({ action: "skip", reason: "cooldown" }));
  });

  test("tidak menyapa duluan saat Laura kuliah atau belajar", () => {
    expect(
      decideProactive(input({ presenceActivity: "kuliah", hoursSinceUser: 10 }))
    ).toEqual(expect.objectContaining({ action: "skip", reason: "laura_busy" }));
    expect(
      decideProactive(input({ presenceActivity: "belajar", hoursSinceUser: 10 }))
    ).toEqual(expect.objectContaining({ action: "skip", reason: "laura_busy" }));
  });

  test("jangkar sesudah kuliah dan sesudah belajar", () => {
    expect(
      decideProactive(
        input({
          hourWib: 15,
          minuteWib: 15 * 60 + 45,
          lastClassEndMinute: 15 * 60 + 30,
          hoursSinceUser: 2,
        })
      )
    ).toEqual(expect.objectContaining({ action: "send", trigger: "after_class" }));
    expect(
      decideProactive(
        input({ hourWib: 20, minuteWib: 20 * 60 + 15, hoursSinceUser: 2 })
      )
    ).toEqual(expect.objectContaining({ action: "send", trigger: "after_study" }));
  });

  test("skenario sehari: sapaan pagi, user balas, hilang, disapa lagi sore", () => {
    // Laura nyapa 07.00, user balas jam 10.00 lalu hilang.
    // Cek jam 16.00: idle 6 jam, proaktif terakhir 9 jam lalu, baru 1x hari ini.
    expect(
      decideProactive(
        input({
          hourWib: 16,
          hoursSinceUser: 6,
          lastProactiveAt: new Date("2026-12-26T07:00:00+07:00"),
          proactiveCountToday: 1,
        })
      )
    ).toEqual(expect.objectContaining({ action: "send", trigger: "short_idle" }));
  });
});

describe("computeAutoMood", () => {
  test("mengikuti jam dan lama user hilang", () => {
    expect(computeAutoMood(1, 2)).toContain("ngantuk");
    expect(computeAutoMood(30, 14)).toContain("jutek");
    expect(computeAutoMood(13, 14)).toContain("penasaran");
    expect(computeAutoMood(1, 22)).toContain("rileks");
    expect(computeAutoMood(1, 14)).toContain("netral");
  });

  test("label mood untuk UI", () => {
    expect(formatMoodLabel("tsundere_guarded")).toBe("Jaga jarak");
    expect(formatMoodLabel("tsundere_attentive")).toBe("Diam-diam perhatian");
    expect(formatMoodLabel("tsundere_sulky")).toBe("Ngambek tipis");
    expect(formatMoodLabel("mood_baru")).toBe("mood_baru");
  });
});

describe("shouldUpdateSummary", () => {
  test("belum 20 pesan: belum perlu ringkasan", () => {
    expect(
      shouldUpdateSummary({ totalMessages: 19, messagesSinceSummary: 19, hasSummary: false })
    ).toBe(false);
  });

  test("20 pesan dan belum punya ringkasan: buat", () => {
    expect(
      shouldUpdateSummary({ totalMessages: 20, messagesSinceSummary: 20, hasSummary: false })
    ).toBe(true);
  });

  test("sudah punya ringkasan: tunggu 20 pesan baru", () => {
    expect(
      shouldUpdateSummary({ totalMessages: 39, messagesSinceSummary: 19, hasSummary: true })
    ).toBe(false);
    expect(
      shouldUpdateSummary({ totalMessages: 40, messagesSinceSummary: 20, hasSummary: true })
    ).toBe(true);
  });

  test("momen kelipatan kelewat tetap terkejar (kasus yang dulu macet)", () => {
    expect(
      shouldUpdateSummary({ totalMessages: 47, messagesSinceSummary: 27, hasSummary: true })
    ).toBe(true);
  });
});

describe("time WIB", () => {
  test("konversi UTC ke WIB", () => {
    expect(getWibParts(new Date("2026-12-26T00:00:00Z"))).toEqual({
      dateKey: "2026-12-26",
      hour: 7,
      minute: 0,
    });
    expect(getWibParts(new Date("2026-12-25T17:30:00Z"))).toEqual({
      dateKey: "2026-12-26",
      hour: 0,
      minute: 30,
    });
  });

  test("awal hari WIB dan selisih jam", () => {
    expect(startOfWibDay(new Date("2026-12-26T03:00:00+07:00")).toISOString()).toBe(
      "2026-12-25T17:00:00.000Z"
    );
    expect(hoursBetween("2026-12-26T10:00:00+07:00", NOW)).toBe(6);
  });
});

describe("encodeStoragePath", () => {
  test("meng-encode segmen tapi mempertahankan pemisah folder", () => {
    expect(encodeStoragePath("sesi 1/foto liburan.jpg")).toBe(
      "sesi%201/foto%20liburan.jpg"
    );
    expect(encodeStoragePath("abc/123-uuid.png")).toBe("abc/123-uuid.png");
  });
});

import { getSpecialDay, buildCalendarContext } from "../lib/calendar";

describe("calendar awareness", () => {
  test("fixed holidays and special days", () => {
    expect(getSpecialDay(new Date("2027-01-01T03:00:00Z"))?.name).toBe("Tahun Baru");
    expect(getSpecialDay(new Date("2027-08-17T03:00:00Z"))?.kind).toBe("libur");
    expect(getSpecialDay(new Date("2027-07-07T03:00:00Z"))?.name).toContain("Ulang tahun Laura");
    expect(getSpecialDay(new Date("2027-11-12T03:00:00Z"))?.name).toBe("Ulang tahun Arian");
  });
  test("movable 2027 holidays", () => {
    expect(getSpecialDay(new Date("2027-03-10T03:00:00Z"))?.name).toContain("Idulfitri");
    expect(getSpecialDay(new Date("2027-02-06T03:00:00Z"))?.name).toContain("Imlek");
  });
  test("ordinary day has no calendar context, eve mentions tomorrow", () => {
    expect(buildCalendarContext(new Date("2027-04-10T03:00:00Z"))).toBe("");
    expect(buildCalendarContext(new Date("2026-12-31T03:00:00Z"))).toContain("Malam Tahun Baru");
    expect(buildCalendarContext(new Date("2026-12-31T03:00:00Z"))).toContain("Besok Tahun Baru");
  });
});

import { getDailyAgenda } from "../lib/agenda";
import { describeWeather } from "../lib/weather";

describe("daily agenda and weather", () => {
  test("agenda is consistent within a day and differs by day type", () => {
    const morning = new Date("2026-12-28T01:00:00Z"); // Senin pagi WIB
    const evening = new Date("2026-12-28T12:00:00Z"); // Senin malam WIB
    expect(getDailyAgenda(morning)).toBe(getDailyAgenda(evening));
    const sunday = new Date("2026-12-27T03:00:00Z");
    expect(getDailyAgenda(sunday).length > 10).toBe(true);
    expect(getDailyAgenda(sunday, true)).toContain("libur");
  });
  test("weather description in Indonesian", () => {
    expect(describeWeather(63, 27.4)).toContain("hujan");
    expect(describeWeather(0, 32)).toContain("32°C");
  });
});

import {
  buildLateAppearanceContext,
  evaluateLateAppearance,
  type MessageStamp,
} from "../lib/late-appearance";

describe("late appearance (muncul kesiangan)", () => {
  // "Sekarang" tetap: Senin 2026-12-28 11.00 WIB, pesan pertama hari ini
  // baru saja masuk jam 11.00.
  const NOW_LATE = new Date("2026-12-28T11:00:00+07:00");

  const stamp = (
    role: string,
    at: string,
    isProactive = false
  ): MessageStamp => ({ role, isProactive, createdAt: at });

  // Satu hari kesiangan: sapaan pagi 07.00, user baru muncul 11.00.
  const lateDay = (day: string): MessageStamp[] => [
    stamp("assistant", `2026-12-${day}T07:00:00+07:00`, true),
    stamp("user", `2026-12-${day}T11:00:00+07:00`),
  ];

  test("3x dalam 7 hari termasuk hari ini: konteks kecurigaan disuntikkan", () => {
    const messages = [...lateDay("26"), ...lateDay("27"), ...lateDay("28")];
    const evaluation = evaluateLateAppearance(messages, NOW_LATE);
    expect(evaluation.lateDays).toBe(3);
    expect(evaluation.todayIsLate).toBe(true);
    expect(evaluation.isFirstAppearanceToday).toBe(true);
    expect(evaluation.shouldComment).toBe(true);

    const context = buildLateAppearanceContext(messages, NOW_LATE);
    expect(context).toContain("kali ke-3");
    expect(context).toContain("bukan fakta");
  });

  test("belum 3x: belum disinggung", () => {
    const messages = [...lateDay("27"), ...lateDay("28")];
    expect(evaluateLateAppearance(messages, NOW_LATE).lateDays).toBe(2);
    expect(buildLateAppearanceContext(messages, NOW_LATE)).toBe("");
  });

  test("hari ini tidak kesiangan: pola lama saja tidak cukup", () => {
    const messages = [
      ...lateDay("25"),
      ...lateDay("26"),
      ...lateDay("27"),
      stamp("assistant", "2026-12-28T07:00:00+07:00", true),
      stamp("user", "2026-12-28T09:00:00+07:00"),
    ];
    const evaluation = evaluateLateAppearance(messages, NOW_LATE);
    expect(evaluation.lateDays).toBe(3);
    expect(evaluation.todayIsLate).toBe(false);
    expect(buildLateAppearanceContext(messages, NOW_LATE)).toBe("");
  });

  test("tepat jam 10.30 belum kesiangan, lewat sedikit baru iya", () => {
    const prev = [...lateDay("26"), ...lateDay("27")];
    const greeting = stamp("assistant", "2026-12-28T07:00:00+07:00", true);

    const exactly = [...prev, greeting, stamp("user", "2026-12-28T10:30:00+07:00")];
    expect(
      evaluateLateAppearance(exactly, new Date("2026-12-28T10:30:00+07:00"))
        .todayIsLate
    ).toBe(false);
    expect(
      buildLateAppearanceContext(exactly, new Date("2026-12-28T10:30:00+07:00"))
    ).toBe("");

    const justPast = [...prev, greeting, stamp("user", "2026-12-28T10:30:01+07:00")];
    expect(
      buildLateAppearanceContext(justPast, new Date("2026-12-28T10:31:00+07:00"))
    ).toContain("kali ke-3");
  });

  test("jeda tepat 3 jam dari sapaan belum cukup, harus lebih", () => {
    const prev = [...lateDay("26"), ...lateDay("27")];
    // Sapaan 08.00, muncul 11.00 persis: jeda tepat 3 jam.
    const exactly = [
      ...prev,
      stamp("assistant", "2026-12-28T08:00:00+07:00", true),
      stamp("user", "2026-12-28T11:00:00+07:00"),
    ];
    expect(evaluateLateAppearance(exactly, NOW_LATE).todayIsLate).toBe(false);

    const justPast = [
      ...prev,
      stamp("assistant", "2026-12-28T08:00:00+07:00", true),
      stamp("user", "2026-12-28T11:00:01+07:00"),
    ];
    expect(
      buildLateAppearanceContext(justPast, new Date("2026-12-28T11:01:00+07:00"))
    ).toContain("kali ke-3");
  });

  test("tidak ada sapaan pagi hari itu: tidak dihitung kesiangan", () => {
    const prev = [...lateDay("25"), ...lateDay("26"), ...lateDay("27")];
    const noGreeting = [...prev, stamp("user", "2026-12-28T11:00:00+07:00")];
    expect(evaluateLateAppearance(noGreeting, NOW_LATE).todayIsLate).toBe(false);
    expect(buildLateAppearanceContext(noGreeting, NOW_LATE)).toBe("");

    // Balasan biasa jam 7 pagi bukan sapaan proaktif, tidak dihitung.
    const plainReply = [
      ...prev,
      stamp("assistant", "2026-12-28T07:00:00+07:00", false),
      stamp("user", "2026-12-28T11:00:00+07:00"),
    ];
    expect(buildLateAppearanceContext(plainReply, NOW_LATE)).toBe("");
  });

  test("pesan proaktif sore bukan sapaan pagi", () => {
    const messages = [
      ...lateDay("26"),
      ...lateDay("27"),
      stamp("user", "2026-12-28T11:00:00+07:00"),
      stamp("assistant", "2026-12-28T16:00:00+07:00", true),
    ];
    // "Sekarang" jam 17.00, sesudah pesan proaktif sore itu.
    const evening = new Date("2026-12-28T17:00:00+07:00");
    expect(evaluateLateAppearance(messages, evening).todayIsLate).toBe(false);
    expect(buildLateAppearanceContext(messages, evening)).toBe("");
  });

  test("tidak menyuntik berulang di hari yang sama", () => {
    const messages = [
      ...lateDay("26"),
      ...lateDay("27"),
      ...lateDay("28"),
      stamp("user", "2026-12-28T11:05:00+07:00"),
    ];
    const evaluation = evaluateLateAppearance(
      messages,
      new Date("2026-12-28T11:06:00+07:00")
    );
    expect(evaluation.todayIsLate).toBe(true);
    expect(evaluation.isFirstAppearanceToday).toBe(false);
    expect(
      buildLateAppearanceContext(messages, new Date("2026-12-28T11:06:00+07:00"))
    ).toBe("");
  });

  test("muncul pagi lalu chat lagi siang bukan kesiangan", () => {
    const messages = [
      ...lateDay("26"),
      ...lateDay("27"),
      stamp("assistant", "2026-12-28T07:00:00+07:00", true),
      stamp("user", "2026-12-28T08:00:00+07:00"),
      stamp("user", "2026-12-28T11:00:00+07:00"),
    ];
    expect(evaluateLateAppearance(messages, NOW_LATE).todayIsLate).toBe(false);
    expect(buildLateAppearanceContext(messages, NOW_LATE)).toBe("");
  });

  test("jendela 7 hari: hari ke-7 ke belakang dihitung, yang lebih lama tidak", () => {
    // 22 Des = 6 hari sebelum 28 Des, masih di dalam jendela.
    const inside = [...lateDay("22"), ...lateDay("27"), ...lateDay("28")];
    expect(buildLateAppearanceContext(inside, NOW_LATE)).toContain("kali ke-3");

    // 21 Des sudah di luar jendela 7 hari.
    const outside = [...lateDay("21"), ...lateDay("27"), ...lateDay("28")];
    expect(evaluateLateAppearance(outside, NOW_LATE).lateDays).toBe(2);
    expect(buildLateAppearanceContext(outside, NOW_LATE)).toBe("");
  });
});

import {
  buildGoodnightContext,
  evaluateGoodnight,
} from "../lib/goodnight";
import {
  INTERNAL_JOKE_CATEGORY,
  MAX_INTERNAL_JOKES_IN_PROMPT,
  sanitizeExtractedMemories,
  shouldExtractMemory,
} from "../lib/memory-policy";
import { formatUserMemoryContext } from "../lib/context";

describe("goodnight (Laura pamit tidur duluan)", () => {
  const at = (time: string) => new Date(`2026-12-29T${time}+07:00`);

  test("di luar jendela tidak ada konteks pamit", () => {
    // Jam 22-an: Laura tidak mengejar-ngejar pamit.
    expect(evaluateGoodnight(1, at("22:30:00"))).toBe("outside");
    expect(buildGoodnightContext(1, at("23:59:00"))).toBe("");
    // Sesudah jam 05.00 itu sudah pagi, bukan pamit.
    expect(evaluateGoodnight(1, at("05:00:00"))).toBe("outside");
    expect(buildGoodnightContext(1, at("07:00:00"))).toBe("");
  });

  test("pesan pertama lewat tengah malam: pamit pertama", () => {
    expect(evaluateGoodnight(1, at("00:00:00"))).toBe("first");
    expect(evaluateGoodnight(1, at("04:59:00"))).toBe("first");
    const context = buildGoodnightContext(1, at("00:20:00"));
    expect(context).toContain("mengakhiri obrolan");
    expect(context).toContain("serius atau mendesak");
  });

  test("pesan berikutnya malam yang sama: sudah pamit, tidak diulang penuh", () => {
    expect(evaluateGoodnight(2, at("00:25:00"))).toBe("already");
    expect(evaluateGoodnight(9, at("02:00:00"))).toBe("already");
    const context = buildGoodnightContext(3, at("01:00:00"));
    expect(context).toContain("sudah pamit tidur");
    expect(context).toContain("jangan mengulangi pamit penuh");
    expect(context).toContain("mengantuk");
  });
});

describe("internal jokes (kategori memori khusus)", () => {
  test("ekstraksi: maksimal satu internal joke per giliran, kategori dinormalkan", () => {
    const memories = sanitizeExtractedMemories([
      {
        category: "Internal Jokes",
        key: "Julukan Sugeng Rahayu!",
        content: "User dijuluki sopir Sugeng Rahayu wannabe.",
      },
      {
        category: "internal_joke",
        key: "candaan-lain",
        content: "Candaan kedua di giliran yang sama tidak ikut disimpan.",
      },
      { category: "interests", key: "kereta", content: "Suka kereta." },
    ]);
    expect(memories.length).toBe(2);
    expect(memories[0].category).toBe(INTERNAL_JOKE_CATEGORY);
    expect(memories[0].key).toBe("julukan-sugeng-rahayu");
    expect(memories[1].category).toBe("interests");
  });

  test("ekstraksi: total maksimal 3, duplikat dan item rusak dibuang", () => {
    const memories = sanitizeExtractedMemories([
      { category: "a", key: "satu", content: "Satu." },
      { category: "a", key: "satu", content: "Duplikat." },
      { category: "b", key: "dua", content: "Dua." },
      { category: "c", key: "tiga", content: "Tiga." },
      { category: "d", key: "empat", content: "Empat, lewat batas." },
      { category: 123, key: "rusak", content: "Rusak." },
      "bukan objek",
    ]);
    expect(memories.map((m) => m.key)).toEqual(["satu", "dua", "tiga"]);
    expect(sanitizeExtractedMemories("bukan array")).toEqual([]);
    expect(sanitizeExtractedMemories(null)).toEqual([]);
  });

  test("gerbang ekstraksi: frasa candaan bersama memicu, tawa generik tidak", () => {
    expect(shouldExtractMemory("itu kode kita ya")).toBe(true);
    expect(shouldExtractMemory("wkwk ngakak")).toBe(false);
    expect(shouldExtractMemory("iya")).toBe(false);
  });

  test("prompt: jokes dibatasi dan tidak menggeser memori biasa", () => {
    const regular = Array.from({ length: 30 }, (_, i) => ({
      category: "interests",
      content: `Memori penting ${i}`,
    }));
    const jokes = Array.from({ length: 10 }, (_, i) => ({
      category: INTERNAL_JOKE_CATEGORY,
      content: `Candaan ${i}`,
    }));
    const context = formatUserMemoryContext([...jokes, ...regular], 30);
    // Semua 30 memori biasa tetap masuk...
    expect(context).toContain("Memori penting 29");
    // ...dan jokes hanya sebanyak batasnya, yang terbaru dulu.
    expect(context).toContain(`Candaan ${MAX_INTERNAL_JOKES_IN_PROMPT - 1}`);
    expect(context.includes(`Candaan ${MAX_INTERNAL_JOKES_IN_PROMPT}`)).toBe(false);
    expect(context).toContain("Lelucon internal kalian berdua");
    expect(context).toContain("jangan dipaksa muncul");
  });

  test("prompt: tanpa jokes format lama tidak berubah, kosong tetap kosong", () => {
    const context = formatUserMemoryContext(
      [{ category: "identity", content: "Mahasiswa Informatika." }],
      30
    );
    expect(context).toContain("Informasi tentang user");
    expect(context.includes("Lelucon internal")).toBe(false);
    expect(formatUserMemoryContext([], 30)).toBe("");
  });
});
