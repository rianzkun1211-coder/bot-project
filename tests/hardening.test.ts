import { describe, expect, test } from "bun:test";
import { createRateLimiter, getClientIp } from "../lib/rate-limit";
import {
  isSafeStoragePath,
  isStoragePathForSession,
  isUuid,
} from "../lib/validation";

const SESSION = "123e4567-e89b-12d3-a456-426614174000";
const OTHER_SESSION = "123e4567-e89b-12d3-a456-426614174001";

describe("isUuid", () => {
  test("menerima uuid dan menolak yang lain", () => {
    expect(isUuid(SESSION)).toBe(true);
    expect(isUuid("bukan-uuid")).toBe(false);
    expect(isUuid("")).toBe(false);
    expect(isUuid(null)).toBe(false);
    expect(isUuid(42)).toBe(false);
  });
});

describe("storage path", () => {
  test("path normal sesi sendiri diterima", () => {
    const path = `${SESSION}/1712345678901-abc.jpg`;
    expect(isSafeStoragePath(path)).toBe(true);
    expect(isStoragePathForSession(path, SESSION)).toBe(true);
  });

  test("path sesi lain ditolak untuk sesi ini", () => {
    const path = `${OTHER_SESSION}/foto.jpg`;
    expect(isSafeStoragePath(path)).toBe(true);
    expect(isStoragePathForSession(path, SESSION)).toBe(false);
  });

  test("path traversal dan bentuk aneh ditolak", () => {
    expect(isSafeStoragePath(`${SESSION}/../rahasia.jpg`)).toBe(false);
    expect(isSafeStoragePath(`../${SESSION}/foto.jpg`)).toBe(false);
    expect(isSafeStoragePath(`/${SESSION}/foto.jpg`)).toBe(false);
    expect(isSafeStoragePath(`${SESSION}/sub/foto.jpg`)).toBe(false);
    expect(isSafeStoragePath(`${SESSION}/`)).toBe(false);
    expect(isSafeStoragePath("foto.jpg")).toBe(false);
    expect(isSafeStoragePath(`${SESSION}/foto..jpg`)).toBe(false);
    expect(isSafeStoragePath(null)).toBe(false);
  });
});

describe("rate limiter login", () => {
  test("mengizinkan sampai batas, lalu menolak dengan retry-after", () => {
    const limiter = createRateLimiter({ maxFailures: 3, windowMs: 60_000 });
    const t0 = 1_000_000;
    expect(limiter.check("1.2.3.4", t0).allowed).toBe(true);
    limiter.recordFailure("1.2.3.4", t0);
    limiter.recordFailure("1.2.3.4", t0 + 1000);
    limiter.recordFailure("1.2.3.4", t0 + 2000);
    const decision = limiter.check("1.2.3.4", t0 + 3000);
    expect(decision.allowed).toBe(false);
    expect(decision.retryAfterSeconds).toBe(57);
    // IP lain tidak ikut kena.
    expect(limiter.check("5.6.7.8", t0 + 3000).allowed).toBe(true);
  });

  test("kegagalan lama kedaluwarsa keluar jendela", () => {
    const limiter = createRateLimiter({ maxFailures: 2, windowMs: 60_000 });
    const t0 = 1_000_000;
    limiter.recordFailure("1.2.3.4", t0);
    limiter.recordFailure("1.2.3.4", t0 + 1000);
    expect(limiter.check("1.2.3.4", t0 + 2000).allowed).toBe(false);
    expect(limiter.check("1.2.3.4", t0 + 61_000).allowed).toBe(true);
  });

  test("reset menghapus riwayat kegagalan", () => {
    const limiter = createRateLimiter({ maxFailures: 1, windowMs: 60_000 });
    limiter.recordFailure("1.2.3.4", 1000);
    expect(limiter.check("1.2.3.4", 2000).allowed).toBe(false);
    limiter.reset("1.2.3.4");
    expect(limiter.check("1.2.3.4", 2000).allowed).toBe(true);
  });
});

describe("getClientIp", () => {
  test("mengambil IP pertama dari x-forwarded-for", () => {
    const req = new Request("http://localhost", {
      headers: { "x-forwarded-for": "1.2.3.4, 5.6.7.8" },
    });
    expect(getClientIp(req)).toBe("1.2.3.4");
  });

  test("fallback unknown tanpa header", () => {
    const req = new Request("http://localhost");
    expect(getClientIp(req)).toBe("unknown");
  });
});
