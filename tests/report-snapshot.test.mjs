import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {sanitizeClinicalSnapshot,snapshotPhaseConfig,reportSnapshotDisclosure} from '../public/report-snapshot.js';
import {completedSessionDisclosure,buildFunderDraftRecord,hasMeaningfulFunderReportDraft,summarizeSkillAcquisitionReport} from '../public/report-utils.js';
import {skillIntroductionDates,skillObservationValue} from '../public/skill-graph-measurements.js';
import {explicitParentTrainingGoalState,parentTrainingGoalMasteryDate,parentTrainingGoalKey,filterMasteredGoalsForPeriod,summarizeParentTrainingReport} from '../public/parent-training-report.js';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const extract=name=>app.match(new RegExp(`^(?:async )?function ${name}\\([^\\n]*\\{[\\s\\S]*?^}`, 'm'))[0];
const raw={version:1,clientId:'client',capturedAt:'2026-09-30',clientName:'Captured client',preparationDate:'2026-09-30',programs:[{id:'p',name:'Captured program',objective:'Captured objective',status:'active',targets:[{id:'t',name:'Captured target',status:'mastered',maintenanceDate:'2026-04-01'},{id:'legacy',name:'Legacy target',status:'maintenance'}]}],behaviors:[{id:'b',name:'Captured behavior',status:'inactive'}],caregiverGoals:[{id:'g',goalName:'Captured caregiver goal',targetName:'Target',status:'active'}],masteryCriteria:{thresholdPercent:90,consecutiveSessions:2},phases:{'skill:p':{treatmentPhaseLine:{date:'2026-03-01'},phaseMarkers:[{date:'2026-04-01',label:'Target mastered',detail:'Captured target'}]}},defaults:{background:'Captured background'}};

test('snapshot allowlist excludes raw observations and retains report configuration',()=>{
  const snap=sanitizeClinicalSnapshot({...raw,sessions:[{y:12}],programs:raw.programs.map(p=>({...p,observations:[1]}))});
  assert.equal(snap.sessions,undefined);assert.equal(snap.programs[0].observations,undefined);
  assert.equal(snap.programs[0].targets[0].programId,'p');
  assert.deepEqual(buildFunderDraftRecord({existingDraft:{clinicalSnapshot:snap},sections:{background:'Manual'}}).clinicalSnapshot,snap);
  assert.match(reportSnapshotDisclosure(null,true),/Legacy draft/);
  assert.match(reportSnapshotDisclosure(snap),/not finalized or immutable/);
  assert.equal(snapshotPhaseConfig(snap,'unknown').treatmentPhaseLine,null);
});

test('actual report models keep captured programs, caregiver state and statuses despite live changes',()=>{
  const snap=sanitizeClinicalSnapshot(raw);
  const live={id:'client',profile:{funderReport:{clinicalSnapshot:snap}}};
  const context=vm.createContext({completedSessionDisclosure,currentClient:()=>live,currentReportSessionCounts:()=>({parentCompleted:0}),reportSnapshotDisclosure,hasMeaningfulFunderReportDraft,
    clientPrograms:()=>[{id:'p',name:'New live',targets:[]}],currentSessions:()=>[],currentMasteryCriteria:()=>({thresholdPercent:1}),
    currentParentTrainingGoals:()=>[{goalName:'New live caregiver',status:'mastered'}],parentTrainingSessionsForRange:()=>[],
    explicitParentTrainingGoalState,parentTrainingGoalMasteryDate,parentTrainingGoalKey,filterMasteredGoalsForPeriod,summarizeParentTrainingReport,
    summarizeSkillAcquisitionReport,filteredReportSessions:()=>[],reportTargetCount:()=>0,escapeHtml:String});
  vm.runInContext(['reportClinicalContext','skillAcquisitionReportModel','parentTrainingReportModel','renderReportProgramInfo'].map(extract).join('\n'),context);
  const markup=context.renderReportProgramInfo(snap.programs[0]);
  assert.match(markup,/Captured objective/);assert.match(markup,/Mastered \/ maintenance targets:/);
  assert.match(markup,/Captured target, Legacy target/);
  const caregiver=context.parentTrainingReportModel('2026-01-01','2026-12-31');
  assert.ok(JSON.stringify(caregiver.activeGoals).includes('Captured caregiver goal'));
  assert.ok(!JSON.stringify(caregiver).includes('New live caregiver'));
  assert.ok(!JSON.stringify(context.skillAcquisitionReportModel('2026-01-01','2026-12-31')).includes('New live'));
});

