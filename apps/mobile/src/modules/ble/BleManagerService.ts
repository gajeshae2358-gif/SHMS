import { PermissionsAndroid, Platform } from "react-native";
import type { BleManager, Device, Subscription } from "react-native-ble-plx";
import {
  BLE_STANDARD_CHARACTERISTICS,
  BLE_STANDARD_SERVICES,
  DecodedGattMeasurement,
  decodeBase64ToBytes,
  decodeUtf8FromBase64,
  normalizeUuid16,
  parseGattCharacteristicPayload,
} from "./gattParsers";

export type BleConnectionLifecycle =
  | "discovered"
  | "connecting"
  | "connected"
  | "disconnected"
  | "error";

export interface DiscoveredBleDevice {
  id: string;
  name: string;
  rssi: number | null;
  advertisedServices: string[];
  supportedStandardMetrics: string[];
  isStandardGattHealthDevice: boolean;
  compatibilityHint: string;
}

export interface ConnectedBleSession {
  deviceId: string;
  name: string;
  manufacturer: string | null;
  model: string | null;
  batteryLevel: number | null;
  discoveredServiceUuids: string[];
  supportedMetrics: string[];
  unsupportedMetrics: string[];
  lifecycle: BleConnectionLifecycle;
}

const SERVICE_METRIC_MAP: Record<string, string> = {
  [BLE_STANDARD_SERVICES.HEART_RATE]: "heart_rate",
  [BLE_STANDARD_SERVICES.PULSE_OXIMETER]: "spo2",
  [BLE_STANDARD_SERVICES.BLOOD_PRESSURE]: "bp",
  [BLE_STANDARD_SERVICES.THERMOMETER]: "body_temp",
  [BLE_STANDARD_SERVICES.GLUCOSE]: "glucose",
};

const ALL_BLE_HEALTH_METRICS = ["heart_rate", "spo2", "bp", "body_temp", "glucose"];

const MONITORABLE_CHARS = new Set<string>([
  BLE_STANDARD_CHARACTERISTICS.HEART_RATE_MEASUREMENT,
  BLE_STANDARD_CHARACTERISTICS.PLX_SPOT_CHECK,
  BLE_STANDARD_CHARACTERISTICS.PLX_CONTINUOUS,
  BLE_STANDARD_CHARACTERISTICS.BLOOD_PRESSURE_MEASUREMENT,
  BLE_STANDARD_CHARACTERISTICS.TEMPERATURE_MEASUREMENT,
  BLE_STANDARD_CHARACTERISTICS.GLUCOSE_MEASUREMENT,
]);

class BleManagerServiceImpl {
  private manager: BleManager | null = null;
  private activeSubscriptions = new Map<string, Subscription[]>();
  private disconnectListeners = new Map<string, Subscription>();

  private getManager(): BleManager {
    if (!this.manager) {
      // Dynamic require keeps pure-JS test environments from failing on NativeModules
      const { BleManager: PlxManager } = require("react-native-ble-plx");
      this.manager = new PlxManager();
    }
    return this.manager!;
  }

  async ensureBluetoothPermissions(): Promise<{ granted: boolean; denied: string[] }> {
    if (Platform.OS !== "android") {
      return { granted: true, denied: [] };
    }

    const sdkVersion = typeof Platform.Version === "number" ? Platform.Version : 31;
    const needed: string[] = [];
    if (sdkVersion >= 31) {
      needed.push(
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT
      );
    } else {
      needed.push(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION);
    }

    const results = await PermissionsAndroid.requestMultiple(needed as any);
    const denied = needed.filter(
      (p) => (results as Record<string, string>)[p] !== PermissionsAndroid.RESULTS.GRANTED
    );
    return { granted: denied.length === 0, denied };
  }

  async checkAdapterState(): Promise<string> {
    const mgr = this.getManager();
    return await mgr.state();
  }

