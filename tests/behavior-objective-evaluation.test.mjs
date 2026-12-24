import test from "node:test";
import { sanitizeBehaviors } from "../lib/behavior-objectives.mjs";
import assert from "node:assert/strict";
import { evaluateObjectives } from "../public/behavior-objective-evaluation.js";

const baseline = { value: 10, unit: "instances/session", start: "2023-12-01", end: "2023-12-31" };
const row = { id: "one", label: "STO 1", introduced: "2024-01-01", months: 3, reduction: 80, status: "Active" };
const client = { id: "c" };
const met = "Criterion met — Pending BCBA review";
const insufficient = "Insufficient data";
function history(values = [2, 2, 2]) {
  return values.flatMap((frequency, index) => [1, 8, 15, 22].map(day => {
    const date = new Date(Date.UTC(2024, index, day)).toISOString().slice(0, 10);
    return { id: date, clientId: "c", date, behaviors: [{ behaviorId: "b", frequency }] };
  }));
}
function screen(sessions, objective = row, base = baseline, today = "2024-04-15", config = {}) {
  const behavior = { id: "b", reductionObjectives: { version: 1, baseline: base, rows: [objective] } };
  return evaluateObjectives(behavior, sessions, client, config, today).get("one");
}

test("three full qualifying calendar months, independent means, true zeros and no clinical mutations", () => {
  const sessions = history([0, 2, 1]);
  sessions[4].behaviors[0].frequency = 1;
  sessions[5].behaviors[0].frequency = 3;
  const before = structuredClone({ sessions, row, baseline });
  const result = screen(sessions);
  assert.equal(result.status, met);
  assert.equal(result.start, "2024-01-01");
  assert.equal(result.end, "2024-03-31");
  assert.deepEqual(result.months.map(m => [m.average, m.count]), [[0,4],[2,4],[1,4]]);
  assert.deepEqual({ sessions, row, baseline }, before);
  assert.equal("mastered" in result || "verifiedBy" in result, false);
});

test("one failing month cannot be masked by the pooled average", () => {
  const sessions = history([0,3,0]);
  assert.equal(screen(sessions).status, "Criterion not met");
  assert.equal(screen(sessions, { ...row, months: 1 }).status, met);
});

test("sparse, missing, canceled, unrecorded and duplicate sessions cannot complete a window", () => {
  const sessions = history();
  assert.equal(screen(sessions.filter(s => !s.date.startsWith("2024-02"))).status, insufficient);
  for (const change of [{ frequency: "" }, { frequency: null }, { canceled: true }, { recorded: false },
    { status: "missing" }, { phase: "baseline" }, { behaviorId: "other" }]) {
    const partial = history();
    Object.assign(partial[4].behaviors[0], change);
    partial.push(structuredClone(partial[5]));
    const result = screen(partial);
    assert.equal(result.status, insufficient);
    assert.equal(result.months[1].count, 3);
  }
  sessions[4].status = "cancelled";
  assert.equal(screen(sessions).status, insufficient);
  assert.equal(screen(history(), row, baseline, "2024-03-31").status, insufficient);
  assert.equal(screen(history(), { ...row, introduced: "2024-01-02" }).status, insufficient);
  assert.equal(screen(history(), row, baseline, "2024-04-01",
    { phaseMarkers: [{ date: "2024-02-01", phaseType: "baseline" }] }).status, insufficient);
});

test("only graph-normalized matching units contribute, and cumulative values count once", () => {
  const sessions = history();
  assert.equal(screen(sessions, row, { ...baseline, unit: "per hour" }).status, insufficient);
  assert.equal(screen(sessions, row, null).status, insufficient);
  for (const session of sessions) {
    session.behaviors.push({ behaviorId: "b", frequency: 1, cumulative: true },
      { behaviorId: "b", frequency: 99, historicalImportMeasurementType: "percent" });
  }
  assert.equal(screen(sessions).status, met);
  assert.equal(screen(sessions, row, { ...baseline, unit: "%" }).status, "Criterion not met");
  for (const session of sessions) session.behaviors = session.behaviors.slice(-1);
  assert.equal(screen(sessions).status, insufficient);
});

