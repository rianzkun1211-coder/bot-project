import { sendNotification, setVapidDetails } from "web-push";
import { pool } from "@/lib/db";

/**
 * Web push untuk pesan proaktif Laura.
 *
 * Butuh tiga env var: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY,
 * VAPID_SUBJECT (mis. "mailto:kamu@example.com"). Generate sekali
 * dengan `bunx web-push generate-vapid-keys`. Tanpa env itu, semua
 * fungsi di sini diam saja — app tetap jalan seperti sebelumnya.
 */

export function getVapidPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY || null;
}

function configure(): boolean {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  if (!publicKey || !privateKey || !subject) return false;
  setVapidDetails(subject, publicKey, privateKey);
  return true;
}

type StoredSubscription = {
  endpoint: string;
  p256dh: string;
  auth: string;
};

/**
 * Kirim notifikasi ke semua perangkat yang terdaftar. Subscription
 * yang sudah mati (404/410 dari push service) dibersihkan.
 * Kegagalan push tidak boleh menjatuhkan pengirimnya (cron proaktif).
 */
export async function sendPushToAll(payload: {
  title: string;
  body: string;
  url?: string;
}): Promise<{ sent: number; removed: number }> {
  if (!configure()) return { sent: 0, removed: 0 };

  let rows: StoredSubscription[] = [];
  try {
    const res = await pool.query(
      "select endpoint, p256dh, auth from push_subscriptions"
    );
    rows = res.rows;
  } catch (err) {
    // Tabel belum dibuat / DB bermasalah: lewati saja.
    console.error("Push subscriptions unavailable:", err);
    return { sent: 0, removed: 0 };
  }

  let sent = 0;
  let removed = 0;
  await Promise.all(
    rows.map(async (row) => {
      try {
        await sendNotification(
          {
            endpoint: row.endpoint,
            keys: { p256dh: row.p256dh, auth: row.auth },
          },
          JSON.stringify(payload)
        );
        sent += 1;
      } catch (err) {
        const status = (err as { statusCode?: number })?.statusCode;
        if (status === 404 || status === 410) {
          removed += 1;
          await pool
            .query("delete from push_subscriptions where endpoint = $1", [
              row.endpoint,
            ])
            .catch(() => {});
        } else {
          console.error("Push send failed:", err);
        }
      }
    })
  );
  return { sent, removed };
}
