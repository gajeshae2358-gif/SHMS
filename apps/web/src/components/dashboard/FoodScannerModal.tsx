"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import { Camera, X, Utensils, Sparkles, Flame, Upload, Search, Trash2, AlertCircle } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
import { ApiClient } from "@/lib/api";

interface FoodScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

interface AnalyzedItem {
  label: string;
  grams: number;
  portion_confidence?: number;
  recognition_confidence?: number;
  nutrients: {
    kcal: number;
    carbs_g: number;
    protein_g: number;
    fat_g: number;
    fiber_g?: number;
  };
}

interface AnalysisResult {
  meal_type: string;
  analysis_source?: string;
  glycemic_note?: string;
  items: AnalyzedItem[];
  total_estimate: {
    kcal: number;
    carbs_g: number;
    protein_g: number;
    fat_g: number;
    fiber_g?: number;
  };
}

export const FoodScannerModal: React.FC<FoodScannerModalProps> = ({ isOpen, onClose, onSuccess }) => {
  const { t, language } = useTranslation();
  const { user, activeSubject, isCandidate } = useAuth();
  const targetSubjectId = isCandidate && user ? user.id : activeSubject.id;

  const [mode, setMode] = useState<"camera" | "upload" | "search">("search");
  const [mealType, setMealType] = useState<"breakfast" | "lunch" | "dinner" | "snack">("lunch");
  const [foodQuery, setFoodQuery] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalysisResult | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      setError(null);
      setCameraError(null);
    }
    return () => stopCamera();
  }, [isOpen, stopCamera]);

  useEffect(() => {
    if (mode !== "camera") {
      stopCamera();
    }
  }, [mode, stopCamera]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  if (!isOpen) return null;

  const startCamera = async () => {
    setCameraError(null);
    setError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraError("Camera API is unavailable in this browser. Please use Upload Photo or Food AI Search.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });
    } catch (err: any) {
      setCameraError(
        err?.name === "NotAllowedError"
          ? "Camera permission denied. Allow camera access or switch to Upload Photo / Food AI Search."
          : "No active camera detected on this device. You can Upload Photo or use Food AI Search below."
      );
    }
  };

  const handleCapturePhoto = async () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) {
      setCameraError("Camera stream not ready yet.");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    stopCamera();
    if (!blob) {
      setError("Failed to capture photo from camera.");
      return;
    }
    const file = new File([blob], `meal-capture-${Date.now()}.jpg`, { type: "image/jpeg" });
    setSelectedFile(file);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(URL.createObjectURL(file));
    await runImageAnalysis(file);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setSelectedFile(file);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const runImageAnalysis = async (fileToScan?: File) => {
    const targetFile = fileToScan || selectedFile;
    if (!targetFile) {
      setError("Please select or capture a food photo first.");
      return;
    }
    setAnalyzing(true);
    setError(null);
    try {
      const data = await ApiClient.analyzeFoodImage(targetFile, mealType);
      setResult(data);
    } catch (err: any) {
      setError(err?.message || "Failed to analyze food photo.");
    } finally {
      setAnalyzing(false);
    }
  };

  const runTextAnalysis = async (customQuery?: string) => {
    const q = (customQuery ?? foodQuery).trim();
    if (!q) {
      setError("Enter a food or meal description (e.g., 2 Idli, 1 bowl Sambar).");
      return;
    }
    setAnalyzing(true);
    setError(null);
    try {
      const data = await ApiClient.analyzeFoodText(q, mealType, language);
      setResult(data);
    } catch (err: any) {
      setError(err?.message || "Failed to analyze food.");
    } finally {
      setAnalyzing(false);
    }
  };

  const removeAnalyzedItem = (idx: number) => {
    if (!result) return;
    const nextItems = result.items.filter((_, i) => i !== idx);
    const total_estimate = {
      kcal: Math.round(nextItems.reduce((s, it) => s + (it.nutrients.kcal || 0), 0) * 10) / 10,
      carbs_g: Math.round(nextItems.reduce((s, it) => s + (it.nutrients.carbs_g || 0), 0) * 10) / 10,
      protein_g: Math.round(nextItems.reduce((s, it) => s + (it.nutrients.protein_g || 0), 0) * 10) / 10,
      fat_g: Math.round(nextItems.reduce((s, it) => s + (it.nutrients.fat_g || 0), 0) * 10) / 10,
      fiber_g: Math.round(nextItems.reduce((s, it) => s + (it.nutrients.fiber_g || 0), 0) * 10) / 10,
    };
    setResult({ ...result, items: nextItems, total_estimate });
  };

  const handleConfirm = async () => {
    if (!result || result.items.length === 0 || saving) return;
    setSaving(true);
    setError(null);
    try {
      await ApiClient.confirmMeal({
        meal_type: mealType,
        subject_id: targetSubjectId,
        items: result.items,
      });
      setResult(null);
      setFoodQuery("");
      setSelectedFile(null);
      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err?.message || "Failed to log meal.");
    } finally {
      setSaving(false);
    }
  };

  const quickExamples = [
    "2 Idli and Sambar",
    "2 Chapati with Yellow Dal",
    "Curd Rice",
    "Masala Dosa",
    "Oats with Banana",
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 dark:bg-black/75 backdrop-blur-md p-4 animate-in fade-in duration-200">
      <div className="relative w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728] p-6 shadow-2xl glass-card">
        <button
          onClick={() => {
            stopCamera();
            onClose();
          }}
          aria-label="Close modal"
          className="absolute right-4 top-4 rounded-xl p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="flex items-center space-x-3 mb-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 dark:bg-brand-emerald/20 text-emerald-700 dark:text-brand-emerald border border-brand-emerald/30">
            <Utensils className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              {t.quickActions.scanMeal} & Food AI
              <Sparkles className="h-3.5 w-3.5 text-brand-orange" />
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Analyze food by Name, Photo Upload, or Camera (IFCT Carbs & Calories)
            </p>
          </div>
        </div>

        {/* Meal Type Selector */}
        <div className="mb-4 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Meal Type:</span>
          <div className="flex rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 p-0.5">
            {(["breakfast", "lunch", "dinner", "snack"] as const).map((mt) => (
              <button
                key={mt}
                type="button"
                onClick={() => setMealType(mt)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold capitalize transition-all ${
                  mealType === mt
                    ? "bg-white dark:bg-slate-800 text-emerald-700 dark:text-brand-emerald shadow-sm"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                {mt}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="mb-3 flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {!result ? (
          <div className="space-y-4">
            {/* Input Method Switcher */}
            <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 p-1">
              <button
                type="button"
                onClick={() => setMode("search")}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition-all ${
                  mode === "search"
                    ? "bg-white dark:bg-slate-800 text-emerald-700 dark:text-brand-emerald shadow-sm"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                <Search className="h-3.5 w-3.5" />
                <span>Food AI Search</span>
              </button>
              <button
                type="button"
                onClick={() => setMode("upload")}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition-all ${
                  mode === "upload"
                    ? "bg-white dark:bg-slate-800 text-emerald-700 dark:text-brand-emerald shadow-sm"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Upload Photo</span>
              </button>
              <button
                type="button"
                onClick={() => setMode("camera")}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition-all ${
                  mode === "camera"
                    ? "bg-white dark:bg-slate-800 text-emerald-700 dark:text-brand-emerald shadow-sm"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                <Camera className="h-3.5 w-3.5" />
                <span>Camera</span>
              </button>
            </div>

            {/* MODE 1: Food AI Text Search (No Picture Required!) */}
            {mode === "search" && (
              <div className="space-y-3">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    runTextAnalysis();
                  }}
                  className="space-y-3"
                >
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Describe Food or Search Dish (no photo needed)
                    </label>
                    <input
                      type="text"
                      value={foodQuery}
                      onChange={(e) => setFoodQuery(e.target.value)}
                      placeholder="e.g. 2 Idli, 1 bowl Sambar, Coconut Chutney or Curd Rice"
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:border-brand-emerald focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {quickExamples.map((ex) => (
                      <button
                        key={ex}
                        type="button"
                        onClick={() => {
                          setFoodQuery(ex);
                          runTextAnalysis(ex);
                        }}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:border-brand-emerald hover:text-emerald-700 dark:hover:text-brand-emerald transition-colors"
                      >
                        {ex}
                      </button>
                    ))}
                  </div>

                  <button
                    type="submit"
                    disabled={analyzing || !foodQuery.trim()}
                    className="w-full rounded-2xl bg-brand-emerald py-3 text-xs font-bold text-slate-950 hover:bg-emerald-400 transition-all active:scale-95 disabled:opacity-50"
                  >
                    {analyzing ? "Analyzing Nutrition & Carbs..." : "Analyze Carbs & Nutrition with Food AI"}
                  </button>
                </form>
              </div>
            )}

            {/* MODE 2: Upload Food Photo */}
            {mode === "upload" && (
              <div className="space-y-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="relative flex flex-col items-center justify-center min-h-[12rem] rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 p-4 text-center cursor-pointer hover:border-brand-emerald transition-colors"
                >
                  {previewUrl ? (
                    <img
                      src={previewUrl}
                      alt="Selected meal preview"
                      className="max-h-40 rounded-xl object-contain mb-2"
                    />
                  ) : (
                    <Upload className="h-9 w-9 text-slate-400 dark:text-slate-500 mb-2" />
                  )}
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {selectedFile ? selectedFile.name : "Click to choose a food photo (JPEG, PNG, WEBP)"}
                  </p>
                  <p className="text-[10px] text-slate-500 mt-1">
                    Or switch to Food AI Search if you don&apos;t have a photo right now
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => runImageAnalysis()}
                  disabled={analyzing || !selectedFile}
                  className="w-full rounded-2xl bg-brand-emerald py-3 text-xs font-bold text-slate-950 hover:bg-emerald-400 transition-all active:scale-95 disabled:opacity-50"
                >
                  {analyzing ? "Analyzing Food Photo..." : "Analyze Uploaded Photo"}
                </button>
              </div>
            )}

            {/* MODE 3: Live Camera Capture */}
            {mode === "camera" && (
              <div className="space-y-3">
                {cameraError && (
                  <div className="rounded-xl border border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
                    {cameraError}
                  </div>
                )}

                <div className="relative flex flex-col items-center justify-center min-h-[13rem] overflow-hidden rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-900 text-center">
                  {cameraActive ? (
                    <video ref={videoRef} autoPlay playsInline muted className="w-full max-h-56 object-cover rounded-xl" />
                  ) : (
                    <div className="p-4">
                      <Camera className="h-10 w-10 text-slate-400 mx-auto mb-2" />
                      <p className="text-xs text-slate-300">Click &quot;Open Camera&quot; to preview and capture your meal</p>
                    </div>
                  )}
                </div>

                {!cameraActive ? (
                  <button
                    type="button"
                    onClick={startCamera}
                    className="w-full rounded-2xl bg-brand-cyan py-3 text-xs font-bold text-slate-950 hover:bg-cyan-400 transition-all"
                  >
                    Open Camera
                  </button>
                ) : (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="flex-1 rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-300"
                    >
                      Stop Camera
                    </button>
                    <button
                      type="button"
                      onClick={handleCapturePhoto}
                      disabled={analyzing}
                      className="flex-1 rounded-2xl bg-brand-emerald py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                    >
                      {analyzing ? "Analyzing..." : "Capture & Analyze"}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          /* Analysis Result */
          <div className="space-y-4">
            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 capitalize">
                  Analyzed {mealType} Meal ({result.analysis_source === "ifct_food_ai" ? "IFCT Food AI" : result.analysis_source || "Food AI"})
                </span>
                <span className="flex items-center gap-1 text-xs font-black text-slate-900 dark:text-white">
                  <Flame className="h-3.5 w-3.5 text-brand-orange" />
                  {result.total_estimate.kcal} kcal
                </span>
              </div>
              {result.glycemic_note && (
                <p className="text-[11px] text-emerald-800 dark:text-emerald-300 mt-1">{result.glycemic_note}</p>
              )}
            </div>

            {/* Itemized ingredients */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3.5 space-y-2 text-xs">
              <h4 className="font-bold text-slate-900 dark:text-white text-[11px]">Identified Items ({result.items.length}):</h4>
              {result.items.map((it, idx) => (
                <div key={idx} className="flex items-center justify-between gap-2 text-slate-700 dark:text-slate-300">
                  <div className="min-w-0">
                    <span className="font-medium block truncate">• {it.label} ({it.grams}g)</span>
                    <span className="text-[10px] text-slate-500">
                      Carbs {it.nutrients.carbs_g}g • Protein {it.nutrients.protein_g}g • Fat {it.nutrients.fat_g}g
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-semibold">{it.nutrients.kcal} kcal</span>
                    <button
                      type="button"
                      onClick={() => removeAnalyzedItem(idx)}
                      aria-label={`Remove ${it.label}`}
                      className="rounded-lg p-1 text-rose-600 dark:text-rose-400 hover:bg-rose-500/15"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Macro preview */}
            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900/80 p-2 border border-slate-200 dark:border-slate-800">
                <span className="block text-[10px] text-slate-600 dark:text-slate-400">Carbs</span>
                <span className="font-black text-emerald-700 dark:text-brand-emerald">{result.total_estimate.carbs_g}g</span>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900/80 p-2 border border-slate-200 dark:border-slate-800">
                <span className="block text-[10px] text-slate-600 dark:text-slate-400">Protein</span>
                <span className="font-black text-cyan-700 dark:text-brand-cyan">{result.total_estimate.protein_g}g</span>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900/80 p-2 border border-slate-200 dark:border-slate-800">
                <span className="block text-[10px] text-slate-600 dark:text-slate-400">Fat</span>
                <span className="font-black text-orange-700 dark:text-brand-orange">{result.total_estimate.fat_g}g</span>
              </div>
            </div>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setResult(null)}
                className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                Analyze Another
              </button>
              <button
                type="button"
                disabled={saving || result.items.length === 0}
                onClick={handleConfirm}
                className="flex-1 rounded-xl bg-brand-orange py-2.5 text-xs font-bold text-white hover:bg-orange-500 transition-all active:scale-95 disabled:opacity-50"
              >
                {saving ? "Logging Meal..." : "Log to Daily Nutrition"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
