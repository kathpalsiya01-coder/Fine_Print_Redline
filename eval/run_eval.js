/**
 * Run with: node eval/run_eval.js
 *
 * Compares the extension's cached flags (exported from chrome.storage,
 * see corpus/README) against your hand-built corpus/labels.json ground
 * truth, per risk category.
 *
 * labels.json format:
 * {
 *   "policy_01_spotify": {
 *     "url": "https://...",
 *     "clauses": [
 *       { "category": "data_sale", "risk_label": "risky", "quote": "...", "source_location": "Section 4.2" },
 *       { "category": "forced_arbitration", "risk_label": "standard", "quote": "...", "source_location": "Section 9" }
 *     ]
 *   },
 *   ...
 * }
 *
 * predictions.json format (export from the extension's cached results):
 * {
 *   "policy_01_spotify": {
 *     "flags": [ { "category": "data_sale", "quote": "...", "risk_level": "risky" }, ... ],
 *     "suppressedHallucinations": [ ... ]
 *   },
 *   ...
 * }
 */

const fs = require("fs");
const path = require("path");

function loadJSON(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf-8"));
}

function normalize(s) {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

function quotesMatch(a, b) {
  return normalize(a).includes(normalize(b)) || normalize(b).includes(normalize(a));
}

function evaluate(labels, predictions) {
  const perCategory = {};
  let totalFlags = 0;
  let totalHallucinated = 0;

  for (const policyId of Object.keys(labels)) {
    const trueClauses = labels[policyId].clauses || [];
    const predFlags = predictions[policyId]?.flags || [];
    const suppressed = predictions[policyId]?.suppressedHallucinations || [];

    totalFlags += predFlags.length + suppressed.length;
    totalHallucinated += suppressed.length;

    for (const trueClause of trueClauses) {
      const cat = trueClause.category;
      perCategory[cat] = perCategory[cat] || { tp: 0, fp: 0, fn: 0 };

      const matched = predFlags.find(
        (p) => p.category === cat && quotesMatch(p.quote, trueClause.quote)
      );

      if (trueClause.risk_label === "risky") {
        if (matched) perCategory[cat].tp++;
        else perCategory[cat].fn++;
      }
    }

    // False positives: predicted risky flags with no matching true clause
    for (const pred of predFlags) {
      if (pred.risk_level !== "risky") continue;
      const cat = pred.category;
      perCategory[cat] = perCategory[cat] || { tp: 0, fp: 0, fn: 0 };
      const matched = trueClauses.find(
        (t) => t.category === cat && quotesMatch(t.quote, pred.quote)
      );
      if (!matched) perCategory[cat].fp++;
    }
  }

  console.log("\n=== Per-Category Precision / Recall ===\n");
  for (const [cat, { tp, fp, fn }] of Object.entries(perCategory)) {
    const precision = tp + fp > 0 ? (tp / (tp + fp)).toFixed(2) : "N/A";
    const recall = tp + fn > 0 ? (tp / (tp + fn)).toFixed(2) : "N/A";
    console.log(`${cat}: precision=${precision} recall=${recall} (tp=${tp} fp=${fp} fn=${fn})`);
  }

  const hallucinationRate = totalFlags > 0 ? (totalHallucinated / totalFlags) : 0;
  console.log(`\nOverall hallucination rate: ${(hallucinationRate * 100).toFixed(1)}%`);
  console.log(`Total flags considered: ${totalFlags}\n`);
}

const labelsPath = path.join(__dirname, "..", "corpus", "labels.json");
const predictionsPath = path.join(__dirname, "..", "corpus", "predictions.json");

if (!fs.existsSync(labelsPath) || !fs.existsSync(predictionsPath)) {
  console.log("Missing corpus/labels.json or corpus/predictions.json — build these first.");
  process.exit(1);
}

evaluate(loadJSON(labelsPath), loadJSON(predictionsPath));
