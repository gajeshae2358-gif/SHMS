"use client";

import React, { createContext, useContext, useState, useEffect } from "react";

export type Language = "en" | "ta";

export interface Translations {
  appName: string;
  tagline: string;
  systemNormal: string;
  searchPlaceholder: string;
  seniorMode: string;
  seniorModeActive: string;
  nav: {
    dashboard: string;
    patients: string;
    liveMonitor: string;
    reports: string;
    alerts: string;
    devices: string;
    assistant: string;
    nutrition: string;
    medications: string;
    sos: string;
    settings: string;
  };
  vitals: {
    heartRate: string;
    spo2: string;
    bloodPressure: string;
    glucose: string;
    temp: string;
    respiratoryRate: string;
    statusNormal: string;
    statusAtRisk: string;
    statusCritical: string;
    bpm: string;
    percent: string;
    mmHg: string;
    mgdl: string;
    celsius: string;
    breathsMin: string;
  };
  trends: {
    title: string;
    h24: string;
    d7: string;
    d30: string;
    viewChart: string;
    viewTable: string;
    min: string;
    max: string;
    avg: string;
    measuredAt: string;
    value: string;
    source: string;
  };
  patient: {
    title: string;
    healthScore: string;
    monitoredCondition: string;
    lastSynced: string;
    viewProfile: string;
    switchPatient: string;
  };
  quickActions: {
    title: string;
    recordVital: string;
    scanMeal: string;
    logMed: string;
    askAi: string;
  };
  medications: {
    title: string;
    adherence: string;
    todaySchedule: string;
    taken: string;
    due: string;
    markTaken: string;
  };
  nutrition: {
    title: string;
    calories: string;
    carbs: string;
    protein: string;
    fat: string;
    target: string;
    recentMeals: string;
  };
  sos: {
    buttonLabel: string;
    modalTitle: string;
    countdownMsg: string;
    cancelBtn: string;
    confirmBtn: string;
    dispatchedMsg: string;
    contactsNotified: string;
    ambulanceNum: string;
  };
  ai: {
    title: string;
    placeholder: string;
    disclaimer: string;
    listenAudio: string;
    warningNotice: string;
  };
}

