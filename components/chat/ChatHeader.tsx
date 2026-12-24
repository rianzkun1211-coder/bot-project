"use client";

import { Menu, Sparkles } from "lucide-react";

interface ChatHeaderProps {
  onOpenSessions: () => void;
  onOpenInspector: () => void;
}

export function ChatHeader({ onOpenSessions, onOpenInspector }: ChatHeaderProps) {
  return (
    <header className="flex h-14 shrink-0 items-center justify-between border-b border-zinc-800 bg-zinc-950/80 px-3 backdrop-blur-md sm:px-4">
      <div className="flex items-center gap-2.5">
        <button
          onClick={onOpenSessions}
          className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 lg:hidden"
          aria-label="Buka daftar sesi"
          >
          <Menu className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-2.5">
          <div className="relative flex h-9 w-9 items-center justify-center rounded-full bg-rose-500/20 text-sm font-semibold text-rose-300 ring-1 ring-rose-500/30">
            L
            <span className="absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-zinc-950" />
          </div>
          <div className="leading-tight">
            <h1 className="text-sm font-semibold text-zinc-100">Laura</h1>
            <p className="text-[11px] text-zinc-400">Online · Proactive aktif</p>
          </div>
        </div>
      </div>

      <button
        onClick={onOpenInspector}
        className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 xl:hidden"
        >
        <Sparkles className="h-3.5 w-3.5 text-amber-400" />
        <span>Info</span>
      </button>
    </header>
  );
}
