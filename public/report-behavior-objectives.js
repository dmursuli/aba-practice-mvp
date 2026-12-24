import { evaluateObjectives, objectiveMeasure } from "./behavior-objective-evaluation.js";
import { validReportDate } from "./report-utils.js";

function kindOf(label) {
  if (/^\s*(STO(?=\d|\b)|short[- ]term\b)/i.test(label)) return "STO";
  if (/^\s*(LTO(?=\d|\b)|long[- ]term\b)/i.test(label)) return "LTO";
  return null;
}

function decisionDate(row) {
  return row.verifiedBy?.trim() && validReportDate(row.mastered)
    && (!validReportDate(row.introduced) || row.mastered >= row.introduced) ? row.mastered : "";
}

function uniqueRows(rows) {
  const byId = new Map();
  for (const row of rows) {
    if (!row.id) continue;
    const saved = byId.get(row.id);
    if (!saved || (decisionDate(row) && !decisionDate(saved)) || (row.verifiedBy && !saved.verifiedBy)) {
      byId.set(row.id, row);
    }
  }
  return [...byId.values()];
}

function totals() {
  return { addressed: 0, previous: 0, mastered: 0, active: 0, percentage: null };
}

// History has already been resolved to one revision per visit by the report.
export function behaviorObjectiveReport({ behaviors, history, clientId, start, end, today, levels, phaseConfig }) {
  const model = { STO: totals(), LTO: totals(), details: [] };
  if (!validReportDate(start) || !validReportDate(end) || start > end) return model;
  const visits = new Map();
  for (const behavior of behaviors) {
    if (behavior.reductionObjectives?.rows.length) visits.set(behavior.id, []);
  }
  if (!visits.size) return model;
  // The Phase 2 screen takes an exclusive calendar-month cutoff.
  const tomorrow = new Date(Date.parse(end) + 86400000).toISOString().slice(0, 10);
  const cutoff = today < tomorrow ? today : tomorrow;
  for (const session of history) {
    if (session.date < start || session.date > end || session.date > today) continue;
    const entries = new Map();
    for (const entry of session.behaviors || []) {
      if (!visits.has(entry.behaviorId)) continue;
      if (!entries.has(entry.behaviorId)) entries.set(entry.behaviorId, []);
      entries.get(entry.behaviorId).push(entry);
    }
    for (const [id, items] of entries) visits.get(id).push({ ...session, behaviors: items });
  }

  for (const behavior of behaviors) {
    const sessions = visits.get(behavior.id);
    if (!sessions || !behavior.reductionObjectives) continue;
    visits.delete(behavior.id);
    const plan = behavior.reductionObjectives;
    const rows = uniqueRows(plan.rows);
    const lastObserved = new Map();
    const scores = evaluateObjectives({ ...behavior, reductionObjectives: { ...plan, rows } },
      sessions, { id: clientId }, phaseConfig(behavior.id), cutoff, lastObserved);
    const objectives = [];
    for (const row of rows) {
      const kind = kindOf(row.label);
      const date = decisionDate(row);
      const previous = date && date < start;
      const during = date && date >= start && date <= end;
      const unassigned = row.verifiedBy?.trim() && !date;
      const active = row.status === "Active" && (!validReportDate(row.introduced) || row.introduced <= end);
      const base = row.verifiedBy ? row.baseline : plan.baseline;
      const observed = lastObserved.get(objectiveMeasure(base?.unit));
      const addressed = during || ((!previous || active) && !unassigned && validReportDate(row.introduced)
        && observed >= row.introduced && (!row.revisionEffective || observed >= row.revisionEffective)
        && (!base?.end || observed > base.end));
      if (!previous && !unassigned && !addressed && !active) continue;
      if (kind) {
        const group = model[kind];
        if (previous) group.previous++;
        if (during) group.mastered++;
        if (addressed) group.addressed++;
        if (active) group.active++;
      }
      const score = scores.get(row.id);
      const pending = !date && !unassigned && row.status !== "Mastered"
        && score?.status === "Criterion met — Pending BCBA review" && score.start >= start && score.end <= end;
      let progress = row.status === "Mastered" ? "No confirmed mastery in period" : row.status;
      if (previous || during) progress = (previous ? "Previously mastered " : "Mastered ") + date;
      if (unassigned) progress = "Verified mastery · date unassigned";
      if ((previous || during || unassigned) && row.status !== "Mastered") progress += " · Now " + row.status;
      if (active && !addressed) progress += " · No period credit";
      if (pending) progress += " · " + score.status + " (" + score.start + " to " + score.end + ")";
      if ((previous || during || unassigned) && Number.isFinite(row.target) && base) {
        progress += " · ≤ " + row.target + " " + base.unit + " for " + row.months + " mo (baseline " + base.value + ")";
      }
      objectives.push({ kind, label: row.label, progress });
    }
    if (!objectives.length) continue;
    const graph = levels.get(behavior.id);
    const established = validReportDate(plan.baseline?.end) && plan.baseline.end <= end ? plan.baseline : null;
    const baseline = established?.value ?? graph?.[0].average ?? null;
    const unit = established?.unit || (graph ? "instances/session" : "—");
    const current = objectiveMeasure(unit) === "frequency" ? graph?.[3].average ?? null : null;
    const reduction = current !== null && baseline > 0 ? ((baseline - current) / baseline * 100).toFixed(1) + "%" : null;
    model.details.push({ name: behavior.name, baseline, unit, current, reduction, objectives });
  }
  for (const group of [model.STO, model.LTO]) {
    if (group.addressed) group.percentage = (100 * group.mastered / group.addressed).toFixed(1) + "%";
  }
  return model;
}

export function renderBehaviorObjectives(model, escape) {
  if (!model.details.length) return "";
  const table = (headers, rows) => `<table class="fade-plan-table report-breakdown-table">
    <thead><tr>${headers.map(title => `<th scope="col">${title}</th>`).join("")}</tr></thead>
    <tbody>${rows.map(cells => `<tr>${cells.map(cell => `<td>${cell}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  const summary = ["STO", "LTO"].map(kind => {
    const group = model[kind];
    return [kind, group.addressed, group.previous, group.mastered, group.active, group.percentage ?? "—"];
  });
  const unclassified = model.details.some(item => item.objectives.some(obj => !obj.kind));
  const details = model.details.map(item => {
    const list = kind => item.objectives.filter(obj => obj.kind === kind)
      .map(obj => escape(obj.label + " · " + obj.progress)).join("<br>") || "—";
    return [escape(item.name), escape(item.baseline ?? "—"), escape(item.unit), escape(item.current ?? "—"),
      item.reduction ?? "—", list("STO"), list("LTO"), ...(unclassified ? [list(null)] : [])];
  });
  return `<section><h3>Behavior Reduction Objectives</h3>
    ${table(["Type", "Addressed", "Previously mastered", "Mastered in period", "Active at capture", "Mastered / addressed"], summary)}
    ${table(["Behavior", "Baseline", "Unit", "Current (4 weeks)", "Reduction", "STO progress", "LTO status",
      ...(unclassified ? ["Unclassified"] : [])], details)}
    <small>Addressed includes matching observations after introduction or confirmed mastery in the period.
    Active counts use the captured status and may overlap with earlier mastery. Pending review is excluded from mastery.
    Current levels use the four-week graph summary. A dash indicates unavailable or inapplicable data.</small></section>`;
}
