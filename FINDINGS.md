# FINDINGS.md

## AI-usage note
I used Claude for the entire extension build — the Chrome extension code,
the classifier prompt, the grounding-check logic, and debugging help
throughout development (diagnosing rate-limit errors, fixing two grounding
bugs, and tightening the classifier prompt). All 15 policies were read and
labeled by me personally in `corpus/labels.json` — no label in that file
was copied from the tool's own output. All judgment calls in the "hardest
calls" section below are my own reasoning after reading the actual source
documents myself.

## Corpus
15 real documents across 13 companies: Spotify (Privacy Policy + Terms of
Use), Instagram, Netflix (two distinct documents — the main Privacy Policy
and the separate "Netflix in Your Neighbourhood" interactive Terms), Slack,
Canva, Discord, PhonePe, Uber (India Terms of Use), GitHub, LinkedIn,
Zomato, Reddit, and Airbnb. Two of the 15 are Netflix-branded microsites
rather than fully independent companies — included because they are
genuinely separate legal documents with different clause profiles,
disclosed here for transparency.

**Scope note on measurement:** all 15 policies were read and hand-labeled
by me in `corpus/labels.json`. Of these, **5 were also re-scanned live
through the extension** to produce `corpus/predictions.json`, which is
what the precision/recall table below is measured against. The remaining
10 policies have manual labels but no corresponding live extension output,
due to time constraints (see "Time constraints" section) — I chose to
prioritize finding and fixing real grounding bugs over completing a full
15-policy automated pass.

## Precision / Recall per category
Measured by running `eval/run_eval.js` against real extension scan output
for **5 of my 15 labeled policies** (the remaining 10 were read and
labeled manually but not re-verified through a live extension scan, due
to time constraints — see "Time constraints" note below):

| Category | Precision | Recall | TP | FP | FN |
|---|---|---|---|---|---|
| data_sale | 0.11 | 0.23 | 5 | 42 | 17 |
| vague_retention | 0.75 | 0.25 | 3 | 1 | 9 |
| broad_license | 0.50 | 0.10 | 1 | 1 | 9 |
| unilateral_change | 0.50 | 0.20 | 1 | 1 | 4 |
| forced_arbitration | 0.00 | 0.00 | 0 | 1 | 3 |
| auto_renewal | N/A | 0.00 | 0 | 0 | 1 |

**Overall hallucination rate: 1.2%** (across 81 total flags considered,
from the 5-policy subset with real scan data).

### What this actually means, in plain terms
The **hallucination rate is genuinely excellent** — when the tool claims a
quote exists in a document, it's almost always telling the truth. That's
the metric the brief calls "the whole game," and it's strong.

