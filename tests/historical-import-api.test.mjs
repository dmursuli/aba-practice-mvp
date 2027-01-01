import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.DB_PATH = process.env.DB_PATH || join(await mkdtemp(join(tmpdir(), "aba-import-test-")), "db.json");
process.env.MFA_ENABLED = "false";
process.env.ABA_DISABLE_AUTOSTART = "1";

const dbPath = process.env.DB_PATH;

const baseDb = {
  clients: [
    {
      id: "client-1",
      name: "Sample Client",
      agency: "Triumph ABA",
      status: "active",
      defaultSetting: "home",
      domains: ["Functional Communication"],
      programs: [
        {
          id: "program-1",
          name: "Manding",
          domain: "Functional Communication",
          status: "active",
          targets: [{ id: "target-1", name: "Request help", status: "active" }]
        }
      ],
      behaviors: [{ id: "behavior-1", name: "Aggression", status: "active" }],
      profile: {
        documents: [],
        parentTrainingGoals: [{ goalName: "Use visual schedule", targetName: "Prompt schedule before transitions" }]
      }
    }
  ],
  sessions: [],
  historicalImportBatches: [],
  auditLog: [],
  users: []
};

await writeFile(dbPath, `${JSON.stringify(baseDb, null, 2)}\n`, "utf8");

const { createAppServer, resetRuntimeState } = await import("../server.js");

let server;
let baseUrl = "";

before(async () => {
  server = createAppServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  resetRuntimeState();
  await new Promise((resolve) => server.close(resolve));
});

async function resetDb(nextDb = baseDb) {
  await writeFile(dbPath, `${JSON.stringify(nextDb, null, 2)}\n`, "utf8");
}

async function request(path, { method = "GET", body, cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (cookie) headers.cookie = cookie;
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await response.text();
  let json = {};
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = {};
    }
  }
  return {
    response,
    json,
    cookie: response.headers.get("set-cookie")?.split(";")[0] || cookie || ""
  };
}

async function loginAs(identifier = "admin", password = "admin123") {
  const result = await request("/api/auth/login", {
    method: "POST",
    body: { username: identifier, password }
  });
  assert.equal(result.response.status, 200);
  return result.cookie;
}

test("admin can import a historical skill batch and roll it back", async () => {
  resetRuntimeState();
  await resetDb();
  const cookie = await loginAs();
  const importResult = await request("/api/historical-imports", {
    method: "POST",
    cookie,
    body: {
      clientId: "client-1",
      dataType: "skill",
      measurementType: "percentage",
      selectedReference: {
        id: "target-1"
      },
      duplicateStrategy: "skip",
      rows: [
        {
          date: "2026-01-15",
          dataType: "skill",
          value: 80,
          denominator: 10,
          phase: "baseline",
          setting: "home",
          notes: "Backfilled from paper graph"
        },
        {date:"2026-01-16",dataType:"skill",value:0},
        {date:"2026-01-17",dataType:"skill",value:0,denominator:5},
        {date:"2026-01-18",dataType:"skill",value:" "}
      ]
    }
  });
  assert.equal(importResult.response.status, 201);
  assert.equal(importResult.json.results.created, 3);
  assert.equal(importResult.json.results.invalid, 1);

  const dataResult = await request("/api/data?includeSessions=visible", { cookie });
  assert.equal(dataResult.response.status, 200);
  assert.equal(dataResult.json.sessions.length, 3);
  const persisted = dataResult.json.sessions.map(session => {
    const row = session.programs[0].targets[0];
    return [session.date, row.independence, row.trials, row.correct, row.incorrect];
  }).sort();
  assert.deepEqual(persisted, [
    ["2026-01-15",80,10,null,null], ["2026-01-16",0,null,null,null], ["2026-01-17",0,5,null,null]
  ]);
  assert.equal(dataResult.json.sessions[0].source, "historical_import");
  assert.equal(dataResult.json.historicalImportBatches.length, 1);
  assert.equal(dataResult.json.sessions[0].programs[0].targets[0].targetId, "target-1");
  assert.equal(dataResult.json.historicalImportBatches[0].selectedReferenceId, "target-1");

  const batchesResult = await request("/api/historical-imports?clientId=client-1", { cookie });
  assert.equal(batchesResult.response.status, 200);
  assert.equal(batchesResult.json.historicalImportBatches.length, 1);
  assert.equal(batchesResult.json.historicalImportBatches[0].id, importResult.json.batchId);

  const rollback = await request(`/api/historical-imports/${importResult.json.batchId}`, {
    method: "DELETE",
    cookie
  });
  assert.equal(rollback.response.status, 200);

  const afterRollback = await request("/api/data?includeSessions=visible", { cookie });
  assert.equal(afterRollback.json.sessions.length, 0);
  assert.equal(afterRollback.json.historicalImportBatches[0].status, "rolled_back");
});

