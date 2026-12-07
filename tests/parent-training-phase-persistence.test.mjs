import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildParentTrainingChartModels, firstParentObservations } from "../public/parent-training-graphs.js";
import { programPhaseAt } from "../public/charts.js";

const day = "2026-03-01";
const graphKey = "parent:practice::";
const goal = (targetName, fidelity) => ({ goalName: "Practice", targetName, fidelity });
const directory = await mkdtemp(join(tmpdir(), "parent-phase-persistence-"));
process.env.DB_PATH = join(directory, "db.json");
process.env.DATA_STORE = "json";
process.env.MFA_ENABLED = "false";
process.env.ABA_DISABLE_AUTOSTART = "1";
const { createAppServer, resetRuntimeState } = await import("../server.js");
test.after(() => rm(directory, { recursive: true, force: true }));

async function fixture(t) {
  const session = { id: "native", date: day, startTime: "09:00", clientId: "c", agency: "Triumph ABA", serviceType: "parent-training",
    parentGoals: [goal("B", 40)] };
  const client = { id: "c", name: "Synthetic", agency: session.agency, status: "active", programs: [], behaviors: [],
    profile: { parentTrainingGoals: [goal("A", 0),goal("B", 0)] } };
  await writeFile(process.env.DB_PATH, JSON.stringify({ clients: [client], sessions: [session], users: [], auditLog: [] }));
  const server = createAppServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const url = "http://127.0.0.1:" + server.address().port;
  t.after(async () => { await new Promise(resolve => server.close(resolve)); resetRuntimeState(); });
  const cookie = await login(url);
  return { url, cookie, server, session, request: (method, path, body) => request(url, cookie, method, path, body) };
}
async function login(url) {
  const response = await fetch(url + "/api/auth/login", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "bcba", password: "bcba123" }) });
  assert.equal(response.status, 200);
  return response.headers.get("set-cookie").split(";")[0];
}
async function request(url, cookie, method, path, body) {
  const response = await fetch(url + path, { method, headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
}
const readDb = async () => JSON.parse(await readFile(process.env.DB_PATH, "utf8"));
const decisions = db => db.clients[0].profile.graphPhaseLines[graphKey];
const phasePath = "/api/clients/c/graph-phase-lines";

// The server registers a readable listener when readBody starts, after its initial
// authentication read. Withhold the rest of the body until the phase POST returns.
async function pendingRequest(f, method, path) {
  const reading = new Promise(resolve => f.server.prependOnceListener("request", req => {
    req.on("newListener", event => { if (event === "readable") resolve(); });
  }));
  const pending = http.request(f.url + path, { method, headers: { cookie: f.cookie, "content-type": "application/json" } });
  const response = once(pending, "response");
  pending.write("{");
  await reading;
  return async payload => {
    pending.end(JSON.stringify(payload).slice(1));
    const [res] = await response;
    let body = "";
    for await (const chunk of res) body += chunk;
    return { status: res.statusCode, data: JSON.parse(body) };
  };
}

test("a plan received first can finish last without losing either clinical save, including after a fresh process", {timeout:15000}, async t => {
  const f = await fixture(t);
  const finish = await pendingRequest(f, "PUT", "/api/clients/c/plan");
  const [chart] = buildParentTrainingChartModels([f.session]);
  const first = firstParentObservations(chart)[0];
  const saved = await f.request("POST", phasePath, { graphKey, action: "first-baseline", date: day, observationKey: first.parentObservationKey });
  assert.equal(saved.status, 200);
  const result = await finish({ programs: [{id:"p", name:"New skill", targets:[]}], planChangeLog: [{id:"add",type:"program-added",programId:"p"}] });
  assert.equal(result.status, 200);
  assert.deepEqual(result.data.profile.graphPhaseLines[graphKey], saved.data.profile.graphPhaseLines[graphKey]);
  assert.equal(result.data.profile.graphPhaseLines["skill:p"][0].clinicalPhase, "baseline");
  const db = await readDb();
  assert.deepEqual(db.sessions, [f.session]);
  assert.equal(db.clients[0].programs[0].name, "New skill");
  assert.deepEqual(decisions(db), saved.data.profile.graphPhaseLines[graphKey]);
  assert.ok(db.auditLog.some(e => e.action === "parent-training-phase-changed"));
  assert.ok(db.auditLog.some(e => e.action === "treatment-plan-updated"));

  const serverUrl = new URL("../server.js", import.meta.url).href;
  const script = `import { createAppServer } from ${JSON.stringify(serverUrl)};
    const server = createAppServer();
    server.listen(0, "127.0.0.1", () => process.send(server.address().port));`;
  const child = spawn(process.execPath, ["--input-type=module", "--eval", script], {
    stdio: ["ignore", "ignore", "pipe", "ipc"]
  });
  t.after(async () => {
    const exited = once(child, "exit");
    child.kill();
    await exited;
  });
  const [port] = await once(child, "message");
  const fresh = "http://127.0.0.1:" + port;
  const reopened = await request(fresh, await login(fresh), "GET", "/api/data?includeSessions=visible");
  assert.equal(reopened.status, 200);
  assert.deepEqual(decisions(reopened.data), decisions(db));
  const [point] = firstParentObservations(buildParentTrainingChartModels(reopened.data.sessions)[0]);
  assert.equal(programPhaseAt(decisions(reopened.data),point), "baseline");
});

test("a stale historical import retains a concurrently committed parent phase and audit event", async t => {
  const f = await fixture(t);
  const finish = await pendingRequest(f, "POST", "/api/historical-imports");
  const saved = await f.request("POST",phasePath,{ graphKey, action:"start-baseline",date:day });
  assert.equal(saved.status,200);
  assert.equal((await finish(importPayload(25, "skip"))).status, 201);
  const db = await readDb();
  assert.equal(db.sessions.length,2);
  assert.deepEqual(decisions(db),saved.data.profile.graphPhaseLines[graphKey]);
  assert.ok(db.auditLog.some(e=>e.action==="parent-training-phase-changed"));
});

const importPayload = (value, duplicateStrategy) => ({ clientId:"c", dataType:"caregiver_training", measurementType:"fidelity",
  selectedReference:{id:"Practice::A"}, duplicateStrategy, rows:[{date:day,value,denominator:10}] });

test("date-only import ties, corrections, rollback, deletion and reimport keep the selected observation distinct", async t => {
  const f = await fixture(t);
  const upload = (v,s) => f.request("POST","/api/historical-imports",importPayload(v,s));
  const initial = await upload(20,"skip");
  assert.equal(initial.status,201);
  const chart = async () => buildParentTrainingChartModels((await readDb()).sessions)[0];
  const first = firstParentObservations(await chart());
  assert.deepEqual(first.map(p=>p.targetName).sort(),["A","B"]);
  const selected = first.find(p=>p.targetName==="A");
  const saved = await f.request("POST",phasePath,{graphKey,action:"first-baseline",date:day,observationKey:selected.parentObservationKey});
  assert.equal(saved.status,200);
  const records = saved.data.profile.graphPhaseLines[graphKey];
  const points = async () => (await chart()).series.flatMap(s=>s.points);
  const version = async value => {
    const rows=await points();
    assert.equal(rows.find(p=>p.targetName==="A").y,value);
    assert.deepEqual(rows.filter(p=>programPhaseAt(records,p)==="baseline").map(p=>p.parentObservationKey),[selected.parentObservationKey]);
  };
  const correction = await upload(65,"update");
  assert.equal(correction.data.results.updated,1);
  await version(65);
  assert.equal((await f.request("DELETE","/api/historical-imports/"+initial.data.batchId)).status,409);
  await version(65);
  assert.equal((await f.request("DELETE","/api/historical-imports/"+correction.data.batchId)).status,200);
  await version(20);
  assert.equal((await f.request("DELETE",`/api/sessions/${selected.sessionId}/parent-goals/Practice/A?observationKey=${encodeURIComponent(selected.parentObservationKey)}`)).status,200);
  assert.equal((await upload(20,"skip")).status,201);
  assert.ok((await points()).every(p=>programPhaseAt(records,p)===null));
  assert.deepEqual(decisions(await readDb()),records);
  assert.deepEqual((await readDb()).sessions.find(s=>s.id==="native"),f.session);
});

test("an import correction started before point deletion cannot resurrect the classified observation", async t => {
  const f = await fixture(t);
  const upload = await f.request("POST", "/api/historical-imports", importPayload(20, "skip"));
  assert.equal(upload.status, 201);
  const chart = buildParentTrainingChartModels((await readDb()).sessions)[0];
  const selected = firstParentObservations(chart).find(point => point.targetName === "A");
  const saved = await f.request("POST", phasePath, {
    graphKey, action: "first-baseline", date: day, observationKey: selected.parentObservationKey
  });
  assert.equal(saved.status, 200);
  const finish = await pendingRequest(f, "POST", "/api/historical-imports");
  const path = `/api/sessions/${selected.sessionId}/parent-goals/Practice/A?observationKey=${encodeURIComponent(selected.parentObservationKey)}`;
  assert.equal((await f.request("DELETE", path)).status, 200);
  assert.equal((await finish(importPayload(65, "update"))).status, 409);
  const db = await readDb();
  assert.equal(db.sessions.find(session => session.id === selected.sessionId).parentGoals.length, 0);
  assert.deepEqual(decisions(db), decisions({ clients: [saved.data] }));
});

test("duplicate name deletion requires one stable key and cannot delete a peer or silently correct an ambiguous import", async t => {
  const f = await fixture(t);
  const db = await readDb();
  const original = db.sessions[0];
  Object.assign(original, { source:"historical_import", startTime:"00:00" });
  original.parentGoals = ["one","two"].map(id=>({...goal("A",30), historicalImportRowId:id,historicalImportMeasurementType:"fidelity"}));
  await writeFile(process.env.DB_PATH, JSON.stringify(db));
  const path = "/api/sessions/native/parent-goals/Practice/A";
  assert.equal((await f.request("POST","/api/historical-imports",importPayload(90,"update"))).status,400);
  assert.equal((await f.request("DELETE",path)).status,409);
  const rows = firstParentObservations(buildParentTrainingChartModels(db.sessions)[0]);
  const selected = rows[1].parentObservationKey;
  const saved = await f.request("POST",phasePath,{graphKey,action:"first-baseline",date:day,observationKey:selected});
  assert.equal(saved.status,200);
  assert.equal((await f.request("DELETE",path+"?observationKey="+encodeURIComponent(rows[0].parentObservationKey))).status,200);
  const after = await readDb();
  assert.deepEqual(after.sessions[0].parentGoals,[original.parentGoals[1]]);
  assert.equal(programPhaseAt(decisions(after),firstParentObservations(buildParentTrainingChartModels(after.sessions)[0])[0]),"baseline");
});

test("a legacy correction batch can roll back without detaching a Baseline saved on its corrected revision", async t => {
  const f = await fixture(t);
  const db = await readDb();
  const revision = {...goal("A",65), historicalImportRowId:"corrected",historicalImportBatchId:"second",historicalImportMeasurementType:"fidelity"};
  const prior = {...revision, fidelity:20, historicalImportRowId:"original", historicalImportBatchId:"first"};
  Object.assign(db.sessions[0],{source:"historical_import",parentGoals:[revision]});
  db.historicalImportBatches = [{id:"second",clientId:"c",createdSessionIds:[],updatedEntries:[
    {sessionId:"native",snapshot:{kind:"caregiver_training",entry:prior}}
  ]}];
  await writeFile(process.env.DB_PATH,JSON.stringify(db));
  const [first]=firstParentObservations(buildParentTrainingChartModels(db.sessions)[0]);
  assert.equal((await f.request("POST",phasePath,{graphKey,action:"first-baseline",date:day,observationKey:first.parentObservationKey})).status,200);
  assert.equal((await f.request("DELETE","/api/historical-imports/second")).status,200);
  const after=await readDb();
  const [point]=firstParentObservations(buildParentTrainingChartModels(after.sessions)[0]);
  assert.equal(point.y,20);
  assert.equal(programPhaseAt(decisions(after),point),"baseline");
  assert.equal(after.sessions[0].parentGoals[0].historicalImportRowId,"original");
});

test("a correction for a differently named caregiver goal cannot change the classified original", async t => {
  const f = await fixture(t);
  assert.equal((await f.request("POST", "/api/historical-imports", importPayload(20, "skip"))).status, 201);
  const db = await readDb();
  const candidate = firstParentObservations(buildParentTrainingChartModels(db.sessions)[0]).find(point => point.targetName === "A");
  assert.equal((await f.request("POST", phasePath, { graphKey, action: "first-baseline", date: day,
    observationKey: candidate.parentObservationKey })).status, 200);
  const before = await readDb();
  before.clients[0].profile.parentTrainingGoals.push({ ...goal("A", 0), goalName: "practice" });
  await writeFile(process.env.DB_PATH, JSON.stringify(before));
  const payload = { ...importPayload(90, "update"), selectedReference: { id: "practice::A" } };
  const correction = await f.request("POST", "/api/historical-imports", payload);
  assert.equal(correction.status, 400);
  const after = await readDb();
  assert.deepEqual(after.sessions, before.sessions);
  assert.deepEqual(decisions(after), decisions(before));
});
