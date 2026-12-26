-- ============================================================================
-- Ruang Laura — skema database (Postgres / Supabase)
-- ============================================================================
-- File ini adalah rekonstruksi skema dari query yang dipakai kode
-- (app/api/**, lib/**), ditulis supaya project ini bisa dibangun ulang
-- dari nol: project Supabase baru, database kosong, jalankan file ini
-- sekali di SQL Editor, selesai.
--
-- Sifatnya idempotent: aman dijalankan ulang, dan aman dijalankan di
-- database yang tabelnya sudah ada (tidak menghapus data apa pun).
-- Catatan: kalau database live-mu punya tipe kolom yang sedikit berbeda
-- dari tebakan di sini (mis. sessions.id bukan uuid), file ini tidak
-- akan mengubahnya — `create table if not exists` melewati tabel yang
-- sudah ada. Anggap file ini dokumentasi + resep setup baru, bukan
-- migrasi yang memaksa database lama berubah.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- sessions: satu baris per sesi obrolan.
-- summary / summary_updated_at diisi lib/summary.ts.
-- ----------------------------------------------------------------------------
create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'Curhat Bot',
  summary text,
  summary_updated_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.sessions add column if not exists summary text;
alter table public.sessions add column if not exists summary_updated_at timestamptz;

-- ----------------------------------------------------------------------------
-- messages: semua pesan user & Laura.
-- id bigint identity supaya urutan pesan stabil dan perbandingan
-- "pesan setelah pesan X" (edit & retry) cukup pakai id > / id <=.
-- image_url menyimpan storage path (bukan URL), mis. "<sessionId>/....jpg";
-- signed URL dibuat saat dibaca, lihat lib/storage.ts.
-- is_proactive menandai pesan yang Laura kirim duluan.
-- ----------------------------------------------------------------------------
create table if not exists public.messages (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.sessions (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  image_url text,
  is_proactive boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.messages add column if not exists image_url text;
alter table public.messages add column if not exists is_proactive boolean not null default false;

create index if not exists messages_session_id_id_idx
  on public.messages (session_id, id);

-- Untuk hitung kuota proaktif harian di route cron.
create index if not exists messages_proactive_idx
  on public.messages (session_id, created_at)
  where is_proactive = true;

-- ----------------------------------------------------------------------------
-- user_memories: fakta personal tentang user hasil ekstraksi otomatis
-- (lib/memory-extractor.ts). Unik per (category, key) karena upsert-nya
-- memakai `on conflict (category, key)`.
-- ----------------------------------------------------------------------------
create table if not exists public.user_memories (
  id bigint generated always as identity primary key,
  category text not null,
  key text not null,
  content text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (category, key)
);

-- Kalau tabelnya sudah ada dari sebelum file ini ditulis, pastikan
-- unique index untuk on conflict tetap tersedia. (Gagal kalau ada
-- duplikat (category, key) — bersihkan dulu duplikatnya, baru ulangi.)
create unique index if not exists user_memories_category_key_idx
  on public.user_memories (category, key);

-- ----------------------------------------------------------------------------
-- relationship_state: satu baris tunggal id = 'default'.
-- closeness 0-100, mood tersimpan, jeda interaksi terakhir, plus state
-- proaktif (terakhir kirim + pause dari trigger word).
-- ----------------------------------------------------------------------------
create table if not exists public.relationship_state (
  id text primary key default 'default',
  closeness integer not null default 10 check (closeness >= 0 and closeness <= 100),
  mood text not null default 'tsundere_guarded',
  last_interaction_at timestamptz not null default now(),
  last_proactive_at timestamptz,
  proactive_paused_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.relationship_state add column if not exists last_proactive_at timestamptz;
alter table public.relationship_state add column if not exists proactive_paused_until timestamptz;

insert into public.relationship_state (id)
values ('default')
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- Row Level Security
-- App ini mengakses database lewat koneksi langsung (DATABASE_URL) dan
-- Supabase Storage lewat service role key, dua-duanya dari server.
-- Tidak ada akses dari browser memakai anon key, jadi RLS diaktifkan
-- tanpa policy: tabel-tabel ini tertutup untuk API publik Supabase,
-- sementara koneksi server tetap jalan.
-- Kalau DATABASE_URL-mu memakai role non-owner yang tunduk pada RLS,
-- lewati blok ini atau tambahkan policy yang sesuai.
-- ----------------------------------------------------------------------------
alter table public.sessions enable row level security;
alter table public.messages enable row level security;
alter table public.user_memories enable row level security;
alter table public.relationship_state enable row level security;

-- ----------------------------------------------------------------------------
-- Storage bucket untuk foto chat (privat; diakses via signed URL).
-- Blok ini hanya jalan di Supabase (skema `storage` ada); di Postgres
-- biasa blok ini dilewati diam-diam.
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    execute $sql$
      insert into storage.buckets (id, name, public)
      values ('chat-images', 'chat-images', false)
      on conflict (id) do nothing
    $sql$;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- Web push subscriptions (Fase 7). Satu baris per perangkat/browser.
-- ----------------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  endpoint text primary key,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
