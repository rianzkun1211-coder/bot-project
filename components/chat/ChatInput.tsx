"use client";

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";

type ChatInputProps = {
  input: string;
  onInputChange: (text: string) => void;
  pendingImage: string | null;
  onClearPendingImage: () => void;
  loading: boolean;
  sessionId: string | null;
  onSubmit: (e: FormEvent) => void;
  onImageChange: (e: ChangeEvent<HTMLInputElement>) => void;
};

/**
 * Kotak ketik + tombol foto + preview foto yang siap dikirim.
 * Deteksi desktop/mobile dan resize textarea tinggal di sini;
 * state pesan tetap milik page.
 */
export function ChatInput({
  input,
  onInputChange,
  pendingImage,
  onClearPendingImage,
  loading,
  sessionId,
  onSubmit,
  onImageChange,
}: ChatInputProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDesktopInput, setIsDesktopInput] = useState(true);

  useEffect(() => {
    const mq = window.matchMedia("(hover: hover) and (pointer: fine)");
    const update = () => setIsDesktopInput(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  // Setelah pesan terkirim input dikosongkan page; kembalikan tinggi
  // textarea ke semula.
  useEffect(() => {
    if (input === "" && textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
  }, [input]);

  function resizeTextarea() {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }

  return (
    <>
      {pendingImage && (
        <div className="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--bg-input)]/80 px-3 py-2">
          <div className="mx-auto flex w-full max-w-2xl items-center gap-3">
            {/* Data URL hasil kompresi client; bukan aset statis. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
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
              onClick={onClearPendingImage}
              className="text-xs text-red-400 hover:text-red-300"
            >
              Hapus
            </button>
          </div>
        </div>
      )}

      <form
        onSubmit={onSubmit}
        className="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 p-3"
      >
        <div className="mx-auto flex w-full max-w-2xl items-end gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={onImageChange}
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
              onInputChange(e.target.value);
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
    </>
  );
}
