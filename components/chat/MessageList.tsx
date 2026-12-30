"use client";

import { useRef, type RefObject } from "react";
import { renderInlineMarkdown } from "@/lib/formatMessage";
import { formatDayDivider, formatTimeWib } from "@/lib/time";
import { splitBubbles } from "@/lib/typing";
import type { VisibleItem } from "./types";

type MessageListProps = {
  items: VisibleItem[];
  totalMessages: number;
  loading: boolean;
  emptyLabel: string;
  editingIndex: number | null;
  editingText: string;
  onEditingTextChange: (text: string) => void;
  onCancelEdit: () => void;
  onSaveEdit: (index: number) => void;
  copiedIndex: number | null;
  openMenuIndex: number | null;
  onToggleMenu: (index: number) => void;
  onCopy: (text: string, index: number) => void;
  onRetry: (index: number) => void;
  onDelete: (index: number) => void;
  onStartEdit: (index: number, content: string) => void;
  bottomRef: RefObject<HTMLDivElement | null>;
  hasMore?: boolean;
  loadingOlder?: boolean;
  onLoadOlder?: () => Promise<void>;
};

/**
 * Daftar bubble chat: pemisah hari, badge proaktif, foto, edit inline,
 * retry/hapus untuk balasan gagal, salin, dan menu per pesan.
 * Semua state tinggal di page; komponen ini murni menampilkan.
 */
export function MessageList({
  items,
  totalMessages,
  loading,
  emptyLabel,
  editingIndex,
  editingText,
  onEditingTextChange,
  onCancelEdit,
  onSaveEdit,
  copiedIndex,
  openMenuIndex,
  onToggleMenu,
  onCopy,
  onRetry,
  onDelete,
  onStartEdit,
  bottomRef,
  hasMore = false,
  loadingOlder = false,
  onLoadOlder,
}: MessageListProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);

  async function handleLoadOlder() {
    const el = scrollRef.current;
    const prevHeight = el?.scrollHeight ?? 0;
    const prevTop = el?.scrollTop ?? 0;
    await onLoadOlder?.();
    // Jaga posisi baca: geser scroll sebesar tinggi konten yang
    // baru ditambahkan di atas.
    requestAnimationFrame(() => {
      if (el) el.scrollTop = prevTop + (el.scrollHeight - prevHeight);
    });
  }
  return (
    <div ref={scrollRef} className="relative z-0 flex-1 min-h-0 overflow-y-auto p-4">
      <div className="mx-auto w-full max-w-2xl space-y-3">
        {hasMore && (
          <div className="flex justify-center pb-1">
            <button
              type="button"
              disabled={loadingOlder}
              onClick={() => void handleLoadOlder()}
              className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-card)]/90 px-3 py-1 text-[11px] text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              {loadingOlder ? "Memuat..." : "Muat pesan lebih lama"}
            </button>
          </div>
        )}

        {items.length === 0 && (
          <p className="mt-10 text-center text-sm text-[var(--text-muted)]">
            {emptyLabel}
          </p>
        )}

        {items.map(({ msg, originalIndex, showDivider }) => (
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
                  // Signed URL / data URL dinamis dari storage privat;
                  // next/image tidak cocok untuk sumber seperti ini.
                  // eslint-disable-next-line @next/next/no-img-element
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
                      onChange={(e) => onEditingTextChange(e.target.value)}
                      rows={3}
                      enterKeyHint="enter"
                      className="w-full resize-none rounded-lg border border-indigo-300/40 bg-[#1a1640]/80 p-2 text-sm text-white focus:outline-none"
                    />
                    <div className="flex justify-end gap-2 text-xs">
                      <button
                        type="button"
                        onClick={onCancelEdit}
                        className="text-indigo-100/80 hover:text-white"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        onClick={() => onSaveEdit(originalIndex)}
                        className="rounded bg-white px-2.5 py-1 font-medium text-[#4f52e8]"
                      >
                        Simpan {"&"} Refresh
                      </button>
                    </div>
                  </div>
                ) : msg.content ? (
                    <div className="space-y-2">
                      {splitBubbles(msg.content).map((bubble, bubbleIdx) => (
                        <p
                          key={bubbleIdx}
                          className="whitespace-pre-wrap leading-relaxed"
                        >
                          {renderInlineMarkdown(bubble)}
                        </p>
                      ))}
                    </div>
                  ) : loading && originalIndex === totalMessages - 1 ? (
                    <p
                      className="flex items-center gap-1 py-1"
                      aria-label="Laura sedang mengetik"
                    >
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-current opacity-70" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-current opacity-70 [animation-delay:150ms]" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-current opacity-70 [animation-delay:300ms]" />
                    </p>
                  ) : (
                    <p className="whitespace-pre-wrap leading-relaxed" />
                )}

                {msg.role === "assistant" && msg.failed && !loading && (
                  <div className="mt-2 flex items-center gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() => onRetry(originalIndex)}
                      className="text-amber-300 underline hover:text-amber-200"
                    >
                      Coba lagi
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(originalIndex)}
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
                      onClick={() => onCopy(msg.content, originalIndex)}
                      className="rounded px-1 py-0.5 text-[var(--text-secondary)] hover:bg-white/10 hover:text-white"
                    >
                      {copiedIndex === originalIndex ? "Tersalin" : "Salin"}
                    </button>
                  )}

                  {!loading && editingIndex !== originalIndex && (
                    <button
                      type="button"
                      onClick={() => onToggleMenu(originalIndex)}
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
                        onClick={() => onStartEdit(originalIndex, msg.content)}
                        className="w-full px-3 py-1.5 text-left hover:bg-[var(--bg-card-hover)]"
                      >
                        Edit pesan
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDelete(originalIndex)}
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
  );
}
