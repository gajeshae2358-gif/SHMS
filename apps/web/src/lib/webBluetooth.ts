"use client";

/**
 * Standard Bluetooth SIG GATT Web Bluetooth Helper
 *
 * Strictly scoped to standard Bluetooth SIG health profiles on supported Chromium
 * browsers (Chrome / Edge / Opera over HTTPS or localhost). Consumer watches using
 * proprietary encrypted protocols cannot connect directly via Web Bluetooth and must
 * sync via Android Health Connect in the mobile app.
 */

interface WebBleCharacteristic {
  uuid: string;
  properties: {
    read: boolean;
    notify: boolean;
    indicate: boolean;
  };
  readValue(): Promise<DataView>;
  startNotifications(): Promise<WebBleCharacteristic>;
  addEventListener(type: string, listener: (event: any) => void): void;
}

interface WebBleService {
  uuid: string;
  getCharacteristics(): Promise<WebBleCharacteristic[]>;
}

interface WebBleGattServer {
  connected: boolean;
  connect(): Promise<WebBleGattServer>;
  disconnect(): void;
  getPrimaryServices(): Promise<WebBleService[]>;
}

interface WebBleDevice {
  id: string;
  name?: string;
  gatt?: WebBleGattServer;
  addEventListener(type: string, listener: () => void): void;
}

export interface WebBluetoothSupport {
  supported: boolean;
  reason?: string;
  browserNote: string;
}

export interface WebBleMeasurement {
  metric: "heart_rate" | "spo2" | "bp" | "body_temp" | "glucose";
  value: number | { systolic: number; diastolic: number };
  unit: string;
  measured_at: string;
  tz_offset_min: number;
  source_record_id: string;
  origin_app: string;
  quality: string;
}

export interface WebBleConnectedSession {
  bleDeviceId: string;
  name: string;
  manufacturer: string | null;
  model: string | null;
  discoveredServices: string[];
  supportedMetrics: string[];
  disconnect: () => void;
}

const SIG_SERVICE_TO_METRIC: Record<string, string> = {
  "180d": "heart_rate",
  "1822": "spo2",
  "1810": "bp",
  "1809": "body_temp",
  "1808": "glucose",
};

function normalizeUuid16(uuid: string): string {
  const cleaned = uuid.trim().toLowerCase().replace(/^0x/, "");
  const m = cleaned.match(/^0000([0-9a-f]{4})-0000-1000-8000-00805f9b34fb$/);
  return m ? m[1] : cleaned;
}

function decodeSFloat16(view: DataView, offset: number): number {
  const raw = view.getUint16(offset, true);
  let mantissa = raw & 0x0fff;
  if (mantissa & 0x0800) mantissa -= 0x1000;
  let exponent = (raw >> 12) & 0x0f;
  if (exponent & 0x08) exponent -= 0x10;
  if (mantissa >= 0x07fe || mantissa <= -0x07fe) return NaN;
  return Number((mantissa * Math.pow(10, exponent)).toPrecision(12));
}

function decodeFloat32(view: DataView, offset: number): number {
  const b0 = view.getUint8(offset);
  const b1 = view.getUint8(offset + 1);
  const b2 = view.getUint8(offset + 2);
  let mantissa = b0 | (b1 << 8) | (b2 << 16);
  if (mantissa & 0x800000) mantissa -= 0x1000000;
  let exponent = view.getUint8(offset + 3);
  if (exponent & 0x80) exponent -= 0x100;
  if (mantissa >= 0x7ffffe || mantissa <= -0x7ffffe) return NaN;
  return Number((mantissa * Math.pow(10, exponent)).toPrecision(12));
}

function parseBleDateTime(view: DataView, offset: number): string | null {
  if (view.byteLength < offset + 7) return null;
  const year = view.getUint16(offset, true);
  const month = view.getUint8(offset + 2);
  const day = view.getUint8(offset + 3);
  const hour = view.getUint8(offset + 4);
  const min = view.getUint8(offset + 5);
  const sec = view.getUint8(offset + 6);
  if (year < 2000 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day, hour, min, sec));
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
}

