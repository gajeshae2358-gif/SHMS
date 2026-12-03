import { getApiBaseUrl, getApiOrigin } from "./env";
import {
  DataExportJob,
  DeviceHealthReading,
  DoseEventItem,
  EmergencyContact,
  FoodCatalogItem,
  MedicationAdherence,
  MedicationRecord,
  MetricTrend,
  PlatformStatus,
  ReportItem,
  ReportShareResult,
  UserSettingsData,
  VitalSummary,
} from "./types";

export class ApiClient {
  private static token: string | null = null;
  private static tokenRefresher: (() => Promise<string | null>) | null = null;

  static setToken(token: string | null) {
    this.token = token;
  }

  static setTokenRefresher(refresher: (() => Promise<string | null>) | null) {
    this.tokenRefresher = refresher;
  }

  private static async fetchWithRefresh(url: string, init: RequestInit = {}): Promise<Response> {
    const firstHeaders = {
      ...(init.headers as Record<string, string> | undefined),
      ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
    };
    const res = await fetch(url, { ...init, headers: firstHeaders });
    if (res.status === 401 && this.tokenRefresher) {
      const nextToken = await this.tokenRefresher();
      if (nextToken) {
        const retryHeaders = {
          ...(init.headers as Record<string, string> | undefined),
          Authorization: `Bearer ${nextToken}`,
        };
        return await fetch(url, { ...init, headers: retryHeaders });
      }
    }
    return res;
  }

  private static async requestJson<T = any>(
    pathOrUrl: string,
    init: RequestInit = {},
    defaultError: string = "Request failed."
  ): Promise<T> {
    const url = pathOrUrl.startsWith("http") ? pathOrUrl : `${getApiBaseUrl()}${pathOrUrl}`;
    const res = await this.fetchWithRefresh(url, init);
    if (res.status === 204) {
      return undefined as unknown as T;
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg =
        json?.error?.message ||
        json?.detail ||
        (res.status === 401
          ? "Your session has expired or is unauthorized. Please sign in again."
          : res.status === 403
          ? "Access denied for this action or patient scope."
          : defaultError);
      throw new Error(msg);
    }
    return json?.data as T;
  }

