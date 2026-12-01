import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright';
import {buildSkillMeasurementChart, skillGraphMeasurement, skillMeasurementSettings} from '../public/skill-graph-measurements.js';
import {buildGraphAnalysis, buildMovingAverageSeriesSet, buildClinicalGraphModel, buildChartLayout} from '../public/charts.js';

const program={id:'program',name:'Synthetic program',dataCollectionType:'frequency'};
const targets=[{id:'a',name:'Target A'},{id:'b',name:'Percent only'}];
const observations=[
  {targetId:'a',x:'2026-04-01',dataCollectionType:'percent_correct',independence:0},
  {targetId:'a',x:'2026-04-03',dataCollectionType:'percent_correct',independence:80},
  {targetId:'a',x:'2026-04-10',dataCollectionType:'frequency',frequency:'0'},
  {targetId:'a',x:'2026-04-12',dataCollectionType:'frequency',frequency:2},
  {targetId:'b',x:'2026-04-03',historicalImportMeasurementType:'percentage',independence:60}
];
const build=(points=observations,type)=>buildSkillMeasurementChart(program,targets,points,type);

test('skill observation metadata is resolved without current-plan inference and conflicts are excluded',()=>{
  for(const record of [
    {dataCollectionType:'frequency',historicalImportMeasurementType:'percentage',frequency:4},
    {dataCollectionType:'percent_correct',historicalImportMeasurementType:'frequency',independence:40},
    {dataCollectionType:'duration',independence:40},
    {historicalImportMeasurementType:'rate',frequency:3},
    {frequency:3}, {independence:40,frequency:3}, {}
  ]) assert.equal(skillGraphMeasurement(record),null);
  assert.equal(skillGraphMeasurement({independence:0,trials:5,correct:0}),'percent_correct');
  assert.equal(skillGraphMeasurement({historicalImportMeasurementType:'percentage',independence:0}),'percent_correct');
  assert.equal(skillGraphMeasurement({dataCollectionType:'frequency',frequency:null}),'frequency');
  const ambiguous=build([{targetId:'a',x:'2026-04-01',frequency:5}]);
  assert.equal(ambiguous.ambiguousCount,1);
  assert.equal(ambiguous.series.length,0);
});

test('single-unit programs select their only type; mixed histories partition before series and calculations',()=>{
  const before=structuredClone(observations);
  const percent=build(observations,'percent_correct'),frequency=build(observations,'frequency');
  assert.deepEqual(percent.measurementTypes,['percent_correct','frequency']);
  assert.deepEqual(percent.series[0].points.map(p=>[p.x,p.y]),[['2026-04-01',0],['2026-04-03',80]]);
  assert.deepEqual(frequency.series[0].points.map(p=>[p.x,p.y]),[['2026-04-10',0],['2026-04-12',2]]);
  assert.equal(frequency.series.length,1);
  assert.deepEqual(buildMovingAverageSeriesSet(percent.series)[0].points.map(p=>p.y),[0,40]);
  assert.deepEqual(buildMovingAverageSeriesSet(frequency.series)[0].points.map(p=>p.y),[0,1]);
  const options={treatmentPhaseLine:{date:'2026-04-02'},phaseMarkers:[{date:'2026-04-03',label:'Target mastered',phaseType:'targetMastered'}]};
  const analysis=buildGraphAnalysis(percent.series,options);
  assert.equal(analysis.analyses[0].baselineLevel,0);
  assert.equal(analysis.analyses[0].treatmentLevel,80);
  assert.equal(buildClinicalGraphModel(percent.series,options).phaseMarkers[0].date,'2026-04-03');
  assert.deepEqual(build(observations.slice(0,2)).measurementTypes,['percent_correct']);
  assert.deepEqual(build(observations.slice(2,4)).measurementTypes,['frequency']);
  assert.deepEqual(skillMeasurementSettings(percent),{mode:'percent_correct',maxY:100,yStep:10,yLabel:'Percent correct',emptyMessage:'No percentage data for this program'});
  assert.equal(skillMeasurementSettings(frequency).yLabel,'Frequency');
  assert.equal(skillMeasurementSettings(frequency).maxY,undefined);
  assert.deepEqual(observations,before);
});

