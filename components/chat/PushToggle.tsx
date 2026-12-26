"use client";

import { useEffect, useState } from "react";
import { Bell, BellOff } from "lucide-react";

type PushState =
  | "checking"
  | "unsupported"
  | "unconfigured"
  | "denied"
  | "off"
  | "on"
  | "busy";

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const normalized = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(normalized);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/**
 * Saklar notifikasi push di sidebar. Mendaftarkan service worker,
 * meminta izin, lalu menyimpan subscription ke server supaya pesan
 * proaktif Laura bisa sampai walau app sedang tertutup.
 */
export function PushToggle() {
  const [state, setState] = useState<PushState>("checking");

  useEffect(() => {
    let active = true;
    (async () => {
      if (
        !("serviceWorker" in navigator) ||
        !("PushManager" in window) ||
        !("Notification" in window)
      ) {
        if (active) setState("unsupported");
        return;
      }
      if (Notification.permission === "denied") {
        if (active) setState("denied");
        return;
      }
      try {
        const registration = await navigator.serviceWorker.register("/sw.js");
        const existing = await registration.pushManager.getSubscription();
        if (active) setState(existing ? "on" : "off");
      } catch {
        if (active) setState("unsupported");
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  async function enable() {
    setState("busy");
    try {
      const keyRes = await fetch("/api/push/subscribe");
      if (!keyRes.ok) {
        setState("unconfigured");
        return;
      }
      const { publicKey } = await keyRes.json();
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        return;
      }
      const registration = await navigator.serviceWorker.register("/sw.js");
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(subscription.toJSON()),
      });
      setState(res.ok ? "on" : "off");
    } catch {
      setState("off");
    }
  }

  async function disable() {
    setState("busy");
    try {
      const registration = await navigator.serviceWorker.getRegistration("/sw.js");
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        await fetch("/api/push/subscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: subscription.endpoint }),
        }).catch(() => {});
        await subscription.unsubscribe();
      }
      setState("off");
    } catch {
      setState("on");
    }
  }

  if (state === "unsupported" || state === "checking") return null;

  const label =
    state === "on"
      ? "Notifikasi Laura aktif"
      : state === "denied"
        ? "Notifikasi diblokir browser"
        : state === "unconfigured"
          ? "Push belum dikonfigurasi"
          : state === "busy"
            ? "Sebentar..."
            : "Aktifkan notifikasi Laura";

  return (
    <button
      type="button"
      disabled={state === "busy" || state === "denied" || state === "unconfigured"}
      onClick={() => void (state === "on" ? disable() : enable())}
      className="flex w-full items-center gap-2 rounded-xl border border-[var(--border-subtle)] px-3 py-2 text-left text-xs text-[var(--text-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-50"
    >
      {state === "on" ? (
        <Bell className="h-3.5 w-3.5 text-emerald-300" />
      ) : (
        <BellOff className="h-3.5 w-3.5" />
      )}
      {label}
    </button>
  );
}