test('save captures only new drafts; ordinary saves retain context; deliberate refresh preserves narrative',async()=>{
  let client={id:'client',profile:{funderReport:{}}};let captured=0;let authorized=true;let confirmed=true;
  const ctx=vm.createContext({canEditClinical:()=>authorized,currentClient:()=>client,ensureClientSessionsLoaded:async()=>true,hasMeaningfulFunderReportDraft,
    currentFunderReportDraft:()=>({...client.profile.funderReport,background:'Manual narrative'}),
    captureReportClinicalSnapshot:()=>{captured++;return sanitizeClinicalSnapshot(raw);},
    updateClientProfile:async(id,payload)=>({...client,profile:{funderReport:payload.funderReport}}),
    currentClientProfilePayload:()=>({}),replaceClient:updated=>{client=updated;},state:{},
    parentTrainingGoalKey,reportDraftSnapshot:JSON.stringify,updateResumeDraftButtonState:()=>{},estimateJsonBytes:()=>100,
    funderExportStatus:{textContent:''},currentView:()=> 'plan',window:{confirm:()=>confirmed}});
  vm.runInContext(['currentReportIncludedContent','handleSaveFunderReportDraft','handleRefreshReportClinicalSnapshot'].map(extract).join('\n'),ctx);
  await ctx.handleSaveFunderReportDraft();assert.equal(captured,1);
  await ctx.handleSaveFunderReportDraft();assert.equal(captured,1);
  confirmed=false;await ctx.handleRefreshReportClinicalSnapshot();assert.equal(captured,1);
  confirmed=true;await ctx.handleRefreshReportClinicalSnapshot();assert.equal(captured,2);
  assert.equal(client.profile.funderReport.background,'Manual narrative');
  assert.deepEqual(Array.from(client.profile.funderReport.includedContent.programIds),['p']);
  client.profile.funderReport={background:'Legacy'};await ctx.handleSaveFunderReportDraft();assert.equal(captured,2);
  assert.equal(client.profile.funderReport.clinicalSnapshot,undefined);
  authorized=false;await ctx.handleRefreshReportClinicalSnapshot();assert.equal(captured,2);
});

test('report context reaches lazy, print, export and phase annotation paths without global client replacement',()=>{
  assert.match(extract('drawFunderReportCharts'),/spec.kind, context/);
  assert.match(extract('drawFunderReportCharts'),/dataset.reportChartKind, context/);
  assert.match(extract('prepareFunderReportForExport'),/drawFunderReportCharts/);
  assert.match(extract('handlePrintFunderReport'),/prepareFunderReportForExport/);
  assert.match(extract('handleDownloadFunderReport'),/prepareFunderReportForExport/);
  for(const name of ['drawSkillChartSet','drawBehaviorChartSet','drawParentTrainingChartSet']) {
    assert.match(extract(name),/snapshotPhaseConfig/);assert.match(extract(name),/phaseConfig: .*phaseConfig|phaseConfig: context \? behaviorOverviewPhaseConfig/);
    assert.doesNotMatch(extract(name),/state\.clients\s*=|state\.activeClientId\s*=/);
  }
  assert.match(extract('buildFunderReportPreviewMarkup'),/context\?\.preparationDate/);
  assert.match(extract('buildFunderReportPreviewMarkup'),/context\.defaults\[key\]/);
});

test('regenerated report summary uses captured client identity while observations remain live',()=>{
  const ctx=vm.createContext({completedSessionDisclosure,currentClient:()=>({name:'Renamed live client'}),reportClinicalContext:()=>sanitizeClinicalSnapshot(raw),currentReportSessionCounts:()=>({reviewed:2,completed:1})});
  vm.runInContext(extract('buildReportProgressSummary'),ctx);
  assert.match(ctx.buildReportProgressSummary(),/Captured client includes 2 documented session records/);
  assert.doesNotMatch(ctx.buildReportProgressSummary(),/Renamed live client/);
});