test("bootstrap data omits session payloads while preserving per-client counts", async () => {
  resetRuntimeState();
  await resetDb({
    ...baseDb,
    sessions: [
      { id: "s-1", clientId: "client-1", date: "2026-01-15", programs: [], behaviors: [], parentGoals: [] },
      { id: "s-2", clientId: "client-1", date: "2026-01-16", programs: [], behaviors: [], parentGoals: [] }
    ]
  });
  const cookie = await loginAs();
  const result = await request("/api/data", { cookie });
  assert.equal(result.response.status, 200);
  assert.deepEqual(result.json.sessions, []);
  assert.equal(result.json.clientSessionCounts["client-1"], 2);
  assert.equal(result.json.clientSessionSummaries["client-1"].count, 2);
  assert.equal(result.json.clientSessionSummaries["client-1"].firstDate, "2026-01-15");
  assert.equal(result.json.clientSessionSummaries["client-1"].lastDate, "2026-01-16");
  assert.deepEqual(result.json.historicalImportBatches, []);
});

test("client sessions endpoint returns only the requested client's filtered sessions", async () => {
  resetRuntimeState();
  await resetDb({
    ...baseDb,
    clients: [...baseDb.clients, { ...baseDb.clients[0], id: "client-2", name: "Other Client" }],
    sessions: [
      { id: "s-1", clientId: "client-1", date: "2026-01-15", serviceType: "97153", programs: [], behaviors: [], parentGoals: [] },
      { id: "s-2", clientId: "client-1", date: "2026-03-10", serviceType: "97153", programs: [], behaviors: [], parentGoals: [] },
      { id: "s-3", clientId: "client-2", date: "2026-03-10", serviceType: "97153", programs: [], behaviors: [], parentGoals: [] }
    ]
  });
  const cookie = await loginAs();
  const result = await request("/api/clients/client-1/sessions?startDate=2026-03-01&endDate=2026-03-31", { cookie });
  assert.equal(result.response.status, 200);
  assert.equal(result.json.scope, "client");
  assert.equal(result.json.clientId, "client-1");
  assert.equal(result.json.sessions.length, 1);
  assert.equal(result.json.sessions[0].id, "s-2");
});

test("client sessions endpoint supports pagination for session history", async () => {
  resetRuntimeState();
  await resetDb({
    ...baseDb,
    sessions: [
      { id: "s-1", clientId: "client-1", date: "2026-01-15", startTime: "09:00", serviceType: "97153", programs: [], behaviors: [], parentGoals: [] },
      { id: "s-2", clientId: "client-1", date: "2026-01-16", startTime: "09:00", serviceType: "97153", programs: [], behaviors: [], parentGoals: [] },
      { id: "s-3", clientId: "client-1", date: "2026-01-17", startTime: "09:00", serviceType: "97153", programs: [], behaviors: [], parentGoals: [] }
    ]
  });
  const cookie = await loginAs();
  const result = await request("/api/clients/client-1/sessions?limit=2&offset=0&sort=desc", { cookie });
  assert.equal(result.response.status, 200);
  assert.equal(result.json.sessions.length, 2);
  assert.equal(result.json.sessions[0].id, "s-3");
  assert.equal(result.json.sessions[1].id, "s-2");
  assert.equal(result.json.total, 3);
  assert.equal(result.json.hasMore, true);

  const next = await request("/api/clients/client-1/sessions?limit=2&offset=2&sort=desc", { cookie });
  assert.equal(next.response.status, 200);
  assert.equal(next.json.sessions.length, 1);
  assert.equal(next.json.sessions[0].id, "s-1");
  assert.equal(next.json.hasMore, false);
});

