import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright';
import {objectiveMilestones, behaviorGraphMeasurement, behaviorObservationValues, behaviorMeasurementGate, buildBehaviorMeasurementAnalysis} from '../public/behavior-graph-measurements.js';

const labels={frequency:'Frequency',percentage:'Percentage',duration:'Duration (unit unspecified)',rate:'Rate (denominator unspecified)',intensity:'Intensity (scale unspecified)'};
const series=(types,values=types.map((_,i)=>i*10))=>[{name:'Synthetic',meta:{behaviorId:'b'},points:types.map((measurementType,i)=>({x:`2026-04-${String(i+1).padStart(2,'0')}`,measurementType,y:values[i]}))}];

test('behavior classification honors metadata, conflicts, and import provenance without plan inference',()=>{
  assert.equal(behaviorGraphMeasurement({frequency:0}),'frequency');
  assert.equal(behaviorGraphMeasurement({frequency:'0'}),'frequency');
  for(const type of Object.keys(labels)) {
    assert.equal(behaviorGraphMeasurement({frequency:0,historicalImportMeasurementType:type}),type);
  }
  assert.equal(behaviorGraphMeasurement({frequency:0,measurementType:'count'}),'frequency');
  for(const entry of [
    {frequency:1,historicalImportMeasurementType:'percentage',measurementType:'frequency'},
    {frequency:1,historicalImportMeasurementType:'rate',dataCollectionType:'duration'},
    {frequency:1,historicalImportMeasurementType:'unknown'},
    {frequency:1,historicalImportMeasurementType:'fidelity'},
    {frequency:1,historicalImportRowId:'row'},
    {frequency:1,historicalImportBatchId:'batch'},{}
  ]) assert.equal(behaviorGraphMeasurement(entry),null);
  assert.equal(behaviorGraphMeasurement({frequency:1},{source:'historical_import'}),null);
  assert.equal(behaviorGraphMeasurement({frequency:1},{historicalImport:{batchId:'batch'}}),null);
});

test('legacy frequency spelling and observation-level evidence preserve zeros without assigning imported units by default',()=>{
  for (const alias of [' Frequency ', 'COUNT', 'Occurrences', 'Event-count', 'Frequency (Count)']) {
    assert.equal(behaviorGraphMeasurement({historicalImportMeasurementType:alias,measurementType:'frequency'}),'frequency');
  }
  assert.equal(behaviorGraphMeasurement({historicalImportMeasurementType:'count',dataCollectionType:'Value'}),'frequency');
  assert.equal(behaviorGraphMeasurement({historicalImportMeasurementType:'Value',frequency:1}),null);
  const imported={source:'historical_import'};
  const values=(row,session)=>behaviorObservationValues(row,session).map(point=>[point.measurementType,point.y]);
  assert.deepEqual(values({frequency:0, duration:'2', intensity:3}),[['frequency',0],['duration',2],['intensity',3]]);
  assert.deepEqual(values({occurrences:'0'},imported),[['frequency',0]]);
  assert.deepEqual(values({duration:4},imported),[['duration',4]]);
  assert.deepEqual(values({frequency:'0'},imported),[[null,0]]);
  assert.deepEqual(values({frequency:9,historicalImportMeasurementType:'rate',measurementType:'frequency'},imported),[[null,9]]);
  assert.deepEqual(values({frequency:null, intensity:'low'}),[['frequency',null]]);
});

