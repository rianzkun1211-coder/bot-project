"use client";

import { useState, useRef, useEffect, FormEvent, } from "react";
import "./globals.css";

type Message = {
  role: "user" | "assistant";
  content: string;
};

export default function Home() {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/sessions");
        const data = await res.json();
        if (!res.ok || !active) return;
        setSessionId(data.sessionId);
        if (Array.isArray(data.messages)) {
          setMessages(data.messages);
        }
      } catch {
        // Biarkan kosong jika gagal memuat awal
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading, searchQuery]);

  async function handleCopy(text: string, index: number) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIndex(index);
      setTimeout(() => {
        setCopiedIndex((prev) => (prev === index ? null : prev));
      }, 1500);
    } catch {
      // Abaikan
    }
  }

  async function handleReset() {
    setMessages([]);
    setSearchQuery("");
    if (!sessionId) return;
    try {
      await fetch(`/api/sessions?sessionId=${encodeURIComponent(sessionId)}`, {
        method: "DELETE",
      });
    } catch {
      // Abaikan
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!input.trim() || loading || !sessionId) return;

    const cleanText = input.trim();
    setMessages((prev) => [
      ...prev,
      { role: "user", content: cleanText },
      { role: "assistant", content: "" },
    ]);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, message: cleanText }),
      });

      if (!res.ok || !res.body) {
        throw new Error("Gagal terhubung ke server AI.");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const text = decoder.decode(value, { stream: true });

        setMessages((prev) => {
          const next = [...prev];
          const lastIdx = next.length - 1;
          if (lastIdx >= 0 && next[lastIdx].role === "assistant") {
            next[lastIdx] = {
              ...next[lastIdx],
              content: next[lastIdx].content + text,
            };
          }
          return next;
        });
      }
    } catch {
      setMessages((prev) => {
        const next = [...prev];
        const lastIdx = next.length - 1;
        if (lastIdx >= 0 && next[lastIdx].role === "assistant") {
          next[lastIdx] = {
            ...next[lastIdx],
            content: "Error: gagal terhubung ke server AI.",
          };
        }
        return next;
      });
    } finally {
      setLoading(false);
    }
  }

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visibleMessages = normalizedQuery
    ? messages
        .map((msg, originalIndex) => ({ msg, originalIndex }))
        .filter(({ msg }) => msg.content.toLowerCase().includes(normalizedQuery))
    : messages.map((msg, originalIndex) => ({ msg, originalIndex }));

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col items-center p-4">
      <div className="w-full max-w-2xl flex flex-col flex-1 border border-zinc-800 rounded-xl overflow-hidden bg-zinc-900">
        <header className="px-4 py-3 border-b border-zinc-800 font-semibold flex items-center justify-between gap-2">
          <span>Laura</span>
          <button
            type="button"
            onClick={handleReset}
            className="text-xs text-zinc-400 hover:text-zinc-200"
          >
            Reset chat
          </button>
        </header>

        <div className="px-3 py-2 border-b border-zinc-800 bg-zinc-950/60 flex items-center gap-2">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari kata kunci di riwayat..."
            className="flex-1 bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs focus:outline-none focus:border-blue-500"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="text-xs text-zinc-400 hover:text-zinc-200 px-1.5"
            >
              Hapus
            </button>
          )}
        </div>

        <div className="flex-1 p-4 space-y-3 overflow-y-auto">
          {visibleMessages.length === 0 && (
            <p className="text-zinc-500 text-sm text-center mt-10">
              {normalizedQuery
                ? `Tidak ada pesan yang cocok dengan "${searchQuery}".`
                : "Belum ada obrolan. Ketik sesuatu buat mulai ngobrol."}
            </p>
          )}
          {visibleMessages.map(({ msg, originalIndex }) => (
            <div
              key={originalIndex}
              className={`flex ${
                msg.role === "user" ? "justify-end" : "justify-start"
              }`}
            >
              <div
                className={`max-w-[80%] px-3.5 py-2 rounded-2xl text-sm whitespace-pre-wrap ${
                  msg.role === "user"
                    ? "bg-blue-600 text-white"
                    : "bg-zinc-800 text-zinc-100"
                }`}
              >
                <div>
                  {msg.content ||
                    (loading && originalIndex === messages.length - 1
                      ? "..."
                      : "")}
                </div>
                {msg.role === "assistant" && msg.content && (
                  <div className="mt-1.5 flex justify-end">
                    <button
                      type="button"
                      onClick={() => handleCopy(msg.content, originalIndex)}
                      className="text-[11px] text-zinc-400 hover:text-zinc-100"
                    >
                      {copiedIndex === originalIndex ? "Tersalin" : "Salin"}
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
          <div ref={bottomRef} />
        </div>

        <form
          onSubmit={handleSubmit}
          className="p-3 border-t border-zinc-800 flex gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Tulis pesan..."
            className="flex-1 bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
          />
          <button
            type="submit"
            disabled={loading || !sessionId}
            className="bg-blue-600 hover:bg-blue-500 disabled:opacity-50 px-4 py-2 rounded-lg text-sm font-medium"
          >
            Kirim
          </button>
        </form>
      </div>
    </main>
  );
}