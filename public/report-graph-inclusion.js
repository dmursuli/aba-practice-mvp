import { drawLineChart } from "./charts.js";
import { behaviorMeasurementLabel, buildBehaviorMeasurementAnalysis } from "./behavior-graph-measurements.js";

// Apply draft presentation choices after the normal chart builder has resolved
// units, phases and annotations. All callers supply a report-only container.
export function applyReportGraphInclusion(container, kind, period, excluded, renderAnalysis) {
  const choices = new Map();
  const repeats = new Map();
  function choice(parts, label, list = true) {
    const key = JSON.stringify([...period, ...parts]);
    if (list) choices.set(key, label);
    return !excluded.has(key);
  }

  for (const panel of container.querySelectorAll(".chart-panel")) {
    const plots = [...panel.querySelectorAll("canvas")];
    if (kind === "skills" || kind === "parent-training") {
      const plot = plots[0];
      if (!plot || plot.hasAttribute("data-empty-skill")) continue;
      const name = panel.querySelector("h3").textContent;
      const id = kind === "skills" ? plot.dataset.reportProgramChart : name;
      if (!choice([kind, id], name)) {
        // The program objective and its clinical description belong to the
        // report even when the clinician omits the associated skill graph.
        const info = panel.querySelector(".program-report-info");
        if (info) panel.replaceChildren(panel.querySelector("h3"), info);
        else panel.remove();
      }
      continue;
    }

    const overview = kind === "behavior-overview";
    let removed = false;
    for (const plot of plots) {
      const rendered = plot.__clinicalGraphRenderState;
      if (!rendered?.series.length) continue;
      const parts = [];
      const visible = rendered.series.filter(item => {
        const point = item.points[0];
        const id = ["behavior", item.meta.behaviorId, point.measurementType];
        let label = item.name + " — " + behaviorMeasurementLabel(point.measurementType);
        if (!point.measurementType) {
          // Unspecified measurements are already drawn as individual plots.
          // Scope anonymous legacy points to their session and observed value.
          id.push(point.sessionId);
          if (point.observationId) id.push("id", point.observationId);
          else id.push("legacy", point.x, point.y, point.phase);
          const signature = JSON.stringify(id);
          const occurrence = (repeats.get(signature) || 0) + 1;
          repeats.set(signature, occurrence);
          id.push(occurrence);
          label += ` (${point.x}, ${point.y}${occurrence > 1 ? ", #" + occurrence : ""})`;
        }
        parts.push({ id, label });
        return choice(id, label, !overview);
      });
      // Combined overviews keep their own checkbox. Individual behavior
      // exclusions also apply to copies of the measure inside an overview.
      let show = true;
      if (overview) {
        const combined = parts.length > 1;
        const id = combined ? ["combined", rendered.series[0].points[0].measurementType] : parts[0].id;
        const label = combined ? "Behavior observations — " + rendered.options.yLabel : parts[0].label;
        show = choice(["overview", ...id], label);
      }
      if (!show || !visible.length) {
        removed = true;
        const split = plot.closest("section[data-behavior-measurement-panel]");
        if (split) split.remove();
        else {
          if (plot.previousElementSibling?.matches("h4[data-behavior-measurement-panel]")) plot.previousElementSibling.remove();
          plot.__graphInspection?.surface?.remove();
          plot.remove();
        }
      } else if (visible.length !== rendered.series.length) {
        drawLineChart(plot, visible, rendered.options);
        const heading = plot.previousElementSibling;
        if (heading?.matches("h4[data-behavior-measurement-panel], [data-behavior-measurement-panel] > h4")) {
          heading.textContent = visible.map(item => item.name).join(", ") + " — " + rendered.options.yLabel;
        }
      }
    }
    if (removed && !panel.querySelector("canvas")) panel.remove();
    else if (removed && !overview) {
      // Retain a clinical interpretation for the included measures using the
      // same unit gate, phase configuration and analysis as the report builder.
      const remaining = [...panel.querySelectorAll("canvas")].map(c => c.__clinicalGraphRenderState);
      const series = remaining.flatMap(state => state.series);
      panel.querySelector(".graph-legend")?.remove();
      const analysis = buildBehaviorMeasurementAnalysis(series, remaining[0].options);
      panel.querySelector("[data-behavior-analysis]").innerHTML = renderAnalysis(analysis, { rangeLabel: "Authorization period" });
    }
  }
  return choices;
}
