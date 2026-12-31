import { describe, expect, test } from "bun:test";
import {
  buildPresenceReplyContext,
  getClassBlocks,
  getDoubleClassDays,
  getPresence,
} from "../lib/presence";

// Senin 2026-12-28 sampai Jumat 2027-01-01, jam 12.00 WIB.
const WEEKDAYS = [28, 29, 30, 31].map(
  (day) => new Date(`2026-12-${day}T12:00:00+07:00`)
);
WEEKDAYS.push(new Date("2027-01-01T12:00:00+07:00"));

describe("presence Laura", () => {
  test("seminggu tepat 3 hari double dan 2 hari siang saja", () => {
    expect(getDoubleClassDays(WEEKDAYS[0]).length).toBe(3);
    const counts = WEEKDAYS.map((date) => getClassBlocks(date, false).length);
    expect(counts.filter((count) => count === 2).length).toBe(3);
    expect(counts.filter((count) => count === 1).length).toBe(2);
  });

  test("pola kuliah konsisten sepanjang minggu yang sama", () => {
    const monday = getDoubleClassDays(WEEKDAYS[0]);
    for (const date of WEEKDAYS) {
      expect(getDoubleClassDays(date)).toEqual(monday);
    }
  });

  test("jam kuliah siang offline keras dengan label kegiatan", () => {
    const presence = getPresence(
      new Date("2026-12-28T14:00:00+07:00"),
      false
    );
    expect(presence.status).toBe("offline_hard");
    expect(presence.activity).toBe("kuliah");
    expect(presence.label).toBe("Sedang kuliah");
  });

  test("belajar 18.00-20.00 tiap hari termasuk weekend, offline lunak", () => {
    const sunday = getPresence(new Date("2026-12-27T19:00:00+07:00"), false);
    expect(sunday.status).toBe("offline_soft");
    expect(sunday.label).toBe("Sedang belajar");
    const after = getPresence(new Date("2026-12-27T20:00:00+07:00"), false);
    expect(after.status).toBe("online");
  });

  test("weekend dan hari libur tidak ada kuliah", () => {
    expect(getClassBlocks(new Date("2026-12-27T10:00:00+07:00"), false)).toEqual([]);
    expect(getClassBlocks(new Date("2026-12-28T10:00:00+07:00"), true)).toEqual([]);
  });

  test("konteks nada forced, waited, dan study berbeda", () => {
    expect(buildPresenceReplyContext("forced", 20)).toContain("Ketus");
    expect(buildPresenceReplyContext("forced", 80)).toContain("tsundere");
    expect(buildPresenceReplyContext("waited", 50)).toContain("baru keluar kelas");
    expect(buildPresenceReplyContext("study", 50)).toContain("maksimal 2 kalimat");
  });

  test("di luar jadwal online, tengah malam tidur", () => {
    expect(getPresence(new Date("2026-12-27T16:00:00+07:00"), false).label).toBe("Online");
    expect(getPresence(new Date("2026-12-27T23:30:00+07:00"), false).activity).toBe("tidur");
  });
});
