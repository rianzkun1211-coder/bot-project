"use client";

import { Plus, X } from "lucide-react";

export function SessionSidebar({ onClose }: { onClose?: () => void }) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between border-b border-zinc-800 px-4">
        <span className="text-sm font-semibold tracking-tight">Sesi Obrolan</span>
        {onClose && (
      <button
        onClick={onClose}
        className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
        >
        <X className="h-4 w-4" />
      </button>
    )}
      </div>

      <div className="p-3">
        <button className="flex w-full items-center justify-center gap-2 rounded-lg bg-zinc-100 px-3 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-white">
          <Plus className="h-4 w-4" />
          Sesi Baru
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-4">
        <p className="px-2 py-6 text-center text-xs text-zinc-500">
          Daftar sesi akan dimuat di sini.
        </p>
      </div>

      <div className="border-t border-zinc-800 p-3 text-xs text-zinc-400">
        <div className="flex items-center justify-between">
          <span>Status Proaktif</span>
          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-400">
            Aktif
          </span>
        </div>
      </div>
    </div>
  );
}