export function decodeWebBleCharacteristic(
  characteristicUuid: string,
  view: DataView,
  deviceId: string,
  originLabel: string
): WebBleMeasurement[] {
  const ch16 = normalizeUuid16(characteristicUuid);
  const nowIso = new Date().toISOString();
  const tzMin = -new Date().getTimezoneOffset();

  if (ch16 === "2a37" && view.byteLength >= 2) {
    const flags = view.getUint8(0);
    const bpm =
      (flags & 0x01) !== 0 && view.byteLength >= 3
        ? view.getUint16(1, true)
        : view.getUint8(1);
    if (!Number.isFinite(bpm) || bpm <= 0) return [];
    return [
      {
        metric: "heart_rate",
        value: bpm,
        unit: "bpm",
        measured_at: nowIso,
        tz_offset_min: tzMin,
        source_record_id: `webble-hr-${deviceId}-${nowIso}`,
        origin_app: originLabel,
        quality: "web_ble_0x2a37",
      },
    ];
  }

  if (ch16 === "2a35" && view.byteLength >= 7) {
    const flags = view.getUint8(0);
    const isKpa = (flags & 0x01) !== 0;
    const hasTs = (flags & 0x02) !== 0;
    const hasPulse = (flags & 0x04) !== 0;
    let sys = decodeSFloat16(view, 1);
    let dia = decodeSFloat16(view, 3);
    if (!Number.isFinite(sys) || !Number.isFinite(dia)) return [];
    sys = Math.round(isKpa ? sys * 7.50062 : sys);
    dia = Math.round(isKpa ? dia * 7.50062 : dia);
    let offset = 7;
    let measuredAt = nowIso;
    if (hasTs && view.byteLength >= offset + 7) {
      measuredAt = parseBleDateTime(view, offset) || nowIso;
      offset += 7;
    }
    const out: WebBleMeasurement[] = [
      {
        metric: "bp",
        value: { systolic: sys, diastolic: dia },
        unit: "mmHg",
        measured_at: measuredAt,
        tz_offset_min: tzMin,
        source_record_id: `webble-bp-${deviceId}-${measuredAt}`,
        origin_app: originLabel,
        quality: "web_ble_0x2a35",
      },
    ];
    if (hasPulse && view.byteLength >= offset + 2) {
      const pulse = decodeSFloat16(view, offset);
      if (Number.isFinite(pulse) && pulse > 0) {
        out.push({
          metric: "heart_rate",
          value: Math.round(pulse),
          unit: "bpm",
          measured_at: measuredAt,
          tz_offset_min: tzMin,
          source_record_id: `webble-bphr-${deviceId}-${measuredAt}`,
          origin_app: originLabel,
          quality: "web_ble_0x2a35",
        });
      }
    }
    return out;
  }

  if ((ch16 === "2a5e" || ch16 === "2a5f") && view.byteLength >= 5) {
    const spo2 = decodeSFloat16(view, 1);
    const pulse = decodeSFloat16(view, 3);
    const out: WebBleMeasurement[] = [];
    if (Number.isFinite(spo2) && spo2 > 0 && spo2 <= 100) {
      out.push({
        metric: "spo2",
        value: Math.round(spo2 * 10) / 10,
        unit: "percent",
        measured_at: nowIso,
        tz_offset_min: tzMin,
        source_record_id: `webble-spo2-${deviceId}-${nowIso}`,
        origin_app: originLabel,
        quality: `web_ble_0x${ch16}`,
      });
    }
    if (Number.isFinite(pulse) && pulse > 20 && pulse < 260) {
      out.push({
        metric: "heart_rate",
        value: Math.round(pulse),
        unit: "bpm",
        measured_at: nowIso,
        tz_offset_min: tzMin,
        source_record_id: `webble-plxhr-${deviceId}-${nowIso}`,
        origin_app: originLabel,
        quality: `web_ble_0x${ch16}`,
      });
    }
    return out;
  }

  if (ch16 === "2a1c" && view.byteLength >= 5) {
    const flags = view.getUint8(0);
    let temp = decodeFloat32(view, 1);
    if (!Number.isFinite(temp)) return [];
    if ((flags & 0x01) !== 0) temp = (temp - 32) * (5 / 9);
    const measuredAt =
      (flags & 0x02) !== 0 && view.byteLength >= 12
        ? parseBleDateTime(view, 5) || nowIso
        : nowIso;
    return [
      {
        metric: "body_temp",
        value: Math.round(temp * 100) / 100,
        unit: "celsius",
        measured_at: measuredAt,
        tz_offset_min: tzMin,
        source_record_id: `webble-temp-${deviceId}-${measuredAt}`,
        origin_app: originLabel,
        quality: "web_ble_0x2a1c",
      },
    ];
  }

  if (ch16 === "2a18" && view.byteLength >= 10) {
    const flags = view.getUint8(0);
    const hasOffset = (flags & 0x01) !== 0;
    const hasConc = (flags & 0x02) !== 0;
    const isMol = (flags & 0x04) !== 0;
    let measuredAt = parseBleDateTime(view, 3) || nowIso;
    let off = 10;
    if (hasOffset && view.byteLength >= off + 2) {
      const deltaMin = view.getInt16(off, true);
      const baseMs = Date.parse(measuredAt);
      if (!Number.isNaN(baseMs)) measuredAt = new Date(baseMs + deltaMin * 60000).toISOString();
      off += 2;
    }
    if (!hasConc || view.byteLength < off + 2) return [];
    const conc = decodeSFloat16(view, off);
    if (!Number.isFinite(conc) || conc < 0) return [];
    return [
      {
        metric: "glucose",
        value: isMol ? Math.round(conc * 18015.59) : Math.round(conc * 100000),
        unit: "mg_dl",
        measured_at: measuredAt,
        tz_offset_min: tzMin,
        source_record_id: `webble-glu-${deviceId}-${measuredAt}`,
        origin_app: originLabel,
        quality: "web_ble_0x2a18",
      },
    ];
  }

  return [];
}

