import assert from "node:assert/strict";
import test from "node:test";
import { classifySkillObservation, recoverSkillEntries, skillObservationValue, skillIntroductionDates } from "../public/skill-graph-measurements.js";
import { generateSoapNote } from "../public/soap.js";
import { parseHistoricalImportCsv, validateHistoricalImportRows } from "../public/historical-import-utils.js";
import { buildTargetReviewSummary } from "../lib/target-review.mjs";
import { historicalTargetInventory } from "../lib/historical-targets.mjs";

const program = { id: "p", name: "Request", targets: [{ id: "t", name: "Help", dateAdded: "2026-05-05" }] };
const client = { id: "c", programs: [program], planChangeLog: [{type:"target-added", programId:"p", targetId:"t", date:"2026-05-03"}] };

test("all six clinical conditions have distinct interpretations without altering their source", () => {
  const introducedOn = skillIntroductionDates(client.programs, client.planChangeLog).get('["p","t"]');
  assert.equal(introducedOn, "2026-05-03");
  const cases = [
    [{independence:"0", trials:5, correct:0}, {}, "Measured", 0],
    [undefined, {}, "Not addressed", null],
    [{addressed:false, independence:0, trials:5}, {}, "Not addressed", null],
    [{independence:0, trials:0, correct:0, incorrect:0}, {}, "No opportunities", null],
    [{trials:5, independence:" "}, {}, "Missing measurement", null],
    [{trials:5, independence:0}, {date:"2026-05-02", introducedOn}, "Not yet introduced", null],
    [{independence:0}, {source:"historical_import"}, "Historical import ambiguity", null],
    [{independence:0, historicalImportMeasurementType:"percentage", historicalImportBatchId:"b", trials:10,correct:0,incorrect:10}, {}, "Historical import ambiguity", null]
  ];
  const before = structuredClone(cases);
  for (const [entry, context, status, value] of cases) assert.deepEqual(classifySkillObservation(entry, context, context.introducedOn), {status,value});
  assert.deepEqual(cases, before);
  assert.equal(skillObservationValue({historicalImportMeasurementType:"percentage", independence:0, trials:10, correct:0, incorrect:10}),null);
  assert.equal(skillObservationValue({correct:0,incorrect:4}), 0);
  assert.equal(skillObservationValue({trials:0,correct:0,incorrect:4,independence:0}),0);
  assert.equal(skillObservationValue({correct:0,trials:5,independence:null}),0);
  assert.equal(skillObservationValue({independence:0}, undefined, {clinicalDataOnly:true}), 0);
  for (const entry of [
    {correct:"",trials:5}, {correct:null,trials:5}, {independence:0,trials:-1},
    {independence:0,trials:4,correct:5}, {independence:0,trials:5,correct:2},
    {independence:0,trials:0,opportunities:4}, {independence:101}, {independence:false},
    {dataCollectionType:"frequency",frequency:-1}, {dataCollectionType:"frequency",frequency:" "}
  ]) assert.equal(skillObservationValue(entry), null);
});

test("legacy SOAP recovery requires an exact unique identity and a measured fraction", () => {
  const text = "O: Skill targets included Request - Help: 0% independence (0/0 correct), prompt level: verbal; Request - Help: 0% independence (0/4 correct), prompt level: verbal.";
  const entries = recoverSkillEntries(text, [program]);
  assert.deepEqual(entries.map(entry => skillObservationValue(entry)), [null,0]);
  assert.deepEqual(recoverSkillEntries(text, [program, {...program,id:"other"}]), []);
  assert.deepEqual(recoverSkillEntries("Other " + text, [program]).filter(entry => entry.trials === 0), []);
  const noteSession = {clientId:"c", date:"2026-05-06", programs:[{programId:"p", targets:entries}], behaviors:[]};
  const lookups = {clientName:()=>"Client", programName:()=>"Request",targetName:()=>"Help"};
  const generated = generateSoapNote(noteSession, lookups);
  assert.match(generated,/Average independence was 0%/);
  assert.doesNotMatch(generated,/0\/0 correct/);
  assert.doesNotMatch(generateSoapNote({...noteSession,programs:[{programId:"p",targets:[entries[0]]}]},lookups), /Average independence was|0%|completed independently/);
});

test("mastery review ignores unmeasured and pre-introduction sessions and preserves a measured zero", () => {
  const values = [[2,100,5],[3,91,10],[4,0,0],[5,92,10]];
  const sessions = values.map(([day,independence,trials]) => ({clientId:"c", date:"2026-05-0"+day,
    programs:[{programId:"p",targets:[{targetId:"t",independence,trials}]}]}));
  const before = structuredClone({client,sessions});
  const summary = buildTargetReviewSummary(client,sessions);
  assert.deepEqual(summary.targets[0].matchedDates, ["2026-05-03","2026-05-05"]);
  assert.equal(summary.targets[0].classification, "ready");
  assert.deepEqual({client,sessions},before);
  const measured = structuredClone(sessions);
  measured[2].programs[0].targets[0].trials = 4;
  assert.notEqual(buildTargetReviewSummary(client,measured).targets[0].classification, "ready");
});

test("imported percentages preserve source values and never invent counts or select an ambiguous target", () => {
  const other = {...program,id:"q"};
  const validate = (value,denominator,selection) => validateHistoricalImportRows({client:{...client,programs:[program,other]},
    dataType:"skill", measurementType:"percentage", selectedReference:selection,
    rows:[{date:"2026-05-06", value, denominator}]}).rows[0];
  assert.equal(parseHistoricalImportCsv("Date,Trials\n2026-05-06,5","skill")[0].value, "");
  assert.equal(parseHistoricalImportCsv("Date,Frequency\n2026-05-06,0","skill")[0].value, "");
  assert.equal(parseHistoricalImportCsv("Date,Trials,Independence\n2026-05-06,5,0","skill")[0].value, "0");
  const selection = {programId:"p",targetId:"t"};
  assert.ok(validate("0",5,{id:"t"}).errors.length);
  for (const value of [" ",false,null,undefined,"invalid",101]) assert.equal(validate(value,5,selection).commitShape,null);
  for (const denominator of [0,-1,"bad",2.5]) assert.equal(validate("0",denominator,selection).commitShape,null);
  const row = validate("0","",selection).commitShape;
  assert.equal(row.value,0);
  assert.equal(row.trials,null);
  assert.equal(row.correct,undefined);
  const imported = {targetId:"removed",independence:row.value,trials:row.trials,historicalImportMeasurementType:"percentage"};
  assert.equal(skillObservationValue(imported),null);
  const history = [{clientId:"c",source:"historical_import",date:"2026-05-06",programs:[{programId:"p",targets:[imported]}]}];
  assert.deepEqual(historicalTargetInventory(client,history)[0].historicalDates,[]);
  assert.equal(historicalTargetInventory(client,history)[0].targets[0].id,"removed");
  assert.equal(skillObservationValue({...imported,trials:validate(0,10,selection).commitShape.trials}),0);
});
