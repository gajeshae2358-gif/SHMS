"use client";

import React, { useState, useEffect, useCallback } from "react";
import { Utensils, Flame } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
import { ApiClient } from "@/lib/api";

interface NutritionWidgetProps {
  refreshKey?: number;
  onManageClick?: () => void;
}

export const NutritionWidget: React.FC<NutritionWidgetProps> = ({ refreshKey = 0, onManageClick }) => {
  const { t } = useTranslation();
  const { user, activeSubject, isCandidate } = useAuth();
  const subjectId = isCandidate && user ? user.id : activeSubject.id;

  const [totals, setTotals] = useState<{
    calories: number;
    carbs_g: number;
    protein_g: number;
    fat_g: number;
  }>({ calories: 0, carbs_g: 0, protein_g: 0, fat_g: 0 });
  const [goals, setGoals] = useState<{
    calories: number;
    carbs_g: number;
    protein_g: number;
    fat_g: number;
  }>({ calories: 2000, carbs_g: 250, protein_g: 60, fat_g: 65 });
  const [meals, setMeals] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadWidget = useCallback(async () => {
    if (!user?.token || !subjectId) return;
    setLoading(true);
    setError(null);
    try {
      const [daily, mealList] = await Promise.all([
        ApiClient.fetchDailyNutrition(subjectId),
        ApiClient.fetchMeals(subjectId),
      ]);
      if (daily?.totals) setTotals(daily.totals);
      if (daily?.goals) setGoals({ ...{ calories: 2000, carbs_g: 250, protein_g: 60, fat_g: 65 }, ...daily.goals });
      setMeals(Array.isArray(mealList) ? mealList : []);
    } catch (err: any) {
      setError(err?.message || "Failed to load nutrition summary.");
    } finally {
      setLoading(false);
    }
  }, [user?.token, subjectId]);

  useEffect(() => {
    loadWidget();
  }, [loadWidget, refreshKey]);

  const calGoal = goals.calories || 2000;
  const calPct = Math.min(100, Math.round((totals.calories / calGoal) * 100));

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101728]/90 p-5 glass-card shadow-card">
      <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800/80 pb-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Utensils className="h-4 w-4 text-emerald-700 dark:text-brand-emerald" />
          {t.nutrition.title}
        </h3>
        <span className="flex items-center gap-1 text-[11px] font-bold text-orange-700 dark:text-brand-orange">
          <Flame className="h-3.5 w-3.5" />
          {totals.calories} / {calGoal} kcal
        </span>
      </div>

      {error && (
        <div className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-[11px] text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Calorie progress bar */}
      <div className="mt-4">
        <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-400 mb-1.5">
          <span>Daily Intake: {calPct}%</span>
          <span>Target: {calGoal} kcal</span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
          <div
            className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-teal-400 to-emerald-400"
            style={{ width: `${calPct}%` }}
          />
        </div>
      </div>

      {/* Macro breakdown */}
      <div className="mt-4 grid grid-cols-3 gap-2">
        <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800/80 p-2.5 text-center">
          <span className="block text-[10px] text-slate-600 dark:text-slate-400">{t.nutrition.carbs}</span>
          <span className="block text-xs font-black text-emerald-700 dark:text-brand-emerald mt-0.5">{totals.carbs_g}g</span>
          <span className="text-[9px] text-slate-500">Goal: {goals.carbs_g || 250}g</span>
        </div>
        <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800/80 p-2.5 text-center">
          <span className="block text-[10px] text-slate-600 dark:text-slate-400">{t.nutrition.protein}</span>
          <span className="block text-xs font-black text-cyan-700 dark:text-brand-cyan mt-0.5">{totals.protein_g}g</span>
          <span className="text-[9px] text-slate-500">Goal: {goals.protein_g || 60}g</span>
        </div>
        <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800/80 p-2.5 text-center">
          <span className="block text-[10px] text-slate-600 dark:text-slate-400">{t.nutrition.fat}</span>
          <span className="block text-xs font-black text-orange-700 dark:text-brand-orange mt-0.5">{totals.fat_g}g</span>
          <span className="text-[9px] text-slate-500">Goal: {goals.fat_g || 65}g</span>
        </div>
      </div>

      {/* Recent Meal Logs */}
      <div className="mt-4 space-y-2">
        {loading && meals.length === 0 ? (
          <p className="text-xs text-slate-500 text-center py-2">Loading meal logs...</p>
        ) : meals.length === 0 ? (
          <p className="text-xs text-slate-500 text-center py-2">No meals logged today yet.</p>
        ) : (
          meals.slice(0, 2).map((m: any) => (
            <div
              key={m.id}
              className="flex items-center justify-between rounded-lg bg-slate-50 dark:bg-slate-900/40 border border-slate-200/70 dark:border-transparent p-2 text-xs"
            >
              <div className="min-w-0 pr-2">
                <span className="font-semibold text-slate-900 dark:text-slate-200 truncate block">
                  {(m.items || []).map((it: any) => it.label).join(", ") || m.meal_type}
                </span>
                <span className="block text-[10px] text-slate-600 dark:text-slate-400 capitalize">
                  {m.meal_type} • {m.eaten_at ? new Date(m.eaten_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""}
                </span>
              </div>
              <span className="font-bold text-slate-800 dark:text-slate-300 shrink-0">
                {m.total_estimate?.kcal ?? 0} kcal
              </span>
            </div>
          ))
        )}
      </div>

      {onManageClick && (
        <div className="mt-3 pt-2 border-t border-slate-200 dark:border-slate-800/60 text-right">
          <button
            type="button"
            onClick={onManageClick}
            className="text-[11px] font-semibold text-emerald-700 dark:text-brand-emerald hover:underline"
          >
            Open Nutrition Ledger
          </button>
        </div>
      )}
    </div>
  );
};
