// Analytics helper utilities for course materials
// Assumptions:
// - Each material represents an individual evaluated submission (student or group)
// - Grouping for an "evaluation" is done by `unit` when present; fallback to index
// - Final score precedence: teacherOverride.finalScore > aiResult.parsed.finalScore
// - Criteria assessments are taken from aiResult.parsed.items[].evaluationAssessment (0-100)

function computeFinalScore(material) {
  if (!material) return null;
  const override =
    material.teacherOverride && material.teacherOverride.finalScore;
  if (typeof override === "number" && override >= 1 && override <= 7)
    return round1(override);
  const parsed = material.aiResult && material.aiResult.parsed;
  const aiScore =
    parsed && typeof parsed.finalScore === "number" ? parsed.finalScore : null;
  if (typeof aiScore === "number" && aiScore >= 0 && aiScore <= 7.5) {
    // allow slight >7 due to model noise; clamp
    return round1(Math.min(7.0, Math.max(1.0, aiScore)));
  }
  return null;
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

// Build distribution buckets for scores 1.0 - 7.0 (inclusive) using 1-point ranges.
// Example bucket labels: "1.0-1.9", "2.0-2.9", ..., "6.0-6.9", "7.0"
function buildDistribution(finalScores) {
  const scores = finalScores.filter((s) => typeof s === "number");
  if (scores.length === 0) return [];
  const buckets = [];
  for (let start = 1; start <= 6; start++) {
    const end = start + 0.9;
    const label = `${start.toFixed(1)}-${end.toFixed(1)}`;
    buckets.push({ label, start, end });
  }
  // Special bucket for exact 7.0
  buckets.push({ label: "7.0", start: 7.0, end: 7.0 });

  const total = scores.length;
  return buckets.map((b) => {
    const count = scores.filter((s) => {
      if (b.start === 7.0 && b.end === 7.0) return round1(s) === 7.0; // exact bucket
      return s >= b.start && s <= b.end + 1e-9; // inclusive end
    }).length;
    const percent = total > 0 ? round1((count / total) * 100) : 0;
    return { range: b.label, count, percent };
  });
}

// Normalize a raw criterion string into a base name (without weight suffix) and optional weightPercent.
// Preserves prefixes like "IL 1.1 - " to maintain criterion identity.
// Examples:
//  "IL 1.1 - Claridad de la respuesta (10%)" => { base: "IL 1.1 - Claridad de la respuesta", weightPercent: 10, key: "il 1.1 claridad de la respuesta" }
//  "Claridad  de  la   respuesta (10%)" => collapse internal spaces
//  "Aplicación de conceptos" => { base: "Aplicación de conceptos" }
function parseCriterion(raw) {
  if (!raw) return { base: null, weightPercent: null, key: null };
  let crit = String(raw).trim();

  // Extract trailing (NN%)
  const weightMatch = crit.match(/\((\d{1,3})%\)\s*$/);
  let weightPercent = null;
  if (weightMatch) {
    const v = parseInt(weightMatch[1], 10);
    if (!Number.isNaN(v)) weightPercent = v;
    crit = crit.slice(0, weightMatch.index).trim();
  }

  // Normalize internal whitespace only (collapse multiple spaces/tabs)
  const base = crit.replace(/\s+/g, " ").trim();
  if (!base) return { base: null, weightPercent: null, key: null };

  // Create normalized comparison key: lowercase, normalize spaces, keep structure
  // This key is used to detect true duplicates
  const key = base.toLowerCase().replace(/\s+/g, " ").trim();

  return { base, weightPercent, key };
}

// Aggregate criteria across materials sharing same evaluation grouping
// Deduplicates criteria that differ only by spacing or duplicated weight suffix.
// Keeps original prefixes (like "IL 1.1 -") intact for display.
// Returns array of { criterion, averageAssessment, min, max, count, weightPercent? }
function aggregateCriteria(materials) {
  const acc = new Map(); // key: normalized comparison key
  for (const m of materials) {
    const parsed = m && m.aiResult && m.aiResult.parsed;
    if (!parsed || !Array.isArray(parsed.items)) continue;
    for (const item of parsed.items) {
      const rawCrit =
        item && item.criterion ? String(item.criterion).trim() : null;
      const val =
        item && typeof item.evaluationAssessment === "number"
          ? item.evaluationAssessment
          : null;
      if (!rawCrit || val === null || Number.isNaN(val)) continue;

      const { base, weightPercent, key } = parseCriterion(rawCrit);
      if (!base || !key) continue;

      if (!acc.has(key)) {
        acc.set(key, {
          label: base, // Keep original text with prefixes
          sum: 0,
          min: val,
          max: val,
          count: 0,
          weightSum: 0,
          weightCount: 0,
        });
      }
      const obj = acc.get(key);
      obj.sum += val;
      obj.count += 1;
      if (val < obj.min) obj.min = val;
      if (val > obj.max) obj.max = val;
      if (typeof weightPercent === "number") {
        obj.weightSum += weightPercent;
        obj.weightCount += 1;
      }
      // Prefer longer/more complete version as display label
      if (base.length > obj.label.length) {
        obj.label = base;
      }
    }
  }
  const out = [];
  for (const v of acc.values()) {
    let avgWeight = null;
    if (v.weightCount > 0) {
      avgWeight = Math.round((v.weightSum / v.weightCount) * 10) / 10; // keep 0.1 precision if inconsistent
    }
    const label = avgWeight != null ? `${v.label} (${avgWeight}%)` : v.label;
    out.push({
      criterion: label,
      averageAssessment: round1(v.sum / (v.count || 1)),
      min: v.min,
      max: v.max,
      count: v.count,
      weightPercent: avgWeight,
    });
  }
  out.sort((a, b) => a.averageAssessment - b.averageAssessment); // weakest first
  return out;
}

// Group materials by unit (or fallback key)
function groupMaterialsByUnit(materials) {
  const groups = new Map();
  for (let i = 0; i < materials.length; i++) {
    const m = materials[i];
    const key = m.unit ? String(m.unit).trim() : `idx:${i}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ material: m, index: i });
  }
  return groups; // Map<groupKey, [{material, index}]>
}

// Group materials by evaluation name, optionally including unit and/or section
// groupBy: 'name' | 'name+unit' | 'name+section' | 'name+unit+section'
function groupMaterialsByEvaluation(materials, groupBy = "name") {
  const groups = new Map();
  for (let i = 0; i < materials.length; i++) {
    const m = materials[i];
    const evalName = m.evaluationName ? String(m.evaluationName).trim() : null;

    if (!evalName) {
      // Sin nombre de evaluación, usar índice como fallback
      const key = `idx:${i}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ material: m, index: i });
      continue;
    }

    let key = evalName;

    if (groupBy === "name+unit" || groupBy === "name+unit+section") {
      const unit = m.unit ? String(m.unit).trim() : "sin-unidad";
      key = `${evalName}::${unit}`;
    }

    if (groupBy === "name+section" || groupBy === "name+unit+section") {
      const section = m.sectionCode
        ? String(m.sectionCode).trim()
        : "sin-seccion";
      if (groupBy === "name+section") {
        key = `${evalName}::${section}`;
      } else {
        // name+unit+section
        const unit = m.unit ? String(m.unit).trim() : "sin-unidad";
        key = `${evalName}::${unit}::${section}`;
      }
    }

    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ material: m, index: i });
  }
  return groups; // Map<groupKey, [{material, index}]>
}

module.exports = {
  computeFinalScore,
  buildDistribution,
  aggregateCriteria,
  groupMaterialsByUnit,
  groupMaterialsByEvaluation,
};
