"use client";

import { useEffect, useState } from "react";
import { MessageSquare, Plus, X } from "lucide-react";

interface SessionSummary {
  id: string;
  title?: string | null;
  updatedAt?: string | null;
  preview?: string | null;
}

interface SessionSidebarProps {
  sessionId?: string | null;
  onSelectSession?: (id: string) => void;
  onNewSession?: () => void;
  onClose?: () => void;
  refreshKey?: number;
}

export function SessionSidebar({
  sessionId,
  onSelectSession,
  onNewSession,
  onClose,
  refreshKey = 0,
}: SessionSidebarProps) {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const res = await fetch("/api/sessions");
        if (!res.ok || !active) return;
        const data = await res.json();

        if (Array.isArray(data)) {
          setSessions(data);
        } else if (Array.isArray(data?.sessions)) {
          setSessions(data.sessions);
        } else if (data?.sessionId) {
          setSessions([
            {
              id: String(data.sessionId),
              title: "Sesi Aktif",
              preview:
                Array.isArray(data.messages) && data.messages.length > 0
                ? String(data.messages[data.messages.length - 1]?.content ?? "")
                : null,
            },
          ]);
        } else {
          setSessions([]);
        }
      } catch {
        if (active) setSessions([]);
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [sessionId, refreshKey]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between border-b border-[var(--border-subtle)] px-4">
        <span className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
          Sesi Obrolan
        </span>
        {onClose && (
      <button
        type="button"
        onClick={onClose}
        className="rounded-lg p-1.5 text-[var(--text-secondary)] transition hover:bg-[var(--bg-card-hover)] hover:text-[var(--text-primary)]"
        aria-label="Tutup sidebar sesi"
        >
        <X className="h-4 w-4" />
      </button>
    )}
      </div>

      <div className="p-3">
        <button
          type="button"
          onClick={onNewSession}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#5b5ce6] to-[#7c4dff] px-3 py-2 text-xs font-semibold text-white shadow-[0_6px_20px_var(--accent-glow)] transition hover:brightness-110"
          >
          <Plus className="h-4 w-4" />
          Sesi Baru
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-4">
        {loading ? (
      <div className="space-y-2 px-1 py-1">
        {[1, 2, 3].map((item) => (
        <div
          key={item}
          className="h-12 animate-pulse rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)]/60"
          />
      ))}
      </div>
    ) : sessions.length === 0 ? (
      <div className="flex flex-col items-center justify-center px-3 py-8 text-center">
        <MessageSquare className="mb-2 h-5 w-5 text-indigo-400/60" />
        <p className="text-xs font-medium text-[var(--text-secondary)]">
          Belum ada riwayat sesi
        </p>
        <p className="mt-1 text-[11px] text-[var(--text-muted)]">
          Kirim pesan atau klik Sesi Baru untuk memulai.
        </p>
      </div>
    ) : (
      <ul className="space-y-1.5">
        {sessions.map((item, idx) => {
        const isActive = Boolean(
          (sessionId && item.id === sessionId) || (!sessionId && idx === 0)
        );
        return (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => onSelectSession?.(item.id)}
              className={`w-full rounded-xl border px-3 py-2 text-left transition ${
                isActive
                ? "border-[var(--border-strong)] bg-gradient-to-r from-[#5b5ce6]/25 to-[#7c4dff]/15 text-[var(--text-primary)] shadow-[inset_0_0_0_1px_rgba(165,180,252,0.14)]"
                : "border-transparent text-[var(--text-secondary)] hover:border-[var(--border-subtle)] hover:bg-[var(--bg-card)]/70 hover:text-[var(--text-primary)]"
              }`}
              >
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-xs font-medium">
                  {item.title || `Sesi ${item.id.slice(0, 8)}`}
                </p>
                {isActive && (
                <span className="shrink-0 rounded-full bg-indigo-400/20 px-1.5 py-0.5 text-[10px] font-medium text-indigo-200">
                  Sekarang
                </span>
              )}
              </div>
              {item.preview && (
                <p className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                  {item.preview}
                </p>
              )}
            </button>
          </li>
        );
      })}
      </ul>
    )}
      </div>

      <div className="border-t border-[var(--border-subtle)] p-3 text-xs text-[var(--text-secondary)]">
        <div className="flex items-center justify-between">
          <span>Status Proaktif</span>
          <span className="rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
            Aktif
          </span>
        </div>
      </div>
    </div>
  );
}
