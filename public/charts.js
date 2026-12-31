import { graphNumericValue, documentedBehaviorPhase } from "./graph-values.js";

const palette = [
  "#167c80", "#d1495b", "#edae49", "#4b7bec", "#6a994e", "#9d4edd",
  "#00a6d6", "#e83e8c", "#f77f00", "#2a9d8f", "#7b61ff", "#ff6b6b",
  "#4caf50", "#d81b60", "#1e88e5", "#f4a261", "#00a878", "#c44bc9",
  "#ff595e", "#3db7e9", "#8ac926", "#ff9f1c", "#5e60ce", "#e76f51"
];
const MOVING_AVERAGE_WINDOW = 5;
const TREND_SLOPE_TOLERANCE = 0.01;
const DATE_LABEL_MIN_SPACING = 72;
const CLINICAL_CHART_HEIGHT = 440;
const MAX_DESKTOP_PLOT_WIDTH = 720;
const MAX_DESKTOP_CANVAS_WIDTH = MAX_DESKTOP_PLOT_WIDTH + 84;
const PLOT_LEFT_MARGIN = 64;
const PLOT_RIGHT_MARGIN = 20;

export function drawLineChart(canvas, series, options = {}) {
  if (!canvas) return;
  canvas.__clinicalGraphRenderState = { series, options: { ...options } };
  // Derive phases on copies; historical dates and records remain untouched.
  series = deriveProgramPhases(series, options);
  series = series.map((item) => ({
    ...item,
    points: item.points.map((point) => ({ ...point, y: graphNumericValue(point.y) }))
  }));
  const responsive = options.layoutMode === "graphs";
  const ctx = canvas.getContext("2d");
  const allPoints = series.flatMap((item) => item.points).filter((point) => point.y !== null);
  const seriesStyles = buildSeriesStyles(series);
  canvas.style.width = "100%";
  canvas.style.maxWidth = `${responsive ? 1040 : MAX_DESKTOP_CANVAS_WIDTH}px`;
  canvas.style.height = "auto";
  canvas.style.marginInline = "auto";
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(responsive ? 1 : 320, Math.floor(rect.width * dpr));
  canvas.height = Math.floor(CLINICAL_CHART_HEIGHT * dpr);
  ctx.scale(dpr, dpr);

  const width = canvas.width / dpr;
  let height = canvas.height / dpr;
  const availablePlotWidth = width - PLOT_LEFT_MARGIN - PLOT_RIGHT_MARGIN;
  const plotWidth = Math.min(availablePlotWidth, MAX_DESKTOP_PLOT_WIDTH);
  const margin = { top: 52, right: PLOT_RIGHT_MARGIN, bottom: 68, left: PLOT_LEFT_MARGIN };
  let plotHeight = height - margin.top - margin.bottom;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

  if (!allPoints.length) {
    canvas.title = "";
    bindCanvasInspection(canvas, [], [], options);
    drawEmpty(ctx, width, height, options.emptyMessage || "No session data yet");
    return;
  }

  const annotations = options.overviewMarkers?.filter(marker => !(options.phaseMarkers || []).some(line =>
    (line.id && line.id === marker.id) || (line.date === marker.date && marker.label === "Overview · " + line.label)));
  const model = buildClinicalGraphModel(series, annotations?.length
    ? { ...options, phaseMarkers: [...(options.phaseMarkers || []), ...annotations] } : options);
  // Calendar overlays enter only the drawing layout, never clinical phase analysis.
  if (options.milestones?.length) model.phaseMarkers.push(...options.milestones);
  const { dates } = model;
  const layout = buildClinicalGraphLayout(series, model, margin.left, plotWidth,
    options.graphType === "behavior" ? "calendar" : "sequence");
  canvas.__clinicalGraphLayout = layout;
  const phaseBoundary = layout.phaseBoundary;
  const phaseMarkers = layout.phaseMarkers || model.phaseMarkers;
  const xPositions = layout.dateXPositions;
  ctx.font = "11px system-ui, sans-serif";
  const dateLabelLayout = responsive
    ? layoutDateTicks(dates, xPositions, (text) => ctx.measureText(text).width, 8, width - 8)
    : null;
  const dateTicks = responsive
    ? dateLabelLayout.ticks
    : buildDateTicks(series, {
    ...options,
    dates,
    phaseDates: [
      ...(phaseBoundary?.date ? [phaseBoundary.date] : []),
      ...phaseMarkers.map((marker) => marker.date).filter(Boolean)
    ],
    availableWidth: plotWidth
  });
  const useAngledDates = responsive ? dateLabelLayout.angle !== 0 : dateTicks.length >= 5;
  if (useAngledDates) {
    margin.bottom = responsive ? Math.max(68, Math.ceil(dateLabelLayout.height + 32)) : 92;
    plotHeight = height - margin.top - margin.bottom;
  }
  const maxY = Math.max(options.maxY || 0, ...allPoints.map((point) => point.y), 1);
  const yTop = options.maxY || Math.max(options.yStep || 1, Math.ceil(maxY * 1.15));
  const phaseLineX = phaseBoundary?.renderX ?? null;
  ctx.font = "12px system-ui, sans-serif";
  const labelMarkers = markers => markers.map(marker => marker.behaviorEvent && !marker.objectiveMilestone && marker.label
    ? { ...marker, label: formatGraphDate(marker.date) + " · " + marker.label } : marker);
  const measureLabel = text => ctx.measureText?.(text).width ?? text.length * 7;
  const markerLabels = buildMarkerLabels(labelMarkers(phaseMarkers), measureLabel);

  const boundaryLabels = [];
  if (Number.isFinite(phaseLineX)) {
    const treatmentLabel = phaseBoundary.label || "Treatment";
    const conflictingPhases = options.graphType === "behavior" && allPoints.some(point =>
      point.effectiveProgramPhase !== (layout.pointX(point) < phaseLineX ? "baseline" : "intervention"));
    if (conflictingPhases) {
      // Label the saved change itself when observations contradict a region heading.
      boundaryLabels.push({ text: treatmentLabel, anchorX: phaseLineX, color: "#1f2933" });
    } else {
      boundaryLabels.push({ text: "Baseline", anchorX: margin.left + (phaseLineX - margin.left) / 2, color: "#1f2933" });
      boundaryLabels.push({ text: treatmentLabel, anchorX: phaseLineX + (margin.left + plotWidth - phaseLineX) / 2, color: "#1f2933" });
    }
  }
  let phaseLabels = [];
  const wrapLabels = responsive || phaseMarkers.some(marker => marker.behaviorEvent);
  if (wrapLabels) {
    const labels = [...boundaryLabels];
    const originalLabels = [];
    const reservedBoundary = layout.labelSpaceBoundary;
    if (reservedBoundary) {
      originalLabels.push({text:"Baseline",anchorX:margin.left+(reservedBoundary.renderX-margin.left)/2,color:"#1f2933"});
      originalLabels.push({text:reservedBoundary.label || "Treatment",anchorX:reservedBoundary.renderX+(margin.left+plotWidth-reservedBoundary.renderX)/2,color:"#1f2933"});
    }
    labelMarkers(layout.labelSpaceMarkers).forEach((marker) => {
      const anchorX = marker.renderX;
      if (marker.label && Number.isFinite(anchorX)) originalLabels.push({ text: marker.label, anchorX, color: "#7a4f00", marker: true });
    });
    labels.push(...markerLabels);
    ctx.font = "12px system-ui, sans-serif";
    phaseLabels = layoutPhaseLabels(labels, margin.left, margin.left + plotWidth, measureLabel);
    // Reserve the original label area so de-duplication cannot move observations
    // or change plot geometry, even when fewer label lanes are now drawn.
    const originalLayout = layoutPhaseLabels(originalLabels, margin.left, margin.left + plotWidth, measureLabel);
    const labelBottom = Math.max(0, ...originalLayout.map((label) => label.top + label.height));
    const extraHeight = Math.max(0, labelBottom + 12 - margin.top);
    margin.top += extraHeight;
    height += extraHeight;
    canvas.height = Math.round(height * dpr);
    ctx.scale(dpr, dpr);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
  }

  drawAxes(ctx, margin, plotWidth, plotHeight, width, height, yTop, options);
  // Draw annotation leaders first, then opaque label backgrounds, so a leader
  // from a higher lane cannot run through another label's text.
  phaseLabels.forEach((label) => {
    if (label.marker && Math.abs(label.left + label.width / 2 - label.anchorX) > 8) {
      ctx.save();
      ctx.strokeStyle = "#a6aeb5";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(label.left + label.width / 2, label.top + label.height + 2);
      ctx.lineTo(label.anchorX, margin.top - 4);
      ctx.stroke();
      ctx.restore();
    }
  });
  phaseLabels.forEach((label) => {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(label.left - 2, label.top, label.width + 4, label.height);
    ctx.font = "12px system-ui, sans-serif";
    ctx.fillStyle = label.color;
    ctx.textAlign = "left";
    label.lines.forEach((line, index) => ctx.fillText(line, label.left, label.top + 12 + index * 16));
  });

  dateTicks.forEach(({ date, index, labelX }) => {
    const x = xPositions[index];
    ctx.fillStyle = "#59656f";
    ctx.font = `${responsive ? 11 : 10}px system-ui, sans-serif`;
    ctx.textAlign = useAngledDates ? "right" : "center";
    ctx.save();
    if (responsive && useAngledDates) {
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.translate(labelX, margin.top + plotHeight + 16 + dateLabelLayout.height / 2);
      ctx.rotate(dateLabelLayout.angle);
      ctx.fillText(formatGraphDate(date), 0, 0);
    } else if (useAngledDates) {
      ctx.translate(x - 4, margin.top + plotHeight + 52);
      ctx.rotate(-Math.PI / 6);
      ctx.fillText(formatGraphDate(date), 0, 0);
    } else {
      ctx.fillText(formatGraphDate(date), labelX ?? x, margin.top + plotHeight + 30);
    }
    ctx.restore();
  });

  const interactivePoints = [];
  const datapointsToDraw = [];
  const movingAverageSeries = options.showTrendLine
    ? buildMovingAverageSeriesSet(series, {
        dates,
        phaseBoundary,
        windowSize: options.trendLineWindow || MOVING_AVERAGE_WINDOW
      })
    : [];
  movingAverageSeries.forEach((item, seriesIndex) => {
    const color = seriesStyles[seriesIndex].color;
    const sourcePoints = series[seriesIndex].points.slice().sort(compareGraphObservations);
    const points = item.points
      .slice()
      .sort(compareGraphObservations)
      .map((point, pointIndex) => {
        const dateIndex = dates.indexOf(point.x);
        const baseX = layout.pointX(sourcePoints[pointIndex]);
        return {
          x: baseX,
          y: point.y === null ? null : margin.top + plotHeight - (point.y / yTop) * plotHeight,
          value: point.y,
          dateIndex,
          phase: point.phase || derivedPointPhase(dateIndex, phaseBoundary),
          label: item.name,
          date: point.x,
          source: point
        };
      });
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    drawPhaseSegments(ctx, points.map((point) => ({ ...point, phase: "rolling" })), layout.strokeExclusionXs);
    ctx.restore();
  });
  series.forEach((item, seriesIndex) => {
    const style = seriesStyles[seriesIndex];
    const color = style.color;
    const points = item.points
      .slice()
      .sort(compareGraphObservations)
      .map((point, pointIndex) => {
        const dateIndex = dates.indexOf(point.x);
        const baseX = layout.pointX(point);
        return {
          x: baseX,
          y: point.y === null ? null : margin.top + plotHeight - (point.y / yTop) * plotHeight,
          value: point.y,
          dateIndex,
          phase: classifySeriesPointPhase(point, pointIndex, phaseBoundary, dates),
          label: item.name,
          date: point.x,
          source: point
        };
      });

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.setLineDash(style.dashPattern);
    drawPhaseSegments(ctx, points, layout.strokeExclusionXs);
    ctx.restore();

    points.forEach((point) => {
      if (point.y === null) return;
      datapointsToDraw.push({point,color});
      interactivePoints.push(point);
    });
  });

  // Exclusion bands affect strokes only. Markers overlay those gaps; unchanged
  // datapoints are drawn last and remain authoritative even near a marker.
  drawPhaseLine(ctx, margin, plotHeight, phaseBoundary, wrapLabels ? [] : boundaryLabels);
  drawPhaseMarkers(ctx, margin, plotHeight, phaseMarkers, !wrapLabels, markerLabels);
  datapointsToDraw.forEach(({point,color}) => {
    ctx.fillStyle = color;ctx.beginPath();ctx.arc(point.x,point.y,4,0,Math.PI*2);ctx.fill();
  });

  if (options.showReportValues) drawReportValues(ctx, datapointsToDraw, margin.left, margin.left + plotWidth, margin.top, margin.top + plotHeight);

  const inspectionMarkers = phaseMarkers.map(marker => ({
    ...marker, x: marker.renderX,
    top: margin.top - 24, bottom: margin.top + plotHeight
  })).filter(marker => Number.isFinite(marker.x));
  if (phaseBoundary && Number.isFinite(phaseLineX)) inspectionMarkers.push({
    ...phaseBoundary, date: phaseBoundary.configuredDate, x: phaseLineX,
    top: margin.top - 24, bottom: margin.top + plotHeight
  });
  bindCanvasInspection(canvas, interactivePoints, inspectionMarkers, options);
}

