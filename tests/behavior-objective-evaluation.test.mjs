import test from "node:test";
import { sanitizeBehaviors } from "../lib/behavior-objectives.mjs";
import assert from "node:assert/strict";
import { objectiveTemplate } from "../public/behavior-objectives.js";
import { evaluateObjectives, objectiveProgression, objectiveSchedule } from "../public/behavior-objective-evaluation.js";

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
  return sanitizeBehaviors([{ ...previous, objectiveEdit }], [previous], { id: "bcba", role: "bcba" },
    { client: { ...client, profile: { graphPhaseLines: { "behavior:b": [{ date: "2024-01-01", phaseType: "treatment" }] } } },
      sessions: history() })[0];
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
  const verified = persist(relaxed, [{ ...rows[0], status: "Mastered", mastered: "2024-03-31", proposedEffective: "2024-01-01", confirmed: true }], 3);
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

const transition = { phaseType: "treatment", date: "2024-01-01", source: "user" };
function sequence() {
  return { id: "b", reductionObjectives: { version: 1, minimumSegments: 4, baseline,
    rows: objectiveTemplate().map(r => ({ ...r, id: r.label, introduced: "", wording: r.label, revisionEffective: null })) } };
}
function progress(behavior, sessions, lines = [transition]) {
  return objectiveProgression(behavior, sessions, client, { phaseMarkers: lines }, "2025-07-01");
}
function confirm(behavior, sessions, index, changes = {}, role = "bcba") {
  const plan = behavior.reductionObjectives;
  const score = progress(behavior, sessions).get(plan.rows[index].id);
  const rows = plan.rows.map((r,i) => i !== index ? r : { ...r, status: "Mastered",
    proposedEffective: score.effective, mastered: score.suggested, confirmed: true, ...changes });
  return sanitizeBehaviors([{ ...behavior, objectiveEdit: { ...plan, rows } }], [behavior],
    { id: "clinician", role }, { client: { id: "c", profile: { graphPhaseLines: { "behavior:b": [transition] } } }, sessions })[0];
}

test("six BCBA confirmations unlock six distinct earliest full periods and freeze each decision", () => {
  const sessions = history(Array(18).fill(0)).reverse();
  const original = structuredClone(sessions);
  let behavior = sequence();
  const dates = ["2024-03-31","2024-06-30","2024-09-30","2024-12-31","2025-03-31","2025-06-30"];
  const before = Date.now();
  for (const [i,date] of dates.entries()) {
    const scores = [...progress(behavior, sessions).values()];
    assert.equal(scores[i].effective, dates[i-1] || transition.date);
    assert.equal(scores[i].status, met);
    assert.equal(scores[i].suggested, date);
    assert.ok(scores.slice(i+1).every(s => s.status === "Pending" && !s.suggested && !s.effective));
    const frozen = structuredClone(behavior.reductionObjectives.rows.slice(0,i));
    behavior = confirm(behavior, sessions, i);
    const rows = behavior.reductionObjectives.rows;
    assert.deepEqual(rows.slice(0,i),frozen);
    assert.equal(rows[i].introduced,"");
    assert.equal(rows[i].mastered,date);
    assert.equal(rows[i].effectiveDate,scores[i].effective);
    assert.equal(rows[i].treatmentStart,transition.date);
    assert.ok(Date.parse(rows[i].verifiedAt) >= before && Date.parse(rows[i].verifiedAt) <= Date.now());
  }
  assert.ok([...progress(behavior, []).values()].every(s => s.status === "Mastered"));
  assert.deepEqual(sessions,original);
});

test("missing evidence, stale dates, reordered objectives and unauthorized confirmation cannot advance", () => {
  const b = sequence();
  const sessions = history();
  assert.throws(() => confirm(b,sessions,1,{mastered:"2024-03-31"}),/predecessors/);
  assert.throws(() => confirm(b,sessions,0,{proposedEffective:"2023-12-01"}),/qualifying/);
  assert.throws(() => confirm(b,sessions,0,{confirmed:false}),/Verify/);
  assert.throws(() => confirm(b,sessions,0,{},"admin"),/BCBA/);
  assert.throws(() => confirm(b,sessions,0,{months:1}),/unchanged/);
  const plan = b.reductionObjectives;
  assert.throws(() => sanitizeBehaviors([{...b,objectiveEdit:{...plan,rows:[...plan.rows].reverse()}}],[b]),/order/);
  for (const change of [{frequency:null},{measurementType:"duration"},{phase:"baseline"},{canceled:true}]) {
    const sparse = history();
    Object.assign(sparse[0].behaviors[0],change);
    assert.ok([...progress(b,sparse).values()].every(s => s.status === "Pending"));
    assert.throws(() => confirm(b,sparse,0,{mastered:"2024-03-31"}),/qualifying/);
  }
  assert.equal(progress(b,sessions,[]).get("STO 1").suggested,"");
});

