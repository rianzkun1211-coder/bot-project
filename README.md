# Ruang Laura

Web app companion AI pribadi, satu user: **Laura**, teman masa kecil
tsundere yang ingat obrolan, punya mood dan tingkat kedekatan yang
berubah, sadar waktu WIB, dan kadang menyapa duluan.

Project pribadi hasil vibecoding — dibuat untuk dipakai sendiri,
bukan produk publik. README ini ditulis supaya project-nya bisa
dibangun ulang dari nol oleh pemiliknya di masa depan.

## Fitur

- Chat streaming dengan persona Laura (`lib/prompts/laura.ts`),
  sadar jam & jeda waktu WIB, bahasa aku/kamu.
- Kirim foto: di-upload ke Supabase Storage (bucket privat
  `chat-images`), ditampilkan lewat signed URL, dan ikut dibaca model.
- Memori jangka panjang: fakta personal tentang user diekstrak otomatis
  ke `user_memories` dan disuntikkan ke prompt.
- Ringkasan sesi otomatis (`lib/summary.ts`) yang ikut jadi konteks
  obrolan berikutnya dan tampil di panel Inspector.
- Relationship state: closeness 0–100 + mood tersimpan, digabung
  auto-mood dari jam WIB dan lama user menghilang (`lib/mood.ts`).
- Pesan proaktif: Laura menyapa duluan maksimal 2x sehari dengan
  aturan jam tenang, cooldown, dan pause trigger word
  ("selamat tidur", "lagi otw", ...). Detailnya di
  [docs/PROACTIVE.md](docs/PROACTIVE.md).
- Edit pesan + regenerasi balasan, hapus pesan, retry balasan gagal,
  pencarian pesan, login PIN satu user.

## Stack

- Next.js (App Router) + React + Tailwind CSS 4, package manager Bun
- Google Gemini (`gemini-3.5-flash-lite`) via `@google/genai`
- Postgres / Supabase (database + storage), akses via `pg`
- Deploy di Vercel (Hobby) + cron-job.org sebagai alarm proaktif
  tiap jam — lihat [docs/PROACTIVE.md](docs/PROACTIVE.md)

## Menjalankan lokal

Prasyarat: [Bun](https://bun.sh), project Supabase, API key Gemini.

```bash
bun install
cp .env.example .env.local   # lalu isi nilainya, lihat komentar di file itu
```

Siapkan database: buka Supabase SQL Editor, jalankan isi
[`supabase/schema.sql`](supabase/schema.sql) sekali. Itu membuat empat
tabel (`sessions`, `messages`, `user_memories`, `relationship_state`),
index, baris relationship awal, dan bucket storage `chat-images`.
Skemanya idempotent, aman dijalankan ulang.

```bash
bun run dev        # http://localhost:3000
bun test           # tes logika murni (proactive, mood, summary, waktu)
bun run typecheck  # tsc --noEmit
bun run lint
bun run build
```

Login memakai PIN dari `APP_ACCESS_KEY`.

## Environment variables

Semua variabel yang dipakai kode terdaftar dan dijelaskan di
[`.env.example`](.env.example): `APP_ACCESS_KEY`, `AUTH_COOKIE_SECRET`,
`CRON_SECRET`, `DATABASE_URL`, `GEMINI_API_KEY`, `SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`.

Catatan keamanan: ini app satu user dengan satu PIN sebagai pintu
masuk. `SUPABASE_SERVICE_ROLE_KEY` dan secret lain hanya boleh ada di
server (env Vercel / `.env.local`), tidak pernah di kode client.

## Deploy

1. Import repo ini ke Vercel, isi semua environment variables di atas.
2. `vercel.json` sudah berisi cron harian 07.00 WIB sebagai fallback
   sapaan pagi. Di plan Hobby cron bawaan Vercel memang cuma boleh
   sekali sehari — jangan diubah jadi hourly, deployment akan gagal.
3. Untuk pengecekan proaktif tiap jam, pasang pinger eksternal gratis
   mengikuti [docs/PROACTIVE.md](docs/PROACTIVE.md), termasuk cara
   ngetes keputusan Laura tanpa mengirim pesan (`?dryRun=1`).

## Peta kode

| Lokasi | Isi |
| --- | --- |
| `app/page.tsx` | UI chat utama (state, streaming, search, edit) |
| `app/api/chat` | Kirim pesan, streaming balasan, retry, pekerjaan latar via `after()` |
| `app/api/cron/proactive-message` | Endpoint alarm proaktif (+ `dryRun`) |
| `app/api/sessions` | Muat riwayat sesi terakhir (foto sebagai signed URL) |
| `app/api/messages/[id]` | Hapus / edit pesan + regenerasi |
| `app/api/upload` | Upload foto ke Supabase Storage |
| `lib/prompts/laura.ts` | Persona & lore Laura |
| `lib/proactive.ts` | Aturan keputusan pesan proaktif (fungsi murni, ada tesnya) |
| `lib/mood.ts` | Auto-mood + label mood untuk UI |
| `lib/relationship.ts` | Closeness/mood tersimpan + konteks prompt |
| `lib/summary.ts` + `lib/summary-policy.ts` | Ringkasan sesi & kapan diperbarui |
| `lib/memory-extractor.ts` | Ekstraksi fakta personal ke `user_memories` |
| `lib/context.ts` | Konteks waktu WIB + injeksi memori user |
| `lib/sessions.ts` | Query sesi: daftar, sesi teraktif, judul otomatis |
| `lib/storage.ts` | Signed URL & download foto dari Supabase Storage |
| `lib/time.ts` | Helper waktu WIB bersama |
| `supabase/schema.sql` | Skema database lengkap, idempotent |
| `tests/logic.test.ts` | Tes `bun test` untuk logika murni |

## Catatan

- Banyak sesi: "Sesi Baru" di sidebar membuat sesi kosong, klik sesi
  lain untuk berpindah, ikon tong sampah menghapus sesi. Judul sesi
  otomatis diambil dari pesan pertama. Pesan proaktif dan ringkasan
  Inspector mengikuti sesi yang terakhir beraktivitas / sedang dibuka.
- Aturan proaktif semua terkumpul di `PROACTIVE_RULES`
  (`lib/proactive.ts`) — tuning frekuensi/nada cukup ubah angka di sana,
  lalu `bun test`.
