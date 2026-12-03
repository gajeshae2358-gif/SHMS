"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  Watch,
  RefreshCw,
  CheckCircle2,
  XCircle,
  ShieldCheck,
  Plus,
  Bluetooth,
  BluetoothOff,
  Trash2,
  History,
  Search,
  AlertTriangle,
  SlidersHorizontal,
  Activity,
  X,
  Info,
} from "lucide-react";
import { ApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  CompatibilityCheckResult,
  DeviceCatalogItem,
  DeviceHealthReading,
  DeviceItem,
  SyncRunItem,
} from "@/lib/types";
import {
  WebBleConnectedSession,
  WebBleMeasurement,
  checkWebBluetoothSupport,
  scanAndConnectStandardWebBle,
} from "@/lib/webBluetooth";

interface DevicesViewProps {
  subjectId?: string;
  subjectName?: string;
  onTelemetrySynced?: () => void;
}

const ALL_METRICS = [
  "heart_rate",
  "spo2",
  "bp",
  "steps",
  "sleep",
  "body_temp",
  "glucose",
  "respiratory_rate",
];

const METRIC_LABELS: Record<string, string> = {
  heart_rate: "Heart Rate",
  spo2: "SpO2",
  bp: "Blood Pressure",
  steps: "Steps",
  sleep: "Sleep",
  body_temp: "Body Temp",
  glucose: "Blood Glucose",
  respiratory_rate: "Respiratory Rate",
};

const ROUTE_LABELS: Record<string, string> = {
  ble: "Bluetooth LE (SIG GATT)",
  health_connect: "Android Health Connect",
  healthkit: "Apple HealthKit",
  manufacturer_api: "Manufacturer Cloud API",
};

function formatReadingValue(reading: DeviceHealthReading): string {
  if (typeof reading.value === "object" && reading.value !== null) {
    return `${reading.value.systolic}/${reading.value.diastolic}`;
  }
  return String(reading.value);
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return "Never synced";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}

