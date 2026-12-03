"use client";

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import { ApiClient } from "./api";
import { getApiBaseUrl } from "./env";

export type UserRoleType = "admin" | "caregiver" | "family_member" | "primary_user";

export interface CurrentUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRoleType;
  token: string;
  refreshToken?: string;
}

export interface ActiveSubject {
  id: string;
  fullName: string;
  age?: number | null;
  sex?: string | null;
  condition?: string;
}

interface AuthContextType {
  user: CurrentUser | null;
  authReady: boolean;
  activeSubject: ActiveSubject;
  setActiveSubject: (subject: ActiveSubject) => void;
  loginWithCredentials: (contact: string, password: string) => Promise<boolean>;
  logout: () => Promise<void>;
  isAdmin: boolean;
  isCaretaker: boolean;
  isFamilyMember: boolean;
  isCandidate: boolean;
}

// Dynamic API base resolved per request from NEXT_PUBLIC_API_URL (or loopback in local dev)

const EMPTY_SUBJECT: ActiveSubject = {
  id: "",
  fullName: "",
};

const AuthContext = createContext<AuthContextType>({
  user: null,
  authReady: false,
  activeSubject: EMPTY_SUBJECT,
  setActiveSubject: () => {},
  loginWithCredentials: async () => false,
  logout: async () => {},
  isAdmin: false,
  isCaretaker: false,
  isFamilyMember: false,
  isCandidate: false,
});

function normalizeRole(rawRole?: string): UserRoleType {
  if (rawRole === "admin" || rawRole === "administrator") return "admin";
  if (rawRole === "caregiver" || rawRole === "clinician") return "caregiver";
  if (rawRole === "family_member") return "family_member";
  return "primary_user";
}

