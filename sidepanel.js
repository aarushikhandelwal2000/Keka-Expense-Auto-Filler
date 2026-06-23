import { preprocessImage } from "../lib/image-preprocess.js";
import { renderPdfPages } from "../lib/pdf-render.js";
import { extractLineItems, computeInrAmount } from "../lib/vision-api.js";
import { getSettings } from "../lib/storage.js";

/** @typedef {import("../lib/vision-api.js").ExtractedLineItem} LineItem */

const fileInput = /** @type {HTMLInputElement} */ (document.getElementById("file-input"));
const uploadZone = /** @type {HTMLElement} */ (document.getElementById("upload-zone"));
const fileListEl = /** @type {HTMLElement} */ (document.getElementById("file-list"));
const extractBtn = /** @type {HTMLButtonElement} */ (document.getElementById("extract-btn"));
const statusSection = /** @type {HTMLElement} */ (document.getElementById("status-section"));
const statusMessage = /** @type {HTMLElement} */ (document.getElementById("status-message"));
const progressBar = /** @type {HTMLElement} */ (document.getElementById("progress-bar"));
const resultsSection = /** @type {HTMLElement} */ (document.getElementById("results-section"));
const resultsBody = /** @type {HTMLTableSectionElement} */ (document.getElementById("results-body"));
const totalInrEl = /** @type {HTMLElement} */ (document.getElementById("total-inr"));
const fillBtn = /** @type {HTMLButtonElement} */ (document.getElementById("fill-btn"));
const addRowBtn = /** @type {HTMLButtonElement} */ (document.getElementById("add-row-btn"));
const openOptions = /** @type {HTMLAnchorElement} */ (document.getElementById("open-options"));
const defaultCategoryEl = /** @type {HTMLInputElement} */ (document.getElementById("default-category"));
const defaultProjectEl = /** @type {HTMLInputElement} */ (document.getElementById("default-project"));
const defaultCurrencyEl = /** @type {HTMLInputElement} */ (document.getElementById("default-currency"));

/** @type {File[]} */
let selectedFiles = [];

/** @type {LineItem[]} */
let lineItems = [];

