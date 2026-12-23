import { pool } from "@/lib/db";

export function formatTimeGap(lastCreatedAt: Date | string | null): string {
  if (!lastCreatedAt) return "Ini pesan pertama di sesi ini.";

  const diffMs = Date.now() - new Date(lastCreatedAt).getTime();
  const diffMin = Math.floor(diffMs / 60000);
  const diffHour = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHour / 24);

  if (diffMin < 2) return "Baru saja (kurang dari 2 menit lalu).";
  if (diffMin < 60) return `${diffMin} menit yang lalu.`;
  if (diffHour < 24) return `${diffHour} jam yang lalu.`;
  return `${diffDay} hari yang lalu.`;
}

export function buildTimeContext(
  lastUserMessageCreatedAt: Date | string | null
): string {
  const nowWib = new Date().toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  return `
[Konteks Waktu]
- Waktu sekarang: ${nowWib} WIB
- Jeda sejak pesan terakhir user: ${formatTimeGap(lastUserMessageCreatedAt)}
Aturan: Gunakan informasi waktu ini secara natural hanya jika relevan (misalnya saat user baru muncul setelah lama menghilang atau ngobrol terlalu malam). Jangan menyebutkannya seperti robot.
`.trim();
}

export async function getUserMemoryContext(limit = 30): Promise<string> {
  try {
    const { rows } = await pool.query(
      `SELECT category, key, content
       FROM user_memories
       ORDER BY category, key
       LIMIT $1`,
      [limit]
    );

    if (rows.length === 0) return "";

    const lines = rows.map(
      (r: { category: string; content: string }) =>
        `- [${r.category}] ${r.content}`
    );
    return `\n\nInformasi tentang user yang sedang ngobrol denganmu:\n${lines.join("\n")}`;
  } catch (err) {
    console.error("Failed to load user memories:", err);
    return "";
  }
}
