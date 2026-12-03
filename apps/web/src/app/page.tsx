"use client";

import React, { useState, useEffect, useCallback } from "react";
import { Sidebar } from "@/components/layout/Sidebar";
import { Header } from "@/components/layout/Header";
import { VitalsGrid } from "@/components/dashboard/VitalsGrid";
import { InteractiveTrends } from "@/components/dashboard/InteractiveTrends";
import { MedicationWidget } from "@/components/dashboard/MedicationWidget";
import { NutritionWidget } from "@/components/dashboard/NutritionWidget";
import { EmergencySOSModal } from "@/components/dashboard/EmergencySOSModal";
import { AiChatDrawer } from "@/components/dashboard/AiChatDrawer";
import { ManualVitalModal } from "@/components/dashboard/ManualVitalModal";
import { FoodScannerModal } from "@/components/dashboard/FoodScannerModal";
import { LoginModal } from "@/components/dashboard/LoginModal";
import { ApiClient } from "@/lib/api";
import { VitalSummary } from "@/lib/types";
import { useAuth } from "@/lib/auth";

// Menu Views
import { PatientsView } from "@/components/views/PatientsView";
import { LiveMonitorView } from "@/components/views/LiveMonitorView";
import { ReportsView } from "@/components/views/ReportsView";
import { AlertsView } from "@/components/views/AlertsView";
import { DevicesView } from "@/components/views/DevicesView";
import { AssistantView } from "@/components/views/AssistantView";
import { NutritionView } from "@/components/views/NutritionView";
import { MedicationsView } from "@/components/views/MedicationsView";
import { SettingsView } from "@/components/views/SettingsView";
import { AdminView } from "@/components/views/AdminView";

