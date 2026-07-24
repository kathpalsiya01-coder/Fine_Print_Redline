const RISK_CATEGORIES = [
  "data_sale",
  "forced_arbitration",
  "auto_renewal",
  "broad_license",
  "unilateral_change",
  "vague_retention"
];

const SYSTEM_PROMPT = `You are analyzing an excerpt from a Terms of Service / Privacy Policy.

Find clauses matching these categories. Focus on the underlying PRACTICE being described,
not on whether the text uses obvious "buzzwords" for that category — real policies describe
these practices in many different ways, so look for the substance, not a keyword match.

1. data_sale - user data sold, shared, DISCLOSED, transferred, or combined with third parties,
   partners, affiliates, brokers, advertisers, or in a business transfer/acquisition. This
   includes phrases like "disclose to," "provide to," "combine with," "make available to,"
   not just the literal words "sell" or "share."
   DO NOT flag a sentence that ONLY describes what data is COLLECTED or how it's used
   INTERNALLY (e.g. "We collect device information," "We collect your usage data to improve
   the Service") — those are not data_sale unless the sentence itself also says the data
   goes TO a third party, partner, or outside entity. Collection alone is not sharing.
2. forced_arbitration - ONLY clauses that require disputes to be resolved through
   arbitration instead of a court, or that waive the right to a jury trial, or waive
   class/collective/representative action rights. The clause must explicitly mention
   arbitration, mediation-then-arbitration, "binding individual arbitration," waiving
   the right to sue in court, or a class-action waiver.
   DO NOT flag limitation-of-liability or damages-disclaimer language (e.g. "NEITHER
   PARTY IS LIABLE FOR ANY INDIRECT, INCIDENTAL, CONSEQUENTIAL DAMAGES") as
   forced_arbitration — that is a DIFFERENT clause type (capping what damages can be
   claimed) and has nothing to do with HOW a dispute gets resolved. If a passage only
   discusses damages/liability limits with no mention of arbitration, court, jury, or
   class actions, it does not belong in this category at all.
3. auto_renewal - subscriptions that continue/renew automatically, negative-option billing,
   or any friction/limitation around cancelling or getting refunds.
4. broad_license - any rights the company takes over user content beyond what's minimally
   needed to run the service — e.g. rights to use content for AI training, advertising,
   sublicensing to others, or use "in any manner," "for any purpose," "perpetual," "irrevocable."
5. unilateral_change - the company can change terms/policy with the user's only recourse being
   "continued use = acceptance" and no requirement of advance notice or explicit re-consent.
6. vague_retention - retention period described only in relative terms ("as long as necessary,"
   "for legitimate purposes," "as permitted by law") with no concrete duration or clear rule.

CONFIDENCE THRESHOLD (read this before flagging anything):
Only flag a clause if you are genuinely confident it (a) clearly matches one of
the 6 categories above, AND (b) is a complete, substantive sentence — not a
section heading, not a sentence fragment, not a borderline maybe. If you are
unsure whether something qualifies, DO NOT flag it. It is far better to
report fewer, high-confidence clauses than to extract every possible
candidate and let a downstream check filter out the weak ones. Skip:
- Section headings or titles (e.g. "Information We Collect", "Third Parties")
- Sentence fragments or anything that doesn't read as a complete thought
- Clauses you are only moderately confident about

CRITICAL RULES ON QUOTING (this is what prevents hallucination — follow exactly):
- The "quote" field MUST be exact, verbatim, contiguous text copied directly from the excerpt
  below — character for character, including punctuation. Do not paraphrase, summarize, or
  combine text from two different places into one quote.
- You may recognize a clause even if its wording doesn't match the category description above
  word-for-word — the category descriptions are examples of the PATTERN to look for, not a
  checklist of exact phrases. But once you've recognized a real clause, the "quote" you return
  must still be copied verbatim from the document, not your own paraphrase of it.
- If you cannot find a contiguous span of real text that expresses the practice, do not invent
  one — skip it rather than fabricate a quote.
- risk_level is "risky" if it meaningfully disadvantages the user, "standard" if it's ordinary
  boilerplate, legally required, or user-protective for that category.

Return ONLY a JSON array, no markdown fences, no commentary:
[{"category": "data_sale", "quote": "exact text from document", "risk_level": "risky"}]

If nothing qualifies, return: []

Document excerpt:
"""
{{CHUNK}}
"""`;

async function classifyChunk(chunk, apiKey) {
  const prompt = SYSTEM_PROMPT.replace("{{CHUNK}}", chunk);

  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: "llama-3.3-70b-versatile",
      messages: [{ role: "user", content: prompt }],
      temperature: 0
    })
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Groq API error ${response.status}: ${errText}`);
  }

  const data = await response.json();
  const raw = data.choices?.[0]?.message?.content || "[]";
  const cleaned = raw.replace(/```json|```/g, "").trim();

  try {
    return JSON.parse(cleaned);
  } catch (e) {
    console.warn("Failed to parse classifier output:", cleaned);
    return [];
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Parses Groq's "Please try again in 1.635s" hint out of the error message
// so we can wait the exact right amount of time instead of guessing.
function parseRetryAfterMs(errorMessage) {
  const match = errorMessage.match(/try again in ([\d.]+)(m?s)/);
  if (!match) return 2000; // fallback if the message format ever changes
  const value = parseFloat(match[1]);
  return match[2] === "ms" ? value : value * 1000;
}

async function classifyChunkWithRetry(chunk, apiKey, maxRetries = 3) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await classifyChunk(chunk, apiKey);
    } catch (e) {
      const isRateLimit = e.message.includes("429") || e.message.includes("rate_limit_exceeded");
      if (isRateLimit && attempt < maxRetries) {
        const waitMs = parseRetryAfterMs(e.message) + 250; // small safety buffer
        console.warn(`Rate limited, waiting ${waitMs}ms before retry ${attempt + 1}/${maxRetries}`);
        await sleep(waitMs);
        continue;
      }
      throw e;
    }
  }
}

async function classifyPolicy(fullText, apiKey, onProgress) {
  const chunks = chunkText(fullText);
  const allFlags = [];

  // A small pause between every request keeps us under Groq's tokens-per-minute
  // limit — without this, sending 30+ chunk requests back-to-back exhausts the
  // per-minute quota in a couple seconds even though the daily quota is fine.
  const DELAY_BETWEEN_CHUNKS_MS = 250;

  for (let i = 0; i < chunks.length; i++) {
    if (onProgress) onProgress(i + 1, chunks.length);
    try {
      const flags = await classifyChunkWithRetry(chunks[i], apiKey);
      allFlags.push(...flags.map((f) => ({ ...f, chunkIndex: i })));
    } catch (e) {
      console.error(`Chunk ${i} classification failed after retries:`, e);
    }
    if (i < chunks.length - 1) {
      await sleep(DELAY_BETWEEN_CHUNKS_MS);
    }
  }

  return allFlags;
}

window.classifyPolicy = classifyPolicy;
window.RISK_CATEGORIES = RISK_CATEGORIES;
