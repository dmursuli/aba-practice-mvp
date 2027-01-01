import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { objectiveBaselineCandidate } from "../public/behavior-objective-evaluation.js";

const endpoint = "/api/clients/c/behaviors/b/measurement-correction";

test("historical measurement correction", async t => {
  const dir = await mkdtemp(join(tmpdir(), "measurement-test-"));
  const path = join(dir, "db.json");
  Object.assign(process.env, { DB_PATH: path, DATA_STORE: "json", ABA_DISABLE_AUTOSTART: "1", MFA_ENABLED: "false" });
  const client = { id: "c", agency: "Triumph ABA", name: "Synthetic", status: "active", programs: [], profile: {},
    behaviors: [{ id: "b", name: "Test behavior", status: "active" }], planChangeLog: [] };
  const counts = [0,0,0,0,0,1,2,2,2,2,2,2,2];
  const sessions = Array.from({ length: 238 }, (_, i) => {
    const batchId = i < 237 ? "main" : "other";
    return { id: "s" + i, clientId: "c", agency: client.agency, serviceType: "97153", programs: [],
      date: new Date(Date.UTC(2024, 0, i+1)).toISOString().slice(0,10), source: "historical_import",
      historicalImport: { batchId }, finalized: false, behaviors: [{ behaviorId: "b", frequency: counts[i] ?? 7,
        phase: i < 13 ? "baseline" : "intervention", phaseDocumented: true, duration: "", intensity: "",
        historicalImportBatchId: batchId, historicalImportRowId: "r" + i, historicalImportMeasurementType: "percentage" }] };
  });
  const historicalImportBatches = ["main", "other"].map(id => ({ id, agency: client.agency, clientId: "c", dataType: "behavior",
    selectedReferenceId: "b", measurementType: "percentage", status: "committed", importedAt: "2025-01-01",
    createdSessionIds: sessions.filter(s => s.historicalImport.batchId === id).map(s => s.id) }));
  await writeFile(path, JSON.stringify({ clients: [client], sessions, historicalImportBatches, users: [], auditLog: [] }));
  const db = async () => JSON.parse(await readFile(path, "utf8"));

  // Supply synthetic in-memory sessions only in this isolated test module. No sign-in or identity service.
  const serverUrl = new URL("../server.js", import.meta.url).href;
  const hook = registerHooks({ load(url, context, next) {
    const module = next(url, context);
    if (url !== serverUrl) return module;
    return { ...module, source: module.source + `
      for (const role of ["bcba","admin","rbt"]) sessions.set("fixture-" + role, {
        userId: "user-" + role, stage: "authenticated", createdAt: Date.now(), lastSeenAt: Date.now()
      });` };
  } });
  const { createAppServer } = await import(serverUrl);
  hook.deregister();
  const server = createAppServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  });
  const url = "http://127.0.0.1:" + server.address().port;
  const request = (role, data) => fetch(url + endpoint, {
    method: data ? "POST" : "GET", body: JSON.stringify(data),
    headers: { cookie: "aba_session=fixture-" + role, "content-type": "application/json" }
  });
  const baseline = rows => objectiveBaselineCandidate(rows, "c", "b", [], "2025-01-01", "frequency");
  const { batches } = await (await request("admin")).json();
  const { batchId, revision, rows } = batches.find(batch => batch.batchId === "main");
  const approval = { batchId, revision, confirmed: true, rowIds: rows.map(row => row.rowId) };
  await t.test("API rejects unauthorized, stale, unconfirmed, duplicate and unrelated selections atomically", async () => {
    assert.equal(rows.length, 237);
    assert.equal((await request("rbt", approval)).status, 403);
    assert.equal((await request("admin", { ...approval, confirmed: false })).status, 400);
    assert.equal((await request("admin", { ...approval, rowIds: ["r0","r0"] })).status, 400);
    assert.equal((await request("admin", { ...approval, revision: "stale" })).status, 409);
    assert.equal((await request("admin", { ...approval, rowIds: ["r0","r237"] })).status, 409);
    assert.deepEqual((await db()).sessions, sessions);
    assert.equal(baseline(sessions), null);
  });

  await t.test("Objectives confirms one batch and refreshes the calculated baseline without a page reload", async t => {
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(6000);
    await page.route("**/*", route => route.request().url().startsWith(url + "/") ? route.continue() : route.abort());
    await page.context().addCookies([{ name: "aba_session", value: "fixture-bcba", url }]);
    await page.goto(url + "/?view=plan&client=c");
    await page.locator('[data-plan-status-tab="behaviors"]').click();
    await page.locator('[data-behavior-objectives="b"]').click();
    const editor = page.locator(".objective-editor[open]");
    const review = editor.getByRole("button", { name: "Correct historical measurement classification" });
    await review.waitFor();
    await editor.locator("[name=measurementType]").selectOption("percentage");
    assert.equal(await review.isVisible(), false);
    await editor.locator("[name=measurementType]").selectOption("frequency");
    await review.click();
    assert.match(await editor.locator("[data-batch] option:checked").textContent(), /main · 237 eligible observations/);
    const apply = editor.locator("[data-apply]");
    await editor.locator("[data-all]").check();
    assert.ok(await apply.isDisabled());
    await editor.locator("[data-confirm]").check();
    await editor.locator("[data-rows] input").first().uncheck();
    assert.ok(await apply.isDisabled());
    await editor.locator("[data-all]").check();
    await editor.locator("[data-confirm]").check();
    assert.deepEqual((await db()).sessions, sessions);
    await apply.click();
    await editor.locator("[data-correction-status]").filter({ hasText: "237 observations corrected" }).waitFor();
    assert.match(await editor.locator("[data-baseline-summary]").textContent(), /13 baseline sessions/);
    assert.equal(Number(await editor.locator("[name=average]").inputValue()).toFixed(6), "1.153846");
    assert.equal(await editor.locator("[name=acceptBaseline]").isChecked(), false);
    const persisted = await db();
    const expected = structuredClone(sessions);
    for (const session of expected.slice(0,237)) session.behaviors[0].historicalImportMeasurementType = "frequency";
    assert.deepEqual(persisted.sessions, expected);
    assert.deepEqual(persisted.historicalImportBatches, historicalImportBatches);
    const result = baseline(persisted.sessions);
    assert.equal(result.sessionCount, 13);
    assert.equal(result.value, 15 / 13);
    assert.equal(result.unit, "instances/session");
    const events = persisted.auditLog.filter(event => event.action === "historical-measurement-corrected");
    assert.equal(events.length, 1);
    assert.equal(events[0].userId, "user-bcba");
    assert.deepEqual(events[0].details.rowIds, approval.rowIds);
    assert.equal((await request("admin", approval)).status, 409);
  });
});
