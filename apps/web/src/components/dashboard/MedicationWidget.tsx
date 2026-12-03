"use client";

import React, { useState, useEffect, useCallback } from "react";
import { Pill, CheckCircle2, Clock } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
import { ApiClient } from "@/lib/api";
import { DoseEventItem, MedicationAdherence, MedicationRecord } from "@/lib/types";

interface MedicationWidgetProps {
  onManageClick?: () => void;
}

export const MedicationWidget: React.FC<MedicationWidgetProps> = ({ onManageClick }) => {
  const { t } = useTranslation();
  const { user, activeSubject, isCandidate } = useAuth();
  const subjectId = isCandidate && user ? user.id : activeSubject.id;

  const [doses, setDoses] = useState<DoseEventItem[]>([]);
  const [meds, setMeds] = useState<MedicationRecord[]>([]);
  const [adherence, setAdherence] = useState<MedicationAdherence | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const loadWidget = useCallback(async () => {
    if (!user?.token || !subjectId) return;
    setLoading(true);
    setError(null);
    try {
      const [doseList, medList, adh] = await Promise.all([
        ApiClient.fetchDailyDoses(subjectId),
        ApiClient.fetchMedications(subjectId, true),
        ApiClient.fetchMedicationAdherence(subjectId, "30d"),
      ]);
      setDoses(doseList);
      setMeds(medList);
      setAdherence(adh);
    } catch (err: any) {
      setError(err?.message || "Failed to load medication schedule.");
    } finally {
      setLoading(false);
    }
  }, [user?.token, subjectId]);

  useEffect(() => {
    loadWidget();
  }, [loadWidget]);

  const handleMarkTaken = async (doseId: string) => {
    setUpdatingId(doseId);
    setError(null);
    try {
      await ApiClient.updateDoseStatus(doseId, "taken");
      await loadWidget();
    } catch (err: any) {
      setError(err?.message || "Could not update dose.");
    } finally {
      setUpdatingId(null);
    }
  };

  const lowStockMed = meds.find(
    (m) => m.quantity_on_hand !== null && m.quantity_on_hand !== undefined
  );

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/90 p-5 glass-card shadow-card">
      <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800/80 pb-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Pill className="h-4 w-4 text-cyan-700 dark:text-brand-cyan" />
          {t.medications.title}
        </h3>
        <span className="rounded-full bg-emerald-100 dark:bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
          {adherence ? `${adherence.adherence_rate}% ${t.medications.adherence}` : "--"}
        </span>
      </div>

      {error && (
        <div className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-[11px] text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      <div className="mt-4 space-y-3">
        {loading && doses.length === 0 ? (
          <p className="text-xs text-slate-500 py-3 text-center">Loading doses...</p>
        ) : doses.length === 0 ? (
          <p className="text-xs text-slate-500 py-3 text-center">No medication doses scheduled for today.</p>
        ) : (
          doses.slice(0, 4).map((d) => {
            const isTaken = d.status === "taken";
            return (
              <div
                key={d.id}
                className="flex items-center justify-between rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800/80 p-3"
              >
                <div className="flex items-center space-x-3">
                  <div
                    className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                      isTaken
                        ? "bg-emerald-100 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                        : "bg-amber-100 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400"
                    }`}
                  >
                    {isTaken ? <CheckCircle2 className="h-4 w-4" /> : <Clock className="h-4 w-4" />}
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 dark:text-white">{d.medication_name}</h4>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      {[d.strength, d.form, new Date(d.due_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })]
                        .filter(Boolean)
                        .join(" • ")}
                    </p>
                  </div>
                </div>
                <div>
                  {isTaken ? (
                    <span className="inline-block rounded-md bg-emerald-100 dark:bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                      {t.medications.taken}
                      {d.acted_at
                        ? ` (${new Date(d.acted_at).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })})`
                        : ""}
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={updatingId === d.id}
                      onClick={() => handleMarkTaken(d.id)}
                      className="rounded-lg bg-orange-100 dark:bg-brand-orange/20 border border-brand-orange/40 px-2.5 py-1 text-[11px] font-bold text-orange-800 dark:text-brand-orange hover:bg-brand-orange hover:text-white transition-all active:scale-95 disabled:opacity-50"
                    >
                      {t.medications.markTaken}
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="mt-4 flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800/60 text-[11px] text-slate-600 dark:text-slate-400">
        <span>
          {lowStockMed
            ? `${lowStockMed.name}: ${lowStockMed.quantity_on_hand} remaining`
            : `${meds.length} active prescription(s)`}
        </span>
        <button
          type="button"
          onClick={onManageClick}
          className="text-cyan-700 dark:text-brand-cyan hover:underline cursor-pointer font-semibold"
        >
          Manage Rx
        </button>
      </div>
    </div>
  );
};
