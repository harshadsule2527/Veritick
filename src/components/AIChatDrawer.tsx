import React, { useState, useRef, useEffect } from "react";
import { ChatMessage } from "../types";
import { api, errorMessage } from "../lib/api";
import { Bot, Send, X, Sparkles, User, RefreshCcw } from "lucide-react";

interface AIChatDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  currentTicker: string;
}

export const AIChatDrawer: React.FC<AIChatDrawerProps> = ({
  isOpen,
  onClose,
  currentTicker,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "m-1",
      sender: "ai",
      text: `Hello! I am TradeVisor AI Advisor. I am currently monitoring ${currentTicker}. Ask me anything about current technical structures, indicator settings, risk sizing, or strategy backtests!`,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  if (!isOpen) return null;

  const handleSend = async () => {
    if (!input.trim() || loading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      sender: "user",
      text: input,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    setMessages((prev) => [...prev, userMsg]);
    const currentPrompt = input;
    setInput("");
    setLoading(true);

    try {
      const data = await api<{ reply: string }>("/api/ai-chat", {
        body: { message: currentPrompt, currentTicker },
      });
      const aiReplyText = data.reply;

      const aiMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        sender: "ai",
        text: aiReplyText,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      };

      setMessages((prev) => [...prev, aiMsg]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          sender: "ai",
          text: `⚠ ${errorMessage(err)}`,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-black/60 backdrop-blur-sm flex justify-end">
      <div className="w-full max-w-lg bg-[#0e121b] border-l border-gray-800 h-full flex flex-col shadow-2xl">
        {/* Chat Drawer Header */}
        <div className="p-4 bg-[#090c14] border-b border-gray-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-blue-600 flex items-center justify-center text-white shadow-md">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-white text-sm">TradeVisor AI Advisor</h3>
                <span className="bg-emerald-500/20 text-emerald-400 text-[10px] font-bold px-2 py-0.5 rounded">
                  ONLINE
                </span>
              </div>
              <p className="text-[11px] text-gray-400 font-mono">Monitoring {currentTicker}</p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-gray-400 hover:text-white bg-gray-800 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Message Log */}
        <div className="flex-1 p-4 overflow-y-auto space-y-4">
          {messages.map((m) => {
            const isUser = m.sender === "user";
            return (
              <div
                key={m.id}
                className={`flex items-start gap-2.5 ${isUser ? "flex-row-reverse" : "flex-row"}`}
              >
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs shrink-0 font-bold ${
                    isUser ? "bg-blue-600 text-white" : "bg-emerald-500 text-gray-950"
                  }`}
                >
                  {isUser ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
                </div>

                <div
                  className={`max-w-[80%] rounded-2xl p-3 text-xs leading-relaxed ${
                    isUser
                      ? "bg-blue-600 text-white rounded-tr-none"
                      : "bg-gray-900 border border-gray-800 text-gray-200 rounded-tl-none font-sans"
                  }`}
                >
                  <p className="whitespace-pre-wrap">{m.text}</p>
                  <span className="text-[9px] text-gray-400 block mt-1.5 text-right font-mono">
                    {m.timestamp}
                  </span>
                </div>
              </div>
            );
          })}

          {loading && (
            <div className="flex items-center gap-2 text-xs text-gray-400 font-mono italic p-2 bg-gray-900/50 rounded-xl border border-gray-800 w-fit">
              <Sparkles className="w-3.5 h-3.5 text-amber-300 animate-spin" />
              TradeVisor AI is thinking...
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Quick Suggestion Chips */}
        <div className="p-2 border-t border-gray-800/80 bg-[#090c14] flex overflow-x-auto gap-1.5 text-[11px] font-mono no-scrollbar">
          <button
            onClick={() => setInput(`Is ${currentTicker} overbought on the 1h chart?`)}
            className="bg-gray-800 hover:bg-gray-700 text-gray-300 px-2.5 py-1 rounded-lg shrink-0 cursor-pointer"
          >
            Overbought check?
          </button>
          <button
            onClick={() => setInput(`What is the recommended stop loss for ${currentTicker}?`)}
            className="bg-gray-800 hover:bg-gray-700 text-gray-300 px-2.5 py-1 rounded-lg shrink-0 cursor-pointer"
          >
            Stop loss target?
          </button>
          <button
            onClick={() => setInput("How do I install TradeVisor AI PineScript on TradingView?")}
            className="bg-gray-800 hover:bg-gray-700 text-gray-300 px-2.5 py-1 rounded-lg shrink-0 cursor-pointer"
          >
            PineScript help?
          </button>
        </div>

        {/* Input Bar */}
        <div className="p-3 bg-[#090c14] border-t border-gray-800 flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSend()}
            placeholder="Ask AI advisor about setups or indicators..."
            className="flex-1 bg-gray-900 border border-gray-700 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500 font-sans"
          />
          <button
            onClick={handleSend}
            disabled={!input.trim() || loading}
            className="bg-emerald-500 hover:bg-emerald-400 text-gray-950 p-2.5 rounded-xl transition-all cursor-pointer disabled:opacity-50"
          >
            <Send className="w-4 h-4 fill-gray-950" />
          </button>
        </div>
      </div>
    </div>
  );
};
