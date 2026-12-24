import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {graphPhaseStoreSource, sanitizeCustomPhaseLines} from '../public/report-utils.js';
import {applyProgramClinicalAction, programPhaseRecords} from '../lib/program-phase-workflow.mjs';
import {programPhaseAt, clinicalPhaseOf, behaviorPhaseRecords, formatGraphDate} from '../public/charts.js';

const app = readFileSync(new URL('../public/app.js', import.meta.url),'utf8');
const line = (id,date) => ({id,date,label:'Treatment',phaseType:'treatment',source:'user'});
function view(profile, updateClientGraphPhaseLines) {
  let client = {id:'c',profile};
  const state = {graphPhaseCache:new WeakMap(),graphPhaseSaves:new Map()};
  const ui = vm.createContext({state, currentClient:()=>client, graphPhaseStoreSource, sanitizeCustomPhaseLines,
    updateClientGraphPhaseLines, replaceClient:updated=>{client=updated;ui.syncGraphPhaseLineState(updated);}});
  for (const name of ['graphPhaseLineStoreForClient','storedPhaseLinesForGraph','syncGraphPhaseLineState','setPhaseLinesForGraph','persistGraphPhaseLinesForCurrentClient']) {
    vm.runInContext(app.match(new RegExp('^(?:async )?function '+name+'\\([^\\n]*\\{[\\s\\S]*?^}', 'm'))[0],ui);
  }
  return ui;
}

const legacy = {'skill:A':[line('legacy','2026-05-01')], 'skill:B':[line('legacy-B','2026-06-01')]};
const saved = {'skill:A':[line('profile','2026-07-01')]};
for (const [name,profile,expected] of [
  ['legacy only',{graphPhaseLines:{},funderReport:{customPhaseLines:legacy}},legacy],
  ['profile only',{graphPhaseLines:saved},saved],
  ['both stores',{graphPhaseLines:saved,funderReport:{customPhaseLines:legacy}},saved],
  ['empty',{graphPhaseLines:{},funderReport:{customPhaseLines:{}}},{}]
]) test(name+' selects the same clinical history in the graph and clinical workflow',()=>{
  const before = structuredClone(profile);
  const ui = view(profile);
  for(const id of ['A','B']) {
    const front = ui.storedPhaseLinesForGraph('skill:'+id);
    const back = programPhaseRecords({profile},id);
    const ids = (expected['skill:'+id] || []).map(record=>record.id);
    assert.deepEqual(Array.from(front,record=>record.id),ids);
    assert.deepEqual(back.map(record=>record.id),ids);
    for(const x of ['2026-04-01','2026-06-15','2026-07-02']) {
      assert.equal(programPhaseAt(front,{x}),programPhaseAt(back,{x}));
    }
  }
  assert.deepEqual(profile,before);
});

for(const failFirst of [false,true]) test('phase writes queue while A is pending, first write '+(failFirst?'fails':'succeeds'),async()=>{
  const profile = {graphPhaseLines:saved};
  const calls = [];
  let release;
  const gate = new Promise(resolve=>{release=resolve;});
  let persisted = structuredClone(saved);
  const ui = view(profile, async(id,store,key)=>{
    calls.push({id,store,key});
    if(calls.length === 1) {
      await gate;
      if(failFirst) throw Error('Save failed');
    }
    persisted = structuredClone(store);
    return {id,profile:{graphPhaseLines:persisted}};
  });
  ui.setPhaseLinesForGraph('skill:A',[line('edit-A','2026-07-02')]);
  const first = ui.persistGraphPhaseLinesForCurrentClient();
  ui.setPhaseLinesForGraph('skill:B',[line('edit-B','2026-07-03')]);
  const second = ui.persistGraphPhaseLinesForCurrentClient();
  assert.equal(calls.length,1);
  release();
  const results = await Promise.allSettled([first,second]);
  if(failFirst) {
    assert.deepEqual(results.map(r=>r.status),['rejected','rejected']);
    assert.equal(calls.length,1);
    assert.deepEqual(persisted,saved);
    assert.equal(ui.storedPhaseLinesForGraph('skill:A')[0].id,'profile');
  } else {
    assert.deepEqual(results.map(r=>r.status),['fulfilled','fulfilled']);
    assert.deepEqual(calls.map(c=>c.key),['skill:A','skill:B']);
    assert.equal(calls[1].store['skill:A'][0].id,'edit-A');
    assert.equal(persisted['skill:A'][0].id,'edit-A');
    assert.equal(persisted['skill:B'][0].id,'edit-B');
  }
});

test('a corrected legacy Treatment boundary governs both the graph and the next recorded probe',()=>{
  const prior = {...line('superseded','2026-05-01'),updatedAt:'2026-05-01'};
  const corrected = {...line('corrected','2026-07-01'),updatedAt:'2026-10-01'};
  const profile = {funderReport:{customPhaseLines:{'skill:A':[prior,corrected]}}};
  const client = {id:'c',profile,programs:[{id:'A',targets:[{id:'target'}]}]};
  const db = {clients:[client],sessions:[]};
  const front = view(profile).storedPhaseLinesForGraph('skill:A');
  const sessionDate = '2026-06-01';
  assert.deepEqual(front.map(r=>r.id),['corrected']);
  const result = applyProgramClinicalAction(db,'c','A',{
    action:'save-observation',targetId:'target',value:0,sessionContext:{clientId:'c',sessionId:'s',sessionDate}
  },{id:'clinician',role:'bcba'});
  assert.equal(result.session.programs[0].targets[0].phase,programPhaseAt(front,{x:sessionDate}));
  assert.deepEqual(profile.funderReport.customPhaseLines['skill:A'],[prior,corrected]);
});

