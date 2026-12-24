"use client";

import { useEffect, useState } from "react";
import { RefreshCw, X } from "lucide-react";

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
  const [stateData, setStateData] = useState<{
    closeness: number;
    mood: string;
    summary?: string | null;
  } | null>(relationship ?? null);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [loading, setLoading] = useState(false);

  async function loadInspector() {
    setLoading(true);
    try {
      const stateRes = await fetch("/api/state");
      if (stateRes.ok) {
        const data = await stateRes.json();
        setStateData({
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
    } catch {
      // Abaikan jika endpoint opsional belum tersedia
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadInspector();
  }, [sessionId, refreshKey]);

  useEffect(() => {
    if (relationship) {
      setStateData((prev) => ({
        closeness: relationship.closeness,
        mood: relationship.mood,
        summary: prev?.summary ?? null,
      }));
    }
  }, [relationship]);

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

      <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
        <section className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
          <h2 className="mb-1 font-medium text-zinc-200">
            Mood {"&"} Relationship
          </h2>
          {stateData ? (
            <p className="text-zinc-300">
              {stateData.closeness}/100 ·{" "}
              <span className="font-medium text-rose-300">{stateData.mood}</span>
            </p>
          ) : (
            <p className="text-zinc-400">Memuat status...</p>
          )}
        </section>

        <section className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
          <h2 className="mb-1 font-medium text-zinc-200">Ringkasan Sesi</h2>
          <p className="whitespace-pre-wrap text-zinc-400">
            {stateData?.summary || "Belum ada ringkasan untuk sesi ini."}
          </p>
        </section>

        <section className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
          <h2 className="mb-2 font-medium text-zinc-200">User Memories</h2>
          {memories.length === 0 ? (
            <p className="text-zinc-400">
              Belum ada memori yang tampil (pastikan route{" "}
              <code className="text-zinc-300">/api/memories</code> sudah ada).
            </p>
          ) : (
            <ul className="space-y-2">
              {memories.map((m, idx) => (
                <li
                  key={m.id ?? idx}
                  className="rounded-lg border border-zinc-800/80 bg-zinc-900/70 p-2 text-zinc-200"
                >
                  {m.category && (
                    <span className="mb-0.5 inline-block text-[10px] uppercase tracking-wide text-zinc-400">
                      {m.category}
                    </span>
                  )}
                  <p>{m.content}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
