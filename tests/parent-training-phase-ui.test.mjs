import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

async function assertPhaseBoundary(canvas) {
  const { labels, baselineX, selectedX, nextX, treatmentX, previousX, firstTreatmentX } = await canvas.evaluate(el => {
    const { events, observationAnchors } = el.__clinicalGraphLayout;
    const baseline = events.find(event => event.baselineObservationKey);
    const selectedX = observationAnchors.find(({point}) => point.parentObservationKey === baseline.baselineObservationKey).x;
    const treatment = events.find(event => event.clinicalPhase === "intervention");
    return {
      labels: events.map(event => event.label),
      baselineX: baseline.renderX, selectedX,
      nextX: Math.min(...observationAnchors.map(anchor => anchor.x).filter(x => x > selectedX)),
      treatmentX: treatment.renderX,
      previousX: Math.max(...observationAnchors.filter(({point}) => point.x < treatment.date).map(anchor => anchor.x)),
      firstTreatmentX: Math.min(...observationAnchors.filter(({point}) => point.x >= treatment.date).map(anchor => anchor.x))
    };
  });
  assert.deepEqual(labels, ["Baseline (first observation)", "Treatment"]);
  assert.ok(selectedX < baselineX && baselineX < nextX);
  assert.equal(baselineX, (selectedX + nextX) / 2);
  assert.ok(previousX < treatmentX && treatmentX < firstTreatmentX);
  assert.equal(treatmentX, (previousX + firstTreatmentX) / 2);
}

test("BCBA saves phases from Parent Training and exports the same classified chart from the Funder Report", async t => {
  const directory = await mkdtemp(join(tmpdir(), "parent-phase-ui-"));
  process.env.DB_PATH = join(directory, "db.json");
  process.env.DATA_STORE = "json";
  process.env.MFA_ENABLED = "false";
  process.env.ABA_DISABLE_AUTOSTART = "1";
  const date = daysAgo => new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 10);
  const goal = targetName => ({ goalName: "Caregiver practice", targetName, opportunities: 5, independent: 2, fidelity: 40 });
  const client = { id: "c", name: "Synthetic client", agency: "Triumph ABA", status: "active", programs: [], behaviors: [],
    planChangeLog: [], profile: { parentTrainingGoals: [goal("A"),goal("B")] } };
  const sessions = [1, 3, 4].map(days => ({ id: "s" + days, clientId: "c", agency: client.agency,
    date: date(days), therapist: "Recorded BCBA", serviceType: "parent-training", notes: "Original note",
    programs: [], behaviors: [], parentGoals: days === 4 ? [goal("A"),goal("B")] : [goal("A")] }));
  await writeFile(process.env.DB_PATH, JSON.stringify({ clients: [client], sessions, users: [], auditLog: [], appointments: [] }));
  const { createAppServer, resetRuntimeState } = await import("../server.js");
  const server = createAppServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const url = "http://127.0.0.1:" + server.address().port;
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    resetRuntimeState();
    await rm(directory, { recursive: true, force: true });
  });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(7000);
    page.on("pageerror", error => t.diagnostic(error.message));
    const login = await page.request.post(url + "/api/auth/login", { data: { username: "bcba", password: "bcba123" } });
    assert.equal(login.status(), 200);
    await page.goto(url + "/?view=parent&client=c");
    const panel = page.locator("#parent-phase-panel");
    await panel.locator("summary").click();
    const first = panel.locator("[data-first-observation]");
    await first.waitFor();
    assert.equal(await first.inputValue(), "");
    await panel.getByRole("button", {name: "Save Baseline for selected observation"}).click();
    await panel.getByText("Identify the first observation before saving.").waitFor();
    await first.selectOption({index: 1});
    page.on("dialog", dialog => dialog.accept());
    await panel.getByRole("button", {name: "Save Baseline for selected observation"}).click();
    await panel.getByText("Baseline (first observation)", { exact: false }).waitFor();
    await panel.locator("[data-parent-phase-date]").fill(date(2));
    await panel.getByRole("button", {name: "Start Treatment on date"}).click();
    await panel.locator("li").filter({hasText:"Treatment"}).waitFor();
    const stored = JSON.parse(await readFile(process.env.DB_PATH, "utf8"));
    assert.deepEqual(stored.sessions, sessions);
    assert.deepEqual(stored.clients[0].profile.parentTrainingGoals, client.profile.parentTrainingGoals);
    assert.equal(stored.auditLog.filter(event => event.action === "parent-training-phase-changed").length, 2);

    // An already-open Parent Training or report form may replay its pre-phase profile.
    const stale = await page.request.put(url + "/api/clients/c/profile", {
      data: { name: client.name, parentTrainingGoals: client.profile.parentTrainingGoals, graphPhaseLines: {} }
    });
    assert.equal(stale.status(), 200);
    assert.deepEqual((await stale.json()).profile.graphPhaseLines, stored.clients[0].profile.graphPhaseLines);
    await page.goto(url + "/?view=graphs&client=c");
    await page.locator('[data-graph-scope-tab="parent"]').click();
    const liveCanvas = page.locator("[data-parent-training-chart]").first();
    await assertPhaseBoundary(liveCanvas);
    const live = await liveCanvas.evaluate(el =>
      el.__clinicalGraphLayout.observationAnchors.map(({point}) => [point.sessionId, point.targetName, point.effectiveProgramPhase]));
    await page.goto(url + "/?view=report&client=c");
    await page.locator("#save-funder-report").click();
    await page.getByText(/Draft saved .*Lightweight draft/).waitFor();
    const saved = JSON.parse(await readFile(process.env.DB_PATH, "utf8"));
    const snapshot = saved.clients[0].profile.funderReport.clinicalSnapshot;
    const key = "parent:caregiver practice::";
    assert.equal(snapshot.phases[key].phaseMarkers[0].baselineObservationKey,
      stored.clients[0].profile.graphPhaseLines[key][0].baselineObservationKey);
    await page.locator("#report-parent-training-charts").scrollIntoViewIfNeeded();
    const canvas = page.locator("[data-report-parent-training-chart]").first();
    await assertPhaseBoundary(canvas);
    const downloaded = page.waitForEvent("download");
    await page.locator("#download-funder-html").click();
    const html = await readFile(await (await downloaded).path(), "utf8");
    await assertPhaseBoundary(canvas);
    const graph = await canvas.evaluate(el => ({
      phases: el.__clinicalGraphLayout.observationAnchors.map(({point}) => [point.sessionId, point.targetName, point.effectiveProgramPhase]),
      labels: el.__clinicalGraphLayout.events.map(marker => marker.label),
      image: el.toDataURL("image/png")
    }));
    assert.deepEqual(graph.phases, live);
    assert.deepEqual(graph.phases.filter(point => point[2]), [["s4","A","baseline"],["s1","A","intervention"]]);
    assert.deepEqual(graph.labels, ["Baseline (first observation)", "Treatment"]);
    assert.ok(html.includes(graph.image));
    await page.evaluate(() => { window.print = () => { document.body.dataset.printPrepared = "true"; }; });
    await page.locator("#print-funder-report").click();
    await page.waitForSelector('body[data-print-prepared="true"]');
    await assertPhaseBoundary(canvas);
    assert.ok((await page.pdf()).subarray(0,5).equals(Buffer.from("%PDF-")));
  } finally {
    await browser.close();
  }
});
