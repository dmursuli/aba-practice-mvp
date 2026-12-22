import { behaviorObservationValues } from "./behavior-graph-measurements.js";
import { documentedBehaviorPhase } from "./graph-values.js";
import { programPhaseAt } from "./charts.js";
import { validReportDate } from "./report-utils.js";

function shiftDays(date, days) {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

// Keep month ends aligned, and clamp shorter months. Both cutoffs use the
// original end date so February cannot shift the other six-month boundary.
function monthsBefore(date, months) {
  const end = new Date(date);
  const year = end.getUTCFullYear();
  const month = end.getUTCMonth() - months;
  const last = new Date(Date.UTC(year, month + 1, 0));
  if (new Date(shiftDays(date, 1)).getUTCDate() !== 1) {
    last.setUTCDate(Math.min(end.getUTCDate(), last.getUTCDate()));
  }
  return last.toISOString().slice(0, 10);
}

export function behaviorWindows(end) {
  if (!validReportDate(end)) return null;
  const cutoff = monthsBefore(end, 6);
  return [
    { label: "Baseline Level", start: "", end: "" },
    { label: "Previous Six Months", start: shiftDays(monthsBefore(end, 12), 1), end: cutoff },
    { label: "Current Six Months", start: shiftDays(cutoff, 1), end },
    { label: "Current Level (Last 4 Weeks)", start: shiftDays(end, -27), end }
  ];
}

function excluded(record) {
  return record.cancelled || record.canceled || record.cancelledAt || record.canceledAt
    || record.deleted || record.discarded || record.recorded === false || record.unrecorded
    || [record.status, record.noteStatus, record.sessionStatus].some(value =>
      /^(cancelled|canceled|unrecorded|not recorded|missing)$/i.test(String(value || "").trim()));
}

function phaseRecords(config, end) {
  const records = [...(config.phaseMarkers || [])];
  if (config.treatmentPhaseLine) records.push({ ...config.treatmentPhaseLine, phaseType: "treatment" });
  return records.filter(record => record.date <= end &&
    ![record.source, record.sourceType].some(source => ["auto", "autoTreatment"].includes(source)));
}

function observationPhase(entry, date, records) {
  const documented = documentedBehaviorPhase(entry);
  if (documented) return documented;
  // A later treatment line alone is not explicit evidence of baseline.
  const applicable = records.filter(r => r.date <= date || r.baselineBefore === true);
  return programPhaseAt(applicable, { x: date, recordedAt: entry.recordedAt, phaseRecordId: entry.phaseRecordId });
}

function addObservation(group, entry, value) {
  // The native form edits one running counter per behavior. Independent
  // imported observations have their own row identities.
  const cumulative = entry.cumulative === true || entry.isCumulative === true;
  const key = cumulative ? null : entry.observationId || entry.historicalImportRowId || entry.id;
  if (!cumulative && !key && (entry.incremental === true || entry.cumulative === false)) {
    group.increments += value;
    return;
  }
  const id = key || null;
  const previous = group.counters.get(id);
  const time = Date.parse(entry.updatedAt || entry.recordedAt) || 0;
  if (!previous || time > previous.time || (time === previous.time && value > previous.value)) {
    group.counters.set(id, { time, value });
  }
}

function addSession(row, date, value) {
  row.total += value;
  row.count++;
  if (!row.start || date < row.start) row.start = date;
  if (!row.end || date > row.end) row.end = date;
}

// Input is reportSessionRecords history, already resolved to one revision
// per session. Only included frequency plots supply phase configurations.
export function behaviorLevels(history, end, configs) {
  const windows = behaviorWindows(end);
  const results = new Map();
  if (!windows) return results;
  const phases = new Map();
  for (const [id, config] of configs) {
    phases.set(id, phaseRecords(config, end));
    results.set(id, windows.map(row => ({ ...row, total: 0, count: 0 })));
  }
  for (const session of history) {
    if (session.date > end || excluded(session)) continue;
    const groups = new Map();
    for (const entry of session.behaviors || []) {
      const id = entry.behaviorId;
      if (!phases.has(id) || excluded(entry)) continue;
      const value = behaviorObservationValues(entry, session).find(v => v.measurementType === "frequency")?.y;
      if (value == null || value < 0) continue;
      const phase = observationPhase(entry, session.date, phases.get(id));
      // Date windows require a valid observation, not a documented treatment phase.
      // Unknown phases stay unclassified and never contribute to baseline.
      if (phase !== "baseline" && session.date < windows[1].start) continue;
      if (!groups.has(id)) groups.set(id, new Map());
      const byPhase = groups.get(id);
      const bucket = phase === "baseline" ? "baseline" : "dated";
      if (!byPhase.has(bucket)) byPhase.set(bucket, { counters: new Map(), increments: 0 });
      addObservation(byPhase.get(bucket), entry, value);
    }
    for (const [id, byPhase] of groups) {
      const [baseline, previous, current, recent] = results.get(id);
      for (const [bucket, group] of byPhase) {
        let value = group.increments;
        for (const counter of group.counters.values()) value += counter.value;
        if (bucket === "baseline") addSession(baseline, session.date, value);
        else {
          addSession(session.date <= previous.end ? previous : current, session.date, value);
          if (session.date >= recent.start) addSession(recent, session.date, value);
        }
      }
    }
  }
  for (const rows of results.values()) {
    for (const row of rows) row.average = row.count ? (row.total / row.count).toFixed(1) : null;
  }
  return results;
}

export function behaviorNarrative(name, rows) {
  const [, previous, current, recent] = rows;
  const periods = ["the previous six months", "the current six months", "the most recent four weeks"];
  const clauses = rows.slice(1).flatMap((row, i) => row.count
    ? [row.average + " instances per session during " + periods[i]] : []);
  if (!clauses.length) return "Insufficient data to report treatment levels for " + name + ".";
  const last = clauses.pop();
  let text = name + " averaged " + (clauses.length ? clauses.join(", ") + " and " : "") + last + ".";
  if (previous.count && current.count && recent.count) {
    const a = Number(previous.average), b = Number(current.average), c = Number(recent.average);
    const direction = c < Math.min(a, b) ? "lower" : c > Math.max(a, b) ? "higher" : "";
    if (direction) text += " The four-week average was " + direction + " than both six-month averages.";
  }
  return text;
}
