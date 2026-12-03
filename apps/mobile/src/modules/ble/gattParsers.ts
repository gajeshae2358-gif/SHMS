/**
 * Standard Bluetooth SIG GATT Characteristic Payload Decoders
 *
 * Implements binary decoders strictly for open Bluetooth SIG health profiles:
 * - 0x180D / 0x2A37: Heart Rate Measurement
 * - 0x1810 / 0x2A35: Blood Pressure Measurement (IEEE-11073 SFLOAT)
 * - 0x1822 / 0x2A5E & 0x2A5F: Pulse Oximeter Spot-Check & Continuous Measurement
 * - 0x1809 / 0x2A1C: Health Thermometer Temperature Measurement (IEEE-11073 FLOAT)
 * - 0x1808 / 0x2A18: Glucose Measurement (IEEE-11073 SFLOAT)
 * - 0x180A / 0x2A29, 0x2A24: Device Information (Manufacturer, Model)
 * - 0x180F / 0x2A19: Battery Level
 */

export interface DecodedGattMeasurement {
  metric: "heart_rate" | "spo2" | "bp" | "body_temp" | "glucose";
  value: number | { systolic: number; diastolic: number };
  unit: string;
  measured_at: string;
  source_record_id: string;
  quality: string;
}

export const BLE_STANDARD_SERVICES = {
  HEART_RATE: "180d",
  PULSE_OXIMETER: "1822",
  BLOOD_PRESSURE: "1810",
  THERMOMETER: "1809",
  GLUCOSE: "1808",
  DEVICE_INFO: "180a",
  BATTERY: "180f",
} as const;

export const BLE_STANDARD_CHARACTERISTICS = {
  HEART_RATE_MEASUREMENT: "2a37",
  PLX_SPOT_CHECK: "2a5e",
  PLX_CONTINUOUS: "2a5f",
  BLOOD_PRESSURE_MEASUREMENT: "2a35",
  TEMPERATURE_MEASUREMENT: "2a1c",
  GLUCOSE_MEASUREMENT: "2a18",
  MANUFACTURER_NAME: "2a29",
  MODEL_NUMBER: "2a24",
  BATTERY_LEVEL: "2a19",
} as const;

export function normalizeUuid16(uuid: string): string {
  const cleaned = uuid.trim().toLowerCase().replace(/^0x/, "");
  const match = cleaned.match(/^0000([0-9a-f]{4})-0000-1000-8000-00805f9b34fb$/);
  if (match) return match[1];
  return cleaned;
}

export function decodeBase64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, "");
  if (typeof Buffer !== "undefined") {
    return Uint8Array.from(Buffer.from(clean, "base64"));
  }
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export function decodeUtf8FromBase64(b64: string): string {
  const bytes = decodeBase64ToBytes(b64);
  if (typeof TextDecoder !== "undefined") {
    return new TextDecoder("utf-8").decode(bytes).replace(/\0+$/, "").trim();
  }
  return String.fromCharCode(...bytes).replace(/\0+$/, "").trim();
}

/**
 * Decode IEEE-11073 16-bit SFLOAT (little-endian 2 bytes):
 * bits 0..11 signed 12-bit mantissa, bits 12..15 signed 4-bit exponent.
 */
export function decodeSFloat16(bytes: Uint8Array, offset: number): number {
  const raw = bytes[offset] | (bytes[offset + 1] << 8);
  let mantissa = raw & 0x0fff;
  if (mantissa & 0x0800) mantissa -= 0x1000;
  let exponent = (raw >> 12) & 0x0f;
  if (exponent & 0x08) exponent -= 0x10;
  // Reserved NaN / NRes / +INF / -INF codes
  if (mantissa >= 0x07fe || mantissa <= -0x07fe) {
    return NaN;
  }
  return Number((mantissa * Math.pow(10, exponent)).toPrecision(12));
}

/**
 * Decode IEEE-11073 32-bit FLOAT (little-endian 4 bytes):
 * bytes 0..2 signed 24-bit mantissa, byte 3 signed 8-bit exponent.
 */
export function decodeFloat32(bytes: Uint8Array, offset: number): number {
  let mantissa =
    bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
  if (mantissa & 0x800000) mantissa -= 0x1000000;
  let exponent = bytes[offset + 3];
  if (exponent & 0x80) exponent -= 0x100;
  if (mantissa >= 0x7ffffe || mantissa <= -0x7ffffe) {
    return NaN;
  }
  return Number((mantissa * Math.pow(10, exponent)).toPrecision(12));
}

