"use client";

import React, { useState, useEffect } from "react";
import { LineChart, Table, Download, TrendingUp, Calendar, Info } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { ApiClient } from "@/lib/api";
import { MetricTrend } from "@/lib/types";
import { useAuth } from "@/lib/auth";
import { useTheme } from "@/lib/theme";

interface InteractiveTrendsProps {
  initialMetric?: string;
}

export const InteractiveTrends: React.FC<InteractiveTrendsProps> = ({ initialMetric = "heart_rate" }) => {
  const { t } = useTranslation();
  const { user, activeSubject, isCandidate } = useAuth();
  const { resolvedTheme } = useTheme();
  const subjectId = isCandidate && user ? user.id : activeSubject.id;
  const [selectedMetric, setSelectedMetric] = useState(initialMetric);
  const [period, setPeriod] = useState<"24h" | "7d" | "30d">("7d");
  const [viewMode, setViewMode] = useState<"chart" | "table">("chart");
  const [trendData, setTrendData] = useState<MetricTrend | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user?.token || !subjectId) {
      setTrendData(null);
      return;
    }
    let isMounted = true;
    setLoading(true);
    setError(null);
    ApiClient.fetchTrends(selectedMetric, period, subjectId)
      .then((data) => {
        if (isMounted) {
          setTrendData(data);
          setLoading(false);
        }
      })
      .catch((err: any) => {
        if (isMounted) {
          setTrendData(null);
          setError(err?.message || "Failed to load trend data.");
          setLoading(false);
        }
      });
    return () => {
      isMounted = false;
    };
  }, [selectedMetric, period, subjectId, user?.token]);

  const metrics = [
    { id: "heart_rate", label: t.vitals.heartRate, unit: t.vitals.bpm, color: "#FF4D6D" },
    { id: "spo2", label: t.vitals.spo2, unit: t.vitals.percent, color: "#22D3EE" },
    { id: "bp", label: t.vitals.bloodPressure, unit: t.vitals.mmHg, color: "#FF7A1A" },
    { id: "glucose", label: t.vitals.glucose, unit: t.vitals.mgdl, color: "#4ADE80" },
    { id: "body_temp", label: t.vitals.temp, unit: t.vitals.celsius, color: "#FFC247" },
    { id: "respiratory_rate", label: t.vitals.respiratoryRate, unit: t.vitals.breathsMin, color: "#A78BFA" },
  ];

  const currentMetricDef = metrics.find((m) => m.id === selectedMetric) || metrics[0];

  const exportCSV = () => {
    if (!trendData || !trendData.points.length) return;
    const headers = ["Measured At", "Value", "Source Type"];
    const rows = trendData.points.map((p) => [
      p.measured_at,
      typeof p.value === "object" ? `${p.value.systolic}/${p.value.diastolic}` : p.value,
      p.source_type,
    ]);
    const csvContent =
      "data:text/csv;charset=utf-8," +
      [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `${selectedMetric}_trends_${period}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/90 p-5 glass-card shadow-card">
      {/* Header with Title and View Toggles */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 dark:border-slate-800/80 pb-4">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-brand-orange" />
            {t.trends.title}
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            Continuous health telemetry recorded from wearables and verified home kits
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Period selector */}
          <div className="flex rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900/80 p-0.5">
            {(["24h", "7d", "30d"] as const).map((p) => (
              <button
                key={p}
                onClick={() => setPeriod(p)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-all ${
                  period === p
                    ? "bg-white dark:bg-slate-800 text-orange-700 dark:text-brand-orange shadow-sm"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                }`}
              >
                {p === "24h" ? t.trends.h24 : p === "7d" ? t.trends.d7 : t.trends.d30}
              </button>
            ))}
          </div>

          {/* View mode toggle */}
          <div className="flex rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900/80 p-0.5">
            <button
              onClick={() => setViewMode("chart")}
              aria-label="View as chart"
              className={`rounded-lg p-1.5 transition-all ${
                viewMode === "chart" ? "bg-white dark:bg-slate-800 text-cyan-700 dark:text-brand-cyan shadow-sm" : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
            >
              <LineChart className="h-4 w-4" />
            </button>
            <button
              onClick={() => setViewMode("table")}
              aria-label="View as data table"
              className={`rounded-lg p-1.5 transition-all ${
                viewMode === "table" ? "bg-white dark:bg-slate-800 text-cyan-700 dark:text-brand-cyan shadow-sm" : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
            >
              <Table className="h-4 w-4" />
            </button>
          </div>

          {/* CSV Export */}
          <button
            onClick={exportCSV}
            title="Export CSV"
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900/80 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 transition-all"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden md:inline">CSV</span>
          </button>
        </div>
      </div>

      {/* Metric Switcher Pills */}
      <div className="mt-4 flex flex-wrap gap-2 overflow-x-auto pb-1">
        {metrics.map((m) => {
          const isSelected = selectedMetric === m.id;
          return (
            <button
              key={m.id}
              onClick={() => setSelectedMetric(m.id)}
              className={`flex items-center space-x-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all ${
                isSelected
                  ? "border-opacity-100 bg-opacity-20 text-slate-900 dark:text-white shadow-sm"
                  : "border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900/40 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
              style={{
                borderColor: isSelected ? m.color : undefined,
                backgroundColor: isSelected ? `${m.color}25` : undefined,
              }}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: m.color }}
              />
              <span>{m.label}</span>
            </button>
          );
        })}
      </div>

      {/* Summary Stat Badges */}
      {error && (
        <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {trendData && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <div className="flex items-center space-x-2 rounded-xl bg-slate-100 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800/80 px-3 py-1.5 text-xs">
            <span className="text-slate-600 dark:text-slate-400">{t.trends.min}:</span>
            <span className="font-bold text-slate-900 dark:text-white">
              {trendData.min ?? "--"} {currentMetricDef.unit}
            </span>
          </div>
          <div className="flex items-center space-x-2 rounded-xl bg-slate-100 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800/80 px-3 py-1.5 text-xs">
            <span className="text-slate-600 dark:text-slate-400">{t.trends.avg}:</span>
            <span className="font-bold text-orange-700 dark:text-brand-orange">
              {trendData.avg ?? "--"} {currentMetricDef.unit}
            </span>
          </div>
          <div className="flex items-center space-x-2 rounded-xl bg-slate-100 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800/80 px-3 py-1.5 text-xs">
            <span className="text-slate-600 dark:text-slate-400">{t.trends.max}:</span>
            <span className="font-bold text-slate-900 dark:text-white">
              {trendData.max ?? "--"} {currentMetricDef.unit}
            </span>
          </div>
          <div className="ml-auto text-[11px] text-slate-500 dark:text-slate-400">
            {trendData.count} data points analyzed
          </div>
        </div>
      )}

      {/* Visual Container: SVG Chart or Accessible Data Table */}
      <div className="mt-5">
        {loading ? (
          <div className="flex h-64 items-center justify-center">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-orange border-t-transparent"></div>
          </div>
        ) : viewMode === "chart" ? (
          /* SVG Area & Line Chart */
          <div className="relative h-64 w-full select-none">
            {trendData && trendData.points.length > 1 ? (
              <svg className="h-full w-full overflow-visible" viewBox="0 0 700 240" preserveAspectRatio="none">
                <defs>
                  <linearGradient id={`grad-${selectedMetric}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={currentMetricDef.color} stopOpacity="0.45" />
                    <stop offset="100%" stopColor={currentMetricDef.color} stopOpacity="0.0" />
                  </linearGradient>
                </defs>

                {/* Grid horizontal lines */}
                {[40, 90, 140, 190].map((y) => (
                  <line
                    key={y}
                    x1="0"
                    y1={y}
                    x2="700"
                    y2={y}
                    stroke={resolvedTheme === "dark" ? "#1E293B" : "#E2E8F0"}
                    strokeDasharray="3 3"
                  />
                ))}

                {/* Compute SVG Path */}
                {(() => {
                  const points = trendData.points;
                  const numVals = points.map((p) =>
                    typeof p.value === "object" ? p.value.systolic : p.value
                  );
                  const min = Math.min(...numVals);
                  const max = Math.max(...numVals);
                  const range = max - min || 1;
                  const stepX = 700 / (points.length - 1);

                  const coords = points.map((p, i) => {
                    const val = typeof p.value === "object" ? p.value.systolic : p.value;
                    const x = i * stepX;
                    const y = 200 - ((val - min) / range) * 160;
                    return { x, y, val, time: p.measured_at };
                  });

                  const linePath = coords.reduce(
                    (acc, c, i) => (i === 0 ? `M ${c.x} ${c.y}` : `${acc} L ${c.x} ${c.y}`),
                    ""
                  );
                  const areaPath = `${linePath} L 700 220 L 0 220 Z`;

                  return (
                    <>
                      {/* Area Fill */}
                      <path d={areaPath} fill={`url(#grad-${selectedMetric})`} />
                      {/* Smooth Line */}
                      <path
                        d={linePath}
                        fill="none"
                        stroke={currentMetricDef.color}
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      {/* Glowing Point Circles */}
                      {coords.map((c, i) => (
                        <circle
                          key={i}
                          cx={c.x}
                          cy={c.y}
                          r={i === coords.length - 1 ? 5 : 3.5}
                          fill={currentMetricDef.color}
                          stroke={resolvedTheme === "dark" ? "#0A0E19" : "#FFFFFF"}
                          strokeWidth="2"
                          className="hover:r-6 cursor-pointer transition-all"
                        >
                          <title>{`${c.val} ${currentMetricDef.unit} at ${new Date(c.time).toLocaleTimeString()}`}</title>
                        </circle>
                      ))}
                    </>
                  );
                })()}
              </svg>
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-slate-500 dark:text-slate-400">
                Insufficient data points recorded for this timeframe.
              </div>
            )}
          </div>
        ) : (
          /* Accessible Data Table View */
          <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">{t.trends.measuredAt}</th>
                  <th className="px-4 py-2.5 font-semibold">{t.trends.value}</th>
                  <th className="px-4 py-2.5 font-semibold">{t.trends.source}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 text-slate-700 dark:text-slate-200">
                {trendData?.points.map((p, idx) => (
                  <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2 text-slate-600 dark:text-slate-400">
                      {new Date(p.measured_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-2 font-bold text-slate-900 dark:text-white">
                      {typeof p.value === "object" ? `${p.value.systolic}/${p.value.diastolic}` : p.value}{" "}
                      <span className="text-slate-500 dark:text-slate-400 font-normal">{currentMetricDef.unit}</span>
                    </td>
                    <td className="px-4 py-2">
                      <span className="rounded-md bg-slate-200 dark:bg-slate-800 px-2 py-0.5 text-[10px] text-slate-700 dark:text-slate-300">
                        {p.source_type}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

