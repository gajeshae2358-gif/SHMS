"use client";

import React, { useState } from "react";
import { PlusCircle, X, Check, AlertCircle } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { ApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";

interface ManualVitalModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export const ManualVitalModal: React.FC<ManualVitalModalProps> = ({ isOpen, onClose, onSuccess }) => {
  const { t } = useTranslation();
  const { user, activeSubject, isCandidate } = useAuth();
  const subjectId = isCandidate && user ? user.id : activeSubject.id;
  const subjectName = (isCandidate && user ? user.fullName : activeSubject.fullName) || "Candidate";
  const [metric, setMetric] = useState("heart_rate");
  const [singleValue, setSingleValue] = useState("");
  const [systolic, setSystolic] = useState("");
  const [diastolic, setDiastolic] = useState("");
  const [unit, setUnit] = useState("bpm");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleMetricChange = (m: string) => {
    setMetric(m);
    setError(null);
    if (m === "heart_rate") setUnit("bpm");
    else if (m === "bp") setUnit("mmHg");
    else if (m === "spo2") setUnit("percent");
    else if (m === "glucose") setUnit("mg_dl");
    else if (m === "body_temp") setUnit("celsius");
    else if (m === "respiratory_rate") setUnit("breaths_min");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    let val: number | { systolic: number; diastolic: number };
    if (metric === "bp") {
      const sys = parseInt(systolic);
      const dia = parseInt(diastolic);
      if (isNaN(sys) || isNaN(dia)) {
        setError("Both systolic and diastolic values are required.");
        return;
      }
      if (sys <= dia) {
        setError("Systolic pressure must be higher than diastolic pressure.");
        return;
      }
      val = { systolic: sys, diastolic: dia };
    } else {
      const n = parseFloat(singleValue);
      if (isNaN(n)) {
        setError("Please enter a valid numeric value.");
        return;
      }
      val = n;
    }

    setSubmitting(true);
    const res = await ApiClient.recordVital({
      metric,
      value: val,
      unit,
      source_type: "manual",
      subject_id: subjectId,
    });
    setSubmitting(false);

    if (res?.error) {
      setError(res.error.message || "Failed to record reading.");
    } else {
      onSuccess();
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 dark:bg-black/70 backdrop-blur-md p-4 animate-in fade-in duration-200">
      <div className="relative w-full max-w-md rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728] p-6 shadow-2xl glass-card">
        <button
          onClick={onClose}
          aria-label="Close modal"
          className="absolute right-4 top-4 rounded-xl p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="flex items-center space-x-3 mb-5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-orange-100 dark:bg-brand-orange/20 text-orange-700 dark:text-brand-orange border border-brand-orange/30">
            <PlusCircle className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">{t.quickActions.recordVital}</h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">Candidate: {subjectName}</p>
          </div>
        </div>

        {error && (
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Select Metric</label>
            <select
              value={metric}
              onChange={(e) => handleMetricChange(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-brand-orange focus:outline-none"
            >
              <option value="heart_rate">{t.vitals.heartRate} (BPM)</option>
              <option value="bp">{t.vitals.bloodPressure} (mmHg)</option>
              <option value="spo2">{t.vitals.spo2} (%)</option>
              <option value="glucose">{t.vitals.glucose} (mg/dL)</option>
              <option value="body_temp">{t.vitals.temp} (°C)</option>
              <option value="respiratory_rate">{t.vitals.respiratoryRate} (breaths/min)</option>
            </select>
          </div>

          {metric === "bp" ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Systolic</label>
                <input
                  type="number"
                  placeholder="e.g. 120"
                  value={systolic}
                  onChange={(e) => setSystolic(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:border-brand-orange focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Diastolic</label>
                <input
                  type="number"
                  placeholder="e.g. 80"
                  value={diastolic}
                  onChange={(e) => setDiastolic(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:border-brand-orange focus:outline-none"
                />
              </div>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Value ({unit})</label>
              <input
                type="number"
                step="any"
                placeholder={`e.g. ${metric === "heart_rate" ? "72" : metric === "body_temp" ? "36.8" : "98"}`}
                value={singleValue}
                onChange={(e) => setSingleValue(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:border-brand-orange focus:outline-none"
              />
            </div>
          )}

          <div className="flex gap-3 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 rounded-xl bg-brand-orange py-2.5 text-xs font-bold text-white hover:bg-orange-500 transition-all active:scale-95 disabled:opacity-50"
            >
              {submitting ? "Saving..." : "Record Measurement"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

