/**
 * Validasi input bersama untuk route API.
 *
 * Tujuannya bukan cuma menolak request jahat, tapi juga memastikan
 * request yang rusak berhenti dengan 400/413 yang jelas, bukan
 * meledak jadi 500 dari database atau storage.
 */

/** Batas panjang pesan teks user. Longgar untuk curhat, cukup untuk menolak payload raksasa. */
export const MAX_MESSAGE_CHARS = 4000;

/**
 * Batas panjang data URL gambar (base64). Foto maksimum 6 MiB di route
 * upload; base64-nya sekitar 8,4 juta karakter, jadi batas ini memberi
 * sedikit ruang untuk prefix "data:image/...;base64,".
 */
export const MAX_IMAGE_DATA_URL_CHARS = 8_500_000;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** sessionId di database adalah uuid; selain itu pasti bukan sesi yang sah. */
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

const STORAGE_FILENAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * Storage path yang sah bentuknya selalu "<sessionId>/<nama-file>".
 * Menolak "..", path absolut, segmen kosong, dan karakter aneh supaya
 * path dari client tidak bisa menunjuk ke luar folder sesinya.
 */
export function isSafeStoragePath(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const segments = value.split("/");
  if (segments.length !== 2) return false;
  const [folder, filename] = segments;
  return (
    isUuid(folder) &&
    STORAGE_FILENAME_RE.test(filename) &&
    !filename.includes("..")
  );
}

/** Storage path hanya boleh dipakai untuk sesi pemilik foldernya. */
export function isStoragePathForSession(
  value: unknown,
  sessionId: unknown
): value is string {
  return (
    isSafeStoragePath(value) &&
    isUuid(sessionId) &&
    value.split("/")[0].toLowerCase() === sessionId.toLowerCase()
  );
}
