"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle, Zap } from "lucide-react";

/**
 * Celebratory toast when user transitions from online to offline, showing that the app still works.
 */
export function OfflineCelebration() {
  const [justWentOffline, setJustWentOffline] = useState(false);
  const wasOnlineRef = useRef(true);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || typeof navigator === "undefined") return;

    wasOnlineRef.current = typeof navigator.onLine === "boolean" ? navigator.onLine : true;

    const checkOnline = () => {
      const online = typeof navigator.onLine === "boolean" ? navigator.onLine : true;
      if (wasOnlineRef.current && !online) {
        setJustWentOffline(true);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setJustWentOffline(false), 5000);
      } else if (online) {
        setJustWentOffline(false);
      }
      wasOnlineRef.current = online;
    };

    window.addEventListener("online", checkOnline);
    window.addEventListener("offline", checkOnline);

    return () => {
      window.removeEventListener("online", checkOnline);
      window.removeEventListener("offline", checkOnline);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  if (!justWentOffline) return null;

  return (
    <div className="animate-slide-up fixed bottom-20 left-4 right-4 z-40 max-w-sm sm:left-auto sm:right-6" role="status" aria-live="polite">
      <div className="card border-2 border-lime-lab bg-gradient-to-r from-lime-lab/20 to-cyan-lab/10 p-4 shadow-2xl backdrop-blur">
        <div className="flex items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-lime-lab">
            <Zap className="size-6 text-obsidian-950" strokeWidth={2.5} fill="currentColor" aria-hidden />
          </div>
          <div className="flex-1">
            <p className="flex items-center gap-2 font-bold text-lime-lab">
              <CheckCircle className="size-5" strokeWidth={2.5} aria-hidden />
              Still Works Offline!
            </p>
            <p className="mt-1 text-sm text-ink-dim">
              Saved lessons, flashcards, and the local tutor work without internet.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