export function checkWebBluetoothSupport(): WebBluetoothSupport {
  if (typeof window === "undefined") {
    return {
      supported: false,
      reason: "Server environment",
      browserNote: "Web Bluetooth runs only inside a supported browser session.",
    };
  }
  if (!window.isSecureContext) {
    return {
      supported: false,
      reason: "Requires HTTPS or localhost secure context.",
      browserNote:
        "Web Bluetooth is disabled on insecure HTTP origins. Open over HTTPS or localhost, or sync watches via the Android mobile app.",
    };
  }
  const nav = navigator as Navigator & { bluetooth?: any };
  if (!nav.bluetooth || typeof nav.bluetooth.requestDevice !== "function") {
    return {
      supported: false,
      reason: "Browser does not support Web Bluetooth API.",
      browserNote:
        "Direct browser BLE scanning requires Desktop Chrome, Edge, or Opera. Firefox and Safari/iOS browsers do not support Web Bluetooth; use the SHMS Android app to sync companion watches.",
    };
  }
  return {
    supported: true,
    browserNote:
      "Desktop Web Bluetooth is available strictly for open Bluetooth SIG GATT monitors (HR 0x180D, BP 0x1810, SpO2 0x1822, Temp 0x1809, Glucose 0x1808). Proprietary smartwatches require Android Health Connect sync.",
  };
}

