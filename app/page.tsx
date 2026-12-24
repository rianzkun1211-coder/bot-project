"use client";

import { useState, useRef, useEffect, FormEvent, ChangeEvent } from "react";
import "./globals.css";
import { ChatShell } from "@/components/chat/ChatShell";
import { renderInlineMarkdown } from "@/lib/formatMessage";

type Message = {
  id?: string;
  role: "user" | "assistant";
  content: string;
  imageUrl?: string;
  createdAt?: string;
  isProactive?: boolean;
  failed?: boolean;
};

function formatTimeWib(iso?: string) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

type RelationshipBadge = {
  closeness: number;
  mood: string;
};

export default function Home() {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [relationship, setRelationship] = useState<RelationshipBadge | null>(null);
  const [input, setInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [openMenuIndex, setOpenMenuIndex] = useState<number | null>(null);

  // Edit state
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingText, setEditingText] = useState("");

  // Image attachment state (base64 data URL after client-side compression)
  const [pendingImage, setPendingImage] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function loadRelationshipState() {
    try {
      const res = await fetch("/api/state");
      if (!res.ok) return;
      const data = await res.json();
      if (typeof data?.closeness === "number" && typeof data?.mood === "string") {
        setRelationship({ closeness: data.closeness, mood: data.mood });
      }
    } catch {
      // Abaikan kalau gagal
    }
  }

  // Logika untuk waktu
  const WIB_TZ = "Asia/Jakarta";

  function getWibDateKey(iso: string) {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: WIB_TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(iso));
  }

  function formatDayDivider(iso: string, now = new Date()) {
    const targetKey = getWibDateKey(iso);
    const todayKey = getWibDateKey(now.toISOString());
    const yesterday = new Date(now.getTime() - 86_400_000);
    const yesterdayKey = getWibDateKey(yesterday.toISOString());

    if (targetKey === todayKey) return "Hari ini";
    if (targetKey === yesterdayKey) return "Kemarin";

    return new Intl.DateTimeFormat("id-ID", {
      timeZone: WIB_TZ,
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(new Date(iso));
  }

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
      if (active) {
        await loadRelationshipState();
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!sessionId) return;

    async function syncMessages() {
      if (loading || editingIndex !== null) return;
      try {
        const res = await fetch("/api/sessions");
        if (!res.ok) return;
        const data = await res.json();
        if (!Array.isArray(data.messages)) return;

        setMessages((prev) => {
          const prevLast = prev[prev.length - 1];
          const nextLast = data.messages[data.messages.length - 1];
          const sameLengthAndId =
            prev.length === data.messages.length && prevLast?.id === nextLast?.id;
          const timestampChanged = Boolean(nextLast?.createdAt && !prevLast?.createdAt);

          if (sameLengthAndId && !timestampChanged) {
            return prev;
          }
          return data.messages;
        });
      } catch {
        // Abaikan error sync latar belakang
      }
    }

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void syncMessages();
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    const timer = window.setInterval(() => {
      void syncMessages();
    }, 60_000);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(timer);
    };
  }, [sessionId, loading, editingIndex]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading, searchQuery]);

  function resizeTextarea() {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }

  const [isDesktopInput, setIsDesktopInput] = useState(true);

  useEffect(() => {
    const mq = window.matchMedia("(hover: hover) and (pointer: fine)");
    const update = () => setIsDesktopInput(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  async function compressImageFile(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const maxSide = 1024;
          let { width, height } = img;
          if (width > height && width > maxSide) {
            height = Math.round((height * maxSide) / width);
            width = maxSide;
          } else if (height >= width && height > maxSide) {
            width = Math.round((width * maxSide) / height);
            height = maxSide;
          }

          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (!ctx) return reject(new Error("Canvas tidak tersedia"));
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL("image/jpeg", 0.78));
        };
        img.onerror = reject;
        img.src = String(reader.result);
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  async function handleImageChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith("image/")) return;
    try {
      const compressed = await compressImageFile(file);
      setPendingImage(compressed);
    } catch {
      // Abaikan jika gagal memproses gambar
    } finally {
      e.target.value = "";
    }
  }

  async function handleCopy(text: string, index: number) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIndex(index);
      setOpenMenuIndex(null);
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
    setEditingIndex(null);
    setOpenMenuIndex(null);
    setPendingImage(null);
    if (!sessionId) return;
    try {
      await fetch(`/api/sessions?sessionId=${encodeURIComponent(sessionId)}`, {
        method: "DELETE",
      });
    } catch {
      // Abaikan
    }
  }

  async function streamChatRequest(
    payload: Record<string, unknown>,
    onUserMessageId?: (id: string) => void
  ) {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!res.ok || !res.body) {
      throw new Error("Gagal terhubung ke server AI.");
    }

    const userMsgId = res.headers.get("X-User-Message-Id");
    if (userMsgId && onUserMessageId) {
      onUserMessageId(userMsgId);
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
            failed: false,
          };
        }
        return next;
      });
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if ((!input.trim() && !pendingImage) || loading || !sessionId) return;

    const cleanText = input.trim();
    const imageToSend = pendingImage;
    const userBubbleIndex = messages.length;
    const nowIso = new Date().toISOString();

    setMessages((prev) => [
      ...prev,
      {
        role: "user",
        content: cleanText || "[Mengirim foto]",
        imageUrl: imageToSend ?? undefined,
        createdAt: nowIso,
      },
      { role: "assistant", content: "", createdAt: nowIso },
    ]);

    setInput("");
    setPendingImage(null);
    setOpenMenuIndex(null);
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
    setLoading(true);

    try {
      let uploaded: { storagePath?: string; signedUrl?: string } | null = null;

      if (imageToSend) {
        const uploadRes = await fetch("/api/upload", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId, imageData: imageToSend }),
        });
        if (!uploadRes.ok) {
          const errData = await uploadRes.json().catch(() => null);
          throw new Error(errData?.error || "UPLOAD_FAILED");
        }
        uploaded = await uploadRes.json();

        if (uploaded?.signedUrl) {
          setMessages((prev) => {
            const next = [...prev];
            if (next[userBubbleIndex]?.role === "user") {
              next[userBubbleIndex] = {
                ...next[userBubbleIndex],
                imageUrl: uploaded?.signedUrl,
              };
            }
            return next;
          });
        }
      }

      await streamChatRequest(
        {
          sessionId,
          message: cleanText,
          ...(imageToSend ? { imageData: imageToSend } : {}),
          ...(uploaded?.storagePath ? { storagePath: uploaded.storagePath } : {}),
        },
        (id) => {
          setMessages((prev) => {
            const next = [...prev];
            if (next[userBubbleIndex]?.role === "user") {
              next[userBubbleIndex] = {
                ...next[userBubbleIndex],
                id,
                imageUrl: uploaded?.signedUrl ?? next[userBubbleIndex].imageUrl,
              };
            }
            return next;
          });
        }
      );
    } catch (err) {
      const isUploadError =
        err instanceof Error &&
        (err.message === "UPLOAD_FAILED" ||
         err.message.toLowerCase().includes("unggah") ||
         err.message.toLowerCase().includes("upload"));

      setMessages((prev) => {
        const next = [...prev];
        const lastIdx = next.length - 1;
        if (lastIdx >= 0 && next[lastIdx].role === "assistant") {
          next[lastIdx] = {
            ...next[lastIdx],
            content: isUploadError
              ? "Error: gagal mengunggah foto, coba lagi."
              : "Error: gagal terhubung ke server AI.",
            failed: true,
          };
        }
        return next;
      });
    } finally {
      setLoading(false);
      await loadRelationshipState();
    }
  }
  
  async function handleRetryFailed(assistantIndex: number) {
    if (loading || !sessionId) return;
    const prevUser = messages[assistantIndex - 1];
    if (!prevUser || prevUser.role !== "user") return;

    setLoading(true);
    setMessages((prev) => {
      const next = [...prev];
      next[assistantIndex] = { role: "assistant", content: "", failed: false };
      return next;
    });

    try {
      await streamChatRequest({
        sessionId,
        message: prevUser.content === "[Mengirim foto]" ? "" : prevUser.content,
        imageData: prevUser.imageUrl,
        retry: true,
      });
    } catch {
      setMessages((prev) => {
        const next = [...prev];
        next[assistantIndex] = {
          role: "assistant",
          content: "Error: gagal terhubung ke server AI.",
          failed: true,
        };
        return next;
      });
    } finally {
      setLoading(false);
      await loadRelationshipState();
    }
  }

  async function handleDeleteMessage(index: number) {
    const target = messages[index];
    setOpenMenuIndex(null);
    setMessages((prev) => prev.filter((_, idx) => idx !== index));

    if (target?.id && sessionId) {
      try {
        await fetch(
          `/api/messages/${encodeURIComponent(target.id)}?sessionId=${encodeURIComponent(sessionId)}`,
          { method: "DELETE" }
        );
      } catch {
        // Abaikan jika endpoint DELETE belum terpasang
      }
    }
  }

  function startEditMessage(index: number, currentContent: string) {
    setOpenMenuIndex(null);
    setEditingIndex(index);
    setEditingText(currentContent);
  }

  async function saveEditedMessage(index: number) {
    const updatedText = editingText.trim();
    const nowIso = new Date().toISOString();
    if (!updatedText || loading || !sessionId) return;

    const targetMsg = messages[index];
    const truncatedHistory = messages.slice(0, index).map(({ role, content }) => ({
      role,
      content,
    }));

    setEditingIndex(null);
    setLoading(true);

    setMessages((prev) => [
      ...prev.slice(0, index),
      { ...targetMsg, content: updatedText, createdAt: targetMsg?.createdAt ?? nowIso },
      { role: "assistant", content: "", createdAt: nowIso },
    ]);

    try {
      if (targetMsg?.id) {
        const patchRes = await fetch(
          `/api/messages/${encodeURIComponent(targetMsg.id)}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sessionId, content: updatedText }),
          }
        );

        if (patchRes.ok && patchRes.body) {
          const reader = patchRes.body.getReader();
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
          return;
        }
      }

      await streamChatRequest({
        sessionId,
        message: updatedText,
        historyOverride: truncatedHistory,
        regenerateFromEdit: true,
      });
    } catch {
      setMessages((prev) => {
        const next = [...prev];
        const lastIdx = next.length - 1;
        if (lastIdx >= 0 && next[lastIdx].role === "assistant") {
          next[lastIdx] = {
            ...next[lastIdx],
            content: "Error: gagal me-refresh balasan setelah edit.",
            failed: true,
          };
        }
        return next;
      });
    } finally {
      setLoading(false);
      await loadRelationshipState();
    }
  }

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visibleMessages = normalizedQuery
    ? messages
        .map((msg, originalIndex) => ({ msg, originalIndex }))
        .filter(({ msg }) => msg.content.toLowerCase().includes(normalizedQuery))
    : messages.map((msg, originalIndex) => ({ msg, originalIndex }));

  const visibleItems: Array<{
    msg: Message;
    originalIndex: number;
    showDivider: boolean;
  }> = [];
  let prevDateKey: string | null = null;
  for (const item of visibleMessages) {
    const dateKey = item.msg.createdAt ? getWibDateKey(item.msg.createdAt) : null;
    const showDivider = Boolean(dateKey && dateKey !== prevDateKey);
    if (dateKey) prevDateKey = dateKey;
    visibleItems.push({ ...item, showDivider });
  }

  return (
    <ChatShell
      sessionId={sessionId}
      relationship={relationship}
      onReset={handleReset}
      refreshKey={messages.length}
    >
      <div className="h-full overflow-hidden bg-zinc-950 text-zinc-100 flex flex-col items-center p-4">
        <div className="w-full max-w-2xl flex flex-col flex-1 min-h-0 border border-zinc-800 rounded-xl overflow-hidden bg-zinc-900">
          <div className="shrink-0 relative z-20 bg-zinc-900 shadow-md">
            <div className="px-3 py-2 border-b border-zinc-800 bg-zinc-950 flex items-center gap-2">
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
          </div>

          <div className="flex-1 min-h-0 p-4 space-y-3 overflow-y-auto relative z-0">
            {visibleMessages.length === 0 && (
              <p className="text-zinc-500 text-sm text-center mt-10">
                {normalizedQuery
                  ? `Tidak ada pesan yang cocok dengan "${searchQuery}".`
                  : "Belum ada obrolan. Ketik sesuatu buat mulai ngobrol."}
              </p>
            )}

            {visibleItems.map(({ msg, originalIndex, showDivider }) => (
              <div key={msg.id ?? originalIndex} className="space-y-2">
                {showDivider && msg.createdAt && (
                  <div className="flex justify-center my-2">
                    <span className="text-[11px] text-zinc-400 bg-zinc-950/90 border border-zinc-800 px-3 py-0.5 rounded-full">
                      {formatDayDivider(msg.createdAt)}
                    </span>
                  </div>
                )}

                <div
                  className={`flex ${
                    msg.role === "user" ? "justify-end" : "justify-start"
                  }`}
                >
                  <div
                    className={`group relative max-w-[80%] px-3.5 py-2 rounded-2xl text-sm break-words ${
                      msg.role === "user"
                        ? "bg-blue-600 text-white"
                        : "bg-zinc-800 text-zinc-100"
                    }`}
                  >
                    {msg.role === "assistant" && msg.isProactive && (
                      <div className="mb-1">
                        <span className="inline-block text-[10px] uppercase tracking-wide text-amber-300/90 bg-amber-500/10 border border-amber-400/25 px-1.5 py-0.5 rounded-full">
                          Proaktif
                        </span>
                      </div>
                    )}

                    {msg.imageUrl && (
                      <img
                        src={msg.imageUrl}
                        alt="Lampiran"
                        className="mb-2 max-h-60 rounded-lg object-cover"
                      />
                    )}

                    {editingIndex === originalIndex ? (
                      <div className="space-y-2 min-w-[220px]">
                        <textarea
                          value={editingText}
                          onChange={(e) => setEditingText(e.target.value)}
                          rows={3}
                          enterKeyHint="enter"
                          className="w-full bg-blue-950/60 border border-blue-300/40 rounded-lg p-2 text-sm text-white focus:outline-none resize-none"
                        />
                        <div className="flex justify-end gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => setEditingIndex(null)}
                            className="text-blue-100/80 hover:text-white"
                          >
                            Batal
                          </button>
                          <button
                            type="button"
                            onClick={() => saveEditedMessage(originalIndex)}
                            className="bg-white text-blue-700 font-medium px-2.5 py-1 rounded"
                          >
                            Simpan {"&"} Refresh
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="whitespace-pre-wrap leading-relaxed">
                        {msg.content
                          ? renderInlineMarkdown(msg.content)
                          : loading && originalIndex === messages.length - 1
                          ? "..."
                          : ""}
                      </p>
                    )}

                    {msg.role === "assistant" && msg.failed && !loading && (
                      <div className="mt-2 flex items-center gap-3 text-xs">
                        <button
                          type="button"
                          onClick={() => handleRetryFailed(originalIndex)}
                          className="text-amber-300 hover:text-amber-200 underline"
                        >
                          Coba lagi
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteMessage(originalIndex)}
                          className="text-zinc-400 hover:text-zinc-200"
                        >
                          Hapus error
                        </button>
                      </div>
                    )}

                    <div className="mt-1.5 flex items-center justify-end gap-2 text-[11px] opacity-75 transition-opacity group-hover:opacity-100">
                      {msg.createdAt && (
                        <span className="text-[10px] opacity-80 tabular-nums">
                          {formatTimeWib(msg.createdAt)}
                        </span>
                      )}

                      {msg.role === "assistant" && msg.content && (
                        <button
                          type="button"
                          onClick={() => handleCopy(msg.content, originalIndex)}
                          className="rounded px-1 py-0.5 text-zinc-300 hover:bg-white/10 hover:text-white"
                        >
                          {copiedIndex === originalIndex ? "Tersalin" : "Salin"}
                        </button>
                      )}

                      {!loading && editingIndex !== originalIndex && (
                        <button
                          type="button"
                          onClick={() =>
                            setOpenMenuIndex((prev) =>
                              prev === originalIndex ? null : originalIndex
                            )
                          }
                          aria-label="Opsi pesan"
                          className="text-xs px-1 leading-none opacity-75 hover:opacity-100"
                        >
                          ⋮
                        </button>
                      )}
                    </div>

                    {openMenuIndex === originalIndex && (
                      <div
                        className={`absolute z-20 mt-1 w-32 rounded-lg border border-zinc-700 bg-zinc-900 text-zinc-100 shadow-lg py-1 text-xs ${
                          msg.role === "user" ? "right-2" : "left-2"
                        }`}
                      >
                        {msg.role === "user" && (
                          <button
                            type="button"
                            onClick={() =>
                              startEditMessage(originalIndex, msg.content)
                            }
                            className="w-full text-left px-3 py-1.5 hover:bg-zinc-800"
                          >
                            Edit pesan
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteMessage(originalIndex)}
                          className="w-full text-left px-3 py-1.5 text-red-400 hover:bg-zinc-800"
                        >
                          Hapus pesan
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
            <div ref={bottomRef} />
          </div>

          {pendingImage && (
            <div className="shrink-0 px-3 pt-2 border-t border-zinc-800 bg-zinc-950/60 flex items-center gap-3">
              <img
                src={pendingImage}
                alt="Preview"
                className="h-14 w-14 rounded-lg object-cover border border-zinc-700"
              />
              <span className="text-xs text-zinc-400 flex-1">Foto siap dikirim</span>
              <button
                type="button"
                onClick={() => setPendingImage(null)}
                className="text-xs text-red-400 hover:text-red-300"
              >
                Hapus
              </button>
            </div>
          )}

          <form
            onSubmit={handleSubmit}
            className="shrink-0 p-3 border-t border-zinc-800 bg-zinc-900 flex items-end gap-2"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleImageChange}
              className="hidden"
            />
            <button
              type="button"
              disabled={loading || !sessionId}
              onClick={() => fileInputRef.current?.click()}
              className="bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 px-3 py-2 rounded-lg text-sm"
              title="Tambah foto"
            >
              Foto
            </button>
            <textarea
              ref={textareaRef}
              rows={1}
              enterKeyHint={isDesktopInput ? "enter" : "send"}
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                resizeTextarea();
              }}
              onKeyDown={(e) => {
                if (
                  isDesktopInput &&
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  if (!loading && sessionId && (input.trim() || pendingImage)) {
                    e.currentTarget.form?.requestSubmit();
                  }
                }
              }}
              placeholder="Ketik atau tulis pesan disini..."
              className="flex-1 bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm leading-relaxed max-h-32 overflow-y-auto resize-none focus:outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              disabled={loading || !sessionId || (!input.trim() && !pendingImage)}
              className="bg-blue-600 hover:bg-blue-500 disabled:opacity-50 px-4 py-2 rounded-lg text-sm font-medium shrink-0"
            >
              Kirim
            </button>
          </form>
        </div>
      </div>
    </ChatShell>
  );
}
