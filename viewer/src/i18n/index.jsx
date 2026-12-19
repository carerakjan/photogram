// UI translations. Texts live in translations.json: { "<lang>": { "<key>": "<text>" | { <plural form>: "<text>" } } }.
// Manage them with `npm run i18n -- <command>` (scripts/i18n.js); `npm run build` checks them first.
//
// t("key", { name: value })  -> text with {name} replaced.
// Plural texts are objects keyed by Intl.PluralRules forms (uk: one/few/many/other, en: one/other);
// the form is picked by the `count` parameter.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import translations from "./translations.json";

export const DEFAULT_LANG = "ua";
export const FALLBACK_LANG = "en";
export const LANGS = Object.keys(translations);
// Our language codes -> BCP 47 (html lang, Intl.PluralRules).
const LOCALE = { ua: "uk", en: "en" };
const STORAGE_KEY = "viewer.lang";

const rules = {};
const pluralForm = (lang, n) =>
  (rules[lang] = rules[lang] || new Intl.PluralRules(LOCALE[lang] || lang)).select(Number(n) || 0);

export function translate(lang, key, params = {}) {
  let use = lang;
  let v = translations[lang] && translations[lang][key];
  if (v == null) { use = FALLBACK_LANG; v = translations[FALLBACK_LANG][key]; }
  if (v == null) return key;
  if (typeof v === "object") v = v[pluralForm(use, params.count)] ?? v.other;
  return v.replace(/\{(\w+)\}/g, (m, k) => (params[k] === undefined ? m : String(params[k])));
}

function initialLang() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && translations[saved]) return saved;
  } catch (e) { /* no storage */ }
  return DEFAULT_LANG;
}

const I18nContext = createContext({ lang: DEFAULT_LANG, setLang: () => {}, t: (k, p) => translate(DEFAULT_LANG, k, p) });

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState(initialLang);
  const setLang = useCallback((l) => {
    if (!translations[l]) return;
    setLangState(l);
    try { localStorage.setItem(STORAGE_KEY, l); } catch (e) { /* no storage */ }
  }, []);
  useEffect(() => { document.documentElement.lang = LOCALE[lang] || lang; }, [lang]);
  const t = useCallback((key, params) => translate(lang, key, params), [lang]);
  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export const useI18n = () => useContext(I18nContext);