export const translations: Record<Language, Translations> = {
  en: {
    appName: "Smart Health Monitoring System",
    tagline: "Autonomous AI-Driven Vital Analytics & Emergency Protection",
    systemNormal: "SYSTEM NORMAL • ALL VITALS LIVE",
    searchPlaceholder: "Search patient vitals, medications, foods...",
    seniorMode: "Senior Mode",
    seniorModeActive: "Senior Mode Active",
    nav: {
      dashboard: "Dashboard",
      patients: "Patients",
      liveMonitor: "Live Monitor",
      reports: "Reports",
      alerts: "Alerts",
      devices: "Devices",
      assistant: "AI Assistant",
      nutrition: "Nutrition",
      medications: "Medications",
      sos: "Emergency SOS",
      settings: "Settings",
    },
    vitals: {
      heartRate: "Heart Rate",
      spo2: "Oxygen Saturation (SpO2)",
      bloodPressure: "Blood Pressure",
      glucose: "Blood Glucose",
      temp: "Body Temperature",
      respiratoryRate: "Respiratory Rate",
      statusNormal: "Normal",
      statusAtRisk: "At Risk",
      statusCritical: "Critical",
      bpm: "BPM",
      percent: "%",
      mmHg: "mmHg",
      mgdl: "mg/dL",
      celsius: "°C",
      breathsMin: "breaths/min",
    },
    trends: {
      title: "Interactive Vital Trends",
      h24: "24 Hours",
      d7: "7 Days",
      d30: "30 Days",
      viewChart: "Chart View",
      viewTable: "Data Table",
      min: "Min",
      max: "Max",
      avg: "Avg",
      measuredAt: "Measured At",
      value: "Value",
      source: "Source",
    },
    patient: {
      title: "Authorized Patient Overview",
      healthScore: "Health Score",
      monitoredCondition: "Monitored: Essential Hypertension",
      lastSynced: "Last synced 15 min ago (Galaxy Watch 6)",
      viewProfile: "Full Health Profile",
      switchPatient: "Switch Profile",
    },
    quickActions: {
      title: "Quick Actions",
      recordVital: "Record Vital",
      scanMeal: "Scan Indian Meal",
      logMed: "Log Medication",
      askAi: "Ask Health AI",
    },
    medications: {
      title: "Medication Adherence",
      adherence: "Adherence Score",
      todaySchedule: "Today's Schedule",
      taken: "Taken",
      due: "Due",
      markTaken: "Mark as Taken",
    },
    nutrition: {
      title: "Nutrition & Caloric Balance",
      calories: "Calories",
      carbs: "Carbs",
      protein: "Protein",
      fat: "Fat",
      target: "Target",
      recentMeals: "Recent Indian Food Logs",
    },
    sos: {
      buttonLabel: "EMERGENCY SOS",
      modalTitle: "CRITICAL SOS ALERT TRIGGERED",
      countdownMsg: "Emergency dispatching in {s}s. Auto-routing to 108/112 and designated contacts.",
      cancelBtn: "Cancel SOS Alert",
      confirmBtn: "Dispatch Immediately",
      dispatchedMsg: "SOS Dispatched! Live GPS location shared with emergency contacts and paramedics.",
      contactsNotified: "Notified Contacts: Caretaker 1 (+919876543211), Caretaker 2 (+919876543212)",
      ambulanceNum: "National Emergency Ambulance: 108 / 112",
    },
    ai: {
      title: "AI Health Assistant",
      placeholder: "Ask about your vitals, diet, or lifestyle wellness...",
      disclaimer: "AI responses are educational and not a medical diagnosis. Consult a doctor for diagnosis or prescription changes.",
      listenAudio: "Play Audio",
      warningNotice: "Immediate Emergency? Press the red SOS button or dial 108 directly.",
    },
  },
  ta: {
    appName: "ஸ்மார்ட் ஹெல்த் மானிட்டரிங் சிஸ்டம்",
    tagline: "தானியங்கி AI உடல்நல கண்காணிப்பு மற்றும் அவசர பாதுகாப்பு",
    systemNormal: "அமைப்பு சீரானது • அனைத்து அளவீடுகளும் நேரலையில்",
    searchPlaceholder: "அளவீடுகள், மருந்துகள், உணவுகளைத் தேடுக...",
    seniorMode: "முதியோர் முறை",
    seniorModeActive: "முதியோர் முறை இயக்கத்தில்",
    nav: {
      dashboard: "முகப்பு",
      patients: "நோயாளிகள்",
      liveMonitor: "நேரலைக் கண்காணிப்பு",
      reports: "அறிக்கைகள்",
      alerts: "எச்சரிக்கைகள்",
      devices: "சாதனங்கள்",
      assistant: "AI உதவியாளர்",
      nutrition: "ஊட்டச்சத்து",
      medications: "மருந்துகள்",
      sos: "அவசர SOS",
      settings: "அமைப்புகள்",
    },
    vitals: {
      heartRate: "இதய துடிப்பு",
      spo2: "ஆக்சிஜன் அளவு (SpO2)",
      bloodPressure: "இரத்த அழுத்தம்",
      glucose: "இரத்த சர்க்கரை",
      temp: "உடல் வெப்பநிலை",
      respiratoryRate: "சுவாச வீதம்",
      statusNormal: "சீரானது",
      statusAtRisk: "கவனிக்கத்தக்கது",
      statusCritical: "அபாயகரமானது",
      bpm: "துடிப்பு/நிமி",
      percent: "%",
      mmHg: "மிமீ பாதரசம்",
      mgdl: "மி.கி/டெ.லி",
      celsius: "°C",
      breathsMin: "மூச்சு/நிமி",
    },
    trends: {
      title: "ஊடாடும் போக்கு வரைபடம்",
      h24: "24 மணி நேரம்",
      d7: "7 நாட்கள்",
      d30: "30 நாட்கள்",
      viewChart: "வரைபடம்",
      viewTable: "அட்டவணை",
      min: "குறைந்தபட்சம்",
      max: "அதிகபட்சம்",
      avg: "சராசரி",
      measuredAt: "அளவிடப்பட்ட நேரம்",
      value: "அளவு",
      source: "மூலம்",
    },
    patient: {
      title: "அங்கீகரிக்கப்பட்ட நோயாளி விவரம்",
      healthScore: "உடல்நல மதிப்பீடு",
      monitoredCondition: "கண்காணிக்கப்படும் நிலை: உயர் இரத்த அழுத்தம்",
      lastSynced: "15 நிமிடங்களுக்கு முன் புதுப்பிக்கப்பட்டது (Galaxy Watch 6)",
      viewProfile: "முழு விவரம்",
      switchPatient: "நோயாளி மாற்று",
    },
    quickActions: {
      title: "விரைவுச் செயல்கள்",
      recordVital: "அளவீட்டைப் பதிவுசெய்",
      scanMeal: "இந்திய உணவை ஸ்கேன் செய்",
      logMed: "மருந்தை பதிவு செய்",
      askAi: "AI மருத்துவ உதவியாளரிடம் கேள்",
    },
    medications: {
      title: "மருந்து எடுத்துக்கொள்ளும் நிலை",
      adherence: "பின்பற்றுதல் சதவீதம்",
      todaySchedule: "இன்றைய அட்டவணை",
      taken: "எடுத்துக்கொள்ளப்பட்டது",
      due: "எடுக்க வேண்டியது",
      markTaken: "எடுத்ததாகப் பதிவு செய்",
    },
    nutrition: {
      title: "ஊட்டச்சத்து & கலோரி சமநிலை",
      calories: "கலோரிகள்",
      carbs: "கார்போஹைட்ரேட்",
      protein: "புரதம்",
      fat: "கொழுப்பு",
      target: "இலக்கு",
      recentMeals: "சமீபத்திய உணவுப் பதிவுகள்",
    },
    sos: {
      buttonLabel: "அவசர SOS",
      modalTitle: "அவசர SOS எச்சரிக்கை தூண்டப்பட்டது",
      countdownMsg: "{s} வினாடிகளில் அவசர உதவி அனுப்பப்படும். 108/112 மற்றும் குடும்பத்தினருக்கு செய்தி பகிரப்படுகிறது.",
      cancelBtn: "எச்சரிக்கையை ரத்து செய்",
      confirmBtn: "உடனடியாக அனுப்பு",
      dispatchedMsg: "SOS வெற்றிகரமாக அனுப்பப்பட்டது! நேரலை GPS அமைவிடம் அவசர குழுவிற்கு பகிரப்பட்டது.",
      contactsNotified: "அறிவிக்கப்பட்ட தொடர்புகள்: பராமரிப்பாளர் 1 (+919876543211), பராமரிப்பாளர் 2 (+919876543212)",
      ambulanceNum: "தேசிய அவசர ஆம்புலன்ஸ் சேவை: 108 / 112",
    },
    ai: {
      title: "AI உடல்நல உதவியாளர்",
      placeholder: "உங்கள் அளவீடுகள், உணவு அல்லது ஆரோக்கிய பழக்கங்கள் பற்றி கேளுங்கள்...",
      disclaimer: "AI பதில்கள் கல்வி நோக்கங்களுக்கானவை மட்டுமே, மருத்துவ நோயறிதல் அல்ல. நோயறிதல் மற்றும் மருந்து மாற்றங்களுக்கு மருத்துவரை அணுகவும்.",
      listenAudio: "ஒலியை இயக்கு",
      warningNotice: "உடனடி அவசரமா? சிவப்பு SOS பொத்தானை அழுத்தவும் அல்லது 108 ஐ அழைக்கவும்.",
    },
  },
};

interface LanguageContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: Translations;
  seniorMode: boolean;
  setSeniorMode: (active: boolean) => void;
}

const LanguageContext = createContext<LanguageContextType>({
  language: "en",
  setLanguage: () => {},
  t: translations.en,
  seniorMode: false,
  setSeniorMode: () => {},
});

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguage] = useState<Language>("en");
  const [seniorMode, setSeniorMode] = useState<boolean>(false);

  useEffect(() => {
    if (seniorMode) {
      document.body.classList.add("senior-mode");
    } else {
      document.body.classList.remove("senior-mode");
    }
  }, [seniorMode]);

  return (
    <LanguageContext.Provider
      value={{
        language,
        setLanguage,
        t: translations[language],
        seniorMode,
        setSeniorMode,
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
};

export const useTranslation = () => useContext(LanguageContext);