export const DevicesView: React.FC<DevicesViewProps> = ({
  subjectId,
  subjectName,
  onTelemetrySynced,
}) => {
  const { user, activeSubject, isAdmin, isCaretaker } = useAuth();
  const effectiveSubjectId = subjectId || activeSubject?.id || user?.id;
  const effectiveSubjectName = subjectName || activeSubject?.fullName || "Selected Candidate";
  const canMutate = Boolean(
    user && effectiveSubjectId && (isAdmin || user.id === effectiveSubjectId)
  );

  const [devices, setDevices] = useState<DeviceItem[]>([]);
  const [catalog, setCatalog] = useState<DeviceCatalogItem[]>([]);
  const [deviceReadings, setDeviceReadings] = useState<DeviceHealthReading[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  // Add Device modal & search
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState("");
  const [routeFilter, setRouteFilter] = useState<string>("all");
  const [customDisplayName, setCustomDisplayName] = useState("");
  const [customBrand, setCustomBrand] = useState("");
  const [customModel, setCustomModel] = useState("");
  const [customRoute, setCustomRoute] = useState<string>("health_connect");
  const [customPlatform, setCustomPlatform] = useState<string>("android");
  const [compatCheck, setCompatCheck] = useState<CompatibilityCheckResult | null>(null);
  const [submittingConnect, setSubmittingConnect] = useState(false);

  // Per-device interactive state
  const [busyDeviceId, setBusyDeviceId] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [historyDevice, setHistoryDevice] = useState<DeviceItem | null>(null);
  const [historyRuns, setHistoryRuns] = useState<SyncRunItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [permDevice, setPermDevice] = useState<DeviceItem | null>(null);
  const [permDraft, setPermDraft] = useState<Record<string, boolean>>({});

  // Web Bluetooth browser state (desktop standard SIG GATT only)
  const webBleSupport = useMemo(() => checkWebBluetoothSupport(), []);
  const [webBleSession, setWebBleSession] = useState<WebBleConnectedSession | null>(null);
  const [webBleLinkedDeviceId, setWebBleLinkedDeviceId] = useState<string | null>(null);
  const [webBleBuffer, setWebBleBuffer] = useState<WebBleMeasurement[]>([]);
  const [scanningWebBle, setScanningWebBle] = useState(false);
  const webBleSessionRef = useRef<WebBleConnectedSession | null>(null);

  const loadAll = useCallback(async () => {
    if (!user?.token || !effectiveSubjectId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const [devList, catRes, readings] = await Promise.all([
        ApiClient.fetchDevices(effectiveSubjectId),
        ApiClient.fetchDeviceCatalog().catch(() => ({ items: [] })),
        ApiClient.fetchHealthReadings(effectiveSubjectId, 30).catch(() => []),
      ]);
      setDevices(Array.isArray(devList) ? devList : []);
      setCatalog(Array.isArray(catRes?.items) ? catRes.items : []);
      setDeviceReadings(
        Array.isArray(readings)
          ? readings.filter((r: DeviceHealthReading) => r.source_type === "device")
          : []
      );
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to load devices for the selected candidate.");
    } finally {
      setLoading(false);
    }
  }, [user?.token, effectiveSubjectId]);

  useEffect(() => {
    setConfirmRemoveId(null);
    setHistoryDevice(null);
    setPermDevice(null);
    setBannerMsg(null);
    setErrorMsg(null);
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    return () => {
      webBleSessionRef.current?.disconnect();
    };
  }, []);

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return catalog.filter((item) => {
      if (routeFilter !== "all" && item.route !== routeFilter) return false;
      if (!q) return true;
      return (
        item.brand.toLowerCase().includes(q) ||
        item.model.toLowerCase().includes(q) ||
        item.companion_apps.some((app) => app.toLowerCase().includes(q)) ||
        item.supported_metrics.some((m) => m.toLowerCase().includes(q))
      );
    });
  }, [catalog, catalogSearch, routeFilter]);

  const handleScanWebBluetooth = async () => {
    if (!canMutate) return;
    setErrorMsg(null);
    setBannerMsg(null);
    setScanningWebBle(true);
    try {
      const session = await scanAndConnectStandardWebBle(
        (measurements) => {
          setWebBleBuffer((prev) => [...measurements, ...prev].slice(0, 50));
        },
        () => {
          setWebBleSession(null);
          webBleSessionRef.current = null;
          setBannerMsg("Web Bluetooth device disconnected.");
        }
      );

      webBleSessionRef.current = session;
      setWebBleSession(session);

      // Register or match device in backend
      const connected = await ApiClient.connectDevice({
        display_name: session.model
          ? `${session.manufacturer || ""} ${session.model}`.trim()
          : session.name,
        route: "ble",
        brand: session.manufacturer || "Standard BLE",
        model: session.model || session.name,
        ble_device_id: session.bleDeviceId,
        ble_services: session.discoveredServices,
        permissions:
          session.supportedMetrics.length > 0 ? session.supportedMetrics : undefined,
        subject_id: effectiveSubjectId,
        platform: "universal",
      });

      setWebBleLinkedDeviceId(connected.id);
      setBannerMsg(
        `Connected ${session.name} via Web Bluetooth (${session.supportedMetrics.join(", ") || "no SIG health metrics exposed"}).`
      );
      await loadAll();
    } catch (err: any) {
      if (err?.name !== "NotFoundError") {
        setErrorMsg(err?.message || "Web Bluetooth connection failed.");
      }
    } finally {
      setScanningWebBle(false);
    }
  };

  const handleCheckCompatibility = async () => {
    if (!customBrand.trim() || !customModel.trim()) {
      setErrorMsg("Enter both manufacturer/brand and model name to check compatibility.");
      return;
    }
    setErrorMsg(null);
    try {
      const res = await ApiClient.checkDeviceCompatibility(
        customBrand.trim(),
        customModel.trim(),
        customPlatform,
        customRoute
      );
      setCompatCheck(res);
    } catch (err: any) {
      setErrorMsg(err?.message || "Compatibility check failed.");
    }
  };

  const handleAddCatalogDevice = async (item: DeviceCatalogItem) => {
    if (!canMutate) return;
    setSubmittingConnect(true);
    setErrorMsg(null);
    try {
      await ApiClient.connectDevice({
        display_name: `${item.brand} ${item.model}`,
        route: item.route,
        brand: item.brand,
        model: item.model,
        registry_id: item.id || undefined,
        permissions: item.supported_metrics,
        subject_id: effectiveSubjectId,
        platform: item.platform,
        companion_app: item.companion_apps[0],
        ble_services: item.ble_service_uuids,
      });
      setAddModalOpen(false);
      setBannerMsg(`Added ${item.brand} ${item.model}.`);
      await loadAll();
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not add device.");
    } finally {
      setSubmittingConnect(false);
    }
  };

  const handleAddCustomDevice = async () => {
    if (!canMutate || !customBrand.trim() || !customModel.trim()) {
      setErrorMsg("Manufacturer and model are required.");
      return;
    }
    setSubmittingConnect(true);
    setErrorMsg(null);
    try {
      await ApiClient.connectDevice({
        display_name: customDisplayName.trim() || `${customBrand.trim()} ${customModel.trim()}`,
        route: customRoute,
        brand: customBrand.trim(),
        model: customModel.trim(),
        platform: customPlatform,
        subject_id: effectiveSubjectId,
        permissions: compatCheck?.supported_metrics?.length
          ? compatCheck.supported_metrics
          : undefined,
      });
      setAddModalOpen(false);
      setCustomDisplayName("");
      setCustomBrand("");
      setCustomModel("");
      setCompatCheck(null);
      setBannerMsg("Device added to patient profile.");
      await loadAll();
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not add custom device.");
    } finally {
      setSubmittingConnect(false);
    }
  };

  const handleToggleConnection = async (device: DeviceItem) => {
    if (!canMutate) return;
    setBusyDeviceId(device.id);
    setErrorMsg(null);
    try {
      if (device.status === "disconnected") {
        await ApiClient.reconnectDevice(device.id);
        setBannerMsg(`${device.display_name} reconnected.`);
      } else {
        if (webBleLinkedDeviceId === device.id) {
          webBleSession?.disconnect();
          setWebBleSession(null);
          webBleSessionRef.current = null;
        }
        await ApiClient.disconnectDevice(device.id);
        setBannerMsg(`${device.display_name} disconnected. Synced telemetry preserved.`);
      }
      await loadAll();
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to update connection state.");
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleSyncDevice = async (device: DeviceItem) => {
    if (!canMutate) return;
    setBusyDeviceId(device.id);
    setErrorMsg(null);
    setBannerMsg(null);
    try {
      // If active desktop Web Bluetooth session matches this device and has buffered live readings, upload them
      if (webBleLinkedDeviceId === device.id && webBleBuffer.length > 0) {
        const result = await ApiClient.uploadDeviceSyncBatch(
          device.id,
          webBleBuffer,
          "manual"
        );
        setWebBleBuffer([]);
        setBannerMsg(
          `Synced ${device.display_name}: ${result.accepted} accepted, ${result.duplicates} duplicates, ${result.rejected?.length || 0} rejected, ${result.alerts_triggered || 0} alerts.`
        );
        await loadAll();
        onTelemetrySynced?.();
        return;
      }

      const trig = await ApiClient.triggerDeviceSync(device.id, "manual");
      if (trig.status === "requires_authorization") {
        setBannerMsg(
          `${device.display_name}: Official manufacturer OAuth authorization is required before cloud sync.`
        );
      } else {
        setBannerMsg(
          `${device.display_name}: ${trig.message || "Sync session recorded. Open SHMS Android app to push companion/Health Connect updates."}`
        );
      }
      await loadAll();
      onTelemetrySynced?.();
    } catch (err: any) {
      setErrorMsg(err?.message || "Synchronization failed.");
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleOpenHistory = async (device: DeviceItem) => {
    setHistoryDevice(device);
    setHistoryLoading(true);
    try {
      const runs = await ApiClient.fetchDeviceSyncRuns(device.id);
      setHistoryRuns(Array.isArray(runs) ? runs : []);
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to fetch sync history.");
      setHistoryRuns([]);
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleOpenPermissions = async (device: DeviceItem) => {
    setPermDevice(device);
    const initial: Record<string, boolean> = {};
    for (const m of ALL_METRICS) {
      const found = device.permissions.find((p) => p.metric_code === m);
      initial[m] = found ? found.granted : false;
    }
    setPermDraft(initial);
  };

  const handleSavePermissions = async () => {
    if (!permDevice || !canMutate) return;
    setBusyDeviceId(permDevice.id);
    setErrorMsg(null);
    try {
      const payload = ALL_METRICS.filter(
        (m) => permDevice.supported_metrics.includes(m) || permDraft[m]
      ).map((m) => ({
        metric_code: m,
        granted: Boolean(permDraft[m]),
      }));
      await ApiClient.updateDevicePermissions(permDevice.id, payload);
      setPermDevice(null);
      setBannerMsg(`Updated metric permissions for ${permDevice.display_name}.`);
      await loadAll();
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to save permissions.");
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleConfirmRemove = async (deviceId: string) => {
    if (!canMutate) return;
    setBusyDeviceId(deviceId);
    setErrorMsg(null);
    try {
      if (webBleLinkedDeviceId === deviceId) {
        webBleSession?.disconnect();
        setWebBleSession(null);
        webBleSessionRef.current = null;
      }
      await ApiClient.removeDevice(deviceId);
      setConfirmRemoveId(null);
      setBannerMsg("Device removed from active list.");
      await loadAll();
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to remove device.");
    } finally {
      setBusyDeviceId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Watch className="h-5 w-5 text-cyan-700 dark:text-brand-cyan" />
            Wearable & Bluetooth Health Devices
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            Monitoring devices for <span className="font-semibold text-slate-900 dark:text-white">{effectiveSubjectName}</span>{" "}
            — Android Health Connect, standard BLE SIG GATT & authorized integrations
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isCaretaker && !isAdmin && user?.id !== effectiveSubjectId && (
            <span className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
              Caretaker Read-Only View
            </span>
          )}

          <button
            onClick={loadAll}
            disabled={loading}
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-all"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>

          {canMutate && (
            <>
              <button
                onClick={handleScanWebBluetooth}
                disabled={!webBleSupport.supported || scanningWebBle}
                title={webBleSupport.browserNote}
                className="flex items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-xs font-bold text-cyan-800 dark:text-brand-cyan hover:bg-cyan-500/20 transition-all disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Bluetooth className={`h-3.5 w-3.5 ${scanningWebBle ? "animate-pulse" : ""}`} />
                <span>{scanningWebBle ? "Scanning BLE..." : "Scan Web Bluetooth"}</span>
              </button>

              <button
                onClick={() => setAddModalOpen(true)}
                className="flex items-center gap-1.5 rounded-xl bg-brand-cyan px-4 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-400 transition-all shadow"
              >
                <Plus className="h-4 w-4" />
                <span>Add Device</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Compatibility & Transport Notice */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-[#101728]/80 p-4 flex flex-col sm:flex-row sm:items-start gap-3">
        <Info className="h-4 w-4 text-cyan-700 dark:text-brand-cyan shrink-0 mt-0.5" />
        <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
          <p className="font-semibold text-slate-900 dark:text-white">
            Protocol & Browser Compatibility
          </p>
          <p>{webBleSupport.browserNote}</p>
          {webBleSession && (
            <p className="text-emerald-700 dark:text-emerald-400 font-semibold">
              Active Desktop BLE Session: {webBleSession.name} • Buffered live readings ready to sync: {webBleBuffer.length}
            </p>
          )}
        </div>
      </div>

      {bannerMsg && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-medium text-emerald-800 dark:text-emerald-300 flex items-center justify-between">
          <span>{bannerMsg}</span>
          <button onClick={() => setBannerMsg(null)} aria-label="Dismiss message">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-800 dark:text-rose-300 flex items-center justify-between">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {errorMsg}
          </span>
          <button onClick={() => setErrorMsg(null)} aria-label="Dismiss error">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Devices Grid */}
      {loading ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/90 p-8 text-center text-xs text-slate-500">
          Loading paired wearables and health monitors...
        </div>
      ) : devices.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/70 dark:bg-[#101728]/60 p-8 text-center space-y-2">
          <Watch className="h-8 w-8 text-slate-400 mx-auto" />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            No devices registered for {effectiveSubjectName}
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Add a smartwatch (ICE, Samsung, boAt, Noise, Fire-Boltt, Amazfit, Xiaomi, Fitbit, Garmin) or pair a standard BLE health sensor.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {devices.map((d) => {
            const isConnected = d.status === "connected" || d.status === "syncing";
            const isBusy = busyDeviceId === d.id;
            const permBadgeColor =
              d.permission_status === "granted"
                ? "text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/30"
                : d.permission_status === "partial"
                ? "text-amber-700 dark:text-amber-300 bg-amber-500/10 border-amber-500/30"
                : "text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/30";

            return (
              <div
                key={d.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/90 p-5 glass-card shadow-card space-y-4"
              >
                <div className="space-y-3">
                  {/* Top Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        {d.display_name}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                        {d.manufacturer || "Generic"} {d.model ? `• ${d.model}` : ""}
                      </p>
                      <p className="text-[11px] text-cyan-700 dark:text-brand-cyan font-medium mt-0.5">
                        {ROUTE_LABELS[d.route] || d.route}
                        {d.companion_app ? ` (${d.companion_app})` : ""}
                      </p>
                    </div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Priority #{d.priority}
                    </span>
                  </div>

                  {/* Three Distinct Lifecycle Statuses */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-2.5">
                      <span className="text-[10px] uppercase font-bold text-slate-500 block">
                        Connection
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 font-bold mt-0.5 ${
                          isConnected
                            ? "text-emerald-700 dark:text-emerald-400"
                            : "text-rose-700 dark:text-rose-400"
                        }`}
                      >
                        {isConnected ? (
                          <Bluetooth className="h-3 w-3" />
                        ) : (
                          <BluetoothOff className="h-3 w-3" />
                        )}
                        {d.connection_status.toUpperCase()}
                      </span>
                    </div>

                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-2.5">
                      <span className="text-[10px] uppercase font-bold text-slate-500 block">
                        Data Permissions
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-bold uppercase mt-0.5 ${permBadgeColor}`}
                      >
                        <ShieldCheck className="h-3 w-3" />
                        {d.permission_status}
                      </span>
                    </div>

                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-2.5">
                      <span className="text-[10px] uppercase font-bold text-slate-500 block">
                        Last Sync
                      </span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200 block mt-0.5 truncate">
                        {formatDateTime(d.last_sync_at)}
                      </span>
                    </div>
                  </div>

                  {/* Latest SyncRun Summary */}
                  {d.latest_sync_run && (
                    <div className="text-[11px] text-slate-600 dark:text-slate-400 flex flex-wrap gap-x-3 gap-y-1">
                      <span>
                        Latest Run ({d.latest_sync_run.trigger}):{" "}
                        <strong className="text-emerald-700 dark:text-emerald-400">
                          {d.latest_sync_run.accepted} accepted
                        </strong>
                      </span>
                      <span>{d.latest_sync_run.duplicates} duplicates</span>
                      <span>{d.latest_sync_run.rejected} rejected</span>
                      {d.latest_sync_run.error_code && (
                        <span className="text-amber-700 dark:text-amber-400 font-semibold">
                          ({d.latest_sync_run.error_code})
                        </span>
                      )}
                    </div>
                  )}

                  {/* Supported vs Unsupported Metrics */}
                  <div className="space-y-2">
                    <div>
                      <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider block mb-1">
                        Supported Metrics
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {d.supported_metrics.length > 0 ? (
                          d.supported_metrics.map((m) => (
                            <span
                              key={m}
                              className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 text-[10px] text-emerald-800 dark:text-emerald-300 font-medium"
                            >
                              <CheckCircle2 className="h-2.5 w-2.5" />
                              {METRIC_LABELS[m] || m}
                            </span>
                          ))
                        ) : (
                          <span className="text-[11px] text-amber-700 dark:text-amber-400">
                            None verified yet
                          </span>
                        )}
                      </div>
                    </div>

                    {d.unsupported_metrics.length > 0 && (
                      <div>
                        <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider block mb-1">
                          Unsupported / Unavailable
                        </span>
                        <div className="flex flex-wrap gap-1">
                          {d.unsupported_metrics.map((m) => (
                            <span
                              key={m}
                              className="inline-flex items-center gap-1 rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2 py-0.5 text-[10px] text-slate-500 dark:text-slate-500 line-through"
                            >
                              <XCircle className="h-2.5 w-2.5" />
                              {METRIC_LABELS[m] || m}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {d.capabilities?.integration_notes && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                        {d.capabilities.integration_notes}
                      </p>
                    )}
                  </div>
                </div>

                {/* Action Footer */}
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {canMutate && (
                      <>
                        <button
                          onClick={() => handleSyncDevice(d)}
                          disabled={isBusy || !isConnected}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-brand-cyan/90 hover:bg-cyan-400 px-2.5 py-1.5 text-[11px] font-bold text-slate-950 disabled:opacity-40"
                        >
                          <RefreshCw className={`h-3 w-3 ${isBusy ? "animate-spin" : ""}`} />
                          <span>Sync Now</span>
                        </button>

                        <button
                          onClick={() => handleToggleConnection(d)}
                          disabled={isBusy}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                        >
                          {isConnected ? "Disconnect" : "Connect"}
                        </button>

                        <button
                          onClick={() => handleOpenPermissions(d)}
                          disabled={isBusy}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <SlidersHorizontal className="h-3 w-3" />
                          <span>Permissions</span>
                        </button>
                      </>
                    )}

                    <button
                      onClick={() => handleOpenHistory(d)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <History className="h-3 w-3" />
                      <span>History</span>
                    </button>
                  </div>

                  {canMutate && (
                    <div>
                      {confirmRemoveId === d.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => handleConfirmRemove(d.id)}
                            disabled={isBusy}
                            className="rounded-lg bg-rose-600 hover:bg-rose-500 px-2.5 py-1.5 text-[11px] font-bold text-white"
                          >
                            Confirm Remove
                          </button>
                          <button
                            onClick={() => setConfirmRemoveId(null)}
                            className="rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-[11px] text-slate-600 dark:text-slate-300"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => setConfirmRemoveId(d.id)}
                          className="inline-flex items-center gap-1 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 px-2 py-1.5 text-[11px] font-semibold"
                          aria-label={`Remove ${d.display_name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Synchronized Device Readings Feed (Android Health Connect + BLE) */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/90 p-5 glass-card shadow-card">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Activity className="h-4 w-4 text-cyan-700 dark:text-brand-cyan" />
            Recent Device-Synchronized Telemetry
          </h3>
          <span className="text-[11px] text-slate-500">
            Showing {deviceReadings.length} device-sourced readings (Android Health Connect & BLE)
          </span>
        </div>

        {deviceReadings.length === 0 ? (
          <p className="text-xs text-slate-500 py-3">
            No wearable/device-sourced readings synchronized yet for {effectiveSubjectName}.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Metric</th>
                  <th className="py-2 pr-3">Reading</th>
                  <th className="py-2 pr-3">Origin App / Transport</th>
                  <th className="py-2 pr-3">Quality</th>
                  <th className="py-2">Measured At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {deviceReadings.slice(0, 10).map((r) => (
                  <tr key={r.id}>
                    <td className="py-2 pr-3 font-semibold text-slate-900 dark:text-white">
                      {METRIC_LABELS[r.metric] || r.metric}
                    </td>
                    <td className="py-2 pr-3 font-bold text-cyan-700 dark:text-brand-cyan">
                      {formatReadingValue(r)} {r.unit}
                    </td>
                    <td className="py-2 pr-3 text-slate-600 dark:text-slate-300">
                      {r.origin_app || "Device Sync"}
                    </td>
                    <td className="py-2 pr-3 text-slate-500">{r.quality || "device"}</td>
                    <td className="py-2 text-slate-600 dark:text-slate-400">
                      {formatDateTime(r.measured_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Device Modal */}
      {addModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-3xl max-h-[88vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101728] p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Add Compatible Wearable or Health Monitor
                </h3>
                <p className="text-xs text-slate-500">
                  Search verified brands or check compatibility before pairing.
                </p>
              </div>
              <button onClick={() => setAddModalOpen(false)}>
                <X className="h-5 w-5 text-slate-400 hover:text-slate-200" />
              </button>
            </div>

            {/* Search & Route Filter */}
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder="Search ICE, boAt, Noise, Fire-Boltt, Samsung, Amazfit, Xiaomi, Fitbit, Garmin, OMRON..."
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-white"
                />
              </div>
              <select
                value={routeFilter}
                onChange={(e) => setRouteFilter(e.target.value)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
              >
                <option value="all">All Integration Routes</option>
                <option value="health_connect">Android Health Connect</option>
                <option value="ble">Standard BLE SIG GATT</option>
                <option value="healthkit">Apple HealthKit</option>
                <option value="manufacturer_api">Manufacturer Cloud API</option>
              </select>
            </div>

            {/* Catalog List */}
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {filteredCatalog.map((item, idx) => (
                <div
                  key={`${item.brand}-${item.model}-${item.route}-${idx}`}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        {item.brand} — {item.model}
                      </span>
                      <span className="rounded-md bg-cyan-500/10 border border-cyan-500/30 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-700 dark:text-brand-cyan">
                        {ROUTE_LABELS[item.route] || item.route}
                      </span>
                      <span className="rounded-md bg-slate-200 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-700 dark:text-slate-300">
                        {item.support_level}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Supported: {item.supported_metrics.map((m) => METRIC_LABELS[m] || m).join(", ") || "None"}
                    </p>
                    {item.limitations && (
                      <p className="text-[10px] text-slate-500">{item.limitations}</p>
                    )}
                  </div>
                  <button
                    onClick={() => handleAddCatalogDevice(item)}
                    disabled={submittingConnect}
                    className="shrink-0 rounded-xl bg-brand-cyan px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
                  >
                    Add
                  </button>
                </div>
              ))}
            </div>

            {/* Custom Brand/Model Compatibility Check */}
            <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Register Other Model & Verify Compatibility
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={customBrand}
                  onChange={(e) => setCustomBrand(e.target.value)}
                  placeholder="Manufacturer / Brand (e.g. Polar, Garmin, ICE)"
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                />
                <input
                  type="text"
                  value={customModel}
                  onChange={(e) => setCustomModel(e.target.value)}
                  placeholder="Model Name (e.g. H10, ICE Smart, Venu 3)"
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                />
                <input
                  type="text"
                  value={customDisplayName}
                  onChange={(e) => setCustomDisplayName(e.target.value)}
                  placeholder="Display Label (optional)"
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                />
                <div className="flex gap-2">
                  <select
                    value={customRoute}
                    onChange={(e) => setCustomRoute(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-2 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="health_connect">Health Connect</option>
                    <option value="ble">Standard BLE GATT</option>
                    <option value="healthkit">Apple HealthKit</option>
                    <option value="manufacturer_api">Manufacturer API</option>
                  </select>
                  <select
                    value={customPlatform}
                    onChange={(e) => setCustomPlatform(e.target.value)}
                    className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-2 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="android">Android</option>
                    <option value="universal">BLE Universal</option>
                    <option value="ios">iOS</option>
                    <option value="cloud">Cloud</option>
                  </select>
                </div>
              </div>

              {compatCheck && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 text-xs space-y-1">
                  <div className="font-bold text-slate-900 dark:text-white">
                    Compatibility: {compatCheck.support_level.toUpperCase()} ({compatCheck.route})
                  </div>
                  <div className="text-slate-600 dark:text-slate-300">
                    Supported metrics:{" "}
                    {compatCheck.supported_metrics.length > 0
                      ? compatCheck.supported_metrics.join(", ")
                      : "None pre-verified (discover via BLE/Health Connect)"}
                  </div>
                  <div className="text-slate-500">{compatCheck.limitations}</div>
                </div>
              )}

              <div className="flex flex-wrap gap-2 justify-end">
                <button
                  onClick={handleCheckCompatibility}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Check Compatibility
                </button>
                <button
                  onClick={handleAddCustomDevice}
                  disabled={submittingConnect}
                  className="rounded-xl bg-brand-orange px-4 py-2 text-xs font-bold text-white hover:bg-orange-500 disabled:opacity-50"
                >
                  Connect Custom Device
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Sync History Modal */}
      {historyDevice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101728] p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Sync History — {historyDevice.display_name}
                </h3>
                <p className="text-xs text-slate-500">Last 20 synchronization batches</p>
              </div>
              <button onClick={() => setHistoryDevice(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>

            {historyLoading ? (
              <p className="text-xs text-slate-500 py-4">Loading sync runs...</p>
            ) : historyRuns.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">
                No synchronization runs recorded yet for this device.
              </p>
            ) : (
              <div className="overflow-x-auto max-h-80">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">Trigger</th>
                      <th className="py-2 pr-3">Started</th>
                      <th className="py-2 pr-3">Accepted</th>
                      <th className="py-2 pr-3">Duplicates</th>
                      <th className="py-2 pr-3">Rejected</th>
                      <th className="py-2">Status / Error</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {historyRuns.map((run) => (
                      <tr key={run.id}>
                        <td className="py-2 pr-3 font-semibold uppercase">{run.trigger}</td>
                        <td className="py-2 pr-3 text-slate-500">
                          {formatDateTime(run.started_at)}
                        </td>
                        <td className="py-2 pr-3 font-bold text-emerald-700 dark:text-emerald-400">
                          {run.accepted}
                        </td>
                        <td className="py-2 pr-3">{run.duplicates}</td>
                        <td className="py-2 pr-3 text-rose-600 dark:text-rose-400">
                          {run.rejected}
                        </td>
                        <td className="py-2 text-amber-700 dark:text-amber-300">
                          {run.error_code || "ok"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Permissions Editor Modal */}
      {permDevice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101728] p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Metric Permissions — {permDevice.display_name}
                </h3>
                <p className="text-xs text-slate-500">
                  Control which metrics are accepted during device sync batches.
                </p>
              </div>
              <button onClick={() => setPermDevice(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>

            <div className="space-y-2 max-h-72 overflow-y-auto">
              {ALL_METRICS.map((m) => {
                const isSupported = permDevice.supported_metrics.includes(m);
                return (
                  <label
                    key={m}
                    className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs ${
                      isSupported
                        ? "border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60"
                        : "border-slate-200/50 dark:border-slate-800/50 opacity-55"
                    }`}
                  >
                    <div>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {METRIC_LABELS[m] || m}
                      </span>
                      {!isSupported && (
                        <span className="ml-2 text-[10px] text-slate-500">
                          (Unsupported on device)
                        </span>
                      )}
                    </div>
                    <input
                      type="checkbox"
                      disabled={!isSupported}
                      checked={Boolean(permDraft[m])}
                      onChange={(e) =>
                        setPermDraft((prev) => ({ ...prev, [m]: e.target.checked }))
                      }
                      className="h-4 w-4 accent-cyan-500"
                    />
                  </label>
                );
              })}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setPermDevice(null)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                onClick={handleSavePermissions}
                disabled={busyDeviceId === permDevice.id}
                className="rounded-xl bg-brand-cyan px-4 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
              >
                Save Permissions
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
