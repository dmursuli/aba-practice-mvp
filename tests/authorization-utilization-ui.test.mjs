import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

test("profile reconciliation requires explicit verification, preserves independent values and shows signed overages", async t => {
  const directory = await mkdtemp(join(tmpdir(),"authorization-ui-"));
  const path = join(directory,"db.json");
  Object.assign(process.env,{DB_PATH:path,DATA_STORE:"json",MFA_ENABLED:"false",ABA_DISABLE_AUTOSTART:"1"});
  const services = {
    "97151":{hours:"12",units:"48"}, "97155":{hours:"81.75",units:"423"},
    "97153":{hours:390,units:1586}, "97156":{hours:0,units:0}
  };
  const notes = Array.from({length:5},(_,i)=>({id:"note"+i,clientId:"c",serviceCode:"97151",
    date:"2026-02-0"+(i+1),startTime:"09:00",endTime:"12:00",noteStatus:"finalized",finalized:true,note:"Synthetic"}));
  const client = {id:"c",name:"Synthetic",agency:"Triumph ABA",status:"active",programs:[],behaviors:[],
    note97151History:notes,profile:{authorization:{number:"A",startDate:"2026-01-01",endDate:"2026-06-30",services}}};
  await writeFile(path,JSON.stringify({clients:[client],sessions:[],users:[],auditLog:[]}));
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
  assert.equal((await page.request.post(url+"/api/auth/login",{data:{username:"bcba",password:"bcba123"}})).status(),200);
  await page.goto(url+"/?view=clients&client=c");
  const card = code=>page.locator("#authorization-usage > div").filter({hasText:code});
  await card("97151").getByText(/12 units over authorization/).waitFor();
  assert.match(await card("97151").locator(".auth-warning").innerText(),/12 units over authorization · 3 hours equivalent/);
  assert.match(await card("97151").innerText(),/125%/);
  assert.match(await card("97155").innerText(),/Mismatch/);
  assert.match(await card("97155").innerText(),/Balance unavailable/);
  assert.doesNotMatch(await card("97156").innerText(),/%|over authorization/);
  const field = name=>page.locator('[name="'+name+'"]');
  assert.equal(await field("auth97156Units").inputValue(),"0");
  const save = async()=>{
    const response = page.waitForResponse(r=>r.url().endsWith("/api/clients/c/profile") && r.request().method()==="PUT");
    await page.locator('#client-profile-form [type="submit"]').click();
    assert.equal((await response).status(),200);
  };
  // Capture the server's normalized finalized records before any profile changes.
  const priorNotes = (await db()).clients[0].note97151History;
  assert.equal(priorNotes.length,5);
  await field("auth97155UnitsVerified").check();
  await save();
  await card("97155").getByText(/Verified payer units/).waitFor();
  assert.match(await card("97155").innerText(),/105.75 hours equivalent/);
  assert.equal(await field("auth97155Hours").inputValue(),"81.75");
  const saved=await db();
  assert.deepEqual(saved.clients[0].profile.authorization.services,{...services,"97155":{...services["97155"],unitsVerified:true}});
  assert.deepEqual(saved.clients[0].note97151History,priorNotes);
  assert.ok(saved.auditLog.some(e=>e.action==="client-profile-updated" && e.details.after.authorization.services["97155"].unitsVerified));
  await field("auth97155Hours").fill("105.75");
  assert.equal(await field("auth97155UnitsVerified").isChecked(),false);
  await save();
  await card("97155").getByText(/Matching entries/).waitFor();
  const put = data=>page.request.put(url+"/api/clients/c/profile",{data:{name:client.name,...data}});
  assert.equal((await put({auth97155Units:"1.5"})).status(),400);
  assert.equal((await put({auth97155UnitsVerified:true})).status(),400);
  assert.equal((await put({auth97155Units:"423",auth97155UnitsVerified:true})).status(),200);
  assert.equal((await put({school:"Synthetic school"})).status(),200);
  assert.equal((await db()).clients[0].profile.authorization.services["97155"].unitsVerified,true);
  assert.equal((await put({authorizationNumber:"B"})).status(),200);
  const end=await db();
  assert.deepEqual(end.clients[0].profile.authorization.services["97155"],{hours:"105.75",units:"423"});
  assert.deepEqual(end.clients[0].note97151History,priorNotes);
});
