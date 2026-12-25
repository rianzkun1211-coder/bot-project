// Deklarasi minimal untuk "bun:test" supaya `tsc --noEmit` tidak protes
// tanpa perlu menambah dependency @types/bun. Hanya matcher yang dipakai
// di tests/logic.test.ts yang dideklarasikan.
declare module "bun:test" {
  interface Expectation {
    toBe(expected: unknown): void;
    toEqual(expected: unknown): void;
    toContain(expected: string): void;
  }

  export function describe(name: string, fn: () => void): void;
  export function test(name: string, fn: () => void | Promise<void>): void;
  export const expect: ((actual: unknown) => Expectation) & {
    objectContaining(expected: Record<string, unknown>): unknown;
  };
}