test("historical decisions use frozen criteria and end at mastery, with no backdating revised criteria", () => {
  const locked = { ...row, status: "Mastered", baseline, target: 2, mastered: "2024-03-31", verifiedBy: "bcba" };
  const plan = { version: 2, baseline: { ...baseline, value: 1 }, rows: [locked, { ...row, id: "two" }] };
  const before = structuredClone(plan);
  const results = evaluateObjectives({ id: "b", reductionObjectives: plan }, history([2,2,2,9]),
    { ...client, planChangeLog: [{ type: "behavior-objectives-updated", behaviorId: "b", timestamp: "2024-04-02T12:00:00Z" }] },
    {}, "2024-05-01");
  assert.equal(results.get("one").status, met);
  assert.equal(results.get("one").end, "2024-03-31");
  assert.equal(results.get("two").status, insufficient);
  assert.match(results.get("two").reason, /revision date unavailable/);
  assert.deepEqual(plan, before);
  assert.equal(screen(history(), { ...locked, mastered: "2024-03-30" }).status, insufficient);
  assert.equal(screen(history([2,2,2,9]), row, baseline, "2024-05-01").end, "2024-03-31");
});

function persist(previous, rows, minimumSegments) {
  const objectiveEdit = { version: previous.reductionObjectives?.version ?? 0, baseline, rows, minimumSegments };
  return sanitizeBehaviors([{ ...previous, objectiveEdit }], [previous], { id: "bcba" })[0];
}

test("coverage is behavior-specific, enforced monthly and frozen for verified rows", () => {
  const first = persist({ id: "b" }, [{ ...row, wording: "Original" }]);
  const sparse = history().filter(s => !s.date.endsWith("22"));
  const result = behavior => evaluateObjectives(behavior, sparse, client, {}, "2024-04-01").get("one");
  assert.equal(result(first).minimumSegments, 4);
  assert.equal(result(first).status, insufficient);
  const rows = first.reductionObjectives.rows;
  const relaxed = persist(first, rows, 3);
  assert.equal(result(relaxed).status, met);
  assert.equal(result(first).status, insufficient);
  const verified = persist(relaxed, [{ ...rows[0], status: "Mastered", mastered: "2024-03-31", confirmed: true }], 3);
  const restored = persist(verified, [{ id: "one" }], 4);
  assert.deepEqual(restored.reductionObjectives.rows, verified.reductionObjectives.rows);
  assert.equal(result(restored).minimumSegments, 3);
  assert.equal(result(restored).status, met);
  sparse.pop();
  assert.equal(result(relaxed).status, insufficient);
  for (const invalid of [0, 1.5, 5]) assert.throws(() => persist(first, rows, invalid), /segments/);
});

test("criteria edits only reset the changed row and retain documented legacy dates", () => {
  const a = { ...row, wording: "First" };
  const b = { ...row, id: "two", wording: "Second" };
  const previous = { id: "b", reductionObjectives: { version: 1, baseline, rows: [a,b] } };
  const changed = persist(previous, [{ ...a, reduction: 50 }, b]);
  const evaluate = behavior => evaluateObjectives(behavior, history(), client, {}, "2024-04-01");
  assert.equal(evaluate(changed).get("one").status, insufficient);
  assert.equal(evaluate(changed).get("two").status, met);
  const legacy = { id: "b", reductionObjectives: { version: 3, baseline, rows: [a,b] } };
  const documented = persist(legacy, [{ ...a, documentedEffective: "2024-01-01" }, b]);
  const again = persist(documented, [a, { ...b, status: "On hold" }]);
  assert.equal(again.reductionObjectives.rows[0].revisionEffective, "2024-01-01");
  assert.equal(evaluate(again).get("one").status, met);
  assert.equal(evaluate(again).get("two").status, insufficient);
  assert.equal(again.reductionObjectives.rows[1].revisionEffective, undefined);
});
