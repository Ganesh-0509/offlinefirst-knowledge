"use client";

import { useEffect } from "react";
import { getAllBundles, subscribeDb } from "@/lib/db";

const SAFE_ID = /^[\w.-]+$/;

/**
 * Registers /sw.js after load, then asks the worker to cache /lesson/<id>, /tutor/<id>, and
 * /flashcards/<id> for every bundle in IndexedDB (including seeded samples and imports), so
 * those routes open offline even if they were never visited online. Feature-detected; without
 * a service worker the app still works online.
 */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    if (process.env.NODE_ENV !== "production" && location.hostname !== "localhost") return;

    const sent = new Set<string>();
    let alive = true;

    const prewarm = async () => {
      try {
        const reg = await navigator.serviceWorker.ready;
        const worker = reg.active;
        if (!worker || !alive) return;
        const urls: string[] = [];
        for (const b of await getAllBundles()) {
          const id = b.lesson.id;
          if (!SAFE_ID.test(id)) continue;
          for (const u of [`/lesson/${id}`, `/tutor/${id}`, `/flashcards/${id}`]) {
            if (!sent.has(u)) {
              sent.add(u);
              urls.push(u);
            }
          }
        }
        if (urls.length > 0) worker.postMessage({ type: "CACHE_URLS", urls });
      } catch (err) {
        console.warn("[sw] prewarm skipped", err);
      }
    };

    const register = () => {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .then(() => prewarm())
        .catch((err: unknown) => {
          console.warn("[sw] registration failed", err);
        });
    };

    const unsubscribe = subscribeDb(() => void prewarm());
    let removeLoad: (() => void) | undefined;
    if (document.readyState === "complete") register();
    else {
      window.addEventListener("load", register, { once: true });
      removeLoad = () => window.removeEventListener("load", register);
    }
    return () => {
      alive = false;
      unsubscribe();
      removeLoad?.();
    };
  }, []);
  return null;
}
