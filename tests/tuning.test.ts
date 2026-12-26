import { describe, expect, test } from "bun:test";
import {
  computeClosenessDelta,
  detectSignals,
  nextMood,
} from "../lib/relationship-logic";
import { shouldExtractMemory } from "../lib/memory-policy";

// RNG deterministik supaya simulasi stabil.
function seededRandom(seed = 42) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

describe("closeness tuning", () => {
  test("45 pesan biasa tidak lagi mendekati 100", () => {
    const random = seededRandom();
    let closeness = 10;
    for (let i = 0; i < 45; i++) {
      closeness += computeClosenessDelta({
        closeness,
        userText: "iya sih, tadi di kampus lumayan seru juga",
        hasImage: false,
        gapHours: 0.1,
        random,
      });
    }
    expect(closeness > 10).toBe(true);
    expect(closeness < 35).toBe(true);
  });

  test("tier tinggi jauh lebih lambat daripada tier rendah", () => {
    const low = computeClosenessDelta({
      closeness: 10,
      userText: "x".repeat(150),
      hasImage: true,
      gapHours: 0,
      random: () => 0,
    });
    const high = computeClosenessDelta({
      closeness: 95,
      userText: "x".repeat(150),
      hasImage: true,
      gapHours: 0,
      random: () => 0.99,
    });
    expect(low).toBe(1);
    expect(high).toBe(0);
  });

  test("hilang seminggu mengurangi closeness", () => {
    const delta = computeClosenessDelta({
      closeness: 50,
      userText: "halo",
      hasImage: false,
      gapHours: 24 * 8,
      random: () => 0.99,
    });
    expect(delta < 0).toBe(true);
  });
});

describe("mood tuning", () => {
  test("sinyal positif menaikkan mood selangkah, bukan reset", () => {
    const signals = detectSignals("makasih banyak ya, seru banget ngobrolnya");
    expect(
      nextMood({
        current: "tsundere_guarded",
        closeness: 20,
        gapHours: 0.1,
        signals,
      })
    ).toBe("tsundere_warming");
    expect(
      nextMood({
        current: "tsundere_warming",
        closeness: 40,
        gapHours: 0.1,
        signals,
      })
    ).toBe("tsundere_attentive");
  });

  test("fond digerbang closeness tinggi", () => {
    const signals = detectSignals("kangen kamu, sayang");
    expect(
      nextMood({
        current: "tsundere_attentive",
        closeness: 40,
        gapHours: 0.1,
        signals,
      })
    ).toBe("tsundere_attentive");
    expect(
      nextMood({
        current: "tsundere_attentive",
        closeness: 70,
        gapHours: 0.1,
        signals,
      })
    ).toBe("tsundere_fond");
  });

  test("pesan netral tidak mereset mood (inersia)", () => {
    const signals = detectSignals("oh gitu ya");
    expect(
      nextMood({
        current: "tsundere_attentive",
        closeness: 40,
        gapHours: 0.1,
        signals,
      })
    ).toBe("tsundere_attentive");
  });

  test("sedih memicu perhatian, hilang lama memicu ngambek", () => {
    expect(
      nextMood({
        current: "tsundere_guarded",
        closeness: 20,
        gapHours: 0.1,
        signals: detectSignals("aku capek banget hari ini"),
      })
    ).toBe("tsundere_attentive");
    expect(
      nextMood({
        current: "tsundere_warming",
        closeness: 30,
        gapHours: 30,
        signals: detectSignals("halo lagi"),
      })
    ).toBe("tsundere_sulky");
  });
});

describe("memory policy", () => {
  test("sapaan dan basa-basi pendek tidak diekstrak", () => {
    expect(shouldExtractMemory("wkwk iya")).toBe(false);
    expect(shouldExtractMemory("halo laura")).toBe(false);
    expect(shouldExtractMemory("oh gitu ya, terus gimana?")).toBe(false);
  });

  test("fakta personal diekstrak", () => {
    expect(
      shouldExtractMemory("aku tinggal di kos dekat kampus sejak tahun lalu")
    ).toBe(true);
    expect(
      shouldExtractMemory(
        "tadi dosenku bilang presentasiku minggu depan dimajukan, jadi aku harus begadang nyiapin slide-nya malam ini juga"
      )
    ).toBe(true);
  });
});