function drawReportValues(ctx, points, left, right, top, bottom) {
  // Reserve marker and label cells so dense charts keep their data points visible.
  const used = new Set();
  function cells(x, y, width, height, reserve) {
    for (let i = Math.floor((x - width / 2) / 4); i <= (x + width / 2) / 4; i++) {
      for (let j = Math.floor((y - height / 2) / 4); j <= (y + height / 2) / 4; j++) {
        const key = i * 1024 + j;
        if (reserve) used.add(key);
        else if (used.has(key)) return false;
      }
    }
    return true;
  }
  ctx.save();
  ctx.font = "600 11px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const {point} of points) cells(point.x, point.y, 8, 8, true);
  for (const {point, color} of points) {
    const label = String(point.value);
    const width = ctx.measureText(label).width + 4;
    const x = Math.max(left + width / 2, Math.min(point.x, right - width / 2));
    for (const y of [point.y - 15, point.y + 15]) {
      if (y < top + 6 || y > bottom - 6 || !cells(x, y, width, 12, false)) continue;
      cells(x, y, width, 12, true);
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#fff";
      ctx.strokeText(label, x, y);
      ctx.fillStyle = color;
      ctx.fillText(label, x, y);
      break;
    }
  }
  ctx.restore();
}

export function redrawLineChartTrend(canvas, showTrendLine) {
  const renderState = canvas?.__clinicalGraphRenderState;
  if (!renderState) return false;
  drawLineChart(canvas, renderState.series, {
    ...renderState.options,
    showTrendLine: Boolean(showTrendLine)
  });
  return true;
}

function isBaselineAnchor(point, marker) {
  return point.parentObservationKey === marker.baselineObservationKey && point.x === marker.date && graphNumericValue(point.y) !== null;
}

export function buildClinicalGraphModel(series, options = {}) {
  const allPoints = series.flatMap((item) => item.points || []);
  const dates = [...new Set(allPoints.map((point) => point.x))].sort();
  const phaseBoundary = resolveTreatmentPhaseBoundary(dates, options.treatmentPhaseLine);
  let markers = options.phaseMarkers || [];
  if (options.graphType === "behavior") {
    const { startDate, endDate } = options.eventRange || {};
    markers = markers.flatMap(marker => {
      if (!["environmental", "environmentalChange"].includes(marker?.phaseType) || marker.historicalDecision
        || marker.effectiveAt || clinicalPhaseOf(marker) || isTargetMasteryMarker(marker)) return [marker];
      if ((startDate && marker.date < startDate) || (endDate && marker.date > endDate)) return [];
      // Render-only metadata keeps events before a treatment boundary visible.
      return [{ ...marker, phaseType: "environmentalChange", behaviorEvent: true }];
    });
  }
  const phaseMarkers = normalizePhaseMarkers(markers, dates, phaseBoundary)
    .filter(marker => !marker.baselineObservationKey || allPoints.some(point => isBaselineAnchor(point, marker)));
  return {
    dates,
    showGridLines: false,
    phaseBoundary,
    phaseMarkers
  };
}

export function buildLegendItems(series) {
  const styles = buildSeriesStyles(series);
  return series.map((item, index) => ({
    label: item.name,
    color: styles[index].color
  }));
}

export function buildSeriesStyles(series = []) {
  return series.map((item, index) => ({
    key: String(index),
    color: palette[index % palette.length],
    dashPattern: linePatternForIndex(Math.floor(index / palette.length))
  }));
}

// Within a clinical date, use recorded ordering when both observations have it.
// Date-only legacy observations retain their existing stable input order.
function compareGraphObservations(a, b) {
  return a.x.localeCompare(b.x) || (a.recordedAt && b.recordedAt ? a.recordedAt.localeCompare(b.recordedAt) : 0);
}

// Only clinician-authored phase records classify observations. Legacy treatment
// boundaries retain their historical pre-boundary baseline semantics. New timed
// records never classify older observations with unknown same-day timing.
export function clinicalPhaseOf(record) {
  if (!record || record.hidden || record.deleted || ["mastered", "targetMastered", "objective", "objectiveChange"].includes(record.phaseType)) return null;
  if (["treatment", "baselineToTreatment", "userTreatmentOverride"].includes(record.phaseType)) return "intervention";
  const value = String(record.clinicalPhase || record.label || record.phaseType || "").trim().toLowerCase();
  return value === "treatment" ? "intervention" : ["baseline", "intervention", "maintenance", "generalization"].includes(value) ? value : null;
}

export function programPhaseAt(records = [], point = {}) {
  // A caregiver first-point decision links one saved observation, never an entire date.
  const events = records.filter(record => clinicalPhaseOf(record) && record.date
    && (!record.parentGoalName || !point.goalName || record.parentGoalName === point.goalName)
    && (!record.baselineObservationKey || (record.date === point.x && record.baselineObservationKey === point.parentObservationKey)))
    .slice().sort((a,b) => a.date.localeCompare(b.date) || String(a.effectiveAt || "").localeCompare(String(b.effectiveAt || "")));
  const linked = point.phaseRecordId && events.find(record => record.id === point.phaseRecordId);
  if (linked) return clinicalPhaseOf(linked);
  const eligible = events.filter(record => record.date < point.x || (record.date === point.x
    && (!record.effectiveAt || (point.recordedAt && record.effectiveAt <= point.recordedAt))));
  const event = eligible.at(-1);
  if (event) return clinicalPhaseOf(event);
  // Preserve existing date-only Treatment line behavior; no fabricated transition.
  if (events.some(record => !record.effectiveAt && clinicalPhaseOf(record) === "intervention"
    && (!record.historicalDecision || record.baselineBefore === true))) return "baseline";
  return null;
}

// A dated treatment line alone never classifies earlier behavior observations.
export function behaviorPhaseRecords(config = {}, end = "9999-12-31") {
  const records = [...(config.phaseMarkers || [])];
  if (config.treatmentPhaseLine) records.push({ ...config.treatmentPhaseLine, phaseType: "treatment" });
  return records.filter(record => record.date && record.date <= end && clinicalPhaseOf(record)
    && ![record.source, record.sourceType].some(source => ["auto", "autoTreatment"].includes(source)));
}

export function behaviorPhaseAt(records, point) {
  const documented = documentedBehaviorPhase(point);
  if (documented || !records.length) return documented;
  const applicable = records.filter(record => record.date <= point.x || record.id && record.id === point.phaseRecordId);
  const phase = programPhaseAt(applicable, point);
  if (phase) return phase;
  return records.some(record => record.date > point.x && record.historicalDecision === true
    && record.baselineBefore === true && clinicalPhaseOf(record) === "intervention") ? "baseline" : null;
}

export function deriveProgramPhases(series, options = {}) {
  if (options.graphType === "behavior") {
    const shared = behaviorPhaseRecords(options, options.behaviorPhaseEnd);
    return series.map(item => {
      const records = options.behaviorPhases?.get(item.meta?.behaviorId) ?? shared;
      return { ...item, points: (item.points || []).map(point => ({
        ...point, effectiveProgramPhase: behaviorPhaseAt(records, point)
      })) };
    });
  }
  const records = [...(options.phaseMarkers || []), ...(options.treatmentPhaseLine ? [{...options.treatmentPhaseLine,phaseType:"treatment"}] : [])];
  return series.map(item => ({...item, points: (item.points || []).map(point => ({
    ...point, effectiveProgramPhase: programPhaseAt(records, point)
  }))}));
}

