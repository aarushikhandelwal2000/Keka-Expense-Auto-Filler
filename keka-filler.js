/**
 * Keka Expense Auto-Filler — content script
 * Finds form fields by label text and fills them in a React-friendly way.
 */

const LOG_PREFIX = "[Keka Expense Auto-Filler]";

/** @type {Record<string, { labels: string[], role?: string }>} */
const DEFAULT_FIELD_CONFIG = {
  expenseCategory: {
    labels: ["Expense Category", "Category", "Expense category"],
    role: "dropdown",
  },
  subcategory: {
    labels: ["Sub - Category", "Sub-Category", "Sub Category", "Subcategory", "Sub-category", "Sub category"],
    role: "dropdown",
  },
  projectCostCenter: {
    labels: ["Project/Cost Center", "Project / Cost Center", "Cost Center", "Project"],
    role: "dropdown",
  },
  merchantName: {
    labels: ["Merchant Name", "Merchant", "Vendor", "Vendor Name", "Payee"],
    role: "text",
  },
  billNumber: {
    labels: ["Bill Number", "Bill No", "Invoice Number", "Invoice No", "Receipt No", "Receipt Number"],
    role: "text",
  },
  expenseTitle: {
    labels: ["Expense Title", "Title", "Expense title", "Description"],
    role: "text",
  },
  expenseDate: {
    labels: ["Expense Date", "Date", "Expense date", "Bill Date"],
    role: "date",
  },
  currency: {
    labels: ["Currency"],
    role: "dropdown",
  },
  amount: {
    labels: ["Amount", "Expense Amount", "Bill Amount", "Total Amount"],
    role: "number",
  },
  comment: {
    labels: ["Comment", "Comments", "Remarks", "Notes", "Description"],
    role: "text",
  },
};

/** Labels / patterns for the "add another line item" control */
const ADD_LINE_ITEM_LABELS = [
  "Add line item",
  "Add another",
  "Add Line Item",
  "Add Another",
  "Add expense line",
  "Add another expense",
  "+ Add",
];

/** @param {string} msg @param {'log'|'warn'|'error'} level */
function log(msg, level = "log") {
  console[level](`${LOG_PREFIX} ${msg}`);
}

/**
 * @param {string} selectorsJson
 * @returns {typeof DEFAULT_FIELD_CONFIG}
 */
function mergeFieldConfig(selectorsJson) {
  if (!selectorsJson?.trim()) return DEFAULT_FIELD_CONFIG;
  try {
    const custom = JSON.parse(selectorsJson);
    return { ...DEFAULT_FIELD_CONFIG, ...custom };
  } catch (e) {
    log(`Invalid custom selectors JSON: ${e}. Using defaults.`, "warn");
    return DEFAULT_FIELD_CONFIG;
  }
}

/**
 * Find a form control associated with a label text.
 * @param {string[]} labelTexts
 * @returns {HTMLElement|null}
 */
function findFieldByLabels(labelTexts) {
  const normalizedTargets = labelTexts.map(normalizeText);

  // Strategy 1: <label for="id"> + input
  for (const label of document.querySelectorAll("label")) {
    const text = normalizeText(label.textContent ?? "");
    if (!normalizedTargets.some((t) => text.includes(t) || t.includes(text))) continue;

    const forId = label.getAttribute("for");
    if (forId) {
      const el = document.getElementById(forId);
      if (el) return resolveControl(el);
    }

    const nested = label.querySelector("input, textarea, select, [role='combobox'], [role='listbox']");
    if (nested) return resolveControl(/** @type {HTMLElement} */ (nested));
  }

  // Strategy 2: aria-label / placeholder
  for (const selector of ["input", "textarea", "select", "[role='combobox']", "[contenteditable='true']"]) {
    for (const el of document.querySelectorAll(selector)) {
      const aria = normalizeText(el.getAttribute("aria-label") ?? "");
      const placeholder = normalizeText(el.getAttribute("placeholder") ?? "");
      if (
        normalizedTargets.some((t) => aria.includes(t) || placeholder.includes(t))
      ) {
        return resolveControl(/** @type {HTMLElement} */ (el));
      }
    }
  }

  // Strategy 3: label text in nearby container (common in React form libraries)
  const candidates = document.querySelectorAll(
    ".form-group, .field, .form-field, [class*='form-group'], [class*='FormField'], [class*='field-wrapper'], div"
  );

  for (const container of candidates) {
    const labelEl = container.querySelector(
      "label, span, p, .label, [class*='label'], [class*='Label']"
    );
    if (!labelEl) continue;
    const text = normalizeText(labelEl.textContent ?? "");
    if (!normalizedTargets.some((t) => text.includes(t))) continue;

    const control = container.querySelector(
      "input:not([type='hidden']), textarea, select, [role='combobox'], [role='listbox'], [contenteditable='true'], button[aria-haspopup='listbox']"
    );
    if (control) return resolveControl(/** @type {HTMLElement} */ (control));
  }

  return null;
}

