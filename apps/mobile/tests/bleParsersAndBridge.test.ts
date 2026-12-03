import assert from "node:assert/strict";
import test from "node:test";
import {
  BLE_STANDARD_CHARACTERISTICS,
  decodeFloat32,
  decodeSFloat16,
  normalizeUuid16,
  parseBloodPressureMeasurement,
  parseGattCharacteristicPayload,
  parseGlucoseMeasurement,
  parseHeartRateMeasurement,
  parsePlxMeasurement,
  parseTemperatureMeasurement,
} from "../src/modules/ble/gattParsers";
import {
  normalizeBleMeasurements,
  normalizeTelemetryBatchPayload,
} from "../src/modules/health/normalizers";

function bytesToBase64(bytes: number[]): string {
  return Buffer.from(bytes).toString("base64");
}

test("normalizeUuid16 converts full 128-bit Bluetooth SIG base UUIDs", () => {
  assert.equal(normalizeUuid16("0000180d-0000-1000-8000-00805f9b34fb"), "180d");
  assert.equal(normalizeUuid16("0x2A37"), "2a37");
});

test("decodeSFloat16 and decodeFloat32 handle IEEE-11073 positive and negative exponents", () => {
  // 120 * 10^0 => 0x0078
  assert.equal(decodeSFloat16(new Uint8Array([0x78, 0x00]), 0), 120);
  // 368 * 10^-1 = 36.8 => exponent -1 (0xFF), mantissa 368 (0x0170)
  assert.equal(decodeFloat32(new Uint8Array([0x70, 0x01, 0x00, 0xff]), 0), 36.8);
});

test("parseHeartRateMeasurement decodes 8-bit and 16-bit GATT 0x2A37 sample payloads", () => {
  const hr8 = parseHeartRateMeasurement(
    bytesToBase64([0x00, 74]),
    "dev-hr-1",
    "2026-12-02T10:00:00.000Z"
  );
  assert.equal(hr8.length, 1);
  assert.equal(hr8[0].metric, "heart_rate");
  assert.equal(hr8[0].value, 74);
  assert.equal(hr8[0].unit, "bpm");
  assert.equal(hr8[0].measured_at, "2026-12-02T10:00:00.000Z");

  // UINT16 flag (0x01), bpm = 165 (0xA5, 0x00)
  const hr16 = parseHeartRateMeasurement(
    bytesToBase64([0x01, 0xa5, 0x00]),
    "dev-hr-1",
    "2026-12-02T10:01:00.000Z"
  );
  assert.equal(hr16[0].value, 165);
});

test("parseBloodPressureMeasurement decodes GATT 0x2A35 mmHg + timestamp + pulse rate", () => {
  // Flags: 0x06 = mmHg (0), Timestamp present (bit1=1), Pulse Rate present (bit2=1)
  // Systolic = 128 (0x80, 0x00), Diastolic = 82 (0x52, 0x00), MAP = 97 (0x61, 0x00)
  // DateTime: 2026 (0xEA, 0x07), month 12, day 2, 14:30:15
  // Pulse: 72 (0x48, 0x00)
  const payload = bytesToBase64([
    0x06,
    0x80, 0x00,
    0x52, 0x00,
    0x61, 0x00,
    0xea, 0x07, 12, 2, 14, 30, 15,
    0x48, 0x00,
  ]);
  const res = parseBloodPressureMeasurement(payload, "omron-01");
  assert.equal(res.length, 2);
  assert.equal(res[0].metric, "bp");
  assert.deepEqual(res[0].value, { systolic: 128, diastolic: 82 });
  assert.equal(res[0].unit, "mmHg");
  assert.equal(res[0].measured_at, "2026-12-02T14:30:15.000Z");
  assert.equal(res[1].metric, "heart_rate");
  assert.equal(res[1].value, 72);
});