  async scanDevices(
    durationMs = 8000,
    onDeviceFound: (dev: DiscoveredBleDevice) => void
  ): Promise<DiscoveredBleDevice[]> {
    const perm = await this.ensureBluetoothPermissions();
    if (!perm.granted) {
      throw new Error(
        `Bluetooth permission denied (${perm.denied.join(", ")}). Enable Nearby Devices permission in Android Settings.`
      );
    }

    const mgr = this.getManager();
    const state = await mgr.state();
    if (state !== "PoweredOn") {
      throw new Error(`Bluetooth adapter state is '${state}'. Please turn on Bluetooth.`);
    }

    const seen = new Map<string, DiscoveredBleDevice>();

    return await new Promise((resolve, reject) => {
      let stopped = false;
      const stopScan = () => {
        if (stopped) return;
        stopped = true;
        try {
          mgr.stopDeviceScan();
        } catch {
          // ignore teardown errors
        }
        resolve(Array.from(seen.values()));
      };

      const timer = setTimeout(stopScan, durationMs);

      mgr.startDeviceScan(null, { allowDuplicates: false }, (error, device) => {
        if (error) {
          clearTimeout(timer);
          stopped = true;
          try {
            mgr.stopDeviceScan();
          } catch {
            // ignore
          }
          reject(new Error(error.message || "BLE scan failed"));
          return;
        }
        if (!device) return;

        const advertised = (device.serviceUUIDs || []).map(normalizeUuid16);
        const supportedMetrics = advertised
          .map((uuid) => SERVICE_METRIC_MAP[uuid])
          .filter(Boolean);
        const isStandard = supportedMetrics.length > 0;
        const displayName = device.name || device.localName || `BLE Device (${device.id.slice(-5)})`;

        const discovered: DiscoveredBleDevice = {
          id: device.id,
          name: displayName,
          rssi: device.rssi ?? null,
          advertisedServices: advertised,
          supportedStandardMetrics: Array.from(new Set(supportedMetrics)),
          isStandardGattHealthDevice: isStandard,
          compatibilityHint: isStandard
            ? `Exposes standard SIG GATT profiles (${Array.from(new Set(supportedMetrics)).join(", ")})`
            : "No standard health GATT UUID advertised; consumer watches usually sync via Health Connect.",
        };

        seen.set(device.id, discovered);
        onDeviceFound(discovered);
      });
    });
  }

  stopScan(): void {
    try {
      this.manager?.stopDeviceScan();
    } catch {
      // ignore
    }
  }

  async connectAndDiscover(
    deviceId: string,
    onUnexpectedDisconnect?: (deviceId: string, reason?: string) => void
  ): Promise<ConnectedBleSession> {
    const perm = await this.ensureBluetoothPermissions();
    if (!perm.granted) {
      throw new Error(`Missing Bluetooth permissions: ${perm.denied.join(", ")}`);
    }

    const mgr = this.getManager();
    const connected: Device = await mgr.connectToDevice(deviceId, { timeout: 12000 });
    const discovered = await connected.discoverAllServicesAndCharacteristics();

    const services = await discovered.services();
    const discoveredServiceUuids: string[] = [];
    const supportedMetrics: string[] = [];

    let manufacturer: string | null = null;
    let model: string | null = null;
    let batteryLevel: number | null = null;

    for (const svc of services) {
      const svcUuid16 = normalizeUuid16(svc.uuid);
      discoveredServiceUuids.push(svcUuid16);
      const mappedMetric = SERVICE_METRIC_MAP[svcUuid16];
      if (mappedMetric && !supportedMetrics.includes(mappedMetric)) {
        supportedMetrics.push(mappedMetric);
      }

      if (svcUuid16 === BLE_STANDARD_SERVICES.DEVICE_INFO) {
        const chars = await svc.characteristics();
        for (const ch of chars) {
          const chUuid16 = normalizeUuid16(ch.uuid);
          if (ch.isReadable && chUuid16 === BLE_STANDARD_CHARACTERISTICS.MANUFACTURER_NAME) {
            try {
              const read = await ch.read();
              if (read.value) manufacturer = decodeUtf8FromBase64(read.value);
            } catch {
              // optional read
            }
          } else if (ch.isReadable && chUuid16 === BLE_STANDARD_CHARACTERISTICS.MODEL_NUMBER) {
            try {
              const read = await ch.read();
              if (read.value) model = decodeUtf8FromBase64(read.value);
            } catch {
              // optional read
            }
          }
        }
      } else if (svcUuid16 === BLE_STANDARD_SERVICES.BATTERY) {
        const chars = await svc.characteristics();
        for (const ch of chars) {
          if (ch.isReadable && normalizeUuid16(ch.uuid) === BLE_STANDARD_CHARACTERISTICS.BATTERY_LEVEL) {
            try {
              const read = await ch.read();
              if (read.value) {
                const bytes = decodeBase64ToBytes(read.value);
                if (bytes.length > 0) batteryLevel = bytes[0];
              }
            } catch {
              // optional read
            }
          }
        }
      }
    }

    this.disconnectListeners.get(deviceId)?.remove();
    if (onUnexpectedDisconnect) {
      const sub = mgr.onDeviceDisconnected(deviceId, (err, dev) => {
        this.clearDeviceSubscriptions(deviceId);
        onUnexpectedDisconnect(dev?.id || deviceId, err?.message);
      });
      this.disconnectListeners.set(deviceId, sub);
    }

    const unsupportedMetrics = ALL_BLE_HEALTH_METRICS.filter(
      (m) => !supportedMetrics.includes(m)
    );

    return {
      deviceId: discovered.id,
      name: discovered.name || discovered.localName || "BLE Health Monitor",
      manufacturer,
      model,
      batteryLevel,
      discoveredServiceUuids: Array.from(new Set(discoveredServiceUuids)),
      supportedMetrics,
      unsupportedMetrics,
      lifecycle: "connected",
    };
  }

