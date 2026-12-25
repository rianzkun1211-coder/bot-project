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

  test("maksimal 2 pesan proaktif per hari", () => {
    expect(decideProactive(input({ proactiveCountToday: 2 }))).toEqual(
      expect.objectContaining({ action: "skip", reason: "daily_limit" })
    );
  });

  test("jeda minimal 6 jam antar pesan proaktif", () => {
    expect(
      decideProactive(
        input({ lastProactiveAt: new Date("2026-12-26T13:00:00+07:00") })
      )
    ).toEqual(expect.objectContaining({ action: "skip", reason: "cooldown" }));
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
