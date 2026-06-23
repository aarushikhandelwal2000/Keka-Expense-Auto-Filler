import { getSettings } from "./storage.js";

const EXTRACTION_PROMPT = `You are a receipt and invoice extraction assistant. Analyze the provided image(s) and extract EVERY separate bill/receipt/invoice as its own line item.

Return ONLY a valid JSON array (no markdown, no commentary). Each element must have exactly these keys:
- expenseCategory (string)
- subcategory (string)
- projectCostCenter (string)
- merchantName (string, the first heading / business name printed on the bill)
- billNumber (string, invoice or receipt number printed on the bill, e.g. "INV-2045" or "RCP-00123")
- expenseTitle (string, a short human-readable description of what was purchased, e.g. "Food bill", "Flight ticket", "Hotel stay")
- expenseDate (string, ALWAYS output as YYYY-MM-DD — see date rules below)
- currency (string, 3-letter code e.g. USD, INR, EUR)
- amount (number, the total payable amount for that bill)
- comment (string, any extra notes)
- flags (string array, list any fields you could not read confidently or had to guess)

Rules:
1. A single document may contain multiple bills — output one array element per bill.
2. Leave any field as an empty string "" if not found confidently, and add a flag explaining what was missing.
3. merchantName: use the largest / first heading on the bill (business name). If not present, leave "" and flag "merchantName_missing".
4. billNumber: look for labels like "Invoice No", "Bill No", "Receipt No", "Order ID". If not found, output "could not find bill number" and flag "billNumber_missing".
5. expenseTitle: infer a short description from the bill type and merchant, e.g.:
   - Restaurant / café / food delivery / dining items → "Food bill"
   - Ride-hailing (Uber, Ola, Namma Yatri, Rapido, auto, cab) → "Cab / ride"
   - Flight / airline → "Flight ticket"
   - Hotel / Airbnb / stay / accommodation → "Hotel stay"
   - Conference / event registration → "Conference registration"
   - Visa / consulate → "Visa fee"
   - Otherwise use the merchant name or bill type.
6. subcategory: infer from the bill content using EXACTLY these values (copy them character-for-character):
   - Bill contains food/restaurant/café/dining items, or is from a food-delivery app (Swiggy, Zomato) → "Meetup - Food"
   - Bill is a ride receipt from Uber, Ola, Namma Yatri, Rapido, or any cab/auto/ride-hailing service → "Meetup - Travel"
   - Bill is a conference or event registration fee → "Conferences (Registration/Travel/Stay/Meals)"
   - Bill is for a hotel, Airbnb, guesthouse, hostel, or any accommodation stay → "Meetup - Stay"
   - Anything else → leave "" (user will pick)
7. expenseCategory inference (use these EXACT names):
   - food, meals, restaurants, dining, ride-hailing, travel, flights, hotels, conferences, meetups → "G&A - Meetup and Conferences"
   - visa fees, visa application, consulate → "US Travel"
   - For anything else, leave expenseCategory blank and flag "category_uncertain".
8. amount must be numeric only (no currency symbols).
9. If currency is unclear, default to "INR" for bills that appear to be from India; otherwise flag "currency_uncertain".
10. DATE RULES — expenseDate must ALWAYS be output as YYYY-MM-DD. The bill may print the date in many formats; parse all of them:
    - "7 June 2026" → "2026-06-07"
    - "June 7, 2026" or "June 7 2026" → "2026-06-07"
    - "07 Jun 2026" or "07-Jun-2026" → "2026-06-07"
    - "7/6/2026" or "07/06/2026" (day/month/year, common on Indian bills) → "2026-06-07"
    - "2026-06-07" → "2026-06-07" (already ISO)
    - If the date is genuinely unreadable, leave "" and flag "expenseDate_missing".
    Never output a date in any format other than YYYY-MM-DD.

Example output:
[
  {
    "expenseCategory": "G&A - Meetup and Conferences",
    "subcategory": "Meetup - Food",
    "projectCostCenter": "",
    "merchantName": "Cafe Mocha",
    "billNumber": "RCP-00421",
    "expenseTitle": "Food bill",
    "expenseDate": "2025-06-15",
    "currency": "INR",
    "amount": 1250,
    "comment": "",
    "flags": ["projectCostCenter_missing"]
  }
]`;

/**
 * @typedef {Object} ExtractedLineItem
 * @property {string} expenseCategory
 * @property {string} subcategory
 * @property {string} projectCostCenter
 * @property {string} merchantName
 * @property {string} billNumber
 * @property {string} expenseTitle
 * @property {string} expenseDate
 * @property {string} currency
 * @property {number|string} amount
 * @property {string} [comment]
 * @property {string[]} flags
 * @property {number} [inrAmount]
 */

/**
 * @param {Array<{ base64: string, mimeType: string }>} images
 * @returns {Promise<ExtractedLineItem[]>}
 */
