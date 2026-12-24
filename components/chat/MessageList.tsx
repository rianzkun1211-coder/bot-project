"use client";

export function MessageList() {
  return (
    <div className="flex flex-1 flex-col justify-end gap-3 p-4">
      <div className="my-auto text-center">
        <p className="text-sm text-zinc-400">
          Kerangka chat siap. Sambungkan ke <code className="text-zinc-300">/api/chat</code> untuk mulai ngobrol sama Laura.
        </p>
      </div>
    </div>
  );
}
