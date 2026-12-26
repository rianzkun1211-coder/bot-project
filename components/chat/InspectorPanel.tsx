"use client";

import { useEffect, useState } from "react";
import { RefreshCw, X } from "lucide-react";
import { formatMoodLabel } from "@/lib/mood";

interface MemoryItem {
  id?: string;
  category?: string;
  content: string;
}

interface InspectorPanelProps {
  sessionId?: string | null;
  relationship?: { closeness: number; mood: string } | null;
  refreshKey?: number;
  onClose?: () => void;
}

export function InspectorPanel({
  sessionId,
  relationship,
  refreshKey = 0,
  onClose,
}: InspectorPanelProps) {
  const [fetchedState, setFetchedState] = useState<{
    closeness: number;
    mood: string;
    summary?: string | null;
  } | null>(null);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [loading, setLoading] = useState(false);

  // closeness/mood dari prop relationship selalu paling segar (page
  // me-refresh-nya tiap selesai chat); summary hanya ada dari fetch.
  // Digabung saat render, bukan disinkronkan lewat effect.
  const stateData = relationship
    ? {
        closeness: relationship.closeness,
        mood: relationship.mood,
        summary: fetchedState?.summary ?? null,
      }
    : fetchedState;

  async function fetchInspector() {
    const stateUrl = sessionId
      ? `/api/state?sessionId=${encodeURIComponent(sessionId)}`
      : "/api/state";
    const stateRes = await fetch(stateUrl);
    if (stateRes.ok) {
      const data = await stateRes.json();
      setFetchedState({
        closeness: typeof data?.closeness === "number" ? data.closeness : 0,
        mood: typeof data?.mood === "string" ? data.mood : "netral",
        summary: typeof data?.summary === "string" ? data.summary : null,
      });
    }

    const memUrl = sessionId
      ? `/api/memories?sessionId=${encodeURIComponent(sessionId)}`
      : "/api/memories";
    const memRes = await fetch(memUrl);
    if (memRes.ok) {
      const memJson = await memRes.json();
      const list = Array.isArray(memJson)
        ? memJson
        : Array.isArray(memJson?.memories)
          ? memJson.memories
          : [];
      setMemories(list);
    }
  }

  async function loadInspector() {
    setLoading(true);
    try {
      await fetchInspector();
    } catch {
      // Abaikan jika endpoint opsional belum tersedia
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        if (active) await fetchInspector();
      } catch {
        // Abaikan jika endpoint opsional belum tersedia
      }
    })();
    return () => {
      active = false;
    };
    // fetchInspector membaca sessionId; refreshKey memicu muat ulang
    // tiap jumlah pesan berubah.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, refreshKey]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between border-b border-zinc-800 px-4">
        <span className="text-sm font-semibold tracking-tight">
          State {"&"} Memori
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void loadInspector()}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            aria-label="Refresh state dan memori"
            >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
          {onClose && (
      <button
        type="button"
        onClick={onClose}
        className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
        aria-label="Tutup panel"
        >
        <X className="h-4 w-4" />
      </button>
    )}
        </div>
      </div>

      <div className="flex-1 space-y-3.5 overflow-y-auto p-4 text-xs">
        <section className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3.5">
          <h2 className="mb-1.5 font-medium text-zinc-200">
            Mood {"&"} Relationship
          </h2>
          {stateData ? (
      <p className="text-zinc-300">
        {stateData.closeness}/100 ·{" "}
        <span className="font-medium text-rose-300">{formatMoodLabel(stateData.mood)}</span>
      </p>
    ) : loading ? (
      <div className="h-4 w-28 animate-pulse rounded bg-zinc-800" />
    ) : (
      <p className="text-zinc-400">Memuat status...</p>
    )}
        </section>

        <section className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3.5">
          <h2 className="mb-1.5 font-medium text-zinc-200">Ringkasan Sesi</h2>
          <p className="whitespace-pre-wrap leading-relaxed text-zinc-400">
            {stateData?.summary || "Belum ada ringkasan untuk sesi ini."}
          </p>
        </section>

        <section className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3.5">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-medium text-zinc-200">User Memories</h2>
            {memories.length > 0 && (
      <span className="text-[10px] text-zinc-500">
        {memories.length} item
      </span>
    )}
          </div>

          {loading && memories.length === 0 ? (
      <div className="space-y-2">
        {[1, 2].map((item) => (
        <div
          key={item}
          className="h-12 animate-pulse rounded-lg bg-zinc-800/60"
          />
      ))}
      </div>
    ) : memories.length === 0 ? (
      <p className="leading-relaxed text-zinc-400">
        Belum ada memori yang tampil (pastikan route{" "}
        <code className="text-zinc-300">/api/memories</code> sudah ada).
      </p>
    ) : (
      <ul className="max-h-64 space-y-2 overflow-y-auto pr-1">
        {memories.map((m, idx) => (
        <li
          key={m.id ?? idx}
          className="rounded-lg border border-zinc-800/80 bg-zinc-900/70 p-2.5 text-zinc-200"
          >
          {m.category && (
            <span className="mb-1 inline-block rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-zinc-400">
              {m.category}
            </span>
          )}
          <p className="break-words leading-relaxed">{m.content}</p>
        </li>
      ))}
      </ul>
    )}
        </section>
      </div>
    </div>
  );
}
