import React, { useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from "react-native";
import { TrendingUp, Calendar, Heart, Droplets, Gauge } from "lucide-react-native";

export const TrendsScreen = () => {
  const [metric, setMetric] = useState("heart_rate");
  const [period, setPeriod] = useState<"24h" | "7d" | "30d">("7d");

  const metricTabs = [
    { id: "heart_rate", label: "Heart Rate", color: "#FF4D6D", unit: "BPM", avg: "74" },
    { id: "spo2", label: "SpO2", color: "#22D3EE", unit: "%", avg: "98" },
    { id: "bp", label: "Blood Pressure", color: "#FF7A1A", unit: "mmHg", avg: "128/82" },
  ];

  const currentTab = metricTabs.find((m) => m.id === metric) || metricTabs[0];

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.title}>VITAL TELEMETRY TRENDS</Text>
      <Text style={styles.subtitle}>Continuous monitoring from synchronized smart devices</Text>

      {/* Metric Selector */}
      <View style={styles.selectorRow}>
        {metricTabs.map((m) => (
          <TouchableOpacity
            key={m.id}
            onPress={() => setMetric(m.id)}
            style={[
              styles.tab,
              metric === m.id && { backgroundColor: `${m.color}25`, borderColor: m.color },
            ]}
          >
            <Text style={[styles.tabText, metric === m.id && { color: "#FFFFFF", fontWeight: "bold" }]}>
              {m.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Summary Card */}
      <View style={[styles.statCard, { borderColor: `${currentTab.color}50` }]}>
        <View style={styles.statHeader}>
          <TrendingUp color={currentTab.color} size={20} />
          <Text style={styles.statTitle}>{currentTab.label} Historical Baseline</Text>
        </View>

        <View style={styles.statValRow}>
          <Text style={[styles.bigNum, { color: currentTab.color }]}>{currentTab.avg}</Text>
          <Text style={styles.unit}>{currentTab.unit}</Text>
          <Text style={styles.statusLabel}>• Stable Trend</Text>
        </View>

        {/* Bar chart mockup */}
        <View style={styles.chartContainer}>
          {[68, 72, 70, 75, 74, 73, 74].map((v, i) => (
            <View key={i} style={styles.barCol}>
              <View
                style={[
                  styles.bar,
                  {
                    height: `${(v / 85) * 100}%`,
                    backgroundColor: currentTab.color,
                  },
                ]}
              />
              <Text style={styles.barDay}>D{i + 1}</Text>
            </View>
          ))}
        </View>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0A0E19",
  },
  content: {
    padding: 16,
  },
  title: {
    fontSize: 16,
    fontWeight: "900",
    color: "#FFFFFF",
    letterSpacing: 0.5,
  },
  subtitle: {
    fontSize: 11,
    color: "#94A3B8",
    marginTop: 2,
    marginBottom: 16,
  },
  selectorRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 16,
  },
  tab: {
    flex: 1,
    backgroundColor: "#101728",
    borderWidth: 1,
    borderColor: "#1E293B",
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: "center",
  },
  tabText: {
    fontSize: 11,
    color: "#94A3B8",
  },
  statCard: {
    backgroundColor: "#101728",
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
  },
  statHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 12,
  },
  statTitle: {
    fontSize: 13,
    fontWeight: "bold",
    color: "#FFFFFF",
  },
  statValRow: {
    flexDirection: "row",
    alignItems: "baseline",
    marginBottom: 20,
  },
  bigNum: {
    fontSize: 32,
    fontWeight: "900",
    marginRight: 6,
  },
  unit: {
    fontSize: 13,
    color: "#94A3B8",
    marginRight: 8,
  },
  statusLabel: {
    fontSize: 12,
    fontWeight: "600",
    color: "#4ADE80",
  },
  chartContainer: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    height: 120,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: "#1E293B",
  },
  barCol: {
    alignItems: "center",
    flex: 1,
    height: "100%",
    justifyContent: "flex-end",
  },
  bar: {
    width: 14,
    borderRadius: 4,
    marginBottom: 6,
  },
  barDay: {
    fontSize: 9,
    color: "#64748B",
  },
});

