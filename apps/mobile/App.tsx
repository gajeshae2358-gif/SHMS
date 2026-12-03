import React from "react";
import { NavigationContainer, DarkTheme } from "@react-navigation/native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { Activity, TrendingUp, Utensils, Bot, ShieldAlert, Bluetooth } from "lucide-react-native";

import { DashboardScreen } from "./src/screens/DashboardScreen";
import { TrendsScreen } from "./src/screens/TrendsScreen";
import { NutritionScreen } from "./src/screens/NutritionScreen";
import { AssistantScreen } from "./src/screens/AssistantScreen";
import { EmergencyScreen } from "./src/screens/EmergencyScreen";
import { DevicesScreen } from "./src/screens/DevicesScreen";

const Tab = createBottomTabNavigator();

export default function App() {
  return (
    <NavigationContainer
      theme={{
        ...DarkTheme,
        colors: {
          ...DarkTheme.colors,
          background: "#0A0E19",
          card: "#101728",
          text: "#FFFFFF",
          border: "#1E293B",
          primary: "#FF7A1A",
        },
      }}
    >
      <Tab.Navigator
        screenOptions={{
          headerShown: false,
          tabBarStyle: {
            backgroundColor: "#0A0E19",
            borderTopColor: "#1E293B",
            height: 60,
            paddingBottom: 8,
            paddingTop: 8,
          },
          tabBarActiveTintColor: "#FF7A1A",
          tabBarInactiveTintColor: "#64748B",
          tabBarLabelStyle: {
            fontSize: 10,
            fontWeight: "bold",
          },
        }}
      >
        <Tab.Screen
          name="Dashboard"
          component={DashboardScreen}
          options={{
            tabBarIcon: ({ color, size }) => <Activity color={color} size={size} />,
            tabBarLabel: "Vitals",
          }}
        />
        <Tab.Screen
          name="Trends"
          component={TrendsScreen}
          options={{
            tabBarIcon: ({ color, size }) => <TrendingUp color={color} size={size} />,
            tabBarLabel: "Trends",
          }}
        />
        <Tab.Screen
          name="Devices"
          component={DevicesScreen}
          options={{
            tabBarIcon: ({ color, size }) => <Bluetooth color={color} size={size} />,
            tabBarLabel: "Devices",
          }}
        />
        <Tab.Screen
          name="Nutrition"
          component={NutritionScreen}
          options={{
            tabBarIcon: ({ color, size }) => <Utensils color={color} size={size} />,
            tabBarLabel: "Nutrition",
          }}
        />
        <Tab.Screen
          name="Assistant"
          component={AssistantScreen}
          options={{
            tabBarIcon: ({ color, size }) => <Bot color={color} size={size} />,
            tabBarLabel: "AI Health",
          }}
        />
        <Tab.Screen
          name="Emergency"
          component={EmergencyScreen}
          options={{
            tabBarIcon: ({ color, size }) => <ShieldAlert color="#EF4444" size={size} />,
            tabBarLabel: "SOS",
            tabBarActiveTintColor: "#EF4444",
          }}
        />
      </Tab.Navigator>
    </NavigationContainer>
  );
}