test('reopening restores narrative and produces stable preview after live client and defaults change',()=>{
  const snap=sanitizeClinicalSnapshot(raw);
  const draft={clinicalSnapshot:snap,startDate:'2026-01-01',endDate:'2026-09-30',medicalConcerns:'Saved narrative',skillAcquisitionSummary:'Saved skills',parentTrainingSummary:'Saved caregiver summary'};
  const client={id:'client',name:'Original live name',profile:{funderReport:draft}};
  const elements=['startDate','endDate','background','medicalConcerns','progressSummary','skillAcquisitionSummary','parentTrainingSummary'].map(name=>({name,value:'',dataset:{}}));
  let liveDefault='Original live default';
  const ctx=vm.createContext({completedSessionDisclosure,currentClient:()=>client,reportForm:{elements},document:{querySelector:()=>({})},
    FormData:class {constructor(form){this.form=form;}get(name){return this.form.elements.find(f=>f.name===name)?.value||'';}},
    reportSnapshotDisclosure,hasMeaningfulFunderReportDraft,escapeHtml:String,formatDate:String,reportParagraph:String,
    currentReportSessionCounts:()=>({reviewed:0,completed:0}),filteredReportSessions:()=>[],reportTargetCount:()=>0,
    summarizeSkillAcquisitionReport,clientPrograms:()=>client.programs || [],clientDomains:()=>["General"],
    sanitizeAssessmentDocumentRefs:()=>({assessmentGrid:[],standardizedAssessmentGrid:[]}),
    graphPhaseLineStoreForClient:()=>({'live-key':[{date:'2026-10-01'}]}),reportAssessmentDocumentRefsFromClient:()=>[],
    reportGraphPreferenceKeys:()=>[],state:{graphTrendVisibility:{}},fadePlanRows:{},serviceHourRows:{},
    defaultFadePlanRows:()=>[],defaultServiceHourRows:()=>[],addFadePlanRow:()=>{},addServiceHourRow:()=>{},renderReportAssessmentDraftFiles:()=>{},
    isLegacyGeneratedSkillAcquisitionSummary:()=>false,isLegacyGeneratedParentTrainingSummary:()=>false,
    safeReportFilePreview:()=>'',renderParentTrainingProgressSummary:String,renderParentTrainingReportSummary:()=>'',
    renderDischargeCriteria:()=>'',renderFadePlanTable:()=>'',renderServiceHoursTable:()=>''});
  for(const name of ['defaultBackgroundInformation','defaultMedicalConcerns','defaultReasonForReferral','defaultImpactOfBehaviors','defaultFamilyStrengths','defaultInitialObservations','defaultInstructionalGoalsInfo','defaultGeneralizationMaintenance','defaultBarriersToTreatmentSummary','defaultRecommendations','defaultMedicalNecessity']) ctx[name]=()=>liveDefault;
  vm.runInContext(['dateInputValue','reportClinicalContext','reportContextDisclosure','applyFunderReportDraft','buildReportProgressSummary','reportPlanPrograms','skillAcquisitionReportModel','renderSkillDomainSummary','buildFunderReportPreviewMarkup'].map(extract).join('\n'),ctx);
  ctx.applyFunderReportDraft(draft);
  const original=ctx.buildFunderReportPreviewMarkup();
  client.name='Changed live name';liveDefault='Changed live default';
  client.programs=[{id:'new',name:'New live program'}];client.behaviors=[];
  elements.forEach(field=>{field.value='';});
  ctx.applyFunderReportDraft(draft);
  assert.equal(ctx.buildFunderReportPreviewMarkup(),original);
  assert.match(original,/Captured client/);assert.match(original,/Captured background/);
  assert.match(original,/Saved narrative/);assert.match(original,/2026-09-30/);
  assert.deepEqual(client.profile.funderReport.clinicalSnapshot,snap);
  assert.ok(ctx.state.reportCustomPhaseLines['live-key'],'restoring report does not erase live graph phases');
  delete draft.clinicalSnapshot;
  const legacy=ctx.buildFunderReportPreviewMarkup();
  assert.match(legacy,/Legacy draft/);assert.match(legacy,/Changed live name/);assert.match(legacy,/Changed live default/);
  assert.equal(draft.clinicalSnapshot,undefined);

  const generated = 'Across the reporting period, Synthetic client completed 2 documented sessions. Average skill independence was 45%. Behavior data were reviewed across tracked behaviors for treatment planning.';
  const metadata = {draftStatus:'draft',generatedSectionAutofill:{progressSummary:generated}};
  for (const [text, provenance, expected] of [
    [generated, metadata, generated.replace(' Average skill independence was 45%.', '')],
    [generated + ' Clinician interpretation.', metadata, generated + ' Clinician interpretation.'],
    [generated, {}, generated],
    [generated, {...metadata,draftStatus:'finalized'}, generated],
    [generated, {generatedSectionAutofill:{progressSummary:generated}}, generated]
  ]) {
    const saved = {...draft, progressSummary:text, metadata:provenance};
    ctx.applyFunderReportDraft(saved);
    assert.equal(elements.find(field=>field.name==='progressSummary').value,expected);
    assert.ok(ctx.buildFunderReportPreviewMarkup().includes(expected));
    assert.equal(saved.progressSummary,text);
  }
});