/** @param {HTMLElement} el */
function resolveControl(el) {
  if (el.matches("[role='combobox'], [role='listbox'], button[aria-haspopup]")) return el;

  // React-select / custom dropdown wrappers often wrap a hidden input
  const wrapper = el.closest(
    "[class*='select'], [class*='dropdown'], [class*='Select'], [class*='Dropdown']"
  );
  if (wrapper) {
    const trigger =
      wrapper.querySelector("[role='combobox'], button[aria-haspopup='listbox'], input") ?? wrapper;
    return /** @type {HTMLElement} */ (trigger);
  }

  return el;
}

/** @param {string} s */
function normalizeText(s) {
  return s.replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * Set native input/textarea value and dispatch React-friendly events.
 * @param {HTMLInputElement|HTMLTextAreaElement} element
 * @param {string} value
 */
function setNativeValue(element, value) {
  const proto =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;

  const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
  if (descriptor?.set) {
    descriptor.set.call(element, value);
  } else {
    element.value = value;
  }

  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

/**
 * Fill a dropdown by opening it and clicking the matching option.
 * @param {HTMLElement} trigger
 * @param {string} value
 * @returns {boolean}
 */
async function fillDropdown(trigger, value) {
  if (!value) return false;

  trigger.focus();
  trigger.click();
  await sleep(250);

  // If the trigger is a search-enabled combobox input, type the value so Keka filters the list
  // to existing matches only — this prevents "Create new" options from appearing.
  const searchInput =
    trigger instanceof HTMLInputElement
      ? trigger
      : trigger.querySelector("input");
  if (searchInput instanceof HTMLInputElement) {
    setNativeValue(searchInput, value);
    await sleep(300);
  }

  const option = findDropdownOption(value);
  if (!option) {
    log(`Dropdown option not found for "${value}" — no existing entry selected`, "warn");
    trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    return false;
  }

  option.scrollIntoView({ block: "nearest" });
  option.click();
  await sleep(150);
  return true;
}

// Patterns that indicate a "create new" option rather than an existing item.
const CREATE_NEW_PATTERNS = /\b(create|add|new)\b/i;

// Map ISO currency codes to the display names Keka uses in its dropdown.
const CURRENCY_DISPLAY_NAMES = {
  INR: "India Rupee",
  USD: "US Dollar",
  EUR: "Euro",
  GBP: "British Pound",
  AED: "UAE Dirham",
  SGD: "Singapore Dollar",
};

/** @param {string} value */
function findDropdownOption(value) {
  const target = normalizeText(value);
  const selectors = [
    "[role='option']",
    "[role='menuitem']",
    "li[class*='option']",
    ".dropdown-item",
    "[class*='Option']",
    "[class*='option']",
  ];

  /** @type {HTMLElement[]} */
  const options = [];
  for (const sel of selectors) {
    options.push(...Array.from(document.querySelectorAll(sel)));
  }

  // Exclude "Create new …" / "Add new …" type options so we never accidentally create an entry.
  const existing = options.filter((el) => !CREATE_NEW_PATTERNS.test(el.textContent ?? ""));

  // Exact match first
  let match = existing.find((el) => normalizeText(el.textContent ?? "") === target);
  if (match) return match;

  // Partial match: option text contains the search value
  match = existing.find((el) => normalizeText(el.textContent ?? "").includes(target));
  if (match) return match;

  // Loose match: search value contains option text (only use for unambiguous short names)
  match = existing.find((el) => {
    const optText = normalizeText(el.textContent ?? "");
    return optText.length > 2 && target.includes(optText);
  });
  return match ?? null;
}

/**
 * @param {string} fieldKey
 * @param {typeof DEFAULT_FIELD_CONFIG[string]} config
 * @param {string} value
 */
async function fillField(fieldKey, config, value) {
  if (!value && fieldKey !== "comment") {
    log(`Skipping empty field: ${fieldKey}`, "log");
    return true;
  }

  const el = findFieldByLabels(config.labels);
  if (!el) {
    log(`FIELD NOT FOUND: ${fieldKey} (labels: ${config.labels.join(", ")})`, "error");
    return false;
  }

  log(`Filling ${fieldKey} → "${value}"`);

  if (config.role === "dropdown") {
    // For currency, translate the ISO code to the display name Keka shows in its dropdown.
    const dropdownValue = fieldKey === "currency"
      ? (CURRENCY_DISPLAY_NAMES[value.toUpperCase()] ?? value)
      : value;
    const ok = await fillDropdown(el, dropdownValue);
    if (!ok) log(`Failed to select dropdown value for ${fieldKey}`, "warn");
    return ok;
  }

  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    if (config.role === "date") {
      // Standard date input expects YYYY-MM-DD; custom pickers often accept DD/MM/YYYY or similar.
      // Normalize to ISO first, then reformat to DD/MM/YYYY as a fallback for custom pickers.
      const iso = normalizeDate(value);
      if (el.type === "date") {
        setNativeValue(el, iso);
      } else {
        // Keka date picker expects DD-Month-YYYY (e.g. 07-June-2026)
        const MONTH_LABELS = ["January","February","March","April","May","June",
          "July","August","September","October","November","December"];
        const [yyyy, mm, dd] = iso.split("-");
        const monthName = MONTH_LABELS[parseInt(mm, 10) - 1];
        setNativeValue(el, `${dd}-${monthName}-${yyyy}`);
      }
    } else {
      setNativeValue(el, value);
    }
    return true;
  }

  if (el.isContentEditable) {
    el.textContent = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  }

  // Fallback: try filling an input inside the trigger wrapper
  const inner = el.querySelector("input, textarea");
  if (inner instanceof HTMLInputElement || inner instanceof HTMLTextAreaElement) {
    setNativeValue(inner, value);
    return true;
  }

  log(`Unsupported control type for ${fieldKey}`, "warn");
  return false;
}

const MONTH_NAMES = {
  january: "01", february: "02", march: "03", april: "04",
  may: "05", june: "06", july: "07", august: "08",
  september: "09", october: "10", november: "11", december: "12",
  jan: "01", feb: "02", mar: "03", apr: "04",
  jun: "06", jul: "07", aug: "08",
  sep: "09", oct: "10", nov: "11", dec: "12",
};

/** @param {string} dateStr */
function normalizeDate(dateStr) {
  if (!dateStr) return "";

  const s = dateStr.trim();

  // Already ISO YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  // DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY (Indian bill format, day-first)
  // Treat any numeric separator format as day/month/year because Indian bills use this order.
  const numeric = s.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})$/);
  if (numeric) {
    const [, dd, mm, yyyy] = numeric;
    return `${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
  }

  // "7 June 2026" or "07 Jun 2026" (day first, then month name)
  const dayMonthYear = s.match(/^(\d{1,2})[- ]([A-Za-z]+)[,\- ]+(\d{4})$/);
  if (dayMonthYear) {
    const [, dd, mon, yyyy] = dayMonthYear;
    const mm = MONTH_NAMES[mon.toLowerCase()];
    if (mm) return `${yyyy}-${mm}-${dd.padStart(2, "0")}`;
  }

  // "June 7, 2026" or "June 7 2026" (month name first)
  const monthDayYear = s.match(/^([A-Za-z]+)[,\- ]+(\d{1,2})[,\- ]+(\d{4})$/);
  if (monthDayYear) {
    const [, mon, dd, yyyy] = monthDayYear;
    const mm = MONTH_NAMES[mon.toLowerCase()];
    if (mm) return `${yyyy}-${mm}-${dd.padStart(2, "0")}`;
  }

  // "07-Jun-2026" or "07 Jun 2026" already caught above; last resort: browser Date parse.
  // Use UTC methods to prevent timezone drift shifting the day.
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(d.getUTCDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }

  return s; // unrecognised — return as-is
}

/** @returns {HTMLElement|null} */
function findAddLineItemButton() {
  for (const label of ADD_LINE_ITEM_LABELS) {
    const target = normalizeText(label);
    for (const el of document.querySelectorAll("button, a, [role='button'], span")) {
      const text = normalizeText(el.textContent ?? "");
      if (text === target || text.includes(target)) {
        return /** @type {HTMLElement} */ (el.closest("button, a, [role='button']") ?? el);
      }
    }
  }
  return null;
}

/**
 * Click the Add line item button and wait until a new file input actually appears in the DOM.
 * Keka sometimes ignores a click if the button is not in viewport or React state is busy.
 * We verify by counting file inputs before vs after — only return true once the count grows.
 * @param {number} maxAttempts  total number of click attempts before giving up
 * @returns {Promise<boolean>}
 */
async function clickAddLineItemAndWaitForNewRow(maxAttempts = 8) {
  const countBefore = document.querySelectorAll("input[type='file']").length;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const btn = findAddLineItemButton();
    if (!btn) {
      log(`Add line item button not found (attempt ${attempt + 1}/${maxAttempts}), retrying…`, "warn");
      await sleep(600);
      continue;
    }

    // Scroll to bottom first so Keka's click handler activates, then center the button.
    window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
    await sleep(200);
    btn.scrollIntoView({ block: "center", behavior: "smooth" });
    await sleep(300);
    btn.click();
    log(`Clicked Add line item (attempt ${attempt + 1}), waiting for new row…`);

    // Poll up to 3 s for a new file input to appear.
    for (let poll = 0; poll < 15; poll++) {
      await sleep(200);
      const countNow = document.querySelectorAll("input[type='file']").length;
      if (countNow > countBefore) {
        log(`New row confirmed after ~${(poll + 1) * 200}ms (inputs: ${countBefore}→${countNow})`);
        return true;
      }
    }

    log(`Click had no effect (attempt ${attempt + 1}/${maxAttempts}), retrying…`, "warn");
  }

  log("Could not confirm a new row appeared after all attempts", "error");
  return false;
}

/** @param {number} ms */
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * @typedef {Object} LineItem
 * @property {string} expenseCategory
 * @property {string} subcategory
 * @property {string} projectCostCenter
 * @property {string} merchantName
 * @property {string} billNumber
 * @property {string} expenseTitle
 * @property {string} expenseDate
 * @property {string} currency
 * @property {string|number} amount
 * @property {string} [comment]
 */

/**
 * Fill one expense line (main or additional).
 * @param {LineItem} item
 * @param {typeof DEFAULT_FIELD_CONFIG} fieldConfig
 * @param {boolean} isFirst
 * @returns {Promise<{ required: boolean[] }>}
 */
async function fillLineItem(item, fieldConfig, isFirst) {
  const required = [];

  // Required fields — failure counts as an error.
  required.push(await fillField("expenseCategory", fieldConfig.expenseCategory, item.expenseCategory));
  required.push(await fillField("expenseTitle", fieldConfig.expenseTitle, item.expenseTitle));
  required.push(await fillField("expenseDate", fieldConfig.expenseDate, item.expenseDate));
  required.push(await fillField("currency", fieldConfig.currency, item.currency));
  required.push(await fillField("amount", fieldConfig.amount, String(item.amount ?? "")));

  // Optional fields — failure is a warning only.
  const tryOptional = async (key, config, value) => {
    if (!value) return;
    const ok = await fillField(key, config, value);
    if (!ok) log(`Optional field "${key}" not found on this form — skipping`, "warn");
  };

  await tryOptional("subcategory", fieldConfig.subcategory, item.subcategory);
  await tryOptional("projectCostCenter", fieldConfig.projectCostCenter, item.projectCostCenter);
  await tryOptional("merchantName", fieldConfig.merchantName, item.merchantName);
  await tryOptional("billNumber", fieldConfig.billNumber, item.billNumber);

  const commentValue = item.comment || (isFirst ? "" : `Auto-filled line: ${item.expenseTitle}`);
  await tryOptional("comment", fieldConfig.comment, commentValue);

  return { required };
}

/**
 * Returns all file inputs on the page that look like receipt attachment slots.
 * @returns {HTMLInputElement[]}
 */
function findAttachmentInputs() {
  const all = /** @type {HTMLInputElement[]} */ (
    Array.from(document.querySelectorAll("input[type='file']"))
  );
  const receipt = all.filter((el) => {
    const accepts = el.getAttribute("accept") ?? "";
    const ariaLabel = (el.getAttribute("aria-label") ?? "").toLowerCase();
    const name = (el.getAttribute("name") ?? "").toLowerCase();
    return (
      accepts.includes("pdf") ||
      accepts.includes("image") ||
      ariaLabel.includes("attach") ||
      ariaLabel.includes("receipt") ||
      ariaLabel.includes("upload") ||
      name.includes("attach") ||
      name.includes("receipt")
    );
  });
  // If heuristics matched nothing, fall back to all file inputs on the page.
  return receipt.length ? receipt : all;
}

/**
 * Attach files to the last file input on the page.
 * This is called BEFORE any fields are filled for the row, so Keka has not yet
 * pre-rendered the next empty row — the last input is always the current row's slot.
 * @param {Array<{ name: string, mimeType: string, base64: string }>} attachments
 */
async function attachFilesToCurrentRow(attachments) {
  if (!attachments?.length) return;

  const inputs = findAttachmentInputs();
  const attachInput = inputs[inputs.length - 1];

  if (!attachInput) {
    log("No file input found on page — skipping attachment", "warn");
    return;
  }

  const dt = new DataTransfer();
  for (const { name, mimeType, base64 } of attachments) {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const file = new File([bytes], name, { type: mimeType });
    dt.items.add(file);
  }

  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "files");
  if (descriptor?.set) {
    descriptor.set.call(attachInput, dt.files);
  } else {
    attachInput.files = dt.files;
  }

  attachInput.dispatchEvent(new Event("change", { bubbles: true }));
  attachInput.dispatchEvent(new Event("input", { bubbles: true }));
  log(`Attached ${attachments.length} file(s) to row`);
}

/** @param {LineItem[]} lineItems */
async function fillKekaForm(lineItems, attachments) {
  log(`Starting fill with ${lineItems.length} line item(s)`);

  const stored = await chrome.storage.sync.get({ selectorsJson: "" });
  const fieldConfig = mergeFieldConfig(stored.selectorsJson);

  const errors = [];

  for (let i = 0; i < lineItems.length; i++) {
    if (i > 0) {
      const rowAdded = await clickAddLineItemAndWaitForNewRow(8);
      if (!rowAdded) {
        errors.push(`Line ${i + 1}: could not add a new expense row — Keka did not render a new row after repeated clicks`);
        log("COULD NOT ADD NEW ROW — stopping here", "error");
        break;
      }
    }

    // 1. Attach the file FIRST — before any fields are filled.
    //    At this point Keka has not yet pre-rendered the next empty row, so the
    //    last file input on the page is always this row's upload slot.
    const rowAttachments = attachments.length === lineItems.length
      ? [attachments[i]]
      : attachments;
    await attachFilesToCurrentRow(rowAttachments);
    await sleep(200); // let Keka process the upload before we start filling fields

    // 2. Fill the form fields.
    const item = lineItems[i];
    log(`Filling line item ${i + 1}: ${item.expenseTitle || "(untitled)"}`);
    const { required } = await fillLineItem(item, fieldConfig, i === 0);
    if (required.includes(false)) {
      errors.push(`Line ${i + 1}: one or more fields could not be filled — check console`);
    }
  }

  log("Fill complete. Review the form and submit manually.");
  return {
    success: errors.length === 0,
    message:
      errors.length === 0
        ? `Filled ${lineItems.length} line item(s). Review and submit manually.`
        : `Partially filled with issues: ${errors.join("; ")}`,
    errors,
  };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "FILL_KEKA_FORM") return;

  fillKekaForm(message.lineItems ?? [], message.attachments ?? [])
    .then(sendResponse)
    .catch((err) => {
      log(String(err), "error");
      sendResponse({ success: false, message: String(err) });
    });

  return true;
});

log("Content script loaded");
