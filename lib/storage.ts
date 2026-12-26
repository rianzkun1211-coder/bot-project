/**
 * Akses Supabase Storage untuk foto chat.
 *
 * Di database, `messages.image_url` menyimpan *storage path*
 * (mis. "<sessionId>/1234-uuid.jpg"), bukan URL yang bisa langsung
 * dipasang ke <img>. Bucket-nya privat, jadi untuk ditampilkan path itu
 * harus ditukar jadi signed URL dulu. File ini memusatkan logika itu
 * yang sebelumnya tersebar di route upload dan chat.
 */

import { isSafeStoragePath } from "@/lib/validation";

export const CHAT_IMAGES_BUCKET = "chat-images";

export function getSupabaseStorageConfig() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return { url: url.replace(/\/$/, ""), serviceKey };
}

/** Encode tiap segmen path, tapi pertahankan "/" sebagai pemisah folder. */
export function encodeStoragePath(storagePath: string): string {
  return storagePath.split("/").map(encodeURIComponent).join("/");
}

// Signed URL berlaku 7 hari; cache di memori proses supaya sync riwayat
// tiap 60 detik tidak menandatangani ulang foto yang sama terus-menerus.
// Cache hilang saat instance serverless berganti, itu tidak masalah.
const signedUrlCache = new Map<string, { url: string; validUntil: number }>();
const DEFAULT_EXPIRES_IN_SECONDS = 60 * 60 * 24 * 7; // 7 hari

export async function signStoragePath(
  storagePath: string,
  expiresInSeconds: number = DEFAULT_EXPIRES_IN_SECONDS
): Promise<string | null> {
  if (!isSafeStoragePath(storagePath)) return null;
  const cached = signedUrlCache.get(storagePath);
  if (cached && cached.validUntil > Date.now()) return cached.url;

  const cfg = getSupabaseStorageConfig();
  if (!cfg) return null;

  try {
    const res = await fetch(
      `${cfg.url}/storage/v1/object/sign/${CHAT_IMAGES_BUCKET}/${encodeStoragePath(storagePath)}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.serviceKey}`,
          apikey: cfg.serviceKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ expiresIn: expiresInSeconds }),
      }
    );
    if (!res.ok) return null;

    const data = await res.json().catch(() => null);
    if (!data?.signedURL) return null;

    const signedUrl = data.signedURL.startsWith("http")
      ? data.signedURL
      : `${cfg.url}/storage/v1${data.signedURL}`;

    // Berhenti memakai cache 1 jam sebelum URL-nya benar-benar kedaluwarsa.
    const validForMs = Math.max(0, expiresInSeconds - 3600) * 1000;
    signedUrlCache.set(storagePath, {
      url: signedUrl,
      validUntil: Date.now() + validForMs,
    });
    return signedUrl;
  } catch (err) {
    console.error("Failed to sign storage path:", err);
    return null;
  }
}

export type DownloadedImage = { mimeType: string; base64: string };

/** Unduh foto dari storage untuk dikirim ke model sebagai inline data. */
export async function downloadStorageImage(
  storagePath: string
): Promise<DownloadedImage | null> {
  if (!isSafeStoragePath(storagePath)) return null;
  const cfg = getSupabaseStorageConfig();
  if (!cfg) return null;

  try {
    const res = await fetch(
      `${cfg.url}/storage/v1/object/authenticated/${CHAT_IMAGES_BUCKET}/${encodeStoragePath(storagePath)}`,
      {
        headers: {
          Authorization: `Bearer ${cfg.serviceKey}`,
          apikey: cfg.serviceKey,
        },
      }
    );
    if (!res.ok) return null;

    const contentType = res.headers.get("content-type") || "image/jpeg";
    const mimeType = contentType.split(";")[0].trim().toLowerCase();
    if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType)) return null;

    const arrayBuffer = await res.arrayBuffer();
    return { mimeType, base64: Buffer.from(arrayBuffer).toString("base64") };
  } catch (err) {
    console.error("Failed to download storage image:", err);
    return null;
  }
}