test("historical import duplicate metadata endpoint omits full session payload fields", async () => {
  resetRuntimeState();
  await resetDb({
    ...baseDb,
    sessions: [
      {
        id: "session-import-1",
        clientId: "client-1",
        date: "2026-01-15",
        serviceType: "97153",
        source: "historical_import",
        programs: [{
          programId: "program-1",
          targets: [{
            targetId: "target-1",
            independence: 80,
            notes: "Large note should not be sent",
            historicalImportMeasurementType: "percentage"
          }]
        }],
        behaviors: [{
          behaviorId: "behavior-1",
          frequency: 18,
          historicalImportMeasurementType: "frequency"
        }],
        parentGoals: [{
          goalName: "Use visual schedule",
          targetName: "Prompt schedule before transitions",
          fidelity: 90,
          historicalImportMeasurementType: "fidelity"
        }],
        soapNote: "This should not be sent",
        notes: "This should not be sent"
      }
    ]
  });
  const cookie = await loginAs();
  const result = await request("/api/clients/client-1/historical-import-duplicates", { cookie });
  assert.equal(result.response.status, 200);
  assert.equal(result.json.sessions.length, 1);
  assert.equal(result.json.sessions[0].source, "historical_import");
  assert.equal(result.json.sessions[0].programs[0].targets[0].targetId, "target-1");
  assert.equal(result.json.sessions[0].programs[0].targets[0].historicalImportMeasurementType, "percentage");
  assert.equal(result.json.sessions[0].behaviors[0].behaviorId, "behavior-1");
  assert.equal(result.json.sessions[0].parentGoals[0].targetName, "Prompt schedule before transitions");
  assert.equal(result.json.sessions[0].soapNote, undefined);
  assert.equal(result.json.sessions[0].notes, undefined);
  assert.equal(result.json.sessions[0].programs[0].targets[0].independence, undefined);
  assert.equal(result.json.sessions[0].behaviors[0].frequency, undefined);
});

test("update duplicate strategy edits an existing imported point and rollback restores the prior value", async () => {
  resetRuntimeState();
  await resetDb({
    ...baseDb,
    sessions: [
      {
        id: "session-import-1",
        clientId: "client-1",
        date: "2026-01-15",
        therapist: "Historical import",
        startTime: "00:00",
        endTime: "00:00",
        setting: "home",
        caregiverPresent: false,
        affect: "neutral",
        transitions: "typical",
        programs: [{
          programId: "program-1",
          targets: [{
            targetId: "target-1",
            trials: 10,
            correct: 5,
            incorrect: 5,
            promptLevel: "historical import",
            phase: "intervention",
            independence: 50,
            historicalImportMeasurementType: "percentage",
            historicalImportBatchId: "old-batch"
          }]
        }],
        behaviors: [],
        barriers: "none",
        barrierText: "",
        caregiverTraining: false,
        notes: "Historical data import",
        serviceType: "97153",
        parentTraining: null,
        parentGoals: [],
        providerSignature: "Historical import",
        providerCredential: "BCBA",
        soapNote: "",
        finalized: false,
        agency: "Triumph ABA",
        source: "historical_import",
        historicalImport: {
          source: "historical_import",
          batchId: "old-batch",
          importedAt: "2026-01-16T00:00:00.000Z",
          importedBy: "user-1"
        },
        createdAt: "2026-01-16T00:00:00.000Z",
        updatedAt: "2026-01-16T00:00:00.000Z"
      }
    ],
    historicalImportBatches: []
  });
  const cookie = await loginAs();
  const importResult = await request("/api/historical-imports", {
    method: "POST",
    cookie,
    body: {
      clientId: "client-1",
      dataType: "skill",
      measurementType: "percentage",
      selectedReference: {
        id: "target-1"
      },
      duplicateStrategy: "replace",
      rows: [
        {
          date: "2026-01-15",
          dataType: "skill",
          value: 90,
          denominator: 10,
          phase: "intervention",
          setting: "home",
          notes: "Corrected score"
        }
      ]
    }
  });
  assert.equal(importResult.response.status, 201);
  assert.equal(importResult.json.results.updated, 1);

  const afterUpdate = await request("/api/data?includeSessions=visible", { cookie });
  assert.equal(afterUpdate.json.sessions.length, 1);
  assert.equal(afterUpdate.json.sessions[0].programs[0].targets[0].independence, 90);

  const rollback = await request(`/api/historical-imports/${importResult.json.batchId}`, {
    method: "DELETE",
    cookie
  });
  assert.equal(rollback.response.status, 200);

  const afterRollback = await request("/api/data?includeSessions=visible", { cookie });
  assert.equal(afterRollback.json.sessions[0].programs[0].targets[0].independence, 50);
});

