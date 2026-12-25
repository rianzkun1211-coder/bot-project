# Pesan Proaktif Laura

## Cara mikirnya

Ada dua peran yang sengaja dipisah:

1. **Alarm** — yang mengetuk endpoint `GET /api/cron/proactive-message`
   tiap jam. Alarm tidak memutuskan apa-apa.
2. **Keputusan** — `decideProactive()` di `lib/proactive.ts`. Fungsi murni:
   dikasih jam WIB, lama user idle, riwayat proaktif hari ini, dan status
   pause; keluarannya `send` (plus jenis trigger) atau `skip` (plus alasan).

Karena keputusannya fungsi murni, perilakunya bisa dites tanpa database
dan tanpa membakar token Gemini: `bun test`.

## Aturan saat ini

Semua angka ada di `PROACTIVE_RULES` (`lib/proactive.ts`), ubah di sana saja.

| Aturan | Nilai |
| --- | --- |
| Jam tenang | 23.00–06.59 WIB, tidak pernah nyapa duluan |
| Sapaan pagi | 07.00–09.59 WIB, asal user idle ≥ 2 jam (tidak baru ngobrol) |
| Celetukan idle | user idle ≥ 4 jam (`short_idle`), ≥ 12 jam (`medium_idle`), ≥ 24 jam (`long_idle`) |
| Maksimal per hari | 2 pesan proaktif per hari kalender WIB |
| Jeda antar proaktif | minimal 6 jam |
| Pause trigger word | "selamat tidur" (8 jam), "lagi di jalan" / "lagi otw" / "lagi sibuk, lagi kelas" (3 jam), dibatalkan "aku kembali" |

Contoh sehari: Laura menyapa jam 07.00, kamu membalas jam 10.00 lalu
hilang. Cek jam 16.00 melihat idle 6 jam, proaktif terakhir 9 jam lalu,
baru 1x hari ini → Laura boleh menyapa lagi dengan nada `short_idle`.
Kalau kamu tidak membalas sama sekali, nada cek berikutnya naik kelas
ke `medium_idle` / `long_idle`, tetap dibatasi maksimal 2x sehari.

Dua ping yang datang bersamaan tidak akan menghasilkan dua pesan:
route mengklaim slot lewat update atomik ke `last_proactive_at` sebelum
memanggil Gemini, dan klaim dikembalikan kalau generate/insert gagal.

## Kenapa butuh pinger eksternal (Vercel Hobby)

Cron bawaan Vercel di plan Hobby hanya boleh jalan **sekali sehari**;
jadwal lebih sering dari itu membuat deployment gagal. Jadi:

- `vercel.json` tetap cron harian `0 0 * * *` (07.00 WIB) sebagai fallback
  sapaan pagi. **Jangan** diubah jadi hourly.
- Pengecekan tiap jam dilakukan layanan cron eksternal gratis
  (mis. cron-job.org) yang mengetuk endpoint yang sama.

### Setup pinger eksternal

1. Buat job baru di layanan cron pilihanmu.
2. URL: `https://<domain-kamu>/api/cron/proactive-message`
3. Jadwal: tiap jam, menit 0. Zona waktu tidak kritis karena tiap jam
   tetap tiap jam; pakai Asia/Jakarta kalau tersedia biar gampang dibaca.
4. Tambahkan header: `Authorization: Bearer <CRON_SECRET>`
   (nilai yang sama dengan env `CRON_SECRET` di Vercel).
5. Method GET, tanpa body.

Catatan keamanan yang jujur: `CRON_SECRET` jadi tersimpan juga di layanan
pinger. Secret ini hanya menjaga endpoint proaktif — kalau bocor, orang
lain paling bisa memicu pengecekan, dan aturan di atas tetap membatasi
Laura maksimal 2 pesan/hari. Kalau ragu, rotasi `CRON_SECRET` di Vercel
dan di pinger. Alternatifnya, kalau dashboard Vercel-mu sudah menawarkan
**Schedules** (pengganti Cron Jobs, masih beta), jadwal hourly bisa
dipindah ke sana dan pinger eksternal tidak diperlukan.

Ping ganda dari cron Vercel + pinger di jam yang sama aman: yang kedua
akan kena cooldown / klaim atomik dan berhenti dengan `skipped`.

## Ngetes tanpa mengirim pesan

Mode `dryRun` mengembalikan keputusan + alasannya + input yang dipakai,
tanpa memanggil Gemini dan tanpa menulis ke database:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" \
  "https://<domain-kamu>/api/cron/proactive-message?dryRun=1"
```

Respons `skip` biasa juga selalu membawa alasan, contoh:

```json
{ "skipped": "cooldown", "detail": "Pesan proaktif terakhir baru 3.0 jam lalu (jeda minimal 6 jam)." }
```

## Asumsi database

Kode ini mengasumsikan skema yang sudah dipakai kode sebelumnya:
baris `relationship_state` dengan `id = 'default'`, kolom
`messages.is_proactive` dan `messages.created_at`, serta
`sessions.summary` / `sessions.summary_updated_at`. Tidak ada migrasi
baru yang dibutuhkan.