export function buildGraphAnalysis(series, options = {}) {
  const graphType = options.graphType === "behavior" ? "behavior" : "skill";
  series = deriveProgramPhases(series, options);
  const model = buildClinicalGraphModel(series, options);
  const movingAverageSeries = buildMovingAverageSeriesSet(series, {
    dates: model.dates,
    phaseBoundary: model.phaseBoundary,
    windowSize: options.trendLineWindow || MOVING_AVERAGE_WINDOW
  });
  const analyses = series.map((item, index) => analyzeSingleSeries(item, {
    graphType,
    hasExplicitPhase: [...(options.phaseMarkers || []), ...(options.treatmentPhaseLine ? [{...options.treatmentPhaseLine,phaseType:"treatment"}] : [])].some(record => clinicalPhaseOf(record)),
    hasTreatmentPhase: Boolean(model.phaseBoundary) || (options.phaseMarkers || []).some(record => clinicalPhaseOf(record) === "intervention"),
    dates: model.dates,
    phaseBoundary: model.phaseBoundary,
    phaseMarkers: model.phaseMarkers,
    movingAveragePoints: movingAverageSeries[index]?.points || []
  }));
  return {
    graphType,
    phaseBoundary: model.phaseBoundary,
    dates: model.dates,
    rangeLabel: options.rangeLabel || "selected date range",
    trendLineEligible: analyses.some((entry) => entry.trendLineEligible),
    trendLineMessage: "",
    analyses
  };
}

export function buildMovingAverageSeriesSet(series, options = {}) {
  const dates = options.dates || [...new Set(series.flatMap((item) => (item.points || []).map((point) => point.x)))].sort();
  const phaseBoundary = options.phaseBoundary || null;
  const windowSize = options.windowSize || MOVING_AVERAGE_WINDOW;
  return (series || []).map((item) => ({
    name: item.name,
    points: buildMovingAveragePoints(item.points || [], { dates, phaseBoundary, windowSize }),
    meta: item.meta || {}
  }));
}

export function filterSeriesPointsByDateRange(series, range = {}, options = {}) {
  const includeSeriesIds = new Set(options.includeSeriesIds || []);
  return (series || [])
    .filter((item) => {
      if (!includeSeriesIds.size) return true;
      const id = item.meta?.behaviorId || item.meta?.targetId || item.meta?.goalName || item.name;
      return includeSeriesIds.has(id);
    })
    .map((item) => ({
      ...item,
      points: (item.points || []).filter((point) => (
        (!range.startDate || point.x >= range.startDate)
        && (!range.endDate || point.x <= range.endDate)
      ))
    }))
    .filter((item) => (item.points || []).length);
}

// Label selection only: observation positions and the clinical model are untouched.
export function layoutDateTicks(dates, positions, measureText, left, right) {
  const horizontal = buildPixelDateTicks(dates, positions, measureText, left, right);
  if (horizontal.length === dates.length) return { ticks: horizontal, angle: 0, height: 14 };
  const angle = -Math.PI / 6;
  const angled = buildPixelDateTicks(dates, positions, measureText, left, right, angle);
  if (angled.length < horizontal.length) return { ticks: horizontal, angle: 0, height: 14 };
  return { ticks: angled, angle, height: Math.max(14, ...angled.map(tick => tick.labelHeight)) };
}

export function buildPixelDateTicks(dates, positions, measureText, left, right, angle = 0) {
  const accepted = [];
  const gap = angle ? 4 : 10;
  const priority = dates.length > 1 ? [0, dates.length - 1, ...dates.map((_, i) => i).slice(1, -1)] : dates.map((_, i) => i);
  priority.forEach((index) => {
    const textWidth = measureText(formatGraphDate(dates[index]));
    // Conservative rotated bounds for centered 11px date text, including descenders.
    const labelWidth = textWidth * Math.cos(angle) + 14 * Math.abs(Math.sin(angle));
    const labelHeight = textWidth * Math.abs(Math.sin(angle)) + 14 * Math.cos(angle);
    const labelX = Math.max(left + labelWidth / 2, Math.min(right - labelWidth / 2, positions[index]));
    const start = labelX - labelWidth / 2;
    const end = labelX + labelWidth / 2;
    if (labelWidth > right - left || accepted.some((tick) => start < tick.labelX + tick.labelWidth / 2 + gap && end > tick.labelX - tick.labelWidth / 2 - gap)) return;
    accepted.push({ date: dates[index], index, labelX, labelWidth, labelHeight });
  });
  return accepted.sort((a, b) => a.index - b.index);
}

export function layoutPhaseLabels(labels, left, right, measureText) {
  const maxWidth = Math.max(1, Math.min(180, right - left));
  const rows = [];
  const result = labels.map((label) => {
    const lines = [];
    let line = "";
    // Character fallback also accommodates long unbroken labels on narrow plots.
    for (const word of String(label.text).split(/\s+/)) {
      if (line && measureText(`${line} ${word}`) <= maxWidth) { line += ` ${word}`; continue; }
      if (line) lines.push(line);
      line = "";
      for (const character of word) {
        if (line && measureText(line + character) > maxWidth) { lines.push(line); line = ""; }
        line += character;
      }
    }
    if (line) lines.push(line);
    const width = Math.max(0, ...lines.map(measureText));
    const start = Math.max(left, Math.min(right - width, label.anchorX - width / 2));
    let rowIndex = rows.findIndex((row) => row.items.every((item) => start >= item.left + item.width + 10 || start + width + 10 <= item.left));
    if (rowIndex < 0) { rowIndex = rows.length; rows.push({ items: [], height: 0 }); }
    const item = { ...label, lines, left: start, width, height: lines.length * 16, rowIndex };
    rows[rowIndex].items.push(item);
    rows[rowIndex].height = Math.max(rows[rowIndex].height, item.height);
    return item;
  });
  return result.map((item) => ({ ...item, top: 8 + rows.slice(0, item.rowIndex).reduce((sum, row) => sum + row.height + 6, 0) }));
}

export function buildDateTicks(series, options = {}) {
  const dates = options.dates || [...new Set((series || []).flatMap((item) => (item.points || []).map((point) => point.x)))].sort();
  if (options.showAllDateLabels) return dates.map((date, index) => ({ date, index }));
  const availableWidth = Math.max(0, Number(options.availableWidth) || 720);
  const desiredVisibleLabels = Math.max(2, Math.floor(availableWidth / DATE_LABEL_MIN_SPACING));
  if (dates.length <= desiredVisibleLabels) return dates.map((date, index) => ({ date, index }));

  const interval = Math.max(1, Math.ceil((dates.length - 1) / (desiredVisibleLabels - 1)));
  const tickIndexes = new Set([0, dates.length - 1]);

  for (let index = 0; index < dates.length - 1; index += interval) {
    tickIndexes.add(index);
  }

  (options.phaseDates || []).forEach((date) => {
    const index = dates.indexOf(date);
    if (index >= 0) tickIndexes.add(index);
  });

  return [...tickIndexes]
    .sort((a, b) => a - b)
    .map((index) => ({ date: dates[index], index }));
}

export function shouldShowPointMarkers(series, options = {}) {
  return true;
}

export function buildMovingAveragePoints(points, options = {}) {
  const dates = options.dates || [...new Set((points || []).map((point) => point.x))].sort();
  const phaseBoundary = options.phaseBoundary || null;
  const windowSize = options.windowSize || MOVING_AVERAGE_WINDOW;
  const normalized = (points || [])
    .slice()
    .sort(compareGraphObservations)
    .map((point, pointIndex) => {
      const dateIndex = dates.indexOf(point.x);
      return {
        ...point,
        y: graphNumericValue(point.y),
        dateIndex,
        phase: classifySeriesPointPhase(point, pointIndex, phaseBoundary, dates)
      };
    });
  return normalized.map((point, index) => {
      const windowStart = Math.max(0, index + 1 - windowSize);
      const windowPoints = normalized.slice(windowStart, index + 1);
      const average = point.y === null ? null : mean(windowPoints.map((entry) => entry.y));
      return {
        x: point.x,
        y: roundMetric(average, 1),
        phase: point.phase
      };
    });
}

