import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { reportSessionRecords } from "../public/report-utils.js";

const app = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
function generator(name, state) {
  const fn = app.match(new RegExp("function " + name + "\\([^\\n]*\\{[\\s\\S]*?^}", "m"))[0];
  return vm.runInNewContext("(" + fn + ")", { formatDate: String, signatureBlock: () => "Signed", ...state });
}
import { test } from "node:test";
import {
  assessmentBehaviorFindings,
  format97155TargetChangeSummary,
  generateSoapNote,
  NO_97155_TARGET_CHANGES_STATEMENT,
  planChangesFor97155Session,
  summarize97155TargetChanges
} from "../public/soap.js";

test("97155 SOAP summary includes introduced, mastered, on-hold, reactivated, and modified targets", () => {
  const changes = [
    { type: "target-added", programName: "Manding", targetId: "target-1", targetName: "Request help", date: "2026-07-08" },
    { type: "target-status-changed", programName: "Manding", targetId: "target-2", targetName: "Request break", toStatus: "mastered", date: "2026-07-08" },
    { type: "target-status-changed", programName: "Listener responding", targetId: "target-3", targetName: "Follow one-step directions", toStatus: "paused", date: "2026-07-08" },
    { type: "target-status-changed", programName: "Tolerating delay", targetId: "target-4", targetName: "Wait for preferred item", toStatus: "active", date: "2026-07-08" },
    { type: "target-modified", programName: "Manding", targetId: "target-1", targetName: "Request help", field: "BCBA note", toValue: "fade gestural prompt", date: "2026-07-08" }
  ];

  const text = format97155TargetChangeSummary(summarize97155TargetChanges(changes));

  assert.match(text, /Targets introduced during the session included Manding: Request help\./);
  assert.match(text, /Targets mastered included Manding: Request break\./);
  assert.match(text, /Targets placed on hold included Listener responding: Follow one-step directions\./);
  assert.match(text, /Targets reactivated included Tolerating delay: Wait for preferred item\./);
  assert.match(text, /Targets modified included Manding: Request help \(BCBA note updated to fade gestural prompt\)\./);
});

test("97155 SOAP summary includes removed targets and protocol modifications", () => {
  const text = format97155TargetChangeSummary(summarize97155TargetChanges([
    { type: "target-removed", programName: "Manding", targetId: "target-5", targetName: "Request bubbles" },
    { type: "program-modified", programName: "Manding", field: "objective", fromValue: "request items", toValue: "request help" },
    { type: "behavior-status-changed", behaviorId: "behavior-1", targetName: "Aggression", fromStatus: "active", toStatus: "inactive" }
  ]));

  assert.match(text, /Targets removed included Manding: Request bubbles\./);
  assert.match(text, /Behavior-reduction tracking changes included Aggression \(name updated\)|Behavior-reduction tracking changes included Aggression\./);
  assert.match(text, /Protocol modifications documented during the session included Manding \(objective changed from request items to request help\)\./);
});

test("97155 SOAP session-date filter uses the selected note date", () => {
  const changes = planChangesFor97155Session([
    { type: "target-added", targetName: "Current session target", date: "2026-07-08" },
    { type: "target-added", targetName: "Other date target", date: "2026-07-07" },
    { type: "target-status-changed", targetName: "Timestamp-only target", timestamp: "2026-07-08T14:00:00.000Z" }
  ], "2026-07-08");

  assert.deepEqual(changes.map((change) => change.targetName), [
    "Current session target",
    "Timestamp-only target"
  ]);
});

test("97155 SOAP filter prefers selected session id before date fallback", () => {
  const changes = planChangesFor97155Session([
    { type: "target-status-changed", clientId: "client-1", sessionId: "97155-session-a", targetName: "Session A target", date: "2026-07-08", toStatus: "mastered" },
    { type: "target-status-changed", clientId: "client-1", sessionId: "97155-session-b", targetName: "Session B target", date: "2026-07-08", toStatus: "paused" },
    { type: "target-status-changed", clientId: "client-2", sessionId: "97155-session-a", targetName: "Other client target", date: "2026-07-08", toStatus: "active" }
  ], {
    clientId: "client-1",
    sessionId: "97155-session-a",
    sessionDate: "2026-07-08"
  });

  assert.deepEqual(changes.map((change) => change.targetName), ["Session A target"]);
});

