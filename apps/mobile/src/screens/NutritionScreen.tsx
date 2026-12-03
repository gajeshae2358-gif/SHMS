import React, { useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from "react-native";
import { Utensils, Camera, Flame, Check } from "lucide-react-native";

export const NutritionScreen = () => {
  const [scanned, setScanned] = useState(false);

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.title}>NUTRITION & MEAL LOGS</Text>
      <Text style={styles.subtitle}>Indian Food Composition Tables (NIN IFCT 2017)</Text>

      {/* Daily Calories Card */}
      <View style={styles.summaryCard}>
        <View style={styles.calRow}>
          <Flame color="#FF7A1A" size={24} />
          <View style={{ marginLeft: 12 }}>
            <Text style={styles.calNum}>1,450 / 1,800 kcal</Text>
            <Text style={styles.calSub}>80% of daily diabetic-hypertension allowance</Text>
          </View>
        </View>

        {/* Macro Bars */}
        <View style={styles.macroRow}>
          <View style={styles.macroBox}>
            <Text style={styles.macroLabel}>Carbs</Text>
            <Text style={[styles.macroVal, { color: "#4ADE80" }]}>185g</Text>
          </View>
          <View style={styles.macroBox}>
            <Text style={styles.macroLabel}>Protein</Text>
            <Text style={[styles.macroVal, { color: "#22D3EE" }]}>48g</Text>
          </View>
          <View style={styles.macroBox}>
            <Text style={styles.macroLabel}>Fat</Text>
            <Text style={[styles.macroVal, { color: "#FF7A1A" }]}>36g</Text>
          </View>
        </View>
      </View>

      {/* Multimodal Food Scanner Action */}
      <TouchableOpacity
        style={styles.scanBtn}
        onPress={() => setScanned(true)}
        activeOpacity={0.85}
      >
        <Camera color="#FFFFFF" size={20} />
        <Text style={styles.scanBtnText}>
          {scanned ? "MEAL LOGGED (3 Idlis + Sambar)" : "SCAN INDIAN MEAL WITH AI"}
        </Text>
      </TouchableOpacity>

      {/* Logged Meals */}
      <Text style={[styles.sectionTitle, { marginTop: 24 }]}>TODAY'S RECORDED MEALS</Text>
      <View style={styles.mealItem}>
        <View>
          <Text style={styles.mealName}>3 Steamed Idli with Drumstick Sambar</Text>
          <Text style={styles.mealTime}>Breakfast • 8:30 AM • Verified IFCT</Text>
        </View>
        <Text style={styles.mealCal}>320 kcal</Text>
      </View>

      <View style={styles.mealItem}>
        <View>
          <Text style={styles.mealName}>2 Phulka Rotis + Yellow Moong Dal</Text>
          <Text style={styles.mealTime}>Lunch • 1:15 PM • Verified IFCT</Text>
        </View>
        <Text style={styles.mealCal}>460 kcal</Text>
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
  summaryCard: {
    backgroundColor: "#101728",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#1E293B",
    padding: 16,
    marginBottom: 16,
  },
  calRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 16,
  },
  calNum: {
    fontSize: 18,
    fontWeight: "900",
    color: "#FFFFFF",
  },
  calSub: {
    fontSize: 11,
    color: "#94A3B8",
    marginTop: 2,
  },
  macroRow: {
    flexDirection: "row",
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: "#1E293B",
    paddingTop: 12,
  },
  macroBox: {
    flex: 1,
    backgroundColor: "#060911",
    borderRadius: 10,
    padding: 8,
    alignItems: "center",
  },
  macroLabel: {
    fontSize: 10,
    color: "#64748B",
  },
  macroVal: {
    fontSize: 14,
    fontWeight: "bold",
    marginTop: 2,
  },
  scanBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#059669",
    borderRadius: 16,
    paddingVertical: 14,
    gap: 8,
  },
  scanBtnText: {
    fontSize: 13,
    fontWeight: "bold",
    color: "#FFFFFF",
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: "bold",
    color: "#94A3B8",
    letterSpacing: 1,
    marginBottom: 12,
  },
  mealItem: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: "#101728",
    borderWidth: 1,
    borderColor: "#1E293B",
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
  },
  mealName: {
    fontSize: 13,
    fontWeight: "bold",
    color: "#FFFFFF",
  },
  mealTime: {
    fontSize: 10,
    color: "#64748B",
    marginTop: 3,
  },
  mealCal: {
    fontSize: 13,
    fontWeight: "bold",
    color: "#FF7A1A",
  },
});