test('typed missing values remain unavailable, zeros survive, and selected dates retain sequence spacing',()=>{
  for(const type of ['percent_correct','frequency']) {
    const values=[0,'0',null,undefined,'','  ','invalid',NaN,Infinity];
    const chart=build(values.map((value,i)=>({targetId:'a',x:`2026-04-${String(i+1).padStart(2,'0')}`,dataCollectionType:type,[type==='frequency'?'frequency':'independence']:value})),type);
    assert.deepEqual(chart.series[0].points.map(p=>p.y),[0,0,...Array(7).fill(null)]);
    assert.deepEqual(buildMovingAverageSeriesSet(chart.series)[0].points.map(p=>p.y),[0,0,...Array(7).fill(null)]);
  }
  const dates=['2026-04-01','2026-04-03','2026-04-11'];
  const x=buildChartLayout(dates,64,720,null).dateXPositions;
  assert.ok(Math.abs((x[1]-x[0])/(x[2]-x[0])-0.5)<1e-9);
});

const read=file=>readFileSync(new URL(`../public/${file}`,import.meta.url),'utf8');
const app=read('app.js');
function extract(name) {
  const match=app.match(new RegExp(`^function ${name}\\([^\\n]*\\{[\\s\\S]*?^}`,'m'));
  assert.ok(match,name);return match[0];
}
let browser;
before(async()=>{browser=await chromium.launch({headless:true});});
after(async()=>{await browser?.close();});

