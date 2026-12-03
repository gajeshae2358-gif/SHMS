export interface ResolvedApiConfig {
  apiBaseUrl: string;
  apiOrigin: string;
  configured: boolean;
  error: string | null;
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function resolveApiConfig(options?: {
  envUrl?: string;
  hostname?: string;
  protocol?: string;
}): ResolvedApiConfig {
  // Static reference allows Next.js to inline NEXT_PUBLIC_API_URL at build time
  const rawEnv = (options?.envUrl ?? process.env.NEXT_PUBLIC_API_URL ?? "").trim();

  if (rawEnv) {
    const clean = rawEnv.replace(/\/+$/, "");
    const apiBaseUrl = clean.endsWith("/api/v1") ? clean : `${clean}/api/v1`;
    const apiOrigin = apiBaseUrl.replace(/\/api\/v1$/, "");
    return {
      apiBaseUrl,
      apiOrigin,
      configured: true,
      error: null,
    };
  }

  const host =
    options?.hostname ??
    (typeof window !== "undefined" ? window.location.hostname : "");
  const proto =
    options?.protocol ??
    (typeof window !== "undefined" ? window.location.protocol : "http:");

  // Allow local development on loopback without embedding a hardcoded localhost fallback for production hosts
  if (host && LOOPBACK_HOSTS.has(host)) {
    const apiOrigin = `${proto}//${host}:8000`;
    return {
      apiBaseUrl: `${apiOrigin}/api/v1`,
      apiOrigin,
      configured: true,
      error: null,
    };
  }

  return {
    apiBaseUrl: "",
    apiOrigin: "",
    configured: false,
    error: "NEXT_PUBLIC_API_URL is not configured for this environment.",
  };
}

export function getApiBaseUrl(): string {
  const cfg = resolveApiConfig();
  if (!cfg.configured || !cfg.apiBaseUrl) {
    throw new Error(cfg.error || "API base URL is not configured.");
  }
  return cfg.apiBaseUrl;
}

export function getApiOrigin(): string {
  const cfg = resolveApiConfig();
  if (!cfg.configured || !cfg.apiOrigin) {
    throw new Error(cfg.error || "API origin is not configured.");
  }
  return cfg.apiOrigin;
}
