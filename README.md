# Fine-Print Redline

A Manifest V3 Chrome extension that reads a site's Terms of Service or
Privacy Policy and flags the clauses actually worth worrying about —
data sharing, forced arbitration, auto-renewal traps, broad content
licenses, unilateral policy changes, and vague data retention — with
every single flag verified against the source text before it's ever
shown to the user.

No paid API. No server. No account required beyond a free Groq key.

## Why this is different from "just prompt an LLM"

Any model will happily tell you a policy is "risky" — the hard part is
knowing whether it's *telling the truth*. This tool's core design
principle is that **a flag is only as good as its citation**: every clause
the model claims to have found is checked, word-boundary to word-boundary,
against the actual page text before it reaches the UI. If the model
paraphrases, truncates, or invents a quote, it's suppressed and logged —
not silently hidden, not silently shown. The suppression count *is* the
hallucination rate, displayed on every scan.

## What it looks like in practice

1. Navigate to a real Privacy Policy or Terms of Service page
2. Click **Scan this page**
3. See a running total: *"14 grounded flags shown, 1 suppressed as
   ungrounded (hallucination rate: 6.7%)"* — followed by each flag's
   category, risk level, and exact quoted source text

## Install

1. Go to `chrome://extensions` → enable **Developer mode**
2. **Load unpacked** → select this repo's root folder
3. Pin the extension for quick access

## Setup

1. Grab a free key at [console.groq.com](https://console.groq.com)
2. Open the extension → paste the key → **Save key**

## Usage

Go to the actual policy page (not the homepage — the tool works best on
the direct URL) → **Scan this page**. If you're on a homepage instead, the
tool will detect that and point you to the policy link it found.

## Architecture

```
content/extract-policy.js  → reads and cleans the page (strips nav/ads/footers)
lib/chunker.js              → splits long documents for the model's context window
lib/classifier.js           → sends chunks to Groq (llama-3.3-70b-versatile),
                               asks for clauses matching 6 risk categories
lib/groundingCheck.js       → the safety net — verifies every claimed quote
                               actually exists in the source, word-boundary
                               to word-boundary, before it's trusted
popup/                      → the UI: API key entry, scan trigger, results
eval/run_eval.js            → precision/recall + hallucination rate against
                               a hand-labeled corpus (corpus/labels.json)
```

## What I actually found building this

This project surfaced real, non-obvious bugs — documented in full in
[`FINDINGS.md`](./FINDINGS.md), including:

- **A meaning-inverting truncation bug**: the classifier once quoted "ll
  your personal data to third parties, including data brokers" — a real
  substring of the source text, but with "We don't se—" chopped off the
  front, silently flipping a *protective* clause into what looked like a
  risky one. Grounding checks now verify quotes start **and** end at real
  word boundaries, not just that the text exists somewhere in the document.
- **A category-confusion bug**: the model once flagged a plain
  limitation-of-liability disclaimer as `forced_arbitration`, simply
  because both live near legal boilerplate. Fixed with an explicit
  negative example in the prompt.
- **A precision/recall tradeoff, measured directly**: an aggressive
  extraction-everything approach produced hallucination rates up to ~79%
  on some documents during development; after adding a confidence
  threshold to the prompt, a real `eval/run_eval.js` run against 5
  hand-labeled policies with live extension output measured an overall
  hallucination rate of **1.2%** across 81 flags — at the direct cost of
  recall (0.10–0.25 across categories), since the tool now deliberately
  skips borderline clauses rather than risk a false citation. Meta's
  heavily repetitive, bullet-list-style policy remained a genuine outlier
  during testing, revealing that hallucination rate also depends on
  document *structure*, not just length.

## Permissions rationale

- `activeTab` / `scripting` — to read the page you're currently viewing
- `storage` — to save your API key and cache results locally
- `host_permissions: <all_urls>` — policy pages can live on any domain;
  nothing is sent anywhere except Groq's API for classification (no
  analytics, no third-party logging, no tracking)

## Known limitations (disclosed, not hidden)

- Extraction heuristics are simple string/DOM based — no ML boilerplate
  stripper, so unusually structured pages may extract poorly
- Single LLM pass per chunk, no multi-pass consensus voting
- Grounding uses substring + word-boundary matching, not semantic
  similarity — a clause that's paraphrased-but-real (not quoted verbatim)
  is correctly suppressed under this brief's rules, which trades recall
  for trustworthiness
- Occasionally flags a document section heading as if it were a
  substantive clause
- On one run, the model returned a flag under a category
  (`international_data_transfers`) outside the 6 defined categories,
  despite explicit prompt instructions — a schema-validation step would
  catch this and is a natural next improvement
- A full automated precision/recall pass covered 5 of the 15 hand-labeled
  policies (see FINDINGS.md) — the remaining 10 have manual labels but no
  corresponding live extension scan, due to time constraints

## Corpus

15 real Terms of Service / Privacy Policy documents across 13 companies
(Spotify, Instagram, Netflix, Slack, Canva, Discord, PhonePe, Uber, GitHub,
LinkedIn, Zomato, Reddit, Airbnb), hand-labeled by reading each document
directly — see `corpus/labels.json` and `FINDINGS.md` for the full
breakdown, methodology, and five hardest judgment calls.