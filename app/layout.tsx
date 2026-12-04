import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { Navbar } from "./components/Navbar";
import { ServiceWorkerRegister } from "./components/ServiceWorkerRegister";
import { OfflineCelebration } from "./components/OfflineCelebration";

const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : "https://offlinefirst-knowledge.vercel.app");

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: "OfflineFirst Knowledge", template: "%s | OfflineFirst Knowledge" },
  description: "50KB lessons that work offline, shared device to device, with an on-device AI tutor.",
  manifest: "/manifest.json",
  icons: { icon: "/icon.svg" },
  applicationName: "OfflineFirst Knowledge",
  openGraph: {
    type: "website",
    siteName: "OfflineFirst Knowledge",
    title: "OfflineFirst Knowledge",
    description: "Video lessons shrunk 1000x. Offline AI tutor and device-to-device sharing.",
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "OfflineFirst Knowledge: 50 MB video to 50 KB lesson", type: "image/png" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "OfflineFirst Knowledge",
    description: "Video lessons shrunk 1000x. Offline AI tutor and device-to-device sharing.",
    images: ["/og-image.png"],
  },
};

export const viewport: Viewport = {
  themeColor: "#07090c",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="flex min-h-dvh flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-lime-lab focus:px-3 focus:py-2 focus:text-obsidian-950"
        >
          Skip to content
        </a>
        <Navbar />
        <main id="main" className="mx-auto w-full max-w-6xl min-w-0 flex-1 px-4 py-8">
          {children}
        </main>
        <footer className="border-t border-obsidian-600 px-4 py-6 text-center text-xs text-ink-dim">
          <p>
            Lessons are AI-assisted and unreviewed until a human approves them. Chats stay on your device.{" "}
            <a href="/mcp" className="text-cyan-lab underline underline-offset-2">
              MCP tools
            </a>
          </p>
        </footer>
        <ServiceWorkerRegister />
        <OfflineCelebration />
      </body>
    </html>
  );
}
