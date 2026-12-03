import React, { useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  TextInput,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
} from "react-native";
import {
  Bluetooth,
  Activity,
  ShieldCheck,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Smartphone,
  WifiOff,
} from "lucide-react-native";
import {
  BleManagerService,
  ConnectedBleSession,
  DiscoveredBleDevice,
} from "../modules/ble/BleManagerService";
import { DecodedGattMeasurement } from "../modules/ble/gattParsers";
import {
  CANONICAL_HEALTH_METRICS,
  DeviceLifecycleState,
  HealthBridge,
  PermissionCheckResult,
  TelemetryRecord,
  normalizeBleMeasurements,
} from "../modules/health/HealthBridge";

const DEFAULT_API_URL = "http://localhost:8000/api/v1";

interface DevicesScreenProps {
  apiUrl?: string;
  authToken?: string;
  registeredDeviceId?: string;
}

export const DevicesScreen: React.FC<DevicesScreenProps> = ({
  apiUrl = DEFAULT_API_URL,
  authToken,
  registeredDeviceId,
}) => {
  const [serverUrl, setServerUrl] = useState(apiUrl);
  const [tokenInput, setTokenInput] = useState(authToken || "");
  const [hcAvailability, setHcAvailability] = useState<string>("CHECKING");
  const [permStatus, setPermStatus] = useState<PermissionCheckResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [discovered, setDiscovered] = useState<DiscoveredBleDevice[]>([]);
  const [activeBle, setActiveBle] = useState<ConnectedBleSession | null>(null);
  const [lifecycle, setLifecycle] = useState<DeviceLifecycleState>("disconnected");
  const [backendDeviceId, setBackendDeviceId] = useState<string | undefined>(
    registeredDeviceId
  );
  const [liveBleRecords, setLiveBleRecords] = useState<TelemetryRecord[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncSummary, setLastSyncSummary] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const refreshHealthConnectState = useCallback(async () => {
    try {
      const avail = await HealthBridge.checkAvailability();
      setHcAvailability(avail);
      if (avail === "AVAILABLE") {
        const status = await HealthBridge.getPermissionStatus([
          ...CANONICAL_HEALTH_METRICS,
        ]);
        setPermStatus(status);
        if (status.granted_count > 0 && lifecycle === "disconnected") {
          setLifecycle("authorized");
        }
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to inspect Health Connect status.");
    }
  }, [lifecycle]);

  useEffect(() => {
    refreshHealthConnectState();
  }, [refreshHealthConnectState]);

  const handleRequestMetricPermission = async (metric: string) => {
    setErrorMsg(null);
    try {
      const res = await HealthBridge.requestIndividualPermissions([metric]);
      setPermStatus((prev) => {
        const merged = { ...(prev?.metrics || {}), ...res.metrics };
        const grantedCount = Object.values(merged).filter((v) => v.granted).length;
        return {
          metrics: merged,
          granted_count: grantedCount,
          requested_count: Object.keys(merged).length,
        };
      });
    } catch (err: any) {
      setErrorMsg(err?.message || "Permission request failed.");
    }
  };

  const handleRequestAllHcPermissions = async () => {
    setErrorMsg(null);
    try {
      const res = await HealthBridge.requestIndividualPermissions([
        ...CANONICAL_HEALTH_METRICS,
      ]);
      setPermStatus(res);
      if (res.granted_count > 0) {
        setLifecycle("authorized");
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Health Connect permission request failed.");
    }
  };

  const handleScanBle = async () => {
    setErrorMsg(null);
    setDiscovered([]);
    setScanning(true);
    try {
      await BleManagerService.scanDevices(8000, (dev) => {
        setDiscovered((prev) => {
          const idx = prev.findIndex((p) => p.id === dev.id);
          if (idx >= 0) {
            const copy = [...prev];
            copy[idx] = dev;
            return copy;
          }
          return [...prev, dev];
        });
      });
    } catch (err: any) {
      setErrorMsg(err?.message || "BLE scan error.");
    } finally {
      setScanning(false);
    }
  };

  const handleConnectBle = async (dev: DiscoveredBleDevice) => {
    setErrorMsg(null);
    setLifecycle("paired");
    try {
      const session = await BleManagerService.connectAndDiscover(
        dev.id,
        (_disconnectedId, reason) => {
          setLifecycle("disconnected");
          setActiveBle((prev) =>
            prev ? { ...prev, lifecycle: "disconnected" } : null
          );
          if (reason) setErrorMsg(`BLE disconnected: ${reason}`);
        }
      );
      setActiveBle(session);
      setLifecycle("connected");

      if (tokenInput && session.supportedMetrics.length > 0) {
        const reg = await HealthBridge.registerDevice(
          serverUrl.trim(),
          {
            display_name: session.model
              ? `${session.manufacturer || ""} ${session.model}`.trim()
              : session.name,
            route: "ble",
            brand: session.manufacturer || "Standard BLE",
            model: session.model || "Generic BLE Health Monitor (GATT SIG)",
            ble_device_id: session.deviceId,
            ble_services: session.discoveredServiceUuids,
            permissions: session.supportedMetrics,
          },
          tokenInput.trim()
        );
        setBackendDeviceId(reg.id);
      }

      await BleManagerService.subscribeAndReadMeasurements(
        dev.id,
        (decoded: DecodedGattMeasurement[]) => {
          const normalized = normalizeBleMeasurements(
            decoded,
            session.manufacturer || session.name
          );
          setLiveBleRecords((prev) => [...normalized, ...prev].slice(0, 30));
        },
        (bleErr) => setErrorMsg(bleErr)
      );
    } catch (err: any) {
      setLifecycle("disconnected");
      setErrorMsg(err?.message || "Failed to connect BLE device.");
    }
  };

  const handleDisconnectBle = async () => {
    if (!activeBle) return;
    await BleManagerService.disconnectDevice(activeBle.deviceId);
    if (tokenInput && backendDeviceId) {
      try {
        await HealthBridge.disconnectDevice(serverUrl.trim(), backendDeviceId, tokenInput.trim());
      } catch {
        // best effort backend status update
      }
    }
    setActiveBle(null);
    setLifecycle("disconnected");
  };

  const handleSyncNow = async () => {
    setErrorMsg(null);
    setSyncing(true);
    try {
      const now = new Date();
      const start = new Date(now.getTime() - 24 * 3600000).toISOString();
      const end = now.toISOString();

      let recordsToUpload: TelemetryRecord[] = [...liveBleRecords];
      if (hcAvailability === "AVAILABLE") {
        const hc = await HealthBridge.fetchHealthConnectTelemetry(start, end);
        recordsToUpload = [...recordsToUpload, ...hc.records];
      }

      if (recordsToUpload.length === 0) {
        Alert.alert(
          "No New Measurements",
          "No real readings were returned from Health Connect or subscribed BLE characteristics."
        );
        return;
      }

      if (!tokenInput || !backendDeviceId) {
        setLastSyncSummary(
          `Collected ${recordsToUpload.length} real records locally (sign in & register device to upload).`
        );
        return;
      }

      const summary = await HealthBridge.syncWithBackend(
        serverUrl.trim(),
        backendDeviceId,
        recordsToUpload,
        tokenInput.trim(),
        "manual"
      );
      setLifecycle("synced");
      setLiveBleRecords([]);
      setLastSyncSummary(
        `Synced: ${summary.accepted} accepted, ${summary.duplicates} duplicates, ${summary.rejected.length} rejected, ${summary.alerts_triggered} alerts.`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || "Synchronization failed.");
    } finally {
      setSyncing(false);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.title}>WEARABLES & SENSORS</Text>
      <Text style={styles.subtitle}>
        Universal BLE SIG GATT & Android Health Connect Hub
      </Text>

      {/* Connection Lifecycle Strip */}
      <View style={styles.statusCard}>
        <Text style={styles.cardHeading}>CONNECTION & SYNC LIFECYCLE</Text>
        <Text style={styles.lifecycleText}>
          Current Stage: <Text style={styles.highlight}>{lifecycle.toUpperCase()}</Text>
        </Text>
        <Text style={styles.helperText}>
          Bluetooth pairing, Health Connect authorization, and successful cloud synchronization are tracked separately.
        </Text>
        {lastSyncSummary && <Text style={styles.successText}>{lastSyncSummary}</Text>}
        {errorMsg && <Text style={styles.errorText}>{errorMsg}</Text>}
      </View>

      {/* Backend Sync Target (for USB adb reverse or LAN testing) */}
      <View style={styles.card}>
        <Text style={styles.cardHeading}>BACKEND SYNC TARGET</Text>
        <TextInput
          style={styles.input}
          value={serverUrl}
          onChangeText={setServerUrl}
          placeholder="http://localhost:8000/api/v1 (or http://<LAN-IP>:8000/api/v1)"
          placeholderTextColor="#64748B"
          autoCapitalize="none"
        />
        <TextInput
          style={[styles.input, { marginTop: 8 }]}
          value={tokenInput}
          onChangeText={setTokenInput}
          placeholder="Bearer access token (optional until authenticated)"
          placeholderTextColor="#64748B"
          autoCapitalize="none"
          secureTextEntry
        />
      </View>

      {/* Health Connect Section */}
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <View style={styles.row}>
            <Activity color="#22D3EE" size={18} />
            <Text style={styles.cardTitle}>Android Health Connect</Text>
          </View>
          <Text style={styles.badge}>{hcAvailability}</Text>
        </View>
        <Text style={styles.helperText}>
          Reads shared records from ICE Smart, Samsung Health, NoiseFit, boAt Crest, Da Fit (Fire-Boltt), Zepp (Amazfit), Mi Fitness (Xiaomi), Fitbit, and Garmin Connect.
        </Text>

        <View style={styles.actionRow}>
          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={handleRequestAllHcPermissions}
          >
            <ShieldCheck color="#FFFFFF" size={16} />
            <Text style={styles.btnText}>Authorize Health Metrics</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.secondaryBtn}
            onPress={() => HealthBridge.openHealthConnectSettings()}
          >
            <Text style={styles.secondaryBtnText}>Settings</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.metricsGrid}>
          {CANONICAL_HEALTH_METRICS.map((m) => {
            const granted = permStatus?.metrics?.[m]?.granted ?? false;
            return (
              <TouchableOpacity
                key={m}
                style={[styles.metricChip, granted && styles.metricChipGranted]}
                onPress={() => handleRequestMetricPermission(m)}
              >
                {granted ? (
                  <CheckCircle2 color="#4ADE80" size={14} />
                ) : (
                  <XCircle color="#94A3B8" size={14} />
                )}
                <Text style={styles.metricChipText}>{m}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Direct BLE GATT Section */}
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <View style={styles.row}>
            <Bluetooth color="#FF7A1A" size={18} />
            <Text style={styles.cardTitle}>Bluetooth LE (SIG GATT)</Text>
          </View>
          <TouchableOpacity
            style={styles.scanBtn}
            onPress={handleScanBle}
            disabled={scanning}
          >
            {scanning ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.btnText}>Scan BLE</Text>
            )}
          </TouchableOpacity>
        </View>

        {activeBle && (
          <View style={styles.activeBleBox}>
            <View style={styles.rowBetween}>
              <Text style={styles.activeBleName}>
                {activeBle.manufacturer || "BLE"} {activeBle.model || activeBle.name}
              </Text>
              <TouchableOpacity onPress={handleDisconnectBle}>
                <Text style={styles.disconnectLink}>Disconnect</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.helperText}>
              Supported: {activeBle.supportedMetrics.join(", ") || "None discovered"}
            </Text>
            <Text style={styles.helperText}>
              Unsupported: {activeBle.unsupportedMetrics.join(", ")}
            </Text>
          </View>
        )}

        {discovered.length === 0 ? (
          <Text style={styles.emptyText}>
            Tap Scan BLE to discover standard GATT monitors (HR, SpO2, BP, Temp, Glucose).
          </Text>
        ) : (
          discovered.map((dev) => (
            <TouchableOpacity
              key={dev.id}
              style={styles.deviceRow}
              onPress={() => handleConnectBle(dev)}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.deviceName}>{dev.name}</Text>
                <Text style={styles.helperText}>{dev.compatibilityHint}</Text>
              </View>
              <Text style={styles.connectAction}>Connect</Text>
            </TouchableOpacity>
          ))
        )}
      </View>

      {/* Sync Now Trigger */}
      <TouchableOpacity
        style={styles.syncAllBtn}
        onPress={handleSyncNow}
        disabled={syncing}
      >
        {syncing ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <>
            <RefreshCw color="#FFFFFF" size={18} />
            <Text style={styles.syncAllText}>SYNC AUTHORIZED MEASUREMENTS</Text>
          </>
        )}
      </TouchableOpacity>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#0A0E19" },
  content: { padding: 16, paddingBottom: 32 },
  title: { color: "#FFFFFF", fontSize: 18, fontWeight: "800", letterSpacing: 0.6 },
  subtitle: { color: "#94A3B8", fontSize: 12, marginTop: 2, marginBottom: 14 },
  statusCard: {
    backgroundColor: "#101728",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#1E293B",
    padding: 14,
    marginBottom: 14,
  },
  card: {
    backgroundColor: "#101728",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#1E293B",
    padding: 14,
    marginBottom: 14,
  },
  cardHeading: { color: "#94A3B8", fontSize: 11, fontWeight: "700", marginBottom: 6 },
  cardTitle: { color: "#FFFFFF", fontSize: 15, fontWeight: "700", marginLeft: 8 },
  row: { flexDirection: "row", alignItems: "center" },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  lifecycleText: { color: "#E2E8F0", fontSize: 13, marginBottom: 4 },
  highlight: { color: "#22D3EE", fontWeight: "700" },
  helperText: { color: "#94A3B8", fontSize: 11, lineHeight: 16 },
  successText: { color: "#4ADE80", fontSize: 12, marginTop: 6 },
  errorText: { color: "#F87171", fontSize: 12, marginTop: 6 },
  badge: {
    color: "#22D3EE",
    fontSize: 11,
    fontWeight: "700",
    backgroundColor: "#0F172A",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  actionRow: { flexDirection: "row", gap: 8, marginTop: 10, marginBottom: 10 },
  primaryBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "#0284C7",
    paddingVertical: 10,
    borderRadius: 8,
  },
  secondaryBtn: {
    paddingHorizontal: 14,
    justifyContent: "center",
    backgroundColor: "#1E293B",
    borderRadius: 8,
  },
  secondaryBtnText: { color: "#E2E8F0", fontSize: 12, fontWeight: "600" },
  btnText: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" },
  metricsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  metricChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: "#0A0E19",
    borderWidth: 1,
    borderColor: "#1E293B",
  },
  metricChipGranted: { borderColor: "#22C55E80", backgroundColor: "#14532D30" },
  metricChipText: { color: "#E2E8F0", fontSize: 11 },
  scanBtn: {
    backgroundColor: "#FF7A1A",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  activeBleBox: {
    backgroundColor: "#0F172A",
    borderRadius: 8,
    padding: 10,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: "#FF7A1A50",
  },
  activeBleName: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
  disconnectLink: { color: "#F87171", fontSize: 12, fontWeight: "700" },
  deviceRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: "#1E293B",
  },
  deviceName: { color: "#FFFFFF", fontSize: 13, fontWeight: "600" },
  connectAction: { color: "#FF7A1A", fontSize: 12, fontWeight: "700", marginLeft: 8 },
  emptyText: { color: "#64748B", fontSize: 12, marginTop: 6 },
  syncAllBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#FF7A1A",
    paddingVertical: 14,
    borderRadius: 10,
    marginTop: 4,
  },
  syncAllText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
  input: {
    backgroundColor: "#0A0E19",
    borderWidth: 1,
    borderColor: "#1E293B",
    borderRadius: 8,
    color: "#FFFFFF",
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 12,
  },
});
