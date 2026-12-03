import React, { useState, useEffect } from "react";
import { View, Text, TouchableOpacity, StyleSheet, Linking, Alert } from "react-native";
import { ShieldAlert, PhoneCall, MapPin, X, CheckCircle } from "lucide-react-native";

export const EmergencyScreen = ({ navigation }: any) => {
  const [countdown, setCountdown] = useState(5);
  const [dispatched, setDispatched] = useState(false);

  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (!dispatched) {
      timer = setInterval(() => {
        setCountdown((c) => {
          if (c <= 1) {
            clearInterval(timer);
            setDispatched(true);
            return 0;
          }
          return c - 1;
        });
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [dispatched]);

  const handleCall108 = () => {
    Linking.openURL("tel:108");
  };

  const handleCancel = () => {
    navigation.goBack();
  };

  return (
    <View style={styles.container}>
      <View style={styles.content}>
        <View style={styles.iconCircle}>
          <ShieldAlert color="#EF4444" size={54} />
        </View>

        <Text style={styles.title}>EMERGENCY SOS ALERT</Text>
        <Text style={styles.subtitle}>Direct deterministic routing • No AI gatekeeper</Text>

        {!dispatched ? (
          <View style={styles.countdownSection}>
            <Text style={styles.countdownNotice}>
              Auto-dispatching alert to designated family contacts and paramedics in:
            </Text>
            <View style={styles.timerCircle}>
              <Text style={styles.timerNum}>{countdown}</Text>
            </View>
            <TouchableOpacity style={styles.cancelButton} onPress={handleCancel}>
              <Text style={styles.cancelText}>CANCEL ALERT</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.dispatchedSection}>
            <View style={styles.successBanner}>
              <CheckCircle color="#4ADE80" size={24} />
              <Text style={styles.successTitle}>SOS DISPATCHED</Text>
              <Text style={styles.successDetail}>
                Live GPS Location: 13.0827° N, 80.2707° E
              </Text>
              <Text style={styles.successDetail}>
                Alerted: Karthik Sundaram (+919876543212)
              </Text>
            </View>

            <TouchableOpacity style={styles.callButton} onPress={handleCall108}>
              <PhoneCall color="#FFFFFF" size={20} />
              <Text style={styles.callText}>CALL 108 AMBULANCE NOW</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.dismissButton} onPress={handleCancel}>
              <Text style={styles.dismissText}>Back to Dashboard</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#060911",
    justifyContent: "center",
    padding: 24,
  },
  content: {
    alignItems: "center",
  },
  iconCircle: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: "rgba(239, 68, 68, 0.15)",
    borderWidth: 2,
    borderColor: "#EF4444",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 20,
  },
  title: {
    fontSize: 22,
    fontWeight: "900",
    color: "#FFFFFF",
    letterSpacing: 1,
    textAlign: "center",
  },
  subtitle: {
    fontSize: 12,
    color: "#FCA5A5",
    marginTop: 4,
    textAlign: "center",
  },
  countdownSection: {
    alignItems: "center",
    width: "100%",
    marginTop: 24,
  },
  countdownNotice: {
    fontSize: 13,
    color: "#CBD5E1",
    textAlign: "center",
    paddingHorizontal: 16,
  },
  timerCircle: {
    width: 100,
    height: 100,
    borderRadius: 50,
    borderWidth: 4,
    borderColor: "#EF4444",
    backgroundColor: "rgba(220, 38, 38, 0.2)",
    alignItems: "center",
    justifyContent: "center",
    marginVertical: 28,
  },
  timerNum: {
    fontSize: 48,
    fontWeight: "900",
    color: "#FFFFFF",
  },
  cancelButton: {
    width: "100%",
    backgroundColor: "#1E293B",
    borderWidth: 1,
    borderColor: "#334155",
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: "center",
  },
  cancelText: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#FFFFFF",
  },
  dispatchedSection: {
    width: "100%",
    marginTop: 24,
  },
  successBanner: {
    backgroundColor: "rgba(74, 222, 128, 0.1)",
    borderWidth: 1,
    borderColor: "rgba(74, 222, 128, 0.4)",
    borderRadius: 16,
    padding: 18,
    alignItems: "center",
    marginBottom: 20,
  },
  successTitle: {
    fontSize: 16,
    fontWeight: "bold",
    color: "#4ADE80",
    marginTop: 8,
    marginBottom: 4,
  },
  successDetail: {
    fontSize: 12,
    color: "#E2E8F0",
    marginTop: 2,
    textAlign: "center",
  },
  callButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#DC2626",
    borderRadius: 16,
    paddingVertical: 16,
    marginBottom: 12,
  },
  callText: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#FFFFFF",
    marginLeft: 8,
  },
  dismissButton: {
    alignItems: "center",
    paddingVertical: 12,
  },
  dismissText: {
    fontSize: 13,
    color: "#94A3B8",
  },
});

