import { graphNumericValue } from "./graph-values.js";

export function skillGraphMeasurement(entry) {
  const explicit = entry.dataCollectionType;
  const imported = entry.historicalImportMeasurementType;
  const hasExplicit = explicit !== undefined && explicit !== null && explicit !== "";
  const hasImported = imported !== undefined && imported !== null && imported !== "";
  if (hasExplicit && !["percent_correct", "frequency"].includes(explicit)) return null;
  const importType = imported === "percentage" ? "percent_correct" : imported === "frequency" ? "frequency" : null;
  if (hasImported && !importType) return null;
  if (hasExplicit && hasImported && explicit !== importType) return null;
  if (hasExplicit || hasImported) return hasExplicit ? explicit : importType;
  // Legacy percentage records (including SOAP recovery) store independence.
  // A frequency field without explicit type is not sufficient evidence.
  return (Object.hasOwn(entry, "independence") || Object.hasOwn(entry, "correct")) && !Object.hasOwn(entry, "frequency") ? "percent_correct" : null;
}

// A saved percentage may be a legacy 0/0 default. Use the observation's own
// evidence. An explicitly entered 97155 probe has no trial counters.
export function skillObservationValue(entry, type = skillGraphMeasurement(entry), session = {}) {
  if (!type || entry.addressed === false) return null;
  if (type === "frequency") {
    const count = graphNumericValue(entry.frequency);
    return Number.isSafeInteger(count) && count >= 0 ? count : null;
  }
  const counts = [entry.trials, entry.opportunities, entry.correct, entry.incorrect].map(raw => {
    if (raw == null || raw === "") return null;
    const count = graphNumericValue(raw);
    return Number.isSafeInteger(count) && count >= 0 ? count : NaN;
  });
  if (counts.some(Number.isNaN)) return null;
  const [trials, opportunities, correct, incorrect] = counts;
  if (trials !== null && opportunities !== null && trials !== opportunities) return null;
  const responseCount = correct !== null && incorrect !== null ? correct + incorrect : null;
  // The native totals editor also allowed a zero trials counter with actual
  // responses. Its recorded denominator was the sum of those responses.
  const imported = entry.historicalImportMeasurementType || entry.historicalImportBatchId || session.source === "historical_import" || session.historicalImport;
  const useResponseCount = !imported && trials === 0 && opportunities === null && responseCount > 0;
  const denominator = useResponseCount ? responseCount : trials ?? opportunities ?? responseCount;
  if (denominator === 0 || (denominator !== null && (correct > denominator || incorrect > denominator))) return null;
  if (denominator !== null && correct !== null && incorrect !== null && correct + incorrect !== denominator) return null;
  const calculated = denominator > 0 && correct !== null ? Math.round(100 * correct / denominator) : null;
  const raw = entry.independence;
  const absent = raw == null || (typeof raw === "string" && !raw.trim());
  // Historical import counters were reconstructed from percentages.
  const percent = absent && !imported ? calculated : graphNumericValue(raw);
  if (percent === null || percent < 0 || percent > 100) return null;
  if (!entry.historicalImportMeasurementType && calculated !== null && calculated !== Math.round(percent)) return null;
  if (percent === 0) {
    if (correct > 0 || (incorrect !== null && denominator !== null && incorrect !== denominator)) return null;
    if (!(denominator > 0 || session.clinicalDataOnly === true)) return null;
    // The old CSV importer invented ten trials and response counts when the
    // denominator was absent. Those rows cannot prove ten real opportunities.
    if (imported && denominator === 10 && correct === 0 && incorrect === 10) return null;
  }
  return percent;
}

// Clinical change dates take precedence over the date a target was keyed in.
export function skillIntroductionDates(programs, changes = []) {
  const dates = new Map();
  const valid = date => typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)
    && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
  for (const change of changes) {
    if (!["target-added", "target-introduced"].includes(change.type) || !change.programId || !change.targetId || !valid(change.date)) continue;
    const key = JSON.stringify([change.programId, change.targetId]);
    if (!dates.has(key) || dates.get(key) > change.date) dates.set(key, change.date);
  }
  for (const program of programs) {
    for (const target of program.targets || []) {
      const key = JSON.stringify([program.id, target.id]);
      if (!dates.has(key) && valid(target.dateAdded)) dates.set(key, target.dateAdded);
    }
  }
  return dates;
}

