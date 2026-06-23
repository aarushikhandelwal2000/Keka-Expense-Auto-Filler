/** @typedef {'gemini' | 'openai' | 'anthropic'} ApiProvider */

/**
 * @typedef {Object} ExtensionSettings
 * @property {ApiProvider} apiProvider
 * @property {string} apiKey
 * @property {string} geminiModel
 * @property {Record<string, number>} exchangeRates
 * @property {string} selectorsJson
 */

export const DEFAULT_EXCHANGE_RATES = {
  USD: 83.5,
  EUR: 90.0,
  GBP: 105.0,
  AED: 22.7,
  SGD: 62.0,
  INR: 1.0,
};

export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

export const DEFAULT_SETTINGS = {
  apiProvider: "gemini",
  apiKey: "",
  geminiModel: DEFAULT_GEMINI_MODEL,
  exchangeRates: DEFAULT_EXCHANGE_RATES,
  selectorsJson: "",
};

/** @param {string} value @returns {ApiProvider} */
function normalizeProvider(value) {
  if (value === "openai" || value === "anthropic" || value === "gemini") return value;
  return "gemini";
}

/** @returns {Promise<ExtensionSettings>} */
export async function getSettings() {
  const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  return {
    apiProvider: normalizeProvider(stored.apiProvider),
    apiKey: stored.apiKey || "",
    geminiModel: stored.geminiModel || DEFAULT_GEMINI_MODEL,
    exchangeRates: { ...DEFAULT_EXCHANGE_RATES, ...stored.exchangeRates },
    selectorsJson: stored.selectorsJson || "",
  };
}

/** @param {Partial<ExtensionSettings>} settings */
export async function saveSettings(settings) {
  await chrome.storage.sync.set(settings);
}