  private static async requestBlob(
    pathOrUrl: string,
    fallbackFilename: string,
    defaultError: string = "Download failed."
  ): Promise<{ blob: Blob; filename: string }> {
    const url = pathOrUrl.startsWith("http") ? pathOrUrl : `${getApiBaseUrl()}${pathOrUrl}`;
    const res = await this.fetchWithRefresh(url, {});
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      const msg =
        json?.error?.message ||
        json?.detail ||
        (res.status === 401
          ? "Your session has expired or is unauthorized. Please sign in again."
          : res.status === 403
          ? "Access denied for this action or patient scope."
          : defaultError);
      throw new Error(msg);
    }
    const disposition = res.headers.get("Content-Disposition") || "";
    const match = disposition.match(/filename="?([^"]+)"?/i);
    const filename = match?.[1] || fallbackFilename;
    const blob = await res.blob();
    return { blob, filename };
  }

  static async fetchDailySummary(subjectId?: string): Promise<VitalSummary> {
    const qs = subjectId ? `?subject_id=${encodeURIComponent(subjectId)}` : "";
    return await this.requestJson<VitalSummary>(
      `/health/summary/daily${qs}`,
      {},
      "Failed to load daily vitals summary."
    );
  }

  static async fetchTrends(
    metric: string,
    period: string = "7d",
    subjectId?: string
  ): Promise<MetricTrend> {
    const params = new URLSearchParams({ metric, period });
    if (subjectId) params.set("subject_id", subjectId);
    return await this.requestJson<MetricTrend>(
      `/health/trends?${params.toString()}`,
      {},
      "Failed to load metric trends."
    );
  }

  static async recordVital(data: {
    metric: string;
    value: number | { systolic: number; diastolic: number };
    unit: string;
    source_type?: string;
    subject_id?: string;
  }) {
    try {
      const res = await this.fetchWithRefresh(`${getApiBaseUrl()}/health/readings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          error: {
            code: json?.error?.code || `http_${res.status}`,
            message: json?.error?.message || json?.detail || "Failed to record reading.",
          },
        };
      }
      return json;
    } catch (e: any) {
      return {
        error: {
          code: "network_error",
          message: e?.message || "Unable to reach the backend service to save reading.",
        },
      };
    }
  }

  static async sendChatMessage(
    message: string,
    language: string = "en",
    subjectId?: string,
    conversationId?: string
  ) {
    const isTa = language.startsWith("ta");
    let statusCode = 0;

    try {
      const res = await this.fetchWithRefresh(`${getApiBaseUrl()}/ai/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message,
          language,
          subject_id: subjectId,
          ...(conversationId ? { conversation_id: conversationId } : {}),
        }),
      });
      statusCode = res.status;

      if (res.ok) {
        return await res.json();
      }

      let serverMsg: string | undefined;
      try {
        const errJson = await res.json();
        serverMsg = errJson?.error?.message || errJson?.detail;
      } catch {
        // Ignore non-JSON error body
      }

      if (statusCode === 401) {
        return {
          data: {
            message: isTa
              ? "உங்கள் அமர்வு காலாவதியானது. தொடர மீண்டும் உள்நுழையவும்."
              : "Your session has expired or is unauthorized. Please sign in again to continue.",
            is_emergency: false,
            is_error: true,
            status_code: 401,
            safety_outcome: "auth_error",
          },
        };
      }

      if (statusCode === 403) {
        return {
          data: {
            message:
              serverMsg ||
              (isTa
                ? "இந்த நோயாளியின் AI உடல்நல தகவல்களைப் பார்க்க உங்களுக்கு அனுமதி இல்லை."
                : "Access denied: You do not have permission to view AI health insights for this patient."),
            is_emergency: false,
            is_error: true,
            status_code: 403,
            safety_outcome: "forbidden",
          },
        };
      }

      return {
        data: {
          message:
            serverMsg ||
            (isTa
              ? "AI உதவியாளர் சேவையில் சேவையகப் பிழை ஏற்பட்டது. சிறிது நேரம் கழித்து முயற்சிக்கவும்."
              : "AI Assistant service encountered a server error. Please try again shortly."),
          is_emergency: false,
          is_error: true,
          status_code: statusCode,
          safety_outcome: "server_error",
        },
      };
    } catch (e: any) {
      return {
        data: {
          message: isTa
            ? "AI உதவியாளர் சேவையைத் தொடர்பு கொள்ள முடியவில்லை. பிணைய இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்."
            : e?.message || "Unable to reach the AI Assistant service. Please check your connection and try again.",
          is_emergency: false,
          is_error: true,
          status_code: statusCode || 503,
          safety_outcome: "network_error",
        },
      };
    }
  }

  static async triggerSOS(coords?: { lat?: number; lng?: number; accuracy?: number }) {
    const res = await this.fetchWithRefresh(`${getApiBaseUrl()}/emergency/sos`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(coords || {}),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json?.error?.message || json?.detail || "Failed to dispatch Emergency SOS.");
    }
    return json;
  }

  static async cancelSOS(sosId: string) {
    return await this.requestJson(
      `/emergency/sos/${encodeURIComponent(sosId)}/cancel`,
      { method: "POST" },
      "Failed to cancel Emergency SOS."
    );
  }

  static async fetchEmergencyContacts(): Promise<EmergencyContact[]> {
    return await this.requestJson<EmergencyContact[]>(
      `/emergency/contacts`,
      {},
      "Failed to load emergency contacts."
    );
  }

  static async addEmergencyContact(payload: {
    name: string;
    phone_e164: string;
    relationship?: string;
    priority?: number;
  }) {
    return await this.requestJson(
      `/emergency/contacts`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      "Failed to save emergency contact."
    );
  }

  static async deleteEmergencyContact(contactId: string) {
    return await this.requestJson(
      `/emergency/contacts/${encodeURIComponent(contactId)}`,
      { method: "DELETE" },
      "Failed to delete emergency contact."
    );
  }

  static async searchPatients(query: string) {
    try {
      const data = await this.requestJson<any[]>(
        `/family/patients/search?q=${encodeURIComponent(query)}`,
        {},
        "Patient search failed."
      );
      return data || [];
    } catch {
      return [];
    }
  }

  static async fetchPatientsOverview() {
    try {
      const data = await this.requestJson<any[]>(
        `/family/overview`,
        {},
        "Failed fetching patients overview."
      );
      return data || [];
    } catch {
      return [];
    }
  }

  static async fetchAdminUsers() {
    try {
      return (await this.requestJson<any[]>(`/admin/users`, {}, "Failed to load admin users.")) || [];
    } catch {
      return [];
    }
  }

  static async fetchAdminCaretakers() {
    try {
      return (await this.requestJson<any[]>(`/admin/caretakers`, {}, "Failed to load caretakers.")) || [];
    } catch {
      return [];
    }
  }

  static async addCaretaker(payload: {
    full_name: string;
    contact: string;
    password: string;
    candidate_ids?: string[];
  }) {
    return await this.requestJson(
      `/admin/caretakers`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      "Failed to add caretaker."
    );
  }

  static async addCandidate(payload: {
    full_name: string;
    contact: string;
    password: string;
    age?: number;
    sex?: string;
    condition?: string;
    caretaker_ids?: string[];
  }) {
    return await this.requestJson(
      `/admin/candidates`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      "Failed to add candidate."
    );
  }

  static async deleteCandidate(candidateId: string) {
    return await this.requestJson(
      `/admin/candidates/${encodeURIComponent(candidateId)}`,
      { method: "DELETE" },
      "Failed to delete candidate."
    );
  }

  static async alertCaretaker(payload: {
    candidate_id: string;
    caretaker_id?: string;
    severity: string;
    message: string;
    also_alert_candidate?: boolean;
  }) {
    return await this.requestJson(
      `/admin/alerts/caretaker`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      "Failed to alert caretaker."
    );
  }

  static async alertCandidate(payload: {
    candidate_id: string;
    severity: string;
    message: string;
  }) {
    return await this.requestJson(
      `/health/alerts/candidate`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      "Failed to send alert to candidate."
    );
  }

  static async fetchAuditLogs() {
    try {
      return (await this.requestJson<any[]>(`/admin/audit-logs`, {}, "Failed to fetch audit logs.")) || [];
    } catch {
      return [];
    }
  }

  static async fetchAlerts(subjectId?: string) {
    try {
      const qs = subjectId ? `?subject_id=${encodeURIComponent(subjectId)}` : "";
      return (await this.requestJson<any[]>(`/health/alerts${qs}`, {}, "Failed fetching alerts.")) || [];
    } catch {
      return [];
    }
  }

  static async acknowledgeAlert(id: string) {
    const res = await this.fetchWithRefresh(
      `${getApiBaseUrl()}/health/alerts/${encodeURIComponent(id)}/acknowledge`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "acknowledge" }),
      }
    );
    return res.ok;
  }

  static async sendAlertSuggestion(alertId: string, message: string) {
    return await this.requestJson(
      `/health/alerts/${encodeURIComponent(alertId)}/suggestion`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message }),
      },
      "Failed to send health suggestion."
    );
  }

  static async fetchNotifications() {
    try {
      return (await this.requestJson<any[]>(`/notifications`, {}, "Failed fetching notifications.")) || [];
    } catch {
      return [];
    }
  }

  static async markNotificationRead(id: string) {
    const res = await this.fetchWithRefresh(`${getApiBaseUrl()}/notifications/${encodeURIComponent(id)}/read`, {
      method: "POST",
    });
    return res.ok;
  }

  static async deleteAlert(alertId: string) {
    await this.requestJson(
      `/health/alerts/${encodeURIComponent(alertId)}`,
      { method: "DELETE" },
      "Failed to delete alert."
    );
    return true;
  }

  static async deleteNotification(notificationId: string) {
    await this.requestJson(
      `/notifications/${encodeURIComponent(notificationId)}`,
      { method: "DELETE" },
      "Failed to delete notification."
    );
    return true;
  }

  static async analyzeFoodImage(file: File, mealType: string = "lunch") {
    const form = new FormData();
    form.append("image", file);
    form.append("meal_type", mealType);
    return await this.requestJson(
      `/food/analyze`,
      { method: "POST", body: form },
      "Failed to analyze food photo."
    );
  }

  static async analyzeFoodText(query: string, mealType: string = "lunch", language: string = "en") {
    return await this.requestJson(
      `/food/analyze-text`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, meal_type: mealType, language }),
      },
      "Failed to analyze food description."
    );
  }

  static async confirmMeal(payload: {
    meal_type: string;
    subject_id?: string;
    items: Array<{
      label: string;
      grams: number;
      portion_confidence?: number;
      recognition_confidence?: number;
      user_corrected?: boolean;
      nutrients: Record<string, number>;
    }>;
  }) {
    return await this.requestJson(
      `/food/meals`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      "Failed to log meal."
    );
  }

  static async fetchDailyNutrition(subjectId?: string) {
    const qs = subjectId ? `?subject_id=${encodeURIComponent(subjectId)}` : "";
    return await this.requestJson(`/food/nutrition/daily${qs}`, {}, "Failed to load daily nutrition.");
  }

  static async fetchMeals(subjectId?: string) {
    const qs = subjectId ? `?subject_id=${encodeURIComponent(subjectId)}` : "";
    return (await this.requestJson<any[]>(`/food/meals${qs}`, {}, "Failed to load logged meals.")) || [];
  }

  static async searchFoods(query: string = "", lang: string = "en"): Promise<FoodCatalogItem[]> {
    const params = new URLSearchParams({ q: query, lang });
    return (await this.requestJson<FoodCatalogItem[]>(`/food/search?${params.toString()}`, {}, "Failed to search food catalog.")) || [];
  }

  static async fetchHealthReadings(
    subjectId?: string,
    limit: number = 30,
    metric?: string
  ): Promise<DeviceHealthReading[]> {
    const params = new URLSearchParams();
    if (subjectId) params.set("subject_id", subjectId);
    params.set("limit", String(limit));
    if (metric) params.set("metric", metric);

    const data = await this.requestJson<{ items?: DeviceHealthReading[] }>(
      `/health/readings?${params.toString()}`,
      {},
      "Failed to load health readings."
    );
    return data?.items || [];
  }

  // Reports
  static async fetchReports(subjectId?: string): Promise<ReportItem[]> {
    const qs = subjectId ? `?subject_id=${encodeURIComponent(subjectId)}` : "";
    return (await this.requestJson<ReportItem[]>(`/reports${qs}`, {}, "Failed to load clinical reports.")) || [];
  }

  static async generateReport(payload: {
    kind: "daily" | "weekly" | "monthly" | string;
    period_start: string;
    period_end: string;
    language?: string;
    subject_id?: string;
  }) {
    return await this.requestJson<{ report_id: string; status: string; message: string }>(
      `/reports`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      "Failed to generate clinical report."
    );
  }

  static async fetchReportDownloadInfo(reportId: string): Promise<{ download_url: string; filename: string; report?: any }> {
    return await this.requestJson(
      `/reports/${encodeURIComponent(reportId)}/download`,
      {},
      "Failed to retrieve report download metadata."
    );
  }

  static async downloadReportFile(reportId: string): Promise<{ blob: Blob; filename: string }> {
    return await this.requestBlob(
      `/reports/${encodeURIComponent(reportId)}/download?format=file`,
      `shms-report-${reportId}.json`,
      "Failed to download clinical report file."
    );
  }

  static async createReportShare(reportId: string, expiresInHours: number = 48): Promise<ReportShareResult> {
    return await this.requestJson<ReportShareResult>(
      `/reports/${encodeURIComponent(reportId)}/shares`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expires_in_hours: expiresInHours }),
      },
      "Failed to generate share link."
    );
  }

  // Medications
  static async fetchMedications(subjectId?: string, activeOnly?: boolean): Promise<MedicationRecord[]> {
    const params = new URLSearchParams();
    if (subjectId) params.set("subject_id", subjectId);
    if (activeOnly !== undefined) params.set("active", String(activeOnly));
    const qs = params.toString();
    return (
      (await this.requestJson<MedicationRecord[]>(
        `/medications${qs ? `?${qs}` : ""}`,
        {},
        "Failed to load medications."
      )) || []
    );
  }

  static async createMedication(
    payload: {
      name: string;
      strength_text?: string;
      form?: string;
      quantity_on_hand?: number;
      times: string[];
    },
    subjectId?: string
  ) {
    const qs = subjectId ? `?subject_id=${encodeURIComponent(subjectId)}` : "";
    return await this.requestJson(
      `/medications${qs}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      "Failed to create medication."
    );
  }

  static async fetchDailyDoses(subjectId?: string, dateStr?: string): Promise<DoseEventItem[]> {
    const params = new URLSearchParams();
    if (subjectId) params.set("subject_id", subjectId);
    if (dateStr) params.set("date", dateStr);
    const qs = params.toString();
    return (
      (await this.requestJson<DoseEventItem[]>(
        `/medications/doses${qs ? `?${qs}` : ""}`,
        {},
        "Failed to load scheduled doses."
      )) || []
    );
  }

  static async updateDoseStatus(
    doseId: string,
    doseStatus: "taken" | "skipped" | "pending",
    reason?: string
  ) {
    return await this.requestJson(
      `/medications/doses/${encodeURIComponent(doseId)}/status`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: doseStatus, ...(reason ? { reason } : {}) }),
      },
      "Failed to update dose status."
    );
  }

  static async fetchMedicationAdherence(
    subjectId?: string,
    period: string = "30d"
  ): Promise<MedicationAdherence> {
    const params = new URLSearchParams({ period });
    if (subjectId) params.set("subject_id", subjectId);
    return await this.requestJson<MedicationAdherence>(
      `/medications/adherence?${params.toString()}`,
      {},
      "Failed to load medication adherence."
    );
  }

  static async refillMedication(medId: string, quantity: number) {
    return await this.requestJson<{ quantity_on_hand: number; message: string }>(
      `/medications/${encodeURIComponent(medId)}/refill`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quantity }),
      },
      "Failed to record medication refill."
    );
  }

  // User Settings & Data Export
  static async fetchUserSettings(): Promise<UserSettingsData> {
    return await this.requestJson<UserSettingsData>(
      `/users/me/settings`,
      {},
      "Failed to load user settings."
    );
  }

  static async updateUserSettings(payload: {
    language?: string;
    theme?: string;
    font_scale?: number;
    high_contrast?: boolean;
    simple_mode?: boolean;
  }) {
    return await this.requestJson(
      `/users/me/settings`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      "Failed to save user settings."
    );
  }

  static async requestDataExport(): Promise<DataExportJob> {
    return await this.requestJson<DataExportJob>(
      `/users/me/data-export`,
      { method: "POST" },
      "Failed to request DPDP data export."
    );
  }

  static async downloadDataExport(): Promise<{ blob: Blob; filename: string }> {
    return await this.requestBlob(
      `/users/me/data-export/download`,
      `shms-dpdp-export.json`,
      "Failed to download DPDP health data archive."
    );
  }

  // Platform readiness / version (for Admin system status)
  static async fetchPlatformStatus(): Promise<PlatformStatus> {
    const origin = getApiOrigin();
    const [readyRes, metaRes] = await Promise.all([
      fetch(`${origin}/readyz`),
      fetch(`${origin}/api/v1/meta/version`),
    ]);
    const readyJson = await readyRes.json().catch(() => ({}));
    const metaJson = await metaRes.json().catch(() => ({}));
    return {
      status: readyJson?.status || (readyRes.ok ? "ready" : "degraded"),
      database: readyJson?.database || "unknown",
      dialect: readyJson?.dialect,
      api_version: metaJson?.data?.api_version,
      environment: metaJson?.data?.environment,
    };
  }

  // Devices & Telemetry Sync
  static async fetchDevices(subjectId?: string) {
    const qs = subjectId ? `?subject_id=${encodeURIComponent(subjectId)}` : "";
    return (await this.requestJson<any[]>(`/devices${qs}`, {}, "Failed to load connected devices.")) || [];
  }

  static async fetchDeviceCatalog(filters?: { brand?: string; platform?: string; route?: string; metric?: string }) {
    const params = new URLSearchParams();
    if (filters?.brand) params.set("brand", filters.brand);
    if (filters?.platform) params.set("platform", filters.platform);
    if (filters?.route) params.set("route", filters.route);
    if (filters?.metric) params.set("metric", filters.metric);
    const qs = params.toString();
    return await this.requestJson(
      `/devices/catalog${qs ? `?${qs}` : ""}`,
      {},
      "Failed to load device compatibility catalog."
    );
  }

  static async checkDeviceCompatibility(brand: string, model: string, platform: string = "android", route?: string) {
    const params = new URLSearchParams({ brand, model, platform });
    if (route) params.set("route", route);
    return await this.requestJson(
      `/devices/registry/check?${params.toString()}`,
      {},
      "Compatibility check failed."
    );
  }

  static async connectDevice(payload: {
    display_name: string;
    route: string;
    brand?: string;
    model?: string;
    registry_id?: string | null;
    priority?: number;
    permissions?: string[];
    subject_id?: string;
    platform?: string;
    ble_device_id?: string;
    ble_services?: string[];
    companion_app?: string;
  }) {
    return await this.requestJson(
      `/devices/connect`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      "Failed to connect device."
    );
  }

  static async disconnectDevice(deviceId: string) {
    return await this.requestJson(
      `/devices/${encodeURIComponent(deviceId)}/disconnect`,
      { method: "POST" },
      "Failed to disconnect device."
    );
  }

  static async reconnectDevice(deviceId: string) {
    return await this.requestJson(
      `/devices/${encodeURIComponent(deviceId)}/reconnect`,
      { method: "POST" },
      "Failed to reconnect device."
    );
  }

  static async removeDevice(deviceId: string) {
    return await this.requestJson(
      `/devices/${encodeURIComponent(deviceId)}`,
      { method: "DELETE" },
      "Failed to remove device."
    );
  }

  static async fetchDevicePermissions(deviceId: string) {
    return (
      (await this.requestJson<any[]>(
        `/devices/${encodeURIComponent(deviceId)}/permissions`,
        {},
        "Failed to load device permissions."
      )) || []
    );
  }

  static async updateDevicePermissions(
    deviceId: string,
    permissions: Array<{ metric_code: string; granted: boolean }>
  ) {
    return await this.requestJson(
      `/devices/${encodeURIComponent(deviceId)}/permissions`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ permissions }),
      },
      "Failed to update device permissions."
    );
  }

  static async triggerDeviceSync(deviceId: string, trigger: string = "manual") {
    return await this.requestJson(
      `/devices/${encodeURIComponent(deviceId)}/sync`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trigger }),
      },
      "Failed to trigger sync."
    );
  }

  static async uploadDeviceSyncBatch(
    deviceId: string,
    records: Array<{
      metric: string;
      value: number | { systolic: number; diastolic: number };
      unit: string;
      measured_at: string;
      tz_offset_min?: number;
      source_record_id?: string;
      origin_app?: string;
      quality?: string;
    }>,
    trigger: string = "manual",
    idempotencyKey?: string
  ) {
    const key =
      idempotencyKey ||
      `web-${deviceId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    return await this.requestJson(
      `/devices/sync/batches`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": key,
        },
        body: JSON.stringify({
          device_id: deviceId,
          trigger,
          idempotency_key: key,
          records,
        }),
      },
      "Failed to upload sync batch."
    );
  }

  static async fetchDeviceSyncRuns(deviceId: string) {
    return (
      (await this.requestJson<any[]>(
        `/devices/${encodeURIComponent(deviceId)}/sync-runs`,
        {},
        "Failed to load sync history."
      )) || []
    );
  }
}
