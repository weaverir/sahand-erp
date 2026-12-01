"use client";

import { useEffect, useState } from "react";

type InstallEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export default function PwaInstall() {
  const [install, setInstall] = useState<InstallEvent | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    function onPrompt(event: Event) {
      event.preventDefault();
      setInstall(event as InstallEvent);
    }
    function onInstalled() { setInstall(null); }
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    if (window.isSecureContext && "serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/sahand-sw.js", {
        scope: "/", updateViaCache: "none",
      }).catch((error: unknown) => console.warn("PWA registration failed", error));
    }
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  async function requestInstall() {
    if (!install || busy) return;
    setBusy(true);
    try {
      await install.prompt();
      await install.userChoice;
    } catch (error) {
      console.warn("PWA install prompt failed", error);
    } finally {
      setInstall(null);
      setBusy(false);
    }
  }

  if (!install) return null;
  return (
    <button type="button" disabled={busy} onClick={() => void requestInstall()}
      className="fixed bottom-20 left-4 z-40 rounded-xl bg-blue-700 px-4 py-3 text-sm font-medium text-white shadow-lg disabled:opacity-50">
      نصب برنامه سهند
    </button>
  );
}
