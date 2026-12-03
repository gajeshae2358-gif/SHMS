"use client";

import React, { useState, useEffect, useCallback } from "react";
import { Activity, Play, Pause, RefreshCw, AlertCircle, Info, Watch } from "lucide-react";
import { ApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { DeviceHealthReading, DeviceItem, VitalSummary } from "@/lib/types";

export const LiveMonitorView: React.FC = () => {
  const { user, activeSubject, isCandidate } = useAuth();
  const subjectId = isCandidate && user ? user.id : activeSubject.id;

  const [isPolling, setIsPolling] = useState(true);
  const [summary, setSummary] = useState<VitalSummary | null>(null);
  const [hrReadings, setHrReadings] = useState<DeviceHealthReading[]>([]);
  const [devices, setDevices] = useState<DeviceItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);

  const loadTelemetry = useCallback(async () => {
    if (!user?.token || !subjectId) return;
    setLoading(true);
    setError(null);
    try {
      const [sum, readings, devs] = await Promise.all([
        ApiClient.fetchDailySummary(subjectId),
        ApiClient.fetchHealthReadings(subjectId, 24, "heart_rate"),
        ApiClient.fetchDevices(subjectId),
      ]);
      setSummary(sum);
      setHrReadings(readings.slice().reverse());
      setDevices(devs);
      setLastUpdated(new Date().toLocaleTimeString());
    } catch (err: any) {
      setError(err?.message || "Failed to load recorded telemetry.");
    } finally {
      setLoading(false);
    }
  }, [user?.token, subjectId]);

  useEffect(() => {
    loadTelemetry();
  }, [loadTelemetry]);

  useEffect(() => {
    if (!isPolling) return;
    const interval = setInterval(loadTelemetry, 5000);
    return () => clearInterval(interval);
  }, [isPolling, loadTelemetry]);

  const activeDevice = devices.find((d) => d.status === "connected") || devices[0];
  const hr = summary?.vitals.heart_rate;
  const spo2 = summary?.vitals.spo2;
  const bp = summary?.vitals.bp;
  const rr = summary?.vitals.respiratory_rate;

  const numericHrPoints = hrReadings
    .map((r) => ({
      time: new Date(r.measured_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      val: typeof r.value === "number" ? r.value : Number(r.value?.systolic ?? 0),
    }))
    .filter((p) => Number.isFinite(p.val) && p.val > 0);

  const renderWaveformBars = () => {
    if (numericHrPoints.length === 0) {
      return (
        <div className="flex h-full items-center justify-center text-xs text-slate-500 dark:text-slate-400">
          No heart-rate readings recorded for this subject yet. Sync a device or log a manual reading.
        </div>
      );
    }
    const vals = numericHrPoints.map((p) => p.val);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const range = max - min || 1;
    const width = 900;
    const height = 220;
    const stepX = numericHrPoints.length > 1 ? (width - 60) / (numericHrPoints.length - 1) : 0;

    const coords = numericHrPoints.map((p, i) => ({
      x: 30 + i * stepX,
      y: height - 30 - ((p.val - min) / range) * (height - 60),
      ...p,
    }));
    const pathD = coords.map((pt, i) => `${i === 0 ? "M" : "L"} ${pt.x} ${pt.y}`).join(" ");

    return (
      <svg viewBox={`0 0 ${width} ${height}`} className="h-full w-full">
        {coords.length > 1 && (
          <path d={pathD} fill="none" stroke="#22D3EE" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        )}
        {coords.map((pt, i) => (
          <g key={i}>
            <circle cx={pt.x} cy={pt.y} r="4.5" fill="#22D3EE" />
            <text x={pt.x} y={pt.y - 10} textAnchor="middle" fill="#94A3B8" fontSize="11">
              {pt.val}
            </text>
          </g>
        ))}
      </svg>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Activity className="h-5 w-5 text-cyan-700 dark:text-brand-cyan" />
            Recorded Telemetry Monitor
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 flex items-center gap-2">
            <Watch className="h-3.5 w-3.5" />
            <span>
              {activeDevice
                ? `${activeDevice.display_name} (${activeDevice.status}) • Last sync: ${
                    activeDevice.last_sync_at ? new Date(activeDevice.last_sync_at).toLocaleString() : "Never"
                  }`
                : "No wearable device connected for this subject"}
            </span>
          </p>
        </div>
        <div className="mt-3 sm:mt-0 flex items-center gap-2">
          <button
            type="button"
            onClick={loadTelemetry}
            disabled={loading}
            className="flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Sync View</span>
          </button>
          <button
            type="button"
            onClick={() => setIsPolling((prev) => !prev)}
            className="flex items-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold text-slate-900 dark:text-white"
          >
            {isPolling ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            <span>{isPolling ? "Pause Auto-Poll" : "Resume Auto-Poll"}</span>
          </button>
        </div>
      </div>

      <div className="flex items-start gap-2.5 rounded-2xl border border-cyan-500/30 bg-cyan-50 dark:bg-cyan-950/30 p-3.5 text-xs text-cyan-800 dark:text-cyan-300">
        <Info className="h-4 w-4 shrink-0 mt-0.5" />
        <span>
          Displays verified recorded vitals from `/api/v1/health/summary/daily` and `/api/v1/health/readings` (polled every 5s when active). Continuous 1Hz ECG streaming requires a WebSocket/SSE stream not yet implemented in the backend.
        </span>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-2xl border border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 p-3.5 text-xs text-rose-700 dark:text-rose-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Recorded Heart Rate Timeline */}
      <div className="rounded-3xl border border-cyan-500/30 bg-white dark:bg-[#060911] p-6 shadow-card">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3 mb-4">
          <span className="text-xs font-bold tracking-wider text-slate-800 dark:text-slate-200 uppercase">
            Recorded Heart Rate Series ({numericHrPoints.length} samples)
          </span>
          <span className="text-xs font-mono text-slate-500">
            {lastUpdated ? `Last checked: ${lastUpdated}` : "Waiting"}
          </span>
        </div>

        <div className="h-60 w-full rounded-2xl bg-slate-50 dark:bg-black border border-slate-200 dark:border-slate-800/80 overflow-hidden p-2">
          {renderWaveformBars()}
        </div>

        {/* Recorded Metric Cards */}
        <div className="mt-6 grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="rounded-2xl border border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 p-4">
            <span className="text-xs text-rose-700 dark:text-rose-300 font-medium">HEART RATE</span>
            <div className="flex items-baseline space-x-1 mt-1">
              <span className="text-3xl font-black text-rose-700 dark:text-rose-400">
                {typeof hr?.value === "number" ? hr.value : "--"}
              </span>
              <span className="text-xs font-semibold text-rose-600 dark:text-rose-400/80">BPM</span>
            </div>
            <span className="text-[10px] text-slate-600 dark:text-slate-400">
              {hr ? `${hr.source_type} • ${new Date(hr.measured_at).toLocaleString()}` : "No reading recorded"}
            </span>
          </div>

          <div className="rounded-2xl border border-cyan-500/30 bg-cyan-50 dark:bg-cyan-500/10 p-4">
            <span className="text-xs text-cyan-800 dark:text-cyan-300 font-medium">OXYGEN SpO2</span>
            <div className="flex items-baseline space-x-1 mt-1">
              <span className="text-3xl font-black text-cyan-800 dark:text-cyan-400">
                {typeof spo2?.value === "number" ? spo2.value : "--"}
              </span>
              <span className="text-xs font-semibold text-cyan-700 dark:text-cyan-400/80">%</span>
            </div>
            <span className="text-[10px] text-slate-600 dark:text-slate-400">
              {spo2 ? `${spo2.source_type} • ${new Date(spo2.measured_at).toLocaleString()}` : "No reading recorded"}
            </span>
          </div>

          <div className="rounded-2xl border border-orange-500/30 bg-orange-50 dark:bg-orange-500/10 p-4">
            <span className="text-xs text-orange-800 dark:text-orange-300 font-medium">BLOOD PRESSURE</span>
            <div className="flex items-baseline space-x-1 mt-1">
              <span className="text-3xl font-black text-orange-700 dark:text-orange-400">
                {typeof bp?.value === "object" && bp?.value !== null
                  ? `${bp.value.systolic}/${bp.value.diastolic}`
                  : "--"}
              </span>
              <span className="text-xs font-semibold text-orange-700 dark:text-orange-400/80">mmHg</span>
            </div>
            <span className="text-[10px] text-slate-600 dark:text-slate-400">
              {bp ? `${bp.source_type} • ${new Date(bp.measured_at).toLocaleString()}` : "No reading recorded"}
            </span>
          </div>

          <div className="rounded-2xl border border-purple-500/30 bg-purple-50 dark:bg-purple-500/10 p-4">
            <span className="text-xs text-purple-800 dark:text-purple-300 font-medium">RESPIRATION</span>
            <div className="flex items-baseline space-x-1 mt-1">
              <span className="text-3xl font-black text-purple-800 dark:text-purple-400">
                {typeof rr?.value === "number" ? rr.value : "--"}
              </span>
              <span className="text-xs font-semibold text-purple-700 dark:text-purple-400/80">/min</span>
            </div>
            <span className="text-[10px] text-slate-600 dark:text-slate-400">
              {rr ? `${rr.source_type} • ${new Date(rr.measured_at).toLocaleString()}` : "No reading recorded"}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
