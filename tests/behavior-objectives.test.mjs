import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeBehaviors } from "../lib/behavior-objectives.mjs";
import { objectiveTemplate, objectiveTarget, objectiveWording } from "../public/behavior-objectives.js";
import { openObjectiveEditor, screeningMessage } from "../public/behavior-objective-editor.js";

import { objectiveBaselineCandidate, objectiveSelection } from "../public/behavior-objective-evaluation.js";

const behavior = { id: "b", name: "aggression", status: "active", objectives: ["Legacy goal"] };
const baseline = { value: 10, unit: "instances/session", start: "2023-01-01", end: "2023-01-31" };
const row = { ...objectiveTemplate()[3], id: "four", introduced: "2023-02-01", wording: "Original criterion" };
const verified = { ...row, status: "Mastered", mastered: "2023-04-30", proposedEffective: "2023-02-01", confirmed: true };
function save(previous, rows, reference = baseline, version = previous.reductionObjectives?.version ?? 0) {
  const payload = { ...previous, objectiveEdit: { version, rows, baseline: reference } };
  return sanitizeBehaviors([payload], [previous], { id: "clinician", role: "bcba" }, {
    client: { id: "c", profile: { graphPhaseLines: { "behavior:b": [{ date: "2023-02-01", phaseType: "treatment" }] } } },
    sessions: [2,3,4].flatMap(month => [1,8,15,22].map(day => {
      const date = new Date(Date.UTC(2023, month-1, day)).toISOString().slice(0,10);
      return { id: date, clientId: "c", date, behaviors: [{ behaviorId: "b", frequency: 2 }] };
    }))
  })[0];
}

function visit(day, entry, extra = {}) {
  return { clientId: "c", id: String(day), date: "2023-01-" + String(day).padStart(2, "0"),
    behaviors: [{ behaviorId: "b", ...entry }], ...extra };
}
const candidate = (sessions, phaseMarkers = [], measure) =>
  objectiveBaselineCandidate(sessions, "c", "b", { phaseMarkers }, "2023-02-01", measure);

test("baseline uses the latest episode, explicit phases, valid visits and documented zeros", () => {
  const phases = [{ date:"2023-01-01", phaseType:"baseline" }, { date:"2023-01-02", phaseType:"treatment" },
    { date:"2023-01-03", phaseType:"baseline" }, { date:"2023-01-15", phaseType:"treatment" }];
  const sessions = [visit(1,{frequency:90}),visit(3,{frequency:0}),visit(4,{frequency:null}),
    visit(5,{frequency:80},{canceled:true}),visit(6,{frequency:80},{deleted:true}),
    visit(7,{frequency:80,recorded:false}),visit(8,{frequency:80},{status:"invalid"}),
    visit(9,{frequency:80,phase:"intervention",phaseDocumented:true}),visit(10,{frequency:-1}),
    visit(11,{frequency:80,measurementType:"duration"}),visit(12,{percentage:80}),
    visit(13,{frequency:20}),visit(15,{frequency:80})];
  sessions[12].behaviors.push({behaviorId:"b",frequency:18,cumulative:true});
  assert.deepEqual(candidate(sessions,phases),{...baseline,start:"2023-01-03",end:"2023-01-13",sessionCount:2,source:"graph"});
  assert.equal(candidate(sessions,[phases[3]]),null);
  assert.equal(candidate(sessions,[...phases,{date:"2023-01-03",phaseType:"treatment"}]),null);
});

test("unsupported and ambiguous observations do not supply a baseline or dilute percentage data", () => {
  const sessions = [visit(1,{phase:"baseline",frequency:50},{historicalImport:true}),
    visit(2,{phase:"baseline",duration:22}),visit(3,{phase:"baseline",frequency:""}),
    visit(4,{phase:"baseline",percentage:101})];
  assert.equal(candidate(sessions),null);
  sessions.push(visit(5,{phase:"baseline",percentage:60}));
  assert.equal(candidate(sessions),null);
  assert.deepEqual(candidate(sessions, [], "percentage"),{value:60,unit:"%",start:"2023-01-05",end:"2023-01-05",sessionCount:1,source:"graph"});
});

test("acceptance rejects stale observations and preserves frozen mastery and custom wording", () => {
  const previous = save(save(behavior,[row]),[verified,{...row,id:"active"}]);
  const sessions = [visit(1,{phase:"baseline",frequency:6})];
  const edit = {version:2,baseline:candidate(sessions),rows:[{id:"four"},{...row,id:"active"}]};
  const submit = () => sanitizeBehaviors([{...previous,objectiveEdit:edit}],[previous],{id:"clinician"},
    {client:{id:"c",profile:{}},sessions})[0].reductionObjectives;
  assert.throws(submit,/accept the calculated baseline/);
  edit.acceptBaseline = true;
  const saved = submit();
  assert.deepEqual(saved.rows[0],previous.reductionObjectives.rows[0]);
  assert.deepEqual(saved.rows[0].baseline,baseline);
  assert.equal(saved.rows[1].wording,row.wording);
  assert.deepEqual(saved.baseline,edit.baseline);
  sessions.push(visit(2,{phase:"baseline",frequency:2}));
  assert.throws(submit,/Baseline data changed/);
});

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
    "The client will demonstrate a reduction of at least 80% in the average frequency of aggression from baseline, maintaining an average of no more than 2.00 instances per session across 3 consecutive months.");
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
  const saved = save(save(behavior, [row]), [{ ...verified, verifiedBy: "other" }]).reductionObjectives.rows[0];
  assert.equal(saved.verifiedBy, "clinician");
  assert.ok(Date.parse(saved.verifiedAt));
  assert.equal(saved.mastered, "2023-04-30");
  assert.equal(saved.target, 2);
});

