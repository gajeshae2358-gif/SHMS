"use client";

import React, { useState, useEffect, useCallback } from "react";
import { Pill, CheckCircle2, Clock, Plus, AlertCircle, RefreshCw, PackagePlus, X, Check } from "lucide-react";
import { ApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { DoseEventItem, MedicationAdherence, MedicationRecord } from "@/lib/types";

export const MedicationsView: React.FC = () => {
  const { user, activeSubject, isCandidate } = useAuth();
  const subjectId = isCandidate && user ? user.id : activeSubject.id;

  const [meds, setMeds] = useState<MedicationRecord[]>([]);
  const [doses, setDoses] = useState<DoseEventItem[]>([]);
  const [adherence, setAdherence] = useState<MedicationAdherence | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Add Medication Modal
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState("");
  const [strengthText, setStrengthText] = useState("");
  const [form, setForm] = useState("tablet");
  const [quantity, setQuantity] = useState("30");
  const [doseTime, setDoseTime] = useState("08:00");
  const [creating, setCreating] = useState(false);

  const loadAll = useCallback(async () => {
    if (!user?.token || !subjectId) return;
    setLoading(true);
    setError(null);
    try {
      const [medList, doseList, adh] = await Promise.all([
        ApiClient.fetchMedications(subjectId, true),
        ApiClient.fetchDailyDoses(subjectId),
        ApiClient.fetchMedicationAdherence(subjectId, "30d"),
      ]);
      setMeds(medList);
      setDoses(doseList);
      setAdherence(adh);
    } catch (err: any) {
      setError(err?.message || "Failed to load medications.");
    } finally {
      setLoading(false);
    }
  }, [user?.token, subjectId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleDoseStatus = async (doseId: string, nextStatus: "taken" | "skipped" | "pending") => {
    setBusyId(doseId);
    setError(null);
    setFeedback(null);
    try {
      const res = await ApiClient.updateDoseStatus(doseId, nextStatus);
      setFeedback(res?.message || `Dose marked as ${nextStatus}.`);
      await loadAll();
    } catch (err: any) {
      setError(err?.message || "Failed to update dose status.");
    } finally {
      setBusyId(null);
    }
  };

  const handleRefill = async (medId: string) => {
    setBusyId(medId);
    setError(null);
    setFeedback(null);
    try {
      const res = await ApiClient.refillMedication(medId, 30);
      setFeedback(`${res.message} New quantity on hand: ${res.quantity_on_hand}`);
      await loadAll();
    } catch (err: any) {
      setError(err?.message || "Failed to record refill.");
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateMedication = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || creating) return;
    setCreating(true);
    setError(null);
    setFeedback(null);
    try {
      const qtyNum = parseInt(quantity, 10);
      await ApiClient.createMedication(
        {
          name: name.trim(),
          strength_text: strengthText.trim() || undefined,
          form,
          quantity_on_hand: Number.isNaN(qtyNum) ? undefined : qtyNum,
          times: [doseTime || "08:00"],
        },
        subjectId
      );
      setName("");
      setStrengthText("");
      setQuantity("30");
      setAddOpen(false);
      setFeedback("Medication and daily schedule saved.");
      await loadAll();
    } catch (err: any) {
      setError(err?.message || "Failed to save medication.");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 dark:border-slate-800 pb-4 gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Pill className="h-5 w-5 text-cyan-700 dark:text-brand-cyan" />
            Prescription Schedule & Medication Adherence
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            Live daily dose tracking, adherence statistics, and prescription management for {activeSubject.fullName || user?.fullName}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {adherence && (
            <span className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-3 py-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400">
              {adherence.adherence_rate}% 30d Adherence ({adherence.taken}/{adherence.total_doses} doses)
            </span>
          )}
          <button
            type="button"
            onClick={loadAll}
            disabled={loading}
            className="flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="flex items-center gap-1.5 rounded-xl bg-brand-orange px-3.5 py-1.5 text-xs font-bold text-white hover:bg-orange-500 transition-all"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Medication</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-2xl border border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 p-3.5 text-xs text-rose-700 dark:text-rose-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {feedback && (
        <div className="flex items-center gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/10 p-3.5 text-xs text-emerald-800 dark:text-emerald-300">
          <Check className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Today's Scheduled Doses */}
      <section className="space-y-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">Today&apos;s Scheduled Doses</h3>
        {loading && doses.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/90 p-6 text-center text-xs text-slate-500">
            Loading scheduled doses...
          </div>
        ) : doses.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/90 p-6 text-center text-xs text-slate-600 dark:text-slate-400">
            No doses scheduled for today.
          </div>
        ) : (
          doses.map((d) => (
            <div
              key={d.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/90 p-5 glass-card shadow-card gap-4"
            >
              <div className="flex items-start space-x-3.5">
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                    d.status === "taken"
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30"
                      : "bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30"
                  }`}
                >
                  {d.status === "taken" ? <CheckCircle2 className="h-5 w-5" /> : <Clock className="h-5 w-5" />}
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">{d.medication_name}</h4>
                    {(d.strength || d.form) && (
                      <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
                        {[d.strength, d.form].filter(Boolean).join(" • ")}
                      </span>
                    )}
                    <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-700 dark:text-slate-300">
                      {d.status}
                    </span>
                  </div>
                  <span className="text-[11px] text-cyan-700 dark:text-brand-cyan font-medium mt-1 block">
                    Due: {new Date(d.due_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    {d.acted_at
                      ? ` • Recorded at ${new Date(d.acted_at).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}`
                      : ""}
                  </span>
                </div>
              </div>

              <div className="flex items-center space-x-2 self-end sm:self-center">
                {d.status !== "taken" ? (
                  <>
                    <button
                      type="button"
                      disabled={busyId === d.id}
                      onClick={() => handleDoseStatus(d.id, "taken")}
                      className="rounded-xl bg-brand-orange px-4 py-2 text-xs font-bold text-white hover:bg-orange-500 transition-all disabled:opacity-50"
                    >
                      Mark Taken
                    </button>
                    <button
                      type="button"
                      disabled={busyId === d.id}
                      onClick={() => handleDoseStatus(d.id, "skipped")}
                      className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                    >
                      Skip
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={busyId === d.id}
                    onClick={() => handleDoseStatus(d.id, "pending")}
                    className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
                  >
                    Undo (Mark Pending)
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </section>

      {/* Active Prescriptions */}
      <section className="space-y-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">Active Prescriptions</h3>
        {meds.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/90 p-6 text-center text-xs text-slate-600 dark:text-slate-400">
            No active prescriptions found for this candidate.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {meds.map((m) => {
              const lowStock = m.quantity_on_hand !== null && m.quantity_on_hand !== undefined && m.quantity_on_hand <= 7;
              return (
                <div
                  key={m.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/90 p-4 glass-card shadow-card flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white">{m.name}</h4>
                      <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
                        {[m.strength_text, m.form].filter(Boolean).join(" • ")}
                      </span>
                      {lowStock && (
                        <span className="rounded-md bg-rose-500/15 border border-rose-500/30 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300">
                          Low Stock ({m.quantity_on_hand} left)
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5">
                      Schedule: {m.schedules.map((s) => `${s.times_local.join(", ")} (${s.dose_text})`).join(" • ") || "As directed"}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Quantity on hand: {m.quantity_on_hand ?? "Not tracked"}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === m.id}
                    onClick={() => handleRefill(m.id)}
                    className="self-start flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50"
                  >
                    <PackagePlus className="h-3.5 w-3.5" />
                    <span>Log +30 Refill</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Add Medication Modal */}
      {addOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 dark:bg-black/75 backdrop-blur-md p-4">
          <div className="relative w-full max-w-md rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728] p-6 shadow-2xl">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="absolute right-4 top-4 rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-4">Add Prescription</h3>
            <form onSubmit={handleCreateMedication} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Medication Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Metformin Hydrochloride"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Strength / Dose</label>
                  <input
                    type="text"
                    value={strengthText}
                    onChange={(e) => setStrengthText(e.target.value)}
                    placeholder="e.g. 500 mg"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Form</label>
                  <select
                    value={form}
                    onChange={(e) => setForm(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="tablet">Tablet</option>
                    <option value="capsule">Capsule</option>
                    <option value="syrup">Syrup</option>
                    <option value="injection">Injection</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Daily Time (HH:MM)</label>
                  <input
                    type="time"
                    required
                    value={doseTime}
                    onChange={(e) => setDoseTime(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Quantity on Hand</label>
                  <input
                    type="number"
                    min={0}
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={creating}
                className="w-full rounded-xl bg-brand-orange py-2.5 text-xs font-bold text-white hover:bg-orange-500 disabled:opacity-50"
              >
                {creating ? "Saving..." : "Save Medication"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
