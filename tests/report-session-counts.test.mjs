import test from "node:test";
import assert from "node:assert/strict";
import { reportSessionCounts, reportSessionRecords } from "../public/report-utils.js";
import { isParentTrainingRecord, summarizeParentTrainingReport } from "../public/parent-training-report.js";

const start = "2026-05-01";
const end = "2026-05-31";
const record = (id, fields = {}) => ({ id, clientId: "client", date: start, ...fields });

test("review includes distinct dated records irrespective of rendering, duration, or CPT", () => {
  const completed = record("completed", { serviceType: "97153", rendered: true, noteStatus: "finalized", startTime: "09:00", endTime: "10:00" });
  const history = record("import", { source: "historical_import", serviceType: "parent-training", noteStatus: "draft", startTime: "00:00", endTime: "00:00" });
  const rows = [
    completed, structuredClone(completed), history,
    record("assessment", { serviceType: "97151", noteStatus: "draft" }),
    record("probe", { serviceType: "97155", clinicalDataOnly: true, programs: [{targets:[{independence:50}]}] }),
    record("unrendered", { serviceCode: "97156", rendered: false, status: "cancelled" }),
    record("last day", { date:end, startTime:"23:00", endTime:"01:00" }),
    record("prior", { date:"2026-04-30", startTime:"23:00", endTime:"01:00" }),
    record("after", { date:"2026-06-01" }), record("no date", {date:""}), record("bad date", {date:"2026-05-32"}),
    record("different client", { clientId:"other" }), record("")
  ];
  const original = structuredClone(rows);
  const reviewed = reportSessionRecords(rows, "client", start, end);
  assert.deepEqual(reviewed.map(row => row.id), ["completed","import","assessment","probe","unrendered","last day"]);
  const parent = summarizeParentTrainingReport({parentSessions:reviewed.filter(isParentTrainingRecord)});
  assert.equal(parent.sessionCount, 2);
  assert.equal(parent.averageFidelity, null);
  assert.match(parent.summaryText, /2 parent-training records/);
  assert.doesNotMatch(parent.summaryText, /completed|billed|0%|participation/);
  assert.deepEqual(rows, original);
  for (const [from, to] of [["", end], [start, ""], [end, start], ["2026-02-30", end]]) {
    assert.deepEqual(reportSessionRecords(rows, "client", from, to), []);
  }
});

test("record revisions are reconciled before period and withdrawal checks", () => {
  const old = { updatedAt: "2026-06-01T00:00:00Z" };
  const newer = { updatedAt: "2026-06-02T00:00:00Z" };
  const rows = [
    record("moved", old), record("moved", {...newer,date:"2026-06-01"}),
    record("withdrawn", old), record("withdrawn", {...newer,discarded:true}),
    record("tied"), record("tied", {deleted:true}),
    record("ambiguous"), record("ambiguous", {date:end}),
    record("restored", {...old,deleted:true}), record("restored", newer)
  ];
  for (const ordered of [rows, [...rows].reverse()]) {
    assert.deepEqual(reportSessionRecords(ordered, "client", start, end).map(row=>row.id), ["restored"]);
  }
});

test("completed sessions use signed SOAP evidence and stable identities across both stores", () => {
  const final = {noteStatus:"finalized", finalized:true, soapNote:"Signed note"};
  const signed = {note:"Signed history", status:"finalized", finalizedAt:"2026-06-03T12:00:00Z", finalizedBy:"bcba"};
  const client = {id:"client", note97151History:[
    {...signed, id:"assessment", date:end}, {...signed, id:"migration", date:start, finalizedBy:"migration"}
  ], note97155History:[
    {...signed, id:"old-entry", sessionId:"probe", date:start},
    {...signed, id:"amendment", sessionId:"probe", date:start, status:"amended"}
  ]};
  const direct = record("direct", {...final, serviceType:"97153"});
  const caregiver = record("parent", {...final, serviceType:"parent-training", date:end});
  const rows = [direct, {...direct}, caregiver, record("probe",{clinicalDataOnly:true,serviceType:"97155"}),
    record("draft",{...final, noteStatus:"draft"}), record("empty",{...final,soapNote:" "}),
    record("ambiguous",{source:"historical_import",...final}),
    record("confirmed import",{source:"historical_import",...final,finalizedAt:signed.finalizedAt, finalizedBy:"bcba"}),
    record("before",{...final,date:"2026-04-30"}), record("after",{...final,date:"2026-06-01"}),
    record("tied",final), record("tied",{noteStatus:"draft"}),
    record("moved",final), record("moved",{...final,date:end})];
  for (const order of [rows, [...rows].reverse()]) {
    assert.deepEqual(reportSessionCounts(order,client,start,end), {reviewed:9, completed:5, parentCompleted:1});
    assert.equal(reportSessionCounts(order,client,end,end).completed,2);
  }
});
