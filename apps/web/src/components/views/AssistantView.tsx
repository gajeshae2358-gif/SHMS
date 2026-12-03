"use client";

import React, { useState, useEffect } from "react";
import { Bot, Send, Volume2, Sparkles, ShieldCheck, AlertTriangle } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { ApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";

interface AssistantViewProps {
  onOpenSOS: () => void;
}

export const AssistantView: React.FC<AssistantViewProps> = ({ onOpenSOS }) => {
  const { t, language } = useTranslation();
  const { user, activeSubject, isCandidate } = useAuth();

  const targetSubjectId = isCandidate && user ? user.id : activeSubject.id;
  const displayName = (isCandidate && user ? user.fullName : activeSubject.fullName) || "Candidate";

  const buildWelcomeMessage = (name: string, lang: string) => ({
    id: `init-${targetSubjectId}-${lang}`,
    sender: "ai",
    text:
      lang === "ta"
        ? `வணக்கம் ${name}! நான் உங்கள் AI உடல்நல உதவியாளர். உங்கள் இரத்த அழுத்தம், இதய துடிப்பு மற்றும் ஆரோக்கிய பழக்கங்கள் பற்றி நீங்கள் என்னிடம் கேட்கலாம்.`
        : `Welcome ${name}! I am your Antigravity AI Health Assistant. I am grounded in your registered health telemetry. How can I assist your health routine today?`,
    timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
  });

  const [messages, setMessages] = useState<any[]>(() => [buildWelcomeMessage(displayName, language)]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setMessages([buildWelcomeMessage(displayName, language)]);
  }, [targetSubjectId, displayName, language]);

  const suggestedPrompts = [
    language === "ta" ? "எனது இரத்த அழுத்தம் எப்படி உள்ளது?" : "How is my blood pressure trending?",
    language === "ta" ? "இன்றைய மருந்து அட்டவணை என்ன?" : "What is my medication schedule today?",
    language === "ta" ? "எனது உடல்நல சுருக்கத்தைக் கொடுங்கள்" : "Summarize my recent health readings",
  ];

  const handleSend = async (textToSend?: string) => {
    const query = textToSend || input;
    if (!query.trim() || loading) return;
    setInput("");

    const userMsg = {
      id: "u-" + Date.now(),
      sender: "user",
      text: query,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };
    setMessages((prev) => [...prev, userMsg]);
    setLoading(true);

    const res = await ApiClient.sendChatMessage(query, language, targetSubjectId);
    setLoading(false);

    if (res?.data) {
      setMessages((prev) => [
        ...prev,
        {
          id: "ai-" + Date.now(),
          sender: "ai",
          text: res.data.message,
          isEmergency: res.data.is_emergency,
          isRefusal: res.data.safety_outcome === "refused_clinical_claim",
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
    }
  };

  const playAudio = (text: string) => {
    if ("speechSynthesis" in window) {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = language === "ta" ? "ta-IN" : "en-US";
      window.speechSynthesis.speak(u);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Bot className="h-5 w-5 text-brand-orange" />
            AI Health Assistant (Grounded Telemetry)
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            Bilingual conversational assistant grounded in {displayName}&apos;s health records • Refusal guardrails active
          </p>
        </div>
        <div className="mt-2 sm:mt-0 flex items-center gap-2">
          <span className="flex items-center gap-1.5 rounded-full bg-cyan-50 dark:bg-cyan-500/10 border border-cyan-500/30 px-3 py-1 text-[11px] font-bold text-cyan-800 dark:text-cyan-400">
            <Sparkles className="h-3.5 w-3.5 text-brand-orange" />
            Candidate: {displayName}
          </span>
        </div>
      </div>

      {/* Safety Notice */}
      <div className="flex items-center gap-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/80 p-3 text-xs text-slate-700 dark:text-slate-300 shadow-sm">
        <ShieldCheck className="h-4 w-4 shrink-0 text-cyan-700 dark:text-brand-cyan" />
        <span>
          <strong>Clinical Safety Guardrail:</strong> AI responses explain recorded vitals and lifestyle habits. The assistant will not diagnose conditions or prescribe/alter medication dosages.
        </span>
      </div>

      {/* Chat Workspace */}
      <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/95 p-5 glass-card shadow-card flex flex-col h-[520px]">
        {/* Messages Scroll Area */}
        <div className="flex-1 overflow-y-auto space-y-4 pr-2">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex flex-col ${m.sender === "user" ? "items-end" : "items-start"}`}
            >
              <div
                className={`max-w-[80%] rounded-2xl p-4 text-xs leading-relaxed ${
                  m.sender === "user"
                    ? "bg-brand-orange text-white rounded-br-none shadow"
                    : m.isEmergency
                    ? "border border-red-500/50 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-100 rounded-bl-none"
                    : m.isRefusal
                    ? "border border-amber-500/50 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 rounded-bl-none"
                    : "border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F36] text-slate-800 dark:text-slate-200 rounded-bl-none"
                }`}
              >
                {m.isEmergency && (
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-red-700 dark:text-red-400">
                    <AlertTriangle className="h-4 w-4" />
                    <span>EMERGENCY ESCALATION ADVISORY</span>
                  </div>
                )}

                <p className="whitespace-pre-wrap">{m.text}</p>

                {m.sender === "ai" && (
                  <div className="mt-3 flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800/60 text-[11px] text-slate-500 dark:text-slate-400">
                    <button
                      onClick={() => playAudio(m.text)}
                      className="flex items-center gap-1 hover:text-cyan-700 dark:hover:text-brand-cyan transition-colors"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      <span>{t.ai.listenAudio}</span>
                    </button>
                    <span>{m.timestamp}</span>
                  </div>
                )}

                {m.isEmergency && (
                  <button
                    onClick={onOpenSOS}
                    className="mt-3 w-full rounded-xl bg-red-600 py-2 text-center text-xs font-bold text-white hover:bg-red-500 transition-all shadow"
                  >
                    Open Emergency SOS Window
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

        {/* Suggested Prompts */}
        <div className="mt-3 flex flex-wrap gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          {suggestedPrompts.map((p, idx) => (
            <button
              key={idx}
              onClick={() => handleSend(p)}
              className="rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-1.5 text-[11px] text-slate-700 dark:text-slate-300 hover:border-brand-orange hover:text-slate-900 dark:hover:text-white transition-all"
            >
              {p}
            </button>
          ))}
        </div>

        {/* Query Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="mt-3 flex items-center space-x-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={t.ai.placeholder}
            className="flex-1 rounded-2xl border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 px-4 py-3 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:border-brand-orange focus:outline-none"
          />
          <button
            type="submit"
            disabled={!input.trim() || loading}
            aria-label="Send message"
            className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-orange text-white hover:bg-orange-500 shadow-glow transition-all active:scale-95 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
};
