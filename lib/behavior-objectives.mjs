import { validReportDate } from "../public/report-utils.js";
import { objectiveTarget } from "../public/behavior-objectives.js";

function requireCriterion(condition, message) {
  if (!condition) throw Object.assign(new Error(message), { status: 400 });
}

function saveObjectives(previous, edit, actor) {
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
    if (status === "Mastered") {
      requireCriterion(row.confirmed === true && validReportDate(mastered) && mastered >= introduced
        && mastered <= new Date(Date.now() + 14 * 3600000).toISOString().slice(0, 10),
        "Verify mastery and enter a valid mastery date on or after introduction.");
      Object.assign(result, { mastered, verifiedBy: actor.id, verifiedAt: new Date().toISOString(),
        baseline, target: objectiveTarget(baseline, reduction) });
    }
    return result;
  });
  requireCriterion([...old.keys()].every(id => seen.has(id)), "Discontinue saved objectives instead of deleting them.");
  return { version: edit.version + 1, baseline, rows };
}

export function sanitizeBehaviors(behaviors, existing, actor) {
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
      item.reductionObjectives = saveObjectives(previous?.reductionObjectives, behavior.objectiveEdit, actor);
    }
    return item;
  });
  requireCriterion(existing.every(item => !item.reductionObjectives || seen.has(String(item.id))),
    "Reload the plan before saving. A behavior with objectives is missing.");
  return result;
}
