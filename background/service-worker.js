// Minimal background worker. Currently just a pass-through / future hub
// for things like caching classification results per URL so we don't
// re-call the LLM every time the popup opens on the same page.

chrome.runtime.onInstalled.addListener(() => {
  console.log("Fine-Print Redline installed.");
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "CACHE_RESULT") {
    chrome.storage.local.set({ [`result:${message.url}`]: message.data }, () => {
      sendResponse({ ok: true });
    });
    return true;
  }
  if (message.type === "GET_CACHED_RESULT") {
    chrome.storage.local.get([`result:${message.url}`], (data) => {
      sendResponse({ data: data[`result:${message.url}`] || null });
    });
    return true;
  }
});
