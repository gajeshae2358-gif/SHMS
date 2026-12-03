import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  RefreshControl,
} from "react-native";
import { Heart, Droplets, Activity, Gauge, ShieldAlert, Sparkles, Plus, Pill } from "lucide-react-native";
import { HealthBridge } from "../modules/health/HealthBridge";

export const DashboardScreen = ({ navigation }: any) => {
  const [refreshing, setRefreshing] = useState(false);
  const [vitals, setVitals] = useState({
    hr: 74,
    spo2: 98,
    bp: "128/82",
    glucose: 115,
  });

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      const avail = await HealthBridge.checkAvailability();
      if (avail === "AVAILABLE") {
        const res = await HealthBridge.fetchHealthConnectTelemetry(
          new Date(Date.now() - 3600000).toISOString(),
          new Date().toISOString(),
          ["heart_rate", "spo2", "bp", "glucose"]
        );
        const hrRecord = res.records.find((r) => r.metric === "heart_rate");
        if (hrRecord && typeof hrRecord.value === "number") {
          setVitals((prev) => ({ ...prev, hr: hrRecord.value as number }));
        }
      }
    } catch {
      // Native Health Connect requires Expo Development Build; keep UI non-crashing
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0A0E19" />
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#FF7A1A" />}
      >
        {/* Header Profile Pill */}
        <View style={styles.header}>
          <View>
            <Text style={styles.greeting}>ANTIGRAVITY HEALTH AI</Text>
            <Text style={styles.patientName}>Meenakshi Ammal (72 yrs)</Text>
          </View>
          <View style={styles.statusBadge}>
            <View style={styles.statusDot} />
            <Text style={styles.statusText}>LIVE SYNC</Text>
          </View>
        </View>

        {/* SOS Alert Action Card */}
        <TouchableOpacity
          style={styles.sosBanner}
          onPress={() => navigation.navigate("Emergency")}
          activeOpacity={0.85}
        >
          <View style={styles.sosIconWrapper}>
            <ShieldAlert color="#FFFFFF" size={24} />
          </View>
          <View style={styles.sosTextWrapper}>
            <Text style={styles.sosTitle}>EMERGENCY SOS PROTECT</Text>
            <Text style={styles.sosSubtitle}>Direct 108 Dispatch • Zero AI Dependency</Text>
          </View>
        </TouchableOpacity>

        {/* Core Vitals 2x2 Grid */}
        <Text style={styles.sectionTitle}>CURRENT VITALS</Text>
        <View style={styles.grid}>
          {/* Heart Rate */}
          <View style={[styles.card, { borderColor: "#FF4D6D60" }]}>
            <View style={styles.cardHeader}>
              <Heart color="#FF4D6D" size={20} />
              <Text style={[styles.pill, { color: "#FF4D6D" }]}>NORMAL</Text>
            </View>
            <Text style={styles.metricLabel}>Heart Rate</Text>
            <View style={styles.valRow}>
              <Text style={styles.valNum}>{vitals.hr}</Text>
              <Text style={styles.valUnit}>BPM</Text>
            </View>
          </View>

          {/* Blood Oxygen */}
          <View style={[styles.card, { borderColor: "#22D3EE60" }]}>
            <View style={styles.cardHeader}>
              <Droplets color="#22D3EE" size={20} />
              <Text style={[styles.pill, { color: "#22D3EE" }]}>OPTIMAL</Text>
            </View>
            <Text style={styles.metricLabel}>Blood Oxygen (SpO2)</Text>
            <View style={styles.valRow}>
              <Text style={styles.valNum}>{vitals.spo2}</Text>
              <Text style={styles.valUnit}>%</Text>
            </View>
          </View>

          {/* Blood Pressure */}
          <View style={[styles.card, { borderColor: "#FF7A1A60" }]}>
            <View style={styles.cardHeader}>
              <Gauge color="#FF7A1A" size={20} />
              <Text style={[styles.pill, { color: "#FFC247" }]}>AT RISK</Text>
            </View>
            <Text style={styles.metricLabel}>Blood Pressure</Text>
            <View style={styles.valRow}>
              <Text style={styles.valNum}>{vitals.bp}</Text>
              <Text style={styles.valUnit}>mmHg</Text>
            </View>
          </View>

          {/* Glucose */}
          <View style={[styles.card, { borderColor: "#4ADE8060" }]}>
            <View style={styles.cardHeader}>
              <Activity color="#4ADE80" size={20} />
              <Text style={[styles.pill, { color: "#4ADE80" }]}>NORMAL</Text>
            </View>
            <Text style={styles.metricLabel}>Blood Glucose</Text>
            <View style={styles.valRow}>
              <Text style={styles.valNum}>{vitals.glucose}</Text>
              <Text style={styles.valUnit}>mg/dL</Text>
            </View>
          </View>
        </View>

        {/* Medication Intake Snapshot */}
        <Text style={[styles.sectionTitle, { marginTop: 24 }]}>TODAY'S MEDICATIONS</Text>
        <View style={styles.medCard}>
          <View style={styles.medRow}>
            <Pill color="#22D3EE" size={18} />
            <View style={{ marginLeft: 10, flex: 1 }}>
              <Text style={styles.medName}>Amlodipine Besylate 5mg</Text>
              <Text style={styles.medSub}>Morning dose • Taken at 8:05 AM</Text>
            </View>
            <Text style={styles.medStatusTaken}>TAKEN</Text>
          </View>
          <View style={[styles.medRow, { borderTopWidth: 1, borderTopColor: "#1E293B", paddingTop: 12 }]}>
            <Pill color="#FFC247" size={18} />
            <View style={{ marginLeft: 10, flex: 1 }}>
              <Text style={styles.medName}>Metformin HCl 500mg</Text>
              <Text style={styles.medSub}>Evening dose • Due 8:00 PM with dinner</Text>
            </View>
            <Text style={styles.medStatusDue}>DUE</Text>
          </View>
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0A0E19",
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 20,
    marginTop: 8,
  },
  greeting: {
    fontSize: 11,
    fontWeight: "800",
    color: "#FF7A1A",
    letterSpacing: 1.5,
  },
  patientName: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#FFFFFF",
    marginTop: 2,
  },
  statusBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(74, 222, 128, 0.1)",
    borderWidth: 1,
    borderColor: "rgba(74, 222, 128, 0.3)",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#4ADE80",
    marginRight: 6,
  },
  statusText: {
    fontSize: 10,
    fontWeight: "bold",
    color: "#4ADE80",
  },
  sosBanner: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(220, 38, 38, 0.85)",
    borderRadius: 16,
    padding: 14,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: "#EF4444",
  },
  sosIconWrapper: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: "rgba(0,0,0,0.3)",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  sosTextWrapper: {
    flex: 1,
  },
  sosTitle: {
    fontSize: 14,
    fontWeight: "900",
    color: "#FFFFFF",
    letterSpacing: 0.5,
  },
  sosSubtitle: {
    fontSize: 11,
    color: "#FEE2E2",
    marginTop: 2,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: "bold",
    color: "#94A3B8",
    letterSpacing: 1,
    marginBottom: 12,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
  },
  card: {
    width: "48%",
    backgroundColor: "#101728",
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    marginBottom: 12,
  },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  pill: {
    fontSize: 9,
    fontWeight: "bold",
  },
  metricLabel: {
    fontSize: 11,
    color: "#94A3B8",
    marginBottom: 4,
  },
  valRow: {
    flexDirection: "row",
    alignItems: "baseline",
  },
  valNum: {
    fontSize: 22,
    fontWeight: "900",
    color: "#FFFFFF",
    marginRight: 4,
  },
  valUnit: {
    fontSize: 11,
    color: "#64748B",
    fontWeight: "600",
  },
  medCard: {
    backgroundColor: "#101728",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#1E293B",
    padding: 14,
  },
  medRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 4,
  },
  medName: {
    fontSize: 13,
    fontWeight: "bold",
    color: "#FFFFFF",
  },
  medSub: {
    fontSize: 10,
    color: "#94A3B8",
    marginTop: 2,
  },
  medStatusTaken: {
    fontSize: 10,
    fontWeight: "bold",
    color: "#4ADE80",
    backgroundColor: "rgba(74, 222, 128, 0.1)",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  medStatusDue: {
    fontSize: 10,
    fontWeight: "bold",
    color: "#FFC247",
    backgroundColor: "rgba(255, 194, 71, 0.1)",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
});

