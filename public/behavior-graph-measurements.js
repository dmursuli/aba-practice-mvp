import { validReportDate } from "./report-utils.js";
import { formatObjectiveTarget } from "./behavior-objectives.js";
import { graphNumericValue } from "./graph-values.js";
import { drawLineChart, buildGraphAnalysis } from "./charts.js";

const labels = {
  frequency: "Frequency", percentage: "Percentage", intensity: "Intensity (scale unspecified)",
  duration: "Duration (unit unspecified)", rate: "Rate (denominator unspecified)"
};

export function behaviorMeasurementLabel(type) {
  return Object.hasOwn(labels, type) ? labels[type] : "Measurement unspecified";
}

function normalizeBehaviorMeasurement(value) {
  const label = String(value).trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  if (["count", "counts", "occurrence", "occurrences", "event count", "number of occurrences", "frequency count", "frequency (count)", "frequency (occurrences)"].includes(label)) return "frequency";
  if (label === "percent" || label === "%") return "percentage";
  return Object.hasOwn(labels, label) ? label : null;
}

function behaviorPhaseOptions(options) {
  const boundary = options.treatmentPhaseLine;
  if ([boundary?.source, boundary?.sourceType].some(source => ["auto", "autoTreatment"].includes(source))) {
    return { ...options, treatmentPhaseLine: null };
  }
  return options;
}

export function behaviorGraphMeasurement(entry, session = {}) {
  const declarations = [entry.historicalImportMeasurementType, entry.measurementType, entry.dataCollectionType]
    .filter(value => value != null && String(value).trim());
  // Generic import column names add no unit evidence alongside a real declaration.
  const specific = declarations.filter(value => !["data", "value"].includes(String(value).trim().toLowerCase()));
  const types = specific.map(normalizeBehaviorMeasurement);
  if (types.some(type => !type) || new Set(types).size > 1) return null;
  if (types.length) return types[0];
  if (declarations.length) return null;
  // The importer stores several measures in frequency. Only native rows or
  // an independently named count field establish frequency without a declaration.
  const imported = entry.historicalImportRowId || entry.historicalImportBatchId
    || session.historicalImportBatchId || session.historicalImport
    || ["historical-import", "historical_import"].includes(session.source);
  if ((graphNumericValue(entry.count) ?? graphNumericValue(entry.occurrences)) !== null) return "frequency";
  return !imported && Object.hasOwn(entry, "frequency") ? "frequency" : null;
}

export function behaviorObservationValues(entry, session) {
  const type = behaviorGraphMeasurement(entry, session);
  const count = graphNumericValue(entry.count) ?? graphNumericValue(entry.occurrences);
  const stored = graphNumericValue(entry.frequency) ?? graphNumericValue(entry.value);
  const named = type ? graphNumericValue(entry[type]) : null;
  const values = [{ measurementType: type, y: named ?? stored }];
  if (count !== null && values[0].y === null) {
    values[0] = { measurementType: type === "frequency" ? type : null, y: count };
  }
  // Additional numeric fields are separate measurements. Free-text durations
  // and categorical ratings have no numerical value to plot.
  for (const measure of ["duration", "rate", "percentage", "intensity"]) {
    const y = graphNumericValue(entry[measure]);
    if (y !== null && measure !== type) values.push({ measurementType: measure, y });
  }
  return values.length > 1 && values[0].y === null ? values.slice(1) : values;
}

export function behaviorMeasurementGate(series) {
  const points = series.flatMap(item => item.points);
  const ambiguousCount = points.filter(point => !Object.hasOwn(labels, point.measurementType)).length;
  const typed = points.filter(point => Object.hasOwn(labels, point.measurementType));
  const numeric = typed.filter(point => graphNumericValue(point.y) !== null);
  const types = [...new Set((numeric.length ? numeric : typed).map(point => point.measurementType))];
  const blocked = types.length > 1 || (!types.length && ambiguousCount > 0);
  const type = types.length === 1 ? types[0] : null;
  const notice = types.length > 1
    ? "These observations use different measurement types. A combined numeric analysis is unavailable."
    : ambiguousCount ? `${ambiguousCount} observation(s) have unclear or conflicting measurement metadata and are excluded from numeric analysis.` : "";
  const safeSeries = blocked ? [] : series.map(item => ({ ...item,
    points: item.points.filter(point => point.measurementType === type)
  })).filter(item => item.points.length);
  return { series: safeSeries, type, blocked, notice, ambiguousCount, settings: behaviorAxisSettings(type) };
}

