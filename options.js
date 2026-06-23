import { getSettings, saveSettings, DEFAULT_EXCHANGE_RATES } from "../lib/storage.js";

const form = /** @type {HTMLFormElement} */ (document.getElementById("options-form"));
const apiProvider = /** @type {HTMLSelectElement} */ (document.getElementById("api-provider"));
const geminiModelRow = /** @type {HTMLElement} */ (document.getElementById("gemini-model-row"));
const geminiModel = /** @type {HTMLInputElement} */ (document.getElementById("gemini-model"));
const apiKey = /** @type {HTMLInputElement} */ (document.getElementById("api-key"));
const ratesGrid = /** @type {HTMLElement} */ (document.getElementById("rates-grid"));
const addRateBtn = /** @type {HTMLButtonElement} */ (document.getElementById("add-rate"));
const selectorsJson = /** @type {HTMLTextAreaElement} */ (document.getElementById("selectors-json"));
const statusEl = /** @type {HTMLElement} */ (document.getElementById("status"));

/** @type {Record<string, number>} */
let rates = { ...DEFAULT_EXCHANGE_RATES };

function renderRates() {
  ratesGrid.innerHTML = "";
  for (const [currency, rate] of Object.entries(rates)) {
    const row = document.createElement("div");
    row.className = "rate-row";
    row.innerHTML = `
      <input type="text" class="rate-currency" value="${currency}" ${currency === "INR" ? "readonly" : ""} maxlength="3" />
      <input type="number" class="rate-value" value="${rate}" step="0.01" min="0" ${currency === "INR" ? "readonly" : ""} />
      <button type="button" class="remove-rate" ${currency === "INR" ? "disabled hidden" : ""} title="Remove">✕</button>
    `;
    ratesGrid.appendChild(row);

    const removeBtn = row.querySelector(".remove-rate");
    removeBtn?.addEventListener("click", () => {
      delete rates[currency];
      renderRates();
    });
  }
}

addRateBtn.addEventListener("click", () => {
  let code = "USD";
  let i = 1;
  while (rates[code]) {
    code = `X${i++}`;
  }
  rates[code] = 1;
  renderRates();
});

function updateProviderUi() {
  const isGemini = apiProvider.value === "gemini";
  geminiModelRow.classList.toggle("hidden", !isGemini);
  apiKey.placeholder = isGemini
    ? "AIza... (from aistudio.google.com)"
    : apiProvider.value === "anthropic"
      ? "sk-ant-..."
      : "sk-...";
}

apiProvider.addEventListener("change", updateProviderUi);

async function load() {
  const settings = await getSettings();
  apiProvider.value = settings.apiProvider;
  geminiModel.value = settings.geminiModel;
  apiKey.value = settings.apiKey;
  rates = { ...settings.exchangeRates };
  selectorsJson.value = settings.selectorsJson;
  updateProviderUi();
  renderRates();
}

function collectRates() {
  /** @type {Record<string, number>} */
  const collected = {};
  ratesGrid.querySelectorAll(".rate-row").forEach((row) => {
    const cur = /** @type {HTMLInputElement} */ (row.querySelector(".rate-currency")).value.trim().toUpperCase();
    const val = parseFloat(/** @type {HTMLInputElement} */ (row.querySelector(".rate-value")).value);
    if (cur && !Number.isNaN(val)) {
      collected[cur] = val;
    }
  });
  collected.INR = 1;
  return collected;
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  statusEl.textContent = "";
  statusEl.classList.remove("error");

  const customSelectors = selectorsJson.value.trim();
  if (customSelectors) {
    try {
      JSON.parse(customSelectors);
    } catch {
      statusEl.textContent = "Invalid selectors JSON";
      statusEl.classList.add("error");
      return;
    }
  }

  await saveSettings({
    apiProvider: apiProvider.value,
    apiKey: apiKey.value.trim(),
    geminiModel: geminiModel.value.trim() || "gemini-2.5-flash",
    exchangeRates: collectRates(),
    selectorsJson: customSelectors,
  });

  statusEl.textContent = "Settings saved.";
});

load();