test("parsePlxMeasurement decodes SpO2 0x2A5F packet", () => {
  // Flags 0x00, SpO2 98 (0x62, 0x00), Pulse 76 (0x4C, 0x00)
  const payload = bytesToBase64([0x00, 0x62, 0x00, 0x4c, 0x00]);
  const res = parsePlxMeasurement(
    payload,
    BLE_STANDARD_CHARACTERISTICS.PLX_CONTINUOUS,
    "oximeter-1",
    "2026-12-02T12:00:00.000Z"
  );
  assert.equal(res.length, 2);
  assert.equal(res[0].metric, "spo2");
  assert.equal(res[0].value, 98);
  assert.equal(res[1].metric, "heart_rate");
  assert.equal(res[1].value, 76);
});

test("parseTemperatureMeasurement decodes Celsius and Fahrenheit 0x2A1C payloads", () => {
  // Celsius flag 0x00, temp = 37.2 => 372 * 10^-1 (0x74, 0x01, 0x00, 0xFF)
  const cRes = parseTemperatureMeasurement(
    bytesToBase64([0x00, 0x74, 0x01, 0x00, 0xff]),
    "therm-1",
    "2026-12-02T13:00:00.000Z"
  );
  assert.equal(cRes[0].metric, "body_temp");
  assert.equal(cRes[0].value, 37.2);
  assert.equal(cRes[0].unit, "celsius");

  // Fahrenheit flag 0x01, temp = 98.6 F => 986 * 10^-1 = 37.0 C
  const fRes = parseTemperatureMeasurement(
    bytesToBase64([0x01, 0xda, 0x03, 0x00, 0xff]),
    "therm-1",
    "2026-12-02T13:00:00.000Z"
  );
  assert.equal(fRes[0].value, 37);
});

test("parseGlucoseMeasurement decodes 0x2A18 mg/dL via kg/L SFLOAT", () => {
  // Flags: 0x02 (concentration present, kg/L units, no time offset)
  // Seq: 1 (0x01, 0x00)
  // Time: 2026-12-02 09:00:00
  // Conc: 115 mg/dL = 0.00115 kg/L = 115 * 10^-5 => mantissa 115 (0x73), exp -5 (0xB => 0xB073)
  const payload = bytesToBase64([
    0x02,
    0x01, 0x00,
    0xea, 0x07, 12, 2, 9, 0, 0,
    0x73, 0xb0,
  ]);
  const res = parseGlucoseMeasurement(payload, "glu-1");
  assert.equal(res.length, 1);
  assert.equal(res[0].metric, "glucose");
  assert.equal(res[0].value, 115);
  assert.equal(res[0].unit, "mg_dl");
});

test("parseGattCharacteristicPayload ignores unsupported proprietary characteristics", () => {
  const res = parseGattCharacteristicPayload("ff01", bytesToBase64([0x01, 0x02]), "prop-watch");
  assert.deepEqual(res, []);
});

test("normalizeBleMeasurements and normalizeTelemetryBatchPayload preserve timestamps and origin metadata", () => {
  const bpDecoded = parseBloodPressureMeasurement(
    bytesToBase64([0x06, 0x80, 0x00, 0x52, 0x00, 0x61, 0x00, 0xea, 0x07, 12, 2, 14, 30, 15, 0x48, 0x00]),
    "omron-02"
  );
  const normalized = normalizeBleMeasurements(bpDecoded, "OMRON Evolv BLE");
  const batch = normalizeTelemetryBatchPayload("dev-omron-01", normalized, "manual", "idem-test-01");

  assert.equal(batch.device_id, "dev-omron-01");
  assert.equal(batch.trigger, "manual");
  assert.equal(batch.idempotency_key, "idem-test-01");
  assert.equal(batch.records.length, 2);
  assert.equal(batch.records[0].metric, "bp");
  assert.equal(batch.records[0].origin_app, "OMRON Evolv BLE");
  assert.equal(batch.records[0].measured_at, "2026-12-02T14:30:15.000Z");
  assert.equal(typeof batch.records[0].tz_offset_min, "number");
});
