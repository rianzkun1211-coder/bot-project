"use client";

import { useEffect, useState } from "react";
import { Menu, RotateCcw, Sparkles } from "lucide-react";
import { getPresence, type Presence } from "@/lib/presence";
import { formatMoodLabel } from "@/lib/mood";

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
  const [presence, setPresence] = useState<Presence | null>(null);

  useEffect(() => {
    const refresh = () => setPresence(getPresence());
    refresh();
    const timer = window.setInterval(refresh, 30_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // Indikator ala Discord: hijau online, merah DND saat sibuk
  // (kuliah/belajar), abu-abu offline saat tidur.
  const isBusy =
    presence?.activity === "kuliah" || presence?.activity === "belajar";
  const dotClass = isBusy
    ? "bg-red-500"
    : !presence || presence.status === "online"
      ? "bg-emerald-400"
      : "bg-zinc-500";

  return (
    <header className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 px-3 backdrop-blur-md sm:px-4">
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          onClick={onOpenSessions}
          className="rounded-lg p-2 text-[var(--text-secondary)] transition hover:bg-[var(--bg-card-hover)] hover:text-[var(--text-primary)] lg:hidden"
          aria-label="Buka daftar sesi"
          >
          <Menu className="h-5 w-5" />
        </button>

        <div className="flex min-w-0 items-center gap-2.5">
          <div className="relative h-9 w-9 shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/laura-avatar.jpg"
              alt="Laura"
              className="h-9 w-9 rounded-full object-cover ring-1 ring-[var(--border-strong)] shadow-[0_0_14px_var(--accent-glow)]"
            />
            <span
              className={`absolute right-0 bottom-0 flex h-3 w-3 items-center justify-center rounded-full ${dotClass} ring-2 ring-[var(--bg-surface)]`}
              aria-label={presence?.label ?? "Online"}
            >
              {isBusy ? (
                <span className="h-[2.5px] w-[7px] rounded-full bg-white" />
              ) : null}
            </span>
          </div>
          <div className="min-w-0 leading-tight">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-sm font-semibold text-[var(--text-primary)]">
                Laura
              </h1>
              {relationship && (
      <span className="truncate rounded-full border border-[var(--border-subtle)] bg-[var(--bg-card)]/80 px-2 py-0.5 text-[10px] font-medium text-indigo-200">
        {relationship.closeness}/100 · {formatMoodLabel(relationship.mood)}
      </span>
    )}
            </div>
            <p className="truncate text-[11px] text-[var(--text-muted)]">
              {presence?.label ?? "Online"}
            </p>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        {onReset && (
      <button
        type="button"
        onClick={onReset}
        className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)]/80 px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--border-strong)] hover:bg-[var(--bg-card-hover)] hover:text-[var(--text-primary)]"
        >
        <RotateCcw className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Reset chat</span>
      </button>
    )}

        <button
          type="button"
          onClick={onOpenInspector}
          className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)]/80 px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--border-strong)] hover:bg-[var(--bg-card-hover)] hover:text-[var(--text-primary)] xl:hidden"
          >
          <Sparkles className="h-3.5 w-3.5 text-violet-300" />
          <span>Info</span>
        </button>
      </div>
    </header>
  );
}
