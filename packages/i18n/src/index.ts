import en from "../locales/en.json";
import ta from "../locales/ta.json";

export type Language = "en" | "ta";
export type TranslationDict = typeof en;

export const dictionaries: Record<Language, TranslationDict> = {
  en,
  ta
};

export function getTranslation(lang: Language = "en"): TranslationDict {
  return dictionaries[lang] || dictionaries.en;
}

