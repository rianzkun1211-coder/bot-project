"use client";

import { useState, useRef, useEffect, FormEvent, ChangeEvent } from "react";
import "./globals.css";
import { ChatShell } from "@/components/chat/ChatShell";
import { ChatInput } from "@/components/chat/ChatInput";
import { MessageList } from "@/components/chat/MessageList";
import type { Message, RelationshipBadge, VisibleItem } from "@/components/chat/types";
import { compressImageFile } from "@/lib/image";
import { getWibDateKey } from "@/lib/time";
import { getPresence, type Presence } from "@/lib/presence";
import { typingDelayMs } from "@/lib/typing";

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

  // Pagination riwayat: server mengirim halaman terakhir (100 pesan);
  // yang lebih lama dimuat saat diminta. Pencarian jalan di server
  // supaya tetap menjangkau riwayat yang belum termuat.
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [searchState, setSearchState] = useState<{ q: string; results: Message[] } | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const [presence, setPresence] = useState<Presence | null>(null);
  const [queuedMessageId, setQueuedMessageId] = useState<string | null>(null);
  const autoReplyTriedRef = useRef<string | null>(null);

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

  async function loadSession(targetId?: string) {
    const url = targetId
      ? `/api/sessions?sessionId=${encodeURIComponent(targetId)}`
      : "/api/sessions";
    const res = await fetch(url);
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) return false;
    setSessionId(data.sessionId);
    if (Array.isArray(data.messages)) {
      setMessages(data.messages);
    }
    setHasMore(Boolean(data.hasMore));
    return true;
  }

  function resetChatUi() {
    setSearchQuery("");
    setEditingIndex(null);
    setOpenMenuIndex(null);
    setPendingImage(null);
    setInput("");
  }

  async function handleSelectSession(id: string) {
    if (loading || id === sessionId) return;
    resetChatUi();
    await loadSession(id);
    await loadRelationshipState();
  }

  async function handleNewSession() {
    if (loading) return;
    try {
      const res = await fetch("/api/sessions", { method: "POST" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.sessionId) return;
      resetChatUi();
      setSessionId(data.sessionId);
      setMessages([]);
      setHasMore(false);
    } catch {
      // Biarkan sesi sekarang kalau gagal membuat sesi baru
    }
  }

  async function handleDeleteSession(id: string) {
    if (loading) return;
    if (!window.confirm("Hapus sesi ini beserta seluruh isinya?")) return;
    try {
      await fetch(
        `/api/sessions?sessionId=${encodeURIComponent(id)}&mode=session`,
        { method: "DELETE" }
      );
    } catch {
      // Tetap lanjut memuat ulang daftar sesi di bawah
    }
    resetChatUi();
    if (id === sessionId) {
      // Sesi aktif terhapus: pindah ke sesi paling baru beraktivitas
      // (atau sesi pertama yang dibuat server kalau sudah tidak ada).
      setSessionId(null);
      setMessages([]);
      await loadSession();
    } else {
      // Paksa sidebar memuat ulang daftarnya.
      await loadSession(sessionId ?? undefined);
    }
    await loadRelationshipState();
  }

  async function handleLoadOlder() {
    if (!sessionId || loadingOlder || !hasMore) return;
    const oldest = messages.find((m) => m.id);
    if (!oldest?.id) return;
    setLoadingOlder(true);
    try {
      const res = await fetch(
        `/api/sessions?sessionId=${encodeURIComponent(sessionId)}&beforeId=${encodeURIComponent(oldest.id)}`
      );
      const data = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(data?.messages)) return;
      setMessages((prev) => {
        const known = new Set(prev.map((m) => m.id).filter(Boolean));
        const older = (data.messages as Message[]).filter(
          (m) => !m.id || !known.has(m.id)
        );
        return [...older, ...prev];
      });
      setHasMore(Boolean(data.hasMore));
    } catch {
      // Biarkan; user bisa coba lagi
    } finally {
      setLoadingOlder(false);
    }
  }

  // Pencarian server-side dengan debounce.
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q || !sessionId) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/sessions?sessionId=${encodeURIComponent(sessionId)}&q=${encodeURIComponent(q)}`
        );
        const data = await res.json().catch(() => null);
        if (active && res.ok && Array.isArray(data?.messages)) {
          setSearchState({ q, results: data.messages });
        }
      } catch {
        // Abaikan; hasil lama tetap tampil
      }
    }, 300);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [searchQuery, sessionId]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        if (active) await loadSession();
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
    const currentSessionId = sessionId;

    async function syncMessages() {
      if (loading || editingIndex !== null) return;
      try {
        const res = await fetch(
          `/api/sessions?sessionId=${encodeURIComponent(currentSessionId)}`
        );
        if (!res.ok) return;
        const data = await res.json();
        if (!Array.isArray(data.messages)) return;

        setMessages((prev) => {
          const page = data.messages as Message[];
          if (page.length === 0) return prev.length === 0 ? prev : page;
          const firstId = Number(page[0]?.id);
          // Pertahankan pesan lama yang sudah dimuat lewat pagination;
          // halaman terakhir dari server menggantikan sisanya.
          const older = Number.isFinite(firstId)
            ? prev.filter((m) => m.id && Number(m.id) < firstId)
            : [];
          const merged = [...older, ...page];
          const prevLast = prev[prev.length - 1];
          const nextLast = merged[merged.length - 1];
          if (
            prev.length === merged.length &&
            prevLast?.id === nextLast?.id &&
            prevLast?.content === nextLast?.content
          ) {
            return prev;
          }
          return merged;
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

  useEffect(() => {
    const refresh = () => setPresence(getPresence());
    refresh();
    const timer = window.setInterval(refresh, 30_000);
    return () => window.clearInterval(timer);
  }, []);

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
    // Jeda mengetik singkat supaya balasan tidak muncul instan.
    await new Promise((resolve) =>
      setTimeout(resolve, typingDelayMs(getPresence().activity))
    );
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!res.ok || !res.body) {
      throw new Error("Gagal terhubung ke server AI.");
    }

    if (res.headers.get("content-type")?.includes("application/json")) {
      const data = await res.json().catch(() => null);
      if (data?.queued) {
        if (data.userMessageId && onUserMessageId) {
          onUserMessageId(String(data.userMessageId));
        }
        return "queued" as const;
      }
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
    return "done" as const;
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

      const result = await streamChatRequest(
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
      if (result === "queued") {
        // Hapus bubble assistant kosong, pesan user masuk antrean kuliah.
        setMessages((prev) => prev.filter((_, idx) => idx !== userBubbleIndex + 1));
        setQueuedMessageId("pending");
      }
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

  const lastMessage = messages[messages.length - 1];
  const pendingQueued =
    queuedMessageId && lastMessage?.role === "user" ? lastMessage : null;

  async function handleReplyNow() {
    if (loading || !sessionId || !pendingQueued?.id) return;
    const target = pendingQueued;
    setLoading(true);
    setMessages((prev) => [
      ...prev,
      { role: "assistant", content: "", createdAt: new Date().toISOString() },
    ]);
    try {
      await streamChatRequest({
        sessionId,
        message: target.content === "[Mengirim foto]" ? "" : target.content,
        retry: true,
        retryMessageId: target.id,
        forceReply: true,
      });
      setQueuedMessageId(null);
    } catch {
      setMessages((prev) => {
        const next = [...prev];
        const lastIdx = next.length - 1;
        if (lastIdx >= 0 && next[lastIdx].role === "assistant") {
          next[lastIdx] = {
            ...next[lastIdx],
            content: "Error: gagal terhubung ke server AI.",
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

  // Kelas selesai dan ada antrean: balas otomatis sekali.
  useEffect(() => {
    if (!pendingQueued?.id || loading) return;
    if (presence?.status === "offline_hard") return;
    if (autoReplyTriedRef.current === String(pendingQueued.id)) return;
    autoReplyTriedRef.current = String(pendingQueued.id);
    void handleReplyNow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presence?.status, pendingQueued?.id, loading]);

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
  const isSearching = normalizedQuery.length > 0;
  const visibleMessages = isSearching
    ? (searchState?.q === searchQuery.trim() ? searchState.results : []).map((msg, originalIndex) => ({
        msg,
        originalIndex,
      }))
    : messages.map((msg, originalIndex) => ({ msg, originalIndex }));

  const visibleItems: VisibleItem[] = [];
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
      onSelectSession={handleSelectSession}
      onNewSession={handleNewSession}
      onDeleteSession={handleDeleteSession}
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

          <MessageList
            items={visibleItems}
            totalMessages={isSearching ? visibleMessages.length : messages.length}
            hasMore={!isSearching && hasMore}
            loadingOlder={loadingOlder}
            onLoadOlder={handleLoadOlder}
            loading={loading}
            emptyLabel={
              normalizedQuery
                ? `Tidak ada pesan yang cocok dengan "${searchQuery}".`
                : "Belum ada obrolan. Ketik sesuatu buat mulai ngobrol."
            }
            editingIndex={isSearching ? null : editingIndex}
            editingText={editingText}
            onEditingTextChange={setEditingText}
            onCancelEdit={() => setEditingIndex(null)}
            onSaveEdit={saveEditedMessage}
            copiedIndex={copiedIndex}
            openMenuIndex={isSearching ? null : openMenuIndex}
            onToggleMenu={(index) =>
              setOpenMenuIndex((prev) => (prev === index ? null : index))
            }
            onCopy={handleCopy}
            onRetry={handleRetryFailed}
            onDelete={handleDeleteMessage}
            onStartEdit={startEditMessage}
            bottomRef={bottomRef}
          />

          {pendingQueued && !loading ? (
            <div className="mx-auto flex w-full max-w-2xl flex-wrap items-center gap-2.5 px-3 pb-1">
              <p className="min-w-0 flex-1 text-xs text-[var(--text-secondary)]">
                Laura sedang kuliah. Pesanmu tersimpan, dia akan membalas
                sesudah kelas selesai.
              </p>
              <button
                type="button"
                onClick={() => void handleReplyNow()}
                className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-card)]/80 px-3.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-card-hover)]"
              >
                Balas sekarang
              </button>
            </div>
          ) : null}

          <ChatInput
            input={input}
            onInputChange={setInput}
            pendingImage={pendingImage}
            onClearPendingImage={() => setPendingImage(null)}
            loading={loading}
            sessionId={sessionId}
            onSubmit={handleSubmit}
            onImageChange={handleImageChange}
          />
        </div>
      </div>
    </ChatShell>
  );
}
