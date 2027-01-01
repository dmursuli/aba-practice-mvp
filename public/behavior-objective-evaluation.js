import { behaviorObservationValues } from "./behavior-graph-measurements.js";
import { behaviorPhaseAt, behaviorPhaseRecords, clinicalPhaseOf } from "./charts.js";
import { objectiveTarget } from "./behavior-objectives.js";
import { reportSessionRecords, validReportDate } from "./report-utils.js";

const insufficient = "Insufficient data";
const awaitingReview = "Criterion met — Pending BCBA review";

function excluded(record) {
  return record.deleted || record.deletedAt || record.discarded || record.discardedAt
    || record.cancelled || record.canceled || record.cancelledAt || record.canceledAt
    || record.recorded === false || record.unrecorded || record.missing
    || [record.status, record.noteStatus, record.sessionStatus].some(value =>
      /^(cancelled|canceled|unrecorded|not recorded|missing|deleted|discarded|draft)$/i.test(String(value || "").trim()));
}

export function objectiveMeasure(unit) {
  const name = typeof unit === "string" ? unit.trim().toLowerCase() : "";
  if (/^(instances?|occurrences?|events?|counts?|frequency)\s*(\/| per )\s*session$/.test(name)) return "frequency";
  if (["%", "percent", "percentage"].includes(name)) return "percentage";
  if (name === "seconds/session" || name === "minutes/session") return name;
  return null;
}

const objectiveUnits = Object.freeze({
  frequency: "instances/session", percentage: "%", duration: null
});

export function measurementKey(type, unit) {
  const key = objectiveMeasure(unit);
  if (type === "duration") return key?.endsWith("/session") ? key : null;
  return (type === "frequency" || type === "percentage") && key === type ? key : null;
}

export function objectiveSelection(plan) {
  const savedUnit = plan?.baseline?.unit || plan?.measurementUnit
    || plan?.rows?.find(row => row.baseline?.unit)?.baseline.unit;
  const key = objectiveMeasure(savedUnit);
  const type = plan?.measurementType || (key?.endsWith("/session") ? "duration" : key)
    || (savedUnit ? "unsupported" : "frequency");
  return { type, unit: savedUnit || objectiveUnits[type] || "" };
}

// The legacy duration field is free text. Never assign a time unit to a bare number.
function durationObservation(entry, points) {
  const raw = typeof entry.duration === "string" ? entry.duration.trim() : "";
  const match = /^(\d+(?:\.\d+)?)\s*(seconds?|secs?|s|minutes?|mins?|m)$/i.exec(raw);
  const unit = value => /^(seconds?|secs?|s)$/i.test(value) ? "seconds/session"
    : /^(minutes?|mins?|m)$/i.test(value) ? "minutes/session" : null;
  const declared = unit(entry.durationUnit);
  const type = match ? unit(match[2]) : declared;
  if (!type || (entry.durationUnit && declared !== type)) return null;
  const normalized = points.find(point => point.measurementType === "duration")?.y;
  if (match && normalized != null) return null;
  const y = match ? Number(match[1]) : normalized;
  return Number.isFinite(y) ? { measurementType: type, y } : null;
}

function monthIndex(date) {
  return Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
}

function monthDate(index, day = 1) {
  return new Date(Date.UTC(Math.floor(index / 12), index % 12, day)).toISOString().slice(0, 10);
}

function shiftDay(date, days) {
  return new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
}

// Clamp each anniversary independently so February never shifts later intervals.
function intervalStart(index, day) {
  if (day <= 28) return monthDate(index, day);
  const last = monthDate(index + 1, 0);
  return day >= Number(last.slice(8)) ? last : monthDate(index, day);
}

function intervalIndex(date, day) {
  const index = monthIndex(date);
  return day === 1 || date >= intervalStart(index, day) ? index : index - 1;
}

