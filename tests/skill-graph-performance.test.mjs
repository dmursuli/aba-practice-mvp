import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

function fixture() {
  const programs = Array.from({length:36}, (_, p) => ({
    id:'p'+p, name:'Program '+p, domain:'Domain '+(p%6),
    targets:Array.from({length:8}, (_, t) => ({id:'p'+p+'t'+t, name:'Target '+t}))
  }));
  const sessions = Array.from({length:720}, (_, i) => ({
    id:'s'+i, clientId:'c', date:new Date(Date.UTC(2025,0,1+Math.floor(i/2))).toISOString().slice(0,10),
    programs:Array.from({length:6}, (_, j) => ({
      programId:'p'+((i+j)%36),
      targets:Array.from({length:4}, (_, k) => ({
        targetId:'p'+((i+j)%36)+'t'+((i+k)%8),
        ...(i%7 ? {independence:(i+k)%101} : {dataCollectionType:'frequency',frequency:k})
      }))
    }))
  })).reverse();
  return {clients:[{id:'c',name:'Synthetic',programs}],sessions,activeClientId:'c',
    sessionsLoadedScope:'client',sessionsLoadedClientId:'c',activeGraphTab:'skills'};
}

async function openGraphFixture(t) {
  const browser=await chromium.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!=='http://graph.test') return route.abort();
    const file=url.pathname==='/'?'index.html':url.pathname.slice(1);
    if(!/^[\w.-]+\.(html|js|css)$/.test(file)) return route.abort();
    let body=await readFile(new URL('../public/'+file,import.meta.url),'utf8');
    if(file==='app.js') body=body.replace('init().catch(handleBootstrapFailure);',
      `window.metrics={reads:0,draws:0};
       window.graphFixture={
         state, renderCharts, reportForm, reportPreview, filteredReportSessions, drawFunderReportCharts,
         prepareFunderReportForExport, funderReportHtml, buildProgramSkillChart, buildGraphAnalysis,
         renderReportGraphAnalysisMarkup
       };
       const drawReportSkills=drawSkillChartSet;
       drawSkillChartSet=(...args)=>{
         const start=performance.now();
         drawReportSkills(...args);
         metrics.skillMs=performance.now()-start;
       };`)
      .replace('function targetEntries(session, programs) {','function targetEntries(session, programs) { window.metrics.reads++;');
    if(file==='charts.js') body=body.replace('export function drawLineChart(canvas, series, options = {}) {',
      'export function drawLineChart(canvas, series, options = {}) { window.metrics.draws++;');
    await route.fulfill({body,contentType:{js:'text/javascript',html:'text/html',css:'text/css'}[file.split('.').pop()]});
  });
  await page.goto('http://graph.test');
  t.after(()=>assert.deepEqual(errors,[]));
  return page;
}

test('Skills reads each selected session once and isolates measurement redraws', async t => {
  const page=await openGraphFixture(t);
  await page.evaluate(data=>{
    Object.assign(graphFixture.state,data);
    document.querySelector('#app-root').classList.remove('hidden');
    document.querySelector('[data-view-panel="graphs"]').classList.remove('hidden');
  },fixture());
  const times=await page.evaluate(async()=>{
    function measure(action) {
      metrics.reads=metrics.draws=0;
      const start=performance.now();
      action();
      return {...metrics,ms:Math.round(performance.now()-start)};
    }
    async function waitForAnalysis() {
      for (let frame=0; frame<180; frame++) {
        if (!document.querySelector('#skill-charts').textContent.includes('Loading graph analysis...')) return;
        await new Promise(requestAnimationFrame);
      }
      throw new Error('Skill analysis did not finish');
    }
    const start=performance.now();
    const open=measure(()=>graphFixture.renderCharts());
    await waitForAnalysis();
    const readyMs=Math.round(performance.now()-start);
    const domain=measure(()=>document.querySelectorAll('[data-graph-domain-tab]')[1].click());
    await waitForAnalysis();
    const picker=document.querySelector('#skill-charts [data-skill-measurement]');
    const otherCanvas=document.querySelectorAll('#skill-charts canvas')[1];
    const measurement=measure(()=>{
      picker.value='frequency';
      picker.dispatchEvent(new Event('change'));
    });
    const preserved=otherCanvas.isConnected;
    const range=measure(()=>{
      const control=document.querySelector('#behavior-graph-range-preset');
      control.value='last30';
      control.dispatchEvent(new Event('change'));
    });
    const rangedDates=[...document.querySelectorAll('#skill-charts canvas')].flatMap(canvas=>
      canvas.__clinicalGraphRenderState.series.flatMap(series=>series.points.map(point=>point.x))
    ).sort();
    document.querySelector('[data-graph-scope-tab="parent"]').click();
    const caregiverCanvases=document.querySelectorAll('#skill-charts canvas').length;
    document.querySelector('[data-graph-scope-tab="skills"]').click();
    const reentered=document.querySelectorAll('#skill-charts canvas').length;
    return {open,readyMs,domain,measurement,range,preserved,rangedDates:[rangedDates.at(0),rangedDates.at(-1)],caregiverCanvases,reentered};
  });
  t.diagnostic(JSON.stringify(times));
  assert.equal(times.open.reads,720);
  assert.equal(times.domain.reads,0);
  assert.equal(times.measurement.reads,0);
  assert.equal(times.measurement.draws,1);
  assert.equal(times.preserved,true);
  assert.equal(times.range.reads,60);
  assert.deepEqual(times.rangedDates,['2025-11-27','2025-12-26']);
  assert.equal(times.caregiverCanvases,0);
  assert.equal(times.reentered,6);
});

