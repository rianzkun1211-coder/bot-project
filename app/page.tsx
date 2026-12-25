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
        // Kalau pesan user-nya sudah tersimpan di database, server memakai
        // ulang baris itu (termasuk foto dari storage) alih-alih insert
        // duplikat. Kalau belum tersimpan (id kosong), server insert baru.
        retryMessageId: prevUser.id,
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
      <div className="flex h-full flex-col overflow-hidden p-0 text-[var(--text-primary)]">
        <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden bg-transparent">
          <div className="relative z-20 shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 px-3 py-2.5">
            <div className="mx-auto flex w-full max-w-2xl items-center gap-2">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari kata kunci di riwayat..."
                className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
                />
              {searchQuery && (
      <button
        type="button"
        onClick={() => setSearchQuery("")}
        className="px-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
        Hapus
      </button>
    )}
            </div>
          </div>

          <div className="relative z-0 flex-1 min-h-0 overflow-y-auto p-4">
            <div className="mx-auto w-full max-w-2xl space-y-3">
              {visibleMessages.length === 0 && (
      <p className="mt-10 text-center text-sm text-[var(--text-muted)]">
        {normalizedQuery
        ? `Tidak ada pesan yang cocok dengan "${searchQuery}".`
        : "Belum ada obrolan. Ketik sesuatu buat mulai ngobrol."}
      </p>
    )}

              {visibleItems.map(({ msg, originalIndex, showDivider }) => (
      <div key={msg.id ?? originalIndex} className="space-y-2">
        {showDivider && msg.createdAt && (
        <div className="my-2 flex justify-center">
          <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-card)]/90 px-3 py-0.5 text-[11px] text-[var(--text-secondary)]">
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
                    className={`group relative max-w-[80%] break-words rounded-2xl px-3.5 py-2 text-sm ${
                      msg.role === "user"
                        ? "bg-gradient-to-br from-[#4f52e8] to-[#6d4aff] text-white shadow-[0_8px_24px_var(--accent-glow)]"
                        : "border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-primary)]"
                    }`}
                  >
                    {msg.role === "assistant" && msg.isProactive && (
                      <div className="mb-1">
                        <span className="inline-block rounded-full border border-violet-400/30 bg-violet-500/15 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-violet-200">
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
                      <div className="min-w-[220px] space-y-2">
                        <textarea
                          value={editingText}
                          onChange={(e) => setEditingText(e.target.value)}
                          rows={3}
                          enterKeyHint="enter"
                          className="w-full resize-none rounded-lg border border-indigo-300/40 bg-[#1a1640]/80 p-2 text-sm text-white focus:outline-none"
                        />
                        <div className="flex justify-end gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => setEditingIndex(null)}
                            className="text-indigo-100/80 hover:text-white"
                          >
                            Batal
                          </button>
                          <button
                            type="button"
                            onClick={() => saveEditedMessage(originalIndex)}
                            className="rounded bg-white px-2.5 py-1 font-medium text-[#4f52e8]"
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
                          className="text-amber-300 underline hover:text-amber-200"
                        >
                          Coba lagi
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteMessage(originalIndex)}
                          className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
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
                          className="rounded px-1 py-0.5 text-[var(--text-secondary)] hover:bg-white/10 hover:text-white"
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
                          className="px-1 text-xs leading-none opacity-75 hover:opacity-100"
                        >
                          ⋮
                        </button>
                      )}
                    </div>

                    {openMenuIndex === originalIndex && (
                      <div
                        className={`absolute z-20 mt-1 w-32 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] py-1 text-xs text-[var(--text-primary)] shadow-lg ${
                          msg.role === "user" ? "right-2" : "left-2"
                        }`}
                      >
                        {msg.role === "user" && (
                          <button
                            type="button"
                            onClick={() =>
                              startEditMessage(originalIndex, msg.content)
                            }
                            className="w-full px-3 py-1.5 text-left hover:bg-[var(--bg-card-hover)]"
                          >
                            Edit pesan
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteMessage(originalIndex)}
                          className="w-full px-3 py-1.5 text-left text-red-400 hover:bg-[var(--bg-card-hover)]"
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
          </div>

      {pendingImage && (
      <div className="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--bg-input)]/80 px-3 py-2">
        <div className="mx-auto flex w-full max-w-2xl items-center gap-3">
          <img
            src={pendingImage}
            alt="Preview"
            className="h-14 w-14 rounded-lg border border-[var(--border-subtle)] object-cover"
            />
          <span className="flex-1 text-xs text-[var(--text-secondary)]">
            Foto siap dikirim
          </span>
          <button
            type="button"
            onClick={() => setPendingImage(null)}
            className="text-xs text-red-400 hover:text-red-300"
            >
            Hapus
          </button>
        </div>
      </div>
    )}

          <form
            onSubmit={handleSubmit}
            className="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 p-3"
          >
            <div className="mx-auto flex w-full max-w-2xl items-end gap-2">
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
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-sm text-[var(--text-primary)] transition hover:border-[var(--border-strong)] hover:bg-[var(--bg-card-hover)] disabled:opacity-50"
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
              className="max-h-32 flex-1 resize-none overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2 text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading || !sessionId || (!input.trim() && !pendingImage)}
              className="shrink-0 rounded-xl bg-gradient-to-r from-[#5b5ce6] to-[#7c4dff] px-4 py-2 text-sm font-medium text-white shadow-[0_6px_20px_var(--accent-glow)] transition hover:brightness-110 disabled:opacity-45"
            >
              Kirim
            </button>
            </div>
          </form>
        </div>
      </div>
    </ChatShell>
  );
}
