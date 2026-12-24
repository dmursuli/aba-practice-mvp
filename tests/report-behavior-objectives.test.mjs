import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { behaviorObjectiveReport, renderBehaviorObjectives } from "../public/report-behavior-objectives.js";
import { sanitizeClinicalSnapshot, snapshotPhaseConfig } from "../public/report-snapshot.js";
import { behaviorLevels } from "../public/report-behavior-levels.js";

const start = "2024-01-01", end = "2024-03-31", today = "2024-04-10";
const baseline = { value: 10, unit: "instances/session", start: "2023-09-01", end: "2023-09-30" };
const objective = (id, extra = {}) => ({ id, label: "STO " + id, status: "Active", reduction: 80,
  months: 3, introduced: "2023-10-01", ...extra });
const mastered = (id, date, extra) => objective(id, { status: "Mastered", verifiedBy: "clinician",
  mastered: date, baseline, target: 2, ...extra });
const behavior = rows => ({ id: "b", name: "Aggression", reductionObjectives: { baseline, version: 1, rows } });
const history = [1,2,3].flatMap(month => [1,8,15,22].map(day => {
  const date = new Date(Date.UTC(2024, month - 1, day)).toISOString().slice(0, 10);
  return { id: date, date, clientId: "c", behaviors: [{ behaviorId: "b", frequency: 2 }] };
}));
const inputs = { clientId: "c", start, end, today, phaseConfig: () => ({}), history,
  levels: behaviorLevels(history, end, new Map([["b", {}]])) };
const report = (rows, options) => behaviorObjectiveReport({ ...inputs, behaviors: [behavior(rows)], ...options });
const html = model => renderBehaviorObjectives(model, String);

test("unique confirmed decisions include both endpoints and retain credit after reopening or hold", () => {
  const reopened = mastered("1", start, { status: "Active" });
  const model = report([reopened, reopened, mastered("2", end, { status: "On hold" }),
    mastered("3", "2023-12-31"), mastered("4", "2024-04-01"), objective("5"),
    mastered("6", end, { label: "LTO" }), objective("7", { introduced: "2024-04-01" })]);
  assert.deepEqual(model.STO, { addressed: 4, mastered: 2, previous: 1, active: 2, percentage: "50.0%" });
  assert.deepEqual(model.LTO, { addressed: 1, mastered: 1, previous: 0, active: 0, percentage: "100.0%" });
  assert.match(html(model), /Mastered 2024-01-01 · Now Active/);
  assert.match(html(model), /Mastered 2024-03-31 · Now On hold/);
  assert.doesNotMatch(html(model), /2024-04-01|STO 7/);
});

test("undated, invalid and unverified decisions cannot create authorization mastery", () => {
  const model = report([mastered("1", ""), mastered("2", "2024-02-30"),
    mastered("3", start, { verifiedBy: "" }), mastered("4", "2023-12-01")], { history: [] });
  assert.equal(model.STO.percentage, null);
  assert.equal(model.STO.mastered, 0);
  assert.equal(model.STO.previous, 1);
  assert.equal(model.STO.addressed, 0);
  assert.equal(html(model).match(/date unassigned/g).length, 2);
  assert.doesNotMatch(html(model), /NaN|Infinity/);
});

test("only measured or newly mastered objectives enter the denominator, screening remains pending", () => {
  const model = report([objective("1"), mastered("2", start)]);
  assert.match(html(model), /Criterion met — Pending BCBA review/);
  assert.equal(model.STO.percentage, "50.0%");
  assert.equal(model.details[0].current, inputs.levels.get("b")[3].average);
  assert.equal(model.details[0].reduction, "80.0%");
  const noVisits = report([objective("1"), mastered("2", start)], { history: [], levels: new Map() });
  assert.equal(noVisits.STO.addressed, 1);
  assert.equal(noVisits.STO.active, 1);
  assert.equal(noVisits.STO.percentage, "100.0%");
  assert.equal(noVisits.details[0].reduction, null);
  assert.doesNotMatch(html(report([objective("1")], { end: "2024-03-30" })), /Pending BCBA/);
  assert.doesNotMatch(html(report([objective("1")], { start: "2024-01-10" })), /Pending BCBA/);
  assert.equal(report([objective("1")], { history: history.map(s => ({ ...s, canceled: true })) }).STO.addressed, 0);
});