test('Funder Report shares one period index, isolates measurement edits and exports the previewed skill graphs', async t => {
  const page = await openGraphFixture(t);
  const data = fixture();
  const client = data.clients[0];
  const programs = structuredClone(client.programs);
  const phases = Object.fromEntries(programs.map(program => ['skill:'+program.id,{
    treatmentPhaseLine:{id:'boundary',date:'2025-06-01',label:'Treatment'},
    phaseMarkers:[{id:'mastery',date:'2025-08-01',label:'Target mastered',phaseType:'targetMastered',
      targetIds:[program.targets[0].id],position:'after-date'}]
  }]));
  phases['skill:p1'].treatmentPhaseLine.date='2025-01-02'; // Before the reporting period.
  phases['skill:p2'].phaseMarkers.push({id:'historical',date:'2025-05-01',label:'Treatment',
    phaseType:'environmental',clinicalPhase:'intervention',historicalDecision:true,baselineBefore:true});
  client.profile={funderReport:{clinicalSnapshot:{version:1,clientId:client.id,programs,phases}}};
  client.programs=client.programs.slice(1); // p0 is now historical but is in the snapshot.
  await page.evaluate(data=>{
    const f=window.graphFixture;
    Object.assign(f.state,data);
    f.reportForm.elements.startDate.value='2025-03-01';
    f.reportForm.elements.endDate.value='2025-11-30';
    document.querySelector('#app-root').classList.remove('hidden');
    document.querySelector('[data-view-panel="report"]').classList.remove('hidden');
    f.reportPreview.innerHTML='<div class="report-document"><div id="report-skill-charts"></div></div>';
    const period=f.filteredReportSessions().reverse();
    // Use the pre-optimization single-program path as the oracle.
    window.checkReport = () => {
      const snapshot=data.clients[0].profile.funderReport.clinicalSnapshot;
      return snapshot.programs.every(program=>{
        const chart=f.buildProgramSkillChart(program,period,snapshot);
        const canvas=document.querySelector('[data-report-program-chart="'+program.id+'"]');
        const rendered=canvas?.__clinicalGraphRenderState;
        if(!rendered || !chart.series.length) return false;
        const config=snapshot.phases['skill:'+program.id];
        const mount=canvas.parentElement.querySelector('[data-report-program-analysis]');
        const expected=document.createElement('div');
        expected.innerHTML=chart.measurementType==='frequency' ? '<p>Frequency observations are shown as raw counts.</p>' :
          f.renderReportGraphAnalysisMarkup(f.buildGraphAnalysis(chart.series,{...config,graphType:'skill'}));
        return JSON.stringify(rendered.series)===JSON.stringify(chart.series)
          && JSON.stringify(rendered.options.phaseMarkers)===JSON.stringify(config.phaseMarkers)
          && JSON.stringify(rendered.options.treatmentPhaseLine)===JSON.stringify(config.treatmentPhaseLine)
          && mount.textContent.trim().startsWith(expected.textContent.trim());
      });
    };
    metrics.reads=metrics.draws=0;
    f.drawFunderReportCharts(period);
    document.querySelector('#report-skill-charts').scrollIntoView();
  },data);
  await page.waitForFunction(()=>document.querySelectorAll('[data-report-program-chart]').length===36);
  const preview=await page.evaluate(()=>({...metrics}));
  assert.equal(await page.evaluate(()=>checkReport()),true);
  const result=await page.evaluate(async()=>{
    const f=graphFixture;
    const open=async()=>{
      metrics.reads=metrics.draws=0;
      const start=performance.now();
      await f.prepareFunderReportForExport();
      return {...metrics,ms:performance.now()-start};
    };
    const initial=await open();
    const other=document.querySelector('[data-report-program-chart="p1"]');
    const select=document.querySelector('[data-skill-measurement="p0"]');
    metrics.reads=metrics.draws=0;
    const start=performance.now();
    select.value='frequency';
    select.dispatchEvent(new Event('change'));
    const change={...metrics,ms:performance.now()-start};
    const sameCanvas=other.isConnected;
    const equivalent=checkReport();
    const images=()=>Array.from(document.querySelectorAll('[data-report-program-chart]'),c=>c.toDataURL());
    const previewImages=images();
    const forced=await open();
    const html=await f.funderReportHtml(f.reportPreview.querySelector('.report-document'));
    const exported=Array.from(new DOMParser().parseFromString(html,'text/html').querySelectorAll('.chart-panel img'),img=>img.src);
    return {initial,change,forced,sameCanvas,equivalent,period:f.filteredReportSessions().length,
      sameExport:exported.length===36 && exported.every((src,i)=>src.startsWith('data:image/png;base64,') && src===previewImages[i])};
  });
  t.diagnostic(JSON.stringify({preview,...result}));
  assert.equal(preview.reads,result.period);
  assert.equal(preview.draws,36);
  assert.equal(result.equivalent,true);
  assert.equal(result.sameExport,true);
  // Export reuses the rendered preview, including its measurement selection.
  assert.equal(result.initial.reads,0);
  assert.equal(result.forced.reads,0);
  assert.equal(result.initial.draws,0);
  assert.equal(result.forced.draws,0);
  assert.equal(result.change.reads,0);
  assert.equal(result.change.draws,1);
  assert.equal(result.sameCanvas,true);
});