test("corrections, individual criteria, manual dates and historical decisions constrain the next run", () => {
  const b = sequence();
  const [first,second] = b.reductionObjectives.rows;
  const sessions = history([0,5,2,2,2,2]);
  Object.assign(first,{months:2,reduction:80});
  const corrected = [{...transition,date:"2024-02-12"}];
  const score = progress(b,sessions,corrected).get(first.id);
  assert.equal(score.effective,"2024-02-12");
  assert.equal(score.start,"2024-03-12");
  assert.equal(score.suggested,"2024-05-11");
  first.introduced = "2024-04-01";
  assert.equal(progress(b,sessions).get(first.id).suggested,"2024-05-31");
  assert.equal(first.introduced,"2024-04-01");
  Object.assign(first,{status:"Mastered",verifiedBy:"clinician",mastered:"2024-05-01"});
  second.months = 1;
  const next = progress(b,sessions).get(second.id);
  assert.equal(next.effective,"2024-05-01");
  assert.equal(next.start,"2024-05-02");
  assert.equal(next.suggested,"2024-06-01");
  first.mastered = "";
  assert.equal(progress(b,sessions).get(second.id).suggested,"");
});

function anchoredVisits(starts, offsets = [0,7,14,21]) {
  return starts.flatMap(start => offsets.map(offset => {
    const date = new Date(Date.parse(start) + offset * 86400000).toISOString().slice(0,10);
    return { id:date, clientId:"c", date, behaviors:[{behaviorId:"b",frequency:0}] };
  }));
}

test("June 4 screening uses three complete anniversary intervals with independent coverage", () => {
  const b = sequence();
  const dates = ["2024-06-04","2024-07-04","2024-08-04"];
  const sessions = anchoredVisits(dates);
  const config = {phaseMarkers:[{...transition,date:dates[0]}]};
  const score = (today="2024-09-04") => objectiveProgression(b,sessions,client,config,today).get("STO 1");
  assert.equal(score("2024-09-03").suggested,"");
  assert.deepEqual(score().months.map(m=>[m.date,m.end,m.average,m.count,m.segments]),[
    ["2024-06-04","2024-07-03",0,4,4],["2024-07-04","2024-08-03",0,4,4],["2024-08-04","2024-09-03",0,4,4]
  ]);
  assert.equal(score().suggested,"2024-09-03");
  sessions[7].behaviors[0].frequency = null;
  sessions.push(...anchoredVisits(["2024-07-04"],[1,2]));
  assert.equal(score().suggested,"");
  assert.deepEqual(score().months.map(m=>[m.count,m.covered]),[[4,true],[5,false],[4,true]]);
  b.reductionObjectives.minimumSegments = 3;
  assert.equal(score().suggested,"2024-09-03");
  b.reductionObjectives.minimumSegments = 4;
  sessions.push(...anchoredVisits(["2024-08-03"],[0]));
  assert.equal(score().suggested,"2024-09-03");
});

test("month-end anniversaries clamp independently across leap and non-leap February", () => {
  for (const [start,second,third,end] of [
    ["2024-01-31","2024-02-29","2024-03-31","2024-04-29"],
    ["2025-01-31","2025-02-28","2025-03-31","2025-04-29"],
    ["2024-02-29","2024-03-29","2024-04-29","2024-05-28"],
    ["2024-11-30","2024-12-30","2025-01-30","2025-02-27"]
  ]) {
    const dates = [start,second,third];
    const result = progress(sequence(),anchoredVisits(dates),[{...transition,date:start}]).get("STO 1");
    assert.deepEqual(result.months.map(m=>m.date),dates);
    assert.equal(result.suggested,end);
    assert.ok(result.months.every(m=>m.count===4 && m.covered));
  }
});

test("a verified midmonth decision owns its last day and never contributes to the successor", () => {
  const b = sequence();
  const [first,second] = b.reductionObjectives.rows;
  Object.assign(first,{status:"Mastered",verifiedBy:"bcba",verifiedAt:"2025-02-01T14:00:00Z",
    mastered:"2024-09-03",effectiveDate:"2024-06-04",qualifyingStart:"2024-06-04",qualifyingEnd:"2024-09-03"});
  const original = structuredClone(first);
  const sessions = anchoredVisits(["2024-09-04","2024-10-04","2024-11-04"]);
  sessions.push(...anchoredVisits(["2024-09-03"],[0]));
  sessions.at(-1).behaviors[0].frequency = 100;
  const next = progress(b,sessions).get(second.id);
  assert.equal(next.effective,first.mastered);
  assert.equal(next.start,"2024-09-04");
  assert.equal(next.suggested,"2024-12-03");
  assert.equal(next.months[0].count,4);
  assert.equal(next.months[0].average,0);
  sessions.shift();
  assert.equal(progress(b,sessions).get(second.id).suggested,"");
  assert.deepEqual(first,original);
});