test('homogeneous types preserve numeric values, scaling, phases and averaging formulas',()=>{
  for(const [type,label] of Object.entries(labels)) {
    const data=series([type,type,type],[0,20,40]);
    data[0].points[0].phase="baseline";
    const before=structuredClone(data);
    const gate=behaviorMeasurementGate(data);
    assert.equal(gate.blocked,false);
    assert.equal(gate.settings.yLabel,label);
    assert.equal(gate.settings.maxY,type==='percentage'?100:undefined);
    assert.equal(gate.settings.yStep,type==='percentage'?10:1);
    const analysis=buildBehaviorMeasurementAnalysis(data,{treatmentPhaseLine:{date:'2026-04-02'}});
    assert.equal(analysis.analyses[0].baselineLevel,0);
    assert.equal(analysis.analyses[0].treatmentLevel,30);
    assert.deepEqual(analysis.analyses[0].movingAveragePoints.map(p=>p.y),[0,10,20]);
    assert.equal(analysis.phaseBoundary.configuredDate,'2026-04-02');
    if(type!=='frequency') assert.doesNotMatch(analysis.analyses[0].interpretation,/frequency/i);
    assert.deepEqual(data,before);
  }
});

test('mixed single behaviors and overview axes are withheld from curves, smoothing and analysis',()=>{
  for(const types of [['frequency','percentage'],['frequency','duration'],['rate','duration']]) {
    for(const data of [series(types),types.flatMap(type=>series([type]))]) {
      assert.equal(behaviorMeasurementGate(data).blocked,true);
      assert.deepEqual(behaviorMeasurementGate(data).series,[]);
      assert.deepEqual(buildBehaviorMeasurementAnalysis(data).analyses,[]);
      assert.match(buildBehaviorMeasurementAnalysis(data).measurementNotice,/different measurement types/);
    }
  }
});

