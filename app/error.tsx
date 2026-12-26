"use client";

export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="text-sm text-[var(--text-secondary)]">
        Ada yang error di sisi tampilan. Obrolanmu aman di database, kok.
      </p>
      <button
        type="button"
        onClick={reset}
        className="rounded-xl bg-gradient-to-r from-[#5b5ce6] to-[#7c4dff] px-4 py-2 text-sm font-medium text-white transition hover:brightness-110"
      >
        Coba lagi
      </button>
    </div>
  );
}