// One value per visit and measure. Collapse running counters without counting
// repeated saves as independent observations. Never sum percentages.
function* objectiveVisits(sessions, clientId, behaviorId, phases, baselineWindow = null, treatmentOnly = false) {
  for (const session of reportSessionRecords(sessions, clientId)) {
    if (excluded(session)) continue;
    if (baselineWindow && (session.date < baselineWindow.start || session.date > baselineWindow.end)) continue;
    if ((baselineWindow || treatmentOnly) && (session.invalid || session.valid === false || /^(invalid|abandoned)$/i.test(session.sessionStatus))) continue;
    const groups = new Map();
    for (const entry of session.behaviors || []) {
      if (entry?.behaviorId !== behaviorId || excluded(entry)) continue;
      const phase = behaviorPhaseAt(phases, { ...entry, x: session.date });
      if (treatmentOnly ? phase !== "intervention" : (phase === "baseline") !== Boolean(baselineWindow)) continue;
      if ((baselineWindow || treatmentOnly) && (entry.invalid || entry.valid === false || entry.status === "invalid")) continue;
      const points = behaviorObservationValues(entry, session);
      const duration = durationObservation(entry, points);
      if (duration) points.push(duration);
      for (const { measurementType: type, y } of points) {
        if (!["frequency", "percentage", "seconds/session", "minutes/session"].includes(type) || y == null || y < 0 || (type === "percentage" && y > 100)) continue;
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
      if (type !== "frequency" && counters.size !== 1) continue;
      yield { date: session.date, type, counters };
    }
  }
}

export function objectiveBaselineCandidate(sessions, clientId, behaviorId, config, today, measurement = "frequency") {
  const phases = behaviorPhaseRecords(config, today);
  const boundaries = new Map();
  let start = "";
  for (const record of phases) {
    const phase = clinicalPhaseOf(record);
    if (!validReportDate(record.date) || (boundaries.has(record.date) && boundaries.get(record.date) !== phase)) return null;
    boundaries.set(record.date, phase);
    // A new baseline episode supersedes prior episodes. The classifier resolves
    // retrospective decisions, treatment boundaries and explicit observations.
    if (phase === "baseline" && record.date > start) start = record.date;
  }
  const group = { total: 0, sessionCount: 0 };
  for (const { date, type, counters } of objectiveVisits(sessions, clientId, behaviorId, phases, { start, end: today })) {
    if (type !== measurement) continue;
    for (const counter of counters.values()) group.total += counter.y;
    group.sessionCount++;
    if (!group.start || date < group.start) group.start = date;
    if (!group.end || date > group.end) group.end = date;
  }
  if (!group.sessionCount || !Number.isFinite(group.total)) return null;
  return { value: group.total / group.sessionCount, unit: objectiveUnits[measurement] || measurement,
    start: group.start, end: group.end, sessionCount: group.sessionCount, source: "graph" };
}

function monthlyData(sessions, clientId, behaviorId, config, lastObserved, anchor = "") {
  const day = anchor ? Number(anchor.slice(8)) : 1;
  const months = new Map();
  for (const { date, type, counters } of objectiveVisits(sessions, clientId, behaviorId, behaviorPhaseRecords(config), null, Boolean(anchor))) {
    if (anchor && date < anchor) continue;
    if (lastObserved && date > (lastObserved.get(type) || "")) lastObserved.set(type, date);
    const index = intervalIndex(date, day);
    const key = type + index;
    const month = months.get(key) || { total: 0, count: 0, coverage: new Set() };
    for (const counter of counters.values()) month.total += counter.y;
    month.count++;
    const offset = day === 1 ? Number(date.slice(8)) - 1
      : (Date.parse(date) - Date.parse(intervalStart(index, day))) / 86400000;
    month.coverage.add(Math.min(3, Math.floor(offset / 7)));
    months.set(key, month);
  }
  return months;
}

function evaluate(row, plan, data, today, minimumSegments, anchor = "") {
  const historical = row.status === "Mastered";
  const base = historical ? row.baseline : plan.baseline;
  const type = objectiveMeasure(base?.unit);
  const target = historical ? row.target : objectiveTarget(base, row.reduction);
  const unknown = reason => ({ status: insufficient, reason, months: [] });
  if (!historical && plan.measurementType && (type !== measurementKey(plan.measurementType, plan.measurementUnit || base?.unit))) {
    return unknown("Baseline required for the selected measurement.");
  }
  if (!type || !Number.isFinite(target) || !Number.isFinite(base.value) || base.value <= 0
    || (type === "percentage" && base.value > 100) || !validReportDate(base.start)
    || !validReportDate(base.end) || base.start > base.end) {
    return unknown("Requires a positive documented baseline in the selected unit.");
  }
  if ((!anchor && !validReportDate(row.introduced)) || !Number.isSafeInteger(row.months) || row.months < 1
    || (historical && !validReportDate(row.mastered))) return unknown("Check introduction date and objective dates.");
  const revision = row.revisionEffective;
  if ((revision === undefined && !historical && plan.version > 1)
    || (revision != null && !validReportDate(revision))) return unknown("Criteria revision date unavailable.");
  const start = [anchor, row.introduced, revision].filter(validReportDate).sort().at(-1);
  const earliest = Boolean(anchor);
  const day = anchor ? Number(anchor.slice(8)) : 1;
  const first = Math.max(intervalIndex(base.end, day) + 1,
    anchor ? monthIndex(anchor) : monthIndex(start) + (start.endsWith("-01") ? 0 : 1));
  let last = intervalIndex(today, day) - 1;
  if (historical) {
    const end = monthIndex(row.mastered);
    last = Math.min(last, end - (row.mastered === monthDate(end + 1, 0) ? 0 : 1));
  }
  if (first > last) return unknown("No complete monthly intervals since " + start + " after baseline.");
  function interval(index, month) {
    return { date: intervalStart(index, day), end: shiftDay(intervalStart(index + 1, day), -1),
      segments: month?.coverage.size || 0, average: month ? month.total / month.count : null,
      count: month?.count || 0, covered: month?.coverage.size >= minimumSegments };
  }
  const earlier = [];
  // Reports retain the latest run. Progression credits the first complete run.
  let run = 0;
  let numericalRun = 0;
  let excludedPeriod;
  for (let index = earliest ? first : last; index >= first && index <= last; index += earliest ? 1 : -1) {
    const month = data.get(type + index);
    const covered = month?.coverage.size >= minimumSegments;
    const meets = covered && month.total / month.count <= target;
    const beforeIntroduction = earliest && intervalStart(index, day) < row.introduced;
    if (earliest && row.introduced && !excludedPeriod) {
      numericalRun = meets ? numericalRun + 1 : 0;
      if (numericalRun === row.months) {
        const date = intervalStart(index - row.months + 1, day);
        if (date < row.introduced) excludedPeriod = { date, end: shiftDay(intervalStart(index + 1, day), -1) };
      }
    }
    if (earliest && (!meets || beforeIntroduction)) {
      const reason = !covered ? "Insufficient coverage" : !meets ? "Above target" : "Within target";
      earlier.push({ ...interval(index, month), reason: beforeIntroduction
        ? reason + " · Excluded before documented introduction" : reason });
    }
    run = meets && !beforeIntroduction ? run + 1 : 0;
    if (run === row.months) {
      last = earliest ? index : index + run - 1;
      break;
    }
  }
  const months = [];
  for (let index = Math.max(first, last - row.months + 1); index <= last; index++) {
    const month = data.get(type + index);
    months.push(interval(index, month));
  }
  const qualified = run === row.months;
  const complete = months.length === row.months && months.every(month => month.covered);
  return { status: qualified ? awaitingReview : complete ? "Criterion not met" : insufficient,
    start: months[0].date, end: months.at(-1).end, months, ...(earliest ? { earlier, excludedPeriod } : {}) };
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

export function treatmentStart(config, today) {
  let start = "";
  const phases = behaviorPhaseRecords(config, today).sort((a,b) => a.date.localeCompare(b.date));
  for (const [index, line] of phases.entries()) {
    const phase = clinicalPhaseOf(line);
    if (!validReportDate(line.date) || (phases[index - 1]?.date === line.date
      && clinicalPhaseOf(phases[index - 1]) !== phase)) return "";
    if (phase === "baseline") start = "";
    if (phase === "intervention" && !start) start = line.date;
  }
  return start;
}

// Reconstructed dates constrain screening only. Never write them to introduced.
export function objectiveProgression(behavior, sessions, client, config, today) {
  return objectiveSchedule(behavior, sessions, client, config, today).evaluations;
}

export function objectiveSchedule(behavior, sessions, client, config, today) {
  const results = new Map();
  const plan = behavior.reductionObjectives;
  const transition = treatmentStart(config, today);
  if (!plan?.rows.length) return { evaluations: results, nextStart: transition };
  let previousDate = "";
  let blocked = false;
  for (const [index, row] of plan.rows.entries()) {
    const locked = row.status === "Mastered";
    const minimumSegments = (locked ? row : plan).minimumSegments ?? 4;
    const boundary = index ? previousDate : transition;
    const effective = (locked && row.effectiveDate) || (blocked ? "" : boundary);
    const result = { status: locked ? "Mastered" : "Pending", minimumSegments, months: [],
      effective, transition, suggested: "", reason: "" };
    if (locked) {
      // A documented decision stands even if the original sessions are unavailable.
      const reliable = row.verifiedBy?.trim() && validReportDate(row.mastered) && row.mastered <= today
        && (!row.introduced || (validReportDate(row.introduced) && row.mastered >= row.introduced))
        && (!row.effectiveDate || (validReportDate(row.effectiveDate) && row.mastered >= row.effectiveDate))
        && (!previousDate || row.mastered > previousDate);
      result.start = row.qualifyingStart;
      result.end = row.qualifyingEnd;
      if (!reliable) result.reason = "Verified mastery date unavailable or out of sequence.";
      blocked ||= !reliable;
      previousDate = blocked ? "" : row.mastered;
    } else {
      if (blocked) result.reason = "Awaiting verified mastery of the preceding objective.";
      else if (!effective) result.reason = "Treatment transition unavailable.";
      else if (!sessions) result.reason = "Full history unavailable.";
      else if (row.status !== "Active") result.reason = row.status;
      else if (row.introduced && !validReportDate(row.introduced)) result.reason = "Check introduction date.";
      else {
        // A revision can limit which observations support the current criteria.
        // Neither a revision nor a documented introduction changes the proposed boundary.
        const firstDay = previousDate ? shiftDay(previousDate, 1) : effective;
        const anchor = [firstDay, transition, row.revisionEffective].filter(validReportDate).sort().at(-1);
        const data = monthlyData(sessions, client.id, behavior.id, config, null, anchor);
        const screen = evaluate(row, plan, data, today, minimumSegments, anchor);
        Object.assign(result, screen);
        if (screen.status === awaitingReview) result.suggested = screen.end;
        else {
          result.status = "Pending";
          result.reason = screen.reason || (screen.start < row.introduced
            ? "A qualifying period must begin on or after the documented introduction." : screen.status);
        }
      }
      blocked = true;
      previousDate = "";
    }
    results.set(row.id, result);
  }
  return { evaluations: results, nextStart: previousDate };
}