test("historical screening explains the first numerical run without inventing an introduction or crediting earlier dates", () => {
  const b = sequence();
  const row = b.reductionObjectives.rows[0];
  const config = {phaseMarkers:[{...transition,date:"2024-06-04"}]};
  const visits = anchoredVisits(["2024-06-04","2024-07-04","2026-06-04","2026-07-04","2026-08-04"]);
  visits[0].behaviors[0].frequency = 40;
  visits[4].canceled = true;
  const score = () => objectiveProgression(b,visits,client,config,"2026-12-29").get(row.id);
  const first = score();
  assert.equal(first.effective,"2024-06-04");
  assert.equal(first.earlier.length,24);
  assert.equal(first.earlier[0].reason,"Above target");
  assert.equal(first.earlier[0].average,10);
  assert.equal(first.earlier[1].reason,"Insufficient coverage");
  assert.equal(first.earlier[1].segments,3);
  assert.equal(first.earlier[2].average,null);
  assert.equal(first.start,"2026-06-04");
  assert.equal(first.suggested,"2026-09-03");
  assert.equal(row.introduced,"");
  row.introduced = "2026-12-28";
  const blocked = score();
  assert.equal(blocked.effective,"2024-06-04");
  assert.equal(blocked.status,"Pending");
  assert.equal(blocked.suggested,"");
  assert.deepEqual(blocked.excludedPeriod,{date:"2026-06-04",end:"2026-09-03"});
  assert.equal(row.introduced,"2026-12-28");
  assert.throws(()=>confirm(b,visits,0,{mastered:"2026-09-03"}),/on or after introduction/);
});

test("later documentation cannot replace the proposed predecessor date or credit a partial interval", () => {
  const b = sequence();
  const [first,second] = b.reductionObjectives.rows;
  Object.assign(first,{status:"Mastered",verifiedBy:"bcba",mastered:"2024-09-03"});
  second.introduced = "2024-09-20";
  const visits = anchoredVisits(["2024-09-04","2024-10-04","2024-11-04","2024-12-04"]);
  const next = progress(b,visits).get(second.id);
  assert.equal(next.effective,"2024-09-03");
  assert.equal(next.start,"2024-10-04");
  assert.equal(next.suggested,"2025-01-03");
  assert.equal(second.introduced,"2024-09-20");
});

test("start dates for new and legacy rows use only a treatment boundary or reliable confirmed mastery", () => {
  const b = sequence();
  const config = { phaseMarkers:[transition] };
  const schedule = () => objectiveSchedule(b, null, client, config, "2025-07-01");
  const plan = b.reductionObjectives;
  plan.rows = [];
  assert.equal(schedule().nextStart,transition.date);
  const historical = { ...row, introduced:"2023-12-15", status:"Mastered", verifiedBy:"bcba",
    verifiedAt:"2025-01-15T12:00:00Z", mastered:"2024-04-03" };
  plan.rows.push(historical);
  const original = structuredClone(plan);
  assert.equal(schedule().evaluations.get(row.id).effective,transition.date);
  assert.equal(schedule().nextStart,historical.mastered);
  assert.deepEqual(plan,original);
  plan.rows.push({ ...row, id:"two", introduced:"2024-05-01" });
  assert.equal(schedule().evaluations.get("two").effective,historical.mastered);
  assert.equal(schedule().evaluations.get("two").suggested,"");
  assert.equal(schedule().nextStart,"");
  historical.verifiedBy = "";
  assert.equal(schedule().evaluations.get("two").effective,"");
});

test("progression and interval evidence use only the selected measurement and time unit", () => {
  const sessions = history();
  for (const session of sessions) Object.assign(session.behaviors[0],{percentage:95,duration:"1 minute"});
  function score(measurementType, unit) {
    const b = sequence();
    Object.assign(b.reductionObjectives,{measurementType,measurementUnit:unit,baseline:{...baseline,unit}});
    return progress(b,sessions).get("STO 1");
  }
  assert.equal(score("frequency","instances/session").suggested,"2024-03-31");
  assert.equal(score("percentage","%").suggested,"");
  assert.equal(score("percentage","%").earlier[0].average,95);
  assert.equal(score("duration","minutes/session").months[0].average,1);
  assert.equal(score("duration","seconds/session").months[0].count,0);
  assert.equal(score("percentage","instances/session").suggested,"");
  sessions[0].behaviors[0] = {behaviorId:"b",frequency:1,historicalImportMeasurementType:"percentage"};
  assert.equal(score("frequency","instances/session").suggested,"");
});
