"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Zap } from "lucide-react";

interface CompressionVisualizerProps {
  sourceBytes: number;
  compressedBytes: number;
  ratio: number;
  animate?: boolean;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${Math.round(bytes)} B`;
}

export function CompressionVisualizer({ sourceBytes, compressedBytes, ratio, animate = true }: CompressionVisualizerProps) {
  const [animationProgress, setAnimationProgress] = useState(animate ? 0 : 100);
  const [showCompressed, setShowCompressed] = useState(!animate);

  useEffect(() => {
    if (!animate) return;

    const timer1 = setTimeout(() => {
      setAnimationProgress(100);
    }, 500);

    const timer2 = setTimeout(() => {
      setShowCompressed(true);
    }, 1500);

    return () => {
      clearTimeout(timer1);
      clearTimeout(timer2);
    };
  }, [animate]);

  // Logarithmic box dimensions bounded so mobile layouts never overflow horizontally.
  const sourceSize = Math.max(56, Math.min(Math.round(Math.log(Math.max(2, sourceBytes)) * 8), 140));
  const compressedSize = Math.max(48, Math.min(Math.round(Math.log(Math.max(2, compressedBytes)) * 7), 112));
  const savedBytes = Math.max(0, sourceBytes - compressedBytes);
  const savedPerLessonUSD = (savedBytes / 1024 ** 3) * 10;

  return (
    <div className="card p-6">
      <h3 className="mb-4 flex items-center gap-2 font-semibold">
        <Zap className="size-5 text-lime-lab" aria-hidden />
        Compression in Action
      </h3>

      <div className="flex flex-wrap items-center justify-center gap-4 sm:flex-nowrap sm:gap-6">
        {/* Source (Video) */}
        <div className="min-w-[7rem] flex-1 text-center">
          <div className="mb-3 flex items-center justify-center">
            <div
              className="relative overflow-hidden rounded-lg border-2 border-rose-lab bg-gradient-to-br from-rose-lab/20 to-rose-lab/10 transition-all duration-1000 ease-out"
              style={{
                width: `${sourceSize}px`,
                height: `${sourceSize}px`,
                transform: showCompressed ? "scale(0.85)" : "scale(1)",
                opacity: showCompressed ? 0.65 : 1,
              }}
            >
              <div className="flex size-full items-center justify-center">
                <svg className="size-10 text-rose-lab" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden>
                  <polygon points="5 3 19 12 5 21 5 3" />
                </svg>
              </div>

              {animate && animationProgress > 0 && animationProgress < 100 && (
                <div
                  className="absolute inset-0 bg-lime-lab/30"
                  style={{
                    clipPath: `inset(0 0 ${100 - animationProgress}% 0)`,
                  }}
                />
              )}
            </div>
          </div>
          <div className="font-mono text-sm font-bold text-rose-lab">{formatBytes(sourceBytes)}</div>
          <div className="text-xs text-ink-dim">Source Baseline</div>
        </div>

        {/* Arrow with ratio */}
        <div className="flex flex-col items-center gap-2">
          <ArrowRight
            className={`size-8 text-cyan-lab transition-all duration-500 ${
              showCompressed ? "opacity-100" : "opacity-30"
            }`}
            aria-hidden
          />
          {showCompressed && (
            <div className="fade-in rounded-full bg-lime-lab/20 px-3 py-1">
              <span className="font-mono text-lg font-bold text-lime-lab">{Math.round(ratio).toLocaleString()}x</span>
            </div>
          )}
        </div>

        {/* Compressed (Text) */}
        <div
          className={`min-w-[7rem] flex-1 text-center transition-all duration-1000 ${
            showCompressed ? "translate-x-0 opacity-100" : "translate-x-8 opacity-0"
          }`}
        >
          <div className="mb-3 flex items-center justify-center">
            <div
              className="relative overflow-hidden rounded-lg border-2 border-lime-lab bg-gradient-to-br from-lime-lab/20 to-lime-lab/10"
              style={{
                width: `${compressedSize}px`,
                height: `${compressedSize}px`,
              }}
            >
              <div className="flex size-full items-center justify-center">
                <svg className="size-9 text-lime-lab" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden>
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                  <line x1="16" y1="13" x2="8" y2="13" />
                  <line x1="16" y1="17" x2="8" y2="17" />
                  <polyline points="10 9 9 9 8 9" />
                </svg>
              </div>
            </div>
          </div>
          <div className="font-mono text-sm font-bold text-lime-lab">{formatBytes(compressedBytes)}</div>
          <div className="text-xs text-ink-dim">Gzipped Lesson</div>
        </div>
      </div>

      {/* Savings Info */}
      {showCompressed && (
        <div className="fade-in mt-6 space-y-2">
          <div className="flex items-center justify-between gap-2 rounded-lg bg-obsidian-900 px-4 py-2">
            <span className="text-sm text-ink-dim">Size Reduction:</span>
            <span className="font-mono text-sm font-bold text-lime-lab">{formatBytes(savedBytes)} saved</span>
          </div>
          <div className="flex items-center justify-between gap-2 rounded-lg bg-obsidian-900 px-4 py-2">
            <span className="text-sm text-ink-dim">At $10/GB:</span>
            <span className="font-mono text-sm font-bold text-lime-lab">
              ${savedPerLessonUSD.toFixed(4)} saved per lesson
            </span>
          </div>
          <div className="rounded-lg bg-gradient-to-r from-lime-lab/10 to-cyan-lab/10 px-4 py-3 text-center">
            <p className="text-sm">
              <span className="font-semibold text-lime-lab">100 lessons</span> would save{" "}
              <span className="font-mono font-bold text-cyan-lab">${(savedPerLessonUSD * 100).toFixed(2)}</span>
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