export default function DashboardPage() {
  const { user, authReady, activeSubject, isAdmin, isCaretaker } = useAuth();
  const [activeTab, setActiveTab] = useState("dashboard");
  const [summary, setSummary] = useState<VitalSummary | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [selectedMetric, setSelectedMetric] = useState("heart_rate");
  const [alertCount, setAlertCount] = useState(0);

  // Modals state
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sosOpen, setSosOpen] = useState(false);
  const [aiChatOpen, setAiChatOpen] = useState(false);
  const [recordVitalOpen, setRecordVitalOpen] = useState(false);
  const [foodScannerOpen, setFoodScannerOpen] = useState(false);
  const [nutritionRefreshKey, setNutritionRefreshKey] = useState(0);
  const [loginModalOpen, setLoginModalOpen] = useState(false);

  // Restrict Admin Console & Patients tab if role changes
  useEffect(() => {
    if (!isAdmin && activeTab === "admin") {
      setActiveTab("dashboard");
    }
    if (!isAdmin && !isCaretaker && activeTab === "patients") {
      setActiveTab("dashboard");
    }
  }, [isAdmin, isCaretaker, activeTab]);

  // Prompt login when signed out (wait for storage check cleanly)
  useEffect(() => {
    if (!authReady) return;
    if (user === null) {
      setLoginModalOpen(true);
    } else {
      setLoginModalOpen(false);
    }
  }, [authReady, user]);

  const loadData = useCallback(() => {
    if (!user?.token) {
      setSummary(null);
      setSummaryError(null);
      setAlertCount(0);
      return;
    }
    if (activeSubject.id) {
      ApiClient.fetchDailySummary(activeSubject.id)
        .then((data) => {
          setSummary(data);
          setSummaryError(null);
        })
        .catch((err: any) => {
          setSummary(null);
          setSummaryError(err?.message || "Failed to load daily vitals summary.");
        });
    } else {
      setSummary(null);
      setSummaryError(null);
    }
    Promise.all([ApiClient.fetchAlerts(), ApiClient.fetchNotifications()]).then(
      ([alerts, notifications]) => {
        const openAlerts = Array.isArray(alerts)
          ? alerts.filter((a: any) => a.status === "open")
          : [];
        const alertIds = new Set(openAlerts.map((a: any) => a.id));
        const extraUnreadNotifs = Array.isArray(notifications)
          ? notifications.filter((n: any) => !n.read_at && !alertIds.has(n.payload?.alert_id))
          : [];
        setAlertCount(openAlerts.length + extraUnreadNotifs.length);
      }
    );
  }, [user?.token, activeSubject.id]);

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 30000);
    return () => clearInterval(interval);
  }, [loadData]);

  const renderActiveView = () => {
    switch (activeTab) {
      case "patients":
        return (isAdmin || isCaretaker) ? (
          <PatientsView onSelectCandidate={() => setActiveTab("dashboard")} />
        ) : null;
      case "live":
        return <LiveMonitorView />;
      case "reports":
        return <ReportsView />;
      case "alerts":
        return <AlertsView onAlertsChanged={loadData} />;
      case "devices":
        return (
          <DevicesView
            subjectId={activeSubject.id}
            subjectName={activeSubject.fullName}
            onTelemetrySynced={loadData}
          />
        );
      case "assistant":
        return <AssistantView onOpenSOS={() => setSosOpen(true)} />;
      case "nutrition":
        return <NutritionView onOpenScanFood={() => setFoodScannerOpen(true)} refreshKey={nutritionRefreshKey} />;
      case "medications":
        return <MedicationsView />;
      case "settings":
        return <SettingsView />;
      case "admin":
        return isAdmin ? <AdminView /> : null;
      case "dashboard":
      default:
        return (
          <>
            {/* Core Health Metrics Grid */}
            <section>
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                  Live Vital Telemetry
                </h2>
                <span className="text-[11px] text-slate-500 font-medium">
                  Auto-sync active via Android Health Connect
                </span>
              </div>
              {summaryError && (
                <div className="mb-3 rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
                  {summaryError}
                </div>
              )}
              <VitalsGrid
                summary={summary}
                onSelectMetric={(m) => setSelectedMetric(m)}
              />
            </section>

            {/* Interactive Trends (Line Chart + Accessible Table) */}
            <section>
              <InteractiveTrends initialMetric={selectedMetric} />
            </section>

            {/* Lower Grid: Medications & Nutrition */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <MedicationWidget onManageClick={() => setActiveTab("medications")} />
              <NutritionWidget refreshKey={nutritionRefreshKey} onManageClick={() => setActiveTab("nutrition")} />
            </div>
          </>
        );
    }
  };

  return (
    <div className="flex min-h-screen bg-[#F4F6FB] text-slate-900 dark:bg-[#0A0E19] dark:text-slate-100 transition-colors duration-200">
      {/* Sidebar Navigation */}
      <Sidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onOpenSOS={() => setSosOpen(true)}
        onOpenLogin={() => setLoginModalOpen(true)}
        alertCount={alertCount}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col overflow-x-hidden">
        <Header
          onOpenNotifications={() => setActiveTab("alerts")}
          onOpenProfile={() => setLoginModalOpen(true)}
          onToggleSidebar={() => setMobileMenuOpen((prev) => !prev)}
          onSelectPatient={() => setActiveTab("dashboard")}
          alertCount={alertCount}
        />

        <main className="flex-1 space-y-6 p-6 md:p-8 max-w-[1600px] w-full mx-auto">
          {renderActiveView()}
        </main>
      </div>

      {/* Modals & Slide-outs */}
      <LoginModal
        isOpen={loginModalOpen}
        onClose={() => setLoginModalOpen(false)}
      />

      <EmergencySOSModal
        isOpen={sosOpen}
        onClose={() => setSosOpen(false)}
      />

      <AiChatDrawer
        isOpen={aiChatOpen}
        onClose={() => setAiChatOpen(false)}
        onOpenSOS={() => {
          setAiChatOpen(false);
          setSosOpen(true);
        }}
      />

      <ManualVitalModal
        isOpen={recordVitalOpen}
        onClose={() => setRecordVitalOpen(false)}
        onSuccess={loadData}
      />

      <FoodScannerModal
        isOpen={foodScannerOpen}
        onClose={() => setFoodScannerOpen(false)}
        onSuccess={() => {
          setNutritionRefreshKey((k) => k + 1);
          loadData();
        }}
      />
    </div>
  );
}
