// The most important file in this project.
// Every flag the classifier produces MUST pass through here before it's
// shown to the user or counted in the eval. This is what "grounding
// honesty" (25% of the grade) actually measures.

function normalize(s) {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

// Exact substring match first; falls back to a loose check that tolerates
// minor whitespace/punctuation differences the LLM might introduce.
function isGrounded(quote, sourceText) {
  const normSource = normalize(sourceText);
  const normQuote = normalize(quote);

  if (normQuote.length < 8) return false; // too short to be a meaningful quote

  if (normSource.includes(normQuote)) {
    return startsAtWordBoundary(normQuote, normSource);
  }

  // Loose fallback: strip punctuation and check again
  const stripPunct = (s) => s.replace(/[.,;:"'()\-]/g, "");
  const strippedSource = stripPunct(normSource);
  const strippedQuote = stripPunct(normQuote);
  if (strippedSource.includes(strippedQuote)) {
    return startsAtWordBoundary(strippedQuote, strippedSource);
  }
  return false;
}

// Rejects a quote that starts OR ends mid-word inside the source text — e.g.
// the classifier truncating "We don't sell..." into "ll your...", or cutting
// off the tail into "...grant the Netflix entity that prov". Such a quote can
// be a REAL substring (so it isn't a hallucination) but still silently changes
// or garbles the clause's meaning by cutting a word in half. We treat this as
// ungrounded because a technically-real-but-mangled quote is just as
// misleading to a reader as a fabricated one.
function startsAtWordBoundary(normQuote, normSource) {
  const idx = normSource.indexOf(normQuote);
  if (idx === -1) return false;

  const startOk = idx === 0 || /\s/.test(normSource[idx - 1]) || /[.!?"'(]/.test(normSource[idx - 1]);

  const endIdx = idx + normQuote.length;
  const endOk = endIdx >= normSource.length
    || /\s/.test(normSource[endIdx])
    || /[.!?"'),;:]/.test(normSource[endIdx]);

  return startOk && endOk;
}

function verifyFlags(flags, fullText) {
  return flags.map((flag) => {
    const grounded = isGrounded(flag.quote, fullText);
    return { ...flag, grounded };
  });
}

// Removes exact repeats (same category + same normalized quote) that show up
// when overlapping chunks both contain the same sentence. Trailing punctuation
// (a period included in one extraction but not the other) is stripped before
// comparing, since "...accounts." and "...accounts" are the same real quote.
// This never removes two genuinely different quotes, even about the same topic.
function dedupeFlags(flags) {
  const seen = new Set();
  const deduped = [];
  for (const flag of flags) {
    const trimmedQuote = normalize(flag.quote).replace(/[.,;:!?]+$/, "");
    const key = `${flag.category}::${trimmedQuote}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(flag);
  }
  return deduped;
}

// Call this after classifyPolicy() to get the final, honest flag list
// plus the hallucination rate for FINDINGS.md.
// fullText = the complete, unchunked policy text (so mid-word truncations
// at chunk boundaries can be detected by looking at what came just before
// the quote in the ORIGINAL document, not just within one sliced chunk).
function applyGroundingGate(flags, fullText) {
  const verified = verifyFlags(flags, fullText);
  const grounded = dedupeFlags(verified.filter((f) => f.grounded));
  const hallucinated = verified.filter((f) => !f.grounded);

  const hallucinationRate = flags.length > 0
    ? (hallucinated.length / flags.length)
    : 0;

  return {
    displayedFlags: grounded,           // only these should reach the UI
    suppressedHallucinations: hallucinated, // log these for FINDINGS.md — don't discard
    hallucinationRate
  };
}

window.applyGroundingGate = applyGroundingGate;
window.isGrounded = isGrounded;
