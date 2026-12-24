"use client";

import { useState, type ReactNode } from "react";
import { ChatHeader } from "./ChatHeader";
import { SessionSidebar } from "./SessionSidebar";
import { InspectorPanel } from "./InspectorPanel";

interface ChatShellProps {
  children: ReactNode;
}

export function ChatShell({ children }: ChatShellProps) {
  const [leftDrawerOpen, setLeftDrawerOpen] = useState(false);
  const [rightDrawerOpen, setRightDrawerOpen] = useState(false);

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

      {/* Main Chat Area (memuat UI/logika lama di dalam Home) */}
      <main className="flex min-w-0 flex-1 flex-col">
        <ChatHeader
          onOpenSessions={() => setLeftDrawerOpen(true)}
          onOpenInspector={() => setRightDrawerOpen(true)}
          />
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </main>

      {/* Desktop Right Inspector */}
      <aside className="hidden xl:flex xl:w-80 xl:flex-col border-l border-zinc-800 bg-zinc-900/50">
        <InspectorPanel />
      </aside>

      {/* Mobile/Tablet Right Drawer */}
      {rightDrawerOpen && (
      <div className="fixed inset-0 z-40 flex justify-end xl:hidden">
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-xs"
          onClick={() => setRightDrawerOpen(false)}
          />
        <aside className="relative z-50 flex w-80 max-w-[85vw] flex-col border-l border-zinc-800 bg-zinc-900">
          <InspectorPanel onClose={() => setRightDrawerOpen(false)} />
        </aside>
      </div>
    )}
    </div>
  );
}