function analyzeSingleSeries(series, options) {
  const graphType = options.graphType;
  const baselinePoints = [];
  const treatmentPoints = [];
  const normalized = (series.points || [])
    .slice()
    .sort(compareGraphObservations)
    .map((point, pointIndex) => {
      const dateIndex = options.dates.indexOf(point.x);
      const phase = classifySeriesPointPhase(point, pointIndex, options.phaseBoundary, options.dates);
      const y = graphNumericValue(point.y);
      if (y === null) return null;
      const normalizedPoint = { ...point, y, dateIndex, phase };
      if (phase === "baseline") baselinePoints.push(normalizedPoint);
      else if (phase === "intervention") treatmentPoints.push(normalizedPoint);
      return normalizedPoint;
    }).filter((point) => point !== null);
  const baselineValues = baselinePoints.map((point) => point.y);
  const treatmentValues = treatmentPoints.map((point) => point.y);
  const evaluationValues = treatmentValues;
  const baselineAverage = baselineValues.length ? mean(baselineValues) : null;
  const treatmentAverage = treatmentValues.length ? mean(treatmentValues) : null;
  const baselineCurrent = baselineValues.length ? baselineValues[baselineValues.length - 1] : null;
  const treatmentCurrent = treatmentValues.length ? treatmentValues[treatmentValues.length - 1] : null;
  const phaseUnclassified = normalized.length > 0 && !treatmentValues.length && !options.hasExplicitPhase
    && (graphType !== "behavior" || !baselineValues.length);
  const classificationMessage = phaseUnclassified ? "Treatment phase not established for historical data." : "";
  const treatmentPending = !options.hasTreatmentPhase && !treatmentValues.length;
  const trend = classifyTrend(treatmentValues, graphType);
  const variability = treatmentValues.length < 3 ? "Unavailable" : classifyVariability(evaluationValues);
  const recentTrend = classifyTrend(treatmentValues.slice(-5), graphType);
  const recentPerformance = treatmentPending ? trend.direction : recentTrend.direction === "Increasing" ? (graphType === "behavior" ? "Recent increase" : "Recent improvement")
    : recentTrend.direction === "Decreasing" ? (graphType === "behavior" ? "Recent decrease" : "Recent decline")
    : recentTrend.direction === "Stable" ? "Recent stability / plateau" : recentTrend.direction;
  const stability = treatmentValues.length < 3 ? (treatmentValues.length ? "Insufficient data" : "Unavailable") : classifyStability(evaluationValues);
  const difference = baselineAverage !== null && treatmentAverage !== null
    ? graphType === "behavior"
      ? baselineAverage - treatmentAverage
      : treatmentAverage - baselineAverage
    : null;
  const changeFromBaseline = baselineAverage !== null && treatmentAverage !== null
    ? treatmentAverage - baselineAverage
    : null;
  const relativePercentChange = percentChangeMetric(baselineAverage, treatmentAverage);
  const percentChange = graphType === "skill" ? relativePercentChange : null;
  const sessionsToMastery = graphType === "skill"
    ? calculateSessionsToMastery(series, treatmentPoints, options.phaseMarkers)
    : null;
  const masteryStatus = graphType === "skill"
    ? skillMasteryStatus(series, sessionsToMastery)
    : null;
  const magnitudeOfImprovement = graphType === "skill"
    ? magnitudeImprovement(baselineAverage, treatmentAverage, treatmentCurrent)
    : null;
  const percentReduction = graphType === "behavior"
    ? percentReductionMetric(baselineAverage, treatmentAverage, treatmentCurrent)
    : null;
  const overlap = baselineValues.length && treatmentValues.length
    ? overlapMetric(graphType, baselineValues, treatmentValues)
    : null;
  const immediacy = graphType === "behavior"
    ? immediacyMetric(baselineValues, treatmentValues)
    : null;
  const interpretation = buildInterpretation({
    graphType,
    label: series.name,
    percentage: graphType === "skill" && !normalized.some(point => point.dataCollectionType === "frequency"),
    classificationMessage,
    baselineValues,
    treatmentValues,
    baselineAverage,
    treatmentAverage,
    trend,
    variability,
    stability,
    magnitudeOfImprovement,
    difference,
    percentChange,
    changeFromBaseline,
    relativePercentChange,
    percentReduction,
    overlap,
    immediacy,
    masteryStatus,
    sessionsToMastery
  });
  return {
    label: series.name,
    graphType,
    baselineAverage: roundMetric(baselineAverage),
    baselineLevel: roundMetric(baselineAverage),
    treatmentAverage: roundMetric(treatmentAverage),
    treatmentLevel: roundMetric(treatmentAverage),
    currentLevel: roundMetric(graphType === "behavior" || treatmentValues.length < 3 ? treatmentCurrent : normalized.at(-1)?.y),
    treatmentObservationCount: treatmentValues.length,
    phaseUnclassified,
    classificationMessage,
    recentPerformance,
    trendDirection: trend.direction,
    trendDisplay: trend.direction,
    trendConfidence: treatmentValues.length < 3 ? "" : trend.confidence,
    variability,
    stability,
    magnitudeOfImprovement,
    difference: roundMetric(difference),
    percentChange,
    changeFromBaseline: roundMetric(changeFromBaseline),
    relativePercentChange,
    sessionsToMastery,
    masteryStatus,
    percentReduction,
    overlap,
    immediacy,
    interpretation,
    baselineAvailable: baselineValues.length > 0,
    treatmentAvailable: treatmentValues.length > 0,
    trendLineEligible: normalized.length > 0,
    movingAveragePoints: options.movingAveragePoints || []
  };
}

export function resolveTreatmentPhaseBoundary(dates, treatmentPhaseLine = null) {
  if (!Array.isArray(dates) || !dates.length) return null;
  if (treatmentPhaseLine?.hidden || treatmentPhaseLine?.deleted) return null;
  if (treatmentPhaseLine?.date) {
    const foundIndex = dates.findIndex((date) => date >= treatmentPhaseLine.date);
    const rightIndex = foundIndex < 0 ? dates.length : foundIndex;
    return {
      date: dates[rightIndex] || treatmentPhaseLine.date,
      configuredDate: treatmentPhaseLine.date,
      label: treatmentPhaseLine.label || "Treatment",
      leftIndex: rightIndex - 1,
      rightIndex,
      lineStyle: treatmentPhaseLine.lineStyle === "dashed" ? "dashed" : "solid",
      note: treatmentPhaseLine.note || "",
      phaseType: "baselineToTreatment",
      sourceType: treatmentPhaseLine.sourceType || treatmentPhaseLine.phaseType || "userTreatmentOverride"
    };
  }
  return null;
}

export function normalizePhaseMarkers(markers = [], dates = [], phaseBoundary = null) {
  if (!Array.isArray(markers) || !markers.length) return [];
  const treatmentStartDate = phaseBoundary ? phaseBoundary.configuredDate || dates[phaseBoundary.rightIndex] : null;
  return markers
    .map((marker) => normalizePhaseMarker(marker))
    .filter(Boolean)
    .filter((marker) => {
      if (!marker.date || marker.hidden || marker.deleted || marker.initial) return false;
      if (marker.baselineObservationKey) return true;
      if (["baseline", "treatment", "intervention", "maintenance", "generalization"].includes(String(marker.label || marker.phaseType).toLowerCase())) return true;
      if (!phaseBoundary) {
        return true;
      }
      if (marker.phaseType === "baselineConditionChange" || marker.phaseType === "environmentalChange") return true;
      if (!treatmentStartDate) return false;
      return marker.date >= treatmentStartDate;
    })
    .sort((a, b) => a.date.localeCompare(b.date) || phaseMarkerOrder(a) - phaseMarkerOrder(b));
}

function normalizePhaseMarker(marker = {}) {
  if (!marker || !marker.date) return null;
  const phaseType = marker.phaseType || inferPhaseType(marker);
  const lineStyle = marker.lineStyle || (phaseType === "baselineToTreatment" ? "solid" : "dashed");
  return {
    ...marker,
    label: Object.prototype.hasOwnProperty.call(marker, "label")
      ? String(marker.label ?? "").trim()
      : "Marker",
    phaseType,
    lineStyle,
    dashed: lineStyle !== "solid",
    position: marker.position || "after-date"
  };
}

function inferPhaseType(marker = {}) {
  if (marker.label === "Treatment") return "baselineToTreatment";
  if (marker.label === "Target mastered") return "objectiveChange";
  if (marker.phaseType === "environmentalChange") return "environmentalChange";
  return "objectiveChange";
}

function phaseMarkerOrder(marker) {
  const order = {
    baselineConditionChange: 0,
    environmentalChange: 1,
    objectiveChange: 2,
    targetMastered: 3
  };
  return order[marker.phaseType] ?? 1;
}

export function derivedPointPhase(dateIndex, phaseBoundary = null) {
  if (!phaseBoundary) return null;
  return dateIndex <= phaseBoundary.leftIndex ? "baseline" : "intervention";
}

export function classifySeriesPointPhase(point, pointIndex, phaseBoundary = null, dates = []) {
  if (Object.hasOwn(point || {}, "effectiveProgramPhase")) return point.effectiveProgramPhase;
  const hasExplicitBoundary = Boolean(phaseBoundary);
  if (hasExplicitBoundary) {
    const pointDate = point?.x || dates[pointIndex];
    const treatmentDate = phaseBoundary.configuredDate || phaseBoundary.date || dates[phaseBoundary.rightIndex];
    return pointDate && treatmentDate && pointDate >= treatmentDate ? "intervention" : "baseline";
  }
  return null;
}

