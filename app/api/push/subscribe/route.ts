import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { getVapidPublicKey } from "@/lib/push";

/** Kunci publik VAPID untuk client saat subscribe. */
export async function GET() {
  const publicKey = getVapidPublicKey();
  if (!publicKey) {
    return NextResponse.json(
      { error: "Web push belum dikonfigurasi di server." },
      { status: 503 }
    );
  }
  return NextResponse.json({ publicKey });
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const endpoint = body?.endpoint;
    const p256dh = body?.keys?.p256dh;
    const auth = body?.keys?.auth;
    if (
      typeof endpoint !== "string" ||
      !endpoint.startsWith("https://") ||
      typeof p256dh !== "string" ||
      typeof auth !== "string"
    ) {
      return NextResponse.json(
        { error: "Subscription tidak valid." },
        { status: 400 }
      );
    }
    await pool.query(
      `insert into push_subscriptions (endpoint, p256dh, auth)
       values ($1, $2, $3)
       on conflict (endpoint)
       do update set p256dh = excluded.p256dh, auth = excluded.auth`,
      [endpoint, p256dh, auth]
    );
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Push subscribe error:", error);
    return NextResponse.json(
      { error: "Gagal menyimpan subscription." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const endpoint = body?.endpoint;
    if (typeof endpoint !== "string") {
      return NextResponse.json(
        { error: "endpoint wajib diisi." },
        { status: 400 }
      );
    }
    await pool.query("delete from push_subscriptions where endpoint = $1", [
      endpoint,
    ]);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Push unsubscribe error:", error);
    return NextResponse.json(
      { error: "Gagal menghapus subscription." },
      { status: 500 }
    );
  }
}