async function fixture(t, points=observations, chartTargets=targets, savedClient={}) {
  const page=await browser.newPage();t.after(()=>page.close());
  page.on('pageerror', error => console.error('BROWSER ERROR:', error.message));
  page.on('console', message => {
    if (message.type() === 'error') console.error('BROWSER CONSOLE:', message.text());
  });
  await page.route('**/*',route=>route.abort());
  await page.setContent(`<style>${read('styles.css')}</style><main class="graphs-shell" data-view-panel="graphs"><section class="graphs-panel"><div id="ranges"></div><div id="skills"></div></section></main><div id="modal" class="modal-shell hidden"><h2></h2><p></p><canvas></canvas><div id="modal-legend"></div><div id="modal-analysis"></div></div>`);
  const moduleSource=read('report-snapshot.js')+'\n'+read('graph-values.js')+'\n'+read('skill-graph-measurements.js').replace(/^import .*;$/gm,'')+'\n'+read('charts.js').replace(/^import .*;$/gm,'');
  const names=['bindGraphRangePicker','graphDisplayRangeLabel','resolvedBehaviorGraphRangePreset','masteryMarkersForProgram','graphPhaseLineStoreForClient','storedPhaseLinesForGraph','graphPhaseConfig','graphPhaseMarkers','customPhaseLinesForGraph','graphTreatmentPhaseLine','treatmentPhaseRecordForGraph','selectTreatmentPhaseRecord','configuredTargetsForProgram','skillGraphRange','skillGraphSessions','behaviorGraphRange','behaviorGraphRangeLabel','latestSessionDate','filterSessionsByGraphRange','hasFullClientSessions','renderGraphRangeControls','renderCharts','skillChartInputs','skillChartFromInputs','buildProgramSkillChart','skillChartSettings','buildSkillChartsByDomain','renderSkillCharts','renderSkillProgramPanel','renderSkillMeasurementControl','bindSkillMeasurementControls','drawSkillChartSet','openProgramGraphModal','handleGraphAnalysisControlChange','renderGraphLegendMarkup','renderReportProgramInfo'];
  await page.addScriptTag({type:'module',content:moduleSource+`
    const state={sessionsLoadedScope:'client',sessionsLoadedClientId:'client',activeGraphTab:'skills',behaviorGraphRangePreset:'default',activeClientId:'client',skillGraphMeasurements:{},graphPhaseSaves:new Map(),graphPhaseCache:new WeakMap(),graphAnalysisRenderToken:0,activeGraphDomain:'',graphTrendVisibility:{'skill:p':true}};
    const skillCharts=document.querySelector('#skills');
    const programGraphModal=document.querySelector('#modal');
    const programGraphModalTitle=programGraphModal.querySelector('h2');
    const programGraphModalSubtitle=programGraphModal.querySelector('p');
    const programGraphModalCanvas=programGraphModal.querySelector('canvas');
    const programGraphModalLegend=document.querySelector('#modal-legend');
    const programGraphModalAnalysis=document.querySelector('#modal-analysis');
    const program=${JSON.stringify(program)}, targets=${JSON.stringify(chartTargets)};
    const sessions=${JSON.stringify(points)}.map((entry,i)=>({id:'session-'+i,date:entry.x,entry}));
    const currentSessions=()=>sessions.slice().reverse();
    const currentAuthorizationRange=()=>({startDate:'2026-07-01',endDate:'2026-12-31'});
    const currentClientSessionSummary=()=>({});
    const graphRangeControls=document.querySelector('#ranges');
    const behaviorChartPanel=null,graphsMessage=null;
    const behaviorCharts=document.createElement('div'),parentTrainingCharts=document.createElement('div'),graphDomainTabs=document.createElement('div');
    const renderGraphScopeTabs=()=>{},graphScopeVisibility=()=>({showSkillCharts:true});
    program.targets=targets;
    const client={profile:{graphPhaseLines:{['skill:'+program.id]:[{id:'phase',phaseType:'treatment',date:'2026-04-02'}]}},...${JSON.stringify(savedClient)}};
    const currentClient=()=>client, currentView=()=>'graphs';
    import {sanitizeCustomPhaseLines,graphPhaseStoreSource} from ${JSON.stringify('data:text/javascript,'+encodeURIComponent(read('report-utils.js')))};
    const targetEntries=session=>[{programId:program.id,...session.entry}];
    const isActualTargetEntry=()=>true;
    const clientPrograms=()=>[program];
    const groupedProgramsByDomain=programs=>[['Synthetic',programs]];
    const renderGraphDomainTabs=()=>{};
    const graphTrendKey=(kind,id)=>kind+':'+id;
    const trendLineEnabled=key=>state.graphTrendVisibility[key] ?? true;
    const renderSkillDataManagerMarkup=()=>'';
    const renderCustomPhaseLineManager=()=>'';
    const renderGraphAnalysisMarkup=analysis=>'<p data-analysis>Baseline '+analysis.analyses[0]?.baselineLevel+'; Treatment '+analysis.analyses[0]?.treatmentLevel+'</p>';
    const renderReportGraphAnalysisMarkup=renderGraphAnalysisMarkup;
    const queueGraphAnalysisBatch=tasks=>tasks.forEach(task=>task());
    const escapeHtml=value=>String(value).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
    ${names.map(extract).join('\n')}
    skillCharts.addEventListener("change",handleGraphAnalysisControlChange);
    programGraphModal.addEventListener("change",handleGraphAnalysisControlChange);
    window.render=renderCharts;
    window.renderReport=()=>drawSkillChartSet(sessions,skillCharts,'report-program-chart',true);
    const snapshot=sanitizeClinicalSnapshot({version:1,programs:[{...program,name:'Captured program',objective:'Captured objective',targets:targets.map(t=>({...t,name:'Captured '+t.name,status:'mastered'}))}],phases:{['skill:'+program.id]:{treatmentPhaseLine:{date:'2026-04-03'},phaseMarkers:[{date:'2026-04-04',label:'Captured marker',detail:'Captured target'}]}}});
    window.renderSnapshot=()=>{
      program.name='Changed live program'; program.objective='Changed live objective';
      drawSkillChartSet(sessions,skillCharts,'report-program-chart',true,snapshot);
    };
    window.openSkillModal=()=>openProgramGraphModal(program.id);
    window.chartData=canvas=>{
      const {series,options}=canvas.__clinicalGraphRenderState;
      return {programId:canvas.dataset.programChart,series:deriveProgramPhases(series,options),
        events:canvas.__clinicalGraphLayout.events.map(event=>[event.id,event.date,event.intervalIndex])};
    };
    window.modalState=()=>programGraphModalCanvas.__clinicalGraphRenderState;
    window.graphState=()=>document.querySelector('canvas').__clinicalGraphRenderState;
    window.render();
  `});
  await page.waitForFunction(()=>window.graphState?.());
  return page;
}