function behaviorAxisSettings(type) {
  return type === "percentage" ? { maxY: 100, yStep: 10, yLabel: labels.percentage }
    : { yStep: 1, yLabel: behaviorMeasurementLabel(type) };
}

export function objectiveMilestones(behavior, { startDate, endDate } = {}) {
  const milestones = new Map();
  for (const row of behavior?.reductionObjectives?.rows || []) {
    const date = row.mastered;
    if (!behavior.id || !row.id || row.status !== "Mastered" || !row.verifiedBy?.trim()
      || !validReportDate(date) || (row.introduced && date < row.introduced)
      || (startDate && date < startDate) || (endDate && date > endDate)) continue;
    const target = Number.isFinite(row.target)
      ? formatObjectiveTarget(row.target) + " " + (row.baseline?.unit || "") : "unavailable";
    milestones.set(row.id, {
      behaviorId: behavior.id, objectiveId: row.id, date, label: row.label + " Met",
      objectiveMilestone: true, behaviorEvent: true, lineStyle: "dashed",
      detail: [row.label, Number.isFinite(row.reduction) && row.reduction + "% reduction",
        "Target maximum " + target, "Mastered " + date,
        "Verified by " + row.verifiedBy + (row.verifiedAt ? " at " + row.verifiedAt : " (time unavailable)")].filter(Boolean).join(" · ")
    });
  }
  return [...milestones.values()];
}

export function drawBehaviorMeasurementChart(canvas, series, options = {}) {
  options = behaviorPhaseOptions(options);
  const { objectiveBehavior } = options;
  if (objectiveBehavior?.reductionObjectives && series.length === 1 && series[0].meta?.behaviorId === objectiveBehavior.id) {
    options = { ...options, milestones: objectiveMilestones(objectiveBehavior, options.eventRange) };
  }
  const gate = behaviorMeasurementGate(series);
  if (!canvas) return gate;
  canvas.parentElement.querySelectorAll(":scope > [data-behavior-measurement-panel]").forEach(node => node.remove());
  if (!gate.blocked && !gate.ambiguousCount) {
    drawLineChart(canvas, gate.series, { ...options, ...gate.settings });
    return gate;
  }
  const groups = [];
  if (!gate.blocked && gate.series.length) groups.push({ type: gate.type, series: gate.series });
  for (const item of series) {
    const byType = new Map();
    for (const point of item.points) {
      if (!Object.hasOwn(labels, point.measurementType)) {
        if (graphNumericValue(point.y) === null) continue;
        // An unresolved unit has no comparable axis, even with another unknown.
        groups.push({ type: null, series: [{ ...item, points: [point] }] });
      } else if (gate.blocked) {
        if (!byType.has(point.measurementType)) byType.set(point.measurementType, []);
        byType.get(point.measurementType).push(point);
      }
    }
    for (const [type, points] of byType) groups.push({ type, series: [{ ...item, points }] });
  }
  if (!groups.length) groups.push({ type: null, series: [] });
  let previous = canvas;
  groups.forEach((group, index) => {
    let plot = canvas;
    const label = behaviorMeasurementLabel(group.type);
    if (groups.length > 1 || (!group.type && group.series.length)) {
      const heading = document.createElement("h4");
      heading.textContent = group.series.map(item => item.name).join(", ") + " — " + label;
      if (index === 0) {
        heading.dataset.behaviorMeasurementPanel = "";
        canvas.before(heading);
      } else {
        const panel = document.createElement("section");
        panel.dataset.behaviorMeasurementPanel = "";
        plot = document.createElement("canvas");
        panel.append(heading, plot);
        previous.after(panel);
        previous = panel;
      }
    }
    drawLineChart(plot, group.series, { ...options, ...behaviorAxisSettings(group.type),
      showTrendLine: Boolean(group.type) && options.showTrendLine });
    if (index === 0) previous = plot.__graphInspection?.surface || plot;
  });
  return gate;
}

export function buildBehaviorMeasurementAnalysis(series, options = {}) {
  const gate = behaviorMeasurementGate(series);
  if (gate.blocked) return { analyses: [], measurementNotice: gate.notice };
  const analysis = buildGraphAnalysis(gate.series, { ...behaviorPhaseOptions(options), graphType: "behavior" });
  // Preserve calculations; remove count-specific wording for other units.
  if (gate.type && gate.type !== 'frequency') {
    analysis.analyses = analysis.analyses.map(entry => ({ ...entry,
      interpretation: entry.interpretation.replace(/frequency/g, behaviorMeasurementLabel(gate.type).toLowerCase())
    }));
  }
  return { ...analysis, measurementNotice: gate.notice, measurementLabel: behaviorMeasurementLabel(gate.type) };
}
