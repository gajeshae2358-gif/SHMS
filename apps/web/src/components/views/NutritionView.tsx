"use client";

import React, { useState, useEffect, useCallback } from "react";
import { Utensils, Camera, Search, Apple, Sparkles } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
import { ApiClient } from "@/lib/api";
import { FoodCatalogItem } from "@/lib/types";

interface NutritionViewProps {
  onOpenScanFood: () => void;
  refreshKey?: number;
}

export const NutritionView: React.FC<NutritionViewProps> = ({ onOpenScanFood, refreshKey = 0 }) => {
  const { language } = useTranslation();
  const { user, activeSubject, isCandidate } = useAuth();
  const targetSubjectId = isCandidate && user ? user.id : activeSubject.id;

  const [search, setSearch] = useState("");
  const [aiQuery, setAiQuery] = useState("");
  const [aiResult, setAiResult] = useState<any | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [dailyTotals, setDailyTotals] = useState<{
    calories: number;
    carbs_g: number;
    protein_g: number;
    fat_g: number;
  } | null>(null);
  const [dailyGoals, setDailyGoals] = useState<{
    calories?: number;
    carbs_g?: number;
    protein_g?: number;
    fat_g?: number;
  } | null>(null);
  const [loggedMeals, setLoggedMeals] = useState<any[]>([]);
  const [catalogFoods, setCatalogFoods] = useState<FoodCatalogItem[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);

  const loadNutrition = useCallback(async () => {
    if (!user?.token || !targetSubjectId) return;
    try {
      const [daily, meals] = await Promise.all([
        ApiClient.fetchDailyNutrition(targetSubjectId),
        ApiClient.fetchMeals(targetSubjectId),
      ]);
      if (daily?.totals) setDailyTotals(daily.totals);
      if (daily?.goals) setDailyGoals(daily.goals);
      setLoggedMeals(Array.isArray(meals) ? meals : []);
    } catch (err: any) {
      setAiError(err?.message || "Failed to load nutrition data.");
    }
  }, [user?.token, targetSubjectId]);

  useEffect(() => {
    loadNutrition();
  }, [loadNutrition, refreshKey]);

  useEffect(() => {
    let active = true;
    setCatalogLoading(true);
    ApiClient.searchFoods(search, language)
      .then((list) => {
        if (active) setCatalogFoods(list);
      })
      .catch(() => {
        if (active) setCatalogFoods([]);
      })
      .finally(() => {
        if (active) setCatalogLoading(false);
      });
    return () => {
      active = false;
    };
  }, [search, language]);

  const handleQuickFoodAi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiQuery.trim() || aiLoading) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await ApiClient.analyzeFoodText(aiQuery.trim(), "lunch", language);
      setAiResult(res);
    } catch (err: any) {
      setAiError(err?.message || "Could not analyze dish.");
      setAiResult(null);
    } finally {
      setAiLoading(false);
    }
  };

  const handleLogQuickResult = async () => {
    if (!aiResult?.items?.length) return;
    try {
      await ApiClient.confirmMeal({
        meal_type: "lunch",
        subject_id: targetSubjectId,
        items: aiResult.items,
      });
      setAiResult(null);
      setAiQuery("");
      await loadNutrition();
    } catch (err: any) {
      setAiError(err?.message || "Failed to log meal.");
    }
  };

  const kcalNow = dailyTotals ? dailyTotals.calories : 0;
  const carbsNow = dailyTotals ? dailyTotals.carbs_g : 0;
  const proteinNow = dailyTotals ? dailyTotals.protein_g : 0;
  const fatNow = dailyTotals ? dailyTotals.fat_g : 0;
  const calTarget = dailyGoals?.calories || 2000;
  const calPct = Math.min(100, Math.round((kcalNow / calTarget) * 100));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Utensils className="h-5 w-5 text-emerald-700 dark:text-brand-emerald" />
            Indian Food & Nutrition Ledger (NIN IFCT 2017)
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            Nutritional decomposition tailored to South Indian diets with glycemic management
          </p>
        </div>
        <button
          onClick={onOpenScanFood}
          className="mt-3 sm:mt-0 flex items-center gap-1.5 rounded-xl bg-brand-emerald px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 transition-all shadow"
        >
          <Camera className="h-4 w-4" />
          <span>Food AI (Camera / Photo / Search)</span>
        </button>
      </div>

      {/* Inline Food AI Nutrition & Carbs Lookup (works without a photo!) */}
      <div className="rounded-2xl border border-emerald-500/30 bg-white dark:bg-[#101728]/90 p-5 glass-card space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-brand-orange" />
            Food AI Carbs & Nutrition Search (No Photo Required)
          </h3>
        </div>
        <form onSubmit={handleQuickFoodAi} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={aiQuery}
            onChange={(e) => setAiQuery(e.target.value)}
            placeholder="Type any meal or dish (e.g. 2 Idli, 1 bowl Sambar, Curd Rice, 2 Chapati with Dal)..."
            className="flex-1 rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3.5 py-2 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:border-brand-emerald focus:outline-none"
          />
          <button
            type="submit"
            disabled={aiLoading || !aiQuery.trim()}
            className="rounded-xl bg-brand-emerald px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 transition-all disabled:opacity-50"
          >
            {aiLoading ? "Analyzing..." : "Analyze Carbs & Nutrition"}
          </button>
        </form>

        {aiError && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {aiError}
          </div>
        )}

        {aiResult && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-emerald-800 dark:text-emerald-300">
                Total: {aiResult.total_estimate.kcal} kcal • Carbs {aiResult.total_estimate.carbs_g}g • Protein {aiResult.total_estimate.protein_g}g • Fat {aiResult.total_estimate.fat_g}g
              </span>
              <button
                type="button"
                onClick={handleLogQuickResult}
                className="rounded-lg bg-brand-orange px-3 py-1 text-[11px] font-bold text-white hover:bg-orange-500"
              >
                + Log to Today
              </button>
            </div>
            <div className="space-y-1 text-slate-700 dark:text-slate-300">
              {aiResult.items.map((it: any, idx: number) => (
                <div key={idx} className="flex justify-between">
                  <span>• {it.label} ({it.grams}g)</span>
                  <span>{it.nutrients.kcal} kcal • {it.nutrients.carbs_g}g carbs</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Caloric & Macronutrient Overview */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/90 p-5 glass-card">
          <span className="text-xs text-slate-600 dark:text-slate-400 font-medium">Daily Calorie Target</span>
          <div className="flex items-baseline space-x-1 mt-1">
            <span className="text-2xl font-black text-slate-900 dark:text-white">{kcalNow}</span>
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">/ {calTarget} kcal</span>
          </div>
          <div className="mt-3 h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${calPct}%` }} />
          </div>
        </div>

        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-5 glass-card">
          <span className="text-xs text-emerald-700 dark:text-emerald-300 font-medium">Carbohydrates</span>
          <div className="flex items-baseline space-x-1 mt-1">
            <span className="text-2xl font-black text-slate-900 dark:text-white">{carbsNow}g</span>
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">/ 220g max</span>
          </div>
          <span className="text-[10px] text-emerald-700 dark:text-emerald-400 mt-2 block">Optimal for glycemic stability</span>
        </div>

        <div className="rounded-2xl border border-cyan-500/30 bg-cyan-500/10 p-5 glass-card">
          <span className="text-xs text-cyan-700 dark:text-cyan-300 font-medium">Dietary Protein</span>
          <div className="flex items-baseline space-x-1 mt-1">
            <span className="text-2xl font-black text-slate-900 dark:text-white">{proteinNow}g</span>
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">/ 60g goal</span>
          </div>
          <span className="text-[10px] text-cyan-700 dark:text-cyan-400 mt-2 block">Pulse & curd sources verified</span>
        </div>

        <div className="rounded-2xl border border-orange-500/30 bg-orange-500/10 p-5 glass-card">
          <span className="text-xs text-orange-700 dark:text-orange-300 font-medium">Dietary Fats</span>
          <div className="flex items-baseline space-x-1 mt-1">
            <span className="text-2xl font-black text-slate-900 dark:text-white">{fatNow}g</span>
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">/ 45g limit</span>
          </div>
          <span className="text-[10px] text-orange-700 dark:text-orange-400 mt-2 block">Low saturated fats</span>
        </div>
      </div>

      {loggedMeals.length > 0 && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/90 p-5 glass-card space-y-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Logged Meals</h3>
          <div className="space-y-2 text-xs">
            {loggedMeals.slice(0, 5).map((m: any) => (
              <div key={m.id} className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-3.5 py-2.5">
                <div>
                  <span className="font-bold text-slate-900 dark:text-white capitalize">{m.meal_type}: </span>
                  <span className="text-slate-700 dark:text-slate-300">
                    {(m.items || []).map((it: any) => it.label).join(", ")}
                  </span>
                </div>
                <span className="font-bold text-orange-700 dark:text-brand-orange">
                  {m.total_estimate?.kcal ?? 0} kcal • {m.total_estimate?.carbs_g ?? 0}g carbs
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* IFCT Indian Food Database Search */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/90 p-5 glass-card">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Apple className="h-4 w-4 text-orange-700 dark:text-brand-orange" />
            Search Indian Food Composition Database
          </h3>
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
            <input
              type="text"
              placeholder="Search Idli, Roti, Dal, Sambar..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 w-full rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 pl-8 pr-3 text-xs text-slate-900 dark:text-white placeholder-slate-500 focus:border-brand-emerald focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-4 py-2 font-semibold">Indian Dish</th>
                <th className="px-4 py-2 font-semibold">Portion Size</th>
                <th className="px-4 py-2 font-semibold">Calories</th>
                <th className="px-4 py-2 font-semibold">Carbs</th>
                <th className="px-4 py-2 font-semibold">Protein</th>
                <th className="px-4 py-2 font-semibold">Fat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 text-slate-700 dark:text-slate-300">
              {catalogLoading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-4 text-center text-slate-500">Searching food database...</td>
                </tr>
              ) : catalogFoods.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-4 text-center text-slate-500">No matching foods found in catalog.</td>
                </tr>
              ) : (
                catalogFoods.map((f) => (
                  <tr key={f.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 font-bold text-slate-900 dark:text-white">{f.name}</td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">100g ({f.source})</td>
                    <td className="px-4 py-2.5 font-bold text-orange-700 dark:text-brand-orange">{f.per_100g?.kcal ?? 0} kcal</td>
                    <td className="px-4 py-2.5 text-emerald-700 dark:text-emerald-400">{f.per_100g?.carbs_g ?? 0}g</td>
                    <td className="px-4 py-2.5 text-cyan-700 dark:text-cyan-400">{f.per_100g?.protein_g ?? 0}g</td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">{f.per_100g?.fat_g ?? 0}g</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

