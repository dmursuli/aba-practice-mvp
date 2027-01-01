import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

test("behavior decisions persist from Plan, graphs show the decision and drafts wait for refresh", async t => {
  const directory = await mkdtemp(join(tmpdir(), "behavior-phase-"));
  Object.assign(process.env,{DB_PATH:join(directory,"db.json"),DATA_STORE:"json",MFA_ENABLED:"false",ABA_DISABLE_AUTOSTART:"1"});
  const date = n => new Date(Date.now()-86400000*n).toISOString().slice(0,10);
  const client = {id:"c",name:"Synthetic",agency:"Triumph ABA",status:"active",programs:[],
    behaviors:[{id:"b",name:"Leaving seat",status:"active"}],planChangeLog:[],profile:{}};
  const sessions = [3,2,1].map((days,i)=>({id:"s"+days,clientId:"c",date:date(days),agency:client.agency,
    serviceType:"97153",programs:[],behaviors:[{behaviorId:"b",frequency:i*2}]}));
  const historical = structuredClone(client);
  historical.id = "history";
  historical.name = "Historical";
  historical.profile.graphPhaseLines = { "behavior:b": [{ date:"2024-06-04", label:"Treatment", phaseType:"treatment" }] };
  historical.behaviors[0].reductionObjectives = { version:1, minimumSegments:1,
    baseline:{ value:10, unit:"instances/session", start:"2023-12-01", end:"2023-12-31" },
    rows:[1,2].map(n=>({ id:String(n), label:"STO "+n, wording:"Reduce "+n, introduced:n===1?"2024-05-23":"2024-09-04", status:"Active", months:3, reduction:20*n })) };
  for (let month=1;month<=6;month++) sessions.push({ id:"past"+month, clientId:historical.id, date:"2024-"+String(month+5).padStart(2,"0")+"-04",
    agency:client.agency, serviceType:"97153", programs:[], behaviors:[{behaviorId:"b",frequency:0}] });
  const longName = "Leaving the designated activity area during transitions between classroom and community activities";
  const layoutClient = {...client,id:"layout",name:"Row layout",behaviors:[
    {id:"short",name:"Calling out",status:"active"},
    {id:"long",name:longName,status:"active"},
    {id:"past",name:longName+" (previous)",status:"inactive"}
  ]};
  await writeFile(process.env.DB_PATH,JSON.stringify({clients:[client,historical,layoutClient],sessions,users:[],auditLog:[]}));
  const db = async () => JSON.parse(await readFile(process.env.DB_PATH,"utf8"));
  const {createAppServer}=await import("../server.js");
  const server=createAppServer();
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));await rm(directory,{recursive:true,force:true});});
  const url="http://127.0.0.1:"+server.address().port;
  const browser=await chromium.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage();
  page.setDefaultTimeout(6000);
  page.on("pageerror",e=>t.diagnostic(e.message));
  page.on("dialog",dialog=>dialog.accept());
  assert.equal((await page.request.post(url+"/api/auth/login",{data:{username:"bcba",password:"bcba123"}})).status(),200);
  const behaviorTab=page.locator('[data-plan-status-tab="behaviors"]');
  const open=async view=>{
    await page.goto(url+"/?view="+view+"&client=c");
    if(view==="plan") await behaviorTab.click();
  };
  const baseline=page.locator("#report-behavior-charts .behavior-levels tbody td:last-child").first();
  const readBaseline=async()=>{
    await page.locator("#report-behavior-charts").scrollIntoViewIfNeeded();
    return baseline.textContent();
  };
  await open("report");
  assert.equal(await readBaseline(),"Insufficient data");
  await page.locator("#save-funder-report").click();
  await page.waitForFunction(()=>document.querySelector("#funder-export-status").textContent.includes("Draft saved"));
  const old=(await db()).clients[0].profile.funderReport.clinicalSnapshot;
  assert.ok(old);
  await open("plan");
  assert.match(await behaviorTab.innerText(),/Behavior Reduction \(1\)/);
  await page.locator('[data-open-plan-behavior-graph="b"]').click();
  await page.locator('#program-graph-modal [data-phase-line-panel="behavior:b"]').waitFor();
  await page.locator("button[data-close-program-graph]").click();
  await page.locator('[data-plan-status-tab="active"]').click();
  assert.equal(await page.locator("[data-add-plan-behavior]").count(),0);
  await behaviorTab.click();
  const manage=page.locator('[data-manage-behavior-phase="b"]');
  const editor=page.locator("[data-behavior-phase-editor]");
  await manage.waitFor();
  assert.equal(await editor.isVisible(),false);
  await manage.click();
  await editor.waitFor();
  await manage.click();
  assert.equal(await editor.isVisible(),false);
  await manage.click();
  await page.locator("[data-behavior-phase-date]").selectOption(date(2));
  await page.locator("[data-behavior-phase-choice]").selectOption("classify");
  await page.locator("[data-save-behavior-phase]").click();
  await page.getByText("Phase saved.",{exact:false}).waitFor();
  const saved=await db();
  assert.deepEqual(saved.sessions,sessions);
  assert.deepEqual(saved.clients[0].profile.funderReport.clinicalSnapshot,old);
  assert.equal(saved.auditLog.filter(e=>e.action==="behavior-phase-changed").length,1);
  const record=saved.clients[0].profile.graphPhaseLines["behavior:b"][0];
  assert.equal(record.baselineBefore,true);
  assert.ok(record.decidedBy);
  await page.reload();
  await behaviorTab.click();
  await manage.click();
  await page.getByText("Phase today · Treatment").waitFor();
  await open("graphs");
  await page.locator('[data-graph-scope-tab="behaviors"]').click();
  const panel=page.locator('[data-phase-line-panel="behavior:b"]');
  await panel.waitFor();
  assert.equal(await panel.locator("[data-edit-treatment-phase-line], [data-edit-phase-line], [data-delete-phase-line]").count(),0);
  const annotation=panel.locator('[data-phase-line-kind="environmental"]');
  await annotation.locator('[name="phaseLineDate"]').fill(date(1));
  await annotation.locator('[name="phaseLineLabel"]').fill("Setting change");
  const response=page.waitForResponse(r=>r.url().endsWith("/graph-phase-lines") && r.request().method()==="PUT");
  await annotation.locator('[type="submit"]').click();
  const result=await response;
  assert.equal(result.status(),200,await result.text());
  await panel.getByText("Setting change").waitFor();
  assert.equal(await panel.locator("[data-edit-phase-line]").count(),1);
  assert.equal((await db()).clients[0].profile.graphPhaseLines["behavior:b"].find(line=>line.id===record.id).decidedBy,record.decidedBy);
  const readPhases=selector=>page.locator(selector).first().evaluate(canvas=>
    canvas.__clinicalGraphLayout.observationAnchors.map(a=>a.point.effectiveProgramPhase));
  assert.deepEqual(await readPhases("#behavior-charts canvas"),["baseline","intervention","intervention"]);
  assert.deepEqual(await readPhases("#behavior-chart"),["baseline","intervention","intervention"]);
  await open("report");
  await page.locator("#report-phase-warning").waitFor();
  assert.equal(await readBaseline(),"Insufficient data");
  await page.locator("#refresh-report-clinical").click();
  await page.locator("#report-phase-warning").waitFor({state:"hidden"});
  assert.equal(await readBaseline(),"0.0");
  assert.deepEqual(await readPhases("#report-behavior-charts canvas"),["baseline","intervention","intervention"]);
  assert.deepEqual((await db()).sessions,sessions);
  const captured = (await db()).clients[0].profile.funderReport.clinicalSnapshot;
  await open("plan");
  await manage.click();
  await editor.getByRole("button",{name:"Correct decision"}).click();
  assert.equal(await editor.locator("[data-behavior-phase-date]").inputValue(),date(2));
  assert.equal(await editor.locator("[data-behavior-phase-choice]").inputValue(),"classify");
  assert.equal(await editor.locator("[data-phase-97155]").count(),0);
  await editor.locator("[data-behavior-phase-date]").selectOption(date(1));
  await editor.locator("[data-behavior-phase-choice]").selectOption("treatment");
  const apply = editor.getByRole("button",{name:"Apply correction"});
  assert.equal(await editor.locator("[data-correction-reason]").count(),0);
  const confirmation = page.waitForEvent("dialog");
  await apply.click();
  assert.match((await confirmation).message(), /original decision will remain in audit history/);
  await editor.getByText("Decision corrected.",{exact:false}).waitFor();
  assert.equal(await editor.getByRole("button",{name:"Correct decision"}).count(),1);
  const corrected = await db();
  const audit = corrected.auditLog.find(entry => entry.action === "behavior-phase-corrected");
  assert.equal(audit.details.original.id,record.id);
  assert.equal(audit.details.corrected.date,date(1));
  assert.equal(audit.userId,audit.details.corrected.decidedBy);
  assert.ok(audit.timestamp && audit.details.corrected.decidedAt);
  assert.deepEqual(corrected.sessions,sessions);
  assert.deepEqual(corrected.clients[0].profile.funderReport.clinicalSnapshot,captured);
  assert.equal(corrected.clients[0].profile.graphPhaseLines["behavior:b"].filter(item=>item.historicalDecision).length,1);
  await open("graphs");
  await page.locator('[data-graph-scope-tab="behaviors"]').click();
  await panel.getByText("Setting change").waitFor();
  assert.deepEqual(await readPhases("#behavior-charts canvas"),[null,null,"intervention"]);
  assert.deepEqual(await readPhases("#behavior-chart"),[null,null,"intervention"]);
  await open("report");
  await page.locator("#report-phase-warning").waitFor();
  assert.equal(await readBaseline(),"0.0");

  await open("plan");
  const objectives = page.locator('[data-behavior-objectives="b"]');
  const dialog = page.locator(".objective-editor[open]");
  await objectives.click();
  await dialog.getByText(/Baseline unavailable from graph observations/).waitFor();
  await dialog.locator("[data-cancel]").click();
  await manage.click();
  await editor.getByRole("button",{name:"Correct decision"}).click();
  await editor.locator("[data-behavior-phase-choice]").selectOption("classify");
  await apply.click();
  await editor.getByText("Decision corrected.",{exact:false}).waitFor();
  await objectives.click();
  await dialog.getByText(/Calculated from 2 baseline sessions/).waitFor();
  assert.deepEqual(await dialog.locator(".objective-baseline input").evaluateAll(fields=>fields.map(f=>f.value)),
    ["1","instances/session",date(3),date(2)]);
  const measurement = dialog.locator("[name=measurementType]");
  assert.equal(await measurement.inputValue(),"frequency");
  await dialog.locator("[data-template]").click();
  await measurement.selectOption("percentage");
  assert.equal(await dialog.locator("[name=average]").inputValue(),"");
  assert.equal(await dialog.locator("[name=unit]").inputValue(),"%");
  assert.equal(await dialog.locator("[data-limit]").first().innerText(),"—");
  await dialog.getByText(/No eligible baseline for %/).waitFor();
  await dialog.locator("[name=average]").fill("60");
  assert.equal(await dialog.locator("[data-limit]").first().innerText(),"48.00 %");
  await measurement.selectOption("duration");
  await dialog.locator("[name=durationUnit]").selectOption("seconds/session");
  assert.equal(await dialog.locator("[name=unit]").inputValue(),"seconds/session");
  await measurement.selectOption("percentage");
  assert.equal(await dialog.locator("[name=average]").inputValue(),"60");
  await measurement.selectOption("frequency");
  assert.equal(await dialog.locator("[name=average]").inputValue(),"1");
  assert.deepEqual(await dialog.locator("[data-start-date]").allTextContents(),
    [date(1)+" · Proposed", ...Array(5).fill("Pending")]);
  assert.deepEqual(await dialog.locator("[data-limit]").allTextContents(),
    [0.8,0.6,0.4,0.2,0.05,0].map(n=>n.toFixed(2)+" instances/session"));
  assert.match(await dialog.locator("textarea").nth(3).inputValue(),/no more than 0\.20 instances per session/);
  assert.deepEqual(await dialog.locator("th").allTextContents(),["Objective","Reduction","Target maximum","Status"]);
  assert.equal(await dialog.locator("table input,table textarea,table select").count(),0);
  await dialog.getByRole("button",{name:"STO 4",exact:true}).click();
  const detailPanel = dialog.locator(".objective-detail:visible");
  assert.equal(await detailPanel.count(),1);
  assert.equal(await detailPanel.locator("[data-mastery]").textContent(),"Not yet determined");
  assert.match(await dialog.locator("tbody tr").nth(3).innerText(),/Awaiting preceding objective/);
  await detailPanel.getByLabel("Reduction percent").fill("50");
  assert.match(await dialog.locator("tbody tr").nth(3).innerText(),/≤ 0.50/);
  assert.match(await dialog.locator("textarea").nth(3).inputValue(),/no more than 0\.50 instances per session/);
  const submit = dialog.getByRole("button",{name:"Save objectives",exact:true});
  await submit.click();
  assert.equal(await dialog.locator("[name=acceptBaseline]:invalid").count(),1);
  await dialog.locator("[name=acceptBaseline]").check();
  await submit.click();
  await dialog.waitFor({state:"hidden"});
  const withObjectives = await db();
  assert.equal(withObjectives.clients[0].behaviors[0].reductionObjectives.baseline.source,"graph");
  assert.ok(await behaviorTab.evaluate(el=>el.classList.contains("active")));
  assert.deepEqual(withObjectives.sessions,sessions);
  assert.deepEqual(withObjectives.clients[0].profile.funderReport.clinicalSnapshot,captured);
  await objectives.click();
  await dialog.locator("[data-settings] > summary").click();
  await dialog.getByText(/Saved graph baseline/).waitFor();
  await dialog.locator("[name=average]").fill("12");
  await submit.click();
  await dialog.waitFor({state:"hidden"});
  await objectives.click();
  await dialog.locator("[data-settings] > summary").click();
  await dialog.getByText(/Saved clinician-entered baseline/).waitFor();
  assert.equal(await dialog.locator("[name=average]").inputValue(),"12");
  await dialog.locator("[data-toggle-baseline]").click();
  assert.equal(await dialog.locator("[name=average]").inputValue(),"1");
  await dialog.locator("[data-toggle-baseline]").click();
  assert.equal(await dialog.locator("[name=average]").inputValue(),"12");

  assert.equal(withObjectives.clients[0].behaviors[0].reductionObjectives.measurementType,"frequency");
  await measurement.selectOption("percentage");
  await submit.click();
  assert.equal(await dialog.locator("[name=confirmMeasurementRevision]:invalid").count(),1);
  await dialog.locator("[name=confirmMeasurementRevision]").check();
  await submit.click();
  await dialog.waitFor({state:"hidden"});
  await objectives.click();
  assert.equal(await measurement.inputValue(),"percentage");
  assert.equal(await dialog.locator("[name=unit]").inputValue(),"%");
  assert.equal(await dialog.locator("[name=average]").inputValue(),"");
  assert.deepEqual((await db()).sessions,sessions);
  await dialog.locator("[data-cancel]").click();

  await t.test("confirming mastery reveals the next proposed period without backdating introduction", async () => {
    await page.goto(url+"/?view=plan&client=history");
    await behaviorTab.click();
    await objectives.click();
    await dialog.getByText(/Suggested mastery date 2024-09-03/).waitFor();
    assert.match(await detailPanel.innerText(),
      /2024-06-04 to 2024-07-03 · Average 0 · Observed sessions 1 · Coverage 1\/4 sufficient/);
    assert.deepEqual(await dialog.locator("[data-mastery]").allTextContents(),["2024-09-03","Not yet determined"]);
    await dialog.locator("[data-settings] > summary").click();
    await dialog.locator("[name=minimumSegments]").selectOption("4");
    assert.equal(await detailPanel.locator("[data-mastery]").textContent(),"Not yet determined");
    assert.match(await dialog.locator("tbody tr").first().innerText(),/Insufficient data/);
    await dialog.locator("[name=minimumSegments]").selectOption("1");
    assert.equal(await detailPanel.locator("[data-mastery]").textContent(),"2024-09-03");
    const verify = dialog.getByRole("checkbox",{name:/Confirm mastery/});
    assert.equal(await verify.count(),1);
    assert.equal(await verify.isChecked(),false);
    const starts = dialog.locator("[data-start-date]");
    assert.match(await detailPanel.innerText(),/Start date/);
    assert.equal(await dialog.getByText("Add documented date").count(),0);
    assert.equal(await dialog.getByLabel("Date introduced").count(),0);
    assert.equal(await starts.locator("input,button,select").count(),0);
    assert.doesNotMatch(await dialog.innerText(),/2024-05-23/);
    assert.deepEqual(await starts.allTextContents(),["2024-06-04 · Proposed","Pending"]);
    await verify.check();
    assert.match(await dialog.locator("[data-preview]").innerText(),/confirmation pending save/);
    assert.equal(await starts.last().textContent(),"Pending");
    await submit.click();
    await dialog.getByText(/Suggested mastery date 2024-12-03/).waitFor();
    assert.deepEqual(await starts.allTextContents(),["2024-06-04 · Confirmed","2024-09-03 · Proposed"]);
    assert.match(await detailPanel.innerText(),/First qualifying period 2024-09-04 to 2024-12-03/);
    await dialog.locator(".objective-select").first().click();
    assert.ok(await detailPanel.locator("textarea").isDisabled());
    await detailPanel.getByText("Copy",{exact:true}).click();
    assert.equal(await dialog.locator("tbody tr").count(),3);
    assert.ok(await detailPanel.locator("textarea").isEditable());
    assert.equal(await detailPanel.locator("[data-mastery]").textContent(),"Not yet determined");
    const after = await db();
    const rows = after.clients.find(c=>c.id==="history").behaviors[0].reductionObjectives.rows;
    assert.deepEqual(rows.map(row=>row.introduced),["2024-05-23","2024-09-04"]);
    assert.equal(rows[0].effectiveDate,"2024-06-04");
    assert.equal(rows[0].mastered,"2024-09-03");
    assert.equal(rows[1].status,"Active");
    assert.equal(rows[1].mastered,undefined);
    assert.deepEqual(after.sessions,sessions);
    await dialog.locator("[data-cancel]").click();
    await page.locator('[data-open-plan-behavior-graph="b"]').click();
    await page.locator('#program-graph-modal [data-phase-line-panel="behavior:b"]').waitFor();
    const markers = await page.locator("#program-graph-modal canvas").first().evaluate(c=>
      c.__clinicalGraphLayout.events.filter(e=>e.objectiveMilestone));
    assert.deepEqual(markers.map(e=>[e.label,e.date,e.objectiveId]),[["STO 1 Met","2024-09-03","1"]]);
    await page.locator("button[data-close-program-graph]").click();
    await page.locator('[data-set-plan-behavior-status="b"]').click();
    await page.locator("[data-retired-behaviors] summary").waitFor();
    assert.match(await behaviorTab.innerText(),/Behavior Reduction \(0\)/);
    await page.locator("[data-retired-behaviors] summary").click();
    await page.getByRole("button",{name:"Reactivate",exact:true}).click();
    await page.locator("[data-retired-behaviors]").waitFor({state:"detached"});
    assert.match(await behaviorTab.innerText(),/Behavior Reduction \(1\)/);
  });

  await t.test("behavior rows align across widths and preserve keyboard editing",async()=>{
    await page.goto(url+"/?view=plan&client=layout");
    await behaviorTab.click();
    await page.locator("[data-retired-behaviors] summary").click();
    const rows=page.locator(".plan-behavior-row");
    assert.equal(await rows.count(),3);
    for (const width of [1440,900,600,390]) {
      await page.setViewportSize({width,height:900});
      const layout=await rows.evaluateAll(items=>items.map(item=>{
        const box=node=>node.getBoundingClientRect().toJSON();
        const input=item.querySelector("input");
        const buttons=[...item.querySelectorAll(".plan-behavior-actions button")];
        return {row:box(item),name:box(input),status:box(item.querySelector("span")),readOnly:input.readOnly,
          controls:buttons.map(box),labels:buttons.map(b=>b.textContent)};
      }));
      for (const [i,{row,name,status,readOnly,controls,labels}] of layout.entries()) {
        assert.equal(readOnly,i===2);
        assert.deepEqual(labels,["View graph","Objectives","Manage phases",i===2?"Reactivate":"Retire behavior"]);
        assert.ok(name.right<=status.left && name.width>80,JSON.stringify({width,name,status}));
        assert.ok(row.right<=width+1,JSON.stringify({width,row}));
        assert.ok(Math.abs(row.height-layout[0].row.height)<1);
        const lines=new Set(controls.map(b=>b.top));
        assert.ok(lines.size<=(width===1440?1:2));
        for(const [j,b] of controls.entries()){
          assert.ok(b.left>=row.left-1 && b.right<=row.right+1 && b.bottom<=row.bottom);
          assert.ok(b.top>=name.bottom || b.left>=status.right);
          assert.ok(controls.slice(0,j).every(prev=>prev.right<=b.left || prev.bottom<=b.top));
          assert.ok(Math.abs(b.left-layout[0].controls[j].left)<1);
          if(width===1440) assert.ok(Math.abs(b.top+b.height/2-name.top-name.height/2)<1);
        }
      }
    }
    const input=page.locator('[data-behavior-name="long"]');
    await input.fill(longName+" revised");
    const response=page.waitForResponse(r=>r.url().endsWith("/plan") && r.request().method()==="PUT");
    await input.press("Enter");
    assert.ok((await response).ok());
    await page.reload();
    await behaviorTab.click();
    assert.equal(await input.inputValue(),longName+" revised");
    const actions=rows.nth(1).locator(".plan-behavior-actions button");
    await actions.first().focus();
    for(let i=1;i<4;i++){
      await page.keyboard.press("Tab");
      assert.ok(await actions.nth(i).evaluate(b=>document.activeElement===b));
    }
  });
});
