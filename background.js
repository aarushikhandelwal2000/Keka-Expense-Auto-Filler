chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((err) => console.error("Failed to set side panel behavior:", err));

chrome.runtime.onInstalled.addListener(() => {
  console.log("Keka Expense Auto-Filler installed");
});
