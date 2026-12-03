"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  ShieldCheck, Users, Server, Database, Sliders, Activity, Key,
  UserPlus, BellRing, X, Check, AlertCircle, Trash2
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import { ApiClient } from "@/lib/api";
import { PlatformStatus } from "@/lib/types";

interface DirectoryUser {
  id: string;
  email: string;
  phone?: string;
  full_name: string;
  role: string;
  status: string;
  age?: number | null;
  sex?: string | null;
  condition?: string;
  caretakers?: { id: string; name: string }[];
  created_at?: string;
}

interface CaretakerItem {
  id: string;
  email: string;
  full_name: string;
}

export const AdminView: React.FC = () => {
  const { user, isAdmin, setActiveSubject } = useAuth();
  const [activeSubtab, setActiveSubtab] = useState<"users" | "rules" | "system" | "audit">("users");

  const [directoryUsers, setDirectoryUsers] = useState<DirectoryUser[]>([]);
  const [caretakers, setCaretakers] = useState<CaretakerItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [platformStatus, setPlatformStatus] = useState<PlatformStatus | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Add Candidate Modal State
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [candName, setCandName] = useState("");
  const [candContact, setCandContact] = useState("");
  const [candPassword, setCandPassword] = useState("");
  const [candAge, setCandAge] = useState("");
  const [candSex, setCandSex] = useState("unspecified");
  const [candCondition, setCandCondition] = useState("Routine Health Monitoring");
  const [selectedCaretakers, setSelectedCaretakers] = useState<string[]>([]);
  const [addError, setAddError] = useState<string | null>(null);
  const [addSuccess, setAddSuccess] = useState<string | null>(null);
  const [submittingAdd, setSubmittingAdd] = useState(false);

  // Add Caretaker Modal State
  const [addCtModalOpen, setAddCtModalOpen] = useState(false);
  const [ctName, setCtName] = useState("");
  const [ctContact, setCtContact] = useState("");
  const [ctPassword, setCtPassword] = useState("");
  const [selectedCandidatesForCt, setSelectedCandidatesForCt] = useState<string[]>([]);
  const [addCtError, setAddCtError] = useState<string | null>(null);
  const [addCtSuccess, setAddCtSuccess] = useState<string | null>(null);
  const [submittingAddCt, setSubmittingAddCt] = useState(false);

  // Alert Caretaker Modal State
  const [alertModalOpen, setAlertModalOpen] = useState(false);
  const [alertCandidateId, setAlertCandidateId] = useState("");
  const [alertCaretakerId, setAlertCaretakerId] = useState("");
  const [alertSeverity, setAlertSeverity] = useState("at_risk");
  const [alertMessage, setAlertMessage] = useState("");
  const [alsoAlertCandidate, setAlsoAlertCandidate] = useState(false);
  const [alertError, setAlertError] = useState<string | null>(null);
  const [alertSuccess, setAlertSuccess] = useState<string | null>(null);
  const [submittingAlert, setSubmittingAlert] = useState(false);

  const loadAdminData = useCallback(async () => {
    if (!isAdmin || !user?.token) return;
    setLoading(true);
    const [usersData, ctData, logsData, statusData] = await Promise.all([
      ApiClient.fetchAdminUsers(),
      ApiClient.fetchAdminCaretakers(),
      ApiClient.fetchAuditLogs(),
      ApiClient.fetchPlatformStatus().catch(() => null),
    ]);
    setDirectoryUsers(usersData);
    setCaretakers(ctData);
    setAuditLogs(logsData);
    setPlatformStatus(statusData);
    setLoading(false);
  }, [isAdmin, user?.token]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  if (!isAdmin) {
    return (
      <div className="rounded-2xl border border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 p-6 text-center">
        <h3 className="text-sm font-bold text-rose-700 dark:text-rose-300">Administrator Access Only</h3>
        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
          Only administrators can view the Admin Console and manage members.
        </p>
      </div>
    );
  }

  const candidates = directoryUsers.filter((u) => u.role === "primary_user");

  const toggleCaretakerSelection = (id: string) => {
    setSelectedCaretakers((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleCandidateForCt = (id: string) => {
    setSelectedCandidatesForCt((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleAddCaretaker = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddCtError(null);
    setAddCtSuccess(null);
    setSubmittingAddCt(true);
    try {
      const created = await ApiClient.addCaretaker({
        full_name: ctName,
        contact: ctContact,
        password: ctPassword,
        candidate_ids: selectedCandidatesForCt,
      });
      setAddCtSuccess(`Caretaker "${created.full_name}" added successfully! They can now sign in with ${ctContact}.`);
      setCtName("");
      setCtContact("");
      setCtPassword("");
      setSelectedCandidatesForCt([]);
      await loadAdminData();
      setTimeout(() => {
        setAddCtModalOpen(false);
        setAddCtSuccess(null);
      }, 1400);
    } catch (err: any) {
      setAddCtError(err?.message || "Failed to add caretaker.");
    } finally {
      setSubmittingAddCt(false);
    }
  };

  const handleAddCandidate = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);
    setAddSuccess(null);
    setSubmittingAdd(true);
    try {
      const created = await ApiClient.addCandidate({
        full_name: candName,
        contact: candContact,
        password: candPassword,
        age: candAge ? parseInt(candAge, 10) : undefined,
        sex: candSex,
        condition: candCondition,
        caretaker_ids: selectedCaretakers,
      });
      setAddSuccess(`Candidate "${created.full_name}" added successfully! They can now sign in with ${candContact}.`);
      setCandName("");
      setCandContact("");
      setCandPassword("");
      setCandAge("");
      setSelectedCaretakers([]);
      await loadAdminData();
      setTimeout(() => {
        setAddModalOpen(false);
        setAddSuccess(null);
      }, 1400);
    } catch (err: any) {
      setAddError(err?.message || "Failed to add candidate.");
    } finally {
      setSubmittingAdd(false);
    }
  };

  const openAlertForCandidate = (candidateId?: string) => {
    setAlertCandidateId(candidateId || (candidates[0]?.id ?? ""));
    setAlertCaretakerId("");
    setAlertSeverity("at_risk");
    setAlertMessage("");
    setAlsoAlertCandidate(false);
    setAlertError(null);
    setAlertSuccess(null);
    setAlertModalOpen(true);
  };

  const handleSendCaretakerAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    setAlertError(null);
    setAlertSuccess(null);
    setSubmittingAlert(true);
    try {
      const res = await ApiClient.alertCaretaker({
        candidate_id: alertCandidateId,
        caretaker_id: alertCaretakerId || undefined,
        severity: alertSeverity,
        message: alertMessage,
        also_alert_candidate: alsoAlertCandidate,
      });
      const ctNames = (res.notified_caretakers || []).map((c: any) => c.name).join(", ");
      setAlertSuccess(
        `Alert dispatched for ${res.candidate_name} to: ${ctNames || "Assigned Caretakers"}${
          res.also_alerted_candidate ? " (and Candidate notified)" : ""
        }`
      );
      await loadAdminData();
      setTimeout(() => {
        setAlertModalOpen(false);
        setAlertSuccess(null);
      }, 1400);
    } catch (err: any) {
      setAlertError(err?.message || "Failed to dispatch alert.");
    } finally {
      setSubmittingAlert(false);
    }
  };

  const clinicalRules = [
    { metric: "Blood Pressure (Systolic)", normal: "< 120 mmHg", atRisk: "120 - 139 mmHg", critical: ">= 180 mmHg", approvedBy: "Dr. Selvanathan (Cardiology)" },
    { metric: "Blood Pressure (Diastolic)", normal: "< 80 mmHg", atRisk: "80 - 89 mmHg", critical: ">= 120 mmHg", approvedBy: "Dr. Selvanathan (Cardiology)" },
    { metric: "Heart Rate", normal: "60 - 100 BPM", atRisk: "< 60 or > 100 BPM", critical: "> 140 or < 40 BPM", approvedBy: "Clinical Reference Guidelines 2026" },
    { metric: "Oxygen Saturation (SpO2)", normal: "95 - 100 %", atRisk: "90 - 94 %", critical: "< 90 %", approvedBy: "Pulmonology Standards" },
    { metric: "Blood Glucose (Post-Meal)", normal: "70 - 140 mg/dL", atRisk: "140 - 199 mg/dL", critical: ">= 300 mg/dL", approvedBy: "Indian Endocrine Society" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between border-b border-slate-200 dark:border-slate-800 pb-4 gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="rounded-lg bg-amber-500/15 dark:bg-amber-400/20 border border-amber-500/30 dark:border-amber-400/40 px-2 py-0.5 text-[10px] font-black tracking-wider text-amber-700 dark:text-amber-300 uppercase">
              ADMINISTRATIVE CONSOLE
            </span>
            <span className="text-xs text-slate-600 dark:text-slate-400">Authenticated: {user?.email}</span>
          </div>
          {deleteError && (
            <div className="mt-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              {deleteError}
            </div>
          )}
          <h2 className="text-lg font-black text-slate-900 dark:text-white mt-1 flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-amber-600 dark:text-amber-400" />
            System Governance, Candidates & Caretaker Operations
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => {
              setAddError(null);
              setAddSuccess(null);
              setAddModalOpen(true);
            }}
            className="flex items-center gap-1.5 rounded-xl bg-brand-orange px-3.5 py-2 text-xs font-bold text-white hover:bg-orange-500 shadow-glow transition-all"
          >
            <UserPlus className="h-4 w-4" />
            <span>Add Candidate</span>
          </button>

          <button
            onClick={() => {
              setAddCtError(null);
              setAddCtSuccess(null);
              setAddCtModalOpen(true);
            }}
            className="flex items-center gap-1.5 rounded-xl bg-cyan-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-cyan-500 transition-all"
          >
            <UserPlus className="h-4 w-4" />
            <span>Add Caretaker</span>
          </button>

          <button
            onClick={() => openAlertForCandidate()}
            className="flex items-center gap-1.5 rounded-xl bg-rose-600/90 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-500 transition-all"
          >
            <BellRing className="h-4 w-4" />
            <span>Alert Caretaker</span>
          </button>

          <div className="flex rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900/80 p-0.5">
            {(["users", "rules", "system", "audit"] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveSubtab(tab)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold capitalize transition-all ${
                  activeSubtab === tab
                    ? "bg-white dark:bg-slate-800 text-amber-700 dark:text-amber-300 shadow"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                {tab === "rules" ? "Clinical Rules" : tab}
              </button>
            ))}
          </div>
        </div>
      </div>

      {activeSubtab === "users" && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/90 p-5 glass-card">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Users className="h-4 w-4 text-orange-700 dark:text-brand-orange" />
              Admin, Caretakers & Registered Candidates ({directoryUsers.length})
            </h3>
            {loading && <span className="text-xs text-slate-600 dark:text-slate-400">Refreshing...</span>}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-2 font-semibold">Full Name</th>
                  <th className="px-4 py-2 font-semibold">Email / Contact</th>
                  <th className="px-4 py-2 font-semibold">Role</th>
                  <th className="px-4 py-2 font-semibold">Assigned Caretakers</th>
                  <th className="px-4 py-2 font-semibold">Status</th>
                  <th className="px-4 py-2 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 text-slate-700 dark:text-slate-300">
                {directoryUsers.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-bold text-slate-900 dark:text-white">{u.full_name}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{u.email || u.phone}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                          u.role === "admin"
                            ? "bg-amber-500/15 dark:bg-amber-400/20 text-amber-700 dark:text-amber-300 border border-amber-500/30 dark:border-amber-400/30"
                            : u.role === "caregiver"
                            ? "bg-cyan-500/15 dark:bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30"
                            : "bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30"
                        }`}
                      >
                        {u.role === "caregiver" ? "Caretaker" : u.role === "primary_user" ? "Candidate" : u.role}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                      {u.role === "primary_user"
                        ? u.caretakers && u.caretakers.length > 0
                          ? u.caretakers.map((c) => c.name).join(", ")
                          : "Unassigned"
                        : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400 text-[11px] font-semibold">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400"></span>
                        {u.status}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {u.role === "primary_user" ? (
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() =>
                              setActiveSubject({
                                id: u.id,
                                fullName: u.full_name,
                                age: u.age,
                                sex: u.sex,
                                condition: u.condition,
                              })
                            }
                            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
                          >
                            View Vitals
                          </button>
                          <button
                            onClick={() => openAlertForCandidate(u.id)}
                            className="rounded-lg border border-rose-500/35 dark:border-rose-500/40 bg-rose-500/10 dark:bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 dark:hover:bg-rose-500/25"
                          >
                            Alert Caretaker
                          </button>
                          <button
                            type="button"
                            title={`Delete ${u.full_name}`}
                            aria-label={`Delete ${u.full_name}`}
                            onClick={async () => {
                              if (!window.confirm(`Delete candidate "${u.full_name}"?`)) return;
                              try {
                                setDeleteError(null);
                                await ApiClient.deleteCandidate(u.id);
                                await loadAdminData();
                              } catch (err: any) {
                                setDeleteError(err?.message || "Failed to delete candidate.");
                              }
                            }}
                            className="rounded-lg border border-rose-500/35 dark:border-rose-500/40 bg-rose-500/10 p-1.5 text-rose-700 dark:text-rose-300 hover:bg-rose-500/25 transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-500">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeSubtab === "rules" && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/90 p-5 glass-card">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-2 flex items-center gap-2">
            <Sliders className="h-4 w-4 text-cyan-700 dark:text-brand-cyan" />
            Clinician-Approved Reference Rules (Clinical Evaluation Engine)
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 mb-4">
            Threshold definitions governing automated alert generation. Changes require dual-signature clinical approval.
          </p>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-2 font-semibold">Metric</th>
                  <th className="px-4 py-2 font-semibold">Normal Baseline</th>
                  <th className="px-4 py-2 font-semibold">At Risk (Attention)</th>
                  <th className="px-4 py-2 font-semibold">Critical Trigger</th>
                  <th className="px-4 py-2 font-semibold">Clinical Authority</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 text-slate-700 dark:text-slate-300">
                {clinicalRules.map((r, i) => (
                  <tr key={i} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-bold text-slate-900 dark:text-white">{r.metric}</td>
                    <td className="px-4 py-3 text-emerald-700 dark:text-emerald-400 font-semibold">{r.normal}</td>
                    <td className="px-4 py-3 text-amber-700 dark:text-amber-300 font-semibold">{r.atRisk}</td>
                    <td className="px-4 py-3 text-rose-700 dark:text-rose-400 font-bold">{r.critical}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400 text-[11px]">{r.approvedBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeSubtab === "system" && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-5 glass-card">
            <div className="flex items-center justify-between">
              <Server className="h-6 w-6 text-emerald-700 dark:text-emerald-400" />
              <span className="rounded-full bg-emerald-500/15 dark:bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 uppercase">
                {platformStatus?.status || "CHECKING"}
              </span>
            </div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white mt-3">FastAPI Core Gateway</h4>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              Env: {platformStatus?.environment || "unknown"} • API v{platformStatus?.api_version || "1.0.0"}
            </p>
          </div>

          <div className="rounded-2xl border border-cyan-500/30 bg-cyan-500/10 p-5 glass-card">
            <div className="flex items-center justify-between">
              <Database className="h-6 w-6 text-cyan-700 dark:text-cyan-400" />
              <span className="rounded-full bg-cyan-500/15 dark:bg-cyan-500/20 px-2 py-0.5 text-[10px] font-bold text-cyan-700 dark:text-cyan-300 uppercase">
                {platformStatus?.database || "UNKNOWN"}
              </span>
            </div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white mt-3">
              {platformStatus?.dialect ? `${platformStatus.dialect.toUpperCase()} Database` : "Primary Database"}
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{candidates.length} Active Candidates • {caretakers.length} Caretakers</p>
          </div>

          <div className="rounded-2xl border border-purple-500/30 bg-purple-500/10 p-5 glass-card">
            <div className="flex items-center justify-between">
              <Activity className="h-6 w-6 text-purple-700 dark:text-purple-400" />
              <span className="rounded-full bg-purple-500/15 dark:bg-purple-500/20 px-2 py-0.5 text-[10px] font-bold text-purple-700 dark:text-purple-300">
                ACTIVE
              </span>
            </div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white mt-3">AI Assistant Guardrails</h4>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">Subject-scoped personalized chat active</p>
          </div>
        </div>
      )}

      {activeSubtab === "audit" && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/90 p-5 glass-card">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-2 flex items-center gap-2">
            <Key className="h-4 w-4 text-orange-700 dark:text-brand-orange" />
            Security & Admin Operations Audit Logs
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 mb-4">Immutable log trail of candidate registrations and caretaker alerts.</p>
          <div className="space-y-2 text-xs font-mono">
            {auditLogs.length === 0 ? (
              <p className="text-slate-600 dark:text-slate-400">No audit entries recorded yet.</p>
            ) : (
              auditLogs.map((log) => (
                <div key={log.id} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 flex justify-between gap-4">
                  <span className="truncate">
                    [{log.at ? new Date(log.at).toLocaleString() : "now"}] {log.action.toUpperCase()}: {JSON.stringify(log.detail || {})}
                  </span>
                  <span className="text-emerald-700 dark:text-emerald-400 shrink-0">LOGGED</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Add Candidate Modal */}
      {addModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 dark:bg-black/75 backdrop-blur-md p-4">
          <div className="relative w-full max-w-md rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728] p-6 shadow-2xl glass-card">
            <button
              onClick={() => setAddModalOpen(false)}
              className="absolute right-4 top-4 rounded-xl p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-1 flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-orange-700 dark:text-brand-orange" />
              Add New Candidate
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mb-4">
              Register candidate login credentials and assign Caretaker 1 / Caretaker 2.
            </p>

            {addError && (
              <div className="mb-3 flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{addError}</span>
              </div>
            )}

            {addSuccess && (
              <div className="mb-3 flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
                <Check className="h-4 w-4 shrink-0" />
                <span>{addSuccess}</span>
              </div>
            )}

            <form onSubmit={handleAddCandidate} className="space-y-3">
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
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Email / Mobile Contact</label>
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
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Login Password</label>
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

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Age (optional)</label>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    placeholder="e.g. 64"
                    value={candAge}
                    onChange={(e) => setCandAge(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-brand-orange focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Sex</label>
                  <select
                    value={candSex}
                    onChange={(e) => setCandSex(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-brand-orange focus:outline-none"
                  >
                    <option value="unspecified">Unspecified</option>
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Health Condition / Focus</label>
                <input
                  type="text"
                  value={candCondition}
                  onChange={(e) => setCandCondition(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-brand-orange focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Assign Caretaker(s)</label>
                <div className="flex flex-wrap gap-2">
                  {caretakers.map((ct) => {
                    const checked = selectedCaretakers.includes(ct.id);
                    return (
                      <button
                        key={ct.id}
                        type="button"
                        onClick={() => toggleCaretakerSelection(ct.id)}
                        className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all ${
                          checked
                            ? "border-brand-cyan bg-cyan-500/15 dark:bg-cyan-500/20 text-cyan-700 dark:text-cyan-300"
                            : "border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700"
                        }`}
                      >
                        {ct.full_name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-3 py-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={alsoAlertCandidate}
                  onChange={(e) => setAlsoAlertCandidate(e.target.checked)}
                  className="h-3.5 w-3.5 accent-brand-orange rounded"
                />
                <span>Also alert Candidate directly</span>
              </label>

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
                  disabled={submittingAdd}
                  className="flex-1 rounded-xl bg-brand-orange py-2.5 text-xs font-bold text-white hover:bg-orange-500 shadow-glow disabled:opacity-50"
                >
                  {submittingAdd ? "Adding..." : "Register Candidate"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Caretaker Modal */}
      {addCtModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 dark:bg-black/75 backdrop-blur-md p-4">
          <div className="relative w-full max-w-md rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728] p-6 shadow-2xl glass-card">
            <button
              onClick={() => setAddCtModalOpen(false)}
              className="absolute right-4 top-4 rounded-xl p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-1 flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-cyan-600 dark:text-brand-cyan" />
              Add New Caretaker
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mb-4">
              Register caretaker credentials and optionally assign candidates.
            </p>

            {addCtError && (
              <div className="mb-3 flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{addCtError}</span>
              </div>
            )}

            {addCtSuccess && (
              <div className="mb-3 flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
                <Check className="h-4 w-4 shrink-0" />
                <span>{addCtSuccess}</span>
              </div>
            )}

            <form onSubmit={handleAddCaretaker} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Caretaker Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Caretaker 1"
                  value={ctName}
                  onChange={(e) => setCtName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-brand-cyan focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Email / Mobile Contact</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. caretaker1@shms.health"
                  value={ctContact}
                  onChange={(e) => setCtContact(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-brand-cyan focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Login Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="Min 6 characters"
                  value={ctPassword}
                  onChange={(e) => setCtPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-brand-cyan focus:outline-none"
                />
              </div>

              {candidates.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Assign Candidate(s) (optional)</label>
                  <div className="flex flex-wrap gap-2">
                    {candidates.map((c) => {
                      const checked = selectedCandidatesForCt.includes(c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => toggleCandidateForCt(c.id)}
                          className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all ${
                            checked
                              ? "border-brand-orange bg-orange-500/15 dark:bg-orange-500/20 text-orange-700 dark:text-orange-300"
                              : "border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700"
                          }`}
                        >
                          {c.full_name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setAddCtModalOpen(false)}
                  className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingAddCt}
                  className="flex-1 rounded-xl bg-cyan-600 py-2.5 text-xs font-bold text-white hover:bg-cyan-500 disabled:opacity-50"
                >
                  {submittingAddCt ? "Adding..." : "Register Caretaker"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Alert Caretaker Modal */}
      {alertModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 dark:bg-black/75 backdrop-blur-md p-4">
          <div className="relative w-full max-w-md rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728] p-6 shadow-2xl glass-card">
            <button
              onClick={() => setAlertModalOpen(false)}
              className="absolute right-4 top-4 rounded-xl p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-1 flex items-center gap-2">
              <BellRing className="h-4 w-4 text-rose-600 dark:text-rose-400" />
              Alert Caretaker for Candidate
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mb-4">
              Send a clinical alert notification to Caretaker 1 or Caretaker 2 for immediate attention.
            </p>

            {alertError && (
              <div className="mb-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
                {alertError}
              </div>
            )}

            {alertSuccess && (
              <div className="mb-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
                {alertSuccess}
              </div>
            )}

            <form onSubmit={handleSendCaretakerAlert} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Candidate</label>
                <select
                  required
                  value={alertCandidateId}
                  onChange={(e) => setAlertCandidateId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-brand-orange focus:outline-none"
                >
                  {candidates.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.full_name} ({c.email || c.phone})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Target Caretaker</label>
                <select
                  value={alertCaretakerId}
                  onChange={(e) => setAlertCaretakerId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-brand-orange focus:outline-none"
                >
                  {(() => {
                    const selectedCand = candidates.find((c) => c.id === alertCandidateId);
                    const assignedIds = new Set((selectedCand?.caretakers || []).map((c) => c.id));
                    return (
                      <>
                        <option value="">
                          All Assigned Caretakers ({assignedIds.size} assigned)
                        </option>
                        {caretakers.map((ct) => (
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
                  placeholder="e.g. Blood pressure elevated, please check in with candidate."
                  value={alertMessage}
                  onChange={(e) => setAlertMessage(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-brand-orange focus:outline-none"
                />
              </div>

              <label className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-3 py-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={alsoAlertCandidate}
                  onChange={(e) => setAlsoAlertCandidate(e.target.checked)}
                  className="h-3.5 w-3.5 accent-brand-orange rounded"
                />
                <span>Also alert Candidate directly</span>
              </label>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setAlertModalOpen(false)}
                  className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingAlert}
                  className="flex-1 rounded-xl bg-rose-600 py-2.5 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-50"
                >
                  {submittingAlert ? "Sending..." : "Send Caretaker Alert"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
