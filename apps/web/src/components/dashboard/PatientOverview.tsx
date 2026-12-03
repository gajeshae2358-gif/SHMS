"use client";

import React from "react";
import { UserCheck, Shield, Watch, Clock, Award } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";

export const PatientOverview: React.FC = () => {
  const { t } = useTranslation();
  const { user, activeSubject, isCandidate } = useAuth();

  const displayName = isCandidate && user ? user.fullName : activeSubject.fullName;
  const initials = displayName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join("");
  const condition = activeSubject.condition || t.patient.monitoredCondition;
  const metaLine = [
    activeSubject.age ? `${activeSubject.age} yrs` : null,
    activeSubject.sex && activeSubject.sex !== "unspecified"
      ? activeSubject.sex[0].toUpperCase() + activeSubject.sex.slice(1)
      : null,
  ]
    .filter(Boolean)
    .join(" • ");

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/90 p-5 glass-card shadow-card">
      <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800/80 pb-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <UserCheck className="h-4 w-4 text-cyan-700 dark:text-brand-cyan" />
          {t.patient.title}
        </h3>
        <span className="flex items-center gap-1.5 rounded-full bg-emerald-100 dark:bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400"></span>
          VERIFIED CONSENT
        </span>
      </div>

      <div className="mt-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        {/* Candidate identity card */}
        <div className="flex items-center space-x-3.5">
          <div className="relative">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-tr from-cyan-600 to-blue-600 text-lg font-black text-white shadow-cyanGlow">
              {initials || "C"}
            </div>
            <div className="absolute -bottom-1 -right-1 rounded-full bg-white dark:bg-slate-900 p-0.5 border border-slate-300 dark:border-slate-700">
              <Shield className="h-3.5 w-3.5 text-brand-orange" />
            </div>
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <h4 className="text-base font-extrabold text-slate-900 dark:text-white">{displayName}</h4>
              {metaLine && (
                <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
                  {metaLine}
                </span>
              )}
            </div>
            <p className="text-xs text-cyan-700 dark:text-brand-cyan font-medium mt-0.5">{condition}</p>
            <div className="flex items-center space-x-3 mt-1.5 text-[11px] text-slate-600 dark:text-slate-400">
              <span className="flex items-center gap-1">
                <Watch className="h-3 w-3 text-slate-500 dark:text-slate-400" />
                Galaxy Watch 6
              </span>
              <span>•</span>
              <span className="flex items-center gap-1">
                <Clock className="h-3 w-3 text-slate-500 dark:text-slate-400" />
                Synced 15m ago
              </span>
            </div>
          </div>
        </div>

        {/* Health Score Circular Badge */}
        <div className="flex items-center space-x-4 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800/80 rounded-xl p-3">
          <div className="relative flex h-14 w-14 items-center justify-center">
            <svg className="h-full w-full -rotate-90 transform" viewBox="0 0 36 36">
              <path
                className="text-slate-200 dark:text-slate-800"
                strokeWidth="3.5"
                stroke="currentColor"
                fill="none"
                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
              />
              <path
                className="text-brand-orange"
                strokeDasharray="92, 100"
                strokeWidth="3.5"
                strokeLinecap="round"
                stroke="currentColor"
                fill="none"
                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
              />
            </svg>
            <div className="absolute flex flex-col items-center">
              <span className="text-sm font-black text-slate-900 dark:text-white">92</span>
            </div>
          </div>
          <div>
            <div className="flex items-center gap-1 text-xs font-bold text-slate-900 dark:text-white">
              <Award className="h-3.5 w-3.5 text-brand-orange" />
              {t.patient.healthScore}
            </div>
            <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold mt-0.5">High Stability Index</p>
            <p className="text-[10px] text-slate-600 dark:text-slate-400">Adherence 96% • Vitals Stable</p>
          </div>
        </div>
      </div>
    </div>
  );
};
