import { describe, expect, test } from "bun:test";
import { splitBubbles, typingDelayMs } from "../lib/typing";

describe("ritme mengetik Laura", () => {
  test("balasan dua paragraf jadi dua bubble", () => {
    expect(splitBubbles("Hah? Serius?\n\nYa sudah, aku temani.")).toEqual([
      "Hah? Serius?",
      "Ya sudah, aku temani.",
    ]);
    expect(splitBubbles("Satu pesan utuh.")).toEqual(["Satu pesan utuh."]);
  });

  test("jeda mengetik lebih singkat saat kuliah atau belajar", () => {
    const busy = typingDelayMs("kuliah", () => 0.5);
    const free = typingDelayMs("bebas", () => 0.5);
    expect(busy < free).toBe(true);
    expect(free >= 700 && free <= 1600).toBe(true);
  });
});
