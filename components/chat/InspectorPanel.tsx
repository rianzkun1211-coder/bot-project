"use client";

import { X } from "lucide-react";

export function InspectorPanel({ onClose }: { onClose?: () => void }) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between border-b border-zinc-800 px-4">
        <span className="text-sm font-semibold tracking-tight">State {"&"} Memori</span>
        {onClose && (
      <button
        onClick={onClose}
        className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
        >
        <X className="h-4 w-4" />
      </button>
    )}
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
        <section className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
          <h2 className="mb-1 font-medium text-zinc-200">Mood {"&"} Relationship</h2>
          <p className="text-zinc-400">Belum tersambung ke API state.</p>
        </section>

        <section className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
          <h2 className="mb-1 font-medium text-zinc-200">Ringkasan Sesi</h2>
          <p className="text-zinc-400">Belum ada ringkasan untuk sesi ini.</p>
        </section>

        <section className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
          <h2 className="mb-1 font-medium text-zinc-200">User Memories</h2>
          <p className="text-zinc-400">Daftar fakta yang diekstrak Laura akan muncul di sini.</p>
        </section>
      </div>
    </div>
  );
}