function drawAxes(ctx, margin, plotWidth, plotHeight, width, height, yTop, options) {
  const tickValues = options.maxY === 100
    ? [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]
    : axisTicks(yTop, options.yStep, options.graphType === "behavior");
  ctx.strokeStyle = "#d6dde3";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(margin.left, margin.top);
  ctx.lineTo(margin.left, margin.top + plotHeight);
  ctx.lineTo(width - margin.right, margin.top + plotHeight);
  ctx.stroke();

  ctx.fillStyle = "#59656f";
  ctx.font = "12px system-ui, sans-serif";
  ctx.textAlign = "right";
  tickValues.forEach((value) => {
    const y = margin.top + plotHeight - (value / yTop) * plotHeight;
    ctx.fillText(String(value), margin.left - 10, y + 4);
  });

  if (options.yLabel) {
    ctx.save();
    ctx.translate(12, height / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = "center";
    ctx.fillText(options.yLabel, 0, 0);
    ctx.restore();
  }
}

function drawPhaseLine(ctx, margin, plotHeight, phaseBoundary, labels) {
  if (!phaseBoundary) return null;

  const lineX = phaseBoundary.renderX;
  if (!Number.isFinite(lineX)) return null;

  ctx.save();
  ctx.strokeStyle = "#1f2933";
  ctx.lineWidth = 2;
  if (phaseBoundary.lineStyle === "dashed") ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.moveTo(lineX, margin.top - 2);
  ctx.lineTo(lineX, margin.top + plotHeight);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = "#1f2933";
  ctx.font = "12px system-ui, sans-serif";
  ctx.textAlign = "center";
  for (const label of labels) ctx.fillText(label.text, label.anchorX, margin.top - 14);
  ctx.restore();

  return lineX;
}

// Label-only clusters: never filter or mutate the resolved marker/event list.
export function buildMarkerLabels(markers, measureText) {
  const visible = markers.filter(marker => marker.label && Number.isFinite(marker.renderX));
  const mastery = marker => isTargetMasteryMarker(marker) && marker.label.trim().toLowerCase() === "target mastered";
  const label = (text, anchorX) => ({text, anchorX, color:"#7a4f00", marker:true});
  const labels = visible.filter(marker => !mastery(marker))
    .map(marker => marker.objectiveMilestone
      ? { ...label(marker.label, marker.renderX), color: "#6540a4" }
      : label(marker.baselineObservationKey ? "Treatment" : marker.label, marker.renderX));
  const sorted = visible.filter(mastery).slice().sort((a,b) => a.renderX-b.renderX);
  const threshold = measureText("Target mastered") + 12;
  let first, last;
  for (const marker of sorted) {
    if (last !== undefined && marker.renderX-last > threshold) {
      labels.push(label("Target mastered", (first+last)/2));
      first = undefined;
    }
    if (first === undefined) first = marker.renderX;
    last = marker.renderX;
  }
  if (first !== undefined) labels.push(label("Target mastered", (first+last)/2));
  return labels;
}

function drawPhaseMarkers(ctx, margin, plotHeight, markers, showLabels = true, labels = []) {
  markers.forEach((marker) => {
    const lineX = marker.renderX;
    if (!Number.isFinite(lineX)) return;

    ctx.save();
    ctx.strokeStyle = marker.objectiveMilestone ? "#6540a4" : "#7a4f00";
    ctx.lineWidth = 2;
    if (marker.lineStyle === "dashed") ctx.setLineDash(marker.objectiveMilestone ? [4, 3] : [6, 6]);
    ctx.beginPath();
    ctx.moveTo(lineX, margin.top - 2);
    ctx.lineTo(lineX, margin.top + plotHeight);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = "#7a4f00";
    ctx.font = "12px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.restore();
  });
  if (showLabels) {
    ctx.save();
    ctx.fillStyle = "#7a4f00";
    ctx.font = "12px system-ui, sans-serif";
    ctx.textAlign = "center";
    labels.forEach(label => ctx.fillText(label.text, label.anchorX, margin.top - 30));
    ctx.restore();
  }
}

// Clip only strokes, never observation or event anchors. Interpolation preserves
// the original slope. Overlapping gap ranges merge naturally in parameter space.
export function buildStrokeSegments(points, breakXs = [], halfGap = 5) {
  const segments = [];
  let previous = null;
  for (const point of points) {
    if (point.y === null) continue;
    if (previous && previous.phase === point.phase) {
      const start = previous, dx = point.x-start.x, dy = point.y-start.y;
      const cuts = breakXs.filter(x => Number.isFinite(x) && x+halfGap >= Math.min(start.x,point.x) && x-halfGap <= Math.max(start.x,point.x));
      const gaps = dx === 0 ? (cuts.length ? [[0,1]] : []) : cuts.map(x => {
        const t = (x-start.x)/dx, radius = halfGap/Math.abs(dx);
        return [Math.max(0,t-radius),Math.min(1,t+radius)];
      }).sort((a,b)=>a[0]-b[0]);
      const at = t => ({x:start.x+dx*t,y:start.y+dy*t});
      let cursor = 0;
      for (const [from,to] of gaps) {
        if (from > cursor) segments.push([at(cursor),at(from)]);
        cursor = Math.max(cursor,to);
      }
      if (cursor < 1) segments.push([at(cursor),at(1)]);
    }
    previous = point;
  }
  return segments;
}

function drawPhaseSegments(ctx, points, breakXs = []) {
  // Reserve five clear CSS pixels on either side, plus half the stroke width
  // so diagonal stroke edges cannot bleed into the exclusion band.
  ctx.lineCap = "butt";
  for (const [start,end] of buildStrokeSegments(points,breakXs,5+ctx.lineWidth/2)) {
    ctx.beginPath();ctx.moveTo(start.x,start.y);ctx.lineTo(end.x,end.y);ctx.stroke();
  }
}

function isTargetMasteryMarker(marker) {
  return ["targetMastered","mastered"].includes(marker.phaseType)
    || String(marker.label || "").trim().toLowerCase() === "target mastered";
}

// Resolve only rendering metadata. Explicit IDs win; legacy names must identify
// one series. Unassociated single-series annotations belong to that series.
// Ambiguous multi-target annotations are not attached to an unrelated target.
function masteryObservations(series, marker) {
  const ids = new Set(marker.targetId ? [marker.targetId] : (marker.targetIds || []).filter(Boolean));
  if (ids.size) return series.flatMap(item => (item.points || []).filter(point =>
    ids.has(point.targetId || item.meta?.targetId)));
  const name = marker.targetName || marker.detail;
  if (name) {
    const matches = series.filter(item => item.name === name || item.meta?.targetName === name);
    if (matches.length === 1) return matches[0].points || [];
    return [];
  }
  return series.length === 1 ? series[0].points || [] : [];
}

// Phase transitions retain timestamp ordering. Mastery instead annotates the
// outcome after its target's observations on the clinical mastery date.
function observationSideOfEvent(point, marker) {
  if (point.x !== marker.date) return point.x < marker.date ? -1 : 1;
  if (isTargetMasteryMarker(marker)) return -1;
  // Historical placement must agree with the authoritative phase resolution,
  // including explicit phase-record links on date-only observations.
  if (marker.historicalDecision && marker.baselineBefore === true && clinicalPhaseOf(marker) === "intervention") {
    if (point.effectiveProgramPhase === "baseline") return -1;
    if (point.effectiveProgramPhase === "intervention") return 1;
  }
  // Explicit one-date historical transition: the whole historical date precedes
  // Treatment. Later observations linked to this phase remain on its right.
  if (marker.historicalDecision && marker.baselineBefore === true && marker.effectiveAt
    && marker.position === "after-date" && clinicalPhaseOf(marker) === "intervention") {
    return point.phaseRecordId === marker.id ? 1 : -1;
  }
  const eventTime = marker.effectiveAt || marker.timestamp;
  if (eventTime && point.recordedAt) {
    const difference = Date.parse(point.recordedAt) - Date.parse(eventTime);
    if (Number.isFinite(difference) && difference !== 0) return difference < 0 ? -1 : 1;
    if (point.phaseRecordId && clinicalPhaseOf(marker)) {
      if (point.phaseRecordId === marker.id) return 1;
      if (point.effectiveProgramPhase === "baseline" && clinicalPhaseOf(marker) === "intervention") return -1;
    }
    // At identical timestamps, annotations follow the associated observation.
    if (!clinicalPhaseOf(marker)) return -1;
  }
  if (clinicalPhaseOf(marker)) return 1;
  if (marker.position === "after-date") return -1;
  return clinicalPhaseOf(marker) ? 1 : -1;
}

// Dates define the primary slots. Intraday positions depend only on observation
// metadata, never on annotations or inferred phases. Unknown times stay centered.
export function buildObservationEventPositions(series, markers = []) {
  const observations = series.flatMap(item => item.points || []).slice().sort(compareGraphObservations);
  const dates = [...new Set(observations.map(point => point.x))].sort();
  const coordinates = new Map();
  const intradayOffsets = new Map();
  dates.forEach((date,index) => {
    const sameDate = observations.filter(point => point.x === date);
    const timeKey = point => point.recordedAt ? `${point.recordedAt}|${point.phaseRecordId || ""}` : null;
    const times = [...new Set(sameDate.map(timeKey).filter(Boolean))];
    sameDate.forEach(point => {
      const key = timeKey(point);
      const offset = key && times.length > 1 ? 2*times.indexOf(key)/(times.length-1)-1 : 0;
      coordinates.set(point,index);
      intradayOffsets.set(point,offset);
    });
  });
  return {observations,dates,observationPosition:point => coordinates.get(point),
    intradayOffset:point => intradayOffsets.get(point),events:markers.map(marker => ({...marker}))};
}

const midpoint = (left, right) => (left + right) / 2;

export function buildClinicalGraphLayout(series, model, left, width, spacing = "sequence") {
  const {dates, phaseBoundary, phaseMarkers} = model;
  const boundaryMarker = phaseBoundary ? {...phaseBoundary,date:phaseBoundary.configuredDate,position:"date"} : null;
  const ordered = buildObservationEventPositions(series, [...phaseMarkers,...(boundaryMarker ? [boundaryMarker] : [])]);
  // Freeze the data axis before consulting any event. Missing-value entries keep
  // their existing date slots and do not become plotted observations.
  const {dateXPositions} = buildChartLayout(dates,left,width,null,[],spacing);
  const positions = new Map(ordered.observations.map(point => {
    const index = dates.indexOf(point.x), center = dateXPositions[index];
    const gap = Math.min(center-(dateXPositions[index-1] ?? left),(dateXPositions[index+1] ?? left+width)-center);
    const halfWidth = Math.min(12,gap/3);
    return [point,center + halfWidth*ordered.intradayOffset(point)];
  }));
  const pointX = point => positions.get(point);
  const anchors = [...new Set(ordered.observations.map(pointX))].sort((a,b)=>a-b);
  const edgeSpace = Math.min(28,width*0.08);
  const edges = anchors.length ? [Math.max(left,anchors[0]-edgeSpace),...anchors,Math.min(left+width,anchors.at(-1)+edgeSpace)] : [];
  const intervals = edges.slice(1).map((right,index)=>({index,left:edges[index],right})).filter(interval=>interval.right>interval.left);
  const plotted = ordered.observations.filter(point => graphNumericValue(point.y) !== null);
  const assigned = ordered.events.map((marker,sourceIndex) => {
    if (marker.behaviorEvent && spacing === "calendar" && dates.length) {
      // Keep the observation axis and clinical boundary positions fixed. Events
      // outside the sampled dates use the chart's available edge space.
      const first = dateXPositions[0], last = dateXPositions.at(-1);
      const fraction = (dateSortValue(marker.date) - dateSortValue(dates[0]))
        / Math.max(1, dateSortValue(dates.at(-1)) - dateSortValue(dates[0]));
      const renderX = marker.date < dates[0] ? first - edgeSpace / 2
        : marker.date > dates.at(-1) ? last + edgeSpace / 2 : first + fraction * (last - first);
      return { ...marker, sourceIndex, renderX, breaksLine: false };
    }
    if (marker.baselineObservationKey) {
      const anchor = plotted.find(point => isBaselineAnchor(point, marker));
      if (!anchor) return null;
      const start = pointX(anchor);
      const next = Math.min(...plotted.map(pointX).filter(x => x > start));
      // Coincident dots share one X. With no later dot, use the existing trailing interval.
      const end = Number.isFinite(next) ? next : intervals.find(interval => interval.left === start)?.right;
      if (end === undefined) return null;
      return {...marker, sourceIndex, renderX:midpoint(start, end), breaksLine:true};
    }
    const mastery = isTargetMasteryMarker(marker);
    const observations = mastery
      ? masteryObservations(series,marker).filter(point => graphNumericValue(point.y) !== null)
      : ordered.observations;
    if (!observations.length) return null;
    let previous = Math.max(...observations.filter(point=>observationSideOfEvent(point,marker)<0).map(pointX));
    let next = Math.min(...observations.filter(point=>observationSideOfEvent(point,marker)>0).map(pointX));
    const clamp = mastery && (observations.length===1 || observations.every(point=>marker.date<point.x));
    if (clamp) {
      previous = Math.min(...observations.map(pointX));
      next = Math.min(...observations.map(pointX).filter(x=>x>previous));
    }
    const candidates = intervals.map(interval=>({...interval,left:Math.max(interval.left,previous),right:Math.min(interval.right,next)})).filter(interval=>interval.right>interval.left);
    if (!candidates.length) return null;
    // Semantic bounds first; global open intervals prevent collisions with any
    // target's data. Edge/clamped events use the nearest available interval.
    const preferred = Number.isFinite(previous) && Number.isFinite(next) && !clamp ? midpoint(previous, next) : null;
    const interval = preferred !== null
      ? candidates.reduce((best,item)=>Math.abs((item.left+item.right)/2-preferred)<Math.abs((best.left+best.right)/2-preferred)?item:best)
      : Number.isFinite(previous) ? candidates[0] : candidates.at(-1);
    return {...marker,sourceIndex,intervalIndex:interval.index,regionLeft:interval.left,regionRight:interval.right,nearLeft:clamp || !Number.isFinite(next),nearRight:!Number.isFinite(previous),breaksLine:!mastery};
  }).filter(Boolean);
  const eventKey = event => [event.date,event.effectiveAt || event.timestamp || "",event.id || "",event.label || "",event.targetId || (event.targetIds || []).join(",")].join("|");
  const baselineX = assigned.find(event => event.baselineObservationKey)?.renderX;
  const resolved = assigned.map(event=>{
    if (event.baselineObservationKey || (event.behaviorEvent && spacing === "calendar")) return event;
    const interval = intervals.find(item=>item.index===event.intervalIndex);
    const peers = assigned.filter(item=>item.intervalIndex===event.intervalIndex && item.regionLeft===event.regionLeft && item.regionRight===event.regionRight).sort((a,b)=>eventKey(a).localeCompare(eventKey(b)) || a.sourceIndex-b.sourceIndex);
    let regionLeft = Math.max(interval.left,...peers.map(item=>item.regionLeft));
    let regionRight = Math.min(interval.right,...peers.map(item=>item.regionRight));
    if (peers.some(item=>item.nearLeft)) regionRight = Math.min(regionRight,regionLeft+edgeSpace);
    else if (peers.some(item=>item.nearRight)) regionLeft = Math.max(regionLeft,regionRight-edgeSpace);
    // Leave the midpoint for Baseline when Treatment or another marker shares the gap.
    if (regionLeft < baselineX && baselineX < regionRight) regionLeft = baselineX;
    return {...event,renderX:regionLeft+(regionRight-regionLeft)*(peers.indexOf(event)+1)/(peers.length+1)};
  });
  // Visibility only: retain phase records for classification/analysis and resolve
  // all peers first so hiding an old Treatment line cannot move other markers.
  const visible = resolved.filter(event => !(clinicalPhaseOf(event) === "intervention" && plotted.length
    && plotted.every(point => event.date < point.x || (event.date === point.x && event.effectiveAt && point.recordedAt
      && Date.parse(event.effectiveAt) < Date.parse(point.recordedAt) && observationSideOfEvent(point,event) > 0))));
  // Keep the clinical line visible when a calendar event lands on its pixel.
  for (const event of visible) {
    if (event.objectiveMilestone && visible.some(other => !other.objectiveMilestone && Math.abs(other.renderX - event.renderX) < 3)) {
      event.renderX -= 5;
    } else if (event.behaviorEvent && visible.some(other => !other.behaviorEvent && Math.abs(other.renderX - event.renderX) < 3)) {
      event.renderX += 5;
    }
  }
  const labelSpaceBoundary = boundaryMarker ? resolved.find(event=>event.sourceIndex===phaseMarkers.length) : null;
  const labelSpaceMarkers = resolved.filter(event=>!boundaryMarker || event.sourceIndex!==phaseMarkers.length);
  const renderedBoundary = boundaryMarker ? visible.find(event=>event.sourceIndex===phaseMarkers.length) : null;
  const renderedMarkers = visible.filter(event=>!boundaryMarker || event.sourceIndex!==phaseMarkers.length);
  return {dateXPositions,pointX,observationAnchors:ordered.observations.map(point=>({point,x:pointX(point)})),intervals,
    labelSpaceMarkers,labelSpaceBoundary,
    events:visible,labelAnchors:visible.map(event=>({event,x:event.renderX})),
    strokeExclusionXs:[...new Set(visible.filter(event=>!event.behaviorEvent).map(event=>event.renderX))].filter(Number.isFinite).sort((a,b)=>a-b),
    markerBreakXs:renderedMarkers.filter(event=>event.breaksLine).map(event=>event.renderX),
    phaseMarkers:renderedMarkers,phaseBoundary:renderedBoundary ? {...phaseBoundary,renderX:renderedBoundary.renderX} : null};
}

// Compatibility entry point; no independent coordinate implementation.
export const buildPhaseTransitionLayout = buildClinicalGraphLayout;

export function buildChartLayout(dates, left, width, phaseBoundary, markers = [], spacing = "sequence") {
  const dateXPositions = Array(dates.length).fill(NaN);
  const padding = Math.min(28, width * 0.08);
  const start = left + padding;
  const end = left + width - padding;
  const dateValues = dates.map((date) => dateSortValue(date));

  if (dates.length === 1) {
    dateXPositions[0] = (start + end) / 2;
  } else {
    const minValue = dateValues[0];
    const maxValue = dateValues[dateValues.length - 1];
    const valueSpan = Math.max(1, maxValue - minValue);
    dateValues.forEach((value, index) => {
      const fraction = spacing === "calendar" ? (value - minValue) / valueSpan : index / (dates.length - 1);
      const x = start + fraction * (end - start);
      dateXPositions[index] = x;
    });
  }

  return { dateXPositions };
}

function dateSortValue(value) {
  return Date.parse(`${value}T00:00:00`);
}

function axisTicks(yTop, yStep, wholeNumbersOnly = false) {
  if (!yStep) {
    const steps = wholeNumbersOnly ? Math.min(5, Math.max(2, yTop)) : 4;
    return Array.from({ length: steps + 1 }, (_, index) => {
      const value = Math.round((yTop / steps) * index);
      return wholeNumbersOnly ? Math.round(value) : value;
    });
  }
  const ticks = [];
  const maxTickCount = 6;
  const step = Math.max(yStep, Math.ceil(yTop / maxTickCount));
  for (let value = 0; value <= yTop; value += step) {
    ticks.push(value);
  }
  if (ticks[ticks.length - 1] !== yTop) ticks.push(yTop);
  return wholeNumbersOnly ? [...new Set(ticks.map((value) => Math.round(value)))] : ticks;
}

function drawEmpty(ctx, width, height, message) {
  ctx.fillStyle = "#59656f";
  ctx.font = "15px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(message, width / 2, height / 2);
}

export function formatGraphDate(value) {
  const date = new Date(`${value}T00:00:00`);
  return `${date.getMonth() + 1}/${date.getDate()}/${date.getFullYear()}`;
}

function classifyTrend(values, graphType) {
  if (!Array.isArray(values) || !values.length) return {direction:"Unavailable",slope:0,confidence:""};
  if (values.length === 1) return {direction:"Stable",slope:0,confidence:""};
  if (values.length === 2) {
    const slope = values[1] - values[0];
    return {direction:slope > 0 ? "Increasing" : slope < 0 ? "Decreasing" : "Stable",slope,confidence:""};
  }
  const slope = linearRegressionSlope(values);
  const average = mean(values);
  const total = values.reduce((sum, value) => sum + (value - average) ** 2, 0);
  const residual = values.reduce((sum, value, index) => sum + (value - (average + slope * (index - (values.length - 1) / 2))) ** 2, 0);
  const rSquared = total ? Math.max(0, 1 - residual / total) : 1;
  // Percent-correct values use 0–100: < 2 percentage points/observation is stable.
  // Behavior metrics retain their existing .01 tolerance and directional semantics.
  // Descriptive, not statistical or clinical significance;
  // a directional label additionally requires the fitted line to explain >= 50% of variance.
  if (graphType === "skill" ? Math.abs(slope) < 2 : Math.abs(slope) <= TREND_SLOPE_TOLERANCE) return { direction: "Stable", slope, confidence: "" };
  if (rSquared < 0.5) return { direction: "Variable", slope, confidence: "High uncertainty: no consistent directional trend." };
  return { direction: slope > 0 ? "Increasing" : "Decreasing", slope, confidence: values.length < 5 ? "Limited confidence with fewer than 5 treatment observations." : "" };
}

function classifyVariability(values) {
  if (!Array.isArray(values) || values.length < 2) return "Variability requires at least 2 data points.";
  const average = mean(values);
  if (!average) return "low";
  const cv = standardDeviation(values) / Math.abs(average);
  if (cv < 0.15) return "low";
  if (cv <= 0.35) return "moderate";
  return "high";
}

function classifyStability(values) {
  if (!Array.isArray(values) || values.length < 3) return "Stability requires at least 3 treatment data points.";
  const median = med(values);
  if (!median) return "stable";
  const lower = median * 0.75;
  const upper = median * 1.25;
  const withinBand = values.filter((value) => value >= lower && value <= upper).length;
  return withinBand / values.length >= 0.8 ? "stable" : "unstable";
}

function magnitudeImprovement(baselineAverage, treatmentAverage, currentLevel) {
  if (baselineAverage === null) return "Baseline unavailable.";
  const comparison = treatmentAverage ?? currentLevel;
  if (comparison === null) return "Treatment data unavailable.";
  const delta = comparison - baselineAverage;
  const direction = delta > 0 ? "increase" : delta < 0 ? "decrease" : "no change";
  return `${direction === "no change" ? "No change" : `${Math.abs(roundMetric(delta, 1))} point ${direction}`}${direction === "no change" ? "" : " from baseline"}`;
}

function percentChangeMetric(baselineAverage, treatmentAverage) {
  if (baselineAverage === null || treatmentAverage === null) return "Unavailable";
  if (baselineAverage === 0) return "Baseline mean is 0; percent change unavailable.";
  const change = ((treatmentAverage - baselineAverage) / baselineAverage) * 100;
  return `${roundMetric(change, 1)}%`;
}

function percentReductionMetric(baselineAverage, treatmentAverage, currentLevel) {
  if (baselineAverage === null || baselineAverage === 0) return "Baseline unavailable.";
  const comparison = treatmentAverage ?? currentLevel;
  if (comparison === null) return "Treatment data unavailable.";
  const reduction = ((baselineAverage - comparison) / baselineAverage) * 100;
  return `${roundMetric(reduction, 1)}%`;
}

function overlapMetric(graphType, baselineValues, treatmentValues) {
  if (!baselineValues.length || !treatmentValues.length) return "Unavailable";
  const threshold = graphType === "skill"
    ? Math.max(...baselineValues)
    : Math.min(...baselineValues);
  const overlapping = treatmentValues.filter((value) => (
    graphType === "skill" ? value <= threshold : value >= threshold
  )).length;
  return `${roundMetric((overlapping / treatmentValues.length) * 100, 1)}%`;
}

function immediacyMetric(baselineValues, treatmentValues) {
  if (!baselineValues.length || !treatmentValues.length) return "Unavailable";
  const baselineWindow = baselineValues.slice(-3);
  const treatmentWindow = treatmentValues.slice(0, 3);
  const baselineLevel = mean(baselineWindow);
  const treatmentLevel = mean(treatmentWindow);
  const direction = treatmentLevel < baselineLevel ? "Immediate decrease" : treatmentLevel > baselineLevel ? "Immediate increase" : "No immediate change";
  const confidence = baselineWindow.length < 3 || treatmentWindow.length < 3 ? " (limited confidence)" : "";
  return `${direction}${confidence}`;
}

function calculateSessionsToMastery(series, treatmentPoints, markers) {
  const targetId = series.meta?.targetId;
  const masteryMarker = (markers || []).find((marker) => (
    marker.phaseType === "targetMastered"
    && (!targetId || !Array.isArray(marker.targetIds) || marker.targetIds.includes(targetId))
  ));
  if (!masteryMarker) return null;
  const masteredDate = masteryMarker.date;
  const count = treatmentPoints.filter((point) => point.x <= masteredDate).length;
  return count || null;
}

function skillMasteryStatus(series, sessionsToMastery) {
  const status = series.meta?.status || "";
  if (status === "mastered" || sessionsToMastery) return "mastered";
  if (status === "maintenance") return "maintenance";
  return "in progress";
}

function buildInterpretation(context) {
  const {
    graphType,
    label,
    baselineValues,
    treatmentValues,
    baselineAverage,
    treatmentAverage,
    trend,
    variability,
    stability,
    magnitudeOfImprovement,
    difference,
    percentChange,
    changeFromBaseline,
    relativePercentChange,
    percentReduction,
    overlap,
    immediacy,
    masteryStatus,
    sessionsToMastery
  } = context;
  if (treatmentValues.length < 3) {
    const suffix = context.percentage ? "%" : "";
    const value = number => `${roundMetric(number, 1)}${suffix}`;
    const baseline = baselineValues.length
      ? `${graphType === "behavior" ? "Baseline observations averaged" : "Baseline level was"} ${value(baselineAverage)} based on ${baselineValues.length} baseline data point${baselineValues.length === 1 ? "" : "s"}.`
      : "Baseline unavailable.";
    if (!treatmentValues.length) {
      return `${label}: ${baseline} No Treatment data are available yet.${context.classificationMessage ? ` ${context.classificationMessage}` : ""}`;
    }
    const current = treatmentValues.at(-1);
    let description;
    if (treatmentValues.length === 1) {
      description = `Treatment performance is currently ${value(current)}. Trend is stable based on the available Treatment observation. Variability cannot yet be determined from one Treatment observation.`;
    } else {
      const previous = treatmentValues[0];
      const change = current - previous;
      const units = context.percentage ? "percentage-point" : "point";
      description = change === 0
        ? `Treatment performance remained unchanged at ${value(current)} across the two available observations.`
        : `Treatment performance ${change > 0 ? "increased" : "decreased"} from ${value(previous)} to ${value(current)} across the two available observations, a ${roundMetric(Math.abs(change), 1)}-${units} ${change > 0 ? "increase" : "decrease"}.`;
      description += ` Trend is ${trend.direction.toLowerCase()}. Additional Treatment observations are needed before variability can be meaningfully interpreted.`;
    }
    const comparison = baselineAverage !== null
      ? changeFromBaseline === 0 ? " Mean Treatment performance is unchanged from Baseline."
        : ` Mean Treatment performance shows a ${roundMetric(Math.abs(changeFromBaseline), 1)}-${context.percentage ? "percentage-point" : "point"} ${changeFromBaseline > 0 ? "increase" : "decrease"} from Baseline.`
      : "";
    return `${label}: ${baseline} ${description}${comparison}`;
  }
  if (!baselineValues.length) {
    return `${label}: Baseline unavailable. ${treatmentValues.length ? `Treatment level is currently ${roundMetric(treatmentAverage ?? mean(treatmentValues), 1)}${graphType === "skill" ? "%" : ""}.` : "Treatment data are unavailable."} ${treatmentValues.length ? `Trend: ${trend.direction.toLowerCase()}; variability: ${variability}.` : ""} ${trend.confidence || ""}`.trim();
  }
  if (!treatmentValues.length) {
    return `${label}: Baseline level was ${roundMetric(baselineAverage, 1)}${graphType === "skill" ? "%" : ""}. Treatment data are unavailable.`;
  }
  if (graphType === "behavior") {
    const limitedConfidence = baselineValues.length < 3 || treatmentValues.length < 3;
    let reductionClause = `Treatment observations averaged ${roundMetric(treatmentAverage, 1)}, indicating no change from baseline.`;
    if (baselineAverage === 0) {
      if (changeFromBaseline > 0) {
        reductionClause = `Treatment observations averaged ${roundMetric(treatmentAverage, 1)}, representing a ${roundMetric(changeFromBaseline, 1)}-point absolute increase from baseline.`;
      } else if (changeFromBaseline < 0) {
        reductionClause = `Treatment observations averaged ${roundMetric(treatmentAverage, 1)}, representing a ${Math.abs(roundMetric(changeFromBaseline, 1))}-point absolute decrease from baseline.`;
      }
    } else {
      const relativeValue = Number.parseFloat(relativePercentChange);
      if (changeFromBaseline > 0) {
        reductionClause = `Treatment observations averaged ${roundMetric(treatmentAverage, 1)}, representing a ${Math.abs(relativeValue)}% increase from baseline.`;
      } else if (changeFromBaseline < 0) {
        reductionClause = `Treatment observations averaged ${roundMetric(treatmentAverage, 1)}, representing a ${Math.abs(relativeValue)}% reduction from baseline.`;
      }
    }
    const trendClause = trend.direction === "Insufficient data"
      ? "Additional data are needed to establish a stable trend."
      : `Data show a ${trend.direction.toLowerCase()} trend.`;
    const supportClauses = [
      variability && !String(variability).includes("requires") ? `${variability} variability` : "",
      stability && !String(stability).includes("requires") ? `${stability} stability` : "",
      overlap && overlap !== "Unavailable" ? `overlap was ${overlap}` : "",
      immediacy && immediacy !== "Unavailable" ? String(immediacy).toLowerCase() : ""
    ].filter(Boolean);
    return `${label}: Baseline observations averaged ${roundMetric(baselineAverage, 1)} based on ${baselineValues.length} baseline data point${baselineValues.length === 1 ? "" : "s"}. ${reductionClause} ${trendClause}${supportClauses.length ? ` Observed response showed ${supportClauses.join(", ")}.` : ""}${limitedConfidence ? " Interpretation is limited by the small number of data points." : ""}`.trim();
  }
  const limitedConfidence = baselineValues.length < 3 || treatmentValues.length < 3;
  const pointChange = Math.abs(roundMetric(changeFromBaseline, 1));
  const relativeClause = relativePercentChange && !String(relativePercentChange).includes("unavailable")
    ? ` (${relativePercentChange})`
    : "";
  const changeClause = changeFromBaseline > 0
    ? `Treatment performance averaged ${roundMetric(treatmentAverage, 1)}%, representing a ${pointChange}-percentage-point ${baselineAverage === 0 ? "increase" : "improvement"}${relativeClause}.`
    : changeFromBaseline < 0
      ? `Treatment performance averaged ${roundMetric(treatmentAverage, 1)}%, representing a ${pointChange}-percentage-point decrease${relativeClause}.`
      : `Treatment performance averaged ${roundMetric(treatmentAverage, 1)}%, representing no change from baseline.`;
  const trendClause = trend.direction === "Insufficient data"
    ? "Additional treatment data are needed to establish a stable trend."
    : `Data demonstrate a ${trend.direction.toLowerCase()} trend.`;
  const supportClauses = [
    variability && !String(variability).includes("requires") ? `${variability} variability` : "",
    stability && !String(stability).includes("requires") ? `${stability} stability` : ""
  ].filter(Boolean);
  const masterySentence = masteryStatus === "mastered" && sessionsToMastery
    ? ` Mastery was reached after ${sessionsToMastery} treatment session${sessionsToMastery === 1 ? "" : "s"}.`
    : ` Current mastery status is ${masteryStatus || "in progress"}.`;
  return `${label}: Baseline level was ${roundMetric(baselineAverage, 1)}% based on ${baselineValues.length} baseline data point${baselineValues.length === 1 ? "" : "s"}. ${changeClause} ${trendClause}${supportClauses.length ? ` Observed response showed ${supportClauses.join(" and ")}.` : ""}${limitedConfidence ? " Interpretation is limited by the small number of data points." : ""}${masterySentence} ${trend.confidence || ""}`.trim();
}

function linearRegressionSlope(values) {
  if (!Array.isArray(values) || values.length < 2) return 0;
  const n = values.length;
  const xMean = (n - 1) / 2;
  const yMean = mean(values);
  let numerator = 0;
  let denominator = 0;
  values.forEach((value, index) => {
    numerator += (index - xMean) * (value - yMean);
    denominator += (index - xMean) ** 2;
  });
  return denominator ? numerator / denominator : 0;
}

function linePatternForIndex(index) {
  const patterns = [[], [10, 4], [3, 4], [10, 3, 2, 3]];
  return patterns[index % patterns.length];
}

function mean(values) {
  if (!Array.isArray(values) || !values.length) return null;
  const available = values.map(graphNumericValue).filter((value) => value !== null);
  return available.length ? available.reduce((sum, value) => sum + value, 0) / available.length : null;
}

function med(values) {
  if (!Array.isArray(values) || !values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const midpoint = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[midpoint - 1] + sorted[midpoint]) / 2;
  }
  return sorted[midpoint];
}

