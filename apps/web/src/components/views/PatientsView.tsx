"use client";

import React, { useState, useEffect, useCallback } from "react";
import { Users, UserPlus, Check, X, Award, AlertCircle, Trash2, BellRing } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { ApiClient } from "@/lib/api";

interface PatientsViewProps {
  onSelectCandidate?: () => void;
}

export const PatientsView: React.FC<PatientsViewProps> = ({ onSelectCandidate }) => {
  const { user, isAdmin, isCaretaker, activeSubject, setActiveSubject } = useAuth();
  const [patients, setPatients] = useState<any[]>([]);
  const [caretakers, setCaretakers] = useState<{ id: string; full_name: string }[]>([]);
  const [loading, setLoading] = useState(false);

  // Alert Modal State (Caretaker -> Candidate, Admin -> Caretaker)
  const [alertTarget, setAlertTarget] = useState<{ id: string; name: string } | null>(null);
  const [alertCaretakerId, setAlertCaretakerId] = useState("");
  const [alertSeverity, setAlertSeverity] = useState("at_risk");
  const [alertMsg, setAlertMsg] = useState("");
  const [alsoAlertCandidate, setAlsoAlertCandidate] = useState(false);
  const [alertErr, setAlertErr] = useState<string | null>(null);
  const [alertOk, setAlertOk] = useState<string | null>(null);
  const [alertSending, setAlertSending] = useState(false);

  // Admin-only Add Candidate modal
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [candName, setCandName] = useState("");
  const [candContact, setCandContact] = useState("");
  const [candPassword, setCandPassword] = useState("");
  const [selectedCaretakerId, setSelectedCaretakerId] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [addSuccess, setAddSuccess] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const loadPatients = useCallback(async () => {
    if (!user?.token) return;
    setLoading(true);
    const overview = await ApiClient.fetchPatientsOverview();
    setPatients(overview);
    if (isAdmin) {
      const cts = await ApiClient.fetchAdminCaretakers();
      setCaretakers(cts);
    }
    setLoading(false);
  }, [user?.token, isAdmin]);

  useEffect(() => {
    loadPatients();
  }, [loadPatients]);

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);
    try {
      await ApiClient.addCandidate({
        full_name: candName,
        contact: candContact,
        password: candPassword,
        caretaker_ids: selectedCaretakerId ? [selectedCaretakerId] : [],
      });
      setAddSuccess(true);
      await loadPatients();
      setTimeout(() => {
        setAddSuccess(false);
        setAddModalOpen(false);
        setCandName("");
        setCandContact("");
        setCandPassword("");
        setSelectedCaretakerId("");
      }, 1200);
    } catch (err: any) {
      setAddError(err?.message || "Failed to add candidate.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Users className="h-5 w-5 text-cyan-700 dark:text-brand-cyan" />
            Candidate Directory & Caretaker Linkages
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            {isAdmin
              ? "Manage monitored candidates and configure caretaker assignments"
              : "View assigned candidates and consented health scopes"}
          </p>
        </div>

        {/* ONLY Admin sees Add Member / Candidate button */}
        {isAdmin && (
          <button
            onClick={() => {
              setAddError(null);
              setAddModalOpen(true);
            }}
            className="mt-3 sm:mt-0 flex items-center gap-1.5 rounded-xl bg-brand-orange px-4 py-2 text-xs font-bold text-white hover:bg-orange-500 shadow-glow transition-all"
          >
            <UserPlus className="h-4 w-4" />
            <span>Add Candidate</span>
          </button>
        )}
      </div>

      {loading && <p className="text-xs text-slate-500 dark:text-slate-400">Loading candidates...</p>}
      {deleteError && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
          {deleteError}
        </div>
      )}

      {/* Candidate Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {patients.map((p) => {
          const isSelected = activeSubject.id === p.subject_id;
          const perms = p.permissions || {
            vitals: true,
            medication: true,
            reports: true,
            sos_alerts: true,
            ai_summary: true,
          };
          return (
            <div
              key={p.subject_id}
              onClick={() => {
                setActiveSubject({
                  id: p.subject_id,
                  fullName: p.full_name,
                  age: p.age,
                  sex: p.sex,
                  condition: p.condition,
                });
                if (onSelectCandidate) onSelectCandidate();
              }}
              className={`rounded-2xl border p-5 cursor-pointer transition-all glass-card ${
                isSelected
                  ? "border-brand-orange ring-1 ring-brand-orange/40 bg-orange-50/40 dark:bg-gradient-to-br dark:from-[#161F36] dark:to-[#101728]"
                  : "border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/80 hover:border-slate-300 dark:hover:border-slate-700"
              }`}
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center space-x-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-tr from-cyan-600 to-blue-600 font-bold text-white text-base">
                    {String(p.full_name || "C")
                      .split(" ")
                      .map((n: string) => n[0])
                      .join("")}
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      {p.full_name}
                      {p.age && (
                        <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
                          {p.age} yrs {p.sex ? `• ${p.sex}` : ""}
                        </span>
                      )}
                    </h3>
                    <p className="text-xs text-cyan-700 dark:text-brand-cyan font-medium">
                      {p.relationship === "caregiver" ? "Assigned Candidate" : "Monitored Candidate"}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 px-2.5 py-1 text-xs">
                    <Award className="h-3.5 w-3.5 text-brand-orange" />
                    <span className="font-bold text-slate-900 dark:text-white">92/100</span>
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      title={`Delete ${p.full_name}`}
                      aria-label={`Delete ${p.full_name}`}
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (!window.confirm(`Delete candidate "${p.full_name}"?`)) return;
                        try {
                          setDeleteError(null);
                          await ApiClient.deleteCandidate(p.subject_id);
                          await loadPatients();
                        } catch (err: any) {
                          setDeleteError(err?.message || "Failed to delete candidate.");
                        }
                      }}
                      className="rounded-xl border border-rose-500/35 dark:border-rose-500/40 bg-rose-500/10 p-1.5 text-rose-700 dark:text-rose-300 hover:bg-rose-500/25 transition-colors"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-4 text-xs text-slate-600 dark:text-slate-400">
                <p>
                  <span className="text-slate-500 font-medium">Condition:</span> {p.condition || "Routine Health Monitoring"}
                </p>
                <p className="mt-1">
                  <span className="text-slate-500 font-medium">Latest HR / BP:</span>{" "}
                  {p.latest_heart_rate ? `${p.latest_heart_rate} bpm` : "--"} • {p.latest_bp || "--"}
                </p>
              </div>

              {/* Consent Permissions Matrix */}
              <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800/80">
                <span className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-2">
                  Consented Access Scopes
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(perms).map(([cat, allowed]) => (
                    <span
                      key={cat}
                      className={`flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                        allowed
                          ? "bg-emerald-100 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30"
                          : "bg-slate-100 dark:bg-slate-800/60 text-slate-400 dark:text-slate-500 line-through"
                      }`}
                    >
                      {allowed ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
                      {cat.toUpperCase()}
                    </span>
                  ))}
                </div>
              </div>

              {(isCaretaker || isAdmin) && (
                <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800/80 flex justify-end">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setAlertErr(null);
                      setAlertOk(null);
                      setAlertMsg("");
                      setAlertSeverity("at_risk");
                      setAlertCaretakerId("");
                      setAlsoAlertCandidate(false);
                      setAlertTarget({ id: p.subject_id, name: p.full_name });
                    }}
                    className="flex items-center gap-1.5 rounded-xl bg-rose-600/90 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-500 transition-all shadow-sm"
                  >
                    <BellRing className="h-3.5 w-3.5" />
                    <span>{isAdmin ? "Alert Caretaker" : "Alert Candidate"}</span>
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Quick Alert Modal (Admin -> Caretaker, Caretaker -> Candidate) */}
      {alertTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 dark:bg-black/75 backdrop-blur-md p-4">
          <div className="relative w-full max-w-md rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728] p-6 shadow-2xl glass-card">
            <button
              type="button"
              onClick={() => setAlertTarget(null)}
              className="absolute right-4 top-4 rounded-xl p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-1 flex items-center gap-2">
              <BellRing className="h-4 w-4 text-rose-600 dark:text-rose-400" />
              {isAdmin ? `Alert Caretaker for ${alertTarget.name}` : `Send Alert to ${alertTarget.name}`}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mb-4">
              {isAdmin
                ? "Notify the assigned caretaker about this candidate."
                : "Send a health alert directly to your assigned candidate."}
            </p>

            {alertErr && (
              <div className="mb-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
                {alertErr}
              </div>
            )}
            {alertOk && (
              <div className="mb-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
                {alertOk}
              </div>
            )}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!alertMsg.trim() || alertSending) return;
                setAlertErr(null);
                setAlertOk(null);
                setAlertSending(true);
                try {
                  if (isAdmin) {
                    const res = await ApiClient.alertCaretaker({
                      candidate_id: alertTarget.id,
                      caretaker_id: alertCaretakerId || undefined,
                      severity: alertSeverity,
                      message: alertMsg.trim(),
                      also_alert_candidate: alsoAlertCandidate,
                    });
                    const names = (res.notified_caretakers || []).map((c: any) => c.name).join(", ");
                    setAlertOk(
                      `Alert sent to ${names || "Assigned Caretaker"}${
                        res.also_alerted_candidate ? " (and Candidate notified)" : ""
                      }.`
                    );
                  } else {
                    await ApiClient.alertCandidate({
                      candidate_id: alertTarget.id,
                      severity: alertSeverity,
                      message: alertMsg.trim(),
                    });
                    setAlertOk(`Alert sent to ${alertTarget.name}.`);
                  }
                  setTimeout(() => {
                    setAlertTarget(null);
                    setAlertOk(null);
                  }, 1200);
                } catch (err: any) {
                  setAlertErr(err?.message || "Failed to send alert.");
                } finally {
                  setAlertSending(false);
                }
              }}
              className="space-y-3"
            >
              {isAdmin && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Target Caretaker</label>
                  <select
                    value={alertCaretakerId}
                    onChange={(e) => setAlertCaretakerId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-brand-orange focus:outline-none"
                  >
                    <option value="">All Assigned Caretakers</option>
                    {caretakers.map((ct) => (
                      <option key={ct.id} value={ct.id}>
                        {ct.full_name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Severity</label>
                <select
                  value={alertSeverity}
                  onChange={(e) => setAlertSeverity(e.target.value)}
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
                  placeholder="Write clinical alert message..."
                  value={alertMsg}
                  onChange={(e) => setAlertMsg(e.target.value)}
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
                  onClick={() => setAlertTarget(null)}
                  className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={alertSending}
                  className="flex-1 rounded-xl bg-rose-600 py-2.5 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-50"
                >
                  {alertSending ? "Sending..." : isAdmin ? "Send Caretaker Alert" : "Send Candidate Alert"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Candidate Modal - Admin Only */}
      {isAdmin && addModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 dark:bg-black/70 backdrop-blur-md p-4 animate-in fade-in duration-200">
          <div className="relative w-full max-w-md rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728] p-6 shadow-2xl glass-card">
            <button
              onClick={() => setAddModalOpen(false)}
              className="absolute right-4 top-4 rounded-xl p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-1">Add Candidate Member</h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mb-4">Create candidate account and assign Caretaker 1 or Caretaker 2.</p>

            {addError && (
              <div className="mb-3 flex items-center gap-2 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-500/30 p-3 text-xs text-rose-700 dark:text-rose-300">
                <AlertCircle className="h-4 w-4" />
                <span>{addError}</span>
              </div>
            )}

            {addSuccess ? (
              <div className="flex items-center gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-500/30 p-3 text-xs text-emerald-700 dark:text-emerald-400 font-bold">
                <Check className="h-4 w-4" />
                <span>Candidate registered successfully!</span>
              </div>
            ) : (
              <form onSubmit={handleAddMember} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Candidate Name</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Candidate 2"
                    value={candName}
                    onChange={(e) => setCandName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-brand-orange focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Email or Phone Number</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. candidate2@shms.health"
                    value={candContact}
                    onChange={(e) => setCandContact(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-brand-orange focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Password</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="Min 6 characters"
                    value={candPassword}
                    onChange={(e) => setCandPassword(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-brand-orange focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Assign Caretaker</label>
                  <select
                    value={selectedCaretakerId}
                    onChange={(e) => setSelectedCaretakerId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-brand-orange focus:outline-none"
                  >
                    <option value="">None / Assign Later</option>
                    {caretakers.map((ct) => (
                      <option key={ct.id} value={ct.id}>
                        {ct.full_name}
                      </option>
                    ))}
                  </select>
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
                    onClick={() => setAddModalOpen(false)}
                    className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="flex-1 rounded-xl bg-brand-orange py-2.5 text-xs font-bold text-white hover:bg-orange-500 shadow-glow"
                  >
                    Add Candidate
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