test("rbt users cannot import historical data", async () => {
  resetRuntimeState();
  await resetDb();
  const cookie = await loginAs("rbt", "rbt123");
  const result = await request("/api/historical-imports", {
    method: "POST",
    cookie,
    body: {
      clientId: "client-1",
      dataType: "behavior",
      measurementType: "frequency",
      selectedReference: {
        id: "behavior-1"
      },
      duplicateStrategy: "skip",
      rows: [{
        date: "2026-01-15",
        dataType: "behavior",
        value: 2
      }]
    }
  });
  assert.equal(result.response.status, 403);
});

test("behavior import auto-assigns the selected graph to every csv row and skips invalid rows", async () => {
  resetRuntimeState();
  await resetDb();
  const cookie = await loginAs();
  const importResult = await request("/api/historical-imports", {
    method: "POST",
    cookie,
    body: {
      clientId: "client-1",
      dataType: "behavior",
      measurementType: "frequency",
      selectedReference: {
        id: "behavior-1"
      },
      duplicateStrategy: "skip",
      rows: [
        { date: "3/15/2024", value: 0 },
        { date: "3/16/2024", value: "  " },
        { date: "3/17/2024", value: 2, phase: "Treatment" }
      ]
    }
  });
  assert.equal(importResult.response.status, 201);
  assert.equal(importResult.json.results.created, 2);
  assert.equal(importResult.json.results.invalid, 1);
  assert.equal(importResult.json.preview.summary.importableRows, 2);

  const dataResult = await request("/api/clients/client-1/sessions", { cookie });
  assert.equal(dataResult.response.status, 200);
  const importedSessions = dataResult.json.sessions.filter((session) => session.source === "historical_import");
  assert.equal(importedSessions.length, 2);
  assert.ok(importedSessions.every((session) => session.behaviors[0]?.behaviorId === "behavior-1"));
  const observations = importedSessions.sort((a, b) => a.date.localeCompare(b.date)).map(s => s.behaviors[0]);
  assert.deepEqual(observations.map(b => [b.frequency, b.phase, b.phaseDocumented]), [
    [0, null, undefined], [2, "intervention", true]
  ]);
});

test("duplicate strategy cancel blocks duplicate imports without importing any rows", async () => {
  resetRuntimeState();
  await resetDb({
    ...baseDb,
    sessions: [
      {
        id: "session-import-1",
        clientId: "client-1",
        date: "2024-03-15",
        therapist: "Historical import",
        startTime: "00:00",
        endTime: "00:00",
        setting: "home",
        caregiverPresent: false,
        affect: "neutral",
        transitions: "typical",
        programs: [],
        behaviors: [{
          behaviorId: "behavior-1",
          frequency: 4,
          duration: "",
          intensity: "",
          phase: "intervention",
          historicalImportMeasurementType: "frequency",
          historicalImportBatchId: "old-batch"
        }],
        barriers: "none",
        barrierText: "",
        caregiverTraining: false,
        notes: "Historical data import",
        serviceType: "behavior-frequency",
        parentTraining: null,
        parentGoals: [],
        providerSignature: "Historical import",
        providerCredential: "BCBA",
        soapNote: "",
        finalized: false,
        agency: "Triumph ABA",
        source: "historical_import",
        historicalImport: {
          source: "historical_import",
          batchId: "old-batch",
          importedAt: "2026-01-16T00:00:00.000Z",
          importedBy: "user-1"
        },
        createdAt: "2026-01-16T00:00:00.000Z",
        updatedAt: "2026-01-16T00:00:00.000Z"
      }
    ],
    historicalImportBatches: []
  });
  const cookie = await loginAs();
  const result = await request("/api/historical-imports", {
    method: "POST",
    cookie,
    body: {
      clientId: "client-1",
      dataType: "behavior",
      measurementType: "frequency",
      selectedReference: {
        id: "behavior-1"
      },
      duplicateStrategy: "cancel",
      rows: [
        { date: "3/15/2024", value: 6 }
      ]
    }
  });
  assert.equal(result.response.status, 400);
  assert.equal(result.json.preview.rows[0].commitAction, "cancel");
  assert.equal(result.json.preview.summary.importableRows, 0);
});