function standardDeviation(values) {
  if (!Array.isArray(values) || values.length < 2) return 0;
  const average = mean(values);
  const variance = mean(values.map((value) => (value - average) ** 2));
  return Math.sqrt(variance);
}

function roundMetric(value, digits = 1) {
  const numeric = graphNumericValue(value);
  if (numeric === null) return null;
  const factor = 10 ** digits;
  return Math.round(numeric * factor) / factor;
}

// The import pipeline stores the importing actor as therapist, not the collector.
export function isHistoricalGraphObservation(session, observation = {}) {
  return Boolean(session.historicalImport || session.historicalImportBatchId
    || ["historical-import", "historical_import"].includes(session.source)
    || observation.historicalImportRowId || observation.historicalImportBatchId
    || observation.historicalImportMeasurementType);
}

export function graphObservationProvider(session, observation = {}) {
  if (isHistoricalGraphObservation(session, observation)) return null;
  return typeof session.therapist === "string" ? session.therapist.trim() || null : null;
}

function bindCanvasInspection(canvas, points, markers, options) {
  // Inspection is ephemeral UI state, independent of graph settings and data.
  canvas.title = "";
  canvas.onmousemove = null;
  canvas.onmouseleave = null;
  canvas.onpointermove = null;
  canvas.onclick = null;
  canvas.onpointerleave = null;
  canvas.__graphInspection?.tooltip?.remove();
  const entries = [
    ...points.map((point, renderOrder) => ({ ...point, renderOrder, kind: "observation" })),
    ...markers.map(marker => ({ ...marker, kind: "marker" }))
  ].sort((a, b) => a.date.localeCompare(b.date));
  const groups = [];
  entries.forEach(entry => {
    let group = groups.find(item => item.date === entry.date);
    if (!group) { group = { date: entry.date, entries: [] }; groups.push(group); }
    group.entries.push(entry);
  });
  const signature = JSON.stringify(entries.map(({ x, y, top, bottom, ...entry }) => entry));
  const previous = canvas.__graphInspection;
  const retained = previous?.signature === signature;
  const inspection = { groups, signature, selected: retained ? previous.selected : -1,
    pinned: retained && previous.pinned, surface: previous?.surface };
  canvas.__graphInspection = inspection;
  if (!groups.length) {
    inspection.surface?.remove();
    inspection.surface = null;
    return;
  }
  // Renderer unit tests and export-only canvas consumers may have no DOM host.
  if (!canvas.ownerDocument || !canvas.parentElement) return;
  const doc = canvas.ownerDocument;
  let surface = inspection.surface;
  if (!surface?.isConnected) {
    surface = doc.createElement("div");
    surface.className = "graph-inspection";
    const label = doc.createElement("label");
    label.append("Inspect observations ");
    const select = doc.createElement("select");
    select.setAttribute("aria-label", "Inspect graph observations by date");
    label.append(select);
    const clear = doc.createElement("button");
    clear.type = "button";
    clear.textContent = "Clear selection";
    const details = doc.createElement("div");
    details.className = "graph-inspection-details";
    details.setAttribute("role", "status");
    details.setAttribute("aria-live", "polite");
    details.setAttribute("aria-atomic", "true");
    surface.append(label, clear, details);
    canvas.after(surface);
    inspection.surface = surface;
  }
  surface.hidden = !groups.length || canvas.classList.contains("hidden");
  const tooltip = doc.createElement("div");
  tooltip.className = "graph-hover-tooltip";
  tooltip.hidden = true;
  tooltip.setAttribute("aria-hidden", "true");
  // Fixed positioning avoids adding a wrapper or changing canvas sizing.
  surface.append(tooltip);
  inspection.tooltip = tooltip;
  const hideTooltip = () => { tooltip.hidden = true; };
  if (!doc.__graphHoverDismissalBound) {
    const hideAll = () => doc.querySelectorAll(".graph-hover-tooltip").forEach(item => { item.hidden = true; });
    doc.addEventListener("scroll", hideAll, true);
    doc.defaultView?.addEventListener("resize", hideAll);
    doc.__graphHoverDismissalBound = true;
  }
  const select = surface.querySelector("select");
  const clear = surface.querySelector("button");
  const details = surface.querySelector(".graph-inspection-details");
  select.replaceChildren();
  const placeholder = doc.createElement("option");
  placeholder.value = "-1";
  placeholder.textContent = "Choose a date";
  select.append(placeholder);
  groups.forEach((group, index) => {
    const option = doc.createElement("option");
    option.value = String(index);
    option.textContent = `${formatGraphDate(group.date)} (${group.entries.length})`;
    select.append(option);
  });
  let lastSelection = "";
  const render = (index, nearby = []) => {
    const selection = `${index}:${nearby.map(entry => entries.indexOf(entry)).join(",")}`;
    if (selection === lastSelection) return;
    lastSelection = selection;
    inspection.selected = index;
    select.value = String(index);
    clear.hidden = index < 0;
    details.replaceChildren();
    if (index < 0) return;
    const heading = doc.createElement("strong");
    heading.textContent = `Selected observations — ${formatGraphDate(groups[index].date)}`;
    const list = doc.createElement("ul");
    const selectedEntries = [...groups[index].entries];
    nearby.forEach(entry => { if (!selectedEntries.includes(entry)) selectedEntries.push(entry); });
    selectedEntries.forEach(entry => {
      const row = doc.createElement("li");
      if (entry.kind === "marker") {
        row.textContent = [formatGraphDate(entry.date), entry.label,
          entry.effectiveAt ? `Transition recorded: ${entry.effectiveAt}` : "", entry.detail, entry.targetName, entry.objectiveName, entry.note].filter(Boolean).join(" — ");
      } else {
        row.textContent = [formatGraphDate(entry.date), entry.label,
          `${entry.value}${options.yLabel ? ` ${options.yLabel}` : ""}`,
          entry.phase ? `Phase: ${entry.phase === "baseline" ? "Baseline" : entry.phase === "intervention" ? "Treatment" : entry.phase.charAt(0).toUpperCase() + entry.phase.slice(1)}` : options.graphType === "behavior" ? "Phase: Unknown" : "",
          entry.source?.provider ? `Provider: ${entry.source.provider}` : "",
          entry.source?.note].filter(Boolean).join(" — ");
      }
      list.append(row);
    });
    details.append(heading, list);
  };
  select.onchange = () => { hideTooltip(); inspection.pinned = true; render(Number(select.value)); };
  clear.onclick = () => { hideTooltip(); inspection.pinned = false; render(-1); select.focus(); };
  select.onkeydown = event => {
    hideTooltip();
    if (event.key === "Escape") { inspection.pinned = false; render(-1); }
    if (["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      const step = ["ArrowUp", "ArrowLeft"].includes(event.key) ? -1 : 1;
      const index = event.key === "Home" ? 0 : event.key === "End" ? groups.length - 1
        : Math.max(0, Math.min(groups.length - 1, inspection.selected + step));
      inspection.pinned = true;
      render(index);
    }
  };
  const hit = (event, observationsOnly = false) => {
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const scaleX = rect.width / (canvas.width / dpr);
    const scaleY = rect.height / (canvas.height / dpr);
    let nearest = null;
    const candidates = observationsOnly
      ? entries.filter(entry => entry.kind === "observation").sort((a, b) => a.renderOrder - b.renderOrder)
      : entries;
    candidates.forEach(entry => {
      const dx = (event.clientX - rect.left) - entry.x * scaleX;
      const py = event.clientY - rect.top;
      const dy = entry.kind === "marker"
        ? Math.max(entry.top * scaleY - py, 0, py - entry.bottom * scaleY)
        : py - entry.y * scaleY;
      const distance = Math.hypot(dx, dy);
      if (distance <= 28 && (!nearest || distance < nearest.distance)) nearest = { entry, distance };
    });
    if (!nearest) return;
    const index = groups.findIndex(group => group.date === nearest.entry.date);
    const nearby = entries.filter(entry => entry.kind === "observation" && nearest.entry.kind === "observation"
      && Math.hypot((entry.x - nearest.entry.x) * scaleX, (entry.y - nearest.entry.y) * scaleY) <= 3);
    return { index, nearby, nearest: nearest.entry, rect, scaleX, scaleY };
  };
  let hoverKey = "";
  canvas.onpointermove = event => {
    if (event.pointerType === "touch") return;
    const match = hit(event, true);
    if (!match) { hideTooltip(); return; }
    // Hover is point-specific; click and keyboard inspection retain date groups.
    const shown = [match.nearest];
    const key = shown.map(entry => entries.indexOf(entry)).join(",");
    if (key !== hoverKey) {
      hoverKey = key;
      tooltip.replaceChildren();
      const list = doc.createElement("ul");
      shown.forEach(entry => {
        const row = doc.createElement("li");
        row.textContent = entry.kind === "marker"
          ? [formatGraphDate(entry.date), entry.label, entry.detail, entry.targetName, entry.objectiveName].filter(Boolean).join(" — ")
          : [formatGraphDate(entry.date), entry.label,
              `${entry.value}${options.yLabel ? ` ${options.yLabel}` : ""}`,
              entry.source?.provider ? `Provider: ${entry.source.provider}` : ""].filter(Boolean).join(" — ");
        list.append(row);
      });
      tooltip.append(list);
    }
    const { rect, nearest, scaleX, scaleY } = match;
    tooltip.style.maxWidth = `${Math.max(0, Math.min(320, rect.width - 12))}px`;
    tooltip.style.maxHeight = `${Math.max(0, Math.min(220, rect.height - 12))}px`;
    tooltip.hidden = false;
    const box = tooltip.getBoundingClientRect();
    const x = rect.left + nearest.x * scaleX;
    const y = rect.top + (nearest.y ?? nearest.top) * scaleY;
    const left = x + 14 + box.width <= rect.right - 6 ? x + 14 : x - box.width - 14;
    const top = y - box.height - 14 >= rect.top + 6 ? y - box.height - 14 : y + 14;
    tooltip.style.left = `${Math.max(rect.left + 6, Math.min(left, rect.right - box.width - 6))}px`;
    tooltip.style.top = `${Math.max(rect.top + 6, Math.min(top, rect.bottom - box.height - 6))}px`;
  };
  canvas.onpointerleave = hideTooltip;
  canvas.onmouseleave = hideTooltip;
  canvas.onclick = event => {
    hideTooltip();
    const match = hit(event);
    if (match) render(match.index, match.nearby);
    inspection.pinned = inspection.selected >= 0;
  };
  render(inspection.selected);
}
