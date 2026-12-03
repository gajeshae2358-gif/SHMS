"use client";

import React, { useState, useEffect, useCallback } from "react";
import { ShieldAlert, PhoneCall, MapPin, X, CheckCircle, AlertTriangle } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { ApiClient } from "@/lib/api";

interface EmergencySOSModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const EmergencySOSModal: React.FC<EmergencySOSModalProps> = ({ isOpen, onClose }) => {
  const { t } = useTranslation();
  const [countdown, setCountdown] = useState(5);
  const [isDispatched, setIsDispatched] = useState(false);
  const [sending, setSending] = useState(false);
  const [sosId, setSosId] = useState<string | null>(null);
  const [deliveries, setDeliveries] = useState<Array<{ contact_id: string; name: string; channel: string; status: string }>>([]);
  const [callNumber, setCallNumber] = useState("112");
  const [coords, setCoords] = useState<{ lat?: number; lng?: number; accuracy?: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const triggerDispatch = useCallback(async () => {
    setIsDispatched(true);
    setSending(true);
    setError(null);

    let geo: { lat?: number; lng?: number; accuracy?: number } = {};
    if (typeof navigator !== "undefined" && navigator.geolocation) {
      geo = await new Promise((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) =>
            resolve({
              lat: Number(pos.coords.latitude.toFixed(5)),
              lng: Number(pos.coords.longitude.toFixed(5)),
              accuracy: Math.round(pos.coords.accuracy),
            }),
          () => resolve({}),
          { timeout: 1500 }
        );
      });
    }
    setCoords(geo.lat !== undefined ? geo : null);

    try {
      const res = await ApiClient.triggerSOS(geo);
      const data = res?.data;
      setSosId(data?.sos_id || null);
      setDeliveries(Array.isArray(data?.deliveries) ? data.deliveries : []);
      setCallNumber(data?.emergency_call_number || "112");
    } catch (err: any) {
      setError(err?.message || "Failed to reach Emergency SOS API. Call emergency services directly.");
      setSosId(null);
      setDeliveries([]);
    } finally {
      setSending(false);
    }
  }, []);

  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (isOpen && !isDispatched) {
      setCountdown(5);
      setError(null);
      timer = setInterval(() => {
        setCountdown((prev) => {
          if (prev <= 1) {
            clearInterval(timer);
            triggerDispatch();
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [isOpen, isDispatched, triggerDispatch]);

  const handleManualCancel = async () => {
    if (sosId) {
      try {
        await ApiClient.cancelSOS(sosId);
      } catch {
        // close cleanly
      }
    }
    setIsDispatched(false);
    setSosId(null);
    setDeliveries([]);
    setError(null);
    setCountdown(5);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 dark:bg-black/80 backdrop-blur-xl p-4 animate-in fade-in duration-200">
      <div className="relative w-full max-w-lg rounded-3xl border border-red-500/60 bg-gradient-to-b from-rose-50 via-white to-slate-50 dark:from-[#1E0E14] dark:via-[#101728] dark:to-[#0A0E19] p-6 shadow-2xl dark:shadow-red-950/80">
        <button
          onClick={handleManualCancel}
          aria-label="Close emergency modal"
          className="absolute right-4 top-4 rounded-xl p-2 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="flex flex-col items-center text-center">
          <div className="flex h-20 w-20 items-center justify-center rounded-3xl bg-red-100 dark:bg-red-600/20 border-2 border-red-500 text-red-600 dark:text-red-500 shadow-lg shadow-red-900/20 dark:shadow-red-900/50 glow-crimson animate-pulse">
            <ShieldAlert className="h-10 w-10" />
          </div>

          <h2 className="mt-4 text-xl font-black tracking-wide text-slate-900 dark:text-white">
            {t.sos.modalTitle}
          </h2>

          {!isDispatched ? (
            <div className="mt-3 w-full">
              <p className="text-sm font-semibold text-rose-700 dark:text-rose-300">
                {t.sos.countdownMsg.replace("{s}", countdown.toString())}
              </p>

              <div className="my-6 flex justify-center">
                <div className="relative flex h-24 w-24 items-center justify-center rounded-full border-4 border-red-500/40 bg-red-100 dark:bg-red-950/30">
                  <span className="text-4xl font-black text-red-900 dark:text-white">{countdown}</span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  onClick={handleManualCancel}
                  className="flex-1 rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 py-3 text-sm font-bold text-slate-800 dark:text-white hover:bg-slate-200 dark:hover:bg-slate-700 transition-all active:scale-95"
                >
                  {t.sos.cancelBtn}
                </button>
                <button
                  onClick={triggerDispatch}
                  className="flex-1 rounded-2xl bg-red-600 py-3 text-sm font-bold text-white hover:bg-red-500 shadow-lg shadow-red-900/30 transition-all active:scale-95"
                >
                  {t.sos.confirmBtn}
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-4 w-full text-left space-y-4">
              {sending ? (
                <div className="rounded-2xl border border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 p-4 text-xs font-semibold text-amber-800 dark:text-amber-200">
                  Dispatching Emergency SOS to backend...
                </div>
              ) : error ? (
                <div className="rounded-2xl border border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 p-4 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              ) : (
                <div className="rounded-2xl border border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 p-4">
                  <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-bold text-sm">
                    <CheckCircle className="h-5 w-5" />
                    <span>{t.sos.dispatchedMsg}</span>
                  </div>
                  {sosId && (
                    <span className="mt-1 block text-[11px] font-mono text-slate-600 dark:text-slate-400">
                      SOS Reference: {sosId}
                    </span>
                  )}
                  {coords && coords.lat !== undefined && coords.lng !== undefined && (
                    <div className="mt-2 text-xs text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <MapPin className="h-4 w-4 text-brand-orange" />
                      <span>
                        GPS: {coords.lat}°, {coords.lng}° {coords.accuracy ? `(±${coords.accuracy}m)` : ""}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {!sending && !error && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4 text-xs">
                  <h4 className="font-bold text-slate-900 dark:text-white mb-2">Emergency Contacts Notified:</h4>
                  {deliveries.length === 0 ? (
                    <p className="text-slate-600 dark:text-slate-400">
                      No personal emergency contacts configured yet. Add contacts in Settings.
                    </p>
                  ) : (
                    <div className="space-y-1.5 text-slate-700 dark:text-slate-300">
                      {deliveries.map((d) => (
                        <div key={d.contact_id} className="flex justify-between items-center">
                          <span>{d.name}</span>
                          <span className="text-emerald-700 dark:text-emerald-400 font-semibold uppercase">
                            {d.channel}: {d.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Direct Ambulance / Emergency Dial */}
              <div className="rounded-2xl border border-red-500/30 bg-red-50 dark:bg-red-950/30 p-4 flex items-center justify-between">
                <div>
                  <span className="block text-xs font-bold text-red-700 dark:text-red-300">{t.sos.ambulanceNum}</span>
                  <span className="text-[11px] text-slate-600 dark:text-slate-400">Emergency Medical Service ({callNumber})</span>
                </div>
                <a
                  href={`tel:${callNumber}`}
                  className="flex items-center gap-1.5 rounded-xl bg-red-600 px-3 py-2 text-xs font-bold text-white hover:bg-red-500 transition-all"
                >
                  <PhoneCall className="h-3.5 w-3.5" />
                  <span>Call {callNumber}</span>
                </a>
              </div>

              <button
                onClick={handleManualCancel}
                className="w-full rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/80 py-3 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-all"
              >
                {sosId ? "Cancel / Dismiss SOS Window" : "Close"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
