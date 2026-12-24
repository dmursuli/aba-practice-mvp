import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeBehaviors } from "../lib/behavior-objectives.mjs";
import { objectiveTemplate, objectiveTarget, objectiveWording } from "../public/behavior-objectives.js";
import { openObjectiveEditor } from "../public/behavior-objective-editor.js";

const behavior = { id: "b", name: "aggression", status: "active", objectives: ["Legacy goal"] };
const baseline = { value: 10, unit: "instances/session", start: "2023-01-01", end: "2023-01-31" };
const row = { ...objectiveTemplate()[3], id: "four", introduced: "2023-02-01", wording: "Original criterion" };
const verified = { ...row, status: "Mastered", mastered: "2023-05-01", confirmed: true };
function save(previous, rows, reference = baseline, version = previous.reductionObjectives?.version ?? 0) {
  const payload = { ...previous, objectiveEdit: { version, rows, baseline: reference } };
  return sanitizeBehaviors([payload], [previous], { id: "clinician" })[0];
}

test("objectives are opt-in and the template calculates limits only from documented values", () => {
  assert.equal(typeof openObjectiveEditor, "function");
  assert.deepEqual(sanitizeBehaviors([behavior], [behavior]), [behavior]);
  assert.deepEqual(objectiveTemplate().map(r => [r.label, r.reduction, r.months]), [
    ["STO 1",20,3], ["STO 2",40,3], ["STO 3",60,3], ["STO 4",80,3], ["STO 5",95,3], ["LTO",100,3]
  ]);
  assert.equal(objectiveTarget(null, 80), null);
  assert.equal(objectiveTarget({ value: 0 }, 80), 0);
  assert.equal(objectiveTarget(baseline, 95), 0.5);
  assert.equal(objectiveTarget(baseline, 100), 0);
  assert.equal(objectiveWording(behavior.name, baseline, row),
    "The client will demonstrate a reduction of at least 80% in the average frequency of aggression from baseline, maintaining an average of no more than 2 instances per session across 3 consecutive months.");
  assert.doesNotMatch(objectiveWording(behavior.name, null, row), /no more than/);
});

test("plan saves persist edited criteria, custom wording and legacy objectives without inferring mastery", () => {
  const first = save(behavior, [row], null);
  assert.equal(first.reductionObjectives.baseline, null);
  const changed = { ...row, reduction: 70, months: 2, status: "On hold", wording: "Edited criterion" };
  const updated = save(first, [changed, { ...row, id: "new", status: "Discontinued" }]);
  const { revisionEffective, ...edited } = updated.reductionObjectives.rows[0];
  assert.match(revisionEffective, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(edited, { ...changed, generated: false });
  assert.equal(updated.reductionObjectives.rows[1].status, "Discontinued");
  assert.deepEqual(updated.objectives, behavior.objectives);
  assert.deepEqual(updated.reductionObjectives.baseline, baseline);
  assert.equal(updated.objectiveEdit, undefined);
  assert.throws(() => save(updated, [row], baseline, 1), /changed/);
  assert.throws(() => save(first, [{ ...row, reduction: 101 }]), /reduction/);
  assert.throws(() => save(first, [row], { ...baseline, value: null }), /baseline/);
});

test("clinician confirmation and a valid explicit date are required for historical mastery", () => {
  for (const change of [{ confirmed: false }, { confirmed: "yes" }, { mastered: "" },
    { mastered: "2023-02-29" }, { mastered: "2023-01-01" }, { mastered: "2999-01-01" }]) {
    assert.throws(() => save(behavior, [{ ...verified, ...change }]), /Verify mastery/);
  }
  const saved = save(behavior, [{ ...verified, verifiedBy: "other" }]).reductionObjectives.rows[0];
  assert.equal(saved.verifiedBy, "clinician");
  assert.ok(Date.parse(saved.verifiedAt));
  assert.equal(saved.mastered, "2023-05-01");
  assert.equal(saved.target, 2);
});

test("verified decisions survive revised criteria, changed baselines, retirement and stale plan saves", () => {
  const first = save(behavior, [verified]);
  const history = structuredClone(first.reductionObjectives.rows[0]);
  const revised = { ...row, wording: "New criterion", reduction: 90, months: 4 };
  const next = save(first, [revised, { ...revised, id: "revision" }], { ...baseline, value: 20 });
  assert.deepEqual(next.reductionObjectives.rows[0], history);
  assert.equal(next.reductionObjectives.rows[1].wording, "New criterion");
  const retired = sanitizeBehaviors([{ ...behavior, status: "inactive" }], [next])[0];
  assert.deepEqual(retired.reductionObjectives, next.reductionObjectives);
  assert.throws(() => save(next, []), /Discontinue/);
  assert.throws(() => sanitizeBehaviors([], [next]), /missing/);
});
