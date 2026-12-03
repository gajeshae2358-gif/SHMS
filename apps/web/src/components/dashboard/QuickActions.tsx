"use client";

import React from "react";
import { PlusCircle, Camera, Pill, Bot, ArrowRight } from "lucide-react";
import { useTranslation } from "@/lib/i18n";

interface QuickActionsProps {
  onOpenRecordVital: () => void;
  onOpenScanFood: () => void;
  onOpenMedication: () => void;
  onOpenAiChat: () => void;
}

export const QuickActions: React.FC<QuickActionsProps> = ({
  onOpenRecordVital,
  onOpenScanFood,
  onOpenMedication,
  onOpenAiChat,
}) => {
  const { t } = useTranslation();

  const actions = [
    {
      id: "vital",
      title: t.quickActions.recordVital,
      desc: "Log BP, Glucose, Temp, or SpO2 manually",
      icon: PlusCircle,
      gradient: "from-orange-500/20 via-orange-500/10 to-transparent",
      borderColor: "border-orange-500/40",
      accent: "text-brand-orange",
      onClick: onOpenRecordVital,
    },
    {
      id: "food",
      title: t.quickActions.scanMeal,
      desc: "AI photo breakdown of Indian meals (IFCT)",
      icon: Camera,
      gradient: "from-emerald-500/20 via-emerald-500/10 to-transparent",
      borderColor: "border-emerald-500/40",
      accent: "text-brand-emerald",
      onClick: onOpenScanFood,
    },
    {
      id: "med",
      title: t.quickActions.logMed,
      desc: "Confirm morning or evening dose intake",
      icon: Pill,
      gradient: "from-cyan-500/20 via-cyan-500/10 to-transparent",
      borderColor: "border-cyan-500/40",
      accent: "text-brand-cyan",
      onClick: onOpenMedication,
    },
    {
      id: "ai",
      title: t.quickActions.askAi,
      desc: "Bilingual health questions & trends review",
      icon: Bot,
      gradient: "from-purple-500/20 via-purple-500/10 to-transparent",
      borderColor: "border-purple-500/40",
      accent: "text-brand-purple",
      onClick: onOpenAiChat,
    },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {actions.map((act) => {
        const Icon = act.icon;
        return (
          <button
            key={act.id}
            onClick={act.onClick}
            className={`group text-left relative overflow-hidden rounded-2xl border ${act.borderColor} bg-gradient-to-br ${act.gradient} p-4 transition-all duration-300 hover:-translate-y-1 hover:shadow-lg glass-card flex flex-col justify-between`}
          >
            <div className="flex items-start justify-between w-full">
              <div
                className={`flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700/80 ${act.accent}`}
              >
                <Icon className="h-5 w-5" />
              </div>
              <ArrowRight className="h-4 w-4 text-slate-400 dark:text-slate-500 group-hover:text-slate-900 dark:group-hover:text-white group-hover:translate-x-1 transition-all" />
            </div>

            <div className="mt-4">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-brand-orange transition-colors">
                {act.title}
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-snug line-clamp-2">
                {act.desc}
              </p>
            </div>
          </button>
        );
      })}
    </div>
  );
};