openOptions.addEventListener("click", (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

/** Push a default value into every row for a given field key. */
function applyDefaultToAllRows(field, value) {
  lineItems.forEach((item, i) => {
    // @ts-ignore
    item[field] = value;
    const row = resultsBody.children[i];
    const input = /** @type {HTMLInputElement|null} */ (row?.querySelector(`[data-field="${field}"]`));
    if (input) input.value = value;
  });
}

// When a default changes, push it into every row in the table immediately.
defaultCategoryEl.addEventListener("input", () =>
  applyDefaultToAllRows("expenseCategory", defaultCategoryEl.value.trim())
);
defaultProjectEl.addEventListener("input", () =>
  applyDefaultToAllRows("projectCostCenter", defaultProjectEl.value.trim())
);
defaultCurrencyEl.addEventListener("input", () =>
  applyDefaultToAllRows("currency", defaultCurrencyEl.value.trim().toUpperCase())
);

// uploadZone is a <label> wrapping fileInput — clicking the label natively triggers the file
// dialog. A redundant fileInput.click() here would open a double dialog that browsers cancel.

uploadZone.addEventListener("dragover", (e) => {
  e.preventDefault();
  uploadZone.classList.add("dragover");
});

uploadZone.addEventListener("dragleave", () => uploadZone.classList.remove("dragover"));

uploadZone.addEventListener("drop", (e) => {
  e.preventDefault();
  uploadZone.classList.remove("dragover");
  if (e.dataTransfer?.files) {
    addFiles(Array.from(e.dataTransfer.files));
  }
});

fileInput.addEventListener("change", () => {
  if (fileInput.files) {
    addFiles(Array.from(fileInput.files));
    fileInput.value = "";
  }
});

/** @param {File[]} files */
function addFiles(files) {
  const valid = files.filter(
    (f) => f.type.startsWith("image/") || f.type === "application/pdf"
  );
  selectedFiles.push(...valid);
  renderFileList();
  extractBtn.disabled = selectedFiles.length === 0;
}

function renderFileList() {
  if (selectedFiles.length === 0) {
    fileListEl.textContent = "";
    return;
  }
  fileListEl.textContent = selectedFiles.map((f) => `${f.name} (${formatBytes(f.size)})`).join(" · ");
}

/** @param {number} bytes */
function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function setStatus(msg, type = "") {
  statusSection.classList.remove("hidden");
  statusMessage.textContent = msg;
  statusMessage.className = type;
}

function showProgress(show) {
  progressBar.classList.toggle("hidden", !show);
}

extractBtn.addEventListener("click", async () => {
  if (selectedFiles.length === 0) return;

  extractBtn.disabled = true;
  showProgress(true);
  setStatus("Preprocessing images…");

  try {
    const settings = await getSettings();
    if (!settings.apiKey) {
      throw new Error("No API key configured. Click Settings to add your Gemini API key (free at aistudio.google.com).");
    }

    /** @type {Array<{ base64: string, mimeType: string }>} */
    const images = [];

    for (const file of selectedFiles) {
      if (file.type === "application/pdf") {
        setStatus(`Rendering PDF: ${file.name}…`);
        const buffer = await file.arrayBuffer();
        const pages = await renderPdfPages(buffer);
        images.push(...pages);
      } else {
        setStatus(`Preprocessing: ${file.name}…`);
        const processed = await preprocessImage(file);
        images.push(processed);
      }
    }

    if (images.length === 0) {
      throw new Error("No processable images found in uploaded files.");
    }

    setStatus(`Extracting ${images.length} page(s) with vision AI…`);
    const extracted = await extractLineItems(images);

    lineItems = extracted.map((item) => ({
      ...item,
      inrAmount: computeInrAmount(item, settings.exchangeRates),
    }));

    renderTable();
    resultsSection.classList.remove("hidden");
    setStatus(`Extracted ${lineItems.length} line item(s). Review and edit before filling.`, "success");
  } catch (err) {
    console.error(err);
    setStatus(err instanceof Error ? err.message : String(err), "error");
  } finally {
    showProgress(false);
    extractBtn.disabled = selectedFiles.length === 0;
  }
});

function renderTable() {
  resultsBody.innerHTML = "";
  lineItems.forEach((item, index) => {
    resultsBody.appendChild(createRow(item, index));
  });
  updateTotal();
}

/** @param {LineItem} item @param {number} index */
function createRow(item, index) {
  const tr = document.createElement("tr");
  if (item.flags?.length) tr.classList.add("has-flags");

  const fields = [
    "expenseCategory",
    "subcategory",
    "projectCostCenter",
    "merchantName",
    "billNumber",
    "expenseTitle",
    "expenseDate",
    "currency",
    "amount",
    "inrAmount",
    "comment",
  ];

  tr.innerHTML = `<td class="row-num">${index + 1}</td>`;

  for (const field of fields) {
    const td = document.createElement("td");
    if (field === "inrAmount") {
      td.textContent = Number(item.inrAmount ?? 0).toFixed(2);
      td.dataset.field = field;
    } else {
      const input = document.createElement("input");
      input.type = field === "amount" ? "number" : "text";
      input.step = field === "amount" ? "0.01" : undefined;
      input.value = String(item[field] ?? "");
      input.dataset.field = field;
      input.dataset.index = String(index);
      input.addEventListener("input", onCellEdit);
      td.appendChild(input);
    }
    if (item.flags?.length && field !== "comment") td.classList.add("has-flags");
    tr.appendChild(td);
  }

  const flagsTd = document.createElement("td");
  flagsTd.className = "flags-cell";
  flagsTd.textContent = (item.flags ?? []).join(", ");
  tr.appendChild(flagsTd);

  return tr;
}

/** @param {Event} e */
async function onCellEdit(e) {
  const input = /** @type {HTMLInputElement} */ (e.target);
  const index = parseInt(input.dataset.index ?? "0", 10);
  const field = input.dataset.field ?? "";
  if (!lineItems[index]) return;

  if (field === "amount") {
    lineItems[index].amount = input.value;
  } else {
    // @ts-ignore
    lineItems[index][field] = input.value;
  }

  if (field === "amount" || field === "currency") {
    const settings = await getSettings();
    lineItems[index].inrAmount = computeInrAmount(lineItems[index], settings.exchangeRates);
    const row = resultsBody.children[index];
    const inrCell = row?.querySelector('[data-field="inrAmount"]');
    if (inrCell) inrCell.textContent = Number(lineItems[index].inrAmount).toFixed(2);
  }

  updateTotal();
}

function updateTotal() {
  const total = lineItems.reduce((sum, item) => sum + (Number(item.inrAmount) || 0), 0);
  totalInrEl.textContent = total.toFixed(2);
}

addRowBtn.addEventListener("click", () => {
  lineItems.push({
    expenseCategory: "",
    subcategory: "",
    projectCostCenter: "",
    merchantName: "",
    billNumber: "",
    expenseTitle: "",
    expenseDate: "",
    currency: "INR",
    amount: "",
    comment: "",
    flags: ["manual_entry"],
    inrAmount: 0,
  });
  renderTable();
  resultsSection.classList.remove("hidden");
});

/**
 * Convert a File to { name, mimeType, base64 } for sending to the content script.
 * @param {File} file
 * @returns {Promise<{ name: string, mimeType: string, base64: string }>}
 */
async function fileToTransferable(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = /** @type {string} */ (reader.result);
      resolve({ name: file.name, mimeType: file.type, base64: dataUrl.split(",")[1] });
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

fillBtn.addEventListener("click", async () => {
  syncLineItemsFromDom();

  if (lineItems.length === 0) {
    setStatus("No line items to fill.", "error");
    return;
  }

  setStatus("Sending to Keka tab…");

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url?.includes("keka.com")) {
      throw new Error("Open the Keka expense form in the active tab first, then click Fill Keka Form.");
    }

    // Apply defaults from the Defaults bar to every line item before sending.
    const defaultCategory = defaultCategoryEl.value.trim();
    const defaultProject = defaultProjectEl.value.trim();
    const defaultCurrency = defaultCurrencyEl.value.trim().toUpperCase();
    const itemsToFill = lineItems.map((item) => ({
      ...item,
      expenseCategory: defaultCategory || item.expenseCategory,
      projectCostCenter: defaultProject || item.projectCostCenter,
      currency: defaultCurrency || item.currency,
    }));

    // Encode selected files so the content script can attach them to Keka's file input.
    const attachments = await Promise.all(selectedFiles.map(fileToTransferable));

    const response = await chrome.tabs.sendMessage(tab.id, {
      type: "FILL_KEKA_FORM",
      lineItems: itemsToFill,
      attachments,
    });

    if (response?.success) {
      setStatus(response.message || "Form filled. Review and submit manually.", "success");
    } else {
      throw new Error(response?.message || "Content script did not respond. Reload the Keka page and try again.");
    }
  } catch (err) {
    console.error(err);
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("Could not establish connection")) {
      setStatus("Could not reach Keka page. Reload the expense form and try again.", "error");
    } else {
      setStatus(msg, "error");
    }
  }
});

function syncLineItemsFromDom() {
  resultsBody.querySelectorAll("tr").forEach((row, index) => {
    row.querySelectorAll("input[data-field]").forEach((input) => {
      const el = /** @type {HTMLInputElement} */ (input);
      const field = el.dataset.field ?? "";
      if (field && field !== "inrAmount" && lineItems[index]) {
        // @ts-ignore
        lineItems[index][field] = el.value;
      }
    });
  });
}