test("97155 SOAP filter falls back to selected session date and treatment-planning context", () => {
  const changes = planChangesFor97155Session([
    { type: "target-added", clientId: "client-1", serviceCode: "97155", context: "treatment-planning", targetName: "Current 97155 target", date: "2026-07-08" },
    { type: "target-added", clientId: "client-1", serviceCode: "97153", context: "direct-therapy", targetName: "Direct therapy target", date: "2026-07-08" },
    { type: "target-added", clientId: "client-1", serviceCode: "97155", context: "treatment-planning", targetName: "Today target", date: "2026-07-10" },
    { type: "target-added", clientId: "client-2", serviceCode: "97155", context: "treatment-planning", targetName: "Other client target", date: "2026-07-08" }
  ], {
    clientId: "client-1",
    sessionDate: "2026-07-08"
  });

  assert.deepEqual(changes.map((change) => change.targetName), ["Current 97155 target"]);
});

test("97155 SOAP filter does not fall back to same-date changes when selected session id has no match", () => {
  const changes = planChangesFor97155Session([
    { type: "target-added", clientId: "client-1", serviceCode: "97155", context: "treatment-planning", targetName: "Same date other session", date: "2026-07-08" }
  ], {
    clientId: "client-1",
    sessionId: "selected-session-with-no-changes",
    sessionDate: "2026-07-08"
  });

  assert.deepEqual(changes, []);
});

test("97155 SOAP filter preserves legacy date-only treatment-plan changes for selected date", () => {
  const changes = planChangesFor97155Session([
    { type: "target-status-changed", targetName: "Legacy selected-date target", date: "2026-07-08", toStatus: "mastered" },
    { type: "target-status-changed", targetName: "Legacy today target", date: "2026-07-10", toStatus: "mastered" }
  ], {
    clientId: "client-1",
    sessionDate: "2026-07-08"
  });

  assert.deepEqual(changes.map((change) => change.targetName), ["Legacy selected-date target"]);
});