test("a behavior measurement conflict rejects the entire batch before writing", async () => {
  resetRuntimeState();
  await resetDb();
  const cookie = await loginAs();
  const first = {date:"2024-03-14",value:8};
  for (const row of [
    { inferredMeasurementHeader:"Frequency" },
    { measurementType:"frequency" },
    { measurementType:"unknown" },
    { measurementType:"percentage", measurementtype:"duration" },
    { inferredMeasurementHeader:"Fidelity" }
  ]) {
    const result = await request("/api/historical-imports", {
      method:"POST", cookie, body:{
        clientId:"client-1", dataType:"behavior", measurementType:"percentage",
        selectedReference:{id:"behavior-1"}, rows:[first,{date:"2024-03-15",value:12,...row}]
      }
    });
    assert.equal(result.response.status,400);
    assert.equal(result.json.preview.summary.importableRows,0);
    assert.equal(result.json.preview.summary.measurementConflict,true);
  }
  assert.deepEqual((await request("/api/clients/client-1/sessions",{cookie})).json.sessions,[]);
});

test("behavior CSV selection, preview, conflict resolution and persisted source agree", async t => {
  resetRuntimeState();
  await resetDb();
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  t.after(()=>browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  page.on("pageerror",error=>t.diagnostic(error.message));
  const login = await page.request.post(baseUrl+"/api/auth/login",{data:{username:"admin",password:"admin123"}});
  assert.equal(login.status(),200);
  await page.goto(baseUrl+"/?view=import&client=client-1");
  const category = page.locator("#historical-import-data-type");
  const measure = page.locator("#historical-import-measurement-type");
  const summary = page.locator("#historical-import-summary");
  const message = page.locator("#historical-import-message");
  const upload = async (header,day) => {
    await page.locator("#historical-import-csv").setInputFiles({
      name:"synthetic.csv",mimeType:"text/csv",
      buffer:Buffer.from("Date,"+header+",Phase\n2024-03-"+day+",12,baseline")
    });
    await message.filter({hasText:"Loaded 1 row"}).waitFor();
  };
  await category.waitFor();
  assert.equal(await measure.inputValue(),"percentage");
  await category.selectOption("behavior");
  assert.equal(await measure.inputValue(),"frequency");
  await measure.selectOption("percentage");
  await upload("Frequency",15);
  assert.equal(await measure.inputValue(),"frequency");
  await measure.selectOption("percentage");
  await page.click("#historical-import-preview");
  await page.getByText(/CSV measurement header conflicts/).waitFor();
  assert.equal(await measure.inputValue(),"percentage");
  await page.click("#historical-import-commit");
  await message.filter({hasText:"Resolve measurement conflicts"}).waitFor();
  await measure.selectOption("frequency");
  for (const type of ["frequency","percentage"]) {
    if (type === "percentage") await upload("Percentage",16);
    await page.locator('[data-import-field="value"]').fill("13");
    await page.click("#historical-import-preview");
    await message.filter({hasText:"Preview ready"}).waitFor();
    assert.equal(await measure.inputValue(),type);
    const headings = await summary.locator("strong").allTextContents();
    assert.deepEqual(headings.slice(0,5),["Aggression",type==="frequency"?"Frequency":"Percentage",type,"1","1"]);
    const pending = page.waitForResponse(r=>r.request().method()==="POST" && r.url().endsWith("/api/historical-imports"));
    await page.click("#historical-import-commit");
    const response = await pending;
    assert.equal(response.status(),201);
    assert.equal((await response.json()).preview.rows[0].raw.inferredMeasurementHeader,type);
    await message.filter({hasText:"Historical import saved"}).waitFor();
  }
  await category.selectOption("caregiver_training");
  assert.equal(await measure.inputValue(),"fidelity");
  await category.selectOption("behavior");
  assert.equal(await measure.inputValue(),"frequency");
  const {sessions} = await (await page.request.get(baseUrl+"/api/clients/client-1/sessions")).json();
  const entries = sessions.sort((a,b)=>a.date.localeCompare(b.date)).map(s=>s.behaviors[0]);
  assert.deepEqual(entries.map(e=>[e.frequency,e.historicalImportMeasurementHeader,e.historicalImportMeasurementType]),
    [[13,"frequency","frequency"],[13,"percentage","percentage"]]);
});
