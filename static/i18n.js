"use strict";

const interfaceLanguages = new Set([
  "en", "az", "bg", "bn", "ca", "cs", "de", "es", "fa", "fr", "he", "hi", "id", "it",
  "ja", "ko", "pt", "ru", "sk", "zh-Hans", "zh-Hant",
]);
const regionalLanguageOptions = new Set(["es-ES", "es-MX", "fr-FR", "fr-CA"]);
const regionalLanguageDefaults = new Map([["es", "es-MX"], ["fr", "fr-FR"]]);
const rightToLeftLanguages = new Set(["fa", "he"]);
const languageStorageKey = "rarbg-interface-language";

function interfaceCode(tag) {
  const locale = new Intl.Locale(tag);
  return locale.language === "zh" ? "zh-" + locale.maximize().script : locale.language;
}

function chooseLanguage(preferences, override) {
  if (regionalLanguageOptions.has(override)) {
    return { language: interfaceCode(override), locale: override };
  }
  if (interfaceLanguages.has(override)) {
    const region = preferences.find((tag) => interfaceCode(tag) === override);
    return { language: override, locale: region || override };
  }
  for (const tag of preferences) {
    const language = interfaceCode(tag);
    if (interfaceLanguages.has(language)) return { language, locale: tag };
  }
  return { language: "en", locale: preferences[0] || "en" };
}

const languagePreferences = navigator.languages?.length ? navigator.languages : [navigator.language || "en"];
const translatableText = Array.from(document.querySelectorAll("[data-translate]"), (node) => (
  [node, node.textContent.trim()]
));
const translatableLabels = Array.from(document.querySelectorAll("[data-translate-label]"), (node) => (
  [node, node.getAttribute("aria-label")]
));
let messages = {};

function savedLanguage() {
  try {
    const value = localStorage.getItem(languageStorageKey);
    const defaultRegion = regionalLanguageDefaults.get(value);
    if (defaultRegion) {
      const { locale } = chooseLanguage(languagePreferences, value);
      const { region } = new Intl.Locale(locale);
      const regionalChoice = `${value}-${region}`;
      return regionalLanguageOptions.has(regionalChoice) ? regionalChoice : defaultRegion;
    }
    if (regionalLanguageOptions.has(value)) return value;
    return interfaceLanguages.has(value) ? value : "";
  } catch {
    return "";
  }
}

function saveLanguage(value) {
  try {
    localStorage.setItem(languageStorageKey, value);
  } catch {
    // The selection still applies to this page if browser storage is blocked.
  }
}

function t(message, values = {}) {
  const template = Object.hasOwn(messages, message) ? messages[message] : message;
  return template.replace(/\{(\w+)\}/g, (match, key) => Object.hasOwn(values, key) ? values[key] : match);
}

async function localizePage(override) {
  const { language, locale } = chooseLanguage(languagePreferences, override);
  let translations = {};
  let pageLanguage = "en";
  if (language !== "en") {
    try {
      const response = await fetch("/locales/" + language + ".json");
      if (response.ok) {
        translations = await response.json();
        pageLanguage = language;
      }
    } catch {
      // The English interface is available even if a translation fails to load.
    }
  }
  messages = translations;
  document.documentElement.lang = pageLanguage === language && regionalLanguageOptions.has(override)
    ? override : pageLanguage;
  document.documentElement.dir = rightToLeftLanguages.has(pageLanguage) ? "rtl" : "ltr";
  for (const [node, text] of translatableText) {
    node.textContent = t(text);
  }
  for (const [node, text] of translatableLabels) {
    node.setAttribute("aria-label", t(text));
  }
  return locale;
}
