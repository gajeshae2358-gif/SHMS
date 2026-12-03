"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  Settings,
  Phone,
  ShieldCheck,
  Download,
  Sun,
  Moon,
  Plus,
  Trash2,
  Check,
  AlertCircle,
} from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { useAuth } from "@/lib/auth";
import { ApiClient } from "@/lib/api";
import { DataExportJob, EmergencyContact } from "@/lib/types";

export const SettingsView: React.FC = () => {
  const { user } = useAuth();
  const { language, setLanguage, seniorMode, setSeniorMode } = useTranslation();
  const { resolvedTheme, setTheme } = useTheme();
  const isNight = resolvedTheme === "dark";

  const [contacts, setContacts] = useState<EmergencyContact[]>([]);
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [settingsSavedMsg, setSettingsSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Add contact state
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactRel, setContactRel] = useState("Family");
  const [addingContact, setAddingContact] = useState(false);

  // Export job state
  const [exporting, setExporting] = useState(false);
  const [exportJob, setExportJob] = useState<DataExportJob | null>(null);

  const loadSettingsAndContacts = useCallback(async () => {
    if (!user?.token) return;
    setLoadingContacts(true);
    setError(null);
    try {
      const [remoteSettings, contactList] = await Promise.all([
        ApiClient.fetchUserSettings(),
        ApiClient.fetchEmergencyContacts(),
      ]);
      if (remoteSettings.language === "en" || remoteSettings.language === "ta") {
        setLanguage(remoteSettings.language);
      }
      if (remoteSettings.theme === "light" || remoteSettings.theme === "dark") {
        setTheme(remoteSettings.theme);
      }
      if (typeof remoteSettings.simple_mode === "boolean") {
        setSeniorMode(remoteSettings.simple_mode);
      }
      setContacts(contactList);
    } catch (err: any) {
      setError(err?.message || "Failed to load saved preferences or contacts.");
    } finally {
      setLoadingContacts(false);
    }
  }, [user?.token, setLanguage, setTheme, setSeniorMode]);

  useEffect(() => {
    loadSettingsAndContacts();
  }, [loadSettingsAndContacts]);

  const persistSetting = async (patch: {
    language?: string;
    theme?: string;
    high_contrast?: boolean;
    simple_mode?: boolean;
  }) => {
    setError(null);
    setSettingsSavedMsg(null);
    try {
      await ApiClient.updateUserSettings(patch);
      setSettingsSavedMsg("Preferences synced to your account.");
      setTimeout(() => setSettingsSavedMsg(null), 2500);
    } catch (err: any) {
      setError(err?.message || "Failed to sync settings to backend.");
    }
  };

  const handleToggleTheme = () => {
    const next = isNight ? "light" : "dark";
    setTheme(next);
    persistSetting({ theme: next });
  };

  const handleChangeLanguage = (nextLang: "en" | "ta") => {
    setLanguage(nextLang);
    persistSetting({ language: nextLang });
  };

  const handleToggleSeniorMode = () => {
    const next = !seniorMode;
    setSeniorMode(next);
    persistSetting({ simple_mode: next, high_contrast: next });
  };

  const handleAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactName.trim() || !contactPhone.trim() || addingContact) return;
    setAddingContact(true);
    setError(null);
    try {
      await ApiClient.addEmergencyContact({
        name: contactName.trim(),
        phone_e164: contactPhone.trim(),
        relationship: contactRel.trim() || "Family",
        priority: contacts.length + 1,
      });
      setContactName("");
      setContactPhone("");
      const updated = await ApiClient.fetchEmergencyContacts();
      setContacts(updated);
    } catch (err: any) {
      setError(err?.message || "Failed to add emergency contact.");
    } finally {
      setAddingContact(false);
    }
  };

  const handleDeleteContact = async (id: string) => {
    setError(null);
    try {
      await ApiClient.deleteEmergencyContact(id);
      setContacts((prev) => prev.filter((c) => c.id !== id));
    } catch (err: any) {
      setError(err?.message || "Failed to remove emergency contact.");
    }
  };

  const triggerArchiveDownload = async () => {
    const { blob, filename } = await ApiClient.downloadDataExport();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setSettingsSavedMsg(`Downloaded DPDP health data archive (${filename}).`);
  };

  const handleExportData = async () => {
    if (exporting) return;
    setExporting(true);
    setError(null);
    setSettingsSavedMsg(null);
    try {
      const job = await ApiClient.requestDataExport();
      setExportJob(job);
      await triggerArchiveDownload();
    } catch (err: any) {
      setError(err?.message || "Failed to export DPDP health data.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="border-b border-slate-200 dark:border-slate-800 pb-4">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Settings className="h-5 w-5 text-brand-orange" />
          System Settings & Accessibility
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
          Configure appearance, accessibility, language, emergency SOS contacts, and DPDP data export
        </p>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-2xl border border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 p-3.5 text-xs text-rose-700 dark:text-rose-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {settingsSavedMsg && (
        <div className="flex items-center gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/10 p-3.5 text-xs text-emerald-800 dark:text-emerald-300">
          <Check className="h-4 w-4 shrink-0" />
          <span>{settingsSavedMsg}</span>
        </div>
      )}

      {/* Accessibility, Theme & Language */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/90 p-5 glass-card space-y-4">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-2">Interface & Accessibility</h3>

        {/* Theme Mode */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-2 border-b border-slate-200 dark:border-slate-800/60">
          <div>
            <span className="block text-xs font-semibold text-slate-900 dark:text-white">Day & Night Vision</span>
            <span className="text-[11px] text-slate-600 dark:text-slate-400">
              {isNight ? "Night Mode (Dark) is ON" : "Day Mode (Light) is ON"}
            </span>
          </div>
          <div className="flex items-center gap-2.5 self-start sm:self-auto">
            <span className={`text-xs font-semibold ${!isNight ? "text-amber-600" : "text-slate-500 dark:text-slate-400"}`}>
              Day
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={isNight}
              aria-label={isNight ? "Night mode on, switch to Day mode" : "Day mode on, switch to Night mode"}
              onClick={handleToggleTheme}
              className={`relative inline-flex h-8 w-16 shrink-0 cursor-pointer items-center rounded-full border p-1 transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-brand-orange/40 ${
                isNight ? "border-slate-700 bg-slate-900" : "border-amber-300 bg-amber-100"
              }`}
            >
              <span
                className={`flex h-6 w-6 items-center justify-center rounded-full shadow-md transition-transform duration-200 ${
                  isNight
                    ? "translate-x-8 bg-slate-800 text-brand-orange border border-slate-600"
                    : "translate-x-0 bg-white text-amber-500 border border-amber-200"
                }`}
              >
                {isNight ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
              </span>
            </button>
            <span className={`text-xs font-semibold ${isNight ? "text-brand-orange" : "text-slate-500"}`}>
              Night
            </span>
          </div>
        </div>

        {/* Language */}
        <div className="flex items-center justify-between py-2 border-b border-slate-200 dark:border-slate-800/60">
          <div>
            <span className="block text-xs font-semibold text-slate-900 dark:text-white">Preferred Language</span>
            <span className="text-[11px] text-slate-600 dark:text-slate-400">Select English or Tamil for all UI and audio</span>
          </div>
          <div className="flex rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 p-0.5">
            <button
              type="button"
              onClick={() => handleChangeLanguage("en")}
              className={`rounded-lg px-3 py-1 text-xs font-bold ${
                language === "en" ? "bg-brand-orange text-white" : "text-slate-600 dark:text-slate-400"
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => handleChangeLanguage("ta")}
              className={`rounded-lg px-3 py-1 text-xs font-bold ${
                language === "ta" ? "bg-brand-orange text-white" : "text-slate-600 dark:text-slate-400"
              }`}
            >
              தமிழ்
            </button>
          </div>
        </div>

        {/* Senior Mode */}
        <div className="flex items-center justify-between py-2">
          <div>
            <span className="block text-xs font-semibold text-slate-900 dark:text-white">Senior Citizen Mode</span>
            <span className="text-[11px] text-slate-600 dark:text-slate-400">High contrast borders, enlarged fonts, and simplified navigation</span>
          </div>
          <button
            type="button"
            onClick={handleToggleSeniorMode}
            className={`rounded-xl px-4 py-1.5 text-xs font-bold transition-all ${
              seniorMode
                ? "bg-amber-400 text-slate-950 font-black shadow-glow"
                : "border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
            }`}
          >
            {seniorMode ? "ACTIVE" : "OFF"}
          </button>
        </div>
      </div>

      {/* Emergency SOS Contacts */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/90 p-5 glass-card space-y-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Phone className="h-4 w-4 text-rose-600 dark:text-brand-crimson" />
          Emergency SOS Dispatch Configuration
        </h3>
        <p className="text-xs text-slate-600 dark:text-slate-400">
          Designated emergency contacts saved to `/api/v1/emergency/contacts`.
        </p>

        <div className="mt-3 space-y-2 text-xs">
          {loadingContacts ? (
            <p className="text-slate-500">Loading emergency contacts...</p>
          ) : contacts.length === 0 ? (
            <p className="text-slate-500">No emergency contacts configured yet.</p>
          ) : (
            contacts.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between rounded-xl bg-slate-50 dark:bg-slate-900/60 p-3 border border-slate-200 dark:border-slate-800"
              >
                <div>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {c.priority}. {c.name}
                  </span>
                  <span className="block text-slate-600 dark:text-slate-400 text-[11px]">
                    {c.phone} • {c.relationship}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-emerald-100 dark:bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                    PRIORITY {c.priority}
                  </span>
                  <button
                    type="button"
                    aria-label={`Delete contact ${c.name}`}
                    onClick={() => handleDeleteContact(c.id)}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/10 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <form onSubmit={handleAddContact} className="pt-2 grid grid-cols-1 sm:grid-cols-4 gap-2">
          <input
            type="text"
            required
            placeholder="Contact name"
            value={contactName}
            onChange={(e) => setContactName(e.target.value)}
            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
          />
          <input
            type="text"
            required
            placeholder="+919876543210"
            value={contactPhone}
            onChange={(e) => setContactPhone(e.target.value)}
            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
          />
          <input
            type="text"
            placeholder="Relationship"
            value={contactRel}
            onChange={(e) => setContactRel(e.target.value)}
            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
          />
          <button
            type="submit"
            disabled={addingContact}
            className="flex items-center justify-center gap-1 rounded-xl bg-brand-orange px-3 py-2 text-xs font-bold text-white hover:bg-orange-500 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{addingContact ? "Adding..." : "Add Contact"}</span>
          </button>
        </form>
      </div>

      {/* Data Protection & Export (DPDP) */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/90 p-5 glass-card space-y-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-cyan-700 dark:text-brand-cyan" />
          Data Rights & Privacy (DPDP Act 2023)
        </h3>
        <p className="text-xs text-slate-600 dark:text-slate-400">
          Export and download your portable health records archive via `/api/v1/users/me/data-export`.
        </p>

        <div className="pt-2 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={exporting}
            onClick={handleExportData}
            className="flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-4 py-2 text-xs font-bold text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition-all disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            <span>{exporting ? "Preparing Export..." : "Export & Download Health Data"}</span>
          </button>
        </div>

        {exportJob && (
          <div className="rounded-xl border border-cyan-500/30 bg-cyan-50 dark:bg-cyan-950/30 p-3 text-xs text-cyan-900 dark:text-cyan-200 flex flex-wrap items-center justify-between gap-2">
            <span>
              Export job `{exportJob.job_id}` • Status: <strong className="uppercase">{exportJob.status}</strong>
            </span>
            <button
              type="button"
              onClick={() => triggerArchiveDownload().catch((err: any) => setError(err?.message || "Download failed."))}
              className="rounded-lg border border-cyan-500/40 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-cyan-800 dark:text-cyan-200 hover:bg-cyan-100 dark:hover:bg-cyan-900/40"
            >
              Download Again
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
