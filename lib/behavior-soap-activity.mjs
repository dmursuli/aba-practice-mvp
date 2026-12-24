import { randomUUID } from "node:crypto";
import { objectiveTarget } from "../public/behavior-objectives.js";
import { validReportDate } from "../public/report-utils.js";
import { clinicalPhaseOf } from "../public/charts.js";

// Use the committed before/after values, never a later version of the plan.
export function objectiveActivity(previous, plan) {
  if (!plan || plan === previous) return "";
  const old = new Map((previous?.rows || []).map(row => [row.id, row]));
  const changes = [];
  for (const row of plan.rows) {
    const saved = old.get(row.id);
    if (saved?.status === "Mastered") continue;
    const target = objectiveTarget(plan.baseline, row.reduction);
    const changed = saved && (saved.reduction !== row.reduction || saved.months !== row.months
      || previous.baseline?.unit !== plan.baseline?.unit
      || objectiveTarget(previous.baseline, saved.reduction) !== target);
    if (!saved || changed) {
      const limit = target === null ? "" : `, maximum ${target} ${plan.baseline.unit}`;
      const action = saved ? "revised criteria for" : "added";
      changes.push(`${action} ${row.label} (${row.reduction}% reduction${limit} for ${row.months} consecutive months)`);
    } else if (saved.wording !== row.wording || saved.label !== row.label || saved.introduced !== row.introduced) {
      changes.push(`revised ${row.label} documentation`);
    }
    if (row.status === "Mastered" && row.verifiedBy && validReportDate(row.mastered)) {
      changes.push(`recorded clinician-confirmed mastery of ${row.label} dated ${row.mastered}`);
    }
  }
  if (previous && (previous.minimumSegments ?? 4) !== plan.minimumSegments) {
    changes.push(`changed screening coverage to ${plan.minimumSegments} of 4 monthly segments`);
  }
  return changes.join("; ");
}

export function annotationActivity(previous, next, markerId) {
  const marker = next?.find(line => line.id === markerId);
  if (!marker || marker.phaseType !== "environmental" || marker.historicalDecision || marker.effectiveAt
    || marker.hidden || marker.deleted || clinicalPhaseOf(marker) || !validReportDate(marker.date) || !marker.label) return "";
  const old = previous?.find(line => line.id === markerId);
  if (old && ["label", "date", "note"].every(key => (old[key] || "") === (marker[key] || ""))) return "";
  return `${old ? "updated" : "added"} graph annotation “${marker.label}” for ${marker.date}`;
}

export function recordGraphActivity(client, key, context, actor, activity) {
  if (!context || !activity || !key?.startsWith("behavior:") || key === "behavior:overview") return;
  const behavior = client.behaviors?.find(item => key === "behavior:" + item.id);
  const { sessionId, sessionDate } = context;
  const draft = client.note97155History?.find(item => (item.sessionId || item.id) === sessionId);
  if (!behavior || context.clientId !== client.id || context.serviceCode !== "97155"
    || !sessionId || !validReportDate(sessionDate)
    || (draft && (draft.date !== sessionDate || (draft.lastSavedBy && draft.lastSavedBy !== actor.id)
      || (draft.noteStatus || draft.status) !== "draft" || draft.finalized || draft.finalizedAt || draft.amendedAt))) {
    throw Object.assign(new Error("Choose an open 97155 session for this client and date."), { status: 409 });
  }
  (client.planChangeLog ||= []).push({ id: randomUUID(), type: "behavior-graph-activity", clientId: client.id,
    sessionId, sessionDate, date: sessionDate, timestamp: new Date().toISOString(), serviceCode: "97155",
    context: "treatment-planning", behaviorId: behavior.id, behaviorName: behavior.name, behaviorActivity: activity });
}