test('mixed skill selector updates actual rendering, legend, axis, analysis and keyboard focus',async t=>{
  const page=await fixture(t);
  const picker=page.getByRole('combobox',{name:'Measurement'});
  assert.equal(await picker.count(),1);
  assert.equal(await picker.inputValue(),'percent_correct');
  assert.match(await page.locator('[data-analysis]').textContent(),/Baseline 0; Treatment 80/);
  assert.match(await page.locator('.graph-legend').textContent(),/Percent only/);
  assert.equal((await page.evaluate(()=>graphState().options)).maxY,100);
  await picker.selectOption('frequency');
  const frequency=await page.evaluate(()=>graphState());
  assert.equal(frequency.options.yLabel,'Frequency');
  assert.equal(frequency.options.maxY,undefined);
  assert.deepEqual(frequency.series[0].points.map(p=>p.y),[0,2]);
  assert.equal(await page.locator('[data-analysis]').count(),0);
  assert.match(await page.locator('#skills').textContent(),/Frequency observations are shown as raw counts/);
  assert.match(await page.locator('.graph-legend').textContent(),/Target A/);
  assert.equal(await picker.evaluate(node=>node===document.activeElement),true);
  await picker.selectOption('percent_correct');
  assert.equal((await page.evaluate(()=>graphState().options)).yLabel,'Percent correct');
  assert.equal(await page.locator('[data-analysis]').count(),1);
  for(const width of [1440,1024,768,390,320]) {
    await page.setViewportSize({width,height:1000});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  }
  await page.evaluate(()=>window.renderReport());
  await picker.selectOption('frequency');
  assert.deepEqual(await page.evaluate(()=>graphState().series[0].points.map(p=>p.dataCollectionType)),['frequency','frequency']);
});

test('single-type charts omit selector and ambiguous-only charts show an exclusion notice',async t=>{
  for(const points of [observations.slice(0,2),observations.slice(2,4),[{targetId:'a',x:'2026-04-01',frequency:4}]]) {
    const page=await fixture(t,points);
    assert.equal(await page.getByRole('combobox',{name:'Measurement'}).count(),0);
    if(points.length===1) {
      assert.match(await page.locator('[role="status"]').textContent(),/1 observation\(s\) excluded/);
      assert.equal((await page.evaluate(()=>graphState().series)).length,0);
    }
  }
});

test('skill modal switches measurements without mixing historical points',async t=>{
  const page=await fixture(t);
  await page.evaluate(()=>openSkillModal());
  await page.waitForFunction(()=>modalState()?.options.yLabel==='Percent correct');
  const picker=page.locator('#modal').getByRole('combobox',{name:'Measurement'});
  await picker.selectOption('frequency');
  await page.waitForFunction(()=>modalState()?.options.yLabel==='Frequency');
  assert.deepEqual(await page.evaluate(()=>modalState().series[0].points.map(p=>p.y)),[0,2]);
  assert.match(await page.locator('#modal-analysis').textContent(),/raw counts/);
  await picker.selectOption('percent_correct');
  await page.waitForFunction(()=>modalState()?.options.yLabel==='Percent correct');
  assert.equal(await page.locator('#modal [data-skill-measurement]').count(),1);
  assert.match(await page.locator('#modal-analysis').textContent(),/Baseline 0; Treatment 80/);
});


test('moving average remains independently controllable across measurements and narrow layouts',async t=>{
  const page=await fixture(t);
  const toggle=page.getByRole('checkbox',{name:'Show moving average',exact:true});
  const picker=page.getByRole('combobox',{name:'Measurement'});
  assert.equal(await toggle.isChecked(),true);
  assert.match(await page.locator('.graph-legend').textContent(),/5-session moving average/);
  await picker.selectOption('frequency');
  assert.equal(await toggle.isChecked(),true);
  assert.equal((await page.evaluate(()=>graphState().options)).showTrendLine,true);
  await toggle.uncheck();
  assert.equal((await page.evaluate(()=>graphState().options)).showTrendLine,false);
  assert.doesNotMatch(await page.locator('.graph-legend').textContent(),/5-session moving average/);
  assert.equal(await toggle.evaluate(el=>el===document.activeElement),true);
  await picker.selectOption('percent_correct');
  assert.equal(await toggle.isChecked(),false);
  assert.equal((await page.evaluate(()=>graphState().options)).showTrendLine,false);
  await toggle.check();
  for(const width of [1440,1024,768,390,320]) {
    await page.setViewportSize({width,height:1000});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    assert.equal(await toggle.locator('..').evaluate(el=>getComputedStyle(el).whiteSpace),'nowrap');
  }
  assert.doesNotMatch(read('app.js'),/Show trend line/);
  assert.doesNotMatch(extract('renderGraphAnalysisMarkup'),/data-graph-trend-toggle/);
  assert.match(extract('renderGraphAnalysisMarkup'),/"Trend"/);
});