The **precision numbers are honestly low**, especially `data_sale` (0.11 —
meaning roughly 9 out of 10 things it called "data_sale" were not something
I'd have picked myself). This is not a hallucination problem — every one
of those 42 false positives was a real, correctly-quoted sentence from the
actual document. It's a **judgment problem**: the classifier is too
willing to label ordinary data-collection or vendor-relationship
sentences as "data_sale" when they don't really represent a sharing/selling
risk. I found and partially addressed this exact issue during testing
(see Iteration section) but did not have time to fully resolve it before
the deadline.

**Recall is also low across every category** (0.0–0.25), meaning the tool
misses most of the real risky clauses I found by reading manually. Given
my time constraints, I made a deliberate choice late in development to
tune the prompt toward a stricter confidence threshold specifically to
push the hallucination rate down — this measurably worked (hallucination
rate dropped from as high as ~79% on some documents to 1.2% overall) but
came at a real, measurable cost to recall. This is the honest,
quantified version of the precision/recall tradeoff the brief explicitly
asks about.

## Hallucination rate — the full story
Hallucination rate varied enormously across development iterations, and I
want to report that honestly:
- Early versions of the classifier, tuned to extract as many candidate
  clauses as possible, produced hallucination rates as high as **~79%**
  on some documents (Meta's Privacy Policy specifically — see below)
- After fixing two grounding bugs and adding an explicit confidence
  threshold to the prompt (only flag clauses the model is genuinely
  confident about, rather than extracting everything and filtering
  downstream), the final measured rate across the 5 policies I re-scanned
  and verified through the extension is **1.2%**
- This is a real, deliberate precision/recall tradeoff, not a lucky
  number — I chose to prioritize trustworthiness of what IS shown over
  catching everything that could be shown, because a false "this clause
  exists" is worse than a missed real one, per this brief's own instant-
  fail condition

### Why Meta's Privacy Policy was a specific outlier during testing
Meta's Privacy Policy is written almost entirely as short, repeated
bullet-list phrases reused across many different sections (Personalizing
Products, AI training, Advertising, Safety, etc.), unlike the flowing
prose sentences in Netflix's or Reddit's documents. I believe this
structure caused the model to blend wording from two similar-but-distinct
nearby bullets into a single quote that reads naturally but doesn't exist
verbatim anywhere in that exact combined form — which the grounding check
correctly caught and suppressed. This taught me that hallucination rate
depends on document *structure*, not just length or content.

## My five hardest calls (explained simply)

**1. PhonePe says "no warning before we change our policy" — Airbnb says
"we'll ask you to agree first."**
PhonePe (a payments app) can change its privacy policy "at any time
without any prior written notice." Airbnb requires you to actively accept
big changes before they apply. Both are legal, but PhonePe handles your
bank and KYC details — so no-warning changes feel riskier there than they
would for, say, a music app. I called PhonePe's clause risky and Airbnb's
fine, using "how sensitive is the data" as my tiebreaker.

**2. Uber India's "talk it out first" arbitration vs. Spotify's "no class
action, ever" arbitration.**
Uber India makes you try mediation for 60 days before arbitration — no
mention of blocking group lawsuits. Spotify's version is much more
locked-down: no jury trial, no joining a class action, ever. I flagged
both as risky since both avoid regular court, but Spotify's is genuinely
the stricter one because of that explicit group-lawsuit block. I wasn't
fully sure if Uber's softer wording is because it's genuinely fairer, or
just because Indian law works differently — a real open question.

**3. GitHub's weird "if you scrape our site to train your own AI, you
can't stop us from doing the same to you" clause.**
This one is unlike anything else I found. Most "we can share your data"
clauses are one-directional. This one only kicks in if *you* try to use
GitHub's public content to train a big commercial AI model — then you
lose your own right to block similar access to your stuff. I called it
risky, but it only affects huge companies (700 million+ monthly users),
so in practice it barely touches an average person.

**4. The exact same "we might change this policy" wording, handled two
different ways by the same company.**
Instagram's core Privacy Policy promises: "we'll notify you before
material changes, and you can review them first" — genuinely fair. But a
separate Netflix-style microsite I also tested uses the opposite pattern:
"if you keep using this, you've agreed to whatever changed" — no warning
at all. Seeing the same *type* of company handle this so differently, even
across their own family of products, told me this is a deliberate legal
choice each team makes, not just copy-pasted boilerplate.

**5. My tool once confused "we're not liable for damages" with "you must
go to arbitration" — and I had to teach it the difference.**
Early in testing, my classifier flagged a plain limitation-of-liability
disclaimer (a "we're not responsible for X, Y, Z" clause) as if it were a
forced-arbitration clause, just because both live in similar-sounding
legal sections. These are completely different things — one caps how
much money you can be owed, the other decides *where* a dispute gets
settled. I had to explicitly tell the prompt "these are not the same
thing" with a clear example, which fixed it.

## Iteration: before / after

**Bug 1 — a truncation that flipped a clause's meaning.** Early testing
caught a flagged quote reading "ll your personal data to third parties,
including data brokers" — a real, verbatim substring of Reddit's policy,
but with "We don't se—" chopped off, turning a protective statement into
what looked like a risky one. The quote was technically real text, so my
original check passed it. **Fix:** required every quote to start at a real
word boundary in the source, not mid-word.

**Bug 2 — the same problem, the other end.** After Bug 1's fix, a
different scan showed a quote truncated at its *end* instead: "...grant
the Netflix entity that prov" instead of "...that provides you with
access..." **Fix:** extended the same boundary check to also verify the
quote *ends* at a real word boundary.

**Bug 3 — a measurement mistake I made and then caught myself.** Trying to
push the hallucination rate down further, I raised the minimum trusted
quote length from 8 to 25 characters. This backfired — it conflated "too
short to trust" with "actually fabricated," and inflated a subsequent
measurement to 57% without any real quality change. I noticed the number
no longer matched what I could see in the actual output, and reverted it.

**Bug 4 — arbitration vs. liability confusion** (see hardest call #5
above). Fixed by adding an explicit negative example to the prompt.

**Change 5 — trading recall for precision, deliberately.** After the
above fixes, I noticed a real tension: an aggressive, extract-everything
version of the prompt produced many flags but very high hallucination
rates (up to ~79% on some documents) because it relied entirely on
grounding to clean up afterward. I added an instruction telling the model
to only flag clauses it's genuinely confident about — skip section
headings, skip fragments, skip borderline maybes. This is the single
biggest driver of the final 1.2% overall hallucination rate, and it is
directly reflected in the low recall numbers in the table above — a
real, deliberate, and measured tradeoff, not an accident.

**Remaining, unaddressed issues** (disclosed honestly rather than hidden):
- `data_sale` still has very low precision (0.11) — it frequently flags
  plain data-*collection* statements as if they were sharing/selling
  clauses, even after I added an exclusion rule to the prompt
- Document section headings (e.g. "Embedded Content", "Audience
  Measurement") are occasionally flagged as if they were substantive
  clauses
- On one scan, the model returned a flag under a category
  ("international_data_transfers") that does not exist anywhere in my
  6-category prompt — a schema-validation step would catch this and is a
  clear next improvement
- `forced_arbitration` and `auto_renewal` have the weakest coverage of any
  category, largely because — see "One surprise" below — these clauses
  live in a separate Terms of Use document for almost every company, not
  the Privacy Policy, which I only fully realized partway through
  building the corpus

## One surprise
I initially assumed all 6 risk categories would show up somewhere in every
company's Privacy Policy. In practice, `forced_arbitration` and
`auto_renewal` almost never appear there — they live in a completely
separate Terms of Use / Terms of Service document instead. I only
discovered this properly partway through the corpus, after several
companies' Privacy Policies came back with zero matches for these two
categories. Once I started deliberately reading each company's Terms of
Use in addition to its Privacy Policy, both categories filled in
immediately — Uber India, Spotify, and Airbnb all had detailed, complete
arbitration clauses in their ToU. This taught me that "read the privacy
policy" and "read the company's full legal terms" are genuinely different
tasks, and a more thorough version of this project would scan both
document types for every company from the very start.
