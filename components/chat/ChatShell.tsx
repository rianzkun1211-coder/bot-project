"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ChatHeader } from "./ChatHeader";
import { SessionSidebar } from "./SessionSidebar";
import { InspectorPanel } from "./InspectorPanel";

interface ChatShellProps {
  children: ReactNode;
  sessionId?: string | null;
  relationship?: { closeness: number; mood: string } | null;
  onReset?: () => void;
  refreshKey?: number;
}

export function ChatShell({
  children,
  sessionId,
  relationship,
  onReset,
  refreshKey,
}: ChatShellProps) {
  const [leftDrawerOpen, setLeftDrawerOpen] = useState(false);
  const [rightDrawerOpen, setRightDrawerOpen] = useState(false);

  useEffect(() => {
    if (!leftDrawerOpen && !rightDrawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setLeftDrawerOpen(false);
        setRightDrawerOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [leftDrawerOpen, rightDrawerOpen]);

  return (
    <div className="flex h-[100dvh] w-full overflow-hidden bg-zinc-950 text-zinc-100">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col border-r border-zinc-800 bg-zinc-900/50">
        <SessionSidebar />
      </aside>

      {/* Mobile Left Drawer */}
      {leftDrawerOpen && (
      <div className="fixed inset-0 z-40 flex lg:hidden">
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-xs"
          onClick={() => setLeftDrawerOpen(false)}
          />
        <aside className="relative z-50 flex w-72 max-w-[80vw] flex-col border-r border-zinc-800 bg-zinc-900">
          <SessionSidebar onClose={() => setLeftDrawerOpen(false)} />
        </aside>
      </div>
    )}

      {/* Main Chat Area */}
      <main className="flex min-w-0 flex-1 flex-col">
        <ChatHeader
          relationship={relationship}
          onReset={onReset}
          onOpenSessions={() => setLeftDrawerOpen(true)}
          onOpenInspector={() => setRightDrawerOpen(true)}
          />
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </main>

      {/* Desktop Right Inspector */}
      <aside className="hidden xl:flex xl:w-80 xl:flex-col border-l border-zinc-800 bg-zinc-900/50">
        <InspectorPanel
          sessionId={sessionId}
          relationship={relationship}
          refreshKey={refreshKey}
          />
      </aside>

      {/* Mobile/Tablet Right Drawer */}
      {rightDrawerOpen && (
      <div className="fixed inset-0 z-40 flex justify-end xl:hidden">
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-xs"
          onClick={() => setRightDrawerOpen(false)}
          />
        <aside className="relative z-50 flex w-80 max-w-[85vw] flex-col border-l border-zinc-800 bg-zinc-900">
          <InspectorPanel
            sessionId={sessionId}
            relationship={relationship}
            refreshKey={refreshKey}
            onClose={() => setRightDrawerOpen(false)}
            />
        </aside>
      </div>
    )}
    </div>
  );
}
