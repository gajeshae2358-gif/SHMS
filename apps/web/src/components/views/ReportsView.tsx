"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  FileText,
  Download,
  Share2,
  Calendar,
  Check,
  ShieldCheck,
  Plus,
  AlertCircle,
  RefreshCw,
  Copy,
} from "lucide-react";
import { ApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTranslation } from "@/lib/i18n";
import { ReportItem, ReportShareResult } from "@/lib/types";

export const ReportsView: React.FC = () => {
  const { user, activeSubject, isAdmin, isCaretaker, isCandidate } = useAuth();
  const { language } = useTranslation();
  const canGenerateReports = isAdmin || isCaretaker;

  const [reports, setReports] = useState<ReportItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Generate report form
  const todayStr = new Date().toISOString().split("T")[0];
  const weekAgoStr = new Date(Date.now() - 7 * 86400_000).toISOString().split("T")[0];
  const [kind, setKind] = useState<"daily" | "weekly" | "monthly">("weekly");
  const [periodStart, setPeriodStart] = useState(weekAgoStr);
  const [periodEnd, setPeriodEnd] = useState(todayStr);
  const [creating, setCreating] = useState(false);

  // Share modal
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [shareTarget, setShareTarget] = useState<ReportItem | null>(null);
  const [shareResult, setShareResult] = useState<ReportShareResult | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const [generatingShare, setGeneratingShare] = useState(false);
  const [copied, setCopied] = useState(false);

  const targetSubjectId = isCandidate && user ? user.id : activeSubject.id || user?.id;

  const loadReports = useCallback(async () => {
    if (!user?.token) return;
    setLoading(true);
    setError(null);
    try {
      const list = await ApiClient.fetchReports(targetSubjectId);
      setReports(list);
    } catch (err: any) {
      setError(err?.message || "Failed to load clinical reports.");
    } finally {
      setLoading(false);
    }
  }, [user?.token, targetSubjectId]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const handleGenerateReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;
    setError(null);
    setStatusMessage(null);
    if (periodEnd < periodStart) {
      setError("End date must be on or after the start date.");
      return;
    }
    setCreating(true);
    try {
      const res = await ApiClient.generateReport({
        kind,
        period_start: periodStart,
        period_end: periodEnd,
        language,
        subject_id: targetSubjectId,
      });
      setStatusMessage(res?.message || "Report generated.");
      await loadReports();
    } catch (err: any) {
      setError(err?.message || "Could not generate report.");
    } finally {
      setCreating(false);
    }
  };

  const handleGenerateShare = async (report: ReportItem) => {
    setShareTarget(report);
    setShareModalOpen(true);
    setShareResult(null);
    setShareError(null);
    setCopied(false);
    setGeneratingShare(true);
    try {
      const data = await ApiClient.createReportShare(report.id, 48);
      setShareResult(data);
    } catch (err: any) {
      setShareError(err?.message || "Failed to generate share link.");
    } finally {
      setGeneratingShare(false);
    }
  };

  const handleDownload = async (report: ReportItem) => {
    setError(null);
    setStatusMessage(null);
    try {
      const { blob, filename } = await ApiClient.downloadReportFile(report.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setStatusMessage(`Downloaded clinical report (${filename}).`);
    } catch (err: any) {
      setError(err?.message || "Failed to export report.");
    }
  };

  const handleCopyShare = async () => {
    if (!shareResult) return;
    const textToCopy = `${window.location.origin}/api/v1${shareResult.share_url}`;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setShareError("Clipboard permission unavailable. Please copy the token manually.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <FileText className="h-5 w-5 text-orange-700 dark:text-brand-orange" />
            Clinical Health Reports & Analytics
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            {canGenerateReports
              ? `Generate and share longitudinal health reports for ${activeSubject.fullName || "your selected candidate"}`
              : "View and download clinical health reports provided by your administrator or caretaker"}
          </p>
        </div>
        <button
          type="button"
          onClick={loadReports}
          disabled={loading}
          className="mt-3 sm:mt-0 flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-2xl border border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 p-3.5 text-xs text-rose-700 dark:text-rose-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {statusMessage && (
        <div className="flex items-center gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/10 p-3.5 text-xs text-emerald-800 dark:text-emerald-300">
          <Check className="h-4 w-4 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Generate Report Form (Admin & Caretaker only) */}
      {canGenerateReports && (
        <form
          onSubmit={handleGenerateReport}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/90 p-5 glass-card shadow-card grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
        >
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Report Type</label>
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as "daily" | "weekly" | "monthly")}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
            >
              <option value="daily">Daily Summary</option>
              <option value="weekly">Weekly Summary</option>
              <option value="monthly">Monthly Summary</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Period Start</label>
            <input
              type="date"
              required
              value={periodStart}
              onChange={(e) => setPeriodStart(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Period End</label>
            <input
              type="date"
              required
              value={periodEnd}
              onChange={(e) => setPeriodEnd(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <button
            type="submit"
            disabled={creating}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-brand-orange px-4 py-2 text-xs font-bold text-white hover:bg-orange-500 transition-all disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            <span>{creating ? "Generating..." : "Generate Report"}</span>
          </button>
        </form>
      )}

      {/* Reports List */}
      {loading && reports.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/90 p-8 text-center text-xs text-slate-500">
          Loading clinical reports...
        </div>
      ) : reports.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/90 p-8 text-center text-xs text-slate-600 dark:text-slate-400">
          {canGenerateReports
            ? "No clinical reports generated yet. Use the form above to generate a report for the selected candidate."
            : "No clinical reports have been provided by your administrator or caretaker yet."}
        </div>
      ) : (
        <div className="space-y-4">
          {reports.map((r) => (
            <div
              key={r.id}
              className="flex flex-col md:flex-row md:items-center justify-between rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/90 p-5 glass-card shadow-card gap-4"
            >
              <div>
                <div className="flex items-center space-x-2">
                  <span
                    className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                      r.kind === "monthly"
                        ? "bg-purple-500/15 dark:bg-purple-500/20 text-purple-700 dark:text-purple-300"
                        : r.kind === "weekly"
                        ? "bg-cyan-500/15 dark:bg-cyan-500/20 text-cyan-700 dark:text-cyan-300"
                        : "bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                    }`}
                  >
                    {r.kind}
                  </span>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white capitalize">
                    {r.kind} Health Report ({r.language.toUpperCase()})
                  </h3>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-2">
                  <Calendar className="h-3.5 w-3.5 text-slate-500" />
                  <span>
                    {r.period_start} to {r.period_end}
                  </span>
                  <span>•</span>
                  <span>Created: {new Date(r.created_at).toLocaleString()}</span>
                </p>
                {r.completeness && (
                  <p className="text-xs text-orange-700 dark:text-brand-orange/90 font-medium mt-2">
                    Status: {r.completeness.status || "recorded"} • BP Days: {r.completeness.bp_days ?? "--"} • HR Samples:{" "}
                    {r.completeness.hr_samples ?? "--"} • Adherence: {r.completeness.adherence_pct ?? "--"}%
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleGenerateShare(r)}
                  className="flex items-center gap-1.5 rounded-xl bg-cyan-500/15 dark:bg-brand-cyan/20 border border-cyan-500/35 dark:border-brand-cyan/40 px-3.5 py-2 text-xs font-bold text-cyan-700 dark:text-brand-cyan hover:bg-brand-cyan hover:text-slate-950 transition-all"
                >
                  <Share2 className="h-4 w-4" />
                  <span>Doctor Share Link</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDownload(r)}
                  className="flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition-all"
                >
                  <Download className="h-4 w-4" />
                  <span>Export Report</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Share Modal */}
      {shareModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 dark:bg-black/70 backdrop-blur-md p-4">
          <div className="relative w-full max-w-md rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728] p-6 shadow-2xl glass-card">
            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-2 flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-cyan-700 dark:text-brand-cyan" />
              Expiring Doctor Share Link
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mb-4 leading-relaxed">
              {shareTarget
                ? `Generated for your ${shareTarget.kind} report (${shareTarget.period_start} to ${shareTarget.period_end}). Valid for 48 hours.`
                : "Generating secure expiring share token."}
            </p>

            {generatingShare ? (
              <div className="flex justify-center p-4">
                <div className="h-6 w-6 animate-spin rounded-full border-2 border-brand-cyan border-t-transparent"></div>
              </div>
            ) : shareError ? (
              <div className="space-y-3">
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
                  {shareError}
                </div>
                <button
                  type="button"
                  onClick={() => setShareModalOpen(false)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-800 py-2.5 text-xs font-bold text-slate-600 dark:text-slate-400"
                >
                  Close
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 text-xs font-mono text-cyan-800 dark:text-cyan-300 break-all select-all space-y-1">
                  <div>Token: {shareResult?.share_token}</div>
                  <div>Path: {shareResult?.share_url}</div>
                  <div className="text-[11px] text-slate-500">
                    Expires: {shareResult?.expires_at ? new Date(shareResult.expires_at).toLocaleString() : "48h"}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopyShare}
                  className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-brand-cyan py-2.5 text-xs font-bold text-slate-950 hover:bg-cyan-400 transition-all shadow"
                >
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  <span>{copied ? "Copied!" : "Copy Share URL"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShareModalOpen(false)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-800 py-2.5 text-xs font-bold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                >
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
