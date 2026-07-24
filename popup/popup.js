const apiKeyInput = document.getElementById("apiKey");
const saveKeyBtn = document.getElementById("saveKey");
const keyStatus = document.getElementById("keyStatus");
const scanBtn = document.getElementById("scanBtn");
const statusEl = document.getElementById("status");
const resultsEl = document.getElementById("results");

// Load saved key on open
chrome.storage.local.get(["groqApiKey"], (data) => {
  if (data.groqApiKey) {
    apiKeyInput.value = data.groqApiKey;
    keyStatus.textContent = "Key loaded from storage.";
  }
});

saveKeyBtn.addEventListener("click", () => {
  const key = apiKeyInput.value.trim();
  chrome.storage.local.set({ groqApiKey: key }, () => {
    keyStatus.textContent = "Saved.";
  });
});

function getActiveTab() {
  return new Promise((resolve) => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => resolve(tabs[0]));
  });
}

function sendMessageToTab(tabId, message) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(response);
      }
    });
  });
}

function renderFlags(flags, suppressedCount, hallucinationRate) {
  resultsEl.innerHTML = "";

  const summary = document.createElement("p");
  summary.className = "muted";
  summary.textContent = `${flags.length} grounded flag(s) shown. `
    + `${suppressedCount} suppressed as ungrounded `
    + `(hallucination rate: ${(hallucinationRate * 100).toFixed(1)}%).`;
  resultsEl.appendChild(summary);

  if (flags.length === 0) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = "No risky clauses found in this policy (or none passed grounding).";
    resultsEl.appendChild(p);
    return;
  }

  for (const flag of flags) {
    const div = document.createElement("div");
    div.className = `flag ${flag.risk_level === "risky" ? "risky" : "standard"}`;
    div.innerHTML = `
      <div class="category">${flag.category} — ${flag.risk_level}</div>
      <div class="quote">"${flag.quote}"</div>
    `;
    resultsEl.appendChild(div);
  }
}

scanBtn.addEventListener("click", async () => {
  const apiKey = apiKeyInput.value.trim();
  if (!apiKey) {
    statusEl.textContent = "Add your Groq API key above first.";
    return;
  }

  statusEl.textContent = "Reading page...";
  resultsEl.innerHTML = "";

  const tab = await getActiveTab();

  let pageData;
  try {
    pageData = await sendMessageToTab(tab.id, { type: "SCAN_PAGE" });
  } catch (e) {
    statusEl.textContent = "Could not read this page (try reloading the tab).";
    return;
  }

  let policyText = pageData.pageText;

  if (!policyText && pageData.policyLinks.length > 0) {
    statusEl.textContent = `This looks like a landing page. Found a policy link: `
      + `"${pageData.policyLinks[0].text}". Open it and scan again.`;
    return;
  }

  if (!policyText) {
    // Fallback: just grab whatever text is on the current page and try anyway
    const extracted = await sendMessageToTab(tab.id, { type: "EXTRACT_CURRENT_PAGE_TEXT" });
    policyText = extracted.text;
  }

  if (!policyText || policyText.length < 200) {
    statusEl.textContent = "Not enough text found to analyze. Try navigating directly to the policy page.";
    return;
  }

  const chunks = chunkText(policyText);

  try {
    const flags = await classifyPolicy(policyText, apiKey, (done, total) => {
      statusEl.textContent = `Classifying: chunk ${done}/${total}...`;
    });

    const { displayedFlags, suppressedHallucinations, hallucinationRate } =
      applyGroundingGate(flags, policyText);

    statusEl.textContent = `Done. Analyzed ${chunks.length} chunk(s).`;
    renderFlags(displayedFlags, suppressedHallucinations.length, hallucinationRate);

    // Cache for eval / debugging
    chrome.runtime.sendMessage({
      type: "CACHE_RESULT",
      url: pageData.url,
      data: { flags: displayedFlags, suppressedHallucinations, hallucinationRate, timestamp: Date.now() }
    });
  } catch (e) {
    statusEl.textContent = `Error: ${e.message}`;
  }
});
