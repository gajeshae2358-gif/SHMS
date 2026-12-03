"use client";

import React from "react";
import { Heart, Activity, Droplets, Thermometer, Wind, Gauge } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { VitalReading, VitalSummary } from "@/lib/types";

interface VitalsGridProps {
  summary: VitalSummary | null;
  onSelectMetric?: (metric: string) => void;
}

export const VitalsGrid: React.FC<VitalsGridProps> = ({ summary, onSelectMetric }) => {
  const { t } = useTranslation();

  const renderValue = (reading?: VitalReading) => {
    if (!reading || reading.value === null || reading.value === undefined) return "--";
    if (typeof reading.value === "object") {
      return `${reading.value.systolic}/${reading.value.diastolic}`;
    }
    return reading.value;
  };

  const getStatusLabel = (status?: string) => {
    if (status === "critical") return t.vitals.statusCritical;
    if (status === "at_risk") return t.vitals.statusAtRisk;
    if (status === "normal") return t.vitals.statusNormal;
    return "No Data";
  };

  const formatSubtext = (reading?: VitalReading) => {
    if (!reading) return "No reading recorded yet";
    const timeLabel = reading.measured_at
      ? new Date(reading.measured_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      : "";
    return `${reading.source_type || "recorded"}${timeLabel ? ` • ${timeLabel}` : ""}`;
  };

  const cards = [
    {
      id: "heart_rate",
      title: t.vitals.heartRate,
      unit: t.vitals.bpm,
      color: "from-rose-500/20 to-pink-500/5",
      borderColor: "border-rose-500/40",
      accentColor: "#FF4D6D",
      icon: Heart,
    },
    {
      id: "spo2",
      title: t.vitals.spo2,
      unit: t.vitals.percent,
      color: "from-cyan-500/20 to-blue-500/5",
      borderColor: "border-cyan-500/40",
      accentColor: "#22D3EE",
      icon: Droplets,
    },
    {
      id: "bp",
      title: t.vitals.bloodPressure,
      unit: t.vitals.mmHg,
      color: "from-orange-500/20 to-amber-500/5",
      borderColor: "border-orange-500/40",
      accentColor: "#FF7A1A",
      icon: Gauge,
    },
    {
      id: "glucose",
      title: t.vitals.glucose,
      unit: t.vitals.mgdl,
      color: "from-emerald-500/20 to-teal-500/5",
      borderColor: "border-emerald-500/40",
      accentColor: "#4ADE80",
      icon: Activity,
    },
    {
      id: "body_temp",
      title: t.vitals.temp,
      unit: t.vitals.celsius,
      color: "from-amber-500/20 to-yellow-500/5",
      borderColor: "border-amber-500/40",
      accentColor: "#FFC247",
      icon: Thermometer,
    },
    {
      id: "respiratory_rate",
      title: t.vitals.respiratoryRate,
      unit: t.vitals.breathsMin,
      color: "from-purple-500/20 to-indigo-500/5",
      borderColor: "border-purple-500/40",
      accentColor: "#A78BFA",
      icon: Wind,
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
      {cards.map((c) => {
        const Icon = c.icon;
        const reading = summary?.vitals?.[c.id];
        const status = reading?.status ?? "insufficient_data";
        const statusLabel = getStatusLabel(status);
        const hasReading = Boolean(reading);

        return (
          <div
            key={c.id}
            onClick={() => onSelectMetric && onSelectMetric(c.id)}
            className={`group relative overflow-hidden rounded-2xl border ${c.borderColor} bg-gradient-to-b ${c.color} p-4 transition-all duration-300 hover:-translate-y-1 hover:shadow-lg cursor-pointer glass-card`}
          >
            {/* Top row: Icon and Status pill */}
            <div className="flex items-center justify-between">
              <div
                className="flex h-9 w-9 items-center justify-center rounded-xl backdrop-blur-md"
                style={{ backgroundColor: `${c.accentColor}20`, color: c.accentColor }}
              >
                <Icon className="h-5 w-5" />
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                  status === "critical"
                    ? "bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-400 border border-rose-500/40"
                    : status === "at_risk"
                    ? "bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/40"
                    : status === "normal"
                    ? "bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border border-emerald-500/40"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-300 dark:border-slate-700"
                }`}
              >
                {statusLabel}
              </span>
            </div>

            {/* Metric Value */}
            <div className="mt-3">
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 truncate">{c.title}</span>
              <div className="flex items-baseline space-x-1 mt-0.5">
                <span className="text-2xl font-black tracking-tight text-slate-900 dark:text-white">
                  {renderValue(reading)}
                </span>
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                  {hasReading ? reading?.unit || c.unit : c.unit}
                </span>
              </div>
            </div>

            {/* Status accent bar */}
            <div className="mt-3 h-1.5 w-full rounded-full bg-slate-200/70 dark:bg-slate-800/70 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: hasReading ? "100%" : "0%",
                  backgroundColor: c.accentColor,
                }}
              />
            </div>

            {/* Subtext info */}
            <p className="mt-2 text-[10px] text-slate-600 dark:text-slate-400 truncate">
              {formatSubtext(reading)}
            </p>
          </div>
        );
      })}
    </div>
  );
};