export async function extractLineItems(images) {
  const settings = await getSettings();
  if (!settings.apiKey) {
    throw new Error("API key not configured. Open extension Options and add your vision API key.");
  }

  let raw;
  switch (settings.apiProvider) {
    case "anthropic":
      raw = await callAnthropic(settings.apiKey, images);
      break;
    case "openai":
      raw = await callOpenAI(settings.apiKey, images);
      break;
    default:
      raw = await callGemini(settings.apiKey, settings.geminiModel, images);
      break;
  }

  return parseExtractionResponse(raw);
}

/**
 * @param {string} text
 * @returns {ExtractedLineItem[]}
 */
export function parseExtractionResponse(text) {
  const trimmed = text.trim();
  const jsonMatch = trimmed.match(/\[[\s\S]*\]/);
  if (!jsonMatch) {
    throw new Error("Model did not return a JSON array. Raw response: " + trimmed.slice(0, 500));
  }

  /** @type {ExtractedLineItem[]} */
  const items = JSON.parse(jsonMatch[0]);
  if (!Array.isArray(items)) {
    throw new Error("Expected JSON array from model");
  }

  return items.map(normalizeLineItem);
}

/** @param {Partial<ExtractedLineItem>} item */
function normalizeLineItem(item) {
  return {
    expenseCategory: String(item.expenseCategory ?? "").trim(),
    subcategory: String(item.subcategory ?? "").trim() || "Meetup - Food",
    projectCostCenter: String(item.projectCostCenter ?? "").trim() || "General",
    merchantName: String(item.merchantName ?? "").trim(),
    billNumber: String(item.billNumber ?? "").trim() || "could not find bill number",
    expenseTitle: String(item.expenseTitle ?? "").trim(),
    expenseDate: String(item.expenseDate ?? "").trim(),
    currency: String(item.currency ?? "").trim().toUpperCase() || "INR",  // content script maps INR → "Indian Rupee" for the dropdown
    amount: item.amount ?? "",
    comment: String(item.comment ?? "").trim(),
    flags: Array.isArray(item.flags) ? item.flags.map(String) : [],
  };
}

/**
 * @param {string} apiKey
 * @param {string} model
 * @param {Array<{ base64: string, mimeType: string }>} images
 */
async function callGemini(apiKey, model, images) {
  const parts = [
    { text: EXTRACTION_PROMPT },
    ...images.map((img) => ({
      inline_data: {
        mime_type: img.mimeType,
        data: img.base64,
      },
    })),
  ];

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      contents: [{ role: "user", parts }],
      generationConfig: {
        temperature: 0,
        maxOutputTokens: 4096,
        responseMimeType: "application/json",
      },
    }),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`Gemini API error (${response.status}): ${err}`);
  }

  const data = await response.json();
  const partsOut = data.candidates?.[0]?.content?.parts ?? [];
  return partsOut.map((p) => p.text ?? "").join("");
}

/**
 * @param {string} apiKey
 * @param {Array<{ base64: string, mimeType: string }>} images
 */
async function callOpenAI(apiKey, images) {
  const content = [
    { type: "text", text: EXTRACTION_PROMPT },
    ...images.map((img) => ({
      type: "image_url",
      image_url: {
        url: `data:${img.mimeType};base64,${img.base64}`,
        detail: "high",
      },
    })),
  ];

  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "gpt-4o",
      messages: [{ role: "user", content }],
      max_tokens: 4096,
      temperature: 0,
    }),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`OpenAI API error (${response.status}): ${err}`);
  }

  const data = await response.json();
  return data.choices?.[0]?.message?.content ?? "";
}

/**
 * @param {string} apiKey
 * @param {Array<{ base64: string, mimeType: string }>} images
 */
async function callAnthropic(apiKey, images) {
  const content = [
    ...images.map((img) => ({
      type: "image",
      source: {
        type: "base64",
        media_type: img.mimeType,
        data: img.base64,
      },
    })),
    { type: "text", text: EXTRACTION_PROMPT },
  ];

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "claude-sonnet-4-20250514",
      max_tokens: 4096,
      messages: [{ role: "user", content }],
    }),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`Anthropic API error (${response.status}): ${err}`);
  }

  const data = await response.json();
  const block = data.content?.find((b) => b.type === "text");
  return block?.text ?? "";
}

/**
 * @param {ExtractedLineItem} item
 * @param {Record<string, number>} exchangeRates
 * @returns {number}
 */
export function computeInrAmount(item, exchangeRates) {
  const amount = parseFloat(String(item.amount));
  if (Number.isNaN(amount)) return 0;

  const currency = (item.currency || "INR").toUpperCase();
  const rate = exchangeRates[currency] ?? exchangeRates.USD ?? 83.5;
  if (currency === "INR") return Math.round(amount * 100) / 100;
  return Math.round(amount * rate * 100) / 100;
}
