import { describe, expect, test } from "bun:test";
import {
  buildWorldContext,
  defaultLocation,
  isLocationFresh,
  parseLocationMarker,
} from "../lib/world";
import { getPresence } from "../lib/presence";

describe("lokasi dunia Laura", () => {
  test("lokasi bawaan mengikuti jadwal", () => {
    const classTime = new Date("2026-12-28T14:00:00+07:00");
    expect(defaultLocation(classTime, getPresence(classTime, false))).toBe("Kampus UNJ Rawamangun");
    const studyTime = new Date("2026-12-27T19:00:00+07:00");
    expect(defaultLocation(studyTime, getPresence(studyTime, false))).toBe("Kos di Rawamangun");
  });

  test("penanda lokasi dibaca dan dibuang dari teks", () => {
    const parsed = parseLocationMarker(
      "Aku baru sampai, capek banget. [[LOCATION: Perpustakaan]]"
    );
    expect(parsed.location).toBe("Perpustakaan");
    expect(parsed.cleanText).toBe("Aku baru sampai, capek banget.");
    expect(parseLocationMarker("Halo saja.").location).toBe(null);
  });

  test("lokasi tersimpan kedaluwarsa sesudah 75 menit", () => {
    const now = new Date("2026-12-30T16:00:00+07:00");
    expect(isLocationFresh(new Date("2026-12-30T15:30:00+07:00"), now)).toBe(true);
    expect(isLocationFresh(new Date("2026-12-30T14:00:00+07:00"), now)).toBe(false);
  });

  test("konteks dunia menyebut lokasi dan aturan penanda", () => {
    const now = new Date("2026-12-30T16:00:00+07:00");
    const ctx = buildWorldContext("Kafe dekat kampus", now, now);
    expect(ctx).toContain("Kafe dekat kampus");
    expect(ctx).toContain("[[LOCATION:");
    expect(ctx).toContain("Rawamangun");
    expect(ctx).toContain("Koridor 9");
    expect(ctx).toContain("Warung Pancong Yaya");
  });
});
