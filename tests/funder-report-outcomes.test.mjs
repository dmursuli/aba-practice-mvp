import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

test("funder preview and exports retain separate clinical series and omit pooled outcomes", async t => {
  const directory = await mkdtemp(join(tmpdir(), "funder-outcomes-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  process.env.DATA_STORE = "json";
  process.env.DB_PATH = join(directory, "db.json");
  process.env.ABA_DISABLE_AUTOSTART = "1";
  process.env.MFA_ENABLED = "false";

  const day = daysAgo => new Date(Date.now() - 86400000 * daysAgo).toISOString().slice(0, 10);
  const programs = ["Request help", "Follow instruction"].map((name, i) => ({
    id: "p" + i, name, domain: "Communication", status: "active",
    targets: [{ id: "t" + i, name: "Target " + i, status: i ? "active" : "mastered" }]
  }));
  const behaviors = ["Tantrum", "Attention-Maintained Elopement", "Mixed measures"].map((name, i) => ({ id: "b" + i, name, status: "active" }));
  const history = [{ id: "mastery", type: "target-status-changed", programId: "p0", targetId: "t0",
    targetName: "Target 0", date: day(1), toStatus: "mastered" }];
  const client = { id: "c", name: "Synthetic client", agency: "Triumph ABA", status: "active",
    programs, behaviors, planChangeLog: history, profile: {} };
  const sessions = [2, 1].map((days, i) => ({
    id: "s" + i, clientId: "c", agency: client.agency, serviceType: "97153", date: day(days),
    ...(i === 0 ? { source: "historical_import" } : {}),
    programs: programs.map((p, j) => ({ programId: p.id, targets: [{
      targetId: p.targets[0].id, dataCollectionType: "percent_correct", independence: (i + j) * 30, trials: 10, correct: (i + j) * 3
    }] })),
    behaviors: behaviors.map((b, j) => ({ behaviorId: b.id, measurementType: "frequency", frequency: i + j * 4 }))
  }));
  for (const entry of sessions[0].behaviors) {
    entry.historicalImportMeasurementType = " OCCURRENCES ";
    entry.phase = "baseline";
  }
  delete sessions[1].behaviors[1].measurementType; // Native frequency field.
  sessions[1].behaviors.push({behaviorId:"b2",frequency:0,historicalImportMeasurementType:"rate",phase:"intervention"});
  for (const [measure, value] of [["duration",2],["percentage",35],["intensity",3]]) {
    sessions[1].behaviors.push({behaviorId:"b2",frequency:value,historicalImportMeasurementType:measure});
  }
  client.profile.graphPhaseLines = Object.fromEntries(behaviors.map(({id})=>["behavior:"+id,[
    {id:"treatment-"+id, date:day(1), label:"Treatment",phaseType:"userTreatmentOverride",source:"user"},
    {id:"annotation-"+id, date:day(1), label:"Setting change",phaseType:"environmental",source:"user"}
  ]]));
  // An unmeasured row can precede a real zero for the same target.
  sessions[0].programs[0].targets.unshift({targetId:"measured-later", independence:null});
  sessions[0].programs[0].targets.push(
    {targetId:"measured-later", dataCollectionType:"frequency", frequency:0},
    {targetId:"empty"}, {targetId:"missing", independence:""}
  );
  // One real zero (0/10 above). The other five clinical conditions must add
  // neither an observation anchor nor a distinct measured target.
  programs[0].targets.push(
    {id:"unpresented", name:"Not presented", status:"paused"},
    {id:"no-trials", name:"No opportunities"}, {id:"missing-score", name:"Missing score"},
    {id:"later", name:"Introduced later", dateAdded:day(1)}, {id:"legacy", name:"Unknown legacy score"}
  );
  sessions[0].programs[0].targets.push(
    {targetId:"no-trials", independence:0, trials:0, correct:0, incorrect:0},
    {targetId:"missing-score", independence:"  ", trials:4},
    {targetId:"later", independence:0, trials:4, correct:0},
    {targetId:"legacy", historicalImportMeasurementType:"percentage", independence:0}
  );
  const originalPrograms = structuredClone(programs);
  await writeFile(process.env.DB_PATH, JSON.stringify({ clients: [client], sessions, users: [], auditLog: [] }));
  const { createAppServer } = await import("../server.js");
  const server = createAppServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = "http://127.0.0.1:" + server.address().port;
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const login = await page.request.post(url + "/api/auth/login", { data: { username: "bcba", password: "bcba123" } });
  assert.equal(login.status(), 200);
  await page.goto(url + "/?view=report&client=c");
  const report = page.locator(".report-document");
  await report.getByText("Sessions reviewed", { exact: true }).waitFor();
  const stats = report.locator(".report-stat-grid");
  assert.deepEqual(await stats.locator("span").allTextContents(), ["Sessions reviewed", "Targets with data"]);
  assert.deepEqual(await stats.locator("strong").allTextContents(), ["2", "3"]);
  const pooled = /average (?:skill |target )?independence|total behavior (?:frequency|incidents)/i;
  assert.doesNotMatch(await report.innerText(), pooled);
  assert.doesNotMatch(await page.locator('textarea[name="progressSummary"]').inputValue(), pooled);

  const details = report.locator("#report-behavior-charts");
  await details.scrollIntoViewIfNeeded();
  await details.locator("canvas").first().waitFor();
  const readPlots = () => details.locator("canvas").evaluateAll(nodes=>nodes.map(canvas=>{
    const {series,options}=canvas.__clinicalGraphRenderState;
    return {name:series[0].name, unit:options.yLabel, values:series[0].points.map(p=>p.y),
      phases:series[0].points.map(p=>p.phase), boundary:options.treatmentPhaseLine.date,
      markers:canvas.__clinicalGraphLayout.events.map(e=>e.id), image:canvas.toDataURL()};
  }));
  const previewPlots = await readPlots();
  assert.deepEqual(previewPlots.map(p=>[p.name,p.unit,p.values]),[
    ["Tantrum","Frequency",[0,1]],["Attention-Maintained Elopement","Frequency",[4,5]],
    ["Mixed measures","Frequency",[8,9]],["Mixed measures","Rate (denominator unspecified)",[0]],
    ["Mixed measures","Duration (unit unspecified)",[2]],["Mixed measures","Percentage",[35]],
    ["Mixed measures","Intensity (scale unspecified)",[3]]
  ]);
  for (const [i,p] of previewPlots.entries()) {
    assert.deepEqual(p.phases,i>=3?["intervention"]:["baseline","intervention"]);
    assert.equal(p.boundary,day(1));
    assert.ok(p.markers.includes("annotation-b"+Math.min(i,2)));
  }
  assert.equal((await details.innerText()).match(/different measurement types/g)?.length,1);

  const downloaded = page.waitForEvent("download");
  await page.locator("#download-funder-html").click();
  const html = await readFile(await (await downloaded).path(), "utf8");
  assert.doesNotMatch(html, pooled);
  for (const plot of previewPlots) assert.ok(html.includes(plot.image));
  const seriesData = canvas => ({
    values: canvas.__clinicalGraphLayout.observationAnchors.map(anchor => anchor.point.y),
    markers: canvas.__clinicalGraphLayout.events.map(marker => marker.id),
    image: canvas.toDataURL()
  });
  for (const [selector, expected] of [
    ['[data-report-program-chart="p0"]', [0, 30]], ['[data-report-program-chart="p1"]', [30, 60]],
    ['[data-report-behavior-chart="0"]', [0, 1]], ['[data-report-behavior-chart="1"]', [4, 5]]
  ]) {
    const graph = await report.locator(selector).evaluate(seriesData);
    assert.deepEqual(graph.values, expected);
    assert.ok(html.includes(graph.image), selector);
    if (selector.includes('"p0"')) assert.ok(graph.markers.includes("mastery"));
  }
  await page.evaluate(() => { window.print = () => { document.body.dataset.printReady = "yes"; }; });
  await page.locator("#print-funder-report").click();
  await page.waitForSelector('body[data-print-ready="yes"]');
  assert.deepEqual(await readPlots(),previewPlots);
  const printedSkill = await report.locator('[data-report-program-chart="p0"]').evaluate(seriesData);
  assert.deepEqual(printedSkill.values, [0,30]);
  assert.ok(html.includes(printedSkill.image));
  assert.ok(printedSkill.markers.includes("mastery"));
  await page.emulateMedia({media:"print"});
  // Split charts may be taller than a printed page. Their containers must
  // flow across pages while each measure stays with its individual plot.
  const pagination = await details.evaluate(zone=>{
    const panel=zone.querySelector("[data-behavior-measurement-panel]").closest(".chart-panel");
    return [zone.parentElement,zone,panel,panel.querySelector(".graph-canvas-scroll")]
      .map(node=>[getComputedStyle(node).display,getComputedStyle(node).breakInside]);
  });
  assert.deepEqual(pagination,Array(4).fill(["block","auto"]));
  assert.ok((await page.pdf()).subarray(0, 5).equals(Buffer.from("%PDF-")));
  const stored = JSON.parse(await readFile(process.env.DB_PATH, "utf8"));
  assert.deepEqual(stored.clients[0].profile.graphPhaseLines,client.profile.graphPhaseLines);
  assert.deepEqual(stored.sessions, sessions);
  assert.deepEqual(stored.clients[0].programs, originalPrograms);
  assert.deepEqual(stored.clients[0].planChangeLog, history);
});