test("97155 SOAP summary uses neutral language when no target changes occurred", () => {
  const text = format97155TargetChangeSummary(summarize97155TargetChanges([]));

  assert.doesNotMatch(text, /implemented protocol modifications/);
  assert.match(text, new RegExp(NO_97155_TARGET_CHANGES_STATEMENT.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});

test("97155 generated SOAP limits behavior activity to the exact clinical visit and retains supervision", () => {
  const context = { clientId: "c", sessionId: "s", serviceCode: "97155", sessionDate: "2025-04-01" };
  const change = { ...context, type: "behavior-objectives-updated", behaviorName: "Aggression",
    behaviorActivity: "revised criteria for STO 1 (80% reduction)" };
  const planChangeLog = [change, { ...change, sessionId: "different", behaviorActivity: "Medication" },
    { ...change, sessionDate: "2025-03-01", behaviorActivity: "Historical" },
    { ...change, behaviorActivity: undefined, note: "Unverified mastery" }];
  const note = generator("generate97155Note", {
    planChangesFor97155Session, summarize97155TargetChanges, format97155TargetChangeSummary,
    currentClient: () => ({ id: "c", planChangeLog }), readBcbaSessionDetails: () => ({
      date: context.sessionDate, focus: "supervision", rbtPresent: true,
      rbtFidelity: { percent: 100, yesCount: 1, total: 1, noItems: [] }
    })
  })(context);
  assert.match(note, /O: .*revised criteria for STO 1 .*RBT session fidelity was 100%/);
  assert.doesNotMatch(note, /Medication|Historical|Unverified mastery|implemented protocol modifications/);
});

test("97151 assessment uses saved criteria, confirmed decisions and scoped graph findings without implying procedures", () => {
  const history = [1,2,3].flatMap(month => [1,8,15,22].map(day => {
    const date = new Date(Date.UTC(2025, month - 1, day)).toISOString().slice(0,10);
    return { id: date, clientId: "c", date, behaviors: [{ behaviorId: "b", frequency: 0 }] };
  }));
  const baseline = { value: 10, unit: "instances/session", start: "2024-12-01", end: "2024-12-31" };
  const row = { label: "STO 1", id: "one", introduced: "2025-01-01", reduction: 80, months: 3, status: "Active" };
  const behaviors = [{ id: "b", name: "Aggression", reductionObjectives: { version: 1, baseline, rows: [
    row, { ...row, status: "Mastered", label: "STO 2", id: "two", verifiedBy: "bcba", mastered: "2025-03-31", baseline },
    { ...row, status: "Mastered", label: "LTO", id: "three", mastered: "2025-03-30" }
  ] } }];
  const marker = { label: "Medication started", note: "Private dosage", date: "2025-01-15", phaseType: "environmental" };
  const phases = { phaseMarkers: [marker, { ...marker, label: "Earlier", date: "2024-12-31" },
    { ...marker, label: "Later", date: "2025-04-01" }, { ...marker, label: "Deleted", deleted: true }] };
  const before = structuredClone({ behaviors, history, phases });
  const note = generator("generate97151Note", {
    assessmentBehaviorFindings, reportSessionRecords, reportForm: {}, state: { currentUser: {} },
    FormData: class { get(key) { return { startDate: "2025-01-01", endDate: "2025-03-31" }[key]; } },
    currentClient: () => ({ id: "c" }), currentSessions: () => history, filteredReportSessions: () => history,
    currentReportSessionCounts: () => ({ reviewed: 12, completed: 0 }), reportTargetCount: () => 0,
    clientPrograms: () => [], clientBehaviors: () => [], reportClinicalContext: () => ({ behaviors }),
    snapshotPhaseConfig: () => phases, graphTrendKey: String, dateInputValue: () => "2025-04-01"
  })();
  assert.match(note, /O: .*Behavior-reduction findings/);
  assert.match(note, /STO 1 — Active · Criterion met — Pending BCBA review/);
  assert.match(note, /STO 2 — Mastered 2025-03-31/);
  assert.doesNotMatch(note, /LTO — Mastered|protocol modification|Private dosage|Earlier|Later|Deleted|caused|implemented/i);
  assert.match(note, /documented baseline 10 instances\/session/);
  assert.match(note, /four-week level 0.0 instances\/session/);
  assert.match(note, /graph annotation dated 2025-01-15: “Medication started”/);
  assert.deepEqual({ behaviors, history, phases }, before);
});

test("97153 SOAP note generation still summarizes direct therapy sessions", () => {
  const note = generateSoapNote({
    clientId: "client-1",
    date: "2026-07-08",
    startTime: "09:00",
    endTime: "10:00",
    setting: "clinic",
    caregiverPresent: false,
    caregiverTraining: false,
    transitions: "typical",
    affect: "engaged",
    barriers: "none",
    behaviors: [{ behaviorId: "behavior-1", frequency: 2 }],
    programs: [{
      programId: "program-1",
      targets: [{ targetId: "target-1", independence: 80, correct: 8, trials: 10, promptLevel: "independent" }]
    }],
    providerSignature: "Diego Mursuli",
    providerCredential: "BCBA"
  }, {
    clientName: () => "Sample Client",
    programName: () => "Manding",
    targetName: () => "Request help",
    behaviorName: () => "Aggression"
  });

  assert.match(note, /Skill targets included Manding - Request help: 80% independence/);
  assert.match(note, /Behavior data: Aggression: 2/);
  assert.match(note, /Continue the current treatment plan under 97153/);
});

test("caregiver-training SOAP text remains unaffected in the shared generator", () => {
  const note = generateSoapNote({
    clientId: "client-1",
    date: "2026-07-08",
    startTime: "11:00",
    endTime: "12:00",
    setting: "home",
    caregiverPresent: true,
    caregiverTraining: true,
    transitions: "typical",
    affect: "neutral",
    barriers: "none",
    behaviors: [],
    programs: [],
    providerSignature: "Diego Mursuli",
    providerCredential: "BCBA"
  }, {
    clientName: () => "Sample Client",
    programName: () => "",
    targetName: () => "",
    behaviorName: () => ""
  });

  assert.match(note, /Caregiver was present during the session/);
  assert.match(note, /Caregiver training occurred during the visit/);
});