test("verified decisions survive revised criteria, changed baselines, retirement and stale plan saves", () => {
  const first = save(save(behavior, [row]), [verified]);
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

test("two-decimal objective wording leaves threshold precision intact", () => {
  const base = {...baseline,value:10.33333};
  assert.match(objectiveWording(behavior.name,base,row),/no more than 2\.07 instances per session/);
  assert.equal(objectiveTarget(base,row.reduction),2.066666);
});
test("screening messages distinguish incomplete intervals, coverage, performance and review", () => {
  const month = {covered:true};
  const result = {status:"Pending",start:"2024-01-01",months:[month]};
  assert.match(screeningMessage(result,3),/Incomplete intervals/);
  assert.match(screeningMessage({...result,months:[{covered:false}]},1),/Insufficient coverage/);
  assert.match(screeningMessage({...result,earlier:[{date:result.start,reason:"Above target"}]},1),/Above target/);
  assert.match(screeningMessage({...result,suggested:"2024-01-31"},1),/Pending BCBA review/);
});

test("explicit measurement separates imported percentage, native frequency and documented time units", () => {
  const sessions = [
    visit(1,{phase:"baseline",frequency:12,historicalImportMeasurementType:"percentage"}),
    visit(2,{phase:"baseline",frequency:0,percentage:8,duration:"10 seconds"}),
    visit(3,{phase:"baseline",frequency:4,duration:"2 min"}),
    visit(4,{phase:"baseline",duration:"300"}),
    visit(5,{phase:"baseline",duration:0,durationUnit:"seconds"}),
    visit(6,{phase:"baseline",duration:"12 min",durationUnit:"seconds"}),
    visit(7,{phase:"baseline",duration:"5 seconds"},{noteStatus:"draft"})
  ];
  const original = structuredClone(sessions);
  assert.equal(candidate(sessions).value,2);
  assert.equal(candidate(sessions,[],"percentage").value,10);
  assert.equal(candidate([sessions[0]]),null);
  assert.equal(candidate(sessions,[],"seconds/session").value,5);
  assert.equal(candidate(sessions,[],"minutes/session").value,2);
  assert.equal(candidate(sessions,[],"duration"),null);
  assert.deepEqual(sessions,original);
});

test("saved measures require a BCBA revision, validate the matching graph and preserve historical decisions", () => {
  const previous = save(save(behavior,[row]),[verified,{ ...row, id:"next" }]);
  const old = structuredClone(previous.reductionObjectives);
  const sessions = [visit(1,{phase:"baseline",frequency:1,percentage:60})];
  const edit = {version:old.version, measurementType:"percentage", measurementUnit:"%",
    baseline:candidate(sessions,[],"percentage"),acceptBaseline:true, rows:old.rows};
  const submit = (role="bcba") => sanitizeBehaviors([{...previous,objectiveEdit:edit}],[previous],{id:"u",role},
    {client:{id:"c",profile:{}},sessions})[0].reductionObjectives;
  assert.throws(()=>submit(),/confirm a measurement revision/);
  edit.confirmMeasurementRevision = true;
  assert.throws(()=>submit("admin"),/BCBA/);
  const next = submit();
  assert.equal(next.measurementType,"percentage");
  assert.equal(next.baseline.value,60);
  assert.deepEqual(next.rows[0],old.rows[0]);
  assert.ok(next.rows[1].revisionEffective);
  assert.deepEqual(previous.reductionObjectives,old);
  edit.baseline = candidate(sessions);
  assert.throws(()=>submit(),/baseline unit/);
  edit.baseline = {...edit.baseline, unit:"%"};
  assert.throws(()=>submit(),/Baseline data changed/);
  assert.equal(objectiveSelection({baseline:{unit:"%"}}).type,"percentage");
  assert.equal(objectiveSelection({}).type,"frequency");
  edit.baseline = null;
  assert.equal(objectiveSelection(submit()).type,"percentage");
});

test("new objectives need BCBA authorization and duration units survive saving without a baseline", () => {
  const objectiveEdit = {version:0,measurementType:"duration",measurementUnit:"minutes/session",rows:[row]};
  const submit = role => sanitizeBehaviors([{...behavior,objectiveEdit}],[behavior],{role})[0].reductionObjectives;
  assert.throws(()=>submit("admin"),/BCBA/);
  const saved = submit("bcba");
  assert.deepEqual(objectiveSelection(saved),{type:"duration",unit:"minutes/session"});
  assert.equal(saved.baseline,null);
  objectiveEdit.measurementUnit = "instances/session";
  assert.throws(()=>submit("bcba"),/baseline unit/);
});
