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

test('Skills reads each selected session once and isolates measurement redraws', async t => {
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
      'window.metrics={reads:0,draws:0}; window.graphFixture={state,renderCharts};')
      .replace('function targetEntries(session) {','function targetEntries(session) { window.metrics.reads++;');
    if(file==='charts.js') body=body.replace('export function drawLineChart(canvas, series, options = {}) {',
      'export function drawLineChart(canvas, series, options = {}) { window.metrics.draws++;');
    await route.fulfill({body,contentType:{js:'text/javascript',html:'text/html',css:'text/css'}[file.split('.').pop()]});
  });
  await page.goto('http://graph.test');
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
  assert.deepEqual(errors,[]);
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
