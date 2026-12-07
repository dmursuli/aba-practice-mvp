import assert from "node:assert/strict";
import test from "node:test";
import { appendParentPhaseDecision } from "../lib/program-phase-workflow.mjs";
import { buildParentTrainingChartModels, firstParentObservations } from "../public/parent-training-graphs.js";
import { buildClinicalGraphModel, buildGraphAnalysis, deriveProgramPhases, programPhaseAt } from "../public/charts.js";
import { sanitizeCustomPhaseLines } from "../public/report-utils.js";
import { sanitizeClinicalSnapshot, snapshotPhaseConfig } from "../public/report-snapshot.js";

const actor = { id: "bcba", role: "bcba" };
const graphKey = "parent:practice::";
const goal = (targetName, fidelity) => ({ goalName: "Practice", targetName, fidelity });
const session = (id, date, ...parentGoals) => ({
  id, date, clientId: "c", serviceType: "parent-training", parentGoals,
  therapist: "Recorded provider", createdBy: "author", notes: "Original note"
});
const sessions = [
  session("later", "2026-03-06", goal("A", 90)),
  session("tie", "2026-03-01", goal("B", 80), goal("A", 0)),
  session("middle", "2026-03-03", goal("A", 40)),
  session("invalid", "2026-02-01", goal("A", ""), goal("C", 102))
];
const client = () => ({ id: "c", profile: { parentTrainingGoals: [{ ...goal("A", 100), status: "mastered" }] } });
const classify = (chart, config) => deriveProgramPhases(chart.series, config).flatMap(series =>
  series.points.map(point => [point.sessionId, point.targetName, point.effectiveProgramPhase]));

test("one clinician-selected Baseline persists independently of peers, mastery, backfills and Treatment", () => {
  const c = client();
  const skill = [{ id: "old", phaseType: "treatment", label: "Treatment", date: "2026-03-02" }];
  c.profile.funderReport = { customPhaseLines: { "skill:p": skill } };
  const before = structuredClone({ sessions, profile: c.profile });
  const [chart] = buildParentTrainingChartModels(sessions);
  assert.ok(classify(chart, {}).every(entry => entry[2] === null));
  const first = firstParentObservations(chart);
  assert.deepEqual(first.map(point => point.y).sort((a,b) => a-b), [0,80]);
  const selected = first.find(point => point.y === 0);
  const save = data => appendParentPhaseDecision(c, sessions, { graphKey, ...data }, actor);
  save({ action: "first-baseline", date: selected.x, observationKey: selected.parentObservationKey });
  let records = c.profile.graphPhaseLines[graphKey];
  assert.equal(records.length, 1);
  assert.equal(records[0].decidedBy, actor.id);
  assert.equal(records[0].sessionId, "tie");
  assert.deepEqual(classify(chart, { phaseMarkers: records }).filter(entry => entry[2]), [["tie","A","baseline"]]);
  assert.throws(() => save({ action: "start-treatment", date: selected.x }), /after the Baseline date/);
  save({ action: "start-treatment", date: "2026-03-05" });
  records = c.profile.graphPhaseLines[graphKey];
  const config = { phaseMarkers: sanitizeCustomPhaseLines({ [graphKey]: records })[graphKey] };
  const snapshot = sanitizeClinicalSnapshot({ version: 1, phases: { [graphKey]: config } });
  const frozen = snapshotPhaseConfig(snapshot, graphKey);
  assert.deepEqual(classify(chart, frozen), classify(chart, config));
  assert.deepEqual(classify(chart, frozen).filter(entry => entry[2]),
    [["later","A","intervention"],["tie","A","baseline"]]);
  const analysis = buildGraphAnalysis(chart.series, frozen).analyses.find(entry => entry.label === "A");
  assert.equal(analysis.baselineAverage, 0);
  assert.equal(analysis.treatmentAverage, 90);
  const [backfillChart] = buildParentTrainingChartModels([session("new", "2026-02-24", goal("A", 5)), ...sessions]);
  assert.equal(classify(backfillChart, frozen).find(entry => entry[0] === "new")[2], null);
  const [limited] = buildParentTrainingChartModels([sessions[0]]);
  assert.ok(buildClinicalGraphModel(limited.series, frozen).phaseMarkers.every(marker => !marker.baselineObservationKey));
  assert.deepEqual(c.profile.graphPhaseLines["skill:p"], skill);
  assert.equal(programPhaseAt(skill, { x: selected.x }), "baseline");
  assert.deepEqual(sessions, before.sessions);
  assert.deepEqual(c.profile.parentTrainingGoals, before.profile.parentTrainingGoals);
  assert.deepEqual(c.profile.funderReport, before.profile.funderReport);
});

