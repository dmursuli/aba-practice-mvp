import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { reportSessionRecords, summarizeSkillAcquisitionReport } from "../public/report-utils.js";
import { sanitizeClinicalSnapshot } from "../public/report-snapshot.js";
import { recoverSkillEntries, skillIntroductionDates, skillObservationValue } from "../public/skill-graph-measurements.js";

const app = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const functions = ["filteredReportSessions","readSessionTargetEntries","isActualTargetEntry","reportTargetCount",
  "skillAcquisitionReportModel","renderSkillDomainSummary"].map(name =>
    app.match(new RegExp("^function " + name + "\\([^\\n]*\\{[\\s\\S]*?^}", "m"))[0]).join("\n");
const start = "2026-01-01", end = "2026-06-30";
const target = (status="active", fields={}) => ({id:"same",name:"Target",status,...fields});
const program = (id, fields={}) => ({id,name:id,domain:"Communication",status:"active",targets:[target()],...fields});
const observation = (id, date, value=0, extra={}) => ({id:id+date, clientId:"c",date,programs:[
  {programId:id,targets:[{targetId:"same",dataCollectionType:"frequency",frequency:value}]}],...extra});

function summary(programs, sessions, planChangeLog=[]) {
  const snapshot = sanitizeClinicalSnapshot({version:1,clientId:"c",programs,planChangeLog});
  const before = structuredClone({sessions,snapshot});
  const context = vm.createContext({state:{activeClientId:"c"},currentSessions:()=>sessions,
    reportClinicalContext:()=>snapshot, reportSessionRecords, skillIntroductionDates, skillObservationValue,
    recoverSkillEntries, summarizeSkillAcquisitionReport, escapeHtml:String});
  vm.runInContext(functions, context);
  const model = context.skillAcquisitionReportModel(start,end);
  assert.deepEqual({sessions,snapshot},before);
  return {...model, html:context.renderSkillDomainSummary(model)};
}

test("domain rates use distinct addressed programs and program-scoped targets",()=>{
  const programs = [
    program("done",{status:"mastered",completedAt:end}),
    program("open",{targets:[target("mastered",{masteredDate:start})]}),
    program("paused",{status:"paused",targets:[target("paused")]}),
    program("other",{domain:"Socialization",status:"maintenance",statusChangedAt:start+"T10:00:00Z"}),
    program("new"),program("outside"),program("canceled"),program("missing"),
    program("later",{targets:[target("active",{dateAdded:end})]})
  ];
  const sessions=[observation("done",start),observation("done",end),observation("open",start,100),
    observation("paused",end), observation("other",end), observation("outside","2025-12-31"),
    observation("outside","2026-07-01"),observation("canceled",end,1,{status:"cancelled"}),
    observation("missing",end,null),observation("later",start)];
  const model=summary(programs,sessions);
  assert.equal(model.measuredCount,4);
  assert.deepEqual(model.masteredGoalsDuringPeriod.map(g=>g.programId),["other","done"]);
  assert.deepEqual(model.masteredTargetsDuringPeriod.map(t=>t.programId),["open"]);
  assert.deepEqual(model.domainBreakdown,[
    {domain:"Communication",totalGoals:3,masteredGoals:1,activeGoals:1,onHoldGoals:1,percentGoalsMastered:"33.3%",
      totalTargets:3,masteredTargets:1,activeTargets:1,onHoldTargets:1,percentTargetsMastered:"33.3%"},
    {domain:"Socialization",totalGoals:1,masteredGoals:1,activeGoals:0,onHoldGoals:0,percentGoalsMastered:"100.0%",
      totalTargets:1,masteredTargets:0,activeTargets:1,onHoldTargets:0,percentTargetsMastered:"0.0%"}
  ]);
  assert.match(model.html,/All domains<\/th><td>4<\/td><td>2<\/td>.*50\.0%/);
});

test("mastery dates survive reopening, duplicate logs, changed domains and historical cutoffs",()=>{
  const decision={type:"program-status-changed",domain:"Old domain",programId:"reopened",date:start,toStatus:"mastered"};
  const programs=[program("reopened"),program("old",{status:"mastered",masteryDate:"2025-12-31"}),
    program("future",{status:"mastered",masteredDate:"2026-07-01"}),program("unknown",{status:"mastered"})];
  const model=summary(programs,programs.map(p=>observation(p.id,end)),[decision,{...decision},
    {...decision,programId:"old"}, {...decision,toStatus:"active",date:end},
    {...decision,programId:"future",date:"2026-07-01",fromStatus:"paused"}]);
  assert.deepEqual(model.masteredGoalsDuringPeriod.map(g=>g.programId),["reopened"]);
  assert.equal(model.undatedMasteredGoals,1);
  assert.equal(model.domainBreakdown.length,1);
  const row=model.domainBreakdown[0];
  assert.equal(row.domain,"Communication");
  assert.deepEqual([row.totalGoals,row.activeGoals,row.onHoldGoals,row.masteredGoals,row.percentGoalsMastered],[4,0,1,1,"25.0%"]);
});

test("dated decisions count without trials but target completion never promotes its program",()=>{
  const model=summary([program("manual",{masteredDate:start}), program("targets"), program("unused")],[],
    [{type:"target-status-changed",programId:"targets",targetId:"same",toStatus:"mastered",date:end}]);
  assert.equal(model.domainBreakdown[0].totalGoals,2);
  assert.deepEqual(model.masteredGoalsDuringPeriod.map(g=>g.programId),["manual"]);
  assert.equal(model.domainBreakdown[0].totalTargets,1);
  assert.equal(model.domainBreakdown[0].percentTargetsMastered,"100.0%");
  assert.equal(summary([program("unused")],[]).domainBreakdown.length,0);
});
