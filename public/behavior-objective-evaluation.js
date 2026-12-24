import { behaviorObservationValues } from "./behavior-graph-measurements.js";
import { behaviorPhaseAt, behaviorPhaseRecords } from "./charts.js";
import { objectiveTarget } from "./behavior-objectives.js";
import { reportSessionRecords, validReportDate } from "./report-utils.js";

const insufficient = "Insufficient data";

function excluded(record) {
  return record.deleted || record.deletedAt || record.discarded || record.discardedAt
    || record.cancelled || record.canceled || record.cancelledAt || record.canceledAt
    || record.recorded === false || record.unrecorded || record.missing
    || [record.status, record.noteStatus, record.sessionStatus].some(value =>
      /^(cancelled|canceled|unrecorded|not recorded|missing|deleted|discarded|draft)$/i.test(String(value || "").trim()));
}

export function objectiveMeasure(unit) {
  const name = unit?.trim().toLowerCase();
  if (/^(instances?|occurrences?|events?|counts?|frequency)\s*(\/| per )\s*session$/.test(name)) return "frequency";
  if (["%", "percent", "percentage"].includes(name)) return "percentage";
  return null;
}

function monthIndex(date) {
  return Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
}

function monthDate(index, day = 1) {
  return new Date(Date.UTC(Math.floor(index / 12), index % 12, day)).toISOString().slice(0, 10);
}

// One value per visit and measure. Collapse running counters without counting
// repeated saves as independent observations. Never sum percentages.
function monthlyData(sessions, clientId, behaviorId, config, lastObserved) {
  const phases = behaviorPhaseRecords(config);
  const months = new Map();
  for (const session of reportSessionRecords(sessions, clientId)) {
    if (excluded(session)) continue;
    const groups = new Map();
    for (const entry of session.behaviors || []) {
      if (entry.behaviorId !== behaviorId || excluded(entry)
        || behaviorPhaseAt(phases, { ...entry, x: session.date }) === "baseline") continue;
      for (const { measurementType: type, y } of behaviorObservationValues(entry, session)) {
        if (!["frequency", "percentage"].includes(type) || y == null || y < 0 || (type === "percentage" && y > 100)) continue;
        if (!groups.has(type)) groups.set(type, new Map());
        const counters = groups.get(type);
        const key = entry.cumulative || entry.isCumulative ? null
          : entry.observationId || entry.historicalImportRowId || entry.id
            || (entry.incremental || entry.cumulative === false ? entry : null);
        const time = Date.parse(entry.updatedAt || entry.recordedAt) || 0;
        const prior = counters.get(key);
        if (!prior || time > prior.time || (time === prior.time && y > prior.y)) counters.set(key, { time, y });
      }
    }
    for (const [type, counters] of groups) {
      if (type === "percentage" && counters.size !== 1) continue;
      if (lastObserved && session.date > (lastObserved.get(type) || "")) lastObserved.set(type, session.date);
      const key = type + monthIndex(session.date);
      const month = months.get(key) || { total: 0, count: 0, coverage: new Set() };
      for (const counter of counters.values()) month.total += counter.y;
      month.count++;
      month.coverage.add(Math.min(3, Math.floor((Number(session.date.slice(8)) - 1) / 7)));
      months.set(key, month);
    }
  }
  return months;
}

function evaluate(row, plan, data, today, minimumSegments) {
  const historical = row.status === "Mastered";
  const base = historical ? row.baseline : plan.baseline;
  const type = objectiveMeasure(base?.unit);
  const target = historical ? row.target : objectiveTarget(base, row.reduction);
  const unknown = reason => ({ status: insufficient, reason, months: [] });
  if (!type || !Number.isFinite(target) || !Number.isFinite(base.value) || base.value <= 0
    || (type === "percentage" && base.value > 100) || !validReportDate(base.start)
    || !validReportDate(base.end) || base.start > base.end) {
    return unknown("Requires a positive documented baseline in instances/session or percent.");
  }
  if (!validReportDate(row.introduced) || !Number.isSafeInteger(row.months) || row.months < 1
    || (historical && !validReportDate(row.mastered))) return unknown("Check introduction date and objective dates.");
  const revision = row.revisionEffective;
  if ((revision === undefined && !historical && plan.version > 1)
    || (revision != null && !validReportDate(revision))) return unknown("Criteria revision date unavailable.");
  const start = revision && revision > row.introduced ? revision : row.introduced;
  const first = Math.max(monthIndex(base.end) + 1, monthIndex(start) + (start.endsWith("-01") ? 0 : 1));
  let last = monthIndex(today) - 1;
  if (historical) {
    const end = monthIndex(row.mastered);
    last = Math.min(last, end - (row.mastered === monthDate(end + 1, 0) ? 0 : 1));
  }
  if (first > last) return unknown("No complete months since " + start + " after baseline.");
  // Find the most recent qualifying run, otherwise explain the latest window.
  let run = 0;
  for (let index = last; index >= first; index--) {
    const month = data.get(type + index);
    run = month?.coverage.size >= minimumSegments && month.total / month.count <= target ? run + 1 : 0;
    if (run === row.months) {
      last = index + run - 1;
      break;
    }
  }
  const months = [];
  for (let index = Math.max(first, last - row.months + 1); index <= last; index++) {
    const month = data.get(type + index);
    months.push({ date: monthDate(index), average: month ? month.total / month.count : null,
      count: month?.count || 0, covered: month?.coverage.size >= minimumSegments });
  }
  const qualified = run === row.months;
  const complete = months.length === row.months && months.every(month => month.covered);
  return { status: qualified ? "Criterion met — Pending BCBA review" : complete ? "Criterion not met" : insufficient,
    start: months[0].date, end: monthDate(monthIndex(months.at(-1).date) + 1, 0), months };
}

export function evaluateObjectives(behavior, sessions, client, config, today, lastObserved) {
  const plan = behavior.reductionObjectives;
  const results = new Map();
  if (!plan?.rows.length) return results;
  const data = monthlyData(sessions, client.id, behavior.id, config, lastObserved);
  for (const row of plan.rows) {
    const minimumSegments = (row.status === "Mastered" ? row : plan).minimumSegments ?? 4;
    results.set(row.id, { ...evaluate(row, plan, data, today, minimumSegments), minimumSegments });
  }
  return results;
}