function parseBluetoothDateTime(bytes: Uint8Array, offset: number): string | null {
  if (bytes.length < offset + 7) return null;
  const year = bytes[offset] | (bytes[offset + 1] << 8);
  const month = bytes[offset + 2];
  const day = bytes[offset + 3];
  const hours = bytes[offset + 4];
  const minutes = bytes[offset + 5];
  const seconds = bytes[offset + 6];
  if (year < 2000 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const dt = new Date(Date.UTC(year, month - 1, day, hours, minutes, seconds));
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
}

export function parseHeartRateMeasurement(
  base64Value: string,
  deviceId: string,
  fallbackIso = new Date().toISOString()
): DecodedGattMeasurement[] {
  const bytes = decodeBase64ToBytes(base64Value);
  if (bytes.length < 2) return [];
  const flags = bytes[0];
  const isUint16 = (flags & 0x01) !== 0;
  const bpm = isUint16
    ? bytes.length >= 3
      ? bytes[1] | (bytes[2] << 8)
      : NaN
    : bytes[1];
  if (!Number.isFinite(bpm) || bpm <= 0) return [];

  return [
    {
      metric: "heart_rate",
      value: bpm,
      unit: "bpm",
      measured_at: fallbackIso,
      source_record_id: `ble-hr-${deviceId}-${fallbackIso}`,
      quality: "ble_gatt_0x2a37",
    },
  ];
}

export function parseBloodPressureMeasurement(
  base64Value: string,
  deviceId: string,
  fallbackIso = new Date().toISOString()
): DecodedGattMeasurement[] {
  const bytes = decodeBase64ToBytes(base64Value);
  if (bytes.length < 7) return [];

  const flags = bytes[0];
  const isKpa = (flags & 0x01) !== 0;
  const hasTimestamp = (flags & 0x02) !== 0;
  const hasPulseRate = (flags & 0x04) !== 0;

  let sys = decodeSFloat16(bytes, 1);
  let dia = decodeSFloat16(bytes, 3);
  if (!Number.isFinite(sys) || !Number.isFinite(dia)) return [];

  if (isKpa) {
    sys = Math.round(sys * 7.50062);
    dia = Math.round(dia * 7.50062);
  } else {
    sys = Math.round(sys);
    dia = Math.round(dia);
  }

  let offset = 7;
  let measuredAt = fallbackIso;
  if (hasTimestamp && bytes.length >= offset + 7) {
    measuredAt = parseBluetoothDateTime(bytes, offset) || fallbackIso;
    offset += 7;
  }

  const results: DecodedGattMeasurement[] = [
    {
      metric: "bp",
      value: { systolic: sys, diastolic: dia },
      unit: "mmHg",
      measured_at: measuredAt,
      source_record_id: `ble-bp-${deviceId}-${measuredAt}`,
      quality: "ble_gatt_0x2a35",
    },
  ];

  if (hasPulseRate && bytes.length >= offset + 2) {
    const pulse = decodeSFloat16(bytes, offset);
    if (Number.isFinite(pulse) && pulse > 0) {
      results.push({
        metric: "heart_rate",
        value: Math.round(pulse),
        unit: "bpm",
        measured_at: measuredAt,
        source_record_id: `ble-bp-hr-${deviceId}-${measuredAt}`,
        quality: "ble_gatt_0x2a35",
      });
    }
  }

  return results;
}

export function parsePlxMeasurement(
  base64Value: string,
  characteristicUuid: string,
  deviceId: string,
  fallbackIso = new Date().toISOString()
): DecodedGattMeasurement[] {
  const bytes = decodeBase64ToBytes(base64Value);
  const normChar = normalizeUuid16(characteristicUuid);
  if (bytes.length < 5) return [];

  const flags = bytes[0];
  const spo2 = decodeSFloat16(bytes, 1);
  const pulse = decodeSFloat16(bytes, 3);
  let measuredAt = fallbackIso;

  // PLX Spot-Check (0x2A5E) bit 0 = Timestamp Present directly after SpO2/PR
  if (normChar === BLE_STANDARD_CHARACTERISTICS.PLX_SPOT_CHECK && (flags & 0x01) !== 0) {
    measuredAt = parseBluetoothDateTime(bytes, 5) || fallbackIso;
  }

  const out: DecodedGattMeasurement[] = [];
  if (Number.isFinite(spo2) && spo2 > 0 && spo2 <= 100) {
    out.push({
      metric: "spo2",
      value: Math.round(spo2 * 10) / 10,
      unit: "percent",
      measured_at: measuredAt,
      source_record_id: `ble-spo2-${deviceId}-${measuredAt}`,
      quality: `ble_gatt_0x${normChar}`,
    });
  }
  if (Number.isFinite(pulse) && pulse > 20 && pulse < 260) {
    out.push({
      metric: "heart_rate",
      value: Math.round(pulse),
      unit: "bpm",
      measured_at: measuredAt,
      source_record_id: `ble-plx-hr-${deviceId}-${measuredAt}`,
      quality: `ble_gatt_0x${normChar}`,
    });
  }
  return out;
}

export function parseTemperatureMeasurement(
  base64Value: string,
  deviceId: string,
  fallbackIso = new Date().toISOString()
): DecodedGattMeasurement[] {
  const bytes = decodeBase64ToBytes(base64Value);
  if (bytes.length < 5) return [];

  const flags = bytes[0];
  const isFahrenheit = (flags & 0x01) !== 0;
  const hasTimestamp = (flags & 0x02) !== 0;

  let temp = decodeFloat32(bytes, 1);
  if (!Number.isFinite(temp)) return [];
  if (isFahrenheit) {
    temp = (temp - 32) * (5 / 9);
  }
  temp = Math.round(temp * 100) / 100;

  let measuredAt = fallbackIso;
  if (hasTimestamp && bytes.length >= 12) {
    measuredAt = parseBluetoothDateTime(bytes, 5) || fallbackIso;
  }

  return [
    {
      metric: "body_temp",
      value: temp,
      unit: "celsius",
      measured_at: measuredAt,
      source_record_id: `ble-temp-${deviceId}-${measuredAt}`,
      quality: "ble_gatt_0x2a1c",
    },
  ];
}

export function parseGlucoseMeasurement(
  base64Value: string,
  deviceId: string,
  fallbackIso = new Date().toISOString()
): DecodedGattMeasurement[] {
  // Flags (1) + Sequence Number (2) + Base Time (7) = minimum 10 bytes
  const bytes = decodeBase64ToBytes(base64Value);
  if (bytes.length < 10) return [];

  const flags = bytes[0];
  const hasTimeOffset = (flags & 0x01) !== 0;
  const hasConcentration = (flags & 0x02) !== 0;
  const isMolPerL = (flags & 0x04) !== 0;

  let measuredAt = parseBluetoothDateTime(bytes, 3) || fallbackIso;
  let offset = 10;

  if (hasTimeOffset && bytes.length >= offset + 2) {
    let timeOffsetMin = bytes[offset] | (bytes[offset + 1] << 8);
    if (timeOffsetMin & 0x8000) timeOffsetMin -= 0x10000;
    const baseMs = Date.parse(measuredAt);
    if (!Number.isNaN(baseMs)) {
      measuredAt = new Date(baseMs + timeOffsetMin * 60000).toISOString();
    }
    offset += 2;
  }

  if (!hasConcentration || bytes.length < offset + 2) return [];
  const rawConc = decodeSFloat16(bytes, offset);
  if (!Number.isFinite(rawConc) || rawConc < 0) return [];

  // kg/L -> mg/dL = * 100000; mol/L -> mg/dL = * 18015.59
  const mgDl = isMolPerL
    ? Math.round(rawConc * 18015.59)
    : Math.round(rawConc * 100000);

  return [
    {
      metric: "glucose",
      value: mgDl,
      unit: "mg_dl",
      measured_at: measuredAt,
      source_record_id: `ble-glu-${deviceId}-${measuredAt}`,
      quality: "ble_gatt_0x2a18",
    },
  ];
}

export function parseGattCharacteristicPayload(
  characteristicUuid: string,
  base64Value: string,
  deviceId: string,
  fallbackIso = new Date().toISOString()
): DecodedGattMeasurement[] {
  const norm = normalizeUuid16(characteristicUuid);
  switch (norm) {
    case BLE_STANDARD_CHARACTERISTICS.HEART_RATE_MEASUREMENT:
      return parseHeartRateMeasurement(base64Value, deviceId, fallbackIso);
    case BLE_STANDARD_CHARACTERISTICS.BLOOD_PRESSURE_MEASUREMENT:
      return parseBloodPressureMeasurement(base64Value, deviceId, fallbackIso);
    case BLE_STANDARD_CHARACTERISTICS.PLX_SPOT_CHECK:
    case BLE_STANDARD_CHARACTERISTICS.PLX_CONTINUOUS:
      return parsePlxMeasurement(base64Value, norm, deviceId, fallbackIso);
    case BLE_STANDARD_CHARACTERISTICS.TEMPERATURE_MEASUREMENT:
      return parseTemperatureMeasurement(base64Value, deviceId, fallbackIso);
    case BLE_STANDARD_CHARACTERISTICS.GLUCOSE_MEASUREMENT:
      return parseGlucoseMeasurement(base64Value, deviceId, fallbackIso);
    default:
      return [];
  }
}
