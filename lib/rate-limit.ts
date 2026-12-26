/**
 * Rate limiter sederhana berbasis memori proses.
 *
 * Catatan jujur soal serverless: memori ini per-instance, jadi batasnya
 * "best effort" — penyerang yang menyebar request ke banyak instance
 * bisa melewatinya sebagian. Untuk app pribadi satu user di Vercel
 * Hobby ini tetap jauh lebih baik daripada tidak ada batas sama sekali:
 * brute force PIN dari satu sumber akan melambat drastis. Kalau suatu
 * hari butuh yang kedap, pindahkan hitungannya ke database.
 */

export type RateLimitDecision = {
  allowed: boolean;
  /** Detik sampai boleh mencoba lagi; 0 kalau allowed. */
  retryAfterSeconds: number;
};

export function createRateLimiter(options: {
  maxFailures: number;
  windowMs: number;
}) {
  const failures = new Map<string, number[]>();

  function prune(key: string, now: number): number[] {
    const cutoff = now - options.windowMs;
    const kept = (failures.get(key) ?? []).filter((t) => t > cutoff);
    if (kept.length === 0) failures.delete(key);
    else failures.set(key, kept);
    return kept;
  }

  return {
    check(key: string, now: number = Date.now()): RateLimitDecision {
      const recent = prune(key, now);
      if (recent.length < options.maxFailures) {
        return { allowed: true, retryAfterSeconds: 0 };
      }
      const oldest = recent[0];
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + options.windowMs - now) / 1000)
      );
      return { allowed: false, retryAfterSeconds };
    },
    recordFailure(key: string, now: number = Date.now()): void {
      const recent = prune(key, now);
      recent.push(now);
      failures.set(key, recent);
    },
    reset(key: string): void {
      failures.delete(key);
    },
  };
}

/** Login PIN: maksimal 5 kegagalan per IP dalam 15 menit. */
export const loginRateLimiter = createRateLimiter({
  maxFailures: 5,
  windowMs: 15 * 60 * 1000,
});

/** Ambil IP client dari header proxy (Vercel mengisi x-forwarded-for). */
export function getClientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}
