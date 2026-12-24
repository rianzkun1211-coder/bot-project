"use client";

import { ImagePlus, SendHorizontal } from "lucide-react";

export function ChatInput() {
  return (
    <form
      onSubmit={(e) => e.preventDefault()}
      className="flex items-end gap-2 rounded-2xl border border-zinc-800 bg-zinc-900 p-1.5 focus-within:border-zinc-700"
      >
      <button
        type="button"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
        aria-label="Lampirkan gambar"
        >
        <ImagePlus className="h-5 w-5" />
      </button>

      <textarea
        rows={1}
        placeholder="Kirim pesan ke Laura..."
        className="max-h-32 flex-1 resize-none bg-transparent py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
        />

      <button
        type="submit"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-500 text-white transition hover:bg-rose-400"
        aria-label="Kirim pesan"
        >
        <SendHorizontal className="h-4 w-4" />
      </button>
    </form>
  );
}
