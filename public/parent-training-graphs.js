import { parentObservationKey } from "./session-utils.js";
import { graphObservationProvider, isHistoricalGraphObservation } from "./charts.js";
import { graphNumericValue } from "./graph-values.js";
import { isParentTrainingRecord, parentTrainingGoalKey } from "./parent-training-report.js";

export function buildParentTrainingChartModels(sessions) {
  const charts = new Map();
  const observations = new Map();
  for (const session of sessions) {
    if (!isParentTrainingRecord(session)) continue;
    for (const goal of session.parentGoals || []) {
      const { goalName, targetName } = goal;
      if (!goalName || !targetName) continue;
      const goalKey = parentTrainingGoalKey({ goalName });
      if (!charts.has(goalName)) charts.set(goalName, { goalName, goalKey, targets: new Map() });
      const { targets } = charts.get(goalName);
      if (!targets.has(targetName)) targets.set(targetName, { name: targetName, meta: { goalName, targetName }, points: [] });
      const imported = isHistoricalGraphObservation(session, goal);
      const point = {
        x: session.date, y: graphNumericValue(goal.fidelity), provider: graphObservationProvider(session, goal),
        sessionId: session.id, goalName, targetName, note: session.notes || "",
        // Imports carry a clinical date only. A batch timestamp or synthetic
        // midnight start does not order that observation within its day.
        recordedAt: imported ? "" : goal.recordedAt || session.recordedAt || "",
        startTime: imported ? "" : session.startTime || "",
        parentObservationKey: parentObservationKey(session, goal)
      };
      const key = point.parentObservationKey;
      // Rows without distinct identifiers cannot support a point-specific decision.
      if (observations.has(key)) {
        observations.get(key).parentObservationKey = "";
        point.parentObservationKey = "";
      }
      observations.set(key, point);
      targets.get(targetName).points.push(point);
    }
  }
  return Array.from(charts.values(), ({ goalName, goalKey, targets }) => ({ goalName, goalKey, series: [...targets.values()] }));
}

export function validParentPhaseDate(date) {
  return typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)
    && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
}

export function validParentObservation(point) {
  return validParentPhaseDate(point.x) && point.y !== null && point.y >= 0 && point.y <= 100;
}

// Legacy dates alone cannot order observations within a day. Present tied candidates
// for clinician identification. Never use array order, entry creation time or value.
export function firstParentObservations(chart) {
  const points = chart.series.flatMap(item => item.points).filter(validParentObservation);
  const firstDate = points.reduce((first, point) => !first || point.x < first ? point.x : first, "");
  const candidates = points.filter(point => point.x === firstDate);
  const timeOf = point => typeof point.recordedAt === "string" && point.recordedAt.includes("T") ? Date.parse(point.recordedAt) : NaN;
  const times = candidates.map(timeOf).filter(Number.isFinite);
  if (times.length) {
    const first = times.reduce((earliest, time) => Math.min(earliest, time));
    return candidates.filter(point => !Number.isFinite(timeOf(point)) || timeOf(point) === first);
  }
  const sessionTime = point => /^([01]\d|2[0-3]):[0-5]\d$/.test(point.startTime) ? point.startTime : "";
  const earliest = candidates.map(sessionTime).filter(Boolean).sort()[0];
  return candidates.filter(point => !sessionTime(point) || sessionTime(point) === earliest);
}
