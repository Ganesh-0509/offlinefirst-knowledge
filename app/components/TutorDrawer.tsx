"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bot } from "lucide-react";
import { X } from "lucide-react";
import { Send } from "lucide-react";
import { Trash2 } from "lucide-react";
import { QAAgent, WEBLLM_MODELS, isWebGPUSupported, type QAMode } from "@/lib/agents/qa";
import { clearChatHistory, getChatHistory, saveChatMessage } from "@/lib/db";
import type { ChatMessage, Lesson } from "@/lib/types";
import { SafeMarkdown } from "./SafeMarkdown";

export function TutorDrawer({ lesson, initialMessages }: { lesson: Lesson; initialMessages?: ChatMessage[] }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages ?? []);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [webgpu, setWebgpu] = useState(false);
  const [modelId, setModelId] = useState<string>(WEBLLM_MODELS[0].id);
  const [loading, setLoading] = useState<{ progress: number; text: string } | null>(null);
  const [engine, setEngine] = useState<"extractive" | "webllm">("extractive");
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const agent = useMemo(() => new QAAgent({ persist: saveChatMessage }), []);

  useEffect(() => {
    setWebgpu(isWebGPUSupported());
  }, []);

  useEffect(() => {
    let cancelled = false;
    getChatHistory(lesson.id)
      .then((rows) => {
        if (!cancelled && rows.length > 0) setMessages(rows);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [lesson.id]);

  useEffect(() => {
    const a = agent;
    return () => {
      void a.disableWebLLM();
    };
  }, [agent]);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [messages, open]);

  const ask = useCallback(
    async (question: string, mode: QAMode = "answer") => {
      if (busy) return;
      setBusy(true);
      setNotice(null);
      const history = messages.map((m) => ({ role: m.role, text: m.text }));
      const userText = question.trim() || (mode === "practice" ? "Give me a practice problem" : "");
      const at = Date.now();
      setMessages((m) => [...m, { lessonId: lesson.id, role: "user", text: userText, at }]);
      const res = await agent.ask({ lesson, question, history, mode }, {
        onToken: (t) =>
          setMessages((m) => {
            const last = m[m.length - 1];
            if (last && last.role === "assistant" && last.at === -1) return [...m.slice(0, -1), { ...last, text: t }];
            return [...m, { lessonId: lesson.id, role: "assistant", text: t, at: -1 }];
          }),
      });
      if (res.ok) {
        if (res.data.notice) setNotice(res.data.notice);
        setMessages((m) => m.map((x) => (x.at === -1 ? { ...x, at: Date.now() } : x)));
      } else {
        setNotice(res.error.message);
        setMessages((m) => m.filter((x) => x.at !== -1));
      }
      setInput("");
      setBusy(false);
    },
    [agent, busy, lesson, messages],
  );

  const enableModel = async () => {
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading({ progress: 0, text: "Starting" });
    setNotice(null);
    const res = await agent.enableWebLLM(modelId, (p) => setLoading(p), ctrl.signal);
    setLoading(null);
    abortRef.current = null;
    if (res.ok) setEngine("webllm");
    else setNotice(res.error.message);
  };

  const disableModel = async () => {
    await agent.disableWebLLM();
    setEngine("extractive");
  };

  const clear = async () => {
    await clearChatHistory(lesson.id).catch(() => undefined);
    setMessages([]);
  };

  return (
    <>
      <button type="button" className="btn btn-primary fixed bottom-4 right-4 z-30 shadow-lg" onClick={() => setOpen(true)} aria-expanded={open}>
        <Bot className="size-4" aria-hidden /> Ask the tutor
      </button>
      {open && (
        <aside
          role="dialog"
          aria-label={`Tutor for ${lesson.title}`}
          className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l border-obsidian-600 bg-obsidian-900 shadow-2xl"
        >
          <header className="flex items-center justify-between border-b border-obsidian-600 p-3">
            <div>
              <h2 className="font-semibold">Tutor</h2>
              <p className="text-xs text-ink-dim">
                {engine === "webllm" ? "On-device model" : "Instant tutor (0 MB, offline)"} · chat stays on this device
              </p>
            </div>
            <div className="flex gap-1">
              <button type="button" className="btn btn-ghost !min-h-8 !px-2" onClick={clear} aria-label="Clear chat history">
                <Trash2 className="size-4" aria-hidden />
              </button>
              <button type="button" className="btn btn-ghost !min-h-8 !px-2" onClick={() => setOpen(false)} aria-label="Close tutor">
                <X className="size-4" aria-hidden />
              </button>
            </div>
          </header>

          <div className="space-y-2 border-b border-obsidian-600 p-3 text-sm">
            {webgpu ? (
              <>
                <div className="flex items-center gap-2">
                  <select
                    className="min-w-0 flex-1 rounded-md border border-obsidian-600 bg-obsidian-800 px-2 py-1.5"
                    value={modelId}
                    onChange={(e) => setModelId(e.target.value)}
                    disabled={loading !== null || engine === "webllm"}
                    aria-label="WebGPU model"
                  >
                    {WEBLLM_MODELS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                  {engine === "webllm" ? (
                    <button type="button" className="btn btn-ghost !min-h-8" onClick={disableModel}>
                      Unload
                    </button>
                  ) : (
                    <button type="button" className="btn btn-ghost !min-h-8" onClick={enableModel} disabled={loading !== null}>
                      Use model
                    </button>
                  )}
                </div>
                <p className="text-xs text-amber-lab">First use downloads the model (hundreds of MB). It is cached for offline use.</p>
              </>
            ) : (
              <p className="text-xs text-ink-dim">WebGPU is not available here, so the instant tutor answers from lesson text.</p>
            )}
            {loading && (
              <div>
                <div
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(loading.progress * 100)}
                  className="h-2 overflow-hidden rounded bg-obsidian-700"
                >
                  <div className="h-full bg-cyan-lab transition-all" style={{ width: `${Math.round(loading.progress * 100)}%` }} />
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 text-xs text-ink-dim">
                  <span className="truncate">{loading.text}</span>
                  <button type="button" className="text-rose-lab underline" onClick={() => abortRef.current?.abort()}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto p-3" aria-live="polite">
            {messages.length === 0 && <p className="text-sm text-ink-dim">Ask about “{lesson.title}”. Answers come from the lesson text.</p>}
            {messages.map((m, i) => (
              <div
                key={m.id ?? `${m.at}-${i}`}
                className={`rounded-lg p-3 text-sm ${m.role === "user" ? "ml-8 bg-obsidian-700" : "mr-4 border border-obsidian-600 bg-obsidian-800"}`}
              >
                {m.role === "user" ? m.text : <SafeMarkdown markdown={m.text} />}
              </div>
            ))}
            {notice && <p className="rounded border border-amber-lab/40 p-2 text-xs text-amber-lab">{notice}</p>}
            <div ref={endRef} />
          </div>

          <div className="space-y-2 border-t border-obsidian-600 p-3">
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-ghost !min-h-8 !text-xs" disabled={busy || !input.trim()} onClick={() => ask(input, "reexplain")}>
                Explain simpler
              </button>
              <button type="button" className="btn btn-ghost !min-h-8 !text-xs" disabled={busy || !input.trim()} onClick={() => ask(input, "example")}>
                Example
              </button>
              <button type="button" className="btn btn-ghost !min-h-8 !text-xs" disabled={busy} onClick={() => ask(input, "practice")}>
                Practice
              </button>
            </div>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (input.trim()) void ask(input, "answer");
              }}
            >
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                maxLength={800}
                placeholder="Ask a question about this lesson"
                aria-label="Question"
                className="min-w-0 flex-1 rounded-md border border-obsidian-600 bg-obsidian-800 px-3 py-2 text-sm"
              />
              <button type="submit" className="btn btn-primary" disabled={busy || !input.trim()} aria-label="Send">
                <Send className="size-4" aria-hidden />
              </button>
            </form>
          </div>
        </aside>
      )}
    </>
  );
}
