import { describe, expect, test } from "bun:test";
import { maybeTypoBubbles, splitBubbles, typingDelayMs } from "../lib/typing";

describe("ritme mengetik Laura", () => {
  test("balasan dua paragraf jadi dua bubble", () => {
    expect(splitBubbles("Hah? Serius?\n\nYa sudah, aku temani.")).toEqual([
      "Hah? Serius?",
      "Ya sudah, aku temani.",
    ]);
    expect(splitBubbles("Satu pesan utuh.")).toEqual(["Satu pesan utuh."]);
  });

  test("jeda mengetik lebih lama saat kuliah atau belajar", () => {
    const busy = typingDelayMs("kuliah", () => 0.5);
    const free = typingDelayMs("bebas", () => 0.5);
    expect(busy > free).toBe(true);
    expect(free >= 700 && free <= 1600).toBe(true);
  });
});

describe("typo langka Laura", () => {
  test("balasan panjang tidak pernah typo", () => {
    const long = ["kata ".repeat(80)];
    expect(maybeTypoBubbles(long)).toEqual(long);
  });

  test("typo selalu disertai koreksi dan stabil", () => {
    let found = 0;
    for (let i = 0; i < 200; i++) {
      const parts = [`pesan santai nomor ${i} buat kamu`];
      const out = maybeTypoBubbles(parts);
      expect(maybeTypoBubbles(parts)).toEqual(out);
      if (out.length > parts.length) {
        found++;
        expect(out[out.length - 1].startsWith("*")).toBe(true);
      }
    }
    expect(found > 0).toBe(true);
    expect(found < 30).toBe(true);
  });
});