  async subscribeAndReadMeasurements(
    deviceId: string,
    onMeasurement: (readings: DecodedGattMeasurement[]) => void,
    onError?: (err: string) => void
  ): Promise<number> {
    const mgr = this.getManager();
    const isConn = await mgr.isDeviceConnected(deviceId);
    if (!isConn) {
      throw new Error("BLE device is not connected.");
    }

    this.clearDeviceSubscriptions(deviceId);
    const services = await mgr.servicesForDevice(deviceId);
    const subs: Subscription[] = [];
    let attachedCount = 0;

    for (const svc of services) {
      const svc16 = normalizeUuid16(svc.uuid);
      if (!SERVICE_METRIC_MAP[svc16]) continue;

      const chars = await svc.characteristics();
      for (const ch of chars) {
        const ch16 = normalizeUuid16(ch.uuid);
        if (!MONITORABLE_CHARS.has(ch16)) continue;

        if (ch.isReadable) {
          try {
            const val = await ch.read();
            if (val.value) {
              const decoded = parseGattCharacteristicPayload(ch.uuid, val.value, deviceId);
              if (decoded.length > 0) onMeasurement(decoded);
            }
          } catch {
            // characteristic may only support notify/indicate
          }
        }

        if (ch.isNotifiable || ch.isIndicatable) {
          const sub = ch.monitor((error, updated) => {
            if (error) {
              onError?.(error.message || "BLE characteristic monitor error");
              return;
            }
            if (updated?.value) {
              const decoded = parseGattCharacteristicPayload(
                updated.uuid,
                updated.value,
                deviceId
              );
              if (decoded.length > 0) onMeasurement(decoded);
            }
          });
          subs.push(sub);
          attachedCount++;
        }
      }
    }

    this.activeSubscriptions.set(deviceId, subs);
    return attachedCount;
  }

  async reconnectWithBackoff(
    deviceId: string,
    maxAttempts = 3,
    onUnexpectedDisconnect?: (deviceId: string, reason?: string) => void
  ): Promise<ConnectedBleSession> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await this.connectAndDiscover(deviceId, onUnexpectedDisconnect);
      } catch (err) {
        lastError = err;
        await new Promise((r) => setTimeout(r, attempt * 1000));
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new Error("Failed to reconnect to BLE device after retries.");
  }

  private clearDeviceSubscriptions(deviceId: string): void {
    const subs = this.activeSubscriptions.get(deviceId) || [];
    for (const sub of subs) {
      try {
        sub.remove();
      } catch {
        // ignore
      }
    }
    this.activeSubscriptions.delete(deviceId);
  }

  async disconnectDevice(deviceId: string): Promise<void> {
    this.clearDeviceSubscriptions(deviceId);
    this.disconnectListeners.get(deviceId)?.remove();
    this.disconnectListeners.delete(deviceId);
    try {
      const mgr = this.getManager();
      if (await mgr.isDeviceConnected(deviceId)) {
        await mgr.cancelDeviceConnection(deviceId);
      }
    } catch {
      // ignore if already disconnected
    }
  }
}

export const BleManagerService = new BleManagerServiceImpl();
