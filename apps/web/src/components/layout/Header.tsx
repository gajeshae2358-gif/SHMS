"use client";

import React, { useState, useEffect, useRef } from "react";
import { Search, Eye, Menu, UserCheck, X, Sun, Moon } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
import { ApiClient } from "@/lib/api";
import { useTheme } from "@/lib/theme";

interface HeaderProps {
  onOpenNotifications?: () => void;
  onOpenProfile?: () => void;
  onToggleSidebar?: () => void;
  onSelectPatient?: () => void;
  alertCount?: number;
}

interface SearchPatientResult {
  id: string;
  full_name: string;
  email?: string;
  age?: number | null;
  sex?: string | null;
  condition?: string;
}

export const Header: React.FC<HeaderProps> = ({
  onOpenNotifications,
  onOpenProfile,
  onToggleSidebar,
  onSelectPatient,
  alertCount = 0,
}) => {
  const { language, setLanguage, t, seniorMode, setSeniorMode } = useTranslation();
  const { user, isAdmin, isCaretaker, activeSubject, setActiveSubject } = useAuth();
  const { theme, resolvedTheme, setTheme } = useTheme();

  const canSearchPatients = isAdmin || isCaretaker;
  const [searchTerm, setSearchTerm] = useState("");
  const [results, setResults] = useState<SearchPatientResult[]>([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const searchContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (!canSearchPatients || !user?.token) {
      setResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      const data = await ApiClient.searchPatients(searchTerm);
      setResults(data);
      setSearching(false);
    }, 200);
    return () => clearTimeout(timer);
  }, [searchTerm, canSearchPatients, user?.token]);

  const handleChoosePatient = (p: SearchPatientResult) => {
    setActiveSubject({
      id: p.id,
      fullName: p.full_name,
      age: p.age,
      sex: p.sex,
      condition: p.condition,
    });
    setSearchTerm(p.full_name);
    setDropdownOpen(false);
    if (onSelectPatient) onSelectPatient();
  };

  const isNight = resolvedTheme === "dark";

  return (
    <header className="sticky top-0 z-10 flex h-16 w-full items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-[#0A0E19]/85 px-4 md:px-6 backdrop-blur-md transition-colors duration-200">
      {/* Left: Hamburger, System Status & Patient Search (Admin & Caretaker) */}
      <div className="flex items-center space-x-2.5 md:space-x-5 min-w-0">
        {onToggleSidebar && (
          <button
            onClick={onToggleSidebar}
            aria-label="Toggle menu"
            className="md:hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900/60 p-2 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
          >
            <Menu className="h-5 w-5" />
          </button>
        )}

        <div className="hidden lg:flex items-center space-x-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"></span>
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500"></span>
          </span>
          <span className="text-[11px] font-semibold tracking-wider text-emerald-700 dark:text-emerald-400">
            {t.systemNormal}
          </span>
        </div>

        {/* Search Bar: Patient Search available ONLY for Admin & Caretaker */}
        {canSearchPatients ? (
          <div className="flex items-center gap-2.5">
            <div ref={searchContainerRef} className="relative w-44 sm:w-60 md:w-72">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchTerm}
                onFocus={() => setDropdownOpen(true)}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setDropdownOpen(true);
                }}
                placeholder="Search patient / candidate name..."
                className="h-9 w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900/80 pl-9 pr-8 text-xs text-slate-900 dark:text-slate-200 placeholder-slate-500 focus:border-brand-orange focus:outline-none focus:ring-1 focus:ring-brand-orange transition-all"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm("");
                    setDropdownOpen(true);
                  }}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-300"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}

              {dropdownOpen && (
                <div className="absolute left-0 right-0 mt-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728] shadow-2xl overflow-hidden z-50">
                  <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex justify-between">
                    <span>{isAdmin ? "All Candidates" : "Assigned Candidates"}</span>
                    {searching && <span className="text-cyan-700 dark:text-brand-cyan">Searching...</span>}
                  </div>
                  <div className="max-h-64 overflow-y-auto divide-y divide-slate-200/80 dark:divide-slate-800/60">
                    {results.length === 0 ? (
                      <div className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                        No matching patient found.
                      </div>
                    ) : (
                      results.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => handleChoosePatient(p)}
                          className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors ${
                            activeSubject.id === p.id ? "bg-orange-50 dark:bg-brand-orange/10" : ""
                          }`}
                        >
                          <div className="flex items-center space-x-2.5 min-w-0">
                            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-cyan-100 dark:bg-cyan-500/20 text-cyan-800 dark:text-cyan-300 text-xs font-bold">
                              {p.full_name[0]?.toUpperCase() || "C"}
                            </div>
                            <div className="min-w-0">
                              <span className="block text-xs font-bold text-slate-900 dark:text-white truncate">
                                {p.full_name}
                              </span>
                              <span className="block text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                {p.email || p.id} {p.age ? `• ${p.age}y` : ""}
                              </span>
                            </div>
                          </div>
                          <UserCheck className="h-3.5 w-3.5 shrink-0 text-cyan-600 dark:text-brand-cyan" />
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <span className="hidden xl:inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/30 bg-cyan-50 dark:bg-cyan-500/10 px-2.5 py-1 text-[11px] font-semibold text-cyan-800 dark:text-cyan-300">
              <UserCheck className="h-3.5 w-3.5" />
              Viewing: {activeSubject.fullName}
            </span>
          </div>
        ) : (
          user && (
            <div className="hidden sm:flex items-center gap-2 rounded-xl border border-cyan-500/30 bg-cyan-50 dark:bg-cyan-500/10 px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200">
              <UserCheck className="h-3.5 w-3.5 text-cyan-700 dark:text-brand-cyan" />
              <span>
                Candidate: <strong className="text-slate-900 dark:text-white">{user.fullName}</strong>
              </span>
            </div>
          )
        )}
      </div>

      {/* Right: Day/Night Toggle, Senior Mode & Language */}
      <div className="flex items-center space-x-1.5 md:space-x-2.5">
        {/* Day / Night ON-OFF Switch */}
        <button
          type="button"
          role="switch"
          aria-checked={isNight}
          aria-label={isNight ? "Night mode on, switch to Day mode" : "Day mode on, switch to Night mode"}
          title={isNight ? "Night Mode (ON) — Switch to Day Mode" : "Day Mode (OFF) — Switch to Night Mode"}
          onClick={() => setTheme(isNight ? "light" : "dark")}
          className={`relative inline-flex h-8 w-16 shrink-0 cursor-pointer items-center rounded-full border p-1 transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-brand-orange/40 ${
            isNight
              ? "border-slate-700 bg-slate-900/90"
              : "border-amber-300 bg-amber-100"
          }`}
        >
          <span className="sr-only">Toggle Day and Night mode</span>
          <span className="flex w-full items-center justify-between px-1 text-[10px] font-bold">
            <Sun className={`h-3.5 w-3.5 transition-opacity ${isNight ? "text-slate-500 opacity-60" : "opacity-0"}`} />
            <Moon className={`h-3.5 w-3.5 transition-opacity ${isNight ? "opacity-0" : "text-slate-500 opacity-70"}`} />
          </span>
          <span
            className={`absolute left-1 flex h-6 w-6 items-center justify-center rounded-full shadow-md transition-transform duration-200 ${
              isNight
                ? "translate-x-8 bg-slate-800 text-brand-orange border border-slate-600"
                : "translate-x-0 bg-white text-amber-500 border border-amber-200"
            }`}
          >
            {isNight ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
          </span>
        </button>

        {/* Senior Mode Toggle */}
        <button
          onClick={() => setSeniorMode(!seniorMode)}
          title={seniorMode ? t.seniorModeActive : t.seniorMode}
          className={`flex items-center space-x-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-all ${
            seniorMode
              ? "border-amber-500 bg-amber-100 dark:bg-amber-400/20 text-amber-800 dark:text-amber-300 ring-2 ring-amber-400/30 font-bold"
              : "border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900/60 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:border-slate-300 dark:hover:border-slate-700"
          }`}
        >
          <Eye className="h-4 w-4" />
          <span className="hidden sm:inline">{t.seniorMode}</span>
        </button>

        {/* Language Switcher */}
        <div className="flex items-center rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900/60 p-0.5">
          <button
            onClick={() => setLanguage("en")}
            className={`rounded-lg px-2 py-1 text-xs font-semibold transition-all ${
              language === "en"
                ? "bg-brand-orange text-white shadow-sm"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            }`}
          >
            EN
          </button>
          <button
            onClick={() => setLanguage("ta")}
            className={`rounded-lg px-2 py-1 text-xs font-semibold transition-all ${
              language === "ta"
                ? "bg-brand-orange text-white shadow-sm"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            }`}
          >
            தமிழ்
          </button>
        </div>
      </div>
    </header>
  );
};
