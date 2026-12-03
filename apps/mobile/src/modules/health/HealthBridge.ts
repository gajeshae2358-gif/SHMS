import { NativeModules, Platform } from "react-native";
import {
  TelemetryRecord,
  normalizeBleMeasurements,
  normalizeTelemetryBatchPayload,
} from "./normalizers";

export type { TelemetryRecord };
export { normalizeBleMeasurements, normalizeTelemetryBatchPayload };

export interface PermissionCheckResult {
  metrics: Record<string, { granted: boolean; permission: string }>;
  granted_count: number;
  requested_count: number;
}

export interface HealthConnectReadResult {
  records: TelemetryRecord[];
  permission_denied_metrics: string[];
}

export interface SyncBatchSummary {
  sync_run_id: string;
  accepted: number;
  duplicates: number;
  rejected: Array<{ index: number; metric: string; reason: string; message?: string }>;
  alerts_triggered: number;
  idempotent_replay?: boolean;
}

export type DeviceLifecycleState =
  | "paired"
  | "connected"
  | "authorized"
  | "synced"
  | "disconnected";

const { SHMSHealthConnect, SHMSHealthKitManager } = NativeModules;

export const CANONICAL_HEALTH_METRICS = [
  "heart_rate",
  "spo2",
  "bp",
  "steps",
  "sleep",
  "body_temp",
  "glucose",
  "respiratory_rate",
] as const;

export class HealthBridge {
  static async checkAvailability(): Promise<
    "AVAILABLE" | "UPDATE_REQUIRED" | "NOT_AVAILABLE" | "NO_NATIVE_MODULE"
  > {
    if (Platform.OS === "android") {
      if (SHMSHealthConnect) {
        return await SHMSHealthConnect.checkAvailability();
      }
      return "NO_NATIVE_MODULE";
    } else if (Platform.OS === "ios") {
      if (SHMSHealthKitManager) {
        const available = await SHMSHealthKitManager.isAvailable();
        return available ? "AVAILABLE" : "NOT_AVAILABLE";
      }
      return "NO_NATIVE_MODULE";
    }
    return "NOT_AVAILABLE";
  }

  static async getPermissionStatus(
    metrics: string[] = [...CANONICAL_HEALTH_METRICS]
  ): Promise<PermissionCheckResult> {
    if (Platform.OS === "android" && SHMSHealthConnect) {
      return await SHMSHealthConnect.getPermissionStatus(metrics);
    }
    const empty: Record<string, { granted: boolean; permission: string }> = {};
    for (const m of metrics) {
      empty[m] = { granted: false, permission: "" };
    }
    return { metrics: empty, granted_count: 0, requested_count: metrics.length };
  }

  static async requestIndividualPermissions(
    metrics: string[] = [...CANONICAL_HEALTH_METRICS]
  ): Promise<PermissionCheckResult> {
    if (Platform.OS === "android" && SHMSHealthConnect) {
      return await SHMSHealthConnect.requestIndividualPermissions(metrics);
    }
    if (Platform.OS === "ios" && SHMSHealthKitManager) {
      const ok = await SHMSHealthKitManager.requestPermissions();
      const map: Record<string, { granted: boolean; permission: string }> = {};
      for (const m of metrics) {
        map[m] = { granted: Boolean(ok), permission: "HealthKit" };
      }
      return {
        metrics: map,
        granted_count: ok ? metrics.length : 0,
        requested_count: metrics.length,
      };
    }
    throw new Error(
      "Native Health Connect bridge requires an Expo Development Build on Android."
    );
  }

  static async openHealthConnectSettings(): Promise<boolean> {
    if (Platform.OS === "android" && SHMSHealthConnect) {
      return await SHMSHealthConnect.openHealthConnectSettings();
    }
    return false;
  }

  static async fetchHealthConnectTelemetry(
    startTimeIso: string,
    endTimeIso: string,
    metrics?: string[]
  ): Promise<HealthConnectReadResult> {
    if (Platform.OS === "android" && SHMSHealthConnect) {
      const res = await SHMSHealthConnect.readRecentTelemetry(
        startTimeIso,
        endTimeIso,
        metrics && metrics.length > 0 ? metrics : null
      );
      return {
        records: res?.records || [],
        permission_denied_metrics: res?.permission_denied_metrics || [],
      };
    }

    if (Platform.OS === "ios" && SHMSHealthKitManager) {
      const hrSamples = await SHMSHealthKitManager.queryHeartRateSamples(
        startTimeIso,
        endTimeIso
      );
      return {
        records: hrSamples || [],
        permission_denied_metrics: [],
      };
    }

    // Never return fabricated readings when native Health Connect is absent
    throw new Error(
      "Health Connect native module unavailable (Expo Go does not load custom Kotlin modules; use Expo Dev Build)."
    );
  }

  /**
   * Explicitly labeled development-only mock payload helper.
   * Must NEVER be called silently in production sync paths.
   */
  static getExplicitDevMockTelemetry(): TelemetryRecord[] {
    if (typeof __DEV__ !== "undefined" && !__DEV__) {
      throw new Error("Mock telemetry is disabled outside development builds.");
    }
    const now = new Date();
    return [
      {
        metric: "heart_rate",
        value: 74,
        unit: "bpm",
        measured_at: new Date(now.getTime() - 5 * 60000).toISOString(),
        source_record_id: `dev-mock-hr-${now.getTime()}`,
        origin_app: "com.shms.dev.mock",
        quality: "dev_mock_explicit",
      },
    ];
  }

  static async fetchCatalog(apiUrl: string, authToken?: string) {
    const res = await fetch(`${apiUrl}/devices/catalog`, {
      headers: {
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch device catalog (${res.status})`);
    }
    return await res.json();
  }

  static async registerDevice(
    apiUrl: string,
    payload: {
      display_name: string;
      route: "ble" | "health_connect" | "healthkit" | "manufacturer_api";
      brand?: string;
      model?: string;
      ble_device_id?: string;
      ble_services?: string[];
      companion_app?: string;
      permissions?: string[];
    },
    authToken: string
  ) {
    const res = await fetch(`${apiUrl}/devices/connect`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ ...payload, platform: Platform.OS }),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json?.error?.message || "Failed to register device.");
    }
    return json.data;
  }

  static async disconnectDevice(apiUrl: string, deviceId: string, authToken: string) {
    const res = await fetch(`${apiUrl}/devices/${deviceId}/disconnect`, {
      method: "POST",
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json?.error?.message || "Disconnect failed.");
    return json.data;
  }

  static async updateDevicePermissions(
    apiUrl: string,
    deviceId: string,
    permissions: Array<{ metric_code: string; granted: boolean }>,
    authToken: string
  ) {
    const res = await fetch(`${apiUrl}/devices/${deviceId}/permissions`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ permissions }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json?.error?.message || "Permission update failed.");
    return json.data;
  }

  static async syncWithBackend(
    apiUrl: string,
    deviceId: string,
    records: TelemetryRecord[],
    authToken: string,
    trigger: "auto" | "manual" | "background" | "import" = "manual",
    idempotencyKey?: string
  ): Promise<SyncBatchSummary> {
    const body = normalizeTelemetryBatchPayload(
      deviceId,
      records,
      trigger,
      idempotencyKey
    );

    const res = await fetch(`${apiUrl}/devices/sync/batches`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${authToken}`,
        "Idempotency-Key": body.idempotency_key,
      },
      body: JSON.stringify(body),
    });

    const json = await res.json();
    if (!res.ok) {
      throw new Error(json?.error?.message || `Sync batch failed (${res.status})`);
    }
    return json.data;
  }
}