test('snapshot skill report keeps objective, target labels and phases while observations remain live',async t=>{
  const page=await fixture(t);
  await page.evaluate(()=>renderSnapshot());
  assert.match(await page.locator('#skills').textContent(),/Captured objective/);
  assert.match(await page.locator('#skills').textContent(),/Mastered \/ maintenance targets/);
  assert.doesNotMatch(await page.locator('#skills').textContent(),/Changed live/);
  let rendered=await page.evaluate(()=>graphState());
  assert.match(rendered.series[0].name,/Captured/);
  assert.equal(rendered.options.treatmentPhaseLine.date,'2026-04-03');
  assert.equal(rendered.options.phaseMarkers[0].label,'Captured marker');
  await page.getByRole('combobox',{name:'Measurement'}).selectOption('frequency');
  rendered=await page.evaluate(()=>graphState());
  assert.equal(rendered.options.yLabel,'Frequency');
  assert.equal(rendered.options.treatmentPhaseLine.date,'2026-04-03');
  assert.deepEqual(rendered.series[0].points.map(p=>p.y),[0,2]);
});

test('planning and graphing render identical identified observations, phases and mastery intervals for each range', async t => {
  const chartTargets = Array.from({length:12}, (_,i) => ({id:'t'+i, name:'Target '+i}));
  const points = [
    ...chartTargets.map(({id}) => ({targetId:id, x:'2026-05-10', independence:0})),
    {targetId:'t0', x:'2026-06-10', independence:50},
    {targetId:'t0', x:'2026-07-10', independence:100},
    {targetId:'t1', x:'2026-07-11', independence:90},
    {programId:'other', targetId:'t0', x:'2026-07-11', independence:1}
  ];
  const client = {
    profile:{graphPhaseLines:{'skill:program':[{id:'start', phaseType:'environmental', clinicalPhase:'intervention',
      historicalDecision:true, baselineBefore:true, date:'2026-06-10', label:'Treatment'}]}},
    planChangeLog:['t0','t1'].map((targetId,i) => ({id:'mastery'+i, type:'target-status-changed', toStatus:'mastered',
      targetId, programId:'program', date:'2026-07-1'+i}))
  };
  const page = await fixture(t, points, chartTargets, client);
  await page.evaluate(() => openSkillModal());
  async function compareViews() {
    await page.evaluate(() => new Promise(requestAnimationFrame));
    const main = await page.locator('#skills canvas').evaluate(canvas => chartData(canvas));
    const modal = await page.locator('#modal canvas').evaluate(canvas => chartData(canvas));
    assert.deepEqual(main,modal);
    assert.equal(main.programId,'program');
    return main;
  }
  const full = await compareViews();
  assert.deepEqual(full.series.map(item => item.meta.targetId), chartTargets.map(t => t.id));
  assert.equal(full.series.flatMap(item => item.points).length,15);
  assert.ok(full.series.every(item => item.points[0].effectiveProgramPhase === 'baseline'));
  assert.deepEqual(full.events.map(([id]) => id).sort(), ['mastery0','mastery1','start']);
  await page.selectOption('#behavior-graph-range-preset','authorization');
  const planRange = page.locator('#plan-graph-range-preset');
  assert.equal(await planRange.inputValue(), 'all');
  assert.deepEqual(await page.locator('#modal canvas').evaluate(canvas => chartData(canvas)), full);
  await planRange.selectOption('authorization');
  const july = await compareViews();
  assert.deepEqual(july.series.map(item => item.meta.targetId), ['t0','t1']);
  assert.deepEqual(july.series.flatMap(item => item.points.map(p => [p.x,p.y,p.effectiveProgramPhase])),
    [['2026-07-10',100,'intervention'],['2026-07-11',90,'intervention']]);
  assert.deepEqual(july.events.map(([id]) => id).sort(), ['mastery0','mastery1']);
  await planRange.selectOption('custom');
  await page.locator('#modal').getByLabel('Start date').fill('2026-07-11');
  await page.waitForFunction(() => modalState().series.length === 1);
  assert.equal(await page.locator('#behavior-graph-range-preset').inputValue(),'authorization');
  assert.deepEqual(await page.locator('#skills canvas').evaluate(canvas => chartData(canvas)), july);
  await page.evaluate(() => openSkillModal());
  assert.equal(await planRange.inputValue(),'all');
  await page.selectOption('#behavior-graph-range-preset','all');
  assert.deepEqual(await compareViews(),full);
});
