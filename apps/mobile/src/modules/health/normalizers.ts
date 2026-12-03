import { DecodedGattMeasurement } from "../ble/gattParsers";

export interface TelemetryRecord {
  metric: string;
  value: number | { systolic: number; diastolic: number };
  unit: string;
  measured_at: string;
  tz_offset_min?: number;
  source_record_id: string;
  origin_app?: string;
  quality?: string;
  sleep_stages?: Array<{
    stage: string;
    start_time: string;
    end_time: string;
    minutes: number;
  }>;
}

export function normalizeTelemetryBatchPayload(
  deviceId: string,
  records: TelemetryRecord[],
  trigger: "auto" | "manual" | "background" | "import" = "manual",
  idempotencyKey?: string
) {
  const localTzOffsetMin = -new Date().getTimezoneOffset();
  return {
    device_id: deviceId,
    trigger,
    idempotency_key:
      idempotencyKey ||
      `shms-${deviceId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    records: records.map((r) => ({
      metric: r.metric,
      value: r.value,
      unit: r.unit,
      measured_at: r.measured_at,
      tz_offset_min: r.tz_offset_min ?? localTzOffsetMin,
      source_record_id: r.source_record_id,
      origin_app: r.origin_app,
      quality: r.quality || "device_sync",
    })),
  };
}

export function normalizeBleMeasurements(
  measurements: DecodedGattMeasurement[],
  originLabel?: string
): TelemetryRecord[] {
  const tzMin = -new Date().getTimezoneOffset();
  return measurements.map((m) => ({
    metric: m.metric,
    value: m.value,
    unit: m.unit,
    measured_at: m.measured_at,
    tz_offset_min: tzMin,
    source_record_id: m.source_record_id,
    origin_app: originLabel || "bluetooth_le_gatt",
    quality: m.quality,
  }));
}
