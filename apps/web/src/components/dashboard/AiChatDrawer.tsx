"use client";

import React, { useState, useEffect } from "react";
import { Bot, Send, Volume2, X, AlertTriangle, ShieldCheck, Sparkles } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { ApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";

interface AiChatDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenSOS: () => void;
}

interface Message {
  id: string;
  sender: "user" | "ai";
  text: string;
  isEmergency?: boolean;
  isRefusal?: boolean;
  timestamp: string;
}

export const AiChatDrawer: React.FC<AiChatDrawerProps> = ({ isOpen, onClose, onOpenSOS }) => {
  const { t, language } = useTranslation();
  const { user, activeSubject, isCandidate } = useAuth();

  const targetSubjectId = isCandidate && user ? user.id : activeSubject.id;
  const displayName = (isCandidate && user ? user.fullName : activeSubject.fullName) || "Candidate";

  const buildInitial = (name: string, lang: string): Message => ({
    id: `initial-${targetSubjectId}-${lang}`,
    sender: "ai",
    text:
      lang === "ta"
        ? `வணக்கம் ${name}! நான் உங்கள் AI உடல்நல உதவியாளர். உங்கள் இரத்த அழுத்தம், இதய துடிப்பு மற்றும் ஆரோக்கிய பழக்கங்கள் பற்றி நீங்கள் கேட்கலாம்.`
        : `Welcome ${name}! I am your AI Health Assistant. You can ask about your recorded vitals, medication timings, or lifestyle wellness habits.`,
    timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
  });

  const [messages, setMessages] = useState<Message[]>(() => [buildInitial(displayName, language)]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setMessages([buildInitial(displayName, language)]);
  }, [targetSubjectId, displayName, language]);

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!input.trim() || loading) return;

    const userText = input.trim();
    setInput("");
    const userMsg: Message = {
      id: "u-" + Date.now(),
      sender: "user",
      text: userText,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };
    setMessages((prev) => [...prev, userMsg]);
    setLoading(true);

    const res = await ApiClient.sendChatMessage(userText, language, targetSubjectId);
    setLoading(false);

    if (res?.data) {
      const aiMsg: Message = {
        id: "ai-" + Date.now(),
        sender: "ai",
        text: res.data.message,
        isEmergency: res.data.is_emergency,
        isRefusal: res.data.safety_outcome === "refused_clinical_claim",
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      };
      setMessages((prev) => [...prev, aiMsg]);
    }
  };

  const playTTS = (text: string) => {
    if ("speechSynthesis" in window) {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = language === "ta" ? "ta-IN" : "en-US";
      window.speechSynthesis.speak(utterance);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50 dark:bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="flex h-full w-full max-w-md flex-col border-l border-slate-200 dark:border-slate-800 bg-[#F4F6FB] dark:bg-[#0A0E19] shadow-2xl">
        {/* Drawer Header */}
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 p-4 bg-white dark:bg-[#101728]/80">
          <div className="flex items-center space-x-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-tr from-brand-orange to-purple-600 text-white shadow-glow">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                {t.ai.title}
                <Sparkles className="h-3 w-3 text-brand-orange" />
              </h3>
              <p className="text-[10px] text-slate-600 dark:text-slate-400">Context: {displayName} • Grounded</p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close AI chat drawer"
            className="rounded-xl p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Clinical Disclaimer Banner */}
        <div className="border-b border-slate-200 dark:border-slate-800/80 bg-slate-100 dark:bg-slate-900/40 px-4 py-2 text-[10px] text-slate-600 dark:text-slate-400 leading-tight">
          <ShieldCheck className="inline h-3.5 w-3.5 text-cyan-700 dark:text-brand-cyan mr-1" />
          {t.ai.disclaimer}
        </div>

        {/* Chat History */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex flex-col ${m.sender === "user" ? "items-end" : "items-start"}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl p-3 text-xs leading-relaxed ${
                  m.sender === "user"
                    ? "bg-brand-orange text-white rounded-br-none shadow"
                    : m.isEmergency
                    ? "border border-red-500/50 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200 rounded-bl-none"
                    : m.isRefusal
                    ? "border border-amber-500/40 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 rounded-bl-none"
                    : "border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161F36] text-slate-800 dark:text-slate-200 rounded-bl-none shadow-sm"
                }`}
              >
                {m.isEmergency && (
                  <div className="mb-2 flex items-center gap-1 text-[11px] font-bold text-red-600 dark:text-red-400">
                    <AlertTriangle className="h-4 w-4" />
                    <span>EMERGENCY ESCALATION</span>
                  </div>
                )}

                <p className="whitespace-pre-wrap">{m.text}</p>

                {m.sender === "ai" && (
                  <div className="mt-2 flex items-center justify-between pt-1 border-t border-slate-200 dark:border-slate-800/50">
                    <button
                      onClick={() => playTTS(m.text)}
                      className="flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400 hover:text-cyan-700 dark:hover:text-brand-cyan transition-colors"
                    >
                      <Volume2 className="h-3 w-3" />
                      <span>{t.ai.listenAudio}</span>
                    </button>
                    <span className="text-[9px] text-slate-500">{m.timestamp}</span>
                  </div>
                )}

                {m.isEmergency && (
                  <button
                    onClick={onOpenSOS}
                    className="mt-2 w-full rounded-xl bg-red-600 py-1.5 text-center text-xs font-bold text-white hover:bg-red-500 transition-all shadow"
                  >
                    Open Emergency SOS
                  </button>
                )}
              </div>
            </div>
          ))}

          {loading && (
            <div className="flex items-center space-x-2 text-xs text-slate-600 dark:text-slate-400">
              <Bot className="h-4 w-4 text-brand-orange animate-spin" />
              <span>Analyzing grounded health telemetry...</span>
            </div>
          )}
        </div>

        {/* Input Form */}
        <form onSubmit={handleSend} className="border-t border-slate-200 dark:border-slate-800 p-3 bg-white dark:bg-[#101728]/80">
          <div className="flex items-center space-x-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t.ai.placeholder}
              className="flex-1 rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:border-brand-orange focus:outline-none focus:ring-1 focus:ring-brand-orange"
            />
            <button
              type="submit"
              disabled={!input.trim() || loading}
              aria-label="Send message to AI assistant"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-orange text-white disabled:opacity-50 hover:bg-orange-500 transition-all active:scale-95"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
