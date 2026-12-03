"use client";

import React, { useState, useEffect } from "react";
import {
  LayoutDashboard,
  Users,
  Activity,
  FileText,
  Bell,
  Watch,
  Bot,
  Utensils,
  Pill,
  ShieldAlert,
  ShieldCheck,
  Settings,
  ChevronLeft,
  ChevronRight,
  HeartPulse,
  LogIn,
  X,
} from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";

interface SidebarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  onOpenSOS: () => void;
  onOpenLogin: () => void;
  alertCount?: number;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  setActiveTab,
  onOpenSOS,
  onOpenLogin,
  alertCount = 0,
  mobileOpen = false,
  onCloseMobile,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const { t } = useTranslation();
  const { user, isAdmin, isCaretaker } = useAuth();

  useEffect(() => {
    if (!mobileOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onCloseMobile?.();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [mobileOpen, onCloseMobile]);

  const handleSelectTab = (tabId: string) => {
    setActiveTab(tabId);
    onCloseMobile?.();
  };

  const showLabels = !collapsed || mobileOpen;

  const navItems = [
    { id: "dashboard", label: t.nav.dashboard, icon: LayoutDashboard },
    ...(isAdmin || isCaretaker ? [{ id: "patients", label: t.nav.patients, icon: Users }] : []),
    { id: "live", label: t.nav.liveMonitor, icon: Activity },
    { id: "reports", label: t.nav.reports, icon: FileText },
    { id: "alerts", label: t.nav.alerts, icon: Bell, badge: alertCount > 0 ? alertCount : undefined },
    { id: "devices", label: t.nav.devices, icon: Watch },
    { id: "assistant", label: t.nav.assistant, icon: Bot },
    { id: "nutrition", label: t.nav.nutrition, icon: Utensils },
    { id: "medications", label: t.nav.medications, icon: Pill },
    { id: "settings", label: t.nav.settings, icon: Settings },
  ];

  return (
    <>
      {/* Mobile Backdrop */}
      <div
        onClick={onCloseMobile}
        aria-hidden="true"
        className={`fixed inset-0 z-40 bg-black/50 dark:bg-black/60 backdrop-blur-sm transition-opacity duration-300 md:hidden ${
          mobileOpen ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
        }`}
      />

      <aside
        aria-label="Primary navigation"
        className={`fixed inset-y-0 left-0 z-50 flex flex-col justify-between border-r border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0A0E19]/95 backdrop-blur-md transition-all duration-300 ease-in-out md:relative md:z-20 md:translate-x-0 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        } ${collapsed ? "w-64 md:w-20" : "w-64"}`}
      >
        <div>
          {/* Brand Header */}
          <div className="flex h-16 items-center justify-between px-4 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center space-x-3 overflow-hidden">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-tr from-brand-orange to-orange-400 text-white shadow-glow">
                <HeartPulse className="h-6 w-6" />
              </div>
              {showLabels && (
                <div className="leading-tight">
                  <span className="font-bold tracking-wider text-slate-900 dark:text-white text-base">ANTIGRAVITY</span>
                  <span className="block text-[10px] font-semibold text-orange-700 dark:text-brand-orange tracking-widest uppercase">
                    HEALTH AI
                  </span>
                </div>
              )}
            </div>
            <button
              onClick={() => setCollapsed(!collapsed)}
              aria-label="Toggle navigation drawer"
              className="hidden md:inline-flex rounded-lg p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
            >
              {collapsed ? <ChevronRight className="h-5 w-5" /> : <ChevronLeft className="h-5 w-5" />}
            </button>
            <button
              onClick={onCloseMobile}
              aria-label="Close navigation drawer"
              className="md:hidden rounded-lg p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Navigation List */}
          <nav className="mt-4 space-y-1 px-3 overflow-y-auto max-h-[calc(100vh-11rem)]">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => handleSelectTab(item.id)}
                  className={`group flex w-full items-center rounded-xl px-3 py-3 md:py-2.5 text-sm font-medium transition-colors ${
                    isActive
                      ? "bg-gradient-to-r from-orange-500/15 dark:from-brand-orange/20 to-transparent text-orange-700 dark:text-brand-orange border-l-2 border-brand-orange font-bold"
                      : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-200"
                  }`}
                >
                  <Icon
                    className={`h-5 w-5 shrink-0 ${
                      isActive ? "text-orange-600 dark:text-brand-orange" : "text-slate-500 dark:text-slate-400 group-hover:text-slate-800 dark:group-hover:text-slate-200"
                    }`}
                  />
                  {showLabels && <span className="ml-3 truncate font-medium">{item.label}</span>}
                  {showLabels && item.badge && (
                    <span className="ml-auto rounded-full bg-rose-100 dark:bg-brand-crimson/20 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:text-brand-crimson">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}

            {/* Admin Console Tab - ONLY visible to Admin */}
            {isAdmin && (
              <button
                onClick={() => handleSelectTab("admin")}
                className={`group flex w-full items-center rounded-xl px-3 py-3 md:py-2.5 text-sm font-medium transition-colors ${
                  activeTab === "admin"
                    ? "bg-gradient-to-r from-amber-400/20 to-transparent text-amber-800 dark:text-amber-300 border-l-2 border-amber-500 dark:border-amber-400 font-bold"
                    : "text-amber-700 dark:text-amber-400/80 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-amber-900 dark:hover:text-amber-300"
                }`}
              >
                <ShieldCheck className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
                {showLabels && <span className="ml-3 truncate font-semibold">Admin Console</span>}
                {showLabels && (
                  <span className="ml-auto rounded-md bg-amber-100 dark:bg-amber-400/20 px-1.5 py-0.5 text-[9px] font-black text-amber-800 dark:text-amber-300">
                    ADMIN
                  </span>
                )}
              </button>
            )}
          </nav>
        </div>

        {/* Bottom Area: User Switcher / Login & SOS Button */}
        <div className="p-3 border-t border-slate-200 dark:border-slate-800/80 space-y-2">
          <button
            onClick={() => {
              onCloseMobile?.();
              onOpenLogin();
            }}
            className="flex w-full items-center justify-center space-x-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-900/80 py-2 px-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-all"
          >
            <LogIn className="h-4 w-4 shrink-0 text-cyan-600 dark:text-brand-cyan" />
            {showLabels && (
              <span className="truncate">
                {user ? `Switch (${user.fullName})` : "Sign In"}
              </span>
            )}
          </button>

          <button
            onClick={() => {
              onCloseMobile?.();
              onOpenSOS();
            }}
            className="flex w-full items-center justify-center space-x-2 rounded-xl bg-gradient-to-r from-red-600 via-rose-600 to-red-600 py-3 text-white font-bold shadow-lg shadow-red-900/30 hover:from-red-500 hover:to-rose-500 transition-all active:scale-[0.98] glow-crimson"
          >
            <ShieldAlert className="h-5 w-5 animate-pulse" />
            {showLabels && <span className="tracking-wide text-xs">{t.sos.buttonLabel}</span>}
          </button>
        </div>
      </aside>
    </>
  );
};
