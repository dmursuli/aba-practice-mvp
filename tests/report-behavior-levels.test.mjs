import test from "node:test";
import assert from "node:assert/strict";
import { behaviorWindows, behaviorLevels, behaviorNarrative } from "../public/report-behavior-levels.js";
import { reportSessionRecords } from "../public/report-utils.js";

const end = "2024-08-31";
const observation = (frequency, fields = {}) => ({ behaviorId: "a", phase: "treatment", frequency, ...fields });
const session = (id, date, ...behaviors) => ({ id, clientId: "c", date, behaviors });
function levels(sessions, config = {}) {
  const records = reportSessionRecords(sessions, "c");
  return behaviorLevels(records, end, new Map([["a", config], ["b", {}]]));
}
const values = rows => rows.map(row => [row.count, row.average]);

test("calendar cutoffs align month ends and include exactly 28 days across leap day", () => {
  const ranges = date => behaviorWindows(date).slice(1).map(r => [r.start, r.end]);
  assert.deepEqual(ranges(end), [
    ["2023-09-01", "2024-02-29"], ["2024-03-01", end], ["2024-08-04", end]
  ]);
  assert.deepEqual(ranges("2024-03-10"), [
    ["2023-03-11", "2023-09-10"], ["2023-09-11", "2024-03-10"], ["2024-02-12", "2024-03-10"]
  ]);
  assert.deepEqual(ranges("2024-02-29"), [
    ["2023-03-01", "2023-08-31"], ["2023-09-01", "2024-02-29"], ["2024-02-02", "2024-02-29"]
  ]);
  assert.equal(behaviorWindows("2023-02-29"), null);
});

test("independent session means include both boundaries and ignore subsequent data", () => {
  const sessions = ["2023-08-31","2023-09-01","2024-02-29","2024-03-01","2024-08-03","2024-08-04",end]
    .map((date, i) => session(String(i), date, observation([90,4,6,4,3,0,2][i])));
  sessions.push(session("base","2020-01-01",observation(8,{phase:"baseline"})),
    session("base2",end,observation(0,{phase:"baseline"})));
  const before = levels(sessions).get("a");
  assert.deepEqual(values(before), [[2,"4.0"],[2,"5.0"],[4,"2.3"],[2,"1.0"]]);
  assert.match(behaviorNarrative("A",before), /lower than both six-month averages/);
  sessions.push(session("later","2024-09-01",observation(99),observation(100,{phase:"baseline"})));
  assert.deepEqual(levels(sessions).get("a"), before);
});

test("identity, cumulative corrections, distinct visits, withdrawals and units", () => {
  const sessions = [
    session("visit",end,observation(3,{observationId:"one"}),observation(3,{observationId:"one"}),
      observation(2,{observationId:"two"}),observation(50,{measurementType:"duration"}),
      observation(0,{behaviorId:"b"})),
    session("counter",end,observation(9,{cumulative:true,recordedAt:"2024-08-31T12:00Z"}),
      observation(3,{cumulative:true,recordedAt:"2024-08-31T12:10Z"})),
    session("native",end,observation(1),observation(4),observation(4)),
    session("empty",end,observation(null),observation(" "),observation(undefined),observation(-1),
      observation(0,{recorded:false}),observation(0,{unrecorded:true})),
    ...["canceled","Cancelled","deleted"].map(status=>({...session(status,end,observation(99)),status})),
    {...session("visit",end,observation(88)),updatedAt:"1990-01-01"},
  ];
  sessions[0].updatedAt="2024-08-31";
  const result=levels(sessions);
  assert.deepEqual(values(result.get("a")), [[0,null],[0,null],[3,"4.0"],[3,"4.0"]]);
  assert.deepEqual(values(result.get("b")), [[0,null],[0,null],[1,"0.0"],[1,"0.0"]]);
});

test("unknown phases contribute to dated averages without establishing baseline", () => {
  const sessions = [
    session("previous", "2024-02-01", observation(4, {phase: ""})),
    session("unknown", "2024-08-01", observation(30, {phase: "intervention"})),
    session("assigned", "2024-08-10", observation(6, {phase: ""})),
    session("zero", end, observation(0, {phase: ""})),
    session("missing", end, observation(null, {phase: ""}))
  ];
  const rows = levels(sessions).get("a");
  assert.deepEqual(values(rows), [[0,null],[1,"4.0"],[3,"12.0"],[2,"3.0"]]);
  assert.match(behaviorNarrative("A", rows), /3\.0 instances per session during the most recent four weeks/);

  const config = {treatmentPhaseLine:{date:"2024-08-05"},phaseMarkers:[{date:"2024-09-01",label:"Baseline"}]};
  const override = session("override", end, observation(2, {phase: "baseline"}));
  assert.deepEqual(values(levels([...sessions, override], config).get("a")),
    [[1,"2.0"],[1,"4.0"],[3,"12.0"],[2,"3.0"]]);
});

test("recent data may be absent even when both six-month averages exist", () => {
  const rows = levels([
    session("previous", "2023-10-01", observation(5)),
    session("current", "2024-07-01", observation(3))
  ]).get("a");
  assert.deepEqual(values(rows), [[0,null],[1,"5.0"],[1,"3.0"],[0,null]]);
  assert.equal(behaviorNarrative("A", rows),
    "A averaged 5.0 instances per session during the previous six months and 3.0 instances per session during the current six months.");
});