test('ambiguous records never enter numeric interpretation; missing values and explicit zeros keep existing semantics',()=>{
  const data=series(['frequency',null,'frequency','frequency','frequency'],[0,999,null,'0',Infinity]);
  data[0].points[0].phase="baseline";
  const gate=behaviorMeasurementGate(data);
  assert.equal(gate.blocked,false);
  assert.equal(gate.ambiguousCount,1);
  assert.deepEqual(gate.series[0].points.map(p=>p.y),[0,null,'0',Infinity]);
  const analysis=buildBehaviorMeasurementAnalysis(data,{treatmentPhaseLine:{date:'2026-04-02'}});
  assert.equal(analysis.analyses[0].baselineLevel,0);
  assert.equal(analysis.analyses[0].treatmentLevel,0);
  assert.deepEqual(analysis.analyses[0].movingAveragePoints.map(p=>p.y),[0,null,0,null]);
  assert.equal(behaviorMeasurementGate(series([null])).blocked,true);
  assert.deepEqual(buildBehaviorMeasurementAnalysis(series([null])).analyses,[]);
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
async function fixture(t) {
  const page=await browser.newPage();t.after(()=>page.close());
  await page.route('**/*',route=>route.abort());
  await page.setContent(`<style>${read('styles.css')}</style><div class="graphs-shell"><div id="charts"></div><div id="overview"></div></div>`);
  const modules=['behavior-objectives.js','report-snapshot.js','graph-values.js','charts.js','behavior-graph-measurements.js'].map(file=>read(file).replace(/^import .*;$/gm,'')).join('\n');
  const names=['behaviorChartSeries','buildBehaviorChart','drawBehaviorChartSet','renderBehaviorGraphLegendMarkup','renderGraphLegendMarkup','renderGraphAnalysisMarkup','renderReportGraphAnalysisMarkup','renderGraphMetricCell','formatAnalysisMetric'];
  await page.addScriptTag({type:'module',content:modules+`
    ${read("report-utils.js").match(/export function validReportDate[^]*?\n}/)[0]}
    window.replaceReportCanvases = ${extract("replaceReportCanvases")};
    const state={graphAnalysisRenderToken:0,behaviorGraphAnalyzeAllData:false,behaviorGraphShowPoints:true};
    const reportForm={elements:{startDate:{value:''}}};
    let sessions=[];
    const clientBehaviors=()=>[{id:'b',name:'Behavior B'},{id:'c',name:'Behavior C'}];
    const behaviorEntriesForSession=session=>session.behaviors;
    const currentSessions=()=>sessions;
    const behaviorGraphRange=()=>({startDate:'',endDate:'',label:'All data'});
    const visibleBehaviorIds=()=>['b','c'];
    const graphTrendKey=(prefix,id)=>prefix+':'+id;
    const trendLineEnabled=()=>true;
    const graphPhaseConfig=()=>({treatmentPhaseLine:window.testPhaseConfig ? window.testPhaseConfig.treatmentPhaseLine : {date:'2026-04-02'},phaseMarkers:[]});
    const renderCustomPhaseLineManager=()=>'';
    const renderBehaviorDataManagerMarkup=()=>'';
    const anySeriesDataBeforeRange=()=>false;
    const queueGraphAnalysisBatch=tasks=>tasks.forEach(task=>task());
    const buildCompactGraphAnalysisSentence=entry=>entry.interpretation;
    const escapeHtml=value=>String(value).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
    ${names.map(extract).join('\n')}
    // Exercise the standalone Graph view's mixed-unit overview separately.
    function drawOverview(records,context) {
      const host=document.querySelector('#overview');
      host.innerHTML='<canvas></canvas>';
      const config=context?snapshotPhaseConfig(context,'behavior:overview'):graphPhaseConfig();
      drawBehaviorMeasurementChart(host.firstChild,behaviorChartSeries(records,context?.behaviors),{graphType:"behavior",...config});
    }
    window.render=(records,allRecords=null)=>{
      sessions=records; state.behaviorGraphAnalyzeAllData=Boolean(allRecords);
      const allSeries=allRecords ? behaviorChartSeries(allRecords) : behaviorChartSeries(records);
      drawBehaviorChartSet(records,document.querySelector('#charts'),'behavior-test',{layoutMode:'graphs',allSeries});
      drawOverview(records);
    };
    window.renderSnapshot=records=>{
      sessions=records;
      const context=sanitizeClinicalSnapshot({version:1,behaviors:[{id:'b',name:'Captured retired behavior',status:'inactive',reductionObjectives:window.snapshotObjectives}],phases:{'behavior:b':window.testPhaseConfig || {treatmentPhaseLine:{date:'2026-04-03'},phaseMarkers:[]},'behavior:overview':window.testPhaseConfig || {treatmentPhaseLine:{date:'2026-04-03'},phaseMarkers:[]}}});
      drawBehaviorChartSet(records,document.querySelector('#charts'),'report-behavior-test',{context,visibleBehaviorIds:['b']});
      drawOverview(records,context);
    };
    window.drawSafety=drawBehaviorMeasurementChart;
  `});
  await page.waitForFunction(()=>window.render);
  return page;
}
const records=types=>types.map((type,i)=>({id:`s${i}`,date:`2026-04-${String(i+1).padStart(2,'0')}`,behaviors:[{behaviorId:'b',frequency:i*20,historicalImportMeasurementType:type}]}));

test('behavior detail and overview draw separate axes for incompatible measures and isolated points for unknown units',async t=>{
  const page=await fixture(t);
  for(const [type,label] of Object.entries(labels)) {
    await page.evaluate(data=>render(data),records([type,type]));
    const rendered=await page.locator('#charts canvas').evaluate(canvas=>({hidden:canvas.classList.contains('hidden'),state:canvas.__clinicalGraphRenderState}));
    assert.equal(rendered.hidden,false);
    assert.equal(rendered.state.options.yLabel,label);
    assert.equal(rendered.state.options.maxY,type==='percentage'?100:undefined);
    assert.equal(rendered.state.series[0].points[0].y,0);
    assert.match(await page.locator('#charts [data-graph-analysis]').textContent(),new RegExp(label.replace(/[()]/g,'\\$&')));
  }
  for(const types of [['frequency','percentage'],['frequency','duration'],['rate','duration'],['frequency','rate','duration','percentage','intensity'],['unknown','unknown']]) {
    await page.evaluate(data=>render(data),records(types));
    for(const selector of ['#charts','#overview']) {
      const plots=await page.locator(`${selector} canvas:visible`).evaluateAll(nodes=>nodes.map(node=>node.__clinicalGraphRenderState));
      assert.deepEqual(plots.map(p=>p.options.yLabel),types.map(type=>labels[type] || 'Measurement unspecified'));
      assert.deepEqual(plots.map(p=>p.series[0].points.map(point=>point.y)),types.map((_,i)=>[i*20]));
      if(types[0]==='unknown') assert.ok(plots.every(p=>!p.options.showTrendLine));
    }
    const notices=(await page.locator('#charts').innerText()).match(/different measurement types|unclear or conflicting/g);
    assert.equal(notices?.length,1);
    assert.equal(await page.locator('#charts [data-graph-analysis]').count(),0);
  }
});

test('overview separates different homogeneous behaviors; Analyze all data is gated independently of visible range',async t=>{
  const page=await fixture(t);
  const data=records(['frequency','percentage']);
  data[1].behaviors[0].behaviorId='c';
  await page.evaluate(data=>render(data),data);
  assert.equal(await page.locator('#charts canvas:visible').count(),2);
  assert.equal(await page.locator('#overview canvas:visible').count(),2);
  const mixed=records(['frequency','percentage']);
  await page.evaluate(data=>render([data[0]],data),mixed);
  assert.equal(await page.locator('#charts canvas').isVisible(),true);
  assert.equal(await page.locator('#charts [data-graph-analysis]').count(),0);
  assert.match(await page.locator('#charts [data-behavior-analysis]').textContent(),/different measurement types/);
});

test('every behavior canvas and analysis entry point uses the gate',()=>{
  for(const name of ['openBehaviorGraphModal','renderCharts','drawBehaviorChartSet']) {
    assert.match(extract(name),/drawBehaviorMeasurementChart\(/);
  }
  for(const name of ['openBehaviorGraphModal','renderCharts','drawBehaviorChartSet']) assert.match(extract(name),/buildBehaviorMeasurementAnalysis\(/);
});


test('snapshot behavior report uses retired catalog names and captured phases without bypassing measurement safety',async t=>{
  const page=await fixture(t);
  await page.evaluate(data=>renderSnapshot(data),records(['frequency','frequency']));
  for(const selector of ['#charts canvas','#overview canvas']) {
    const state=await page.locator(selector).evaluate(c=>c.__clinicalGraphRenderState);
    assert.equal(state.series[0].name,'Captured retired behavior');
    assert.equal(state.series[0].meta.status,'inactive');
    assert.equal(state.series[0].points[0].y,0);
    assert.equal(state.options.treatmentPhaseLine.date,'2026-04-03');
  }
  await page.evaluate(data=>renderSnapshot(data),records(['frequency','percentage']));
  assert.equal(await page.locator('#charts canvas:visible').count(),2);
  assert.equal(await page.locator('#overview canvas:visible').count(),2);
});

test('out-of-order imported rows and same-session repeats retain dates, phase and target identity in both views',async t=>{
  const page=await fixture(t);
  const data=records([' Frequency ','COUNT','Occurrences']).reverse();
  for (const session of data) session.source='historical_import';
  data[2].behaviors[0].phase='baseline';
  data[0].behaviors.push({behaviorId:'b',measurementType:'rate',frequency:0});
  data[1].behaviors.push({behaviorId:'b',count:7});
  for(const render of ['render','renderSnapshot']){
    const april2Phase=render==='render'?'intervention':null;
    const expected=[['Frequency',[[0,'baseline'],[20,april2Phase],[7,april2Phase],[40,'intervention']]],
      ['Rate (denominator unspecified)',[[0,'intervention']]]];
    await page.evaluate(([render,data])=>window[render](data),[render,data]);
    for(const selector of ['#charts','#overview']){
      const plots=await page.locator(selector+' canvas').evaluateAll(nodes=>nodes.map(node=>{
        const {options,series}=node.__clinicalGraphRenderState;
        return [options.yLabel,node.__clinicalGraphLayout.observationAnchors.map(({point})=>[point.y,point.effectiveProgramPhase]),options.treatmentPhaseLine.date];
      }));
      assert.deepEqual(plots.map(p=>p.slice(0,2)),expected);
      assert.ok(plots.every(p=>p[2]===(render==='render'?'2026-04-02':'2026-04-03')));
    }
  }
});

test('regular and snapshot graphs retain documented phases and unclassified measurements across reporting ranges',async t=>{
  const page=await fixture(t);
  const data=records(Array(5).fill('frequency'));
  for (const session of data) session.source='historical_import';
  data[0].behaviors[0].phase='baseline';
  Object.assign(data[1].behaviors[0],{phase:'intervention',phaseDocumented:true});
  data[2].behaviors[0].phase='intervention'; // Original importer also wrote this for a blank cell.
  data[3].source='native';
  Object.assign(data[3].behaviors[0],{phase:'intervention',measurementType:'frequency'});
  delete data[3].behaviors[0].historicalImportMeasurementType;
  data[4].behaviors[0].frequency=null;
  const observations=async selector=>page.locator(selector+' canvas').evaluate(canvas=>({
    points:canvas.__graphInspection.groups.flatMap(g=>g.entries).filter(e=>e.kind==='observation').map(e=>[e.value,e.phase]),
    boundaries:canvas.__clinicalGraphLayout.events.map(e=>e.id)
  }));
  for (const render of ['render','renderSnapshot']) {
    for (const [boundary,eligible,expected] of [
      [null,data,[[0,'baseline'],[20,'intervention'],[40,null],[60,null]]],
      [{date:'2026-04-02',id:'automatic',sourceType:'autoTreatment'},data,[[0,'baseline'],[20,'intervention'],[40,null],[60,null]]],
      [{date:'2026-04-02',id:'saved',sourceType:'userTreatmentOverride'},data.slice(2),[[40,'intervention'],[60,'intervention']]]
    ]) {
      await page.evaluate(([render,records,treatmentPhaseLine])=>{
        window.testPhaseConfig={treatmentPhaseLine,phaseMarkers:[]};
        window[render](records);
      },[render,eligible,boundary]);
      for(const selector of ['#charts','#overview']){
        const plot=await observations(selector);
        assert.deepEqual(plot.points,expected);
        assert.deepEqual(plot.boundaries,[]);
      }
    }
  }
});

test('a saved transition retains its label when a documented observation contradicts a region heading',async t=>{
  const page=await fixture(t);
  const data=records(['frequency','frequency','frequency']);
  data[0].behaviors[0].phase='Treatment';
  const labels=await page.evaluate(data=>{
    const drawn=[];
    const original=CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText=function(text,...args){
      drawn.push(text);
      return original.call(this,text,...args);
    };
    window.testPhaseConfig={treatmentPhaseLine:{date:'2026-04-02',label:'Treatment'},phaseMarkers:[]};
    return ['render','renderSnapshot'].map(view=>{
      drawn.length=0;
      window[view](data);
      return drawn.filter(text=>['Baseline','Treatment'].includes(text));
    });
  },data);
  for(const view of labels) {
    assert.ok(view.includes('Treatment'));
    assert.ok(!view.includes('Baseline'));
  }
});

test('documented behavior observations control phase statistics and unknowns remain outside phase means',()=>{
  const data=series(Array(5).fill('frequency'),[0,4,8,12,90]);
  ['Baseline','Treatment','Treatment','Treatment',null].forEach((phase,i)=>{data[0].points[i].phase=phase;});
  const result=buildBehaviorMeasurementAnalysis(data).analyses[0];
  assert.deepEqual([result.baselineLevel,result.treatmentLevel,result.currentLevel,result.treatmentObservationCount],[0,8,12,3]);
  const conflict=buildBehaviorMeasurementAnalysis(data,{treatmentPhaseLine:{date:'2026-03-31'}}).analyses[0];
  assert.equal(conflict.baselineLevel,0);
});

test("verified milestones use the historical date, frozen criteria and unique objective IDs",()=>{
  const dates=["2024-09-03","2025-04-03","2026-10-03"];
  const rows=dates.map((mastered,i)=>({id:String(i),label:"STO "+(i+1),status:"Mastered",mastered,
    verifiedAt:"2026-12-29T14:00:00Z",verifiedBy:"reviewer",reduction:20*(i+1),target:8-i*2,baseline:{unit:"instances/session"}}));
  const behavior={id:"synthetic",reductionObjectives:{rows:[...rows,rows[1],
    {...rows[2],id:"active",status:"Active"}, {...rows[2],id:"pending",verifiedBy:""},
    {...rows[2],id:"missing",mastered:""}, {...rows[2],id:"invalid",mastered:"2026-02-30"}]}};
  const before=structuredClone(behavior);
  const markers=objectiveMilestones(behavior);
  assert.deepEqual(markers.map(m=>m.date),dates);
  assert.deepEqual(markers.map(m=>m.label),["STO 1 Met","STO 2 Met","STO 3 Met"]);
  assert.match(markers[0].detail,/20% reduction.*8.00 instances\/session.*reviewer.*2026-12-29/);
  assert.ok(markers.every(m=>m.behaviorId==="synthetic" && m.lineStyle==="dashed"));
  assert.deepEqual(objectiveMilestones(behavior,{startDate:dates[1],endDate:dates[1]}),[markers[1]]);
  assert.deepEqual(objectiveMilestones(behavior),markers);
  assert.deepEqual(behavior,before);
  rows[0].mastered="2024-09-04";
  assert.equal(objectiveMilestones(behavior)[0].date,"2024-09-04");
});

test("snapshot canvas and export include verified milestones alongside events without changing observations",async t=>{
  const page=await fixture(t);
  const result=await page.evaluate(records=>{
    window.testPhaseConfig={treatmentPhaseLine:{date:"2026-04-02"},phaseMarkers:[
      {id:"event",phaseType:"environmentalChange",date:"2026-04-03",label:"Schedule change"}]};
    const host=document.querySelector("#charts");
    const canvas=()=>host.querySelector("canvas");
    const points=()=>canvas().__clinicalGraphLayout.observationAnchors.map(({point,x})=>[point.x,x,point.y,point.effectiveProgramPhase]);
    const original=JSON.stringify(records);
    renderSnapshot(records);
    const before=points();
    const row={id:"s",status:"Mastered",mastered:"2026-04-03",verifiedAt:"2026-06-03",verifiedBy:"bcba",
      label:"STO 1",reduction:20,target:8,baseline:{value:10,unit:"instances/session"}};
    window.snapshotObjectives={rows:[row,{...row,id:"l",label:"LTO",mastered:"2026-04-04",reduction:100,target:0}]};
    renderSnapshot(records);
    renderSnapshot(records);
    const plot=canvas();
    const layout=plot.__clinicalGraphLayout;
    const clone=host.cloneNode(true);
    replaceReportCanvases(host,clone);
    return {before,after:points(),unchanged:original===JSON.stringify(records),
      exported:clone.querySelector("img").src===plot.toDataURL("image/png"),
      boundary:layout.phaseBoundary?.configuredDate,
      markers:layout.phaseMarkers.map(m=>[m.label,m.renderX]),
      inspected:plot.__graphInspection.groups.flatMap(g=>g.entries).filter(e=>e.objectiveMilestone).map(e=>e.detail)};
  },records(Array(5).fill("frequency")));
  assert.deepEqual(result.before,result.after);
  assert.ok(result.unchanged && result.exported);
  assert.equal(result.boundary,"2026-04-02");
  assert.deepEqual(result.markers.map(m=>m[0]).sort(),["LTO Met","STO 1 Met","Schedule change"]);
  assert.equal(new Set(result.markers.map(m=>m[1])).size,3);
  assert.equal(result.inspected.length,2);
  assert.match(result.inspected[0],/bcba/);
});
