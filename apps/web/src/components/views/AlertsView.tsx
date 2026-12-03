"use client";

import React, { useState, useEffect, useCallback } from "react";
import { Bell, AlertTriangle, AlertCircle, CheckCircle, MessageSquarePlus, Send, Stethoscope, Trash2, BellRing, X } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { ApiClient } from "@/lib/api";

interface AlertsViewProps {
  onAlertsChanged?: () => void;
}

interface CaretakerSuggestion {
  id: string;
  caretaker_id: string;
  caretaker_name: string;
  candidate_id: string;
  suggestion: string;
  created_at: string;
}

interface AlertRow {
  id: string;
  alertId?: string;
  notificationId?: string;
  source: "alert" | "notification";
  kind?: string;
  severity: "critical" | "at_risk" | "attention";
  candidateId?: string;
  candidateName: string;
  caretakerName?: string;
  issueSummary?: string;
  message: string;
  suggestions: CaretakerSuggestion[];
  time: string;
  status: "open" | "acknowledged";
}

export const AlertsView: React.FC<AlertsViewProps> = ({ onAlertsChanged }) => {
  const { user, isAdmin, isCaretaker, isCandidate } = useAuth();
  const [filter, setFilter] = useState<"all" | "critical" | "at_risk" | "attention">("all");
  const [alerts, setAlerts] = useState<AlertRow[]>([]);
  const [loading, setLoading] = useState(false);

  // Caretaker suggestion composer state
  const [replyTargetId, setReplyTargetId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [replySending, setReplySending] = useState(false);
  const [replyFeedback, setReplyFeedback] = useState<{ id: string; text: string; isError?: boolean } | null>(null);

  // Dispatch Alert Modal state (Admin -> Caretaker, or Caretaker -> Candidate)
  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [dispatchCandidates, setDispatchCandidates] = useState<any[]>([]);
  const [dispatchCaretakers, setDispatchCaretakers] = useState<any[]>([]);
  const [targetCandidateId, setTargetCandidateId] = useState("");
  const [targetCaretakerId, setTargetCaretakerId] = useState("");
  const [dispatchSeverity, setDispatchSeverity] = useState("at_risk");
  const [dispatchMessage, setDispatchMessage] = useState("");
  const [alsoAlertCandidate, setAlsoAlertCandidate] = useState(false);
  const [dispatchError, setDispatchError] = useState<string | null>(null);
  const [dispatchSuccess, setDispatchSuccess] = useState<string | null>(null);
  const [dispatchSubmitting, setDispatchSubmitting] = useState(false);

  const openDispatchModal = async (preselectedCandidateId?: string, preselectedSeverity?: string) => {
    setDispatchError(null);
    setDispatchSuccess(null);
    setDispatchMessage("");
    setDispatchSeverity(preselectedSeverity || "at_risk");
    setTargetCaretakerId("");
    setAlsoAlertCandidate(false);

    if (isAdmin) {
      const [usersData, ctData] = await Promise.all([
        ApiClient.fetchAdminUsers(),
        ApiClient.fetchAdminCaretakers(),
      ]);
      const cands = (Array.isArray(usersData) ? usersData : []).filter((u: any) => u.role === "primary_user");
      setDispatchCandidates(cands);
      setDispatchCaretakers(Array.isArray(ctData) ? ctData : []);
      setTargetCandidateId(preselectedCandidateId || cands[0]?.id || "");
    } else if (isCaretaker) {
      const overview = await ApiClient.fetchPatientsOverview();
      const assigned = Array.isArray(overview) ? overview : [];
      setDispatchCandidates(assigned);
      setTargetCandidateId(preselectedCandidateId || assigned[0]?.subject_id || "");
    }
    setDispatchOpen(true);
  };

  const handleDispatchAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetCandidateId || !dispatchMessage.trim() || dispatchSubmitting) return;
    setDispatchError(null);
    setDispatchSuccess(null);
    setDispatchSubmitting(true);
    try {
      if (isAdmin) {
        const res = await ApiClient.alertCaretaker({
          candidate_id: targetCandidateId,
          caretaker_id: targetCaretakerId || undefined,
          severity: dispatchSeverity,
          message: dispatchMessage.trim(),
          also_alert_candidate: alsoAlertCandidate,
        });
        const ctNames = (res.notified_caretakers || []).map((c: any) => c.name).join(", ");
        setDispatchSuccess(
          `Alert dispatched for ${res.candidate_name} to: ${ctNames || "Assigned Caretakers"}${
            res.also_alerted_candidate ? " (and Candidate notified)" : ""
          }`
        );
      } else if (isCaretaker) {
        const res = await ApiClient.alertCandidate({
          candidate_id: targetCandidateId,
          severity: dispatchSeverity,
          message: dispatchMessage.trim(),
        });
        setDispatchSuccess(`Alert sent to ${res.candidate_name}.`);
      }
      await loadAlerts();
      if (onAlertsChanged) onAlertsChanged();
      setTimeout(() => {
        setDispatchOpen(false);
        setDispatchSuccess(null);
      }, 1200);
    } catch (err: any) {
      setDispatchError(err?.message || "Failed to send alert.");
    } finally {
      setDispatchSubmitting(false);
    }
  };

  const loadAlerts = useCallback(async () => {
    if (!user?.token) return;
    setLoading(true);
    const [backendAlerts, notifications] = await Promise.all([
      ApiClient.fetchAlerts(),
      ApiClient.fetchNotifications(),
    ]);

    const notifList = Array.isArray(notifications) ? notifications : [];
    const notifByAlertId = new Map<string, any>();
    const standaloneNotifs: any[] = [];

    for (const n of notifList) {
      const aId = n.payload?.alert_id;
      if (aId && !notifByAlertId.has(aId)) {
        notifByAlertId.set(aId, n);
      } else if (!aId) {
        standaloneNotifs.push(n);
      }
    }

    const seenAlertIds = new Set<string>();
    const mappedAlerts: AlertRow[] = (Array.isArray(backendAlerts) ? backendAlerts : []).map((a: any) => {
      seenAlertIds.add(a.id);
      const linkedNotif = notifByAlertId.get(a.id);
      const msgText =
        typeof a.message === "object" ? a.message.en || a.message.ta || JSON.stringify(a.message) : String(a.message);
      const isUnreadNotif = linkedNotif && !linkedNotif.read_at;

      return {
        id: a.id,
        alertId: a.id,
        notificationId: linkedNotif?.id,
        source: "alert",
        severity: a.severity === "critical" || a.severity === "at_risk" ? a.severity : "attention",
        candidateId: a.candidate_id || a.user_id,
        candidateName: a.candidate_name || "Candidate",
        message: msgText,
        suggestions: Array.isArray(a.suggestions) ? a.suggestions : [],
        time: a.created_at ? new Date(a.created_at).toLocaleString() : "Recent",
        status: a.status === "open" || isUnreadNotif ? "open" : "acknowledged",
      };
    });

    // Include notifications that do not already map onto an alert card
    for (const n of notifList) {
      const aId = n.payload?.alert_id;
      if (aId && seenAlertIds.has(aId)) continue;
      if (!aId && !standaloneNotifs.includes(n)) continue;
      standaloneNotifs.push(n);
    }

    const uniqueStandalone = Array.from(new Map(standaloneNotifs.map((n) => [n.id, n])).values());
    const mappedNotifs: AlertRow[] = uniqueStandalone.map((n: any) => ({
      id: n.id,
      alertId: n.payload?.alert_id,
      notificationId: n.id,
      source: "notification",
      kind: n.type === "caregiver_suggestion" || n.payload?.kind === "caretaker_suggestion" ? "caretaker_suggestion" : "notification",
      severity:
        n.payload?.severity === "critical" || n.payload?.severity === "at_risk"
          ? n.payload.severity
          : "attention",
      candidateId: n.payload?.candidate_id,
      candidateName: n.payload?.candidate_name || "Candidate",
      caretakerName: n.payload?.caretaker_name,
      issueSummary: n.payload?.issue_summary,
      message: n.payload?.message || "Notification received",
      suggestions: [],
      time: n.created_at ? new Date(n.created_at).toLocaleString() : "Recent",
      status: n.read_at ? "acknowledged" : "open",
    }));

    const combined = isCaretaker ? [...mappedAlerts, ...mappedNotifs] : [...mappedNotifs, ...mappedAlerts];
    setAlerts(combined);
    setLoading(false);
  }, [user?.token, isCaretaker]);

  useEffect(() => {
    loadAlerts();
  }, [loadAlerts]);

  const handleAcknowledge = async (item: AlertRow) => {
    if (item.alertId && item.source === "alert") {
      await ApiClient.acknowledgeAlert(item.alertId);
    }
    if (item.notificationId) {
      await ApiClient.markNotificationRead(item.notificationId);
    }
    setAlerts((prev) =>
      prev.map((a) => (a.id === item.id && a.source === item.source ? { ...a, status: "acknowledged" } : a))
    );
    if (onAlertsChanged) onAlertsChanged();
  };

  const handleDeleteAlert = async (item: AlertRow) => {
    try {
      if (item.alertId && item.source === "alert") {
        await ApiClient.deleteAlert(item.alertId);
      } else if (item.notificationId) {
        await ApiClient.deleteNotification(item.notificationId);
      } else if (item.alertId) {
        await ApiClient.deleteAlert(item.alertId);
      }
      setAlerts((prev) => prev.filter((a) => !(a.id === item.id && a.source === item.source)));
      if (onAlertsChanged) onAlertsChanged();
    } catch (err: any) {
      setReplyFeedback({
        id: item.id,
        text: err?.message || "Failed to delete alert.",
        isError: true,
      });
    }
  };

  const handleSendSuggestion = async (e: React.FormEvent, item: AlertRow) => {
    e.preventDefault();
    const targetAlertId = item.alertId;
    if (!targetAlertId || !replyText.trim() || replySending) return;

    setReplySending(true);
    setReplyFeedback(null);
    try {
      await ApiClient.sendAlertSuggestion(targetAlertId, replyText.trim());
      if (item.notificationId && item.status === "open") {
        await ApiClient.markNotificationRead(item.notificationId);
      }
      setReplyText("");
      setReplyTargetId(null);
      setReplyFeedback({ id: item.id, text: `Health suggestion sent to ${item.candidateName}.` });
      await loadAlerts();
      if (onAlertsChanged) onAlertsChanged();
    } catch (err: any) {
      setReplyFeedback({
        id: item.id,
        text: err?.message || "Failed to send health suggestion.",
        isError: true,
      });
    } finally {
      setReplySending(false);
    }
  };

  const filtered = alerts.filter((a) => (filter === "all" ? true : a.severity === filter));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Bell className="h-5 w-5 text-rose-600 dark:text-brand-crimson" />
            {isCaretaker
              ? "Assigned Candidate Alerts & Care Suggestions"
              : isCandidate
              ? "My Health Alerts & Caretaker Suggestions"
              : "Clinical Alerts & Caretaker Notifications"}
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            {isCaretaker
              ? "Alerts scoped strictly to your assigned candidates — send health suggestions directly to alerted candidates"
              : isCandidate
              ? "Personal health alerts and suggestions from your assigned caretaker"
              : "Automated vital threshold alerts and admin-dispatched caretaker notifications"}
          </p>
        </div>

        {/* Dispatch Action + Filter Tabs */}
        <div className="mt-3 sm:mt-0 flex flex-wrap items-center gap-2">
          {(isAdmin || isCaretaker) && (
            <button
              type="button"
              onClick={() => openDispatchModal()}
              className="flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-rose-500 transition-all shadow"
            >
              <BellRing className="h-3.5 w-3.5" />
              <span>{isAdmin ? "Alert Caretaker" : "Alert Candidate"}</span>
            </button>
          )}

          <div className="flex rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900/80 p-0.5">
            {(["all", "critical", "at_risk", "attention"] as const).map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold capitalize transition-all ${
                  filter === f
                    ? "bg-white dark:bg-slate-800 text-orange-700 dark:text-brand-orange shadow-sm"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                }`}
              >
                {f === "at_risk" ? "At Risk" : f}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading && <p className="text-xs text-slate-500 dark:text-slate-400">Loading alerts...</p>}

      {!loading && filtered.length === 0 && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/80 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
          No active alerts or notifications at this time.
        </div>
      )}

      <div className="space-y-3">
        {filtered.map((a) => (
          <div
            key={`${a.source}-${a.id}`}
            className={`rounded-2xl border p-4 glass-card gap-3 space-y-3 ${
              a.severity === "critical"
                ? "border-rose-500/40 bg-rose-50 dark:bg-rose-500/10"
                : a.severity === "at_risk"
                ? "border-amber-500/40 bg-amber-50 dark:bg-amber-500/10"
                : "border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/80"
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start space-x-3">
                <div
                  className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                    a.severity === "critical"
                      ? "bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-400"
                      : a.severity === "at_risk"
                      ? "bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300"
                      : "bg-cyan-100 dark:bg-cyan-500/20 text-cyan-700 dark:text-cyan-300"
                  }`}
                >
                  {a.severity === "critical" ? (
                    <AlertTriangle className="h-4 w-4" />
                  ) : (
                    <AlertCircle className="h-4 w-4" />
                  )}
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-md px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider ${
                        a.severity === "critical"
                          ? "bg-rose-600 text-white"
                          : a.severity === "at_risk"
                          ? "bg-amber-400 text-slate-950"
                          : "bg-slate-700 text-white"
                      }`}
                    >
                      {a.severity.replace("_", " ")}
                    </span>
                    <span className="text-xs font-bold text-slate-900 dark:text-white">{a.candidateName}</span>
                    {a.kind === "caretaker_suggestion" && (
                      <span className="rounded-md bg-emerald-100 dark:bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                        Caretaker Suggestion {a.caretakerName ? `by ${a.caretakerName}` : ""}
                      </span>
                    )}
                  </div>
                  {a.issueSummary && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      Alert Issue: {a.issueSummary}
                    </p>
                  )}
                  <p className="text-xs text-slate-700 dark:text-slate-200 mt-1">{a.message}</p>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 block">{a.time}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 self-end sm:self-center">
                {isCaretaker && a.candidateId && (
                  <button
                    type="button"
                    onClick={() => openDispatchModal(a.candidateId, a.severity)}
                    className="flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-500/15 px-3 py-1.5 text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-500/25 transition-all"
                  >
                    <BellRing className="h-3.5 w-3.5" />
                    <span>Alert Candidate</span>
                  </button>
                )}

                {isCaretaker && a.alertId && (
                  <button
                    type="button"
                    onClick={() => {
                      if (replyTargetId === a.id) {
                        setReplyTargetId(null);
                      } else {
                        setReplyTargetId(a.id);
                        setReplyText("");
                      }
                    }}
                    className="flex items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-50 dark:bg-cyan-500/15 px-3 py-1.5 text-xs font-bold text-cyan-800 dark:text-cyan-300 hover:bg-cyan-100 dark:hover:bg-cyan-500/25 transition-all"
                  >
                    <MessageSquarePlus className="h-3.5 w-3.5" />
                    <span>{replyTargetId === a.id ? "Close" : "Send Suggestion"}</span>
                  </button>
                )}

                {a.status === "open" ? (
                  <button
                    onClick={() => handleAcknowledge(a)}
                    className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 hover:text-slate-950 dark:hover:text-white transition-all"
                  >
                    Acknowledge
                  </button>
                ) : (
                  <span className="flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                    <CheckCircle className="h-3.5 w-3.5" />
                    Acknowledged
                  </span>
                )}

                <button
                  type="button"
                  title="Delete alert"
                  aria-label={`Delete alert for ${a.candidateName}`}
                  onClick={() => handleDeleteAlert(a)}
                  className="rounded-xl border border-rose-500/35 dark:border-rose-500/40 bg-rose-500/10 p-1.5 text-rose-700 dark:text-rose-300 hover:bg-rose-500/25 transition-colors"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>

            {replyFeedback?.id === a.id && (
              <div
                className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                  replyFeedback.isError
                    ? "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                    : "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                }`}
              >
                {replyFeedback.text}
              </div>
            )}

            {/* Existing Caretaker Health Suggestions Thread */}
            {a.suggestions.length > 0 && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-950/30 p-3 space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                  <Stethoscope className="h-3.5 w-3.5" />
                  <span>Caretaker Health Suggestions for {a.candidateName}</span>
                </div>
                {a.suggestions.map((s) => (
                  <div
                    key={s.id}
                    className="rounded-lg bg-white/80 dark:bg-slate-900/70 border border-emerald-200 dark:border-emerald-800/60 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                      <span className="font-bold text-emerald-700 dark:text-emerald-300">{s.caretaker_name}</span>
                      <span>{s.created_at ? new Date(s.created_at).toLocaleString() : "Recent"}</span>
                    </div>
                    <p className="text-slate-800 dark:text-slate-200">{s.suggestion}</p>
                  </div>
                ))}
              </div>
            )}

            {/* Inline Suggestion Composer for Caretaker */}
            {isCaretaker && replyTargetId === a.id && a.alertId && (
              <form
                onSubmit={(e) => handleSendSuggestion(e, a)}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 p-3 space-y-2"
              >
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                  Write health suggestion message to {a.candidateName}:
                </label>
                <textarea
                  required
                  rows={2}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={`e.g. Please rest, hydrate, and recheck blood pressure in 30 minutes.`}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:border-brand-orange focus:outline-none"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setReplyTargetId(null)}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={replySending || !replyText.trim()}
                    className="flex items-center gap-1.5 rounded-lg bg-brand-orange px-3.5 py-1.5 text-xs font-bold text-white hover:bg-orange-500 disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{replySending ? "Sending..." : `Send to ${a.candidateName}`}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        ))}
      </div>

      {/* Dispatch Alert Modal (Admin -> Caretaker, Caretaker -> Candidate) */}
      {dispatchOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 dark:bg-black/75 backdrop-blur-md p-4">
          <div className="relative w-full max-w-md rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728] p-6 shadow-2xl glass-card">
            <button
              type="button"
              onClick={() => setDispatchOpen(false)}
              className="absolute right-4 top-4 rounded-xl p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-1 flex items-center gap-2">
              <BellRing className="h-4 w-4 text-rose-600 dark:text-rose-400" />
              {isAdmin ? "Alert Caretaker for Candidate" : "Send Alert to Assigned Candidate"}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mb-4">
              {isAdmin
                ? "Dispatch a clinical alert notification to the assigned caretaker for this candidate."
                : "Send a health alert directly to your assigned candidate."}
            </p>

            {dispatchError && (
              <div className="mb-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
                {dispatchError}
              </div>
            )}

            {dispatchSuccess && (
              <div className="mb-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
                {dispatchSuccess}
              </div>
            )}

            <form onSubmit={handleDispatchAlert} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAdmin ? "Candidate" : "Assigned Candidate"}
                </label>
                <select
                  required
                  value={targetCandidateId}
                  onChange={(e) => setTargetCandidateId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-brand-orange focus:outline-none"
                >
                  {dispatchCandidates.length === 0 ? (
                    <option value="">No assigned candidates available</option>
                  ) : (
                    dispatchCandidates.map((c: any) => {
                      const cid = isAdmin ? c.id : c.subject_id;
                      const label = isAdmin ? `${c.full_name} (${c.email || c.phone || cid})` : c.full_name;
                      return (
                        <option key={cid} value={cid}>
                          {label}
                        </option>
                      );
                    })
                  )}
                </select>
              </div>

              {isAdmin && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Target Caretaker</label>
                  <select
                    value={targetCaretakerId}
                    onChange={(e) => setTargetCaretakerId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-brand-orange focus:outline-none"
                  >
                    {(() => {
                      const selectedCand = dispatchCandidates.find((c: any) => c.id === targetCandidateId);
                      const assignedIds = new Set((selectedCand?.caretakers || []).map((c: any) => c.id));
                      return (
                        <>
                          <option value="">All Assigned Caretakers ({assignedIds.size} assigned)</option>
                          {dispatchCaretakers.map((ct: any) => (
                            <option key={ct.id} value={ct.id}>
                              {ct.full_name}
                              {assignedIds.has(ct.id) ? " (Assigned)" : " (Assign & Alert)"}
                            </option>
                          ))}
                        </>
                      );
                    })()}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Severity</label>
                <select
                  value={dispatchSeverity}
                  onChange={(e) => setDispatchSeverity(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-brand-orange focus:outline-none"
                >
                  <option value="critical">Critical</option>
                  <option value="at_risk">At Risk</option>
                  <option value="attention">Attention</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Alert Message</label>
                <textarea
                  required
                  rows={3}
                  placeholder={
                    isAdmin
                      ? "e.g. Check evening blood pressure reading for this candidate."
                      : "e.g. Your blood glucose is elevated; please hydrate and check again after 1 hour."
                  }
                  value={dispatchMessage}
                  onChange={(e) => setDispatchMessage(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-brand-orange focus:outline-none"
                />
              </div>

              {isAdmin && (
                <label className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-3 py-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={alsoAlertCandidate}
                    onChange={(e) => setAlsoAlertCandidate(e.target.checked)}
                    className="h-3.5 w-3.5 accent-brand-orange rounded"
                  />
                  <span>Also alert Candidate directly</span>
                </label>
              )}

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setDispatchOpen(false)}
                  className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={dispatchSubmitting || !targetCandidateId}
                  className="flex-1 rounded-xl bg-rose-600 py-2.5 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-50"
                >
                  {dispatchSubmitting ? "Sending..." : isAdmin ? "Send Caretaker Alert" : "Send Candidate Alert"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
