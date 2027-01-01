import { graphPhaseStoreSource, sanitizeCustomPhaseLines, validReportDate } from "../public/report-utils.js";
import { measurementKey, objectiveSelection, objectiveMeasure, objectiveBaselineCandidate, objectiveProgression } from "../public/behavior-objective-evaluation.js";
import { objectiveTarget } from "../public/behavior-objectives.js";

function requireCriterion(condition, message) {
  if (!condition) throw Object.assign(new Error(message), { status: 400 });
}

function saveObjectives(previous, edit, actor, history, behaviorId) {
  if (edit.version !== (previous?.version ?? 0)) {
    throw Object.assign(new Error("Objectives have changed. Reload before editing."), { status: 409 });
  }
  let baseline = null;
  if (edit.baseline != null) {
    const { value, unit, start, end } = edit.baseline;
    requireCriterion(Number.isFinite(value) && value >= 0 && typeof unit === "string" && unit.trim()
      && validReportDate(start) && validReportDate(end) && start <= end,
      "Enter the baseline, unit and reference dates together, or leave all four blank.");
    baseline = { value, unit: unit.trim(), start, end };
  }
  requireCriterion(Array.isArray(edit.rows), "Invalid objective list.");
  const minimumSegments = edit.minimumSegments === undefined ? previous?.minimumSegments ?? 4 : edit.minimumSegments;
  requireCriterion(Number.isInteger(minimumSegments) && minimumSegments >= 1 && minimumSegments <= 4,
    "Choose one to four monthly observation segments.");
  const prior = objectiveSelection(previous);
  const measurementType = edit.measurementType === undefined ? prior.type : edit.measurementType;
  const measurementUnit = edit.measurementUnit ?? baseline?.unit ?? prior.unit;
  const key = measurementKey(measurementType, measurementUnit);
  const revised = previous && (measurementType !== prior.type || key !== objectiveMeasure(prior.unit));
  requireCriterion(key && (!baseline || objectiveMeasure(baseline.unit) === key),
    "The baseline unit must match the selected objective measurement.");
  requireCriterion(measurementType !== "percentage" || !baseline || baseline.value <= 100,
    "Percentage baselines cannot exceed 100%.");
  if (revised) {
    requireCriterion(edit.measurementType !== undefined && actor?.role === "bcba" && edit.confirmMeasurementRevision === true,
      "A BCBA must explicitly confirm a measurement revision.");
  }
  if (!previous) requireCriterion(actor?.role === "bcba", "A BCBA must select the objective measurement.");
  const baselineChanged = revised || ["value", "unit", "start", "end"].some(key => previous?.baseline?.[key] !== baseline?.[key]);
  function clinicalHistory() {
    requireCriterion(history, "Reload the clinical history before confirming.");
    const { client, sessions } = history;
    const key = "behavior:" + behaviorId;
    const phaseMarkers = sanitizeCustomPhaseLines({ [key]: graphPhaseStoreSource(client.profile)[key] })[key] || [];
    const offset = Number.isInteger(edit.timezoneOffset) && Math.abs(edit.timezoneOffset) <= 840 ? edit.timezoneOffset : 0;
    const today = new Date(Date.now() - offset * 60000).toISOString().slice(0, 10);
    return { client, sessions, phaseMarkers, today };
  }
  if (edit.baseline?.source === "graph") {
    requireCriterion(edit.acceptBaseline === true, "Review and accept the calculated baseline.");
    const { client, sessions, phaseMarkers, today } = clinicalHistory();
    const current = objectiveBaselineCandidate(sessions, client.id, behaviorId, { phaseMarkers }, today, key);
    requireCriterion(current && ["value", "unit", "start", "end", "sessionCount"].every(key => current[key] === edit.baseline[key]),
      "Baseline data changed. Reload and review the calculated baseline again.");
    baseline = current;
  } else if (!baselineChanged && previous?.baseline?.source === "graph") {
    baseline = previous.baseline;
  }
  const old = new Map((previous?.rows || []).map(row => [row.id, row]));
  const seen = new Set();
  const rows = edit.rows.map(row => {
    const { id, label, reduction, months, wording, status, introduced, mastered } = row;
    requireCriterion(typeof id === "string" && id && !seen.has(id), "Invalid or duplicate objective.");
    seen.add(id);
    const saved = old.get(id);
    // Verified rows are immutable, including their original baseline and wording.
    if (saved?.status === "Mastered") return saved;
    requireCriterion(typeof label === "string" && label.trim() && typeof wording === "string" && wording.trim()
      && Number.isFinite(reduction) && reduction >= 0 && reduction <= 100
      && Number.isSafeInteger(months) && months > 0, "Check objective wording, reduction and months.");
    requireCriterion(["Active", "On hold", "Discontinued", "Mastered"].includes(status)
      && (introduced === "" || validReportDate(introduced)), "Check objective status and introduction date.");
    const result = { id, label, reduction, months, wording, generated: row.generated === true, status, introduced };
    // null marks original criteria. Missing metadata on older multi-save plans
    // remains unknown unless a clinician supplies a documented effective date.
    const changed = saved && (baselineChanged || ["reduction", "months", "wording", "introduced"]
      .some(key => result[key] !== saved[key]));
    if (changed && status !== "Mastered") {
      result.revisionEffective = new Date().toISOString().slice(0, 10);
    } else if (saved && Object.hasOwn(saved, "revisionEffective")) {
      result.revisionEffective = saved.revisionEffective;
    } else if (!saved || previous.version === 1) {
      result.revisionEffective = null;
    } else if (row.documentedEffective) {
      requireCriterion(validReportDate(row.documentedEffective) && row.documentedEffective >= introduced
        && row.documentedEffective <= new Date(Date.now() + 14 * 3600000).toISOString().slice(0, 10),
        "Enter a valid documented revision date on or after introduction.");
      result.revisionEffective = row.documentedEffective;
    }
    if (status === "Mastered") {
      requireCriterion(row.confirmed === true && validReportDate(mastered) && mastered >= introduced
        && mastered <= new Date(Date.now() + 14 * 3600000).toISOString().slice(0, 10),
        "Verify mastery and enter a valid mastery date on or after introduction.");
      requireCriterion(actor.role === "bcba" && saved?.status === "Active" && !changed
        && saved.label === label && minimumSegments === (previous.minimumSegments ?? 4),
        "Only a BCBA can confirm saved, unchanged active criteria.");
      const { client, sessions, phaseMarkers, today } = clinicalHistory();
      const score = objectiveProgression({ id: behaviorId, reductionObjectives: previous },
        sessions, client, { phaseMarkers }, today).get(id);
      requireCriterion(score.suggested && mastered === score.suggested && row.proposedEffective === score.effective,
        "Review the first qualifying period and verified predecessors before confirming mastery.");
      Object.assign(result, { mastered, verifiedBy: actor.id, verifiedAt: new Date().toISOString(),
        effectiveDate: score.effective, treatmentStart: score.transition, qualifyingStart: score.start, qualifyingEnd: score.end,
        minimumSegments, baseline, target: objectiveTarget(baseline, reduction) });
    }
    return result;
  });
  requireCriterion([...old.keys()].every(id => seen.has(id)), "Discontinue saved objectives instead of deleting them.");
  requireCriterion((previous?.rows || []).every((row, index) => rows[index].id === row.id),
    "Saved objectives must remain in their original order.");
  return { version: edit.version + 1, measurementType, measurementUnit, minimumSegments, baseline, rows };
}

export function sanitizeBehaviors(behaviors, existing, actor, history) {
  const stored = new Map(existing.map(item => [String(item.id), item]));
  const seen = new Set();
  const result = behaviors.map(behavior => {
    const id = String(behavior.id);
    const previous = stored.get(id);
    requireCriterion(!seen.has(id), "Duplicate behavior.");
    seen.add(id);
    const item = { ...previous, id, name: String(behavior.name || "Behavior"),
      status: behavior.status === "inactive" ? "inactive" : "active" };
    // Ordinary plan saves, including stale drafts, never write objective data.
    if (behavior.objectiveEdit) {
      item.reductionObjectives = saveObjectives(previous?.reductionObjectives, behavior.objectiveEdit, actor, history, id);
    }
    return item;
  });
  requireCriterion(existing.every(item => !item.reductionObjectives || seen.has(String(item.id))),
    "Reload the plan before saving. A behavior with objectives is missing.");
  return result;
}