test("full history, real intraday order and stable identity are checked again at save time", () => {
  const timed = [
    session("late", "2026-03-01", { ...goal("A", 30), recordedAt: "2026-03-01T12:00:00Z" }),
    session("early", "2026-03-01", { ...goal("A", 10), recordedAt: "2026-03-01T09:00:00Z" })
  ];
  const [chart] = buildParentTrainingChartModels(timed);
  assert.deepEqual(firstParentObservations(chart).map(point => point.sessionId), ["early"]);
  const c = client();
  const attempt = (data, key, who = actor) => appendParentPhaseDecision(c, data, {
    graphKey, action: "first-baseline", date: "2026-03-01", observationKey: key
  }, who);
  const [late, early] = chart.series[0].points;
  assert.throws(() => attempt(timed, late.parentObservationKey), /uniquely identified/);
  assert.throws(() => attempt(timed, early.parentObservationKey, { role: "rbt" }), /permission/);
  assert.throws(() => attempt([...timed, session("earlier","2026-02-28",goal("A",5))], early.parentObservationKey), /uniquely identified/);
  assert.throws(() => attempt([session("s","2026-03-01",goal("A",20),goal("A",25))], ""), /uniquely identified/);
  assert.equal(c.profile.graphPhaseLines, undefined);
  attempt(timed, early.parentObservationKey);
  assert.throws(() => attempt(timed, early.parentObservationKey), /already has/);
});

test("single observation, explicit date boundaries and existing historical phase records", () => {
  const single = [session("only", "2026-04-02", goal("A", 30))];
  const [chart] = buildParentTrainingChartModels(single);
  const [point] = firstParentObservations(chart);
  const c = client();
  appendParentPhaseDecision(c, single, { graphKey, action: "first-baseline", date: point.x, observationKey: point.parentObservationKey }, actor);
  const config = { phaseMarkers: c.profile.graphPhaseLines[graphKey] };
  assert.deepEqual(classify(chart, config), [["only","A","baseline"]]);
  assert.equal(programPhaseAt(config.phaseMarkers, {x: "2026-04-03"}), null);
  const dated = client();
  appendParentPhaseDecision(dated, [], { graphKey, action: "start-baseline", date: "2026-04-01" }, actor);
  const treatment = { graphKey, action: "start-treatment", date: "2026-04-03" };
  assert.throws(() => appendParentPhaseDecision(dated, [], treatment, actor), /Collect at least/);
  appendParentPhaseDecision(dated, single, treatment, actor);
  const records = dated.profile.graphPhaseLines[graphKey];
  assert.deepEqual(["2026-03-31",point.x,treatment.date].map(x => programPhaseAt(records,{x})), [null,"baseline","intervention"]);
  const legacy = client();
  const old = { date: point.x, label: "Treatment", phaseType: "treatment", id: "original" };
  legacy.profile.funderReport = { customPhaseLines: { [graphKey]: [old] } };
  const untouched = structuredClone(legacy);
  assert.throws(() => appendParentPhaseDecision(legacy, single, treatment, actor), /already has/);
  assert.deepEqual(legacy, untouched);
});

test("a scoped decision can fill an unclassified point before an existing historical Treatment boundary", () => {
  const c = client();
  const treatment = { id: "existing", phaseType: "environmental", historicalDecision: true, baselineBefore: false,
    date: "2026-03-05", clinicalPhase: "intervention", label: "Treatment", decidedBy: "original" };
  c.profile.graphPhaseLines = { [graphKey]: [structuredClone(treatment)] };
  const [chart] = buildParentTrainingChartModels(sessions);
  const point = firstParentObservations(chart)[0];
  appendParentPhaseDecision(c, sessions, { graphKey, action: "first-baseline", date: point.x, observationKey: point.parentObservationKey }, actor);
  const records = c.profile.graphPhaseLines[graphKey];
  assert.deepEqual(records[0], treatment);
  assert.equal(programPhaseAt(records, point), "baseline");
  assert.equal(programPhaseAt(records, {x: "2026-03-03"}), null);
  assert.equal(programPhaseAt(records, {x: treatment.date}), "intervention");
});

test("date boundaries stay on their exact goal when a later goal shares the normalized graph key", () => {
  const c = client();
  appendParentPhaseDecision(c, sessions, {graphKey,action:"start-treatment",date:"2026-03-06"}, actor);
  const records = c.profile.graphPhaseLines[graphKey];
  const other = session("other","2026-03-07",{...goal("Other",92),goalName:"practice"});
  const charts = buildParentTrainingChartModels([...sessions,other]);
  const markers = sanitizeCustomPhaseLines({[graphKey]:records})[graphKey];
  const frozen = sanitizeClinicalSnapshot({version:1,phases:{[graphKey]:{phaseMarkers:markers}}});
  for (const config of [{phaseMarkers:markers},snapshotPhaseConfig(frozen,graphKey)]) {
    assert.equal(classify(charts[0],config).find(entry=>entry[0]==="later")[2],"intervention");
    assert.deepEqual(classify(charts[1],config),[["other","Other",null]]);
  }
});
