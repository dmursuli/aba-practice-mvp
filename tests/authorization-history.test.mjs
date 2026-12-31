import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { mutateJsonStateAtomically } from "../lib/json-state-store.mjs";
import { authorizationStatus } from "../public/authorization-utilization.js";

test("expiration is inclusive and does not archive or activate future periods", () => {
  const period = {startDate:"2024-01-01",endDate:"2024-06-30"};
  assert.equal(authorizationStatus(period,"2023-12-31"),"Not yet effective");
  assert.equal(authorizationStatus(period,"2024-06-30"),"Active");
  assert.equal(authorizationStatus(period,"2024-07-01"),"Expired");
  assert.equal(authorizationStatus({},"2024-07-01"),"No authorization");
  assert.deepEqual(period,{startDate:"2024-01-01",endDate:"2024-06-30"});
});

test("authorization lifecycle with saved services, protected snapshots and atomic history", async t => {
  const directory = await mkdtemp(join(tmpdir(),"authorization-history-"));
  const path = join(directory,"db.json");
  Object.assign(process.env,{DB_PATH:path,DATA_STORE:"json",MFA_ENABLED:"false",ABA_DISABLE_AUTOSTART:"1"});
  const authorization = {number:"A",funder:"Example",notes:"Legacy",startDate:"2023-01-01",endDate:"2023-06-30",
    services:{"97153":{hours:"20",units:"6"},"97155":{units:"4"},"97156":{units:"0"},"97151":{hours:"12"}}};
  const visit = (id,date,extra={})=>({id,date,clientId:"c",serviceType:"97153",startTime:"10:00",endTime:"11:00",
    finalized:true,noteStatus:"finalized",soapNote:"Synthetic",programs:[],behaviors:[],...extra});
  const sessions = [visit("start",authorization.startDate),visit("end",authorization.endDate),
    visit("late","2023-04-15",{finalized:false,noteStatus:"draft"}),visit("new","2023-07-01"),
    visit("linked","2023-05-01",{serviceType:"97155"})];
  const client = {id:"c",name:"Synthetic",agency:"Triumph ABA",status:"active",programs:[],behaviors:[],
    note97155History:[{...sessions.at(-1),sessionId:"linked",serviceCode:"97155",note:"Synthetic"}],
    profile:{authorization,documents:[]}};
  await writeFile(path,JSON.stringify({clients:[client],sessions,users:[],auditLog:[]}));
  const db = async () => JSON.parse(await readFile(path,"utf8"));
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
  const login=async(p,username)=>assert.equal((await p.request.post(url+"/api/auth/login",
    {data:{username,password:username+"123"}})).status(),200);
  const put=(data,p=page)=>p.request.put(url+"/api/clients/c/profile",{data});
  const archive={authorizationAction:"archive",confirmed:true,authorizationRevision:0};
  const replacement={authorizationAction:"replace",authorizationRevision:0,authorizationNumber:"B",
    authorizationStart:"2023-07-01",authorizationEnd:"2099-12-31",auth97153Units:"40"};
  await login(page,"admin");
  await page.goto(url+"/?view=clients&client=c");
  const history=page.locator("#authorization-history");
  const status=page.locator("#authorization-status");
  const current=page.locator("#authorization-usage > div").filter({hasText:"97153"});
  await history.getByText(/Expired/).first().waitFor();
  assert.match(await status.innerText(),/Expired/);
  await history.locator("summary").click();
  await history.getByText(/No archive snapshot/).waitFor();
  const before=await db();
  assert.equal(before.clients[0].profile.authorizationHistory,undefined);
  assert.deepEqual(before.clients[0].profile.authorization,authorization);

  await t.test("roles, invalid replacements, missing confirmation and silent overwrite are rejected",async()=>{
    const readOnly=await browser.newPage();
    await login(readOnly,"readonly");
    assert.equal((await put(archive,readOnly)).status(),403);
    assert.equal((await put(replacement,readOnly)).status(),403);
    assert.equal((await put({...archive,confirmed:false})).status(),400);
    assert.equal((await put({...replacement,authorizationEnd:"2022-12-31"})).status(),400);
    assert.equal((await put({name:"Synthetic",authorizationNumber:"B"})).status(),409);
    assert.deepEqual((await db()).clients[0],before.clients[0]);
  });

  await page.getByRole("button",{name:"New Authorization"}).click();
  const form=page.locator("dialog.authorization-dialog");
  assert.equal(await form.locator(".auth-service-grid input").count(),4);
  for(const key of ["authorizationNumber","authorizationStart","authorizationEnd","auth97153Units"]) {
    const field=form.locator('[name="'+key+'"]');
    assert.equal(await field.inputValue(),"");
    await field.fill(replacement[key]);
  }
  assert.equal(await form.locator("#new-auth97153Hours").textContent(),"10");
  await form.getByRole("button",{name:"Save Authorization"}).click();
  await history.getByText(/Superseded/).first().waitFor();
  assert.equal(await status.innerText(),"Active");
  assert.match(await current.innerText(),/36 units remaining/);
  const saved=await db();
  const profile=saved.clients[0].profile;
  const entry=profile.authorizationHistory[0];
  assert.deepEqual(entry.authorization,authorization);
  assert.equal(entry.status,"Superseded");
  assert.equal(entry.archivedBy,"user-admin");
  assert.equal(entry.archivedAt,entry.snapshot.capturedAt);
  assert.ok(entry.id && Date.parse(entry.archivedAt));
  assert.equal(entry.snapshot.rows.length,4);
  const [direct,linked]=entry.snapshot.rows;
  assert.deepEqual([direct.approvedHours,direct.usedUnits,direct.remainingUnits],[1.5,8,-2]);
  assert.equal(linked.usedUnits,4);
  assert.equal(profile.authorization.services["97155"].units,"");
  assert.equal(profile.authorization.services["97153"].hours,"10");
  assert.deepEqual(saved.sessions,before.sessions);
  assert.deepEqual(saved.clients[0].note97155History,before.clients[0].note97155History);
  assert.ok(saved.auditLog.some(e=>e.action==="authorization-replaced" && e.details.historyId===entry.id));
  assert.equal((await put(replacement)).status(),409);
  assert.equal((await put(archive)).status(),409);
  assert.equal((await put({name:"Synthetic",authorizationRevision:0,auth97153Units:99})).status(),409);
  assert.equal((await put({...replacement,authorizationRevision:1})).status(),409);
  assert.equal((await put({name:"Synthetic",authorizationHistory:[],school:"Example"})).status(),200);
  assert.deepEqual((await db()).clients[0].profile.authorizationHistory,[entry]);

  await t.test("late finalization and amendment affect only recalculation after reload",async()=>{
    const check = async expected=>{
      await page.reload();
      await current.getByText(/36 units remaining/).waitFor();
      await history.locator("summary").click();
      const sets=history.locator(".authorization-cards");
      await sets.nth(1).waitFor();
      assert.match(await sets.nth(0).innerText(),/2 units \(0.50 hours\) over authorization/);
      assert.match(await sets.nth(1).innerText(),new RegExp(expected+" units .*over authorization"));
      assert.equal(await history.locator("input,textarea").count(),0);
      assert.deepEqual((await db()).clients[0].profile.authorizationHistory,[entry]);
    };
    await mutateJsonStateAtomically(path,state=>{Object.assign(state.sessions[2],{finalized:true,noteStatus:"finalized"});});
    await check(6);
    await mutateJsonStateAtomically(path,state=>{Object.assign(state.sessions[2],{noteStatus:"amended",endTime:"11:30"});});
    await check(8);
  });

  const button=page.getByRole("button",{name:"Archive Authorization"});
  page.once("dialog",dialog=>dialog.dismiss());
  await button.click();
  assert.equal((await db()).clients[0].profile.authorizationHistory.length,1);
  page.once("dialog",dialog=>dialog.accept());
  await button.click();
  await status.getByText("No authorization",{exact:true}).waitFor();
  assert.match(await history.locator("summary").first().innerText(),/B .*Archived/);
  assert.equal((await put({...archive,authorizationRevision:1})).status(),409);
  const archived=await db();
  assert.equal(archived.clients[0].profile.authorizationHistory.length,2);
  assert.equal(archived.clients[0].profile.authorizationHistory[0].snapshot.rows[0].usedUnits,4);
  assert.equal(archived.clients[0].profile.authorizationHistory[0].status,"Archived");
  await page.reload();
  await history.getByText(/B .*Archived/).first().waitFor();
  assert.equal(await history.locator("summary").count(),2);
  assert.deepEqual(archived.clients[0].profile.authorizationHistory[1],entry);
  assert.equal(archived.auditLog.filter(e=>e.action==="authorization-archived").length,1);
  assert.equal((await put({...replacement,authorizationRevision:2})).status(),409);
  const create={...replacement,authorizationNumber:"C",authorizationRevision:2};
  assert.equal((await put(create)).status(),200);
  assert.equal((await db()).clients[0].profile.authorizationHistory.length,2);
  const concurrent=await Promise.all([1,2].map(()=>put({...archive,authorizationRevision:3})));
  assert.deepEqual(concurrent.map(r=>r.status()).sort(),[200,409]);
  const final=await db();
  assert.equal(new Set(final.clients[0].profile.authorizationHistory.map(item=>item.id)).size,3);
  assert.deepEqual(final.clients[0].profile.authorizationHistory.slice(1),archived.clients[0].profile.authorizationHistory);
  assert.deepEqual(final.sessions,archived.sessions);
  assert.deepEqual(final.clients[0].note97155History,before.clients[0].note97155History);
});
