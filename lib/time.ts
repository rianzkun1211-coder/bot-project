/**
 * Helper waktu WIB (Asia/Jakarta) yang dipakai bersama.
 *
 * Sebelumnya logika ini tersebar dan diduplikasi di beberapa file
 * (lib/context.ts, route cron, app/page.tsx). File ini murni (pure):
 * tidak mengakses database atau jaringan, jadi aman diimpor dari
 * server maupun client dan gampang dites.
 */

export const WIB_TIME_ZONE = "Asia/Jakarta";

export type WibParts = {
  /** "2026-12-26" dalam kalender WIB */
  dateKey: string;
  /** Jam 0-23 dalam WIB */
  hour: number;
  /** Menit 0-59 dalam WIB */
  minute: number;
};

export function getWibParts(date: Date = new Date()): WibParts {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: WIB_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  // Intl bisa menghasilkan jam "24" untuk tengah malam di sebagian runtime.
  const hour = Number(map.hour) % 24;

  return {
    dateKey: `${map.year}-${map.month}-${map.day}`,
    hour,
    minute: Number(map.minute),
  };
}

export function getWibHour(date: Date = new Date()): number {
  return getWibParts(date).hour;
}

/** Awal hari kalender WIB yang memuat `date`, sebagai instant UTC. */
export function startOfWibDay(date: Date = new Date()): Date {
  return new Date(`${getWibParts(date).dateKey}T00:00:00+07:00`);
}

/** Selisih jam dari `from` sampai `to` (boleh negatif kalau `from` di masa depan). */
export function hoursBetween(from: Date | string, to: Date = new Date()): number {
  return (to.getTime() - new Date(from).getTime()) / 3_600_000;
}