function isTokenFresh(token?: string): boolean {
  if (!token || token.startsWith("mock-token")) return false;
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return false;
    const payload = JSON.parse(atob(parts[1]));
    return typeof payload.exp === "number" && payload.exp * 1000 > Date.now() + 10_000;
  } catch {
    return false;
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [activeSubject, setActiveSubject] = useState<ActiveSubject>(EMPTY_SUBJECT);
  const refreshPromiseRef = useRef<Promise<string | null> | null>(null);

  const resolveInitialSubject = useCallback(async (loggedUser: CurrentUser) => {
    if (loggedUser.role === "primary_user") {
      setActiveSubject({
        id: loggedUser.id,
        fullName: loggedUser.fullName,
      });
      return;
    }

    if (loggedUser.role === "admin" || loggedUser.role === "caregiver") {
      try {
        const res = await fetch(`${getApiBaseUrl()}/family/patients/search?q=`, {
          headers: { Authorization: `Bearer ${loggedUser.token}` },
        });
        if (res.ok) {
          const json = await res.json();
          const list = json?.data || [];
          if (list.length > 0) {
            const first = list[0];
            setActiveSubject({
              id: first.id,
              fullName: first.full_name,
              age: first.age,
              sex: first.sex,
              condition: first.condition,
            });
            return;
          }
        }
      } catch {
        // Fallback to empty selection until user selects a patient
      }
    }

    if (loggedUser.role === "family_member") {
      try {
        const res = await fetch(`${getApiBaseUrl()}/family/links`, {
          headers: { Authorization: `Bearer ${loggedUser.token}` },
        });
        if (res.ok) {
          const json = await res.json();
          const links = json?.data || [];
          const shared = links.find((l: any) => !l.is_owner && l.owner_id);
          if (shared) {
            setActiveSubject({
              id: shared.owner_id,
              fullName: shared.other_user_name || "Linked Candidate",
            });
            return;
          }
        }
      } catch {
        // ignore
      }
    }

    setActiveSubject(EMPTY_SUBJECT);
  }, []);

  const clearClientSession = useCallback(() => {
    try {
      localStorage.removeItem("shms_current_user");
      localStorage.removeItem("shms_current_user_v2");
    } catch {
      // ignore
    }
    ApiClient.setToken(null);
    ApiClient.setTokenRefresher(null);
    setUser(null);
    setActiveSubject(EMPTY_SUBJECT);
  }, []);

  const logout = useCallback(async () => {
    const activeToken = user?.token;
    const activeRefresh = user?.refreshToken;
    clearClientSession();

    if (activeToken) {
      try {
        await fetch(`${getApiBaseUrl()}/auth/logout`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${activeToken}`,
          },
          body: JSON.stringify({
            ...(activeRefresh ? { refresh_token: activeRefresh } : {}),
          }),
        });
      } catch {
        // Session cleared locally even if network is offline
      }
    }
  }, [user?.token, user?.refreshToken, clearClientSession]);

  // Restore existing authenticated browser session only — NEVER auto-login demo accounts
  useEffect(() => {
    try {
      localStorage.removeItem("shms_current_user");
      const savedUser = localStorage.getItem("shms_current_user_v2");
      if (savedUser) {
        const parsed = JSON.parse(savedUser);
        if (parsed?.id && isTokenFresh(parsed.token)) {
          ApiClient.setToken(parsed.token);
          const validUser: CurrentUser = {
            id: parsed.id,
            email: parsed.email,
            fullName: parsed.fullName,
            role: normalizeRole(parsed.role),
            token: parsed.token,
            refreshToken: parsed.refreshToken,
          };
          setUser(validUser);
          resolveInitialSubject(validUser);
        } else {
          localStorage.removeItem("shms_current_user_v2");
        }
      }
    } catch {
      // Local storage unavailable
    } finally {
      setAuthReady(true);
    }
  }, [resolveInitialSubject]);

  useEffect(() => {
    if (user?.token) {
      ApiClient.setToken(user.token);
      ApiClient.setTokenRefresher(async () => {
        if (!user.refreshToken) {
          clearClientSession();
          return null;
        }
        if (refreshPromiseRef.current) {
          return await refreshPromiseRef.current;
        }
        const pending = (async (): Promise<string | null> => {
          try {
            const res = await fetch(`${getApiBaseUrl()}/auth/refresh`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ refresh_token: user.refreshToken }),
            });
            if (!res.ok) {
              clearClientSession();
              return null;
            }
            const json = await res.json();
            const newToken = json?.data?.access_token as string | undefined;
            const newRefresh = json?.data?.refresh_token as string | undefined;
            if (!newToken) {
              clearClientSession();
              return null;
            }
            const refreshedUser: CurrentUser = {
              ...user,
              token: newToken,
              refreshToken: newRefresh || user.refreshToken,
            };
            ApiClient.setToken(newToken);
            setUser(refreshedUser);
            return newToken;
          } catch {
            return null;
          } finally {
            refreshPromiseRef.current = null;
          }
        })();
        refreshPromiseRef.current = pending;
        return await pending;
      });
      try {
        localStorage.setItem("shms_current_user_v2", JSON.stringify(user));
      } catch {
        // ignore storage errors
      }
    } else {
      ApiClient.setToken(null);
      ApiClient.setTokenRefresher(null);
    }
  }, [user, clearClientSession]);

  const loginWithCredentials = async (contact: string, password: string): Promise<boolean> => {
    try {
      const res = await fetch(`${getApiBaseUrl()}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contact: contact.trim(), password }),
      });
      if (res.ok) {
        const json = await res.json();
        const role = normalizeRole(json.data.role);
        let fullName = json.data.full_name as string | undefined;

        if (!fullName && json.data.access_token) {
          try {
            const profRes = await fetch(`${getApiBaseUrl()}/users/me/profile`, {
              headers: { Authorization: `Bearer ${json.data.access_token}` },
            });
            if (profRes.ok) {
              const profJson = await profRes.json();
              fullName = profJson?.data?.full_name;
            }
          } catch {
            // optional fallback
          }
        }

        const loggedUser: CurrentUser = {
          id: json.data.user_id,
          email: json.data.email || contact.trim(),
          fullName: fullName || contact.trim(),
          role,
          token: json.data.access_token,
          refreshToken: json.data.refresh_token,
        };
        ApiClient.setToken(loggedUser.token);
        setUser(loggedUser);
        await resolveInitialSubject(loggedUser);
        return true;
      }
    } catch (e) {
      console.warn("Login error", e);
    }
    return false;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        activeSubject,
        setActiveSubject,
        loginWithCredentials,
        logout,
        isAdmin: user?.role === "admin",
        isCaretaker: user?.role === "caregiver",
        isFamilyMember: user?.role === "family_member",
        isCandidate: user?.role === "primary_user",
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
