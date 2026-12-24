import test from "node:test";
import assert from "node:assert/strict";
import { appendBehaviorPhaseDecision, validateManagedPhaseEdit } from "../lib/program-phase-workflow.mjs";
import { behaviorLevels, behaviorDecisionDates } from "../public/report-behavior-levels.js";
import { deriveProgramPhases } from "../public/charts.js";
import { sanitizeClinicalSnapshot, snapshotPhaseConfig } from "../public/report-snapshot.js";
import { sanitizeCustomPhaseLines } from "../public/report-utils.js";

const key = "behavior:b";
const actor = { id: "clinician", role: "bcba" };
const sessions = [0, 4, 8, 2].map((frequency,i) => ({
  id: String(i), clientId: "c", date: "2025-01-0" + (i+1),
  behaviors: [{behaviorId:"b", frequency, phase:["", "intervention", "baseline", "treatment"][i]}]
}));
const points = sessions.map(s=>({...s.behaviors[0], x:s.date, y:s.behaviors[0].frequency}));
const payload = {graphKey:key, action:"start-treatment", date:sessions[1].date, confirmed:true};
const makeClient = () => ({id:"c",behaviors:[{id:"b"}],profile:{}});
const phases = config => deriveProgramPhases([{points}], {graphType:"behavior",...config})[0].points.map(p=>p.effectiveProgramPhase);
for (const baselineBefore of [true,false]) test("explicit historical baseline choice " + baselineBefore + " survives snapshot and matches graph",()=>{
  const client = makeClient(), before = structuredClone(sessions);
  const record = appendBehaviorPhaseDecision(client,sessions,{...payload,baselineBefore},actor);
  assert.equal(record.decidedBy,actor.id);
  const config = {phaseMarkers:sanitizeCustomPhaseLines(client.profile.graphPhaseLines)[key]};
  const snapshot = sanitizeClinicalSnapshot({version:1, phases:{[key]:config}});
  const frozen = snapshotPhaseConfig(snapshot,key);
  for (const source of [config,frozen]) {
    assert.deepEqual(phases(source),[baselineBefore?"baseline":null,"intervention","baseline","intervention"]);
    const rows=behaviorLevels(sessions,"2025-01-04",new Map([["b",source]])).get("b");
    assert.deepEqual(rows.map(r=>r.count),baselineBefore?[2,0,2,2]:[1,0,3,3]);
    assert.equal(rows[0].average,baselineBefore?"4.0":"8.0");
  }
  assert.deepEqual(sessions,before);
  assert.throws(()=>appendBehaviorPhaseDecision(client,sessions,{...payload,baselineBefore},actor),{status:409});
  assert.throws(()=>validateManagedPhaseEdit(client,{}),{status:409});
  assert.throws(()=>validateManagedPhaseEdit(client,{[key]:[{...record,baselineBefore:!baselineBefore}]}),{status:409});
});

test("decisions require a known behavior, explicit consent, clinical access and eligible dates",()=>{
  const invalid = [...sessions, {id:"x",clientId:"c",date:"2025-01-05",status:"canceled",behaviors:[{behaviorId:"b",frequency:7}]},
    {id:"y",clientId:"c",date:"2025-01-06",behaviors:[{behaviorId:"b",frequency:null}]}];
  assert.deepEqual(behaviorDecisionDates(invalid,"c","b"),sessions.map(s=>s.date));
  const client=makeClient();
  for (const override of [{baselineBefore:undefined},{confirmed:false},{date:"2025-01-05"},{date:"2025-01-06"},{graphKey:"behavior:overview"}]) {
    assert.throws(()=>appendBehaviorPhaseDecision(client,invalid,{...payload,baselineBefore:false,...override},actor));
  }
  assert.throws(()=>appendBehaviorPhaseDecision(client,invalid,{...payload,baselineBefore:false},{role:"rbt"}),{status:403});
  assert.deepEqual(client,makeClient());
});

test("explicit baseline and subsequent changes append in order without modifying decisions",()=>{
  const client=makeClient();
  const add=(date, action)=>appendBehaviorPhaseDecision(client,sessions,{...payload,date,action,baselineBefore:false},actor);
  const first=structuredClone(add(sessions[0].date,"start-baseline"));
  add(sessions[1].date,"start-treatment");
  add(sessions[2].date,"start-baseline");
  const records=client.profile.graphPhaseLines[key];
  assert.equal(records.length,3);
  assert.deepEqual(records[0],first);
  assert.deepEqual(phases({phaseMarkers:records}),["baseline","intervention","baseline","intervention"]);
  const annotation={id:"a",label:"Setting change",date:sessions[3].date,phaseType:"environmental"};
  assert.doesNotThrow(()=>validateManagedPhaseEdit(client,{[key]:[...records,annotation]},key));
  assert.throws(()=>validateManagedPhaseEdit(client,{[key]:[...records,{...annotation,label:"Baseline"}]},key),{status:409});
});

test("legacy lines do not establish baseline until confirmed and remain intact",()=>{
  const client=makeClient();
  const legacy={phaseType:"treatment",source:"user",id:"old",date:payload.date};
  client.profile.graphPhaseLines={[key]:[legacy]};
  assert.equal(phases({treatmentPhaseLine:legacy})[0],null);
  const record=appendBehaviorPhaseDecision(client,sessions,{...payload,baselineBefore:true},actor);
  assert.equal(phases({treatmentPhaseLine:legacy,phaseMarkers:[record]})[0],"baseline");
  assert.deepEqual(client.profile.graphPhaseLines[key],[legacy,record]);
});