test("current active status is independent of period activity and previous mastery", () => {
  const rows = [objective("1"), mastered("2", "2023-12-01", { status: "Active" })];
  const model = report(rows, { history: [], levels: new Map() });
  assert.deepEqual(model.STO, { active: 2, addressed: 0, mastered: 0, previous: 1, percentage: null });
  assert.equal(report(rows).STO.addressed, 2);
  assert.equal(report(rows).STO.mastered, 0);
  assert.equal(model.details[0].current, null);
});

test("snapshots isolate frozen criteria, coverage, revision metadata and decisions without raw sessions", () => {
  const source = behavior([mastered("1", start), objective("2", { revisionEffective: null, observations: history })]);
  source.reductionObjectives.baseline = { ...baseline, value: 20 };
  const snap = sanitizeClinicalSnapshot({ version: 1, behaviors: [source], clientId: "c" });
  const saved = snap.behaviors[0].reductionObjectives;
  assert.equal(saved.rows[1].observations, undefined);
  assert.equal(saved.rows[1].revisionEffective, null);
  const before = html(behaviorObjectiveReport({ ...inputs, behaviors: snap.behaviors }));
  assert.match(before, /≤ 2 instances\/session for 3 mo \(baseline 10\)/);
  source.reductionObjectives.rows[0].mastered = "2025-01-01";
  source.reductionObjectives.baseline.value = 100;
  assert.equal(html(behaviorObjectiveReport({ ...inputs, behaviors: sanitizeClinicalSnapshot(snap).behaviors })), before);
  assert.equal(html(report([], { behaviors: [{ id: "b", name: "Legacy" }] })), "");
});

test("preview and forced print preparation use identical snapshot markup exactly once", async () => {
  const app = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
  const extract = name => app.match(new RegExp("^(?:async )?function " + name + "\\([^\\n]*\\{[\\s\\S]*?^}", "m"))[0];
  const context = sanitizeClinicalSnapshot({ version: 1, clientId: "c", preparationDate: today,
    behaviors: [behavior([objective("1"), mastered("2", start)])] });
  const mount = {};
  const container = { dataset: {}, parentElement: { querySelector: () => mount }, querySelectorAll: () => [] };
  const reportPreview = { querySelector: key => key === "#report-behavior-charts" ? container : key === ".report-document" ? {} : null };
  const ctx = vm.createContext({ reportPreview, state: { activeClientId: "c", reportExcludedGraphs: new Set() },
    reportForm: { elements: { startDate: { value: start }, endDate: { value: end } }, querySelector: () => null },
    document: { querySelector: () => ({ value: "period" }) }, currentSessions: () => [...history],
    filteredReportSessions: () => history, reportSessionRecords: sessions => sessions, reportClinicalContext: () => context,
    behaviorChartSeries: () => [], drawBehaviorChartSet() {}, applyReportGraphInclusion: () => new Map(),
    renderReportGraphAnalysisMarkup() {}, snapshotPhaseConfig, behaviorObjectiveReport, renderBehaviorObjectives,
    escapeHtml: String, loadDeferredReportAttachmentImages() {} });
  vm.runInContext(["renderReportBehaviorLevels", "renderReportChartSection", "reportChartSpecs", "drawFunderReportCharts",
    "prepareFunderReportForExport", "graphTrendKey"].map(extract).join("\n"), ctx);
  ctx.renderReportChartSection(container, history, "behavior-details", context);
  const preview = mount.innerHTML;
  assert.equal(preview.match(/Behavior Reduction Objectives/g).length, 1);
  assert.match(preview, /Pending BCBA review/);
  container.dataset.reportChartRendered = "false";
  mount.innerHTML = "";
  await ctx.prepareFunderReportForExport();
  assert.equal(mount.innerHTML, preview);
  await ctx.prepareFunderReportForExport();
  assert.equal(mount.innerHTML, preview);
});