test('clearing the final phase cannot revive an older report boundary after reload', async()=>{
  const profile = {graphPhaseLines:saved,funderReport:{customPhaseLines:legacy}};
  let persisted;
  const ui = view(profile,async(id,store)=>{
    persisted = {...profile,graphPhaseLines:structuredClone(store)};
    return {id,profile:persisted};
  });
  ui.setPhaseLinesForGraph('skill:A',[]);
  await ui.persistGraphPhaseLinesForCurrentClient();
  const reloaded = view(persisted);
  for(const id of ['A','B']) {
    assert.equal(programPhaseAt(reloaded.storedPhaseLinesForGraph('skill:'+id),{x:'2026-08-01'}),null);
    assert.equal(programPhaseAt(programPhaseRecords({profile:persisted},id),{x:'2026-08-01'}),null);
  }
  assert.deepEqual(persisted.funderReport.customPhaseLines,legacy);
});

test("behavior event form uses scoped persistence and protects clinical records and permissions", async () => {
  const key = "behavior:b", note = "Medication initiated per caregiver report.";
  let profile = {graphPhaseLines:{[key]: [line("tx","2026-12-10")], "behavior:c":[line("other","2026-12-01")]}};
  let editable = true;
  function reload() {
    const ui = view(profile, async (id, store, scope) => {
      assert.equal(scope, key);
      profile = {graphPhaseLines:structuredClone(store)};
      return {id,profile};
    });
    Object.assign(ui, { clinicalPhaseOf, behaviorPhaseRecords, formatGraphDate, currentPlanChangeDate:()=>"2026-12-15", canEditClinical:()=>editable,
      window:{confirm:()=>true}, FormData:class { constructor(form){return form.values;} },
      graphsMessage:{}, escapeHtml:String, cryptoId:()=>"med", markReportDraftDirty(){},
      persistGraphPhaseLineUiChange:()=>ui.persistGraphPhaseLinesForCurrentClient() });
    for (const name of ["customPhaseLinesForGraph","setCustomPhaseLinesForGraph","graphPhaseLineMeta",
      "handleGraphPhaseLineSubmit","handleGraphPhaseLineClick","renderCustomPhaseLineManager",
      "selectTreatmentPhaseRecord","treatmentPhaseRecordForGraph","graphTreatmentPhaseLine"]) {
      vm.runInContext(app.match(new RegExp("^(?:async )?function "+name+"\\([^\\n]*\\{[\\s\\S]*?^}", "m"))[0],ui);
    }
    return ui;
  }
  const submit = (ui,label,id="") => ui.handleGraphPhaseLineSubmit({preventDefault(){},target:{closest:()=>({
    dataset:{phaseLineForm:key,phaseLineKind:"environmental"}, querySelector:()=>null,
    values:new Map([["phaseLineDate","2026-12-15"],["phaseLineLabel",label],["phaseLineNote",note],["phaseLineId",id]])
  })}});
  const ui = reload();
  assert.match(ui.renderCustomPhaseLineManager(key,[]),/Add Event Marker/);
  for (const label of ["", "Treatment", "Baseline", "Target mastered"]) await submit(ui,label);
  assert.equal(ui.customPhaseLinesForGraph(key).length,0);
  await submit(ui,"Medication started");
  const saved = reload();
  const [event] = saved.customPhaseLinesForGraph(key);
  assert.equal(event.behaviorId,"b");
  assert.equal(event.note,note);
  assert.equal(clinicalPhaseOf(event),null);
  assert.match(saved.renderCustomPhaseLineManager(key,[],{editingId:"med"}), /Save Event Marker/);
  editable=false;
  const readonly=saved.renderCustomPhaseLineManager(key,[]);
  assert.ok(readonly.includes(note));
  assert.doesNotMatch(readonly,/data-(edit|delete)-phase-line|Add Event Marker/);
  await submit(saved,"Blocked","med");
  assert.equal(saved.customPhaseLinesForGraph(key)[0].label,"Medication started");
  editable=true;
  await submit(saved,"Medication updated","med");
  const updated = reload();
  assert.deepEqual([...updated.customPhaseLinesForGraph(key)].map(item=>item.label),["Medication updated"]);
  await updated.handleGraphPhaseLineClick({target:{closest:s=>s==="[data-delete-phase-line]"
    ? {dataset:{deletePhaseLine:key,phaseLineId:"med"}} : null}});
  assert.equal(reload().customPhaseLinesForGraph(key).length,0);
  assert.equal(profile.graphPhaseLines[key][0].id,"tx");
  assert.equal(profile.graphPhaseLines["behavior:c"][0].id,"other");
});
