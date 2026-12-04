"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { Wifi } from "lucide-react";
import { WifiOff } from "lucide-react";
import { FlaskConical } from "lucide-react";
import { SavingsCounter } from "./SavingsCounter";

const LINKS = [
  { href: "/", label: "Home" },
  { href: "/create", label: "Create" },
  { href: "/library", label: "Library" },
  { href: "/share", label: "Share" },
  { href: "/savings", label: "Savings" },
] as const;

function subscribeOnline(cb: () => void): () => void {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}
const getOnline = (): boolean => (typeof navigator === "undefined" || typeof navigator.onLine !== "boolean" ? true : navigator.onLine);

export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, getOnline, () => true);
}

export function Navbar() {
  const pathname = usePathname();
  const online = useOnline();
  return (
    <header className="sticky top-0 z-40 border-b border-obsidian-600 bg-obsidian-950/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
        <Link href="/" className="flex items-center gap-2 font-semibold text-ink">
          <FlaskConical className="size-5 text-lime-lab" aria-hidden />
          <span>OfflineFirst</span>
        </Link>
        <nav aria-label="Main" className="order-3 flex w-full gap-1 overflow-x-auto sm:order-none sm:w-auto sm:flex-1">
          {LINKS.map((l) => {
            const active = l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
            return (
              <Link
                key={l.href}
                href={l.href}
                aria-current={active ? "page" : undefined}
                className={`whitespace-nowrap rounded-md px-3 py-1.5 text-sm transition-colors ${
                  active ? "bg-obsidian-700 text-lime-lab" : "text-ink-dim hover:text-ink"
                }`}
              >
                {l.label}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-2 sm:ml-0">
          <SavingsCounter compact />
          <span
            role="status"
            aria-live="polite"
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
              online ? "border-lime-lab/40 text-lime-lab" : "border-amber-lab/60 text-amber-lab"
            }`}
          >
            {online ? <Wifi className="size-3.5" aria-hidden /> : <WifiOff className="size-3.5" aria-hidden />}
            {online ? "Online" : "Offline"}
          </span>
        </div>
      </div>
    </header>
  );
}
