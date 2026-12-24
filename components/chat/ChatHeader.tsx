"use client";

import { Menu, RotateCcw, Sparkles } from "lucide-react";

interface RelationshipBadge {
  closeness: number;
  mood: string;
}

interface ChatHeaderProps {
  relationship?: RelationshipBadge | null;
  onReset?: () => void;
  onOpenSessions: () => void;
  onOpenInspector: () => void;
}

export function ChatHeader({
  relationship,
  onReset,
  onOpenSessions,
  onOpenInspector,
}: ChatHeaderProps) {
  return (
    <header className="flex h-14 shrink-0 items-center justify-between border-b border-zinc-800 bg-zinc-950/80 px-3 backdrop-blur-md sm:px-4">
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          onClick={onOpenSessions}
          className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 lg:hidden"
          aria-label="Buka daftar sesi"
          >
          <Menu className="h-5 w-5" />
        </button>

        <div className="flex min-w-0 items-center gap-2.5">
          <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-500/20 text-sm font-semibold text-rose-300 ring-1 ring-rose-500/30">
            L
            <span className="absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-zinc-950" />
          </div>
          <div className="min-w-0 leading-tight">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-sm font-semibold text-zinc-100">Laura</h1>
              {relationship && (
      <span className="truncate rounded-full border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] font-medium text-zinc-300">
        {relationship.closeness}/100 · {relationship.mood}
      </span>
    )}
            </div>
            <p className="truncate text-[11px] text-zinc-400">Online · Proactive aktif</p>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        {onReset && (
      <button
        type="button"
        onClick={onReset}
        className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
        >
        <RotateCcw className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Reset chat</span>
      </button>
    )}

        <button
          type="button"
          onClick={onOpenInspector}
          className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 xl:hidden"
          >
          <Sparkles className="h-3.5 w-3.5 text-amber-400" />
          <span>Info</span>
        </button>
      </div>
    </header>
  );
}