export async function scanAndConnectStandardWebBle(
  onMeasurement: (items: WebBleMeasurement[]) => void,
  onDisconnect: () => void
): Promise<WebBleConnectedSession> {
  const check = checkWebBluetoothSupport();
  if (!check.supported) {
    throw new Error(check.reason || check.browserNote);
  }

  const nav = navigator as Navigator & { bluetooth: any };
  const bleDevice: WebBleDevice = await nav.bluetooth.requestDevice({
    filters: [
      { services: ["heart_rate"] },
      { services: ["blood_pressure"] },
      { services: ["pulse_oximeter"] },
      { services: ["health_thermometer"] },
      { services: ["glucose"] },
    ],
    optionalServices: [
      "device_information",
      "battery_service",
      "heart_rate",
      "blood_pressure",
      "pulse_oximeter",
      "health_thermometer",
      "glucose",
    ],
  });

  if (!bleDevice.gatt) {
    throw new Error("Selected Bluetooth device does not expose a GATT server.");
  }

  bleDevice.addEventListener("gattserverdisconnected", onDisconnect);
  const server = await bleDevice.gatt.connect();
  const services = await server.getPrimaryServices();

  const discoveredServices: string[] = [];
  const supportedMetrics: string[] = [];
  let manufacturer: string | null = null;
  let model: string | null = null;

  for (const svc of services) {
    const svc16 = normalizeUuid16(svc.uuid);
    discoveredServices.push(svc16);
    const metric = SIG_SERVICE_TO_METRIC[svc16];
    if (metric && !supportedMetrics.includes(metric)) {
      supportedMetrics.push(metric);
    }

    if (svc16 === "180a") {
      try {
        const chars = await svc.getCharacteristics();
        for (const ch of chars) {
          const ch16 = normalizeUuid16(ch.uuid);
          if (ch.properties.read && (ch16 === "2a29" || ch16 === "2a24")) {
            const val = await ch.readValue();
            const text = new TextDecoder("utf-8").decode(val.buffer).replace(/\0+$/, "").trim();
            if (ch16 === "2a29") manufacturer = text;
            if (ch16 === "2a24") model = text;
          }
        }
      } catch {
        // optional metadata
      }
    }
  }

  const originLabel = `${manufacturer || "WebBLE"} ${model || bleDevice.name || ""}`.trim();
  const targetChars = new Set(["2a37", "2a35", "2a5e", "2a5f", "2a1c", "2a18"]);

  for (const svc of services) {
    const svc16 = normalizeUuid16(svc.uuid);
    if (!SIG_SERVICE_TO_METRIC[svc16]) continue;
    try {
      const chars = await svc.getCharacteristics();
      for (const ch of chars) {
        const ch16 = normalizeUuid16(ch.uuid);
        if (!targetChars.has(ch16)) continue;
        if (ch.properties.read) {
          try {
            const view = await ch.readValue();
            const decoded = decodeWebBleCharacteristic(ch.uuid, view, bleDevice.id, originLabel);
            if (decoded.length > 0) onMeasurement(decoded);
          } catch {
            // characteristic may require notify
          }
        }
        if (ch.properties.notify || ch.properties.indicate) {
          ch.addEventListener("characteristicvaluechanged", (ev: any) => {
            const view: DataView | undefined = ev?.target?.value;
            if (!view) return;
            const decoded = decodeWebBleCharacteristic(ch.uuid, view, bleDevice.id, originLabel);
            if (decoded.length > 0) onMeasurement(decoded);
          });
          await ch.startNotifications();
        }
      }
    } catch {
      // ignore unreadable characteristics
    }
  }

  return {
    bleDeviceId: bleDevice.id,
    name: bleDevice.name || "Standard BLE Monitor",
    manufacturer,
    model,
    discoveredServices: Array.from(new Set(discoveredServices)),
    supportedMetrics,
    disconnect: () => {
      try {
        if (bleDevice.gatt?.connected) bleDevice.gatt.disconnect();
      } catch {
        // ignore
      }
    },
  };
}