test('report-generated 97151 assessment describes review scope without pooled performance', () => {
  const ctx = vm.createContext({completedSessionDisclosure,currentClient:()=>({name:'Synthetic client'}), state:{currentUser:{}},currentReportSessionCounts:()=>({reviewed:1,completed:0}),
    reportForm:{}, FormData:class {get(){return '';}}, dateInputValue:()=>'2026-12-01', formatDate:String,
    filteredReportSessions:()=>[{targets:[{programId:'p',targetId:'a',independence:0,trials:5},{programId:'p',targetId:'b',frequency:2,dataCollectionType:'frequency'}]}],
    skillIntroductionDates,skillObservationValue,
    readSessionTargetEntries:session=>session.targets, clientPrograms:()=>[], clientBehaviors:()=>[], signatureBlock:()=>''});
  vm.runInContext(['isActualTargetEntry','reportTargetCount','generate97151Note'].map(extract).join('\n'),ctx);
  const note=ctx.generate97151Note();
  assert.match(note,/2 distinct skill acquisition targets/);
  assert.doesNotMatch(note,/average (?:skill |target )?independence|total behavior (?:frequency|incidents)/i);
});

test('only verified automatic draft narratives follow a reconciled session count', () => {
  for (const name of ['progressSummary', 'parentTrainingSummary', 'parentTrainingRecommendations', 'skillAcquisitionSummary']) {
    const generated = 'Original generated clinical text';
    for (const [status, saved, previous, expected] of [
      ['draft', generated, generated, 'New count'],
      ['draft', '', undefined, 'New count'],
      ['draft', 'Clinician interpretation', generated, 'Clinician interpretation'],
      ['draft', generated, undefined, generated],
      ['finalized', generated, generated, generated],
      [undefined, generated, generated, generated]
    ]) {
      const draft = { [name]: saved, metadata: {draftStatus:status, generatedSectionAutofill:{[name]:previous}} };
      const original = structuredClone(draft);
      const field = {value:saved, dataset:{autofillValue:previous}};
      const ctx = vm.createContext({completedSessionDisclosure,currentClient:()=>({profile:{funderReport:draft}}), hasMeaningfulFunderReportDraft,
        reportForm:{elements:{[name]:field}}});
      vm.runInContext(extract('setGeneratedReportField'), ctx);
      ctx.setGeneratedReportField(name, 'New count');
      assert.equal(field.value, expected);
      if (expected === 'New count') {
        ctx.setGeneratedReportField(name, 'Changed period');
        assert.equal(field.value, 'Changed period');
        field.value = 'Edited after reopening';
        ctx.setGeneratedReportField(name, 'Another period');
        assert.equal(field.value, 'Edited after reopening');
      }
      assert.deepEqual(draft, original);
    }
  }
});
