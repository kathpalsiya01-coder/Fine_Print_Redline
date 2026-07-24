// Finds a Terms of Service / Privacy Policy link on the current page,
// or (if the current page itself IS a policy page) extracts its text directly.

const POLICY_LINK_PATTERNS = [
  /privacy\s*policy/i,
  /terms\s*of\s*service/i,
  /terms\s*(and|&)\s*conditions/i,
  /terms\s*of\s*use/i,
  /cookie\s*policy/i,
  /user\s*agreement/i
];

const POLICY_PAGE_URL_PATTERNS = [
  /privacy/i, /terms/i, /tos/i, /legal/i, /policy/i, /policies/i
];

function looksLikePolicyPage() {
  return POLICY_PAGE_URL_PATTERNS.some((re) => re.test(window.location.pathname));
}

function findPolicyLinks() {
  const anchors = Array.from(document.querySelectorAll("a[href]"));
  const matches = [];
  for (const a of anchors) {
    const text = (a.textContent || "").trim();
    if (!text) continue;
    if (POLICY_LINK_PATTERNS.some((re) => re.test(text))) {
      matches.push({ text, href: a.href });
    }
  }
  // de-dupe by href
  const seen = new Set();
  return matches.filter((m) => {
    if (seen.has(m.href)) return false;
    seen.add(m.href);
    return true;
  });
}

function extractReadableText() {
  // Strip obvious chrome: nav, header, footer, script, style, ads
  const clone = document.body.cloneNode(true);
  clone.querySelectorAll("nav, header, footer, script, style, noscript, iframe, [role='navigation'], [aria-hidden='true']")
    .forEach((el) => el.remove());

  // Prefer <main> or <article> if present — usually the real content
  const main = clone.querySelector("main, article, [role='main']");
  const source = main || clone;

  const text = source.innerText || source.textContent || "";
  return text.replace(/\n{3,}/g, "\n\n").trim();
}

// Message handler: popup asks "what have you got on this page?"
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "SCAN_PAGE") {
    const result = {
      url: window.location.href,
      isPolicyPage: looksLikePolicyPage(),
      policyLinks: findPolicyLinks(),
      pageText: looksLikePolicyPage() ? extractReadableText() : null
    };
    sendResponse(result);
  }
  if (message.type === "EXTRACT_CURRENT_PAGE_TEXT") {
    sendResponse({ text: extractReadableText(), url: window.location.href });
  }
  return true; // keep channel open for async sendResponse safety
});
