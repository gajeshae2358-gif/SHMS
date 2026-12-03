import test from "node:test";
import assert from "node:assert/strict";

import { resolveApiConfig } from "../src/lib/env";
import { ApiClient } from "../src/lib/api";

test("resolveApiConfig normalizes NEXT_PUBLIC_API_URL and rejects missing URL on non-local hosts", () => {
  const withSuffix = resolveApiConfig({ envUrl: "https://shms-api.onrender.com/api/v1/" });
  assert.equal(withSuffix.configured, true);
  assert.equal(withSuffix.apiBaseUrl, "https://shms-api.onrender.com/api/v1");
  assert.equal(withSuffix.apiOrigin, "https://shms-api.onrender.com");

  const rootOnly = resolveApiConfig({ envUrl: "https://shms-api.onrender.com/" });
  assert.equal(rootOnly.configured, true);
  assert.equal(rootOnly.apiBaseUrl, "https://shms-api.onrender.com/api/v1");

  const prodMissing = resolveApiConfig({ envUrl: "", hostname: "shms-web.vercel.app" });
  assert.equal(prodMissing.configured, false);
  assert.equal(prodMissing.apiBaseUrl, "");
  assert.match(prodMissing.error || "", /NEXT_PUBLIC_API_URL/);

  const localDev = resolveApiConfig({ envUrl: "", hostname: "localhost", protocol: "http:" });
  assert.equal(localDev.configured, true);
  assert.equal(localDev.apiBaseUrl, "http://localhost:8000/api/v1");
});

test("ApiClient surfaces API errors honestly without fabricated vitals or SOS fallbacks", async () => {
  const prevEnv = process.env.NEXT_PUBLIC_API_URL;
  const prevFetch = globalThis.fetch;
  process.env.NEXT_PUBLIC_API_URL = "https://api.example.test/api/v1";

  try {
    ApiClient.setToken("expired-or-test-jwt");
    ApiClient.setTokenRefresher(null);

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: { message: "Backend unavailable" } }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      })) as typeof fetch;

    await assert.rejects(() => ApiClient.fetchDailySummary("subj-1"), /Backend unavailable/);
    await assert.rejects(() => ApiClient.fetchTrends("heart_rate", "7d", "subj-1"), /Backend unavailable/);
    await assert.rejects(() => ApiClient.triggerSOS({}), /Backend unavailable/);

    const rec = await ApiClient.recordVital({ metric: "heart_rate", value: 72, unit: "bpm" });
    assert.equal(rec?.error?.message, "Backend unavailable");
  } finally {
    process.env.NEXT_PUBLIC_API_URL = prevEnv;
    globalThis.fetch = prevFetch;
  }
});

test("ApiClient retries once with refreshed token on 401 and persists real contracts", async () => {
  const prevEnv = process.env.NEXT_PUBLIC_API_URL;
  const prevFetch = globalThis.fetch;
  process.env.NEXT_PUBLIC_API_URL = "https://api.example.test/api/v1";

  const seenCalls: Array<{ url: string; auth?: string; method?: string }> = [];
  let attempt = 0;

  try {
    ApiClient.setToken("stale-token");
    ApiClient.setTokenRefresher(async () => "fresh-token");

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = (init?.headers || {}) as Record<string, string>;
      seenCalls.push({ url: String(input), auth: headers.Authorization, method: init?.method || "GET" });
      attempt += 1;

      if (attempt === 1) {
        return new Response(JSON.stringify({ error: { message: "Token expired" } }), { status: 401 });
      }
      return new Response(
        JSON.stringify({
          data: [
            {
              id: "rep-real-1",
              kind: "weekly",
              period_start: "2026-11-26",
              period_end: "2026-12-03",
              language: "en",
              created_at: "2026-12-03T10:00:00Z",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    const reports = await ApiClient.fetchReports();
    assert.equal(reports.length, 1);
    assert.equal(reports[0].id, "rep-real-1");
    assert.equal(seenCalls.length, 2);
    assert.equal(seenCalls[0].auth, "Bearer stale-token");
    assert.equal(seenCalls[1].auth, "Bearer fresh-token");
  } finally {
    process.env.NEXT_PUBLIC_API_URL = prevEnv;
    globalThis.fetch = prevFetch;
    ApiClient.setToken(null);
    ApiClient.setTokenRefresher(null);
  }
});

test("ApiClient scopes reports by subject_id and downloads real report/DPDP blobs", async () => {
  const prevEnv = process.env.NEXT_PUBLIC_API_URL;
  const prevFetch = globalThis.fetch;
  process.env.NEXT_PUBLIC_API_URL = "https://api.example.test/api/v1";

  const requestedUrls: string[] = [];

  try {
    ApiClient.setToken("valid-jwt");
    ApiClient.setTokenRefresher(null);

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);

      if (url.includes("/reports/rep-1/download?format=file")) {
        return new Response(JSON.stringify({ id: "rep-1", summary: { completeness: 100 } }), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Content-Disposition": 'attachment; filename="shms-report-rep-1.json"',
          },
        });
      }

      if (url.includes("/users/me/data-export/download")) {
        return new Response(JSON.stringify({ schema_version: "1.0", health_readings: [] }), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Content-Disposition": 'attachment; filename="shms-dpdp-export-u1.json"',
          },
        });
      }

      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    await ApiClient.fetchReports("usr-candidate-001");
    assert.ok(requestedUrls[0].endsWith("/reports?subject_id=usr-candidate-001"));

    const reportFile = await ApiClient.downloadReportFile("rep-1");
    assert.equal(reportFile.filename, "shms-report-rep-1.json");
    assert.match(await reportFile.blob.text(), /completeness/);

    const dpdpFile = await ApiClient.downloadDataExport();
    assert.equal(dpdpFile.filename, "shms-dpdp-export-u1.json");
    assert.match(await dpdpFile.blob.text(), /schema_version/);
  } finally {
    process.env.NEXT_PUBLIC_API_URL = prevEnv;
    globalThis.fetch = prevFetch;
    ApiClient.setToken(null);
    ApiClient.setTokenRefresher(null);
  }
});
