import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

test("draft graph choices round-trip by period through preview, export and reload without editing observations", async t => {
  const directory = await mkdtemp(join(tmpdir(), "report-graph-choices-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  Object.assign(process.env, { DATA_STORE:"json", DB_PATH:join(directory,"db.json"), ABA_DISABLE_AUTOSTART:"1", MFA_ENABLED:"false" });
  const day = n => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
  const rangeA = day(8), rangeB = day(7);
  const narrative = "Clinical review covers both measures and caregiver training.";
  const goal = {goalName:"Caregiver practice",targetName:"Prompting"};
  const client = {id:"c",name:"Synthetic client",agency:"Triumph ABA",status:"active",
    programs:[{id:"p",name:"Request help",objective:"Retain this clinician-entered objective.",targets:[{id:"t",name:"Request"}]}],
    behaviors:[{id:"b",name:"Tantrum"},{id:"other",name:"Leaving seat"}],
    profile:{parentTrainingGoals:[goal],funderReport:{startDate:rangeA,endDate:day(0),progressSummary:narrative}}};
  const sessions = [2,1].map((days,i)=>({id:"s"+i,clientId:"c",agency:client.agency,date:day(days),serviceType:"97153",
    programs:[{programId:"p",targets:[{targetId:"t",independence:i*20,trials:5,correct:i}]}],
    behaviors:[{behaviorId:"b",frequency:i,phase:i?"intervention":"baseline",historicalImportMeasurementType:"frequency"},
      {behaviorId:"b",frequency:3+i,historicalImportMeasurementType:"duration"}]}));
  sessions.push({id:"care",clientId:"c",agency:client.agency,date:day(1),serviceType:"parent-training",
    parentGoals:[{...goal,fidelity:0,opportunities:2,independent:0}]});
  sessions.push({id:"counts",clientId:"c",agency:client.agency,date:day(10),serviceType:"97153",
    behaviors:[{behaviorId:"b",frequency:0,phase:"treatment"},{behaviorId:"other",frequency:2}]});
  await writeFile(process.env.DB_PATH,JSON.stringify({clients:[client],sessions,users:[],auditLog:[]}));
  const {createAppServer} = await import("../server.js");
  const server = createAppServer();
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const url = "http://127.0.0.1:"+server.address().port;
  const browser = await chromium.launch();
  t.after(()=>browser.close());
  const context = await browser.newContext();
  const page = await context.newPage();
  const login = await page.request.post(url+"/api/auth/login",{data:{username:"bcba",password:"bcba123"}});
  assert.equal(login.status(),200);
  await page.goto(url+"/?view=report&client=c");
  const picker = page.locator("#report-graph-picker");
  const openPicker = async () => {
    if (!await picker.evaluate(e=>e.open)) await picker.locator("summary").click();
    await picker.locator('[data-graph-choices="behavior-details"] input').first().waitFor();
  };
  const choice = (kind,label)=>picker.locator(`[data-graph-choices="${kind}"]`).getByRole("checkbox",{name:label,exact:true});
  const frequency = choice("behavior-details","Tantrum — Frequency");
  const duration = choice("behavior-details","Tantrum — Duration (unit unspecified)");
  const skill = choice("skills","Request help");
  const parent = choice("parent-training","Caregiver practice");
  const visibleUnits = (zone) => page.locator(zone+" canvas").evaluateAll(plots=>plots.map(c=>c.__clinicalGraphRenderState.options.yLabel));
  const save = async () => {
    const done = page.waitForResponse(r=>r.url().endsWith("/api/clients/c/profile") && r.request().method()==="PUT");
    await page.locator("#save-funder-report").click();
    assert.equal((await done).status(),200);
    await page.waitForFunction(()=>document.querySelector("#funder-export-status").textContent.includes("Draft saved"));
  };
  const changeStart = async value => {
    await page.locator('#funder-report-form input[name="startDate"]').evaluate((input,v)=>{
      input.value=v;input.dispatchEvent(new Event("change",{bubbles:true}));
    },value);
    await page.waitForFunction(v=>JSON.parse(document.querySelector('[data-graph-choices="behavior-details"] input').dataset.reportGraphChoice)[0]===v,value);
  };
  await openPicker();
  for (const c of [frequency,duration,skill,parent]) assert.equal(await c.isChecked(),true);
  const keptImage = await page.locator("#report-behavior-charts canvas").first().evaluate(c=>c.toDataURL());
  const removedImage = await page.locator("#report-behavior-charts canvas").last().evaluate(c=>c.toDataURL());
  assert.equal(await picker.locator('[data-graph-choices="behavior-overview"]').count(),0);
  const range=page.locator("#report-behavior-range");
  assert.equal(await range.inputValue(),"authorization");
  const stats=await page.locator(".report-stat-grid").innerText();
  const levels = page.locator('table[aria-label="Tantrum frequency levels"]');
  const authorizationLevels = await levels.innerText();
  // The only documented treatment observation predates the displayed range.
  assert.deepEqual(await levels.locator("tbody td:last-child").allTextContents(),
    ["0.0", "Insufficient data", "0.5", "0.5"]);
  await range.selectOption("history");
  assert.equal(await levels.innerText(), authorizationLevels);
  await choice("behavior-details","Leaving seat — Frequency").waitFor();
  assert.equal(await page.locator(".report-stat-grid").innerText(),stats);
  assert.equal(await page.locator('#funder-report-form input[name="startDate"]').inputValue(),rangeA);
  await save();
  await page.reload();
  await openPicker();
  assert.equal(await range.inputValue(),"history");
  for(const zone of ["#report-behavior-charts","#report-behavior-overview"]) {
    const dates=await page.locator(zone+" canvas").evaluateAll(nodes=>nodes.flatMap(c=>c.__clinicalGraphRenderState.series.flatMap(s=>s.points.map(p=>p.x))));
    assert.ok(dates.includes(day(10)));
  }
  await range.selectOption("authorization");
  await duration.uncheck();
  await skill.uncheck();
  await parent.uncheck();
  for (const zone of ["#report-behavior-charts","#report-behavior-overview"]) assert.deepEqual(await visibleUnits(zone),["Frequency"]);
  assert.equal(await page.locator("#report-skill-charts canvas,#report-parent-training-charts canvas").count(),0);
  assert.ok((await page.locator(".report-document").innerText()).includes(client.programs[0].objective));
  await save();
  await page.reload();
  await openPicker();
  for (const c of [duration,skill,parent]) assert.equal(await c.isChecked(),false);
  assert.equal(await frequency.isChecked(),true);
  await changeStart(rangeB);
  for (const c of [frequency,duration,skill,parent]) assert.equal(await c.isChecked(),true);
  await frequency.uncheck();
  assert.equal(await page.locator("#report-behavior-charts .behavior-levels").count(),0);
  assert.deepEqual(await visibleUnits("#report-behavior-charts"),["Duration (unit unspecified)"]);
  await save();
  await page.reload();
  await openPicker();
  assert.equal(await frequency.isChecked(),false);
  assert.equal(await duration.isChecked(),true);
  await changeStart(rangeA);
  assert.equal(await frequency.isChecked(),true);
  assert.equal(await duration.isChecked(),false);
  const downloading = page.waitForEvent("download");
  await page.locator("#download-funder-html").click();
  const html = await readFile(await (await downloading).path(),"utf8");
  assert.ok(html.includes(keptImage));
  assert.ok(!html.includes(removedImage));
  assert.ok(html.includes(narrative));
  await page.evaluate(()=>{window.print=()=>{document.body.dataset.printReady="yes";};});
  await page.locator("#print-funder-report").click();
  await page.waitForSelector('body[data-print-ready="yes"]');
  const pdf = await page.pdf();
  assert.equal(pdf.subarray(0,5).toString(),"%PDF-");
  for (const zone of ["#report-behavior-charts","#report-behavior-overview"]) assert.deepEqual(await visibleUnits(zone),["Frequency"]);
  assert.equal(await page.locator("#report-skill-charts canvas,#report-parent-training-charts canvas").count(),0);
  const ordinaryGraphs = await context.newPage();
  await ordinaryGraphs.goto(url+"/?view=graphs&client=c");
  await ordinaryGraphs.locator('[data-graph-scope-tab="behaviors"]').click();
  const ordinaryUnits = await ordinaryGraphs.locator("#behavior-charts canvas").evaluateAll(nodes=>nodes
    .map(c=>c.__clinicalGraphRenderState).filter(plot=>plot.series[0].meta.behaviorId==="b").map(plot=>plot.options.yLabel));
  assert.deepEqual(ordinaryUnits,["Frequency","Duration (unit unspecified)"]);
  await ordinaryGraphs.close();
  for (const c of [duration,skill,parent]) await c.check();
  assert.equal(await page.locator("#report-skill-charts canvas,#report-parent-training-charts canvas").count(),2);
  assert.deepEqual(await visibleUnits("#report-behavior-charts"),["Frequency","Duration (unit unspecified)"]);
  const stored = JSON.parse(await readFile(process.env.DB_PATH,"utf8"));
  assert.deepEqual(stored.sessions,sessions);
  assert.deepEqual(stored.clients[0].programs,client.programs);
  assert.deepEqual(stored.clients[0].behaviors,client.behaviors);
  assert.equal(stored.clients[0].profile.funderReport.progressSummary,narrative);
  assert.equal(stored.clients[0].profile.funderReport.settings.excludedGraphs.length,4);
  await save();
  await page.reload();
  await openPicker();
  for (const c of [frequency,duration,skill,parent]) assert.equal(await c.isChecked(),true);
  await changeStart(rangeB);
  assert.equal(await frequency.isChecked(),false);
  // A homogeneous overview can contain more than one behavior on one axis.
  await changeStart(day(12));
  await page.locator('#funder-report-form input[name="endDate"]').fill(day(9));
  await choice("behavior-details","Leaving seat — Frequency").waitFor();
  assert.deepEqual(await levels.locator("tbody td:last-child").allTextContents(),
    ["Insufficient data", "Insufficient data", "0.0", "0.0"]);
  assert.ok((await levels.innerText()).includes(day(9)));
  await frequency.uncheck();
  const overview = page.locator("#report-behavior-overview canvas");
  assert.deepEqual(await overview.evaluate(c=>c.__clinicalGraphRenderState.series.map(s=>s.name)),["Leaving seat"]);
});