export function recoverSkillEntries(soapNote, programs) {
  if (!soapNote || typeof soapNote !== "string") return [];
  const labels = new Map();
  for (const program of programs) {
    for (const target of program.targets || []) {
      const label = program.name + " - " + target.name;
      labels.set(label, labels.has(label) ? null : { programId: program.id, targetId: target.id });
    }
  }
  const entries = [];
  const rows = soapNote.replace(/^O:\s*Skill targets included\s+/gm, "").split(/[;\n]/);
  for (const row of rows) {
    const match = row.trim().match(/^(.+?):\s+(\d+)% independence \((\d+)\/(\d+) correct\), prompt level:\s+([^.;]+)/);
    const identity = match && labels.get(match[1]);
    if (identity) entries.push({ ...identity, independence: Number(match[2]), correct: Number(match[3]),
      trials: Number(match[4]), promptLevel: match[5].trim() });
  }
  return entries;
}

export function classifySkillObservation(entry, session = {}, introducedOn, type = entry && skillGraphMeasurement(entry)) {
  if (session.date < introducedOn) return { status: "Not yet introduced", value: null };
  if (!entry || entry.addressed === false) return { status: "Not addressed", value: null };
  const value = skillObservationValue(entry, type, session);
  if (value !== null) return { status: "Measured", value };
  if (type === "percent_correct" && (graphNumericValue(entry.trials ?? entry.opportunities) === 0)
    && !(graphNumericValue(entry.correct) > 0 || graphNumericValue(entry.incorrect) > 0)) {
    return { status: "No opportunities", value: null };
  }
  const imported = session.source === "historical_import" || session.historicalImport || entry.historicalImportMeasurementType || entry.historicalImportBatchId;
  return { status: imported ? "Historical import ambiguity" : "Missing measurement", value: null };
}

export function buildSkillMeasurementChart(program, targets, observations, preferredType) {
  let ambiguousCount = 0;
  const exclusions = {};
  const typed = observations.flatMap((point) => {
    const measurement = skillGraphMeasurement(point);
    const observation = classifySkillObservation(point, point.observationContext || {date: point.x}, point.introducedOn, measurement);
    if (observation.value === null) {
      if (!measurement) ambiguousCount += 1;
      exclusions[observation.status] = (exclusions[observation.status] || 0) + 1;
      return [];
    }
    return [{ ...point, dataCollectionType: measurement, y: observation.value }];
  });
  const measurementTypes = ["percent_correct", "frequency"].filter(type => typed.some(point => point.dataCollectionType === type));
  const measurementType = measurementTypes.includes(preferredType) ? preferredType : measurementTypes[0] || "percent_correct";
  const selected = typed.filter(point => point.dataCollectionType === measurementType);
  const series = targets.map(target => ({
    name: target.name,
    meta: { targetId: target.id, status: target.status || "active" },
    points: selected.filter(point => point.targetId === target.id)
  })).filter(item => item.points.length);
  return { program, series, measurementTypes, measurementType, ambiguousCount, exclusions };
}

export function skillMeasurementSettings(chart) {
  return chart.measurementType === "frequency"
    ? { mode: "frequency", yLabel: "Frequency", emptyMessage: "No frequency data for this program" }
    : { mode: "percent_correct", maxY: 100, yStep: 10, yLabel: "Percent correct", emptyMessage: "No percentage data for this program" };
}

// Read-only candidates for a clinician's historical date-boundary decision.
// Never infer phase, convert missing to zero, or consult another program/client.
export function historicalProgramDates(programId, sessions = [], client = {}) {
  const introductions = skillIntroductionDates(client.programs || [], client.planChangeLog);
  const dates = sessions.flatMap(session => (session.programs || [])
    .filter(program => program.programId === programId)
    .flatMap(program => (program.targets || [program]).flatMap(point => {
      const valid = point.targetId && point.targetId !== programId
        && !(session.date < introductions.get(JSON.stringify([programId, point.targetId])))
        && skillObservationValue(point, undefined, session) !== null;
      return valid && /^\d{4}-\d{2}-\d{2}$/.test(session.date || '') ? [session.date] : [];
    })));
  return [...new Set(dates)].sort();
}
