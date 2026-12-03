import React, { useEffect, useRef, useState } from "react";
import { ArrowUp, X } from "lucide-react";
import { ChatMessage } from "../types";
import { api, errorMessage } from "../lib/api";
import { watchItem } from "../data/watchlist";
import { Drawer, IconButton, RichText, Spinner } from "./ui";

interface AIChatDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  currentTicker: string;
  context?: { timeframe?: string; page?: string; backtest?: string };
}

type Msg = ChatMessage & { error?: boolean };

const now = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export const AIChatDrawer: React.FC<AIChatDrawerProps> = ({ isOpen, onClose, currentTicker, context }) => {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const label = watchItem(currentTicker)?.label ?? currentTicker.replace(/^(BINANCE|NSE|BSE|INDEX):/, "");

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, loading]);

  // Grow the box with its content, up to a limit.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input, isOpen]);

  const send = async (text = input) => {
    const prompt = text.trim();
    if (!prompt || loading) return;
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, sender: "user", text: prompt, timestamp: now() }]);
    setInput("");
    setLoading(true);
    try {
      const data = await api<{ reply: string }>("/api/ai-chat", { body: { message: prompt, currentTicker, context } });
      setMessages((prev) => [...prev, { id: `a-${Date.now()}`, sender: "ai", text: data.reply, timestamp: now() }]);
    } catch (err) {
      setMessages((prev) => [...prev, { id: `e-${Date.now()}`, sender: "ai", text: errorMessage(err), timestamp: now(), error: true }]);
    } finally {
      setLoading(false);
      inputRef.current?.focus();
    }
  };

  const suggestions = [
    `Is ${label} overbought on the ${context?.timeframe ?? "1h"} chart?`,
    `Where would a sensible stop loss for ${label} be?`,
    `What does the engine's evidence say about ${label} right now?`,
    "How do I install the Veritick Pine script on TradingView?",
  ];

  return (
    <Drawer open={isOpen} onClose={onClose} label="Ask AI" width="max-w-[440px]">
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-4">
        <div>
          <h2 className="text-sm font-semibold text-ink">Ask AI</h2>
          <p className="text-xs text-ink-3">Context: {label}</p>
        </div>
        <IconButton label="Close" onClick={onClose}>
          <X className="size-[18px]" />
        </IconButton>
      </div>

      <div className="tv-scroll flex-1 overflow-y-auto px-4 py-5" aria-live="polite">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col justify-end">
            <p className="text-sm text-ink-2">
              Ask about {label}, indicator settings, position sizing or the strategy. Answers come from Gemini, grounded in live data and the engine's report; the AI cannot make its own predictions. Analysis, not advice.
            </p>
            <div className="mt-4 flex flex-col items-start gap-2">
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => send(s)}
                  className="rounded-lg border border-line px-3 py-2 text-left text-sm text-ink-2 transition-colors hover:border-line-strong hover:bg-hover hover:text-ink"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <ol className="space-y-5">
            {messages.map((m) =>
              m.sender === "user" ? (
                <li key={m.id} className="flex justify-end">
                  <div className="max-w-[85%] rounded-lg rounded-br-sm bg-hover px-3.5 py-2.5 text-sm text-ink">
                    <p className="whitespace-pre-wrap">{m.text}</p>
                  </div>
                </li>
              ) : (
                <li key={m.id}>
                  {m.error ? (
                    <div className="rounded-lg border border-down/30 bg-down-soft px-3.5 py-2.5 text-sm text-ink">
                      <p className="font-medium">No answer</p>
                      <p className="mt-0.5 text-ink-2">{m.text}</p>
                    </div>
                  ) : (
                    <RichText text={m.text} className="text-sm leading-relaxed text-ink" />
                  )}
                  <p className="mt-1.5 text-xs text-ink-3">{m.timestamp}</p>
                </li>
              )
            )}
            {loading && (
              <li className="flex items-center gap-2 text-sm text-ink-3" role="status">
                <Spinner className="size-3.5" /> Thinking…
              </li>
            )}
          </ol>
        )}
        <div ref={endRef} />
      </div>

      <form
        className="shrink-0 border-t border-line p-3"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <div className="flex items-end gap-2 rounded-lg border border-line-strong bg-surface p-1.5 pl-3 focus-within:border-ink focus-within:ring-2 focus-within:ring-ink/10">
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            placeholder={`Ask about ${label}…`}
            aria-label="Message"
            data-autofocus
            className="max-h-40 min-h-8 flex-1 resize-none bg-transparent py-1.5 text-sm text-ink placeholder:text-ink-3 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!input.trim() || loading}
            aria-label="Send"
            className="flex size-8 shrink-0 items-center justify-center rounded-md bg-ink text-ink-inverse transition-opacity hover:opacity-85 disabled:opacity-30"
          >
            <ArrowUp className="size-4" />
          </button>
        </div>
        <p className="mt-1.5 px-1 text-xs text-ink-3">Enter to send, Shift+Enter for a new line</p>
      </form>
    </Drawer>
  );
};
