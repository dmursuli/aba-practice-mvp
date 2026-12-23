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
  // One graph has a setting annotation but no clinical phase boundary.
  client.profile.graphPhaseLines["behavior:b1"].shift();
  client.profile.graphPhaseLines["behavior:overview"]=[
    {id:"shared-note",date:day(2),phaseType:"environmental",label:"Room change",source:"user"}
  ];
  sessions[0].behaviors[1].phase = "intervention"; // Ambiguous legacy import.
  Object.assign(sessions[1].behaviors[1], {phase:"intervention", phaseDocumented:true});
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
  Object.assign(sessions[1], {noteStatus:"finalized", finalized:true, soapNote:"Signed session note.", startTime:"09:00", endTime:"10:00"});
  sessions.push(
    structuredClone(sessions[0]),
    {id:"assessment", clientId:"c", agency:client.agency, serviceType:"97151", date:day(1), noteStatus:"draft"},
    {id:"probe", clientId:"c", agency:client.agency, serviceType:"97155", date:day(1), clinicalDataOnly:true},
    {id:"caregiver", clientId:"c", agency:client.agency, serviceType:"97156", date:day(1), noteStatus:"draft"},
    {id:"outside", clientId:"c", agency:client.agency, serviceType:"97153", date:day(366)}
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
  await page.addInitScript(() => {
    const stroke = CanvasRenderingContext2D.prototype.strokeText;
    CanvasRenderingContext2D.prototype.strokeText = function(label,...args) {
      (this.canvas.pointLabels ??= []).push(String(label));
      return stroke.call(this,label,...args);
    };
  });
  const login = await page.request.post(url + "/api/auth/login", { data: { username: "bcba", password: "bcba123" } });
  assert.equal(login.status(), 200);
  await page.goto(url + "/?view=report&client=c");
  const report = page.locator(".report-document");
  await report.getByText("Sessions reviewed", { exact: true }).waitFor();
  const skills = page.locator('textarea[name="skillAcquisitionSummary"]');
  const generated = await skills.inputValue();
  assert.doesNotMatch(generated, /Status Summary:|Total skill acquisition targets reviewed:/);
  assert.match(generated, /Goals Mastered During Authorization Period:/);
  const skillSection = report.locator("section").filter({has:page.getByRole("heading",{name:"Skill Acquisition Goal and Target Summary"})}).last();
  assert.doesNotMatch(await skillSection.innerText(), /Status Summary:/);
  const stats = report.locator(".report-stat-grid");
  assert.deepEqual(await stats.locator("span").allTextContents(), ["Sessions reviewed", "Sessions completed", "Targets with data"]);
  assert.deepEqual(await stats.locator("strong").allTextContents(), ["5", "1", "3"]);
  const dashboard = page.locator("#report-client-summary div").filter({hasText:"Sessions reviewed"});
  assert.equal(await dashboard.locator("strong").textContent(), "5");
  const completed = page.locator("#report-client-summary div").filter({hasText:"Sessions completed"});
  assert.equal(await completed.locator("strong").textContent(), "1");
  assert.equal(await report.locator(".report-detail-grid div").filter({hasText:"Sessions completed"}).locator("span").textContent(), "0");
  const progress = "includes 5 documented session records. Sessions completed: 1.";
  assert.ok((await report.innerText()).includes(progress));
  assert.match(await report.innerText(), /review included 1 parent-training record/);
  assert.doesNotMatch(await report.innerText(), /sessions were completed|completed sessions require both/i);
  const pooled = /average (?:skill |target )?independence|total behavior (?:frequency|incidents)/i;
  assert.doesNotMatch(await report.innerText(), pooled);
  assert.doesNotMatch(await page.locator('textarea[name="progressSummary"]').inputValue(), pooled);

  const tableRows = () => report.locator("[data-domain-mastery] tbody tr").evaluateAll(rows=>
    rows.map(row=>Array.from(row.cells, cell=>cell.textContent)));
  const previewRows = await tableRows();
  assert.deepEqual(previewRows, [
    ["Communication","2","0","2","0","0.0%"],
    ["Communication","3","1","1","0","33.3%"]
  ]);
  const details = report.locator("#report-behavior-charts");
  await details.scrollIntoViewIfNeeded();
  await details.locator("canvas").first().waitFor();
  const readPlots = () => details.locator("canvas").evaluateAll(nodes=>nodes.map(canvas=>{
    const {series,options}=canvas.__clinicalGraphRenderState;
    return {name:series[0].name, unit:options.yLabel, values:series[0].points.map(p=>p.y),
      phases:canvas.__clinicalGraphLayout.observationAnchors.map(a=>a.point.effectiveProgramPhase), boundary:options.treatmentPhaseLine?.date ?? null,
      markers:canvas.__clinicalGraphLayout.events.map(e=>e.id), image:canvas.toDataURL()};
  }));
  const previewPlots = await readPlots();
  assert.equal(await report.locator("#report-behavior-overview").count(),0);
  assert.equal(await report.locator("canvas").evaluateAll(nodes=>nodes.filter(canvas=>
    canvas.__clinicalGraphRenderState?.options.graphType==="behavior").length),7);
  assert.deepEqual(await details.locator("canvas").evaluateAll(nodes=>nodes.map(canvas=>canvas.pointLabels)),
    [["0","1"],["4","5"],["8","9"],["0"],["2"],["35"],["3"]]);
  assert.equal(await details.locator("[data-behavior-analysis]").count(),3);
  assert.deepEqual(previewPlots.map(p=>[p.name,p.unit,p.values]),[
    ["Tantrum","Frequency",[0,1]],["Attention-Maintained Elopement","Frequency",[4,5]],
    ["Mixed measures","Frequency",[8,9]],["Mixed measures","Rate (denominator unspecified)",[0]],
    ["Mixed measures","Duration (unit unspecified)",[2]],["Mixed measures","Percentage",[35]],
    ["Mixed measures","Intensity (scale unspecified)",[3]]
  ]);
  for (const [i,p] of previewPlots.entries()) {
    assert.deepEqual(p.phases,i===1?[null,"intervention"]:i>=3?["intervention"]:["baseline","intervention"]);
    assert.equal(p.boundary,i===1?null:day(1));
    assert.ok(p.markers.includes("annotation-b"+Math.min(i,2)));
    if (i < 3) assert.equal(p.markers.filter(id=>id==="shared-note").length,1);
  }
  assert.equal((await details.innerText()).match(/different measurement types/g)?.length,1);

  const summaries = details.locator(".behavior-levels");
  const summaryText = () => summaries.allTextContents();
  const previewLevels = await summaryText();
  assert.equal(previewLevels.length, 3);
  assert.equal(await report.getByText("Behavioral levels are reported", {exact:false}).count(), 1);
  assert.deepEqual(await summaries.first().locator("tbody td:last-child").allTextContents(),
    ["0.0", "Insufficient data", "1.0", "1.0"]);
  assert.deepEqual(await summaries.nth(1).locator("tbody td:last-child").allTextContents(),
    ["Insufficient data", "Insufficient data", "4.5", "4.5"]);
  assert.deepEqual(await summaries.nth(2).locator("tbody td:last-child").allTextContents(),
    ["8.0", "Insufficient data", "9.0", "9.0"]);
  assert.match(previewLevels[0], /Tantrum averaged 1.0 instances per session/);

  const downloaded = page.waitForEvent("download");
  await page.locator("#download-funder-html").click();
  const html = await readFile(await (await downloaded).path(), "utf8");
  assert.deepEqual(await page.evaluate(source => Array.from(
    new DOMParser().parseFromString(source, "text/html").querySelectorAll(".behavior-levels"),
    node => node.textContent), html), previewLevels);
  assert.doesNotMatch(html, pooled);
  assert.ok(html.includes(progress));
  assert.match(html, /<strong>5<\/strong><span>Sessions reviewed<\/span>/);
  for (const plot of previewPlots) assert.equal(html.split(plot.image).length-1,1);
  assert.equal((html.match(/data-domain-mastery=/g)||[]).length,2);
  assert.equal((html.match(/data-report-program-analysis=/g)||[]).length,2);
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
  assert.deepEqual(await summaryText(), previewLevels);
  assert.deepEqual(await readPlots(),previewPlots);
  const printedSkill = await report.locator('[data-report-program-chart="p0"]').evaluate(seriesData);
  assert.deepEqual(printedSkill.values, [0,30]);
  assert.ok(html.includes(printedSkill.image));
  assert.ok(printedSkill.markers.includes("mastery"));
  await page.emulateMedia({media:"print"});
  assert.doesNotMatch(await skillSection.innerText(), /Status Summary:|Total skill acquisition targets reviewed:/);
  assert.deepEqual(await tableRows(),previewRows);
  assert.equal(await report.locator("canvas").count(),9);
  assert.equal(await report.locator("[data-report-program-analysis]").count(),2);
  assert.deepEqual(await details.locator("canvas").first().evaluate(canvas=>canvas.pointLabels),["0","1"]);
  // Split charts may be taller than a printed page. Their containers must
  // flow across pages while each measure stays with its individual plot.
  const pagination = await details.evaluate(zone=>{
    const panel=zone.querySelector("[data-behavior-measurement-panel]").closest(".chart-panel");
    return [zone.parentElement,zone,panel,panel.querySelector(".graph-canvas-scroll")]
      .map(node=>[getComputedStyle(node).display,getComputedStyle(node).breakInside]);
  });
  assert.deepEqual(pagination,Array(4).fill(["block","auto"]));
  assert.ok((await report.innerText()).includes(progress));
  assert.ok((await page.pdf()).subarray(0, 5).equals(Buffer.from("%PDF-")));
  await page.emulateMedia({media:"screen"});
  const legacy = `Clinician introduction.
Status Summary:
- Goals mastered during authorization period: 0
- Mastered skill acquisition targets: 1 during authorization period
- Active skill acquisition targets: 1
- Skill acquisition targets on hold: 0
- Total skill acquisition targets reviewed: 2

${generated}
Clinician conclusion.`;
  await skills.evaluate((field, text) => {
    field.value = text;
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }, legacy);
  await page.locator("#save-funder-report").click();
  await page.waitForFunction(() => document.querySelector("#funder-export-status").textContent.includes("Draft saved"));
  await page.reload();
  await report.getByText("Sessions reviewed", {exact:true}).waitFor();
  assert.ok((await report.innerText()).includes(progress));
  assert.equal(await dashboard.locator("strong").textContent(), "5");
  assert.deepEqual(await tableRows(),previewRows);
  const stored = JSON.parse(await readFile(process.env.DB_PATH, "utf8"));
  assert.deepEqual(stored.clients[0].profile.graphPhaseLines,client.profile.graphPhaseLines);
  const draft = stored.clients[0].profile.funderReport;
  assert.equal(draft.skillAcquisitionSummary, legacy);
  assert.equal(await skills.inputValue(), `Clinician introduction.\n${generated}\nClinician conclusion.`);
  assert.doesNotMatch(await skillSection.innerText(), /Status Summary:|Total skill acquisition targets reviewed:/);
  assert.match(await skillSection.innerText(), /Clinician introduction\.[\s\S]*Clinician conclusion\./);
  assert.equal(draft.clinicalSnapshot.reportingPeriod.startDate, draft.startDate);
  assert.equal(draft.clinicalSnapshot.reportingPeriod.endDate, draft.endDate);
  assert.ok(draft.progressSummary.includes(progress));
  assert.deepEqual(stored.sessions, sessions);
  assert.deepEqual(stored.clients[0].programs, originalPrograms);
  assert.deepEqual(stored.clients[0].planChangeLog, history);
  await page.locator("#report-section-97151 > summary").click();
  await page.locator("#generate-97151-note").click();
  await page.waitForFunction(() => document.querySelector("#note-97151").value.includes("review covered 5 session records"));
  assert.match(await page.locator("#note-97151").inputValue(), /Sessions completed: 1\./);
  assert.doesNotMatch(await page.locator("#note-97151").inputValue(), /completed a 97151/i);

  await page.waitForFunction(() => document.querySelector("#note-97151-status").textContent.includes("note generated"));

  for (const copy of [1, 2]) {
    for (const finalized of [true, false]) {
      await t.test(`same-day parent session ${copy} with ${finalized ? "finalized" : "draft"} SOAP`, async () => {
        const response = await page.request.post(url + "/api/sessions", {data:{
          clientId:"c", date:day(1), serviceType:"parent-training", therapist:"Synthetic clinician",
          providerSignature:"Synthetic clinician", setting:"Clinic", startTime:"10:00", endTime:"11:00",
          soapNote:"Synthetic session note.", parentGoals:[{goalName:"Synthetic goal", targetName:"Example"}]
        }});
        assert.equal(response.status(), 201);
        let record = await response.json();
        if (finalized) {
          const result = await page.request.put(url + "/api/sessions/" + record.id + "/note", {data:{action:"finalize"}});
          assert.equal(result.status(), 200);
          record = await result.json();
          assert.ok(record.finalizedAt && record.finalizedBy && record.finalizedSnapshot);
        }
        assert.equal(record.finalized, finalized);
        assert.equal(record.noteStatus, finalized ? "finalized" : "draft");
      });
    }
  }
  await page.reload();
  await report.getByText("Sessions reviewed", {exact:true}).waitFor();
  assert.equal(await dashboard.locator("strong").textContent(), "9");
  assert.equal(await completed.locator("strong").textContent(), "3");
  assert.ok((await report.innerText()).includes("includes 9 documented session records."));
  assert.deepEqual(await stats.locator("strong").allTextContents(), ["9", "3", "3"]);
  assert.match(await report.innerText(), /review included 5 parent-training records/);
  assert.equal(await report.locator(".report-detail-grid div").filter({hasText:"Sessions completed"}).locator("span").textContent(), "2");
  assert.match(await page.locator('textarea[name="parentTrainingSummary"]').inputValue(), /Sessions completed: 2\./);
  const auditResponse = page.waitForResponse(response => response.url().endsWith("/api/audit") && response.request().method() === "POST");
  await page.getByRole("button", {name:"Generate funder report", exact:true}).click();
  await auditResponse;
  const logged = JSON.parse(await readFile(process.env.DB_PATH, "utf8")).auditLog.find(entry => entry.action === "funder-report-generated");
  assert.equal(logged.details.sessionsReviewed, 9);
  assert.equal(logged.details.completedSessions, 3);
  // Older callers can send a stale row count. The audit uses the stored records.
  const replay = await page.request.post(url + "/api/audit", {data:{
    action:"funder-report-generated", clientId:"c",
    details:{startDate:draft.startDate, endDate:draft.endDate, sessions:12, completedSessions:9}
  }});
  assert.equal(replay.status(), 201);
  const audited = JSON.parse(await readFile(process.env.DB_PATH, "utf8")).auditLog.filter(entry => entry.action === logged.action);
  assert.equal(audited.length, 2);
  assert.deepEqual(audited[0].details, audited[1].details);
});
