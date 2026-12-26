import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getClientIp, loginRateLimiter } from "@/lib/rate-limit";

const COOKIE_NAME = "laura_auth";

function signToken(payload: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(payload).digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function POST(req: Request) {
  try {
    const { pin } = await req.json();
    const expectedPin = process.env.APP_ACCESS_KEY;
    const secret = process.env.AUTH_COOKIE_SECRET;

    if (!expectedPin || !secret) {
      return NextResponse.json(
        { error: "Konfigurasi auth di server belum lengkap." },
        { status: 500 }
      );
    }

    // Rate limit per IP: PIN pendek gampang di-brute-force kalau
    // percobaan salah tidak dibatasi.
    const clientIp = getClientIp(req);
    const decision = loginRateLimiter.check(clientIp);
    if (!decision.allowed) {
      return NextResponse.json(
        { error: "Terlalu banyak percobaan login. Coba lagi nanti." },
        {
          status: 429,
          headers: { "Retry-After": String(decision.retryAfterSeconds) },
        }
      );
    }

    if (
      typeof pin !== "string" ||
      pin.length > 128 ||
      !safeEqual(pin.trim(), expectedPin)
    ) {
      loginRateLimiter.recordFailure(clientIp);
      return NextResponse.json({ error: "PIN salah." }, { status: 401 });
    }
    loginRateLimiter.reset(clientIp);

    const exp = Date.now() + 1000 * 60 * 60 * 24 * 14; // 14 hari
    const payload = `v1.${exp}`;
    const sig = signToken(payload, secret);
    const token = `${payload}.${sig}`;

    const res = NextResponse.json({ ok: true });
    res.cookies.set(COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
    });

    return res;
  } catch {
    return NextResponse.json({ error: "Request tidak valid." }, { status: 400 });
  }
}