const correction = (record, changes = {}) => ({ graphKey: key, action: "correct-decision", decisionId: record.id,
  phase: "treatment", baselineBefore: false, date: record.date, confirmed: true, reason: "Reviewed original phase dates", ...changes });

test("correction replaces the active boundary and preserves explicit observations, historical levels and prior decisions", () => {
  const client = makeClient();
  const original = appendBehaviorPhaseDecision(client, sessions, { ...payload, baselineBefore: true }, actor);
  const marker = { id: "event", phaseType: "environmental", label: "Setting change", date: sessions[2].date };
  client.profile.graphPhaseLines[key].push(marker);
  const config = () => ({ phaseMarkers: client.profile.graphPhaseLines[key] });
  const snapshot = sanitizeClinicalSnapshot({version:1, phases:{[key]:config()}});
  const before = structuredClone({ sessions, snapshot, original });
  const now = "2026-01-14T13:14:15.000Z";
  const change = appendBehaviorPhaseDecision(client, sessions,
    correction(original, { date: sessions[2].date, decidedAt: original.date, decidedBy: "wrong" }), actor, now);
  assert.deepEqual(change.replaced, [before.original]);
  assert.equal(change.corrected.decidedBy, actor.id);
  assert.equal(change.corrected.decidedAt, now);
  assert.equal(change.corrected.date, sessions[2].date);
  assert.equal(change.corrected.sessionId, "");
  assert.equal(config().phaseMarkers.length, 2);
  assert.ok(config().phaseMarkers.includes(marker));
  assert.deepEqual(phases(config()), [null,null,"baseline","intervention"]);
  const frozen = snapshotPhaseConfig(snapshot,key);
  assert.deepEqual(phases(frozen),["baseline","intervention","baseline","intervention"]);
  const average = config => behaviorLevels(sessions, sessions.at(-1).date, new Map([["b",config]])).get("b")[0].average;
  assert.equal(average(frozen), "4.0");
  assert.equal(average(config()), "8.0");
  assert.throws(() => appendBehaviorPhaseDecision(client,sessions,correction(original),actor), {status:409});
  const updated = appendBehaviorPhaseDecision(client, sessions,
    correction(change.corrected,{phase:"baseline", date:sessions[0].date}),actor);
  assert.deepEqual(updated.replaced,[change.corrected]);
  assert.deepEqual(phases(config()),["baseline","baseline","baseline","intervention"]);
  assert.deepEqual({ sessions, snapshot, original }, before);
  assert.throws(() => validateManagedPhaseEdit(client, {[key]: [original,marker]}, key), {status:409});
});

test("corrections require permission, confirmation, reason and a nonconflicting eligible date", () => {
  const client = makeClient();
  const records = sessions.slice(0,3).map((session,i) => appendBehaviorPhaseDecision(client,sessions,
    {...payload,date:session.date,action:i===1?"start-treatment":"start-baseline",baselineBefore:false},actor));
  const before = structuredClone(client);
  const proposed = changes => correction(records[1], {phase:"baseline",...changes});
  for (const invalid of [{confirmed:false},{reason:"  "},{phase:"other"},{phase:"treatment"},
    {date:sessions[0].date},{date:sessions[2].date},{date:sessions[3].date},
    {phase:"treatment",baselineBefore:true},{baselineBefore:true},{decisionId:"missing"}]) {
    assert.throws(() => appendBehaviorPhaseDecision(client,sessions,proposed(invalid),actor));
  }
  for (const date of ["2999-01-01","2025-01-05","2025-02-30"]) {
    assert.throws(() => appendBehaviorPhaseDecision(client,sessions,correction(records[2],{date}),actor));
  }
  assert.throws(() => appendBehaviorPhaseDecision(client,sessions,proposed({}),{role:"rbt"}), {status:403});
  assert.deepEqual(client,before);
  const result = appendBehaviorPhaseDecision(client,sessions,correction(records[2],{
    phase:"baseline",date:sessions[3].date
  }),actor);
  const middle = appendBehaviorPhaseDecision(client,sessions,correction(records[1],{date:sessions[2].date}),actor);
  assert.deepEqual(client.profile.graphPhaseLines[key], [records[0],middle.corrected,result.corrected]);
});

test("correcting a confirmed legacy boundary retains both source records in history and one active decision", () => {
  const client = makeClient();
  const legacy = {id:"legacy",date:payload.date,phaseType:"treatment",label:"Treatment",source:"user"};
  client.profile.graphPhaseLines = {[key]:[legacy]};
  const decision = appendBehaviorPhaseDecision(client,sessions,{...payload,baselineBefore:false},actor);
  const change = appendBehaviorPhaseDecision(client,sessions,correction(decision,{baselineBefore:true}),actor);
  assert.deepEqual(change.replaced,[legacy,decision]);
  assert.deepEqual(client.profile.graphPhaseLines[key],[change.corrected]);
  assert.equal(phases({phaseMarkers:client.profile.graphPhaseLines[key]})[0],"baseline");
});
