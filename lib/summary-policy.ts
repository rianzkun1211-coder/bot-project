/**
 * Kapan ringkasan sesi perlu diperbarui.
 *
 * Versi lama memakai syarat "total pesan persis kelipatan 20". Itu rapuh:
 * sekali momennya kelewat (mis. generate gagal, atau jumlah pesan lompat
 * karena edit/hapus), ringkasan tidak akan pernah jalan sampai kelipatan
 * berikutnya. Versi ini bertanya hal yang sebenarnya penting: "sudah ada
 * cukup pesan baru sejak ringkasan terakhir?"
 */

export const SUMMARY_MIN_MESSAGES = 20;
export const SUMMARY_REFRESH_EVERY = 20;

export function shouldUpdateSummary(params: {
  /** Total pesan di sesi ini */
  totalMessages: number;
  /** Pesan yang masuk setelah ringkasan terakhir dibuat */
  messagesSinceSummary: number;
  /** Apakah sesi ini sudah punya ringkasan */
  hasSummary: boolean;
}): boolean {
  if (params.totalMessages < SUMMARY_MIN_MESSAGES) return false;
  if (!params.hasSummary) return true;
  return params.messagesSinceSummary >= SUMMARY_REFRESH_EVERY;
}
