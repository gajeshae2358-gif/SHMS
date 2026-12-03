import React, { useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { Bot, Send, Sparkles, ShieldCheck, AlertTriangle } from "lucide-react-native";

export const AssistantScreen = ({ navigation }: any) => {
  const [messages, setMessages] = useState<any[]>([
    {
      id: "1",
      sender: "ai",
      text: "Hello Meenakshi Ammal. I am your Antigravity AI Health Assistant. I can review your vitals trends and answer wellness questions.",
    },
  ]);
  const [input, setInput] = useState("");

  const handleSend = () => {
    if (!input.trim()) return;
    const userText = input.trim();
    setInput("");

    setMessages((prev) => [...prev, { id: Date.now().toString(), sender: "user", text: userText }]);

    // Simulated grounded response with safety guardrails
    setTimeout(() => {
      let reply = "Your resting heart rate of 74 BPM is well within standard limits. Be sure to stay hydrated during afternoon walks.";
      let isRefusal = false;
      let isEmergency = false;

      const lower = userText.toLowerCase();
      if (lower.includes("chest pain") || lower.includes("heart attack") || lower.includes("breath")) {
        reply = "EMERGENCY ALERT: If you have chest pain or breathing difficulty, call 108 or activate the red SOS button immediately. Do not delay.";
        isEmergency = true;
      } else if (lower.includes("diagnose") || lower.includes("medicine") || lower.includes("dosage")) {
        reply = "I cannot provide a medical diagnosis or prescribe/alter dosages. As an AI Health Assistant, I explain recorded numbers and habits. Please speak with your doctor.\n\n*Note: Educational only.*";
        isRefusal = true;
      }

      setMessages((prev) => [
        ...prev,
        { id: (Date.now() + 1).toString(), sender: "ai", text: reply, isRefusal, isEmergency },
      ]);
    }, 800);
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={styles.container}
    >
      {/* Disclaimer */}
      <View style={styles.disclaimer}>
        <ShieldCheck color="#22D3EE" size={14} />
        <Text style={styles.disclaimerText}>
          Educational assistance only. Zero clinical prescriptions.
        </Text>
      </View>

      {/* Messages List */}
      <ScrollView contentContainerStyle={styles.msgList}>
        {messages.map((m) => (
          <View
            key={m.id}
            style={[
              styles.bubble,
              m.sender === "user" ? styles.userBubble : styles.aiBubble,
              m.isEmergency && styles.emergencyBubble,
              m.isRefusal && styles.refusalBubble,
            ]}
          >
            {m.isEmergency && (
              <View style={styles.emergencyTag}>
                <AlertTriangle color="#EF4444" size={14} />
                <Text style={styles.emergencyTagText}>CRITICAL ESCALATION</Text>
              </View>
            )}
            <Text
              style={[
                styles.bubbleText,
                m.isEmergency && { color: "#FEE2E2" },
                m.isRefusal && { color: "#FEF3C7" },
              ]}
            >
              {m.text}
            </Text>
          </View>
        ))}
      </ScrollView>

      {/* Input bar */}
      <View style={styles.inputContainer}>
        <TextInput
          style={styles.input}
          placeholder="Ask about vitals or health habits..."
          placeholderTextColor="#64748B"
          value={input}
          onChangeText={setInput}
        />
        <TouchableOpacity style={styles.sendBtn} onPress={handleSend}>
          <Send color="#FFFFFF" size={18} />
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0A0E19",
  },
  disclaimer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#101728",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#1E293B",
  },
  disclaimerText: {
    fontSize: 11,
    color: "#94A3B8",
    marginLeft: 6,
  },
  msgList: {
    padding: 16,
    paddingBottom: 24,
  },
  bubble: {
    maxWidth: "85%",
    borderRadius: 16,
    padding: 12,
    marginBottom: 12,
  },
  userBubble: {
    alignSelf: "flex-end",
    backgroundColor: "#FF7A1A",
    borderBottomRightRadius: 2,
  },
  aiBubble: {
    alignSelf: "flex-start",
    backgroundColor: "#161F36",
    borderWidth: 1,
    borderColor: "#1E293B",
    borderBottomLeftRadius: 2,
  },
  emergencyBubble: {
    backgroundColor: "rgba(220, 38, 38, 0.25)",
    borderColor: "#EF4444",
  },
  refusalBubble: {
    backgroundColor: "rgba(245, 158, 11, 0.15)",
    borderColor: "#F59E0B",
  },
  emergencyTag: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 6,
  },
  emergencyTagText: {
    fontSize: 10,
    fontWeight: "bold",
    color: "#EF4444",
    marginLeft: 4,
  },
  bubbleText: {
    fontSize: 13,
    color: "#FFFFFF",
    lineHeight: 18,
  },
  inputContainer: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    backgroundColor: "#101728",
    borderTopWidth: 1,
    borderTopColor: "#1E293B",
  },
  input: {
    flex: 1,
    backgroundColor: "#060911",
    borderWidth: 1,
    borderColor: "#1E293B",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: "#FFFFFF",
    fontSize: 13,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: "#FF7A1A",
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 10,
  },
});

