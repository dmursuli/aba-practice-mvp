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
  const behaviors = ["Leaving area", "Task refusal"].map((name, i) => ({ id: "b" + i, name, status: "active" }));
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
  // An unmeasured row can precede a real zero for the same target.
  sessions[0].programs[0].targets.unshift({targetId:"measured-later", independence:null});
  sessions[0].programs[0].targets.push(
    {targetId:"measured-later", dataCollectionType:"frequency", frequency:0},
    {targetId:"empty"}, {targetId:"missing", independence:""}
  );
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

  const downloaded = page.waitForEvent("download");
  await page.locator("#download-funder-html").click();
  const html = await readFile(await (await downloaded).path(), "utf8");
  assert.doesNotMatch(html, pooled);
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
  assert.ok((await page.pdf()).subarray(0, 5).equals(Buffer.from("%PDF-")));
  const stored = JSON.parse(await readFile(process.env.DB_PATH, "utf8"));
  assert.deepEqual(stored.sessions, sessions);
  assert.deepEqual(stored.clients[0].planChangeLog, history);
});
