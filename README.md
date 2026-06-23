# Keka Expense Auto-Filler

Chrome extension (Manifest V3) that extracts receipt data with a vision LLM and auto-fills Keka expense forms.

## Features

- **Side panel** with file upload (PDF + images), editable results table, and **Fill Keka Form** button
- **Vision extraction** via **Google Gemini Flash** (free tier, default), OpenAI GPT-4o, or Anthropic Claude — API key stored in `chrome.storage`, never hardcoded
- **Image preprocessing** before API calls: resize longest edge to 1568px, JPEG ~80% quality, under 5 MB
- **PDF support**: each page rendered to an image and preprocessed
- **Multi-bill documents**: one row per bill with category defaults (food/travel → `G&A - Meetup and Conferences`, visa → `US Travel`)
- **INR conversion** using configurable exchange rates in Options
- **Keka autofill** via content script with label-based field detection and React-friendly event dispatch

## Setup

1. Open Chrome → **Extensions** → enable **Developer mode**
2. Click **Load unpacked** and select this folder:
   ```
   ~/Projects/keka-expense-auto-filler
   ```
3. Click the extension icon to open the **side panel**
4. Open **Settings** (link in side panel or right-click extension → Options)
5. Paste your **Gemini API key** from [aistudio.google.com/apikey](https://aistudio.google.com/apikey) (free, no credit card). Provider defaults to Gemini Flash; switch to OpenAI or Anthropic in Options if needed.
6. Adjust currency → INR rates if needed

## Usage

1. Upload one or more receipts (PDF or image)
2. Click **Extract with Vision AI**
3. Review/edit the table; check flagged fields
4. Open your **Keka expense form** in the active browser tab
5. Click **Fill Keka Form** — the extension fills fields but does **not** submit
6. Review and submit manually in Keka

## Keka field selectors

If Keka's UI changes, open the browser console on the expense page and look for `[Keka Expense Auto-Filler]` logs. Missing fields are logged as `FIELD NOT FOUND`.

Override selectors in **Options → Keka Form Selectors (Advanced)** as JSON:

```json
{
  "expenseCategory": { "labels": ["Expense Category"], "role": "dropdown" },
  "amount": { "labels": ["Amount"], "role": "number" }
}
```

## Project structure

```
manifest.json          MV3 manifest
background.js          Side panel on action click
sidepanel/             Upload UI, extraction, results table
options/               API key, exchange rates, selectors
content/keka-filler.js Keka form autofill
lib/                   Preprocessing, PDF render, vision API, storage
icons/                 Extension icons
```

## Customising for your organisation

### Defaults (no code needed)
Set these in the extension's side panel — they apply to every expense row:

| Field | What to enter |
|---|---|
| **Expense Category** | Exact category name from your Keka dropdown |
| **Project / Cost Center** | Your team's cost center (e.g. `General`, `Engineering`) |
| **Currency** | 3-letter code (e.g. `INR`, `USD`) |

### Subcategory options (`lib/vision-api.js`)
Find the subcategory inference rules and replace the values in quotes with the exact option names shown in *your* Keka account's Sub-Category dropdown:

```
food/restaurant bills     →  "Meetup - Food"
cab/ride receipts         →  "Meetup - Travel"
hotel/stay bills          →  "Meetup - Stay"
conference registrations  →  "Conferences (Registration/Travel/Stay/Meals)"
```

Copy the text character-for-character from your Keka dropdown — spacing and punctuation must match exactly.

### Currency display name (`content/keka-filler.js`)
Keka uses its own labels in the currency dropdown. Find `CURRENCY_DISPLAY_NAMES` and verify the label matches what your Keka instance shows:

```js
INR: "India Rupee"   // copy the exact text from your Keka currency dropdown
```

### Not on Keka?
Update `DEFAULT_FIELD_CONFIG` in `content/keka-filler.js` with the exact label text your expense portal uses for each field. The extension finds fields by matching their visible label text.

## Privacy

Your API key and settings stay in Chrome's synced/local storage. Images are sent only to the vision provider you configure (Gemini, OpenAI, or Anthropic) when you click Extract.
