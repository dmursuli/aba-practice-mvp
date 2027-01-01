import { authorizationAllowance, authorizationCodes, authorizationUtilization, hasAuthorization } from "./public/authorization-utilization.js";
import { annotationActivity, objectiveActivity, recordGraphActivity } from "./lib/behavior-soap-activity.mjs";
import { sanitizeBehaviors } from "./lib/behavior-objectives.mjs";
import { skillObservationValue } from "./public/skill-graph-measurements.js";
import { graphNumericValue, documentedBehaviorPhase, normalizeBehaviorPhase } from "./public/graph-values.js";
import { appendBehaviorPhaseDecision, appendParentPhaseDecision, applyProgramClinicalAction, initializeNewProgramPhases, validateManagedPhaseEdit } from "./lib/program-phase-workflow.mjs";
import { sanitizeClinicalSnapshot } from "./public/report-snapshot.js";
import { graphPhaseStoreSource, hasMeaningfulFunderReportDraft, reportSessionCounts, validReportDate } from "./public/report-utils.js";
import { createServer } from "node:http";
import { readFile, writeFile, mkdir, unlink } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import { mutateJsonStateAtomically, writeJsonStateAtomically } from "./lib/json-state-store.mjs";
import {
  completePostgresSessionDraft,
  discardPostgresSessionDraft,
  createPostgresSessionDraft,
  getPostgresSessionDraft,
  listPostgresSessionDrafts,
  mutateJsonSessionDrafts,
  readJsonSessionDrafts,
  updatePostgresSessionDraft
} from "./lib/session-draft-store.mjs";
import {
  activeRecurringSeriesRevisions,
  expandActiveRecurringSeries,
  expandBoundedRecurrence,
  governingRecurringSeriesRevision,
  localDateTimeToZonedTimestamp,
  sanitizeRecurrenceAppointmentIdentity,
  sanitizeRecurringSeriesRecord
} from "./lib/scheduling-recurrence.mjs";
import { sanitizeProviderAvailabilityInput } from "./lib/provider-availability.mjs";
import { appointmentStatusBlocksScheduling, validateProviderScheduling } from "./lib/scheduling-conflicts.mjs";
import { evaluateProviderMatches } from "./lib/provider-matching.mjs";
import {
  providerRoleIsEligibleForService,
  serviceCodesEligibleForProviderRole,
  SCHEDULING_SERVICE_CODES
} from "./lib/scheduling-provider-eligibility.mjs";
import { SERVICE_ZONE_SET, SERVICE_ZONE_VALUES, sanitizeProviderZoneInput } from "./lib/service-zones.mjs";
import { calculateSchedulingCapacity, validateSchedulingCapacityRange } from "./lib/scheduling-capacity.mjs";
import {
  duplicateBehaviorIds,
  duplicateTargetIdsFromPrograms,
  normalizeSkillDataCollectionType,
  removeBehaviorPointFromSession,
  parentObservationKey,
  removeParentGoalPointFromSession,
  removeTargetPointFromSession
} from "./public/session-utils.js";
import {
  normalizeHistoricalImportDataType,
  normalizeHistoricalMeasurementType,
  resolveSkillReference,
  validateHistoricalImportRows
} from "./public/historical-import-utils.js";
import { buildTargetReviewSummary } from "./lib/target-review.mjs";

const root = fileURLToPath(new URL(".", import.meta.url));
const publicDir = join(root, "public");
const dataDir = join(root, "data");
const uploadsDir = join(root, "uploads");
const dbPath = process.env.DB_PATH || join(dataDir, "db.json");
const sessionDraftDbPath = process.env.SESSION_DRAFT_DB_PATH || `${dbPath}.session-drafts.json`;
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || "127.0.0.1";
const dataStore = process.env.DATA_STORE || (process.env.DB_HOST || process.env.DATABASE_URL ? "postgres" : "json");
const documentStore = process.env.DOCUMENT_STORE || (process.env.S3_BUCKET ? "s3" : "local");
const sessions = new Map();
const preservedDrafts = new Map();
const sessionDraftCompletionLocks = new Map();
const AGENCIES = ["Triumph ABA", "One Clinical Care"];
const DEFAULT_AGENCY = AGENCIES[0];
const APPOINTMENT_SERVICE_CODES = new Set(SCHEDULING_SERVICE_CODES);
const APPOINTMENT_STATUSES = new Set(["scheduled", "confirmed", "completed", "cancelled", "no_show"]);
const APPOINTMENT_CANCELLATION_REASONS_BY_CATEGORY = new Map([
  ["client", new Set(["client_cancelled", "illness", "vacation", "family_emergency", "no_show", "other"])],
  ["provider", new Set(["provider_cancelled", "provider_illness", "provider_pto", "provider_emergency", "other"])],
  ["agency", new Set(["agency_cancelled", "authorization_issue", "weather", "staffing_issue", "scheduling_error", "other"])]
]);
const SHORT_OPERATIONAL_NOTE_MAX_LENGTH = 360;
const RECURRING_SERIES_MAX_APPOINTMENT_IDS_IN_AUDIT = 50;
function envNumber(name, fallback) {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

function mfaFeatureEnabled() {
  return String(process.env.MFA_ENABLED || "").trim().toLowerCase() === "true";
}

const SESSION_ABSOLUTE_TIMEOUT_SECONDS = envNumber(
  "SESSION_ABSOLUTE_TIMEOUT_SECONDS",
  envNumber("ABSOLUTE_SESSION_HOURS", 12) * 60 * 60
);
const SESSION_INACTIVITY_TIMEOUT_SECONDS = envNumber(
  "SESSION_INACTIVITY_TIMEOUT_SECONDS",
  envNumber("INACTIVITY_TIMEOUT_MINUTES", 45) * 60
);
const SESSION_MAX_AGE_SECONDS = SESSION_ABSOLUTE_TIMEOUT_SECONDS;
const MFA_PENDING_TIMEOUT_SECONDS = Number(process.env.MFA_PENDING_TIMEOUT_SECONDS || (60 * 10));
const VERIFICATION_CODE_TTL_SECONDS = Number(process.env.VERIFICATION_CODE_TTL_SECONDS || (60 * 10));
const VERIFICATION_ATTEMPT_LIMIT = Number(process.env.VERIFICATION_ATTEMPT_LIMIT || 5);
const VERIFICATION_RESEND_LIMIT = Number(process.env.VERIFICATION_RESEND_LIMIT || 3);
const VERIFICATION_CODE_LENGTH = 6;
let cachedDbCaCert = null;
let cachedDbCaCertKey = null;
let emailModulePromise = null;
let emailTransportPromise = null;
let appointmentMutationQueue = Promise.resolve();
const verificationDebugDeliveries = [];
const CLIENT_SERVICE_LOCATION_SETTING_TYPES = new Set(["home", "school", "clinic", "community", "other"]);
const CLIENT_SERVICE_LOCATION_ZONES = SERVICE_ZONE_SET;

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".pdf": "application/pdf",
  ".webp": "image/webp",
  ".svg": "image/svg+xml"
};

async function readDb() {
  if (dataStore === "postgres") {
    const [{ Pool }, store] = await Promise.all([import("pg"), import("./lib/postgres-store.mjs")]);
    return store.readDbFromPostgres(postgresConfig(Pool));
  }
  const raw = await readFile(dbPath, "utf8");
  return JSON.parse(raw);
}

// Whole-document writers must detect caregiver history changed since their read.
// Keep the comparison private to the request's in-memory database object.
const parentHistoryAtRead = new WeakMap();
function parentHistory(db) {
  const histories = new Map();
  function add(row, collection) {
    if (!histories.has(row.clientId)) histories.set(row.clientId, { sessions: [], batches: [] });
    histories.get(row.clientId)[collection].push(row);
  }
  for (const session of db.sessions || []) {
    if (session.serviceType === "parent-training") add(session, "sessions");
  }
  for (const batch of db.historicalImportBatches || []) {
    if (batch.dataType === "caregiver_training") add(batch, "batches");
  }
  return new Map(Array.from(histories, ([id, history]) => [id, JSON.stringify(history)]));
}

async function readDbWithUsers() {
  const db = await readDb();
  parentHistoryAtRead.set(db, parentHistory(db));
  let changed = ensureDefaultUsers(db);
  if (ensureAgencyScoping(db)) changed = true;
  if (ensureClientUserAssignments(db)) changed = true;
  if (ensureClientNoteHistories(db)) changed = true;
  if (ensureUserSecurityDefaults(db)) changed = true;
  if (changed) await writeDb(db);
  return db;
}

async function readSchedulingDb() {
  const db = await readDb();
  parentHistoryAtRead.set(db, parentHistory(db));
  if (ensureSchedulingState(db)) await writeDb(db);
  return db;
}

async function replaceDb(db) {
  if (dataStore === "postgres") {
    const [{ Pool }, store] = await Promise.all([import("pg"), import("./lib/postgres-store.mjs")]);
    await store.writeDbToPostgres(postgresConfig(Pool), db);
    return;
  }
  await writeJsonStateAtomically(dbPath, db);
}

// Legacy endpoints save whole documents. They do not own clinician-managed behavior or parent
// phases. Retain those graphs and their audit events under the same lock as phase POSTs.
async function writeDb(db, deletedClientId = "") {
  await mutateSchedulingDb(current => {
    const base = parentHistoryAtRead.get(db);
    const refresh = new Set();
    if (base) {
      const liveHistory = parentHistory(current);
      let pending;
      for (const id of new Set([...base.keys(), ...liveHistory.keys()])) {
        if (id === deletedClientId || base.get(id) === liveHistory.get(id)) continue;
        pending ??= parentHistory(db);
        if (pending.get(id) !== base.get(id)) {
          throw Object.assign(new Error("Caregiver history changed during this save. Reload and review before retrying."), { status: 409 });
        }
        refresh.add(id);
      }
      if (refresh.size) {
        const isSession = row => refresh.has(row.clientId) && row.serviceType === "parent-training";
        const isBatch = row => refresh.has(row.clientId) && row.dataType === "caregiver_training";
        db.sessions = [...(current.sessions || []).filter(isSession), ...(db.sessions || []).filter(row => !isSession(row))];
        db.historicalImportBatches = [...(current.historicalImportBatches || []).filter(isBatch), ...(db.historicalImportBatches || []).filter(row => !isBatch(row))];
      }
    }
    const clients = new Map((db.clients || []).map(client => [client.id, client]));
    for (const live of current.clients || []) {
      if (live.id === deletedClientId) continue;
      if (live.soapHistoryRevision) {
        const target = clients.get(live.id);
        if (!target) throw Object.assign(new Error("Note history changed. Reload before saving."), { status: 409 });
        for (const key of ["soapHistoryRevision", "note97155History", "note97155", "note97151History", "note97151", "legacyNote97155", "legacyNote97151"]) {
          target[key] = live[key];
        }
      }
      // Legacy whole-document writes cannot roll back a newer authorization transaction.
      if (live.profile?.authorizationRevision) {
        const target = clients.get(live.id);
        if (!target) throw Object.assign(new Error("Client history changed. Reload before saving."), { status: 409 });
        target.profile = { ...target.profile, authorization: live.profile.authorization,
          authorizationRevision: live.profile.authorizationRevision,
          ...(live.profile.authorizationHistory && { authorizationHistory: live.profile.authorizationHistory }) };
      }
      const managed = Object.entries(live.profile?.graphPhaseLines || {}).filter(([key, lines]) =>
        (key.startsWith("parent:") || key.startsWith("behavior:")) && Array.isArray(lines) && lines.some(line => line?.historicalDecision));
      if (!managed.length) continue;
      const client = clients.get(live.id);
      if (!client) throw Object.assign(new Error("Client history changed. Reload before saving."), { status: 409 });
      client.profile = { ...client.profile, graphPhaseLines: {
        ...graphPhaseStoreSource(client.profile), ...Object.fromEntries(managed)
      } };
    }
    const auditIds = new Set((db.auditLog || []).map(entry => entry.id));
    // A whole-document save started before a correction must not restore stale classifications.
    if ((current.auditLog || []).some(entry => entry.action === measurementCorrectionAction && !auditIds.has(entry.id))) {
      throw Object.assign(new Error("Historical measurements changed. Reload before saving."), { status: 409 });
    }
    const concurrent = (current.auditLog || []).filter(entry => (entry.action === "parent-training-phase-changed" || behaviorPhaseAudit(entry.action)
        || entry.action?.startsWith("authorization-") || entry.details?.authorizationRevision || entry.action?.startsWith("soap-note-") || refresh.has(entry.clientId))
      && entry.clientId !== deletedClientId && !auditIds.has(entry.id));
    if (concurrent.length) db.auditLog = retainAuditHistory([...concurrent, ...(db.auditLog || [])]
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp)));
    return db;
  });
  parentHistoryAtRead.set(db, parentHistory(db));
}

async function mutateSchedulingDb(mutator) {
  if (dataStore === "postgres") {
    const [{ Pool }, store] = await Promise.all([import("pg"), import("./lib/postgres-store.mjs")]);
    return store.mutateDbInPostgres(postgresConfig(Pool), mutator);
  }
  return mutateJsonStateAtomically(dbPath, mutator);
}

function decodeEnvMultiline(value) {
  return String(value || "").replace(/\\n/g, "\n");
}

export function resolveDbCaCert() {
  const inlineCert = String(process.env.DB_CA_CERT || "").trim();
  const base64Cert = String(process.env.DB_CA_CERT_BASE64 || "").trim();
  const certPath = String(process.env.DB_CA_CERT_PATH || "").trim();
  const cacheKey = `${inlineCert}|${base64Cert}|${certPath}`;
  if (cacheKey === cachedDbCaCertKey) return cachedDbCaCert;

  let caCert = "";
  if (inlineCert) {
    caCert = decodeEnvMultiline(inlineCert);
  } else if (base64Cert) {
    caCert = Buffer.from(base64Cert, "base64").toString("utf8");
  } else if (certPath) {
    caCert = readFileSync(certPath, "utf8");
  }

  cachedDbCaCertKey = cacheKey;
  cachedDbCaCert = caCert;
  return caCert;
}

export function postgresConfig(Pool) {
  const sslEnabled = process.env.DB_SSL === "true" || (process.env.NODE_ENV === "production" && process.env.DB_SSL !== "false");
  return {
    Pool,
    databaseUrl: process.env.DATABASE_URL || "",
    host: process.env.DB_HOST || "",
    port: process.env.DB_PORT || 5432,
    database: process.env.DB_NAME || "postgres",
    user: process.env.DB_USER || "",
    password: process.env.DB_PASSWORD || "",
    ssl: sslEnabled,
    sslRejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== "false",
    caCert: resolveDbCaCert()
  };
}

function s3Config() {
  return {
    bucket: process.env.S3_BUCKET || "",
    region: process.env.AWS_REGION || "us-east-1"
  };
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function sendJson(res, status, payload) {
  applySecurityHeaders(res);
  applyNoStoreHeaders(res);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function sendAuthCookie(res, token) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader("set-cookie", `aba_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MAX_AGE_SECONDS}${secure}`);
}

function clearAuthCookie(res) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader("set-cookie", `aba_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`);
}

function applySecurityHeaders(res) {
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("referrer-policy", "no-referrer");
  res.setHeader("x-frame-options", "DENY");
  res.setHeader("permissions-policy", "camera=(), microphone=(), geolocation=()");
  if (process.env.NODE_ENV === "production") {
    res.setHeader("strict-transport-security", "max-age=31536000; includeSubDomains");
  }
}

function applyNoStoreHeaders(res) {
  res.setHeader("cache-control", "no-store, no-cache, must-revalidate");
  res.setHeader("pragma", "no-cache");
  res.setHeader("expires", "0");
}

function validateSession(payload, db) {
  const errors = [];
  const client = db.clients.find((item) => item.id === payload.clientId);
  if (!client) errors.push("Client is required.");
  if (!payload.date) errors.push("Date is required.");
  if (!payload.therapist?.trim()) errors.push("Therapist is required.");
  if (!payload.providerSignature?.trim()) errors.push("Provider signature is required.");
  if (!payload.startTime || !payload.endTime) errors.push("Start and end time are required.");
  if (!payload.setting?.trim()) errors.push("Setting is required.");
  const isParentTraining = payload.serviceType === "parent-training";
  if (!isParentTraining && (!Array.isArray(payload.programs) || payload.programs.length === 0)) {
    errors.push("At least one program target is required.");
  }

  const programs = (payload.programs || []).map((program) => {
    const targets = Array.isArray(program.targets) ? program.targets : [program];
    return {
      programId: program.programId,
      targets: targets.filter((target) => target.targetId).map((target) => {
        const planProgram = client?.programs?.find((item) => item.id === program.programId);
        const expectedType = normalizeSkillDataCollectionType(planProgram?.dataCollectionType);
        const providedType = target.dataCollectionType;
        const declaredType = providedType === undefined || providedType === ""
          ? expectedType
          : String(providedType);
        if (!["percent_correct", "frequency"].includes(declaredType)) {
          errors.push("Skill acquisition data collection type must be percent_correct or frequency.");
        } else if (declaredType !== expectedType) {
          errors.push("Skill acquisition observation type does not match the treatment plan program.");
        }
        if (expectedType === "frequency") {
          const rawFrequency = graphNumericValue(target.frequency);
          if (target.frequency != null && target.frequency !== "" && (!Number.isSafeInteger(rawFrequency) || rawFrequency < 0)) {
            errors.push("Frequency must be a number greater than or equal to zero.");
          }
          return {
            recordedAt: new Date().toISOString(),
            targetId: target.targetId,
            dataCollectionType: "frequency",
            frequency: rawFrequency,
            ...(target.addressed === false ? { addressed: false } : {}),
            promptLevel: target.promptLevel,
            phase: target.phase === "baseline" ? "baseline" : "intervention"
          };
        }
        const trials = graphNumericValue(target.trials ?? target.opportunities);
        const correct = graphNumericValue(target.correct);
        const incorrect = graphNumericValue(target.incorrect);
        if (["trials", "opportunities", "correct", "incorrect"].some(key => target[key] != null && target[key] !== ""
          && (!Number.isSafeInteger(graphNumericValue(target[key])) || Number(target[key]) < 0))) {
          errors.push("Skill trial and response counts must be nonnegative whole numbers.");
        }
        const independence = skillObservationValue(target, "percent_correct");
        if (independence === null && target.independence != null && String(target.independence).trim()
          && !(Number(target.independence) === 0 && trials === 0 && !correct && !incorrect)) {
          errors.push("Skill percentage conflicts with the recorded opportunities or responses.");
        }
        return {
          recordedAt: new Date().toISOString(),
          targetId: target.targetId,
          dataCollectionType: "percent_correct",
          trials,
          correct,
          incorrect,
          ...(target.addressed === false ? { addressed: false } : {}),
          promptLevel: target.promptLevel,
          phase: target.phase === "baseline" ? "baseline" : "intervention",
          independence
        };
      })
    };
  }).filter((program) => program.targets.length);

  if (!isParentTraining && !programs.length) {
    errors.push("At least one target is required.");
  }

  const duplicateTargetIds = new Set(duplicateTargetIdsFromPrograms(programs));
  programs.forEach((program) => {
    const planProgram = client?.programs?.find((item) => item.id === program.programId);
    if (!planProgram) errors.push("Program is not in this client's treatment plan.");
    program.targets.forEach((target) => {
      const planTarget = planProgram?.targets?.find((item) => item.id === target.targetId);
      if (!planTarget) errors.push("Target is not in this client's treatment plan.");
      if (duplicateTargetIds.has(target.targetId)) {
        errors.push("Each target can only appear once per session.");
      }
    });
  });

  const behaviors = (payload.behaviors || [])
    .filter((behavior) => behavior.behaviorId)
    .map((behavior) => ({
      behaviorId: behavior.behaviorId,
      frequency: Number(behavior.frequency || 0),
      duration: behavior.duration?.trim() || "",
      intensity: behavior.intensity || "",
      phase: normalizeBehaviorPhase(behavior.phase),
      ...(documentedBehaviorPhase(behavior) === "intervention" && { phaseDocumented: true })
    }));

  behaviors.forEach((behavior) => {
    const planBehavior = client?.behaviors?.find((item) => item.id === behavior.behaviorId);
    if (!planBehavior) errors.push("Behavior is not in this client's treatment plan.");
  });

  const duplicateBehaviorIdsSet = new Set(duplicateBehaviorIds(behaviors));
  behaviors.forEach((behavior) => {
    if (duplicateBehaviorIdsSet.has(behavior.behaviorId)) {
      errors.push("Each behavior can only appear once per session.");
    }
  });

  const parentGoals = isParentTraining
    ? sanitizeParentGoals(payload.parentGoals || [])
    : [];
  if (isParentTraining && !parentGoals.length) {
    errors.push("At least one parent training goal is required.");
  }

  return {
    errors,
    session: {
      id: crypto.randomUUID(),
      clientId: payload.clientId,
      date: payload.date,
      therapist: payload.therapist.trim(),
      startTime: payload.startTime,
      endTime: payload.endTime,
      setting: payload.setting.trim(),
      caregiverPresent: Boolean(payload.caregiverPresent),
      affect: payload.affect || "neutral",
      transitions: payload.transitions || "typical",
      programs,
      behaviors,
      barriers: payload.barriers || "none",
      barrierText: payload.barrierText?.trim() || "",
      caregiverTraining: Boolean(payload.caregiverTraining),
      notes: payload.notes?.trim() || "",
      serviceType: isParentTraining ? "parent-training" : "97153",
      parentTraining: isParentTraining ? {
        caregiverName: String(payload.parentTraining?.caregiverName || "").trim(),
        trainingFocus: String(payload.parentTraining?.trainingFocus || "").trim()
      } : null,
      parentGoals,
      providerSignature: payload.providerSignature?.trim() || "",
      providerCredential: payload.providerCredential?.trim() || "",
      soapNote: payload.soapNote || "",
      finalized: false,
      noteStatus: "draft",
      lastSavedAt: "",
      finalizedAt: "",
      amendedAt: "",
      signatureDate: "",
      amendments: [],
      agency: normalizeAgency(client?.agency),
      createdAt: new Date().toISOString()
    }
  };
}

function historicalImportServiceType(dataType) {
  return dataType === "caregiver_training" ? "parent-training" : "97153";
}

function findHistoricalImportDuplicateEntry(session, row) {
  const dataType = normalizeHistoricalImportDataType(row?.dataType);
  const measurementType = String(row?.measurementType || "");
  if (dataType === "skill") {
    const program = (session.programs || []).find((item) => item.programId === row.programId);
    const target = program?.targets?.find((item) => item.targetId === row.targetId);
    if (target && String(target.historicalImportMeasurementType || "") === measurementType) {
      return { kind: "skill", target, program };
    }
    return null;
  }
  if (dataType === "behavior") {
    const behavior = (session.behaviors || []).find((item) => (
      item.behaviorId === row.behaviorId
      && String(item.historicalImportMeasurementType || "") === measurementType
    ));
    return behavior ? { kind: "behavior", behavior } : null;
  }
  const goal = (session.parentGoals || []).find((item) => (
    String(item.goalName || "").trim().toLowerCase() === String(row.goalName || "").trim().toLowerCase()
    && String(item.targetName || "").trim().toLowerCase() === String(row.targetName || "").trim().toLowerCase()
    && String(item.historicalImportMeasurementType || "fidelity") === measurementType
  ));
  return goal ? { kind: "caregiver_training", goal } : null;
}

function cloneImportEntrySnapshot(entry, kind, programId = "") {
  if (!entry) return null;
  return {
    kind,
    programId,
    entry: structuredClone(entry)
  };
}

function restoreHistoricalImportEntry(session, snapshot, batchId, client) {
  if (!session || !snapshot?.entry) return;
  if (snapshot.kind === "skill") {
    const program = (session.programs || []).find((item) => item.programId === snapshot.programId);
    const index = (program?.targets || []).findIndex((item) => item.targetId === snapshot.entry.targetId);
    if (program && index >= 0) program.targets[index] = structuredClone(snapshot.entry);
    return;
  }
  if (snapshot.kind === "behavior") {
    const index = (session.behaviors || []).findIndex((item) => item.behaviorId === snapshot.entry.behaviorId);
    if (index >= 0) session.behaviors[index] = structuredClone(snapshot.entry);
    return;
  }
  const key = parentObservationKey(session, snapshot.entry);
  const goals = session.parentGoals || [];
  let matches = goals.filter(goal => parentObservationKey(session, goal) === key);
  const restored = structuredClone(snapshot.entry);
  if (!matches.length) {
    // Old correction batches predate observationId. Their undo snapshot and the
    // current row must agree on session, batch, goal, target and measurement.
    matches = goals.filter(goal => goal.observationId === undefined && goal.historicalImportBatchId === batchId
      && goal.goalName === restored.goalName && goal.targetName === restored.targetName
      && (goal.historicalImportMeasurementType || "fidelity") === (restored.historicalImportMeasurementType || "fidelity"));
    if (matches.length === 1) {
      const current = matches[0];
      const currentKey = parentObservationKey(session, current);
      const references = [
        ...Object.values(graphPhaseStoreSource(client.profile)).flat(),
        ...Object.values(client.profile?.funderReport?.clinicalSnapshot?.phases || {}).flatMap(config => config.phaseMarkers || [])
      ].map(record => record?.baselineObservationKey);
      if (references.includes(currentKey)) {
        if (references.includes(key)) throw Object.assign(new Error("Two saved decisions reference different import revisions. Review them before rolling back."), { status: 409 });
        restored.observationId = current.historicalImportRowId || current.id || "";
      }
    }
  }
  if (matches.length !== 1 || matches[0].historicalImportBatchId !== batchId) {
    throw Object.assign(new Error("The corrected caregiver observation has changed. Review its import history before rolling back."), { status: 409 });
  }
  goals[goals.indexOf(matches[0])] = restored;
}

function applyHistoricalImportRowToSession(session, row, metadata) {
  if (row.dataType === "skill") {
    let program = (session.programs || []).find((item) => item.programId === row.programId);
    if (!program) {
      program = { programId: row.programId, targets: [] };
      session.programs.push(program);
    }
    const target = {
      targetId: row.targetId,
      trials: row.trials,
      correct: null,
      incorrect: null,
      promptLevel: "historical import",
      phase: row.phase === "baseline" ? "baseline" : "intervention",
      independence: row.value,
      historicalImportMeasurementType: metadata.measurementType,
      historicalImportRowId: metadata.rowId,
      historicalImportBatchId: metadata.batchId
    };
    program.targets.push(target);
    return;
  }
  if (row.dataType === "behavior") {
    session.behaviors.push({
      behaviorId: row.behaviorId,
      frequency: Number(row.frequency || row.value || 0),
      ...(row.inferredMeasurementHeader && { historicalImportMeasurementHeader: row.inferredMeasurementHeader }),
      duration: "",
      intensity: "",
      phase: row.phase,
      ...(row.phase && { phaseDocumented: true }),
      historicalImportMeasurementType: metadata.measurementType,
      historicalImportRowId: metadata.rowId,
      historicalImportBatchId: metadata.batchId
    });
    return;
  }
  session.parentGoals.push({
    goalName: row.goalName,
    targetName: row.targetName,
    opportunities: Number(row.opportunities || row.denominator || 0),
    independent: Number(row.independent || 0),
    prompted: Number(row.prompted || 0),
    promptLevel: "historical import",
    fidelity: Number(row.value || 0),
    historicalImportMeasurementType: metadata.measurementType,
    historicalImportRowId: metadata.rowId,
    historicalImportBatchId: metadata.batchId
  });
}

function updateHistoricalImportEntry(existing, row, metadata) {
  if (!existing) return;
  if (existing.kind === "skill") {
    Object.assign(existing.target, {
      trials: row.trials,
      correct: null,
      incorrect: null,
      phase: row.phase === "baseline" ? "baseline" : "intervention",
      independence: row.value,
      historicalImportMeasurementType: metadata.measurementType,
      historicalImportRowId: metadata.rowId,
      historicalImportBatchId: metadata.batchId
    });
    return;
  }
  if (existing.kind === "behavior") {
    Object.assign(existing.behavior, {
      historicalImportMeasurementHeader: row.inferredMeasurementHeader || "",
      frequency: Number(row.frequency || row.value || 0),
      ...(row.phase ? { phase: row.phase, phaseDocumented: true } : {}),
      historicalImportMeasurementType: metadata.measurementType,
      historicalImportRowId: metadata.rowId,
      historicalImportBatchId: metadata.batchId
    });
    return;
  }
  Object.assign(existing.goal, {
    // Import row IDs track revisions. Keep the observation identity used by an
    // existing phase decision, including the legacy session/name-only key.
    observationId: existing.goal.observationId ?? (existing.goal.historicalImportRowId || existing.goal.id || ""),
    opportunities: Number(row.opportunities || row.denominator || 0),
    independent: Number(row.independent || 0),
    prompted: Number(row.prompted || 0),
    fidelity: Number(row.value || 0),
    historicalImportMeasurementType: metadata.measurementType,
    historicalImportRowId: metadata.rowId,
    historicalImportBatchId: metadata.batchId
  });
}

const measurementCorrectionAction = "historical-measurement-corrected";

function measurementReviews(db, clientId, behaviorId) {
  const groups = new Map();
  for (const batch of db.historicalImportBatches || []) {
    if (batch.clientId !== clientId || batch.dataType !== "behavior" || batch.selectedReferenceId !== behaviorId
        || batch.status !== "committed" || batch.measurementType !== "percentage" || !batch.id) continue;
    groups.set(batch.id, groups.has(batch.id) ? null : { batch, records: [] });
  }
  const seen = new Set(), duplicates = new Set();
  for (const session of db.sessions || []) {
    if (session.clientId !== clientId) continue;
    for (const entry of session.behaviors || []) {
      const rowId = entry.historicalImportRowId;
      if (!rowId || typeof rowId !== "string") continue;
      if (seen.has(rowId)) duplicates.add(rowId);
      seen.add(rowId);
      const group = groups.get(entry.historicalImportBatchId);
      if (!group || entry.behaviorId !== behaviorId || entry.historicalImportMeasurementType !== "percentage"
          || session.source !== "historical_import" || session.historicalImport?.batchId !== group.batch.id
          || !session.id || !validReportDate(session.date) || !Number.isSafeInteger(entry.frequency) || entry.frequency < 0
          || (group.batch.createdSessionIds && !group.batch.createdSessionIds.includes(session.id))) continue;
      // The importer's frequency column alone is not evidence of a count.
      if (["measurementType", "dataCollectionType", "percentage", "count", "occurrences", "value", "duration", "rate", "intensity"]
        .some(key => entry[key] != null && entry[key] !== "")) continue;
      const header = entry.historicalImportMeasurementHeader;
      if (header && normalizeHistoricalMeasurementType(header, "behavior") !== "frequency") continue;
      group.records.push({ sessionId: session.id, date: session.date, entry });
    }
  }
  const reviews = [];
  for (const group of groups.values()) {
    if (!group) continue;
    const { batch } = group;
    const records = group.records.filter(r => !duplicates.has(r.entry.historicalImportRowId))
      .sort((a, b) => a.date.localeCompare(b.date) || a.entry.historicalImportRowId.localeCompare(b.entry.historicalImportRowId));
    if (!records.length) continue;
    const revision = crypto.createHash("sha256").update(JSON.stringify([batch.id, batch.importedAt, records])).digest("hex");
    reviews.push({ records, review: { batchId: batch.id, importedAt: batch.importedAt, revision,
      rows: records.map(({ date, entry }) => ({ date, rowId: entry.historicalImportRowId, value: entry.frequency,
        header: entry.historicalImportMeasurementHeader || "" })) } });
  }
  return reviews;
}

function createHistoricalImportSession({ client, actor, row, batchId, importedAt }) {
  return {
    id: crypto.randomUUID(),
    clientId: client.id,
    date: row.date,
    therapist: actor.name || actor.username || "Historical import",
    startTime: "00:00",
    endTime: "00:00",
    setting: row.setting || "Historical import",
    caregiverPresent: false,
    affect: "neutral",
    transitions: "typical",
    programs: [],
    behaviors: [],
    barriers: "none",
    barrierText: "",
    caregiverTraining: row.dataType === "caregiver_training",
    notes: row.notes || "Historical data import",
    serviceType: historicalImportServiceType(row.dataType),
    parentTraining: row.dataType === "caregiver_training"
      ? {
          caregiverName: "Historical import",
          trainingFocus: "Pre-app caregiver training data"
        }
      : null,
    parentGoals: [],
    providerSignature: actor.name || actor.username || "Historical import",
    providerCredential: String(actor.role || "").toUpperCase(),
    soapNote: "",
    finalized: false,
    noteStatus: "draft",
    lastSavedAt: "",
    finalizedAt: "",
    amendedAt: "",
    signatureDate: "",
    amendments: [],
    agency: normalizeAgency(client.agency),
    source: "historical_import",
    historicalImport: {
      source: "historical_import",
      batchId,
      importedAt,
      importedBy: actor.id,
      importedByName: actor.name || actor.username || "",
      dataType: row.dataType
    },
    createdAt: importedAt,
    updatedAt: importedAt
  };
}

function selectedHistoricalImportReference(client, dataType, selection = {}) {
  if (!client) return null;
  const selectedId = String(selection?.id || selection?.targetId || "").trim();
  if (dataType === "behavior") {
    const behavior = (client.behaviors || []).find((item) => item.id === selectedId);
    return behavior ? { id: behavior.id, behaviorId: behavior.id, behaviorName: behavior.name, label: behavior.name } : null;
  }
  if (dataType === "caregiver_training") {
    return (client.profile?.parentTrainingGoals || [])
      .map((goal) => ({
        id: `${goal.goalName}::${goal.targetName}`,
        goal: goal.goalName,
        target: goal.targetName,
        goalName: goal.goalName,
        targetName: goal.targetName,
        label: `${goal.goalName} - ${goal.targetName}`
      }))
      .find((goal) => goal.id === selectedId) || null;
  }
  const resolved = resolveSkillReference({ ...selection, targetId: selection.targetId || selectedId }, client);
  return resolved ? { ...resolved, id: resolved.targetId, label: `${resolved.programName} - ${resolved.targetName} (${resolved.domain})` } : null;
}

async function serveStatic(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const requested = url.pathname === "/" ? "/index.html" : url.pathname;
  const safePath = normalize(requested).replace(/^(\.\.[/\\])+/, "");
  const filePath = join(publicDir, safePath);

  if (!filePath.startsWith(publicDir)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  try {
    const body = await readFile(filePath);
    applySecurityHeaders(res);
    if (extname(filePath) === ".html") applyNoStoreHeaders(res);
    res.writeHead(200, { "content-type": contentTypes[extname(filePath)] || "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end("Not found");
  }
}

async function serveUpload(req, res, db, user) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const requested = decodeURIComponent(url.pathname.replace(/^\/uploads\/?/, ""));
  const safePath = normalize(requested).replace(/^(\.\.[/\\])+/, "");
  const clientId = safePath.split(/[\\/]/)[0];
  const client = (db.clients || []).find((item) => item.id === clientId);

  if (!client || !canAccessClient(user, client, db)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  const document = (client.profile?.documents || []).find((item) => (
    item?.relativePath === safePath
    || item?.s3Key === safePath
    || String(item?.url || "").replace(/^\/uploads\/?/, "") === safePath
  )) || null;
  const documentStorage = document?.storage || (document?.s3Key ? "s3" : "local");
  const s3Key = document?.s3Key || safePath;
  const localRelativePath = document?.relativePath || safePath;

  if ((documentStorage === "s3" || (!document && documentStore === "s3"))) {
    if (!s3Key || s3Key.startsWith("..")) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    try {
      const { getS3Object } = await import("./lib/s3-storage.mjs");
      const object = await getS3Object(s3Config(), s3Key);
      applySecurityHeaders(res);
      applyNoStoreHeaders(res);
      res.writeHead(200, {
        "content-type": object.ContentType || contentTypes[extname(s3Key)] || "application/octet-stream"
      });
      for await (const chunk of object.Body) res.write(chunk);
      res.end();
    } catch {
      res.writeHead(404);
      res.end("Not found");
    }
    return;
  }

  const filePath = join(root, localRelativePath.startsWith("uploads") ? localRelativePath : join("uploads", localRelativePath));

  if (!filePath.startsWith(uploadsDir)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  try {
    const body = await readFile(filePath);
    applySecurityHeaders(res);
    applyNoStoreHeaders(res);
    res.writeHead(200, { "content-type": contentTypes[extname(filePath)] || "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end("Not found");
  }
}

function ensureAgencyScoping(db) {
  let changed = false;
  db.users = Array.isArray(db.users) ? db.users : [];
  db.clients = Array.isArray(db.clients) ? db.clients : [];
  db.sessions = Array.isArray(db.sessions) ? db.sessions : [];
  if (ensureSchedulingState(db)) changed = true;
  db.auditLog = Array.isArray(db.auditLog) ? db.auditLog : [];
  if (!Array.isArray(db.historicalImportBatches)) {
    db.historicalImportBatches = [];
    changed = true;
  }

  db.users.forEach((user) => {
    const normalizedAgency = normalizeAgency(user.agency);
    if (user.agency !== normalizedAgency) {
      user.agency = normalizedAgency;
      changed = true;
    }
    if (typeof user.isMasterAdmin !== "boolean") {
      user.isMasterAdmin = false;
      changed = true;
    }
  });

  if (!db.users.some((user) => isMasterAdmin(user))) {
    const fallbackMaster = db.users.find((user) => user.role === "admin" && user.active !== false)
      || db.users.find((user) => user.role === "admin");
    if (fallbackMaster) {
      fallbackMaster.isMasterAdmin = true;
      changed = true;
    }
  }

  db.clients.forEach((client) => {
    const normalizedAgency = normalizeAgency(client.agency);
    if (client.agency !== normalizedAgency) {
      client.agency = normalizedAgency;
      changed = true;
    }
  });

  db.sessions.forEach((session) => {
    const client = db.clients.find((item) => item.id === session.clientId);
    const normalizedAgency = normalizeAgency(session.agency || client?.agency);
    if (session.agency !== normalizedAgency) {
      session.agency = normalizedAgency;
      changed = true;
    }
  });

  db.auditLog.forEach((entry) => {
    const client = db.clients.find((item) => item.id === entry.clientId);
    const normalizedAgency = normalizeAgency(entry.agency || client?.agency);
    if (entry.agency !== normalizedAgency) {
      entry.agency = normalizedAgency;
      changed = true;
    }
  });

  db.historicalImportBatches.forEach((batch) => {
    const client = db.clients.find((item) => item.id === batch.clientId);
    const normalizedAgency = normalizeAgency(batch.agency || client?.agency);
    if (batch.agency !== normalizedAgency) {
      batch.agency = normalizedAgency;
      changed = true;
    }
  });

  return changed;
}

function ensureClientUserAssignments(db) {
  if (!Array.isArray(db.clientUserAssignments)) {
    db.clientUserAssignments = [];
    return true;
  }
  const seen = new Set();
  const normalized = db.clientUserAssignments.filter((assignment) => {
    const clientId = String(assignment?.clientId || "");
    const userId = String(assignment?.userId || "");
    const key = `${clientId}\u0000${userId}`;
    if (!clientId || !userId || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (normalized.length === db.clientUserAssignments.length) return false;
  db.clientUserAssignments = normalized;
  return true;
}

function ensureAppointmentsState(db) {
  let changed = false;
  if (!Array.isArray(db.appointments)) {
    db.appointments = [];
    changed = true;
  }
  db.appointments.forEach((appointment) => {
    const client = (db.clients || []).find((item) => item.id === appointment.clientId);
    const fallbackAgency = normalizeAgency(client?.agency);
    const normalizedAgency = normalizeAgency(appointment.agency, fallbackAgency);
    if (appointment.agency !== normalizedAgency) {
      appointment.agency = normalizedAgency;
      changed = true;
    }
  });
  return changed;
}

function ensureSchedulingState(db) {
  let changed = ensureAppointmentsState(db);
  if (!Array.isArray(db.recurringAppointmentSeries)) {
    db.recurringAppointmentSeries = [];
    changed = true;
  }
  if (!Array.isArray(db.providerAvailabilityProfiles)) {
    db.providerAvailabilityProfiles = [];
    changed = true;
  }
  if (!Array.isArray(db.providerZoneProfiles)) {
    db.providerZoneProfiles = [];
    changed = true;
  }
  return changed;
}

export function resetRuntimeState() {
  sessions.clear();
  appointmentMutationQueue = Promise.resolve();
  sessionDraftCompletionLocks.clear();
}

function sanitizeSessionDraftPayload(value = {}) {
  const fields = value?.fields && typeof value.fields === "object" ? value.fields : {};
  const textFields = ["date","therapist","setting","startTime","endTime","caregiverPresent","caregiverTraining","affect","transitions","barriers","barrierText","notes","providerSignature","providerCredential"];
  const sanitizeRow = row => Object.fromEntries(Object.entries(row && typeof row === "object" ? row : {}).flatMap(([key,item]) => {
    if (key === "responseHistory") return [[key, Array.isArray(item) ? item.filter(entry => ["correct","incorrect"].includes(entry)).slice(-1000) : []]];
    if (["string","number","boolean"].includes(typeof item)) return [[key,item]];
    return [];
  }));
  return {
    fields:Object.fromEntries(textFields.map(key => [key, typeof fields[key] === "string" ? fields[key] : fields[key] == null ? "" : String(fields[key])])),
    programs:Array.isArray(value.programs) ? value.programs.map(sanitizeRow).slice(0,500) : [],
    behaviors:Array.isArray(value.behaviors) ? value.behaviors.map(sanitizeRow).slice(0,500) : []
  };
}

function sessionDraftRecord({ id=crypto.randomUUID(), clientId, ownerUserId, payload }) {
  const now = new Date().toISOString();
  const clean = sanitizeSessionDraftPayload(payload);
  return { id,clientId,ownerUserId,serviceType:"97153",clinicalDate:clean.fields.date,startTime:clean.fields.startTime,
    status:"in_progress",revision:1,payload:clean,createdAt:now,updatedAt:now,lastSavedAt:now,completedSessionId:"" };
}

async function listDurableSessionDrafts(ownerUserId, clientId="") {
  if (dataStore === "postgres") {
    const { Pool } = await import("pg");
    return listPostgresSessionDrafts(postgresConfig(Pool),ownerUserId,clientId);
  }
  return (await readJsonSessionDrafts(sessionDraftDbPath)).filter(draft => draft.ownerUserId === ownerUserId && draft.status === "in_progress" && (!clientId || draft.clientId === clientId));
}

async function getDurableSessionDraft(id) {
  if (dataStore === "postgres") {
    const { Pool } = await import("pg");
    return getPostgresSessionDraft(postgresConfig(Pool),id);
  }
  return (await readJsonSessionDrafts(sessionDraftDbPath)).find(draft => draft.id === id) || null;
}

async function createDurableSessionDraft(draft) {
  if (dataStore === "postgres") {
    const { Pool } = await import("pg");
    return createPostgresSessionDraft(postgresConfig(Pool),draft);
  }
  return mutateJsonSessionDrafts(sessionDraftDbPath, store => {
    const existing = store.drafts.find(item => item.ownerUserId === draft.ownerUserId && item.clientId === draft.clientId && item.status === "in_progress");
    if (existing) return {...structuredClone(existing),resumable:true};
    store.drafts.push(draft); return structuredClone(draft);
  });
}

async function updateDurableSessionDraft(id, ownerUserId, expectedRevision, payload) {
  const now = new Date().toISOString();
  const clean = sanitizeSessionDraftPayload(payload);
  if (dataStore === "postgres") {
    const { Pool } = await import("pg");
    return updatePostgresSessionDraft(postgresConfig(Pool),id,ownerUserId,expectedRevision,{payload:clean,clinicalDate:clean.fields.date,startTime:clean.fields.startTime,updatedAt:now});
  }
  return mutateJsonSessionDrafts(sessionDraftDbPath, store => {
    const draft = store.drafts.find(item => item.id === id);
    if (!draft) return { draft:null };
    if (draft.ownerUserId !== ownerUserId || draft.status !== "in_progress" || draft.revision !== expectedRevision) return { draft:structuredClone(draft),conflict:true };
    Object.assign(draft,{payload:clean,clinicalDate:clean.fields.date,startTime:clean.fields.startTime,revision:draft.revision+1,updatedAt:now,lastSavedAt:now});
    return { draft:structuredClone(draft) };
  });
}

function enqueueSessionDraftCompletion(id, task) {
  const previous = sessionDraftCompletionLocks.get(id) || Promise.resolve();
  const run = previous.then(task,task);
  const queued = run.catch(()=>{});
  sessionDraftCompletionLocks.set(id,queued);
  return run.finally(() => { if (sessionDraftCompletionLocks.get(id) === queued) sessionDraftCompletionLocks.delete(id); });
}

export function createAppServer() {
  return createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (req.method === "POST" && url.pathname === "/api/auth/login") {
      const db = await readDbWithUsers();
      const payload = await readBody(req);
      const username = String(payload.username || "").trim().toLowerCase();
      const user = (db.users || []).find((item) => (
        item.active !== false
        && (item.username === username || normalizeEmail(item.email) === username)
      ));
      if (!user || !verifyPassword(String(payload.password || ""), user.passwordHash)) {
        logAudit(db, req, user, "failed-login", {
          details: { usernameAttempt: username }
        });
        await writeDb(db);
        authFailure(res, 401, "AUTH_INVALID", "Invalid username or password.");
        return;
      }
      const token = crypto.randomUUID();
      if (requiresMfa(user)) {
        const verificationEmail = userVerificationEmail(user);
        if (!verificationEmail) {
          const session = createSessionRecord(user.id, "pending-email-setup");
          sessions.set(token, session);
          sendAuthCookie(res, token);
          sendJson(res, 200, {
            verificationRequired: true,
            setupRequired: true,
            deliveryMethod: "email",
            user: publicUser(user),
            message: "Enter the email address you want to use for sign-in verification."
          });
          return;
        }
        try {
          const session = createSessionRecord(user.id, "pending-mfa-verify");
          const verification = await startVerificationChallenge(session, user);
          sessions.set(token, session);
          sendAuthCookie(res, token);
          logAudit(db, req, user, "verification-code-issued", {
            details: { deliveryMethod: "email" }
          });
          await writeDb(db);
          sendJson(res, 200, verification);
          return;
        } catch (error) {
          if (error?.message?.includes("No verification email") || error?.code === "VERIFICATION_DELIVERY_FAILED") {
            console.error("Verification email delivery failed", {
              code: error?.code || "UNKNOWN",
              message: error?.message || "",
              userId: user.id,
              destinationMask: maskEmail(userVerificationEmail(user))
            });
            logAudit(db, req, user, "verification-delivery-failed", {
              details: {
                deliveryMethod: "email",
                reason: error?.code || "UNKNOWN",
                destinationMask: maskEmail(userVerificationEmail(user))
              }
            });
            await writeDb(db);
            authFailure(res, 503, "VERIFICATION_UNAVAILABLE", error.message);
            return;
          }
          authServiceUnavailable(res);
          return;
        }
      }
      sessions.set(token, createSessionRecord(user.id, "authenticated", {
        mfaVerifiedAt: new Date().toISOString()
      }));
      sendAuthCookie(res, token);
      user.lastLoginAt = new Date().toISOString();
      logAudit(db, req, user, "login", { details: { mfaEnabled: false } });
      await writeDb(db);
      sendJson(res, 200, { user: publicUser(user) });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/auth/logout") {
      const db = await readDbWithUsers();
      const token = sessionToken(req);
      const payload = await readBody(req).catch(() => ({}));
      const session = token ? sessions.get(token) : null;
      const user = session ? (db.users || []).find((item) => item.id === session.userId) : null;
      if (session && user) {
        logAudit(db, req, user, payload.reason === "timeout" ? "session-timeout" : "logout", {
          details: { stage: session.stage || "authenticated" }
        });
        await writeDb(db);
      }
      if (token) sessions.delete(token);
      clearAuthCookie(res);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/auth/verify/setup-email") {
      const db = await readDbWithUsers();
      const state = sessionStatus(req, db, { requireAuthenticatedMfa: false });
      if (state.status !== "ok" || state.session.stage !== "pending-email-setup") {
        authFailure(res, 401, "VERIFICATION_EMAIL_REQUIRED", "Sign in again to set a verification email.");
        return;
      }
      const payload = await readBody(req);
      const email = normalizeEmail(payload.email);
      if (!email || !looksLikeEmail(email)) {
        authFailure(res, 400, "VERIFICATION_EMAIL_INVALID", "Enter a valid verification email.");
        return;
      }
      const duplicateEmail = (db.users || []).some((existing) => existing.id !== state.user.id && normalizeEmail(existing.email) === email);
      if (duplicateEmail) {
        authFailure(res, 400, "VERIFICATION_EMAIL_TAKEN", "That verification email is already assigned to another user.");
        return;
      }
      state.user.email = email;
      try {
        const verification = await startVerificationChallenge(state.session, state.user);
        logAudit(db, req, state.user, "verification-email-set", {
          details: { deliveryMethod: "email" }
        });
        logAudit(db, req, state.user, "verification-code-issued", {
          details: { deliveryMethod: "email" }
        });
        await writeDb(db);
        sendJson(res, 200, verification);
      } catch (error) {
        if (error?.message?.includes("No verification email") || error?.code === "VERIFICATION_DELIVERY_FAILED") {
          console.error("Verification email delivery failed", {
            code: error?.code || "UNKNOWN",
            message: error?.message || "",
            userId: state.user.id,
            destinationMask: maskEmail(userVerificationEmail(state.user))
          });
          logAudit(db, req, state.user, "verification-delivery-failed", {
            details: {
              deliveryMethod: "email",
              reason: error?.code || "UNKNOWN",
              destinationMask: maskEmail(userVerificationEmail(state.user))
            }
          });
          await writeDb(db);
          authFailure(res, 503, "VERIFICATION_UNAVAILABLE", error.message);
          return;
        }
        authServiceUnavailable(res);
      }
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/auth/drafts") {
      const db = await readDbWithUsers();
      const state = sessionStatus(req, db);
      if (state.status !== "ok") {
        requireAuth(req, res, db, state);
        return;
      }
      const payload = await readBody(req);
      preservedDrafts.set(state.user.id, sanitizeRecoverableDrafts(payload));
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/auth/drafts") {
      const db = await readDbWithUsers();
      const state = sessionStatus(req, db);
      if (state.status !== "ok") {
        requireAuth(req, res, db, state);
        return;
      }
      const drafts = preservedDrafts.get(state.user.id) || { intake: {}, session: {}, preservedAt: "" };
      preservedDrafts.delete(state.user.id);
      sendJson(res, 200, drafts);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/auth/mfa/setup/verify") {
      authFailure(res, 410, "VERIFICATION_METHOD_CHANGED", "Authenticator setup is no longer used. Sign in again to receive an email verification code.");
      return;
    }

    if (req.method === "POST" && (url.pathname === "/api/auth/mfa/verify" || url.pathname === "/api/auth/verify")) {
      const db = await readDbWithUsers();
      const state = sessionStatus(req, db, { requireAuthenticatedMfa: false });
      if (state.status !== "ok" || state.session.stage !== "pending-mfa-verify") {
        authFailure(res, 401, "VERIFICATION_REQUIRED", "Sign in again to complete verification.");
        return;
      }
      const payload = await readBody(req);
      if (Date.now() > Number(state.session.verificationCodeExpiresAt || 0)) {
        logAudit(db, req, state.user, "verification-code-expired", {
          details: { deliveryMethod: "email" }
        });
        await writeDb(db);
        authFailure(res, 401, "VERIFICATION_CODE_EXPIRED", "That verification code has expired. Request a new one.");
        return;
      }
      if (Number(state.session.verificationAttemptCount || 0) >= VERIFICATION_ATTEMPT_LIMIT) {
        logAudit(db, req, state.user, "verification-code-rate-limited", {
          details: { deliveryMethod: "email" }
        });
        await writeDb(db);
        authFailure(res, 429, "VERIFICATION_RATE_LIMITED", "Too many incorrect verification attempts. Sign in again to request a new code.");
        return;
      }
      const code = String(payload.code || "").trim();
      const valid = code && verifyPassword(code, state.session.verificationCodeHash || "");
      if (!valid) {
        state.session.verificationAttemptCount = Number(state.session.verificationAttemptCount || 0) + 1;
        logAudit(db, req, state.user, "verification-challenge-failed", {
          details: { deliveryMethod: "email", attempts: state.session.verificationAttemptCount }
        });
        await writeDb(db);
        authFailure(res, 401, "VERIFICATION_CODE_INVALID", "That verification code is not valid.");
        return;
      }
      state.user.lastLoginAt = new Date().toISOString();
      const nextToken = crypto.randomUUID();
      sessions.delete(state.token);
      sessions.set(nextToken, createSessionRecord(state.user.id, "authenticated", {
        verifiedAt: new Date().toISOString()
      }));
      sendAuthCookie(res, nextToken);
      logAudit(db, req, state.user, "login", {
        details: { verificationMethod: "email" }
      });
      await writeDb(db);
      sendJson(res, 200, { user: publicUser(state.user) });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/auth/verify/resend") {
      const db = await readDbWithUsers();
      const state = sessionStatus(req, db, { requireAuthenticatedMfa: false });
      if (state.status !== "ok" || state.session.stage !== "pending-mfa-verify") {
        authFailure(res, 401, "VERIFICATION_REQUIRED", "Sign in again to request a new verification code.");
        return;
      }
      try {
        const payload = await startVerificationChallenge(state.session, state.user, { isResend: true });
        logAudit(db, req, state.user, "verification-code-resent", {
          details: { deliveryMethod: "email", resendCount: state.session.verificationResendCount }
        });
        await writeDb(db);
        sendJson(res, 200, payload);
      } catch (error) {
        if (error.code === "VERIFICATION_RESEND_LIMIT") {
          authFailure(res, 429, "VERIFICATION_RESEND_LIMIT", error.message);
          return;
        }
        if (error?.message?.includes("No verification email") || error?.code === "VERIFICATION_DELIVERY_FAILED") {
          console.error("Verification email delivery failed", {
            code: error?.code || "UNKNOWN",
            message: error?.message || "",
            userId: state.user.id,
            destinationMask: maskEmail(userVerificationEmail(state.user))
          });
          logAudit(db, req, state.user, "verification-delivery-failed", {
            details: {
              deliveryMethod: "email",
              reason: error?.code || "UNKNOWN",
              destinationMask: maskEmail(userVerificationEmail(state.user))
            }
          });
          await writeDb(db);
          authFailure(res, 503, "VERIFICATION_UNAVAILABLE", error.message);
          return;
        }
        authServiceUnavailable(res);
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/auth/me") {
      const db = await readDbWithUsers();
      const state = sessionStatus(req, db);
      if (state.status === "expired") {
        logAudit(db, req, state.user, "session-timeout", {
          details: { reason: state.reason }
        });
        await writeDb(db);
        authFailure(res, 401, state.reason === "inactive" ? "SESSION_TIMEOUT" : "SESSION_EXPIRED", "Session expired. Please sign in again.");
        return;
      }
      if (state.status === "mfa-setup-required") {
        authFailure(res, 401, "VERIFICATION_EMAIL_REQUIRED", "A verification email is required before accessing clinical data.", {
          verificationRequired: true,
          setupRequired: true,
          deliveryMethod: "email",
          user: publicUser(state.user)
        });
        return;
      }
      if (state.status === "mfa-required") {
        authFailure(res, 401, "VERIFICATION_REQUIRED", "Email verification is required before accessing clinical data.", {
          mfaRequired: true,
          setupRequired: false,
          verificationRequired: true,
          deliveryMethod: "email",
          destinationMask: state.session.verificationEmailMasked || maskEmail(userVerificationEmail(state.user)),
          expiresInSeconds: Math.max(0, Math.ceil((Number(state.session.verificationCodeExpiresAt || 0) - Date.now()) / 1000)),
          user: publicUser(state.user)
        });
        return;
      }
      if (state.status !== "ok") {
        authFailure(res, 401, "AUTH_REQUIRED", "Not signed in.");
        return;
      }
      sendJson(res, 200, { user: publicUser(state.user) });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/auth/ping") {
      const db = await readDbWithUsers();
      const state = sessionStatus(req, db);
      if (state.status !== "ok") {
        requireAuth(req, res, db, state);
        return;
      }
      sendJson(res, 200, {
        ok: true,
        inactivityTimeoutSeconds: SESSION_INACTIVITY_TIMEOUT_SECONDS,
        absoluteTimeoutSeconds: SESSION_ABSOLUTE_TIMEOUT_SECONDS
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/data") {
      const db = await readDbWithUsers();
      const state = sessionStatus(req, db);
      if (state.status !== "ok") {
        requireAuth(req, res, db, state);
        return;
      }
      const user = state.user;
      logAudit(db, req, user, "clinical-data-accessed", {
        details: { clientsVisible: visibleClients(db, user).length }
      });
      await writeDb(db);
      const includeSessions = ["1", "true", "visible"].includes(String(url.searchParams.get("includeSessions") || "").toLowerCase());
      sendJson(res, 200, includeSessions ? redactDb(db, user) : bootstrapDb(db, user));
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/scheduling/provider-matches") {
      const db = await readSchedulingDb();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const payload = await readBody(req);
      const normalized = providerMatchingRequest(payload, db);
      if (normalized.errors.length) {
        sendJson(res, 400, { errors: normalized.errors });
        return;
      }
      const serviceZone = String(normalized.serviceLocation.zone || "").trim();
      const matches = evaluateProviderMatches({
        users: db.users || [],
        appointments: db.appointments || [],
        providerAvailabilityProfiles: db.providerAvailabilityProfiles || [],
        providerZoneProfiles: db.providerZoneProfiles || [],
        clientUserAssignments: db.clientUserAssignments || [],
        clientId: normalized.request.clientId,
        serviceCode: normalized.request.cptCode,
        serviceZone,
        scheduledStartAt: normalized.scheduledStartAt,
        scheduledEndAt: normalized.scheduledEndAt,
        timeZone: normalized.request.timezone
      });
      sendJson(res, 200, {
        request: normalized.request,
        context: {
          serviceLocation: {
            id: normalized.serviceLocation.id,
            label: normalized.serviceLocation.name || normalized.serviceLocation.label || "Service location",
            zone: serviceZone,
            hasCurrentOperationalZone: matches.serviceZoneCurrent
          },
          scheduledStartAt: normalized.scheduledStartAt,
          scheduledEndAt: normalized.scheduledEndAt
        },
        permissions: {
          canManageClientAssignments: true,
          canCreateAppointments: true
        },
        groups: matches.groups
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/scheduling/capacity") {
      const db = await readDb();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const startDate = String(url.searchParams.get("start") || "").trim();
      const endDate = String(url.searchParams.get("end") || "").trim();
      const errors = validateSchedulingCapacityRange(startDate, endDate);
      if (errors.length) {
        sendJson(res, 400, { errors });
        return;
      }
      sendJson(res, 200, calculateSchedulingCapacity({
        users: db.users || [],
        clients: db.clients || [],
        appointments: db.appointments || [],
        providerAvailabilityProfiles: db.providerAvailabilityProfiles || [],
        providerZoneProfiles: db.providerZoneProfiles || [],
        clientUserAssignments: db.clientUserAssignments || [],
        startDate,
        endDate
      }));
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/provider-availability") {
      const db = await readSchedulingDb();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      sendJson(res, 200, {
        providers: eligibleAvailabilityProviders(db),
        profiles: (db.providerAvailabilityProfiles || []).map(providerAvailabilityResponse)
      });
      return;
    }

    const providerAvailabilityMatch = url.pathname.match(/^\/api\/provider-availability\/([^/]+)$/);
    if (req.method === "GET" && providerAvailabilityMatch) {
      const db = await readSchedulingDb();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const provider = availabilityProvider(db, decodeURIComponent(providerAvailabilityMatch[1]));
      if (!provider) {
        sendJson(res, 404, { errors: ["Eligible provider not found."] });
        return;
      }
      const profile = (db.providerAvailabilityProfiles || []).find((item) => item.providerUserId === provider.id) || null;
      sendJson(res, 200, { provider: availabilityProviderSummary(provider), profile: profile ? providerAvailabilityResponse(profile) : null });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/provider-availability") {
      const authDb = await readSchedulingDb();
      if (!requireRole(req, res, authDb, ["admin", "bcba"])) return;
      const payload = await readBody(req);
      let result;
      try {
        await mutateSchedulingDb((db) => {
          ensureSchedulingState(db);
          db.auditLog = Array.isArray(db.auditLog) ? db.auditLog : [];
          const state = sessionStatus(req, db);
          if (state.status !== "ok") throw new ProviderAvailabilityRequestError(401, ["Authentication is required."]);
          if (!["admin", "bcba"].includes(state.user.role)) {
            throw new ProviderAvailabilityRequestError(403, ["Your role cannot perform this action."]);
          }
          const provider = availabilityProvider(db, payload.providerUserId);
          if (!provider) throw new ProviderAvailabilityRequestError(400, ["Select an active BCBA or RBT provider."]);
          if (db.providerAvailabilityProfiles.some((item) => item.providerUserId === provider.id)) {
            throw new ProviderAvailabilityRequestError(409, ["Availability already exists for this provider. Update the existing profile."]);
          }
          const sanitized = sanitizeProviderAvailabilityInput(payload);
          if (sanitized.errors.length) throw new ProviderAvailabilityRequestError(400, sanitized.errors);
          const now = new Date().toISOString();
          const profile = {
            id: crypto.randomUUID(),
            providerUserId: provider.id,
            ...sanitized.availability,
            active: true,
            version: 1,
            createdAt: now,
            createdByUserId: state.user.id,
            updatedAt: now,
            updatedByUserId: state.user.id
          };
          db.providerAvailabilityProfiles.push(profile);
          logAudit(db, req, state.user, "provider-availability-created", {
            details: providerAvailabilityAuditDetails(profile)
          });
          result = providerAvailabilityResponse(profile);
          return db;
        });
      } catch (error) {
        if (error instanceof ProviderAvailabilityRequestError) {
          sendJson(res, error.status, { errors: error.errors, ...error.extra });
          return;
        }
        throw error;
      }
      sendJson(res, 201, result);
      return;
    }

    if (req.method === "PUT" && providerAvailabilityMatch) {
      const authDb = await readSchedulingDb();
      if (!requireRole(req, res, authDb, ["admin", "bcba"])) return;
      const payload = await readBody(req);
      let result;
      try {
        await mutateSchedulingDb((db) => {
          ensureSchedulingState(db);
          db.auditLog = Array.isArray(db.auditLog) ? db.auditLog : [];
          const state = sessionStatus(req, db);
          if (state.status !== "ok") throw new ProviderAvailabilityRequestError(401, ["Authentication is required."]);
          if (!["admin", "bcba"].includes(state.user.role)) {
            throw new ProviderAvailabilityRequestError(403, ["Your role cannot perform this action."]);
          }
          const provider = availabilityProvider(db, decodeURIComponent(providerAvailabilityMatch[1]));
          if (!provider) throw new ProviderAvailabilityRequestError(400, ["Select an active BCBA or RBT provider."]);
          const profile = db.providerAvailabilityProfiles.find((item) => item.providerUserId === provider.id);
          if (!profile) throw new ProviderAvailabilityRequestError(404, ["Provider availability not found."]);
          requireProviderAvailabilityVersion(profile, payload.expectedVersion);
          const sanitized = sanitizeProviderAvailabilityInput(payload);
          if (sanitized.errors.length) throw new ProviderAvailabilityRequestError(400, sanitized.errors);
          Object.assign(profile, sanitized.availability, {
            active: true,
            version: profile.version + 1,
            updatedAt: new Date().toISOString(),
            updatedByUserId: state.user.id
          });
          logAudit(db, req, state.user, "provider-availability-updated", {
            details: providerAvailabilityAuditDetails(profile)
          });
          result = providerAvailabilityResponse(profile);
          return db;
        });
      } catch (error) {
        if (error instanceof ProviderAvailabilityRequestError) {
          sendJson(res, error.status, { errors: error.errors, ...error.extra });
          return;
        }
        throw error;
      }
      sendJson(res, 200, result);
      return;
    }

    const providerAvailabilityDeactivateMatch = url.pathname.match(/^\/api\/provider-availability\/([^/]+)\/deactivate$/);
    if (req.method === "POST" && providerAvailabilityDeactivateMatch) {
      const authDb = await readSchedulingDb();
      if (!requireRole(req, res, authDb, ["admin", "bcba"])) return;
      const payload = await readBody(req);
      let result;
      try {
        await mutateSchedulingDb((db) => {
          ensureSchedulingState(db);
          db.auditLog = Array.isArray(db.auditLog) ? db.auditLog : [];
          const state = sessionStatus(req, db);
          if (state.status !== "ok") throw new ProviderAvailabilityRequestError(401, ["Authentication is required."]);
          if (!["admin", "bcba"].includes(state.user.role)) {
            throw new ProviderAvailabilityRequestError(403, ["Your role cannot perform this action."]);
          }
          const providerUserId = decodeURIComponent(providerAvailabilityDeactivateMatch[1]);
          const profile = db.providerAvailabilityProfiles.find((item) => item.providerUserId === providerUserId);
          if (!profile) throw new ProviderAvailabilityRequestError(404, ["Provider availability not found."]);
          requireProviderAvailabilityVersion(profile, payload.expectedVersion);
          if (!profile.active) throw new ProviderAvailabilityRequestError(400, ["Provider availability is already inactive."]);
          profile.active = false;
          profile.version += 1;
          profile.updatedAt = new Date().toISOString();
          profile.updatedByUserId = state.user.id;
          logAudit(db, req, state.user, "provider-availability-deactivated", {
            details: providerAvailabilityAuditDetails(profile)
          });
          result = providerAvailabilityResponse(profile);
          return db;
        });
      } catch (error) {
        if (error instanceof ProviderAvailabilityRequestError) {
          sendJson(res, error.status, { errors: error.errors, ...error.extra });
          return;
        }
        throw error;
      }
      sendJson(res, 200, result);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/provider-zones") {
      const db = await readSchedulingDb();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      sendJson(res, 200, {
        providers: eligibleAvailabilityProviders(db),
        zones: SERVICE_ZONE_VALUES,
        profiles: (db.providerZoneProfiles || []).map(providerZoneResponse)
      });
      return;
    }

    const providerZoneMatch = url.pathname.match(/^\/api\/provider-zones\/([^/]+)$/);
    if (req.method === "GET" && providerZoneMatch) {
      const db = await readSchedulingDb();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const provider = availabilityProvider(db, decodeURIComponent(providerZoneMatch[1]));
      if (!provider) return sendJson(res, 404, { errors: ["Eligible provider not found."] });
      const profile = db.providerZoneProfiles.find((item) => item.providerUserId === provider.id) || null;
      sendJson(res, 200, { provider: availabilityProviderSummary(provider), profile: profile ? providerZoneResponse(profile) : null });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/provider-zones") {
      const authDb = await readSchedulingDb();
      if (!requireRole(req, res, authDb, ["admin", "bcba"])) return;
      const payload = await readBody(req);
      let result;
      try {
        await mutateSchedulingDb((db) => {
          ensureSchedulingState(db);
          db.auditLog = Array.isArray(db.auditLog) ? db.auditLog : [];
          const state = sessionStatus(req, db);
          if (state.status !== "ok") throw new ProviderZoneRequestError(401, ["Authentication is required."]);
          if (!["admin", "bcba"].includes(state.user.role)) throw new ProviderZoneRequestError(403, ["Your role cannot perform this action."]);
          const provider = availabilityProvider(db, payload.providerUserId);
          if (!provider) throw new ProviderZoneRequestError(400, ["Select an active BCBA or RBT provider."]);
          if (db.providerZoneProfiles.some((item) => item.providerUserId === provider.id)) {
            throw new ProviderZoneRequestError(409, ["Zone preferences already exist for this provider. Update the existing profile."]);
          }
          const sanitized = sanitizeProviderZoneInput(payload);
          if (sanitized.errors.length) throw new ProviderZoneRequestError(400, sanitized.errors);
          const now = new Date().toISOString();
          const profile = {
            id: crypto.randomUUID(), providerUserId: provider.id, ...sanitized.profile,
            active: true, version: 1, createdAt: now, createdByUserId: state.user.id,
            updatedAt: now, updatedByUserId: state.user.id
          };
          db.providerZoneProfiles.push(profile);
          logAudit(db, req, state.user, "provider-zones-created", { details: providerZoneAuditDetails(profile) });
          result = providerZoneResponse(profile);
          return db;
        });
      } catch (error) {
        if (error instanceof ProviderZoneRequestError) return sendJson(res, error.status, { errors: error.errors, ...error.extra });
        throw error;
      }
      sendJson(res, 201, result);
      return;
    }

    if (req.method === "PUT" && providerZoneMatch) {
      const authDb = await readSchedulingDb();
      if (!requireRole(req, res, authDb, ["admin", "bcba"])) return;
      const payload = await readBody(req);
      let result;
      try {
        await mutateSchedulingDb((db) => {
          ensureSchedulingState(db);
          db.auditLog = Array.isArray(db.auditLog) ? db.auditLog : [];
          const state = sessionStatus(req, db);
          if (state.status !== "ok") throw new ProviderZoneRequestError(401, ["Authentication is required."]);
          if (!["admin", "bcba"].includes(state.user.role)) throw new ProviderZoneRequestError(403, ["Your role cannot perform this action."]);
          const provider = availabilityProvider(db, decodeURIComponent(providerZoneMatch[1]));
          if (!provider) throw new ProviderZoneRequestError(400, ["Select an active BCBA or RBT provider."]);
          const profile = db.providerZoneProfiles.find((item) => item.providerUserId === provider.id);
          if (!profile) throw new ProviderZoneRequestError(404, ["Provider zone preferences not found."]);
          requireProviderZoneVersion(profile, payload.expectedVersion);
          const sanitized = sanitizeProviderZoneInput(payload);
          if (sanitized.errors.length) throw new ProviderZoneRequestError(400, sanitized.errors);
          Object.assign(profile, sanitized.profile, { active: true, version: profile.version + 1, updatedAt: new Date().toISOString(), updatedByUserId: state.user.id });
          logAudit(db, req, state.user, "provider-zones-updated", { details: providerZoneAuditDetails(profile) });
          result = providerZoneResponse(profile);
          return db;
        });
      } catch (error) {
        if (error instanceof ProviderZoneRequestError) return sendJson(res, error.status, { errors: error.errors, ...error.extra });
        throw error;
      }
      sendJson(res, 200, result);
      return;
    }

    const providerZoneDeactivateMatch = url.pathname.match(/^\/api\/provider-zones\/([^/]+)\/deactivate$/);
    if (req.method === "POST" && providerZoneDeactivateMatch) {
      const authDb = await readSchedulingDb();
      if (!requireRole(req, res, authDb, ["admin", "bcba"])) return;
      const payload = await readBody(req);
      let result;
      try {
        await mutateSchedulingDb((db) => {
          ensureSchedulingState(db);
          db.auditLog = Array.isArray(db.auditLog) ? db.auditLog : [];
          const state = sessionStatus(req, db);
          if (state.status !== "ok") throw new ProviderZoneRequestError(401, ["Authentication is required."]);
          if (!["admin", "bcba"].includes(state.user.role)) throw new ProviderZoneRequestError(403, ["Your role cannot perform this action."]);
          const profile = db.providerZoneProfiles.find((item) => item.providerUserId === decodeURIComponent(providerZoneDeactivateMatch[1]));
          if (!profile) throw new ProviderZoneRequestError(404, ["Provider zone preferences not found."]);
          requireProviderZoneVersion(profile, payload.expectedVersion);
          if (!profile.active) throw new ProviderZoneRequestError(400, ["Provider zone preferences are already inactive."]);
          Object.assign(profile, { active: false, version: profile.version + 1, updatedAt: new Date().toISOString(), updatedByUserId: state.user.id });
          logAudit(db, req, state.user, "provider-zones-deactivated", { details: providerZoneAuditDetails(profile) });
          result = providerZoneResponse(profile);
          return db;
        });
      } catch (error) {
        if (error instanceof ProviderZoneRequestError) return sendJson(res, error.status, { errors: error.errors, ...error.extra });
        throw error;
      }
      sendJson(res, 200, result);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/recurring-series") {
      const authDb = await readSchedulingDb();
      if (!requireRole(req, res, authDb, ["admin", "bcba"])) return;
      const payload = await readBody(req);
      const headerRequestId = String(req.headers["idempotency-key"] || "").trim();
      let result;
      try {
        await mutateSchedulingDb((db) => {
          ensureSchedulingState(db);
          db.auditLog = Array.isArray(db.auditLog) ? db.auditLog : [];
          const state = sessionStatus(req, db);
          if (state.status !== "ok") {
            throw new RecurringSeriesRequestError(401, ["Authentication is required."]);
          }
          if (!["admin", "bcba"].includes(state.user.role)) {
            throw new RecurringSeriesRequestError(403, ["Your role cannot perform this action."]);
          }
          const operation = createRecurringSeriesOperation(payload, db, state.user, {
            requestId: headerRequestId || payload.requestId
          });
          if (operation.errors.length) throw new RecurringSeriesRequestError(400, operation.errors);
          result = operation.response;
          if (operation.replayed) return db;

          db.recurringAppointmentSeries.unshift(operation.series);
          db.appointments.unshift(...operation.appointments);
          logAudit(db, req, state.user, "recurring-series-created", {
            clientId: operation.series.clientId,
            agency: operation.series.agency,
            details: operation.auditDetails
          });
          return db;
        });
      } catch (error) {
        if (error instanceof RecurringSeriesRequestError) {
          sendJson(res, error.status, { errors: error.errors });
          return;
        }
        throw error;
      }
      sendJson(res, result.replayed ? 200 : 201, result);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/appointments") {
      const db = await readSchedulingDb();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const actor = currentUser(req, db);
      const startDate = String(url.searchParams.get("startDate") || "");
      const endDate = String(url.searchParams.get("endDate") || "");
      const rangeErrors = validateAppointmentDateRange(startDate, endDate);
      if (rangeErrors.length) {
        sendJson(res, 400, { errors: rangeErrors });
        return;
      }
      const appointments = visibleAppointments(db, actor)
        .filter((appointment) => {
          const serviceDate = appointmentLocalDate(appointment.scheduledStartAt, appointment.timeZone);
          return serviceDate >= startDate && serviceDate <= endDate;
        })
        .sort((a, b) => (
          String(a.scheduledStartAt || "").localeCompare(String(b.scheduledStartAt || ""))
          || String(a.id || "").localeCompare(String(b.id || ""))
        ))
        .map(appointmentCalendarSummary);
      sendJson(res, 200, { appointments, startDate, endDate });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/appointment-options") {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const clients = (db.clients || [])
        .filter((client) => client.status !== "archived")
        .map((client) => ({ id: client.id, name: client.name, agency: normalizeAgency(client.agency) }))
        .sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
      const providers = (db.users || [])
        .filter((provider) => (
          provider.active !== false
          && ["bcba", "rbt"].includes(provider.role)
        ))
        .map((provider) => ({
          id: provider.id,
          name: provider.name,
          role: provider.role,
          eligibleServiceCodes: serviceCodesEligibleForProviderRole(provider.role)
        }))
        .sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
      sendJson(res, 200, { clients, providers });
      return;
    }

    const appointmentMatch = url.pathname.match(/^\/api\/appointments\/([^/]+)$/);
    if (req.method === "GET" && appointmentMatch) {
      const db = await readSchedulingDb();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const appointment = (db.appointments || []).find((item) => item.id === appointmentMatch[1]);
      if (!appointment) {
        sendJson(res, 404, { errors: ["Appointment not found."] });
        return;
      }
      sendJson(res, 200, appointmentDetailsResponse(db, appointment));
      return;
    }

    const appointmentThisAndFutureMatch = url.pathname.match(/^\/api\/appointments\/([^/]+)\/this-and-future$/);
    if (req.method === "POST" && appointmentThisAndFutureMatch) {
      const authDb = await readSchedulingDb();
      if (!requireRole(req, res, authDb, ["admin", "bcba"])) return;
      const payload = await readBody(req);
      let result;
      try {
        await mutateSchedulingDb((db) => {
          ensureSchedulingState(db);
          db.auditLog = Array.isArray(db.auditLog) ? db.auditLog : [];
          const state = sessionStatus(req, db);
          if (state.status !== "ok") {
            throw new AppointmentMutationRequestError(401, ["Authentication is required."]);
          }
          if (!["admin", "bcba"].includes(state.user.role)) {
            throw new AppointmentMutationRequestError(403, ["Your role cannot perform this action."]);
          }
          const appointment = (db.appointments || []).find((item) => item.id === appointmentThisAndFutureMatch[1]);
          if (!appointment) throw new AppointmentMutationRequestError(404, ["Appointment not found."]);
          const operation = updateRecurringSeriesThisAndFutureOperation(appointment, payload, db, state.user);
          if (operation.status) {
            throw new AppointmentMutationRequestError(operation.status, operation.errors, operation.extra);
          }
          logAudit(db, req, state.user, "recurring-series-this-and-future-updated", {
            agency: appointment.agency,
            details: operation.auditDetails
          });
          result = operation.response;
          return db;
        });
      } catch (error) {
        if (error instanceof AppointmentMutationRequestError) {
          sendJson(res, error.status, { errors: error.errors, ...error.extra });
          return;
        }
        throw error;
      }
      sendJson(res, 200, result);
      return;
    }

    const appointmentEntireSeriesFutureMatch = url.pathname.match(/^\/api\/appointments\/([^/]+)\/entire-series-future$/);
    if (req.method === "POST" && appointmentEntireSeriesFutureMatch) {
      const authDb = await readSchedulingDb();
      if (!requireRole(req, res, authDb, ["admin", "bcba"])) return;
      const payload = await readBody(req);
      let result;
      try {
        await mutateSchedulingDb((db) => {
          ensureSchedulingState(db);
          db.auditLog = Array.isArray(db.auditLog) ? db.auditLog : [];
          const state = sessionStatus(req, db);
          if (state.status !== "ok") {
            throw new AppointmentMutationRequestError(401, ["Authentication is required."]);
          }
          if (!["admin", "bcba"].includes(state.user.role)) {
            throw new AppointmentMutationRequestError(403, ["Your role cannot perform this action."]);
          }
          const appointment = (db.appointments || []).find((item) => item.id === appointmentEntireSeriesFutureMatch[1]);
          if (!appointment) throw new AppointmentMutationRequestError(404, ["Appointment not found."]);
          const operation = updateRecurringEntireSeriesFutureOperation(appointment, payload, db, state.user);
          if (operation.status) {
            throw new AppointmentMutationRequestError(operation.status, operation.errors, operation.extra);
          }
          logAudit(db, req, state.user, "recurring-series-future-updated", {
            agency: appointment.agency,
            details: operation.auditDetails
          });
          result = operation.response;
          return db;
        });
      } catch (error) {
        if (error instanceof AppointmentMutationRequestError) {
          sendJson(res, error.status, { errors: error.errors, ...error.extra });
          return;
        }
        throw error;
      }
      sendJson(res, 200, result);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/appointments") {
      await withAppointmentMutationLock(async () => {
      const db = await readSchedulingDb();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const actor = currentUser(req, db);
      const payload = await readBody(req);
      const { appointment, errors, warnings } = createAppointmentRecord(payload, db, actor);
      if (errors.length) {
        sendJson(res, 400, { errors });
        return;
      }
      db.appointments.unshift(appointment);
      logAudit(db, req, actor, "appointment-created", {
        clientId: appointment.clientId,
        agency: appointment.agency,
        details: appointmentAuditDetails(appointment)
      });
      await writeDb(db);
      sendJson(res, 201, { ...appointment, schedulingWarnings: warnings });
      return;
      });
      return;
    }

    if (req.method === "PUT" && appointmentMatch) {
      const authDb = await readSchedulingDb();
      if (!requireRole(req, res, authDb, ["admin", "bcba"])) return;
      const payload = await readBody(req);
      let result;
      try {
        await mutateSchedulingDb((db) => {
          ensureSchedulingState(db);
          db.auditLog = Array.isArray(db.auditLog) ? db.auditLog : [];
          const state = sessionStatus(req, db);
          if (state.status !== "ok") {
            throw new AppointmentMutationRequestError(401, ["Authentication is required."]);
          }
          if (!["admin", "bcba"].includes(state.user.role)) {
            throw new AppointmentMutationRequestError(403, ["Your role cannot perform this action."]);
          }
          const actor = state.user;
          const appointment = (db.appointments || []).find((item) => item.id === appointmentMatch[1]);
          if (!appointment) {
            throw new AppointmentMutationRequestError(404, ["Appointment not found."]);
          }

          const recurringOccurrence = isRecurringOccurrence(appointment);
          const recurringEdit = recurringOccurrence && hasAppointmentSchedulingEditFields(payload);
          const recurringConfirmation = recurringOccurrence && payload.status === "confirmed";
          const expectedVersion = recurringEdit
            ? appointmentExpectedAppointmentVersion(payload)
            : appointmentExpectedVersion(payload);
          const expectedVersionField = recurringEdit ? "expectedAppointmentVersion" : "expectedVersion";
          if (!expectedVersion) {
            throw new AppointmentMutationRequestError(400, [
              `${expectedVersionField} is required and must be a positive integer.`
            ]);
          }
          if (expectedVersion !== appointment.version) {
            throw new AppointmentMutationRequestError(409, [
              "Appointment has changed. Reload it and try again."
            ], { currentVersion: appointment.version });
          }

          let series = null;
          if (recurringEdit || recurringConfirmation) {
            const expectedSeriesVersion = appointmentExpectedSeriesVersion(payload);
            if (!expectedSeriesVersion) {
              throw new AppointmentMutationRequestError(400, [
                "expectedSeriesVersion is required and must be a positive integer."
              ]);
            }
            series = (db.recurringAppointmentSeries || []).find((item) => (
              item.id === appointment.recurrenceSeriesId
            ));
            if (!series) {
              throw new AppointmentMutationRequestError(409, [
                "The recurring series changed or is unavailable. Reload the appointment and try again."
              ]);
            }
            if (expectedSeriesVersion !== series.version) {
              throw new AppointmentMutationRequestError(409, [
                "The recurring series has changed. Reload the appointment and try again."
              ], { currentVersion: appointment.version });
            }
          }

          const { appointment: updatedAppointment, errors, warnings } = updateAppointmentRecord(appointment, payload, db, actor);
          if (errors.length) throw new AppointmentMutationRequestError(400, errors);
          const materiallyChanged = recurringEdit
            && appointmentSchedulingMateriallyChanged(appointment, updatedAppointment);
          const parentSeriesChanged = materiallyChanged || recurringConfirmation;
          let operationId = "";
          if (materiallyChanged) {
            const now = updatedAppointment.updatedAt;
            operationId = crypto.randomUUID();
            updatedAppointment.recurrenceException = {
              type: recurringOccurrenceExceptionType(updatedAppointment),
              baseRevisionId: appointment.recurrenceRevisionId,
              operationId,
              createdAt: now,
              createdBy: actor.id
            };
          }
          if (parentSeriesChanged) {
            series.updatedAt = updatedAppointment.updatedAt;
            series.updatedBy = actor.id;
            series.version += 1;
          }

          Object.assign(appointment, updatedAppointment);
          logAudit(db, req, actor, "appointment-updated", {
            clientId: appointment.clientId,
            agency: appointment.agency,
            details: appointmentAuditDetails(appointment, {
              recurrenceScope: parentSeriesChanged ? "this_appointment_only" : "",
              seriesVersion: parentSeriesChanged ? series.version : undefined
            })
          });
          if (parentSeriesChanged) {
            logAudit(db, req, actor, recurringConfirmation
              ? "recurring-series-occurrence-confirmed"
              : "recurring-series-occurrence-updated", {
              clientId: recurringConfirmation ? "" : appointment.clientId,
              agency: appointment.agency,
              details: {
                seriesId: series.id,
                appointmentId: appointment.id,
                scope: "this_appointment_only",
                mutation: recurringConfirmation ? "confirmed" : "modified",
                ...(materiallyChanged ? {
                  exceptionType: appointment.recurrenceException.type,
                  operationId
                } : {}),
                version: series.version
              }
            });
          }
          result = { ...appointmentDetailsResponse(db, appointment), schedulingWarnings: warnings };
          return db;
        });
      } catch (error) {
        if (error instanceof AppointmentMutationRequestError) {
          sendJson(res, error.status, { errors: error.errors, ...error.extra });
          return;
        }
        throw error;
      }
      sendJson(res, 200, result);
      return;
    }

    const appointmentCancelMatch = url.pathname.match(/^\/api\/appointments\/([^/]+)\/cancel$/);
    if (req.method === "POST" && appointmentCancelMatch) {
      const authDb = await readSchedulingDb();
      if (!requireRole(req, res, authDb, ["admin", "bcba"])) return;
      const payload = await readBody(req);
      let result;
      try {
        await mutateSchedulingDb((db) => {
          ensureSchedulingState(db);
          db.auditLog = Array.isArray(db.auditLog) ? db.auditLog : [];
          const state = sessionStatus(req, db);
          if (state.status !== "ok") {
            throw new AppointmentMutationRequestError(401, ["Authentication is required."]);
          }
          if (!["admin", "bcba"].includes(state.user.role)) {
            throw new AppointmentMutationRequestError(403, ["Your role cannot perform this action."]);
          }
          const actor = state.user;
          const appointment = (db.appointments || []).find((item) => item.id === appointmentCancelMatch[1]);
          if (!appointment) {
            throw new AppointmentMutationRequestError(404, ["Appointment not found."]);
          }
          const expectedVersion = appointmentExpectedVersion(payload);
          if (!expectedVersion) {
            throw new AppointmentMutationRequestError(400, [
              "expectedVersion is required and must be a positive integer."
            ]);
          }
          if (expectedVersion !== appointment.version) {
            throw new AppointmentMutationRequestError(409, [
              "Appointment has changed. Reload it and try again."
            ], { currentVersion: appointment.version });
          }

          const recurringOccurrence = isRecurringOccurrence(appointment);
          let series = null;
          if (recurringOccurrence) {
            const expectedSeriesVersion = appointmentExpectedSeriesVersion(payload);
            if (!expectedSeriesVersion) {
              throw new AppointmentMutationRequestError(400, [
                "expectedSeriesVersion is required and must be a positive integer."
              ]);
            }
            series = (db.recurringAppointmentSeries || []).find((item) => (
              item.id === appointment.recurrenceSeriesId
            ));
            if (!series) {
              throw new AppointmentMutationRequestError(409, [
                "The recurring series changed or is unavailable. Reload the appointment and try again."
              ]);
            }
            if (expectedSeriesVersion !== series.version) {
              throw new AppointmentMutationRequestError(409, [
                "The recurring series has changed. Reload the appointment and try again."
              ], { currentVersion: appointment.version });
            }
          }

          const category = String(payload.category || "").trim();
          const supportedReasons = APPOINTMENT_CANCELLATION_REASONS_BY_CATEGORY.get(category);
          if (!supportedReasons) {
            throw new AppointmentMutationRequestError(400, [
              "Cancellation category must be client, provider, or agency."
            ]);
          }
          const reason = String(payload.reason || "").trim();
          if (!supportedReasons.has(reason)) {
            throw new AppointmentMutationRequestError(400, [
              "Cancellation reason is not supported for the selected category."
            ]);
          }
          const note = String(payload.note || "").trim();
          if (note.length > SHORT_OPERATIONAL_NOTE_MAX_LENGTH) {
            throw new AppointmentMutationRequestError(400, [
              `Cancellation note must be ${SHORT_OPERATIONAL_NOTE_MAX_LENGTH} characters or fewer.`
            ]);
          }
          if (!canTransitionAppointmentStatus(appointment.status, "cancelled")) {
            throw new AppointmentMutationRequestError(400, [
              `Appointment status cannot change from ${appointment.status} to cancelled.`
            ]);
          }

          const now = new Date().toISOString();
          // Phase 3C compatibility: client/no_show remains a cancellation until a separate no-show workflow is approved.
          appointment.status = "cancelled";
          appointment.cancellation = {
            category,
            reason,
            note,
            cancelledAt: now,
            cancelledBy: actor.id
          };
          appointment.updatedAt = now;
          appointment.updatedBy = actor.id;
          appointment.version += 1;
          if (recurringOccurrence) {
            series.updatedAt = now;
            series.updatedBy = actor.id;
            series.version += 1;
          }
          logAudit(db, req, actor, "appointment-cancelled", {
            clientId: appointment.clientId,
            agency: appointment.agency,
            details: {
              ...appointmentAuditDetails(appointment, {
                recurrenceScope: recurringOccurrence ? "this_appointment_only" : "",
                seriesVersion: recurringOccurrence ? series.version : undefined
              }),
              cancellationCategory: category,
              cancellationReason: reason,
              cancellationActorId: actor.id,
              cancellationTimestamp: now
            }
          });
          if (recurringOccurrence) {
            logAudit(db, req, actor, "recurring-series-occurrence-cancelled", {
              agency: appointment.agency,
              details: {
                seriesId: series.id,
                appointmentId: appointment.id,
                scope: "this_appointment_only",
                mutation: "cancelled",
                version: series.version
              }
            });
          }
          result = appointmentDetailsResponse(db, appointment);
          return db;
        });
      } catch (error) {
        if (error instanceof AppointmentMutationRequestError) {
          sendJson(res, error.status, { errors: error.errors, ...error.extra });
          return;
        }
        throw error;
      }
      sendJson(res, 200, result);
      return;
    }

    const historicalImportDuplicatesMatch = url.pathname.match(/^\/api\/clients\/([^/]+)\/historical-import-duplicates$/);
    if (req.method === "GET" && historicalImportDuplicatesMatch) {
      const db = await readDbWithUsers();
      const state = sessionStatus(req, db);
      if (state.status !== "ok") {
        requireAuth(req, res, db, state);
        return;
      }
      const user = state.user;
      const client = (db.clients || []).find((item) => item.id === historicalImportDuplicatesMatch[1]);
      if (!client || !canAccessClient(user, client, db)) {
        sendJson(res, 403, { errors: ["You cannot access this client."] });
        return;
      }
      sendJson(res, 200, {
        sessions: historicalImportDuplicateMetadataSessions(db.sessions || [], client.id),
        clientId: client.id
      });
      return;
    }

    const clientTargetReviewsMatch = url.pathname.match(/^\/api\/clients\/([^/]+)\/target-reviews$/);
    if (req.method === "GET" && clientTargetReviewsMatch) {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const actor = currentUser(req, db);
      const client = (db.clients || []).find((item) => item.id === clientTargetReviewsMatch[1]);
      if (!client || !canAccessClient(actor, client, db)) {
        sendJson(res, 403, { errors: ["You cannot access this client."] });
        return;
      }
      sendJson(res, 200, buildTargetReviewSummary(client, db.sessions || []));
      return;
    }

    const clientSessionsMatch = url.pathname.match(/^\/api\/clients\/([^/]+)\/sessions$/);
    if (req.method === "GET" && clientSessionsMatch) {
      const db = await readDbWithUsers();
      const state = sessionStatus(req, db);
      if (state.status !== "ok") {
        requireAuth(req, res, db, state);
        return;
      }
      const user = state.user;
      const client = (db.clients || []).find((item) => item.id === clientSessionsMatch[1]);
      if (!client || !canAccessClient(user, client, db)) {
        sendJson(res, 403, { errors: ["You cannot access this client."] });
        return;
      }
      const startDate = String(url.searchParams.get("startDate") || "");
      const endDate = String(url.searchParams.get("endDate") || "");
      const serviceType = String(url.searchParams.get("serviceType") || "");
      const limit = Math.max(0, Number.parseInt(String(url.searchParams.get("limit") || "0"), 10) || 0);
      const offset = Math.max(0, Number.parseInt(String(url.searchParams.get("offset") || "0"), 10) || 0);
      const sort = String(url.searchParams.get("sort") || "");
      let sessions = filterSessions(visibleSessions(db, user), {
        clientId: client.id,
        startDate,
        endDate,
        serviceType
      });
      if (sort === "desc") {
        sessions = sessions.slice().sort((a, b) => (
          String(b.date || "").localeCompare(String(a.date || ""))
          || String(b.startTime || "").localeCompare(String(a.startTime || ""))
          || String(b.id || "").localeCompare(String(a.id || ""))
        ));
      } else if (sort === "asc") {
        sessions = sessions.slice().sort((a, b) => (
          String(a.date || "").localeCompare(String(b.date || ""))
          || String(a.startTime || "").localeCompare(String(b.startTime || ""))
          || String(a.id || "").localeCompare(String(b.id || ""))
        ));
      }
      const total = sessions.length;
      const pagedSessions = limit ? sessions.slice(offset, offset + limit) : sessions;
      sendJson(res, 200, {
        sessions: pagedSessions,
        scope: "client",
        clientId: client.id,
        startDate,
        endDate,
        serviceType,
        total,
        limit,
        offset,
        hasMore: limit ? offset + pagedSessions.length < total : false
      });
      return;
    }

    if (url.pathname === "/api/session-drafts" && ["GET","POST"].includes(req.method)) {
      const db = await readDbWithUsers();
      const auth = sessionStatus(req,db);
      if (auth.status !== "ok") { requireAuth(req,res,db,auth); return; }
      const user = auth.user;
      if (!["admin","bcba","rbt"].includes(user.role)) { sendJson(res,403,{errors:["Your role cannot collect sessions."]}); return; }
      if (req.method === "GET") {
        const clientId = String(url.searchParams.get("clientId") || "");
        if (clientId) {
          const client = db.clients.find(item => item.id === clientId);
          if (!client || !canAccessClient(user,client,db)) { sendJson(res,403,{errors:["You cannot access drafts for this client."]}); return; }
        }
        sendJson(res,200,{drafts:await listDurableSessionDrafts(user.id,clientId)});
        return;
      }
      const body = await readBody(req);
      const client = db.clients.find(item => item.id === body.clientId);
      if (!client || !canAccessClient(user,client,db)) { sendJson(res,403,{errors:["You cannot start a session for this client."]}); return; }
      if (body.serviceType && body.serviceType !== "97153") { sendJson(res,400,{errors:["Only 97153 drafts are supported."]}); return; }
      const existing = (await listDurableSessionDrafts(user.id,client.id))[0];
      if (existing) { sendJson(res,200,{...existing,resumable:true}); return; }
      const draft = await createDurableSessionDraft(sessionDraftRecord({clientId:client.id,ownerUserId:user.id,payload:body.payload}));
      if (draft.resumable) { sendJson(res,200,draft); return; }
      logAudit(db,req,user,"session-draft-created",{clientId:client.id,details:{draftId:draft.id,serviceType:"97153"}});
      await writeDb(db);
      sendJson(res,201,draft);
      return;
    }

    const sessionDraftMatch = url.pathname.match(/^\/api\/session-drafts\/([^/]+)$/);
    if (sessionDraftMatch && ["GET","PUT"].includes(req.method)) {
      const db = await readDbWithUsers();
      const auth = sessionStatus(req,db);
      if (auth.status !== "ok") { requireAuth(req,res,db,auth); return; }
      const draft = await getDurableSessionDraft(sessionDraftMatch[1]);
      if (!draft) { sendJson(res,404,{errors:["Session draft not found."]}); return; }
      const client = db.clients.find(item => item.id === draft.clientId);
      if (draft.ownerUserId !== auth.user.id || !client || !canAccessClient(auth.user,client,db)) { sendJson(res,403,{errors:["You cannot access this session draft."]}); return; }
      if (draft.status === "discarded") { sendJson(res,409,{code:"DRAFT_CONFLICT",errors:["This draft has been discarded."],draft}); return; }
      if (req.method === "GET") { sendJson(res,200,draft); return; }
      const body = await readBody(req);
      const expectedRevision = Number(body.expectedRevision);
      if (!Number.isInteger(expectedRevision)) { sendJson(res,400,{errors:["Expected revision is required."]}); return; }
      const result = await updateDurableSessionDraft(draft.id,auth.user.id,expectedRevision,body.payload);
      if (result.conflict) { sendJson(res,409,{code:"DRAFT_CONFLICT",errors:["A newer version of this session draft exists. Reload or resume it before continuing."],draft:result.draft}); return; }
      sendJson(res,200,result.draft);
      return;
    }

    const sessionDraftDiscardMatch = url.pathname.match(/^\/api\/session-drafts\/([^/]+)\/discard$/);
    if (req.method === "POST" && sessionDraftDiscardMatch) {
      const db = await readDbWithUsers();
      const auth = sessionStatus(req,db);
      if (auth.status !== "ok") { requireAuth(req,res,db,auth); return; }
      const draft = await getDurableSessionDraft(sessionDraftDiscardMatch[1]);
      if (!draft) { sendJson(res,404,{errors:["Session draft not found."]}); return; }
      const client = db.clients.find(item => item.id === draft.clientId);
      if (!["admin","bcba","rbt"].includes(auth.user.role) || draft.ownerUserId !== auth.user.id || !client || !canAccessClient(auth.user,client,db)) {
        sendJson(res,403,{errors:["You cannot discard this session draft."]}); return;
      }
      const body = await readBody(req);
      const expectedRevision = Number(body.expectedRevision);
      if (!Number.isInteger(expectedRevision) || expectedRevision < 1) { sendJson(res,400,{errors:["Expected revision is required."]}); return; }
      const result = await enqueueSessionDraftCompletion(draft.id,async () => {
        if (dataStore === "postgres") {
          const { Pool } = await import("pg");
          return discardPostgresSessionDraft(postgresConfig(Pool),draft.id,auth.user.id,expectedRevision);
        }
        return mutateJsonSessionDrafts(sessionDraftDbPath,async store => {
          const current = store.drafts.find(item => item.id === draft.id);
          const currentDb = await readDb();
          if (!current || current.status !== "in_progress" || current.revision !== expectedRevision || current.completedSessionId || (currentDb.sessions || []).some(item => item.sourceDraftId === draft.id)) return {conflict:true,draft:current};
          Object.assign(current,{status:"discarded",discardedAt:new Date().toISOString(),discardedBy:auth.user.id,updatedAt:new Date().toISOString(),revision:current.revision+1});
          return {draft:structuredClone(current)};
        });
      });
      if (result.conflict) { sendJson(res,409,{code:"DRAFT_CONFLICT",errors:["The draft changed or is no longer unfinished. Review it before discarding."],draft:result.draft}); return; }
      // Draft payload stays in durable storage; completed-session consumers never receive it.
      await mutateSchedulingDb(current => { logAudit(current,req,auth.user,"session-draft-discarded",{clientId:draft.clientId,details:{draftId:draft.id,revision:result.draft.revision}}); return current; });
      sendJson(res,200,result.draft);
      return;
    }

    const sessionDraftCompleteMatch = url.pathname.match(/^\/api\/session-drafts\/([^/]+)\/complete$/);
    if (req.method === "POST" && sessionDraftCompleteMatch) {
      const db = await readDbWithUsers();
      const auth = sessionStatus(req,db);
      if (auth.status !== "ok") { requireAuth(req,res,db,auth); return; }
      const body = await readBody(req);
      const expectedRevision = Number(body.expectedRevision);
      if (!Number.isInteger(expectedRevision)) { sendJson(res,400,{errors:["Expected revision is required."]}); return; }
      const draftId = sessionDraftCompleteMatch[1];
      const authorizedDraft = await getDurableSessionDraft(draftId);
      const authorizedClient = authorizedDraft && db.clients.find(item => item.id === authorizedDraft.clientId);
      if (!authorizedDraft) { sendJson(res,404,{errors:["Session draft not found."]}); return; }
      if (authorizedDraft.ownerUserId !== auth.user.id || !authorizedClient || !canAccessClient(auth.user,authorizedClient,db)) { sendJson(res,403,{errors:["You cannot complete this session draft."]}); return; }
      const buildSession = async (draft,currentDb) => {
        const client = currentDb.clients?.find(item => item.id === draft.clientId);
        if (!client || draft.ownerUserId !== auth.user.id) return { forbidden:true };
        const completedPayload = { ...(body.session || {}),clientId:draft.clientId,serviceType:"97153" };
        for (const key of ["date","therapist","setting","startTime","endTime","providerSignature","providerCredential"]) {
          if (typeof completedPayload[key] !== "string") completedPayload[key] = "";
        }
        const built = validateSession(completedPayload,currentDb);
        if (built.errors.length) return { errors:built.errors };
        built.session.sourceDraftId = draft.id;
        logAudit(currentDb,req,auth.user,"session-created",{clientId:draft.clientId,details:{serviceType:"97153",date:built.session.date,sourceDraftId:draft.id}});
        return built;
      };
      const result = await enqueueSessionDraftCompletion(draftId,async () => {
        if (dataStore === "postgres") {
          const { Pool } = await import("pg");
          return completePostgresSessionDraft(postgresConfig(Pool),{id:draftId,ownerUserId:auth.user.id,expectedRevision,buildSession});
        }
        return mutateJsonSessionDrafts(sessionDraftDbPath,async store => {
          const draft = store.drafts.find(item => item.id === draftId);
          if (!draft) return { missing:true };
          if (draft.ownerUserId !== auth.user.id) return { forbidden:true };
          const wasCompleted = Boolean(draft.completedSessionId);
          const currentDb = await mutateJsonStateAtomically(dbPath,async current => {
            const existing = (current.sessions || []).find(item => item.sourceDraftId === draftId);
            if (existing) return current;
            if (draft.status !== "in_progress" || draft.revision !== expectedRevision) return current;
            const built = await buildSession(draft,current);
            if (built.errors?.length || built.forbidden) { draft._completionError=built; return current; }
            current.sessions = Array.isArray(current.sessions) ? current.sessions : [];
            current.sessions.unshift(built.session);
            return current;
          });
          if (draft._completionError) { const error=draft._completionError; delete draft._completionError; return error; }
          const session = (currentDb.sessions || []).find(item => item.sourceDraftId === draftId);
          if (!session) return { draft:structuredClone(draft),conflict:true };
          if (!draft.completedSessionId) Object.assign(draft,{status:"completed",completedSessionId:session.id,revision:draft.revision+1,updatedAt:new Date().toISOString(),lastSavedAt:new Date().toISOString()});
          return { draft:structuredClone(draft),session,idempotent:wasCompleted };
        });
      });
      if (result.missing) { sendJson(res,404,{errors:["Session draft not found."]}); return; }
      if (result.forbidden) { sendJson(res,403,{errors:["You cannot complete this session draft."]}); return; }
      if (result.conflict) { sendJson(res,409,{code:"DRAFT_CONFLICT",errors:["A newer version of this session draft exists."],draft:result.draft}); return; }
      if (result.errors?.length) { sendJson(res,400,{errors:result.errors}); return; }
      sendJson(res,result.idempotent?200:201,{draft:result.draft,session:result.session || (await readDb()).sessions.find(item=>item.id===result.completedSessionId)});
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/sessions") {
      const db = await readDbWithUsers();
      const state = sessionStatus(req, db);
      if (state.status !== "ok") {
        requireAuth(req, res, db, state);
        return;
      }
      const user = state.user;
      const startDate = String(url.searchParams.get("startDate") || "");
      const endDate = String(url.searchParams.get("endDate") || "");
      const serviceType = String(url.searchParams.get("serviceType") || "");
      const clientId = String(url.searchParams.get("clientId") || "");
      const sessions = filterSessions(visibleSessions(db, user), {
        clientId,
        startDate,
        endDate,
        serviceType
      });
      sendJson(res, 200, {
        sessions,
        scope: clientId ? "client" : "visible",
        clientId,
        startDate,
        endDate,
        serviceType
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/backup") {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin"])) return;
      const user = currentUser(req, db);
      if (!isMasterAdmin(user)) {
        sendJson(res, 403, { errors: ["Master admin access is required."] });
        return;
      }
      logAudit(db, req, user, "practice-backup-exported", {
        details: {
          clients: (db.clients || []).length,
          sessions: (db.sessions || []).length,
          appointments: (db.appointments || []).length,
          auditEntries: (db.auditLog || []).length
        }
      });
      await writeDb(db);
      sendJson(res, 200, practiceBackupPayload(db));
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/backup/restore") {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin"])) return;
      const user = currentUser(req, db);
      if (!isMasterAdmin(user)) {
        sendJson(res, 403, { errors: ["Master admin access is required."] });
        return;
      }
      const payload = await readBody(req);
      let restoredDb;
      try {
        restoredDb = restorePracticeBackup(db, payload);
      } catch (error) {
        sendJson(res, 400, { errors: [error.message] });
        return;
      }
      logAudit(restoredDb, req, user, "practice-backup-restored", {
        details: {
          clients: (restoredDb.clients || []).length,
          sessions: (restoredDb.sessions || []).length,
          appointments: (restoredDb.appointments || []).length,
          sourceExportedAt: payload.exportedAt || ""
        }
      });
      await replaceDb(restoredDb);
      sendJson(res, 200, redactDb(restoredDb, user));
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/audit") {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      sendJson(res, 200, { auditLog: visibleAuditLog(db, currentUser(req, db)) });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/users") {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin"])) return;
      sendJson(res, 200, { users: visibleUsers(db, currentUser(req, db)).map(publicUser) });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/rbt-fidelity-history") {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const actor = currentUser(req, db);
      const rbts = (db.users || [])
        .filter((user) => user.role === "rbt")
        .map(assignmentPublicUser)
        .sort(compareAssignmentProviders);
      const requestedRbtUserId = String(url.searchParams.get("rbtUserId") || "");
      const selectedRbtUserId = requestedRbtUserId || rbts[0]?.id || "";
      if (selectedRbtUserId && !rbts.some((rbt) => rbt.id === selectedRbtUserId)) {
        sendJson(res, 404, { errors: ["RBT user not found."] });
        return;
      }
      const accessibleClients = visibleClients(db, actor);
      const observations = accessibleClients
        .flatMap((client) => (client.rbtFidelityObservations || []).map((observation) => ({ client, observation })))
        .filter(({ observation }) => observation.rbtUserId === selectedRbtUserId)
        .map(({ client, observation }) => {
          const supervisor = (db.users || []).find((user) => user.id === observation.supervisingUserId);
          const fidelityPercent = Math.min(100, Math.max(0, Number(observation.fidelityPercent) || 0));
          return {
            id: observation.id,
            rbtUserId: observation.rbtUserId,
            clientId: client.id,
            clientName: client.name,
            supervisingUserId: observation.supervisingUserId,
            supervisingUserName: supervisor?.name || "Unknown supervisor",
            observationDate: observation.observationDate,
            fidelityPercent,
            relatedSessionId: observation.relatedSessionId || ""
          };
        })
        .sort((left, right) => (
          String(left.observationDate || "").localeCompare(String(right.observationDate || ""))
          || String(left.id || "").localeCompare(String(right.id || ""))
        ));
      sendJson(res, 200, { rbts, selectedRbtUserId, observations });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/users") {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin"])) return;
      const payload = await readBody(req);
      const actor = currentUser(req, db);
      const user = createUserRecord(payload, db.users || [], actor);
      db.users.push(user);
      logAudit(db, req, actor, "user-created", {
        details: { username: user.username, role: user.role, agency: user.agency, isMasterAdmin: user.isMasterAdmin }
      });
      await writeDb(db);
      sendJson(res, 201, publicUser(user));
      return;
    }

    const userMatch = url.pathname.match(/^\/api\/users\/([^/]+)$/);
    if (req.method === "PUT" && userMatch) {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin"])) return;
      const payload = await readBody(req);
      const actor = currentUser(req, db);
      const targetUser = (db.users || []).find((item) => item.id === userMatch[1]);
      if (!targetUser) {
        sendJson(res, 404, { errors: ["User not found."] });
        return;
      }
      const before = userAuditSnapshot(targetUser);
      updateUserRecord(targetUser, payload, actor, db.users || []);
      logAudit(db, req, actor, payload.password ? "user-password-reset" : "user-updated", {
        details: {
          username: targetUser.username,
          before,
          after: userAuditSnapshot(targetUser),
          passwordReset: Boolean(payload.password)
        }
      });
      await writeDb(db);
      sendJson(res, 200, publicUser(targetUser));
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/audit") {
      const db = await readDbWithUsers();
      const user = currentUser(req, db);
      if (!user) {
        sendJson(res, 401, { errors: ["Not signed in."] });
        return;
      }
      const payload = await readBody(req);
      if (payload.clientId) {
        const client = db.clients.find((item) => item.id === payload.clientId);
        if (!client || !canAccessClient(user, client, db)) {
          sendJson(res, 403, { errors: ["You cannot record events for this client."] });
          return;
        }
      }
      if (String(payload.action) === measurementCorrectionAction || behaviorPhaseAudit(String(payload.action))) {
        sendJson(res, 400, { errors: ["Clinical audit entries require a saved clinical decision."] });
        return;
      }
      if (payload.action === "funder-report-generated") {
        const { startDate, endDate } = payload.details || {};
        if (!payload.clientId || !validReportDate(startDate) || !validReportDate(endDate) || startDate > endDate) {
          sendJson(res, 400, { errors: ["A client and valid report period are required."] });
          return;
        }
        await mutateSchedulingDb(current => {
          const client = current.clients.find(item => item.id === payload.clientId);
          const actor = currentUser(req, current);
          if (!canAccessClient(actor, client, current)) throw Object.assign(new Error("Client access changed."), { status: 403 });
          const counts = reportSessionCounts(current.sessions || [], client, startDate, endDate);
          logAudit(current, req, actor, payload.action, {
            clientId: client.id,
            details: { startDate, endDate, sessionsReviewed: counts.reviewed, completedSessions: counts.completed }
          });
          return current;
        });
      } else {
        logAudit(db, req, user, payload.action || "event-recorded", {
          clientId: payload.clientId,
          details: payload.details || {}
        });
        await writeDb(db);
      }
      sendJson(res, 201, { ok: true });
      return;
    }

    if (req.method === "GET" && url.pathname.startsWith("/uploads/")) {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin", "bcba", "read-only"])) return;
      await serveUpload(req, res, db, currentUser(req, db));
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/clients") {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const payload = await readBody(req);
      const actor = currentUser(req, db);
      const name = String(payload.name || "").trim();
      if (!name) {
        sendJson(res, 400, { errors: ["Client name is required."] });
        return;
      }
      let client;
      try {
        client = createClientRecord(payload, db.clients || [], actor);
      } catch (error) {
        if (error.status !== 400) throw error;
        return sendJson(res, 400, { errors: [error.message] });
      }
      db.clients.push(client);
      logAudit(db, req, actor, "client-created", {
        clientId: client.id,
        details: { name: client.name, agency: client.agency }
      });
      await writeDb(db);
      sendJson(res, 201, client);
      return;
    }

    const clientAssignmentsMatch = url.pathname.match(/^\/api\/clients\/([^/]+)\/assignments$/);
    if (req.method === "GET" && clientAssignmentsMatch) {
      const db = await readDbWithUsers();
      const state = sessionStatus(req, db);
      if (state.status !== "ok") {
        requireAuth(req, res, db, state);
        return;
      }
      const actor = state.user;
      const client = db.clients.find((item) => item.id === clientAssignmentsMatch[1]);
      if (!client || !canAccessClient(actor, client, db)) {
        sendJson(res, 403, { errors: ["You cannot access this client."] });
        return;
      }
      const assignments = clientAssignmentProviders(db, client.id);
      const canManage = ["admin", "bcba"].includes(actor.role);
      const providers = canManage
        ? (db.users || [])
          .filter((user) => user.active !== false && ["bcba", "rbt"].includes(user.role))
          .map(assignmentPublicUser)
          .sort(compareAssignmentProviders)
        : [];
      sendJson(res, 200, { clientId: client.id, assignments, providers, canManage });
      return;
    }

    if (req.method === "POST" && clientAssignmentsMatch) {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const actor = currentUser(req, db);
      const client = db.clients.find((item) => item.id === clientAssignmentsMatch[1]);
      if (!client || !canAccessClient(actor, client, db)) {
        sendJson(res, 403, { errors: ["You cannot manage assignments for this client."] });
        return;
      }
      const payload = await readBody(req);
      const assignedUser = (db.users || []).find((user) => user.id === String(payload.userId || ""));
      if (!assignedUser || assignedUser.active === false || !["bcba", "rbt"].includes(assignedUser.role)) {
        sendJson(res, 400, { errors: ["Select an active BCBA or RBT user."] });
        return;
      }
      if (actor.role === "bcba" && assignedUser.role !== "rbt") {
        sendJson(res, 403, { errors: ["BCBA users can only manage RBT assignments."] });
        return;
      }
      if ((db.clientUserAssignments || []).some((item) => item.clientId === client.id && item.userId === assignedUser.id)) {
        sendJson(res, 409, { errors: ["That provider is already assigned to this client."] });
        return;
      }
      const assignment = {
        id: crypto.randomUUID(),
        clientId: client.id,
        userId: assignedUser.id,
        createdAt: new Date().toISOString(),
        createdByUserId: actor.id
      };
      db.clientUserAssignments.push(assignment);
      logAudit(db, req, actor, "client-provider-assigned", {
        clientId: client.id,
        details: { userId: assignedUser.id, role: assignedUser.role }
      });
      await writeDb(db);
      sendJson(res, 201, { assignment, provider: assignmentPublicUser(assignedUser) });
      return;
    }

    const clientAssignmentMatch = url.pathname.match(/^\/api\/clients\/([^/]+)\/assignments\/([^/]+)$/);
    if (req.method === "DELETE" && clientAssignmentMatch) {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const actor = currentUser(req, db);
      const client = db.clients.find((item) => item.id === clientAssignmentMatch[1]);
      if (!client || !canAccessClient(actor, client, db)) {
        sendJson(res, 403, { errors: ["You cannot manage assignments for this client."] });
        return;
      }
      const userId = decodeURIComponent(clientAssignmentMatch[2]);
      const assignedUser = (db.users || []).find((user) => user.id === userId);
      if (actor.role === "bcba" && assignedUser?.role !== "rbt") {
        sendJson(res, 403, { errors: ["BCBA users can only manage RBT assignments."] });
        return;
      }
      const beforeLength = db.clientUserAssignments.length;
      db.clientUserAssignments = db.clientUserAssignments.filter((item) => (
        item.clientId !== client.id || item.userId !== userId
      ));
      if (db.clientUserAssignments.length === beforeLength) {
        sendJson(res, 404, { errors: ["Assignment not found."] });
        return;
      }
      logAudit(db, req, actor, "client-provider-unassigned", {
        clientId: client.id,
        details: { userId, role: assignedUser?.role || "" }
      });
      await writeDb(db);
      sendJson(res, 200, { ok: true });
      return;
    }

    const clientMatch = url.pathname.match(/^\/api\/clients\/([^/]+)$/);
    if (req.method === "DELETE" && clientMatch) {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin"])) return;
      const actor = currentUser(req, db);
      const client = db.clients.find((item) => item.id === clientMatch[1]);
      if (!client) {
        sendJson(res, 404, { errors: ["Client not found."] });
        return;
      }
      if (!canAccessClient(actor, client, db)) {
        sendJson(res, 403, { errors: ["You cannot access this client."] });
        return;
      }

      for (const document of client.profile?.documents || []) {
        if (document.s3Key && documentStore === "s3") {
          const { deleteS3Object } = await import("./lib/s3-storage.mjs");
          await deleteS3Object(s3Config(), document.s3Key).catch(() => {});
        } else if (document.relativePath) {
          await unlink(join(root, document.relativePath)).catch(() => {});
        }
      }

      const removedSessions = db.sessions.filter((session) => session.clientId === client.id).length;
      db.sessions = db.sessions.filter((session) => session.clientId !== client.id);
      db.clients = db.clients.filter((item) => item.id !== client.id);
      db.clientUserAssignments = (db.clientUserAssignments || []).filter((item) => item.clientId !== client.id);
      db.auditLog = (db.auditLog || []).filter((entry) => entry.clientId !== client.id && entry.clientName !== client.name);
      logAudit(db, req, actor, "client-deleted", {
        details: {
          clientName: client.name,
          sessionsDeleted: removedSessions,
          documentsDeleted: (client.profile?.documents || []).length
        }
      });
      await writeDb(db, client.id);
      sendJson(res, 200, { ok: true });
      return;
    }

    const profileMatch = url.pathname.match(/^\/api\/clients\/([^/]+)\/profile$/);
    if (req.method === "PUT" && profileMatch) {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const payload = await readBody(req);
      const reportOnly = payload.reportOnly === true;
      if (reportOnly && (!payload.funderReport || typeof payload.funderReport !== "object" || Array.isArray(payload.funderReport))) {
        sendJson(res, 400, { errors: ["A report draft is required."] });
        return;
      }
      const authorizationAction = payload.authorizationAction;
      if (authorizationAction && (reportOnly || !["archive", "replace"].includes(authorizationAction))) {
        return sendJson(res, 400, { errors: ["Invalid authorization action."] });
      }
      if (!reportOnly && !authorizationAction && !String(payload.name || "").trim()) {
        sendJson(res, 400, { errors: ["Client name is required."] });
        return;
      }
      try {
        const updated = await mutateSchedulingDb(current => {
          const actor = currentUser(req, current);
          const client = current.clients.find(item => item.id === profileMatch[1]);
          if (!client) throw Object.assign(new Error("Client not found."), { status: 404 });
          if (!["admin", "bcba"].includes(actor?.role) || !canAccessClient(actor, client, current)) {
            throw Object.assign(new Error("You cannot access this client."), { status: 403 });
          }
          const before = clientProfileAuditSnapshot(client);
          if (authorizationAction) {
            const event = changeAuthorization(client, payload, actor, current.sessions || []);
            logAudit(current, req, actor, event.action, { clientId: client.id, details: {
              before: before.authorization, after: clientProfileAuditSnapshot(client).authorization,
              historyId: event.historyId, authorizationRevision: client.profile.authorizationRevision
            } });
            return current;
          }
          const previousReport = client.profile?.funderReport || {};
          const previousSnapshot = previousReport.clinicalSnapshot;
          let snapshotEvent = null;
          if (payload.funderReport) {
            const action = payload.funderReport.clinicalSnapshotAction;
            const capture = action === "capture" && !hasMeaningfulFunderReportDraft(previousReport);
            if (capture || action === "refresh") {
              const snapshot = sanitizeClinicalSnapshot(payload.funderReport.clinicalSnapshot);
              if (!snapshot || snapshot.clientId !== client.id) {
                throw Object.assign(new Error("A valid clinical snapshot for this client is required."), { status: 400 });
              }
              snapshot.capturedAt = new Date().toISOString();
              snapshot.capturedBy = actor.id;
              snapshot.clientId = client.id;
              payload.funderReport.clinicalSnapshot = snapshot;
              snapshotEvent = { action: capture ? "capture" : "refresh", capturedAt: snapshot.capturedAt, capturedBy: actor.id, version: snapshot.version };
            } else {
              // Ordinary profile/report saves cannot replace or backfill clinical context.
              payload.funderReport.clinicalSnapshot = previousSnapshot;
            }
          }
          if (reportOnly) {
            if (previousReport.metadata?.draftStatus === "finalized") {
              throw Object.assign(new Error("This report was finalized. Its saved text is preserved."), { status: 409 });
            }
            client.profile = { ...client.profile, funderReport: sanitizeFunderReport(payload.funderReport) };
          } else {
            // A form may still hold the profile from before a BCBA saved a phase.
            // Retain authoritative clinical histories, including their annotations.
            const phaseStore = graphPhaseStoreSource(client.profile);
            const managed = Object.entries(phaseStore).filter(([key, lines]) => (key.startsWith("parent:") || key.startsWith("behavior:"))
              && Array.isArray(lines) && lines.some(line => line?.historicalDecision));
            updateClientRecord(client, payload, actor);
            if (managed.length) {
              client.profile.graphPhaseLines = { ...phaseStore, ...client.profile.graphPhaseLines, ...Object.fromEntries(managed) };
            }
            if (!payload.funderReport && Object.keys(previousReport).length) client.profile.funderReport = previousReport;
          }
          const after = clientProfileAuditSnapshot(client);
          logAudit(current, req, actor, "client-profile-updated", {
            clientId: client.id,
            details: {
              before,
              after,
              changes: diffObjects(before, after),
              ...(client.profile.authorizationRevision && { authorizationRevision: client.profile.authorizationRevision }),
              ...(snapshotEvent ? { reportClinicalSnapshot: snapshotEvent } : {})
            }
          });
          return current;
        });
        sendJson(res, 200, updated.clients.find(item => item.id === profileMatch[1]));
      } catch (error) {
        if (!error.status) throw error;
        sendJson(res, error.status, { errors: [error.message] });
      }
      return;
    }

    const serviceLocationCollectionMatch = url.pathname.match(/^\/api\/clients\/([^/]+)\/service-locations$/);
    if (req.method === "POST" && serviceLocationCollectionMatch) {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const actor = currentUser(req, db);
      const client = db.clients.find((item) => item.id === serviceLocationCollectionMatch[1]);
      if (!client) {
        sendJson(res, 404, { errors: ["Client not found."] });
        return;
      }
      if (!canAccessClient(actor, client, db)) {
        sendJson(res, 403, { errors: ["You cannot access this client."] });
        return;
      }
      const payload = await readBody(req);
      const existingLocations = clientServiceLocationRecords(client);
      const now = new Date().toISOString();
      const { location, errors } = sanitizeClientServiceLocation(payload, { now });
      if (errors.length) {
        sendJson(res, 400, { errors });
        return;
      }
      location.id = crypto.randomUUID();
      location.createdAt = now;
      location.updatedAt = now;
      if (!existingLocations.some((item) => item.isActive !== false)) location.isPrimary = true;
      const nextLocations = location.isPrimary
        ? existingLocations.map((item) => ({ ...item, isPrimary: false }))
        : existingLocations;
      setClientServiceLocationRecords(client, [...nextLocations, location]);
      client.updatedAt = now;
      logAudit(db, req, actor, "client-service-location-created", {
        clientId: client.id,
        details: clientServiceLocationAuditDetails(location)
      });
      await writeDb(db);
      sendJson(res, 201, client);
      return;
    }

    const serviceLocationMatch = url.pathname.match(/^\/api\/clients\/([^/]+)\/service-locations\/([^/]+)$/);
    if (req.method === "PUT" && serviceLocationMatch) {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const actor = currentUser(req, db);
      const client = db.clients.find((item) => item.id === serviceLocationMatch[1]);
      if (!client) {
        sendJson(res, 404, { errors: ["Client not found."] });
        return;
      }
      if (!canAccessClient(actor, client, db)) {
        sendJson(res, 403, { errors: ["You cannot access this client."] });
        return;
      }
      const locations = clientServiceLocationRecords(client);
      const index = locations.findIndex((item) => item.id === serviceLocationMatch[2]);
      if (index < 0) {
        sendJson(res, 404, { errors: ["Service location not found."] });
        return;
      }
      const payload = await readBody(req);
      const now = new Date().toISOString();
      const { location, errors } = sanitizeClientServiceLocation(payload, { current: locations[index], now });
      if (errors.length) {
        sendJson(res, 400, { errors });
        return;
      }
      const nextLocations = locations.map((item, locationIndex) => {
        if (locationIndex === index) return location;
        return location.isPrimary ? { ...item, isPrimary: false } : item;
      });
      setClientServiceLocationRecords(client, nextLocations);
      client.updatedAt = now;
      logAudit(db, req, actor, "client-service-location-updated", {
        clientId: client.id,
        details: clientServiceLocationAuditDetails(location)
      });
      await writeDb(db);
      sendJson(res, 200, client);
      return;
    }

    const serviceLocationActionMatch = url.pathname.match(/^\/api\/clients\/([^/]+)\/service-locations\/([^/]+)\/(deactivate|primary)$/);
    if (req.method === "POST" && serviceLocationActionMatch) {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const actor = currentUser(req, db);
      const client = db.clients.find((item) => item.id === serviceLocationActionMatch[1]);
      if (!client) {
        sendJson(res, 404, { errors: ["Client not found."] });
        return;
      }
      if (!canAccessClient(actor, client, db)) {
        sendJson(res, 403, { errors: ["You cannot access this client."] });
        return;
      }
      const locations = clientServiceLocationRecords(client);
      const index = locations.findIndex((item) => item.id === serviceLocationActionMatch[2]);
      if (index < 0) {
        sendJson(res, 404, { errors: ["Service location not found."] });
        return;
      }
      const action = serviceLocationActionMatch[3];
      if (action === "primary" && locations[index].isActive === false) {
        sendJson(res, 400, { errors: ["An inactive service location cannot be Primary."] });
        return;
      }
      const now = new Date().toISOString();
      const nextLocations = locations.map((item, locationIndex) => {
        if (action === "primary") {
          return { ...item, isPrimary: locationIndex === index, updatedAt: locationIndex === index ? now : item.updatedAt };
        }
        if (locationIndex === index) return { ...item, isActive: false, isPrimary: false, updatedAt: now };
        return item;
      });
      setClientServiceLocationRecords(client, nextLocations);
      client.updatedAt = now;
      const updatedLocation = nextLocations[index];
      logAudit(db, req, actor, action === "primary" ? "client-service-location-primary-set" : "client-service-location-deactivated", {
        clientId: client.id,
        details: clientServiceLocationAuditDetails(updatedLocation)
      });
      await writeDb(db);
      sendJson(res, 200, client);
      return;
    }

    const workflowMatch = url.pathname.match(/^\/api\/clients\/([^/]+)\/workflow$/);
    if (req.method === "PUT" && workflowMatch) {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const payload = await readBody(req);
      const actor = currentUser(req, db);
      const client = db.clients.find((item) => item.id === workflowMatch[1]);
      if (!client) {
        sendJson(res, 404, { errors: ["Client not found."] });
        return;
      }
      if (!canAccessClient(actor, client, db)) {
        sendJson(res, 403, { errors: ["You cannot access this client."] });
        return;
      }
      client.workflowBoard = sanitizeWorkflowBoard(payload.workflowBoard || client.workflowBoard || defaultClinicalWorkflowBoard());
      client.updatedAt = new Date().toISOString();
      logAudit(db, req, actor, "workflow-board-updated", {
        clientId: client.id,
        details: {
          cards: client.workflowBoard.length,
          done: client.workflowBoard.filter((card) => card.status === "done").length
        }
      });
      await writeDb(db);
      sendJson(res, 200, client);
      return;
    }

    const programClinicalMatch = url.pathname.match(/^\/api\/clients\/([^/]+)\/programs\/([^/]+)\/clinical-phase$/);
    if (req.method === "POST" && programClinicalMatch) {
      const db = await readDb();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const actor = currentUser(req, db);
      const client = db.clients.find(item => item.id === programClinicalMatch[1]);
      if (!client || !canAccessClient(actor, client, db)) { sendJson(res, 403, {errors:["You cannot access this client."]}); return; }
      const payload = await readBody(req);
      let result;
      try {
        await mutateSchedulingDb(current => {
          const liveClient = current.clients.find(item => item.id === client.id);
          const liveActor = currentUser(req, current);
          if (!liveClient || !canAccessClient(liveActor, liveClient, current)) throw Object.assign(new Error("You cannot access this client."), {status:403});
          result = applyProgramClinicalAction(current, client.id, programClinicalMatch[2], payload, liveActor);
          logAudit(current, req, liveActor, "program-clinical-action", {clientId:client.id, details:{programId:programClinicalMatch[2],action:payload.action}});
          return current;
        });
        sendJson(res, 200, result);
      } catch (error) { if (!error.status) throw error; sendJson(res, error.status, {errors:[error.message]}); }
      return;
    }

    const graphPhaseLineMatch = url.pathname.match(/^\/api\/clients\/([^/]+)\/graph-phase-lines$/);
    if (["PUT", "POST"].includes(req.method) && graphPhaseLineMatch) {
      const db = await readDb();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const payload = await readBody(req);
      const key = payload.graphKey;
      if (key !== undefined && (typeof key !== "string" || !/^(skill|behavior|parent):.+$/.test(key))) {
        sendJson(res, 400, { errors: ["Invalid graph key."] });
        return;
      }
      try {
        const updated = await mutateSchedulingDb(current => {
          const actor = currentUser(req, current);
          const client = current.clients.find(item => item.id === graphPhaseLineMatch[1]);
          if (!client) throw Object.assign(new Error("Client not found."), { status: 404 });
          if (!["admin", "bcba"].includes(actor?.role) || !canAccessClient(actor, client, current)) {
            throw Object.assign(new Error("You cannot access this client."), { status: 403 });
          }
          if (req.method === "POST") {
            if (key?.startsWith("behavior:")) {
              const record = appendBehaviorPhaseDecision(client, current.sessions, payload, actor);
              if (payload.action === "correct-decision") {
                client.updatedAt = record.corrected.decidedAt;
                logAudit(current, req, actor, "behavior-phase-corrected", { clientId: client.id, details: record });
                return current;
              }
              recordGraphActivity(client, key, payload.sessionContext, actor,
                `recorded a ${record.label} phase decision effective ${record.date}`);
              client.updatedAt = record.decidedAt;
              logAudit(current, req, actor, "behavior-phase-changed", {
                clientId: client.id, details: { graphKey: key, action: payload.action, date: record.date,
                  phaseId: record.id, baselineBefore: record.baselineBefore }
              });
              return current;
            }
            appendParentPhaseDecision(client, current.sessions, payload, actor);
            client.updatedAt = new Date().toISOString();
            logAudit(current, req, actor, "parent-training-phase-changed", {
              clientId: client.id, details: { graphKey: key, action: payload.action, date: payload.date }
            });
            return current;
          }
          const incoming = sanitizeGraphPhaseLines(payload.graphPhaseLines);
          let next = incoming;
          if (key !== undefined) {
            // Scoped editors may have opened on different revisions of the client.
            // Retain the exact saved records outside the graph being edited.
            next = { ...graphPhaseStoreSource(client.profile) };
            if (incoming[key]) next[key] = incoming[key];
            else delete next[key];
          }
          validateManagedPhaseEdit(client, next, key);
          if (payload.activity && key?.startsWith("behavior:")) {
            recordGraphActivity(client, key, payload.activity.sessionContext, actor,
              annotationActivity(graphPhaseStoreSource(client.profile)[key], next[key], payload.activity.markerId));
          }
          client.profile = { ...client.profile, graphPhaseLines: next };
          client.updatedAt = new Date().toISOString();
          logAudit(current, req, actor, "graph-phase-lines-updated", {
            clientId: client.id,
            details: {
              graphCount: Object.keys(next).length,
              phaseLineCount: Object.values(next).reduce((count, lines) => count + (Array.isArray(lines) ? lines.length : 0), 0)
            }
          });
          return current;
        });
        sendJson(res, 200, updated.clients.find(item => item.id === graphPhaseLineMatch[1]));
      } catch (error) {
        if (!error.status) throw error;
        sendJson(res, error.status, { errors: [error.message] });
      }
      return;
    }

    const documentCollectionMatch = url.pathname.match(/^\/api\/clients\/([^/]+)\/documents$/);
    if (req.method === "POST" && documentCollectionMatch) {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const payload = await readBody(req);
      const actor = currentUser(req, db);
      const client = db.clients.find((item) => item.id === documentCollectionMatch[1]);
      if (!client) {
        sendJson(res, 404, { errors: ["Client not found."] });
        return;
      }
      if (!canAccessClient(actor, client, db)) {
        sendJson(res, 403, { errors: ["You cannot access this client."] });
        return;
      }
      const document = await saveClientDocument(client, payload);
      logAudit(db, req, actor, "document-uploaded", {
        clientId: client.id,
        details: { type: document.type, fileName: document.fileName }
      });
      await writeDb(db);
      sendJson(res, 201, document);
      return;
    }

    const documentMatch = url.pathname.match(/^\/api\/clients\/([^/]+)\/documents\/([^/]+)$/);
    if (req.method === "DELETE" && documentMatch) {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const actor = currentUser(req, db);
      const client = db.clients.find((item) => item.id === documentMatch[1]);
      if (!client) {
        sendJson(res, 404, { errors: ["Client not found."] });
        return;
      }
      if (!canAccessClient(actor, client, db)) {
        sendJson(res, 403, { errors: ["You cannot access this client."] });
        return;
      }
      const documents = client.profile?.documents || [];
      const document = documents.find((item) => item.id === documentMatch[2]);
      if (!document) {
        sendJson(res, 404, { errors: ["Document not found."] });
        return;
      }
      client.profile.documents = documents.filter((item) => item.id !== document.id);
      if (document.s3Key && documentStore === "s3") {
        const { deleteS3Object } = await import("./lib/s3-storage.mjs");
        await deleteS3Object(s3Config(), document.s3Key).catch(() => {});
      } else if (document.relativePath) {
        await unlink(join(root, document.relativePath)).catch(() => {});
      }
      client.updatedAt = new Date().toISOString();
      logAudit(db, req, actor, "document-deleted", {
        clientId: client.id,
        details: { before: documentAuditSnapshot(document) }
      });
      await writeDb(db);
      sendJson(res, 200, { ok: true });
      return;
    }

    const planMatch = url.pathname.match(/^\/api\/clients\/([^/]+)\/plan$/);
    const rbtFidelityObservationsMatch = url.pathname.match(/^\/api\/clients\/([^/]+)\/rbt-fidelity-observations$/);
    if (req.method === "POST" && rbtFidelityObservationsMatch) {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const actor = currentUser(req, db);
      const client = db.clients.find((item) => item.id === rbtFidelityObservationsMatch[1]);
      if (!client || !canAccessClient(actor, client, db)) {
        sendJson(res, 403, { errors: ["You cannot access this client."] });
        return;
      }
      const payload = await readBody(req);
      const rbtUserId = String(payload.rbtUserId || "");
      const rbtUser = (db.users || []).find((user) => user.id === rbtUserId && user.role === "rbt" && user.active !== false);
      const assigned = (db.clientUserAssignments || []).some((assignment) => (
        assignment.clientId === client.id && assignment.userId === rbtUserId
      ));
      if (!rbtUser || !assigned) {
        sendJson(res, 400, { errors: ["Select an assigned active RBT for this observation."] });
        return;
      }
      const observationDate = String(payload.observationDate || "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(observationDate)) {
        sendJson(res, 400, { errors: ["Observation date is required."] });
        return;
      }
      const seenAreaIds = new Set();
      const responses = (Array.isArray(payload.responses) ? payload.responses : [])
        .map((response) => ({
          areaId: String(response?.areaId || ""),
          label: String(response?.label || "").trim(),
          response: response?.response === "yes" || response?.response === "no" ? response.response : null
        }))
        .filter((response) => {
          if (!response.areaId || seenAreaIds.has(response.areaId)) return false;
          seenAreaIds.add(response.areaId);
          return true;
        });
      const answered = responses.filter((response) => response.response);
      if (!answered.length) {
        sendJson(res, 400, { errors: ["Answer at least one fidelity checklist item."] });
        return;
      }
      const yesCount = answered.filter((response) => response.response === "yes").length;
      const noCount = answered.length - yesCount;
      const observation = {
        id: crypto.randomUUID(),
        rbtUserId,
        supervisingUserId: actor.id,
        clientId: client.id,
        observationDate,
        responses,
        yesCount,
        noCount,
        answeredCount: answered.length,
        fidelityPercent: Math.round((yesCount / answered.length) * 100),
        writtenFeedback: String(payload.writtenFeedback || "").trim().slice(0, 700),
        relatedSessionId: String(payload.relatedSessionId || ""),
        serviceCode: "97155",
        createdAt: new Date().toISOString()
      };
      client.rbtFidelityObservations = Array.isArray(client.rbtFidelityObservations)
        ? [...client.rbtFidelityObservations, observation]
        : [observation];
      client.updatedAt = observation.createdAt;
      logAudit(db, req, actor, "rbt-fidelity-observation-created", {
        clientId: client.id,
        details: {
          observationId: observation.id,
          rbtUserId,
          relatedSessionId: observation.relatedSessionId,
          fidelityPercent: observation.fidelityPercent
        }
      });
      await writeDb(db);
      sendJson(res, 201, { observation, client });
      return;
    }

    if (req.method === "PUT" && planMatch) {
      const db = await readDb();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const payload = await readBody(req);
      const updated = await mutateSchedulingDb(current => {
        const actor = currentUser(req, current);
        const client = current.clients.find(item => item.id === planMatch[1]);
        if (!client) throw Object.assign(new Error("Client not found."), { status: 404 });
        if (!["admin", "bcba"].includes(actor?.role) || !canAccessClient(actor, client, current)) {
          throw Object.assign(new Error("You cannot access this client."), { status: 403 });
        }
        if (payload.soapEdit) {
          savePlanSoapEdit(client, payload.soapEdit, actor, current, req);
          return current;
        }
        // Older plan clients may echo history, but cannot replace existing records.
        for (const key of ["note97155History", "note97151History"]) {
          if (client[key]?.length && payload[key] && JSON.stringify(payload[key]) !== JSON.stringify(client[key])) {
            throw Object.assign(new Error("Note history changed. Reload before saving."), { status: 409 });
          }
        }
        const before = treatmentPlanAuditSnapshot(client);
        client.domains = sanitizeDomains(payload.domains || client.domains || []);
        const previousProgramIds = new Set((client.programs || []).map(program => program.id));
        client.programs = sanitizePrograms(payload.programs || client.programs || []);
        const creationContext = [...(payload.planChangeLog || [])].reverse().find(change => change.type === "program-added" && !previousProgramIds.has(change.programId) && client.programs.some(program => program.id === change.programId)) || {};
        initializeNewProgramPhases(client, previousProgramIds, {
          sessionId: creationContext.sessionId || "",
          sessionDate: /^\d{4}-\d{2}-\d{2}$/.test(creationContext.sessionDate || creationContext.date || "") ? (creationContext.sessionDate || creationContext.date) : new Date().toISOString().slice(0,10)
        });
        const previousBehaviors = client.behaviors || [];
        client.behaviors = sanitizeBehaviors(payload.behaviors || previousBehaviors, previousBehaviors, actor, { client, sessions: current.sessions });
        client.rbtPerformanceAreas = sanitizeRbtPerformanceAreas(payload.rbtPerformanceAreas || client.rbtPerformanceAreas || []);
        // Clinical actions and plan edits both append to this history.
        const existingLog = client.planChangeLog || [];
        const savedIds = new Set(existingLog.map(entry => entry.id));
        const additions = sanitizePlanChangeLog((payload.planChangeLog || []).filter(entry => !savedIds.has(entry.id)));
        for (const change of additions) {
          if (change.type !== "behavior-objectives-updated") continue;
          const behavior = client.behaviors.find(item => item.id === change.behaviorId);
          if (!behavior) continue;
          const previous = previousBehaviors.find(item => item.id === behavior.id);
          change.behaviorName = behavior.name;
          change.behaviorActivity = objectiveActivity(previous?.reductionObjectives, behavior.reductionObjectives);
        }
        client.planChangeLog = [...existingLog, ...additions];
        // Support initial imports from legacy clients. Ordinary plan writes leave notes untouched.
        for (const code of ["97151", "97155"]) {
          const field = "note" + code;
          const key = field + "History";
          if (client[key]?.length || client[field] || (!payload[key]?.length && !payload[field])) continue;
          const history = sanitizeNoteHistoryEntries(payload[key], code);
          const raw = String(payload[field] || "").trim();
          if (!history.length && raw) {
            history.push(createNoteHistoryEntry(code, raw, {
              date: (code === "97151" && client.profile?.assessment?.date) || client.planUpdatedAt || client.updatedAt || client.createdAt
            }));
          }
          client[key] = history;
          client[field] = history[0]?.note || "";
        }
        client.planUpdatedAt = new Date().toISOString();
        const after = treatmentPlanAuditSnapshot(client);
        logAudit(current, req, actor, "treatment-plan-updated", {
          clientId: client.id,
          details: {
            before: before.summary,
            after: after.summary,
            changes: treatmentPlanChanges(before, after)
          }
        });
        return current;
      });
      sendJson(res, 200, updated.clients.find(item => item.id === planMatch[1]));
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/sessions") {
      const db = await readDbWithUsers();
      const user = currentUser(req, db);
      if (!user) {
        sendJson(res, 401, { errors: ["Not signed in."] });
        return;
      }
      const payload = await readBody(req);
      if (!["admin", "bcba", "rbt"].includes(user.role)) {
        sendJson(res, 403, { errors: ["Your role cannot create sessions."] });
        return;
      }
      if (user.role === "rbt" && payload.serviceType === "parent-training") {
        sendJson(res, 403, { errors: ["RBT users can only enter 97153 sessions."] });
        return;
      }
      const client = db.clients.find((item) => item.id === payload.clientId);
      if (!client || !canAccessClient(user, client, db)) {
        sendJson(res, 403, { errors: ["You cannot create sessions for this client."] });
        return;
      }
      const { errors, session } = validateSession(payload, db);
      if (errors.length) {
        sendJson(res, 400, { errors });
        return;
      }
      db.sessions.unshift(session);
      logAudit(db, req, user, "session-created", {
        clientId: session.clientId,
        details: { serviceType: session.serviceType, date: session.date }
      });
      await writeDb(db);
      sendJson(res, 201, session);
      return;
    }

    const correction = url.pathname.match(/^\/api\/clients\/([^/]+)\/behaviors\/([^/]+)\/measurement-correction$/);
    if (correction && ["GET", "POST"].includes(req.method)) {
      const db = await readDbWithUsers();
      const roles = ["admin", "bcba"];
      if (!requireRole(req, res, db, roles)) return;
      const clientId = decodeURIComponent(correction[1]), behaviorId = decodeURIComponent(correction[2]);
      const allowed = (state, actor) => {
        const client = state.clients.find(item => item.id === clientId);
        return roles.includes(actor?.role) && canAccessClient(actor, client, state)
          && client.behaviors?.some(item => item.id === behaviorId);
      };
      if (!allowed(db, currentUser(req, db))) return sendJson(res, 403, { errors: ["Behavior unavailable."] });
      if (req.method === "GET") {
        res.setHeader("Cache-Control", "no-store");
        return sendJson(res, 200, { batches: measurementReviews(db, clientId, behaviorId).map(item => item.review) });
      }
      const { batchId, revision, rowIds, confirmed } = await readBody(req);
      if (confirmed !== true || !Array.isArray(rowIds) || !rowIds.length || new Set(rowIds).size !== rowIds.length) {
        return sendJson(res, 400, { errors: ["Select and confirm the observations recorded as frequency counts."] });
      }
      try {
        await mutateSchedulingDb(current => {
          const actor = currentUser(req, current);
          if (!allowed(current, actor)) throw Object.assign(new Error("Access denied."), { status: 403 });
          const match = measurementReviews(current, clientId, behaviorId).find(item => item.review.batchId === batchId);
          const selected = new Set(rowIds);
          const records = match?.records.filter(r => selected.has(r.entry.historicalImportRowId));
          if (!match || match.review.revision !== revision || records.length !== selected.size) {
            throw Object.assign(new Error("Selection unavailable or changed. Reopen the batch review."), { status: 409 });
          }
          for (const { entry } of records) entry.historicalImportMeasurementType = "frequency";
          logAudit(current, req, actor, measurementCorrectionAction, { clientId, details: {
            behaviorId, batchId, revision, from: "percentage", to: "frequency", rowIds
          } });
          return current;
        });
      } catch (error) {
        if (![403, 409].includes(error.status)) throw error;
        return sendJson(res, error.status, { errors: [error.message] });
      }
      return sendJson(res, 200, { corrected: rowIds.length });
    }

    if (req.method === "GET" && url.pathname === "/api/historical-imports") {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const actor = currentUser(req, db);
      const clientId = String(url.searchParams.get("clientId") || "");
      const batches = visibleHistoricalImportBatches(db, actor)
        .filter((batch) => !clientId || batch.clientId === clientId);
      sendJson(res, 200, { historicalImportBatches: batches });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/historical-imports") {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const actor = currentUser(req, db);
      const payload = await readBody(req);
      const client = db.clients.find((item) => item.id === payload.clientId);
      if (!client || !canAccessClient(actor, client, db)) {
        sendJson(res, 403, { errors: ["You cannot import historical data for this client."] });
        return;
      }
      const dataType = normalizeHistoricalImportDataType(payload.dataType);
      const duplicateStrategy = ["skip", "replace", "update", "cancel"].includes(payload.duplicateStrategy)
        ? payload.duplicateStrategy
        : "skip";
      const selectedReference = selectedHistoricalImportReference(client, dataType, payload.selectedReference || {});
      if (!dataType) {
        sendJson(res, 400, { errors: ["A valid historical import data type is required."] });
        return;
      }
      if (dataType === "skill" && payload.selectedReference && !selectedReference) {
        sendJson(res, 400, { errors: ["Select a uniquely identified skill target in this client's plan."] });
        return;
      }
      const rows = Array.isArray(payload.rows) ? payload.rows : [];
      const preview = validateHistoricalImportRows({
        client,
        sessions: (db.sessions || []).filter((session) => session.clientId === client.id),
        dataType,
        measurementType: payload.measurementType,
        selectedReference,
        rows,
        duplicateStrategy,
        today: new Date()
      });
      if (!preview.rows.length) {
        sendJson(res, 400, { errors: ["Add at least one historical data row before importing."] });
        return;
      }
      if (preview.summary.measurementConflict) {
        sendJson(res, 400, { errors: ["Resolve measurement conflicts before importing."], preview });
        return;
      }
      if (preview.summary.importableRows === 0) {
        sendJson(res, 400, { errors: ["No valid historical rows are ready to import."], preview });
        return;
      }
      const importedAt = new Date().toISOString();
      const batchId = crypto.randomUUID();
      const createdSessions = new Map();
      const createdSessionIds = [];
      const updatedEntries = [];
      const results = {
        created: 0,
        updated: 0,
        skipped: 0,
        invalid: 0
      };

      preview.rows.forEach((previewRow) => {
        if (previewRow.errors.length || !previewRow.commitShape) {
          results.invalid += 1;
          return;
        }
        if (previewRow.commitAction === "skip") {
          results.skipped += 1;
          return;
        }
        const row = previewRow.commitShape;
        const metadata = {
          batchId,
          rowId: crypto.randomUUID(),
          measurementType: row.measurementType
        };
        if (previewRow.commitAction === "update" && previewRow.existingDuplicate?.sessionId) {
          const existingSession = db.sessions.find((session) => session.id === previewRow.existingDuplicate.sessionId);
          const existingEntry = existingSession ? findHistoricalImportDuplicateEntry(existingSession, row) : null;
          if (existingSession && existingEntry) {
            updatedEntries.push({
              sessionId: existingSession.id,
              snapshot: cloneImportEntrySnapshot(
                existingEntry.kind === "skill" ? existingEntry.target : existingEntry.kind === "behavior" ? existingEntry.behavior : existingEntry.goal,
                existingEntry.kind,
                existingEntry.program?.programId || row.programId || ""
              ),
              previousUpdatedAt: existingSession.updatedAt || existingSession.createdAt || ""
            });
            updateHistoricalImportEntry(existingEntry, row, metadata);
            existingSession.updatedAt = importedAt;
            results.updated += 1;
            return;
          }
        }

        const baseGroupKey = [
          row.date,
          historicalImportServiceType(row.dataType),
          row.setting || "Historical import"
        ].join("::");
        const groupKey = previewRow.commitAction === "keep-both"
          ? `${baseGroupKey}::${previewRow.rowNumber}`
          : baseGroupKey;
        let session = createdSessions.get(groupKey);
        if (!session) {
          session = createHistoricalImportSession({ client, actor, row, batchId, importedAt });
          createdSessions.set(groupKey, session);
          createdSessionIds.push(session.id);
        }
        applyHistoricalImportRowToSession(session, row, metadata);
        results.created += 1;
      });

      db.sessions.unshift(...[...createdSessions.values()]);
      db.historicalImportBatches = db.historicalImportBatches || [];
      db.historicalImportBatches.unshift({
        id: batchId,
        clientId: client.id,
        clientName: client.name || "",
        agency: normalizeAgency(client.agency),
        dataType,
        measurementType: payload.measurementType || "",
        selectedReferenceId: selectedReference?.id || "",
        selectedReferenceLabel: selectedReference?.label || "",
        duplicateStrategy,
        importedAt,
        importedBy: actor.id,
        importedByName: actor.name || actor.username || "",
        rowCount: preview.summary.totalRows,
        importableRows: preview.summary.importableRows,
        skippedRows: results.skipped,
        invalidRows: results.invalid,
        createdSessionIds,
        updatedEntries,
        resultCounts: results,
        status: "committed"
      });
      logAudit(db, req, actor, "historical-import-committed", {
        clientId: client.id,
        details: {
          batchId,
          dataType,
          rowCount: preview.summary.totalRows,
          created: results.created,
          updated: results.updated,
          skipped: results.skipped,
          invalid: results.invalid
        }
      });
      await writeDb(db);
      sendJson(res, 201, {
        ok: true,
        batchId,
        results,
        createdSessionIds,
        preview
      });
      return;
    }

    const historicalImportMatch = url.pathname.match(/^\/api\/historical-imports\/([^/]+)$/);
    if (req.method === "DELETE" && historicalImportMatch) {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const actor = currentUser(req, db);
      const batch = (db.historicalImportBatches || []).find((item) => item.id === historicalImportMatch[1]);
      if (!batch) {
        sendJson(res, 404, { errors: ["Historical import batch not found."] });
        return;
      }
      const client = db.clients.find((item) => item.id === batch.clientId);
      if (!client || !canAccessClient(actor, client, db)) {
        sendJson(res, 403, { errors: ["You cannot rollback this historical import batch."] });
        return;
      }
      if (batch.status === "rolled_back") {
        sendJson(res, 400, { errors: ["This historical import batch has already been rolled back."] });
        return;
      }
      const createdSessionIds = new Set(batch.createdSessionIds || []);
      if ((db.sessions || []).some(session => createdSessionIds.has(session.id)
        && (session.parentGoals || []).some(goal => goal.historicalImportBatchId && goal.historicalImportBatchId !== batch.id))) {
        sendJson(res, 409, { errors: ["A later import corrected a caregiver observation in this batch. Review and undo the later correction first."] });
        return;
      }
      db.sessions = (db.sessions || []).filter((session) => !createdSessionIds.has(session.id));
      (batch.updatedEntries || []).slice().reverse().forEach((entry) => {
        const session = db.sessions.find((item) => item.id === entry.sessionId);
        if (!session) return;
        restoreHistoricalImportEntry(session, entry.snapshot, batch.id, client);
        session.updatedAt = entry.previousUpdatedAt || new Date().toISOString();
      });
      batch.status = "rolled_back";
      batch.rolledBackAt = new Date().toISOString();
      batch.rolledBackBy = actor.id;
      batch.rolledBackByName = actor.name || actor.username || "";
      logAudit(db, req, actor, "historical-import-rolled-back", {
        clientId: client.id,
        details: {
          batchId: batch.id,
          dataType: batch.dataType,
          removedSessions: (batch.createdSessionIds || []).length,
          restoredEntries: (batch.updatedEntries || []).length
        }
      });
      await writeDb(db);
      sendJson(res, 200, { ok: true, batchId: batch.id });
      return;
    }

    const sessionMatch = url.pathname.match(/^\/api\/sessions\/([^/]+)$/);
    if (req.method === "DELETE" && sessionMatch) {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin", "bcba"])) return;
      const actor = currentUser(req, db);
      const session = db.sessions.find((item) => item.id === sessionMatch[1]);
      const sessionClient = session && db.clients.find((item) => item.id === session.clientId);
      if (session && (!sessionClient || !canAccessClient(actor, sessionClient, db))) {
        sendJson(res, 403, { errors: ["You cannot access this session."] });
        return;
      }
      const originalLength = db.sessions.length;
      db.sessions = db.sessions.filter((item) => item.id !== sessionMatch[1]);
      if (db.sessions.length === originalLength) {
        sendJson(res, 404, { errors: ["Session not found."] });
        return;
      }
      logAudit(db, req, actor, "session-deleted", {
        clientId: session?.clientId,
        details: { serviceType: session?.serviceType || "97153", date: session?.date || "" }
      });
      await writeDb(db);
      sendJson(res, 200, { ok: true });
      return;
    }

    const targetPointMatch = url.pathname.match(/^\/api\/sessions\/([^/]+)\/targets\/([^/]+)\/([^/]+)$/);
    if (req.method === "DELETE" && targetPointMatch) {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin", "bcba", "rbt"])) return;
      const actor = currentUser(req, db);
      const session = db.sessions.find((item) => item.id === targetPointMatch[1]);
      if (!session) {
        sendJson(res, 404, { errors: ["Session not found."] });
        return;
      }
      const client = db.clients.find((item) => item.id === session.clientId);
      if (!client || !canAccessClient(actor, client, db)) {
        sendJson(res, 403, { errors: ["You cannot access this client."] });
        return;
      }
      const [, sessionId, programId, targetId] = targetPointMatch;
      const result = removeTargetPointFromSession(session, programId, targetId);
      if (!result.removed) {
        sendJson(res, 404, { errors: ["Target data point not found."] });
        return;
      }
      Object.assign(session, result.session, { updatedAt: new Date().toISOString() });
      logAudit(db, req, actor, "session-target-data-deleted", {
        clientId: session.clientId,
        details: { sessionId, programId, targetId, date: session.date, serviceType: session.serviceType || "97153" }
      });
      await writeDb(db);
      sendJson(res, 200, session);
      return;
    }

    const behaviorPointMatch = url.pathname.match(/^\/api\/sessions\/([^/]+)\/behaviors\/([^/]+)$/);
    if (req.method === "DELETE" && behaviorPointMatch) {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin", "bcba", "rbt"])) return;
      const actor = currentUser(req, db);
      const session = db.sessions.find((item) => item.id === behaviorPointMatch[1]);
      if (!session) {
        sendJson(res, 404, { errors: ["Session not found."] });
        return;
      }
      const client = db.clients.find((item) => item.id === session.clientId);
      if (!client || !canAccessClient(actor, client, db)) {
        sendJson(res, 403, { errors: ["You cannot access this client."] });
        return;
      }
      const [, sessionId, behaviorId] = behaviorPointMatch;
      const result = removeBehaviorPointFromSession(session, behaviorId);
      if (!result.removed) {
        sendJson(res, 404, { errors: ["Behavior data point not found."] });
        return;
      }
      Object.assign(session, result.session, { updatedAt: new Date().toISOString() });
      logAudit(db, req, actor, "session-behavior-data-deleted", {
        clientId: session.clientId,
        details: { sessionId, behaviorId, date: session.date, serviceType: session.serviceType || "97153" }
      });
      await writeDb(db);
      sendJson(res, 200, session);
      return;
    }

    const parentGoalPointMatch = url.pathname.match(/^\/api\/sessions\/([^/]+)\/parent-goals\/([^/]+)\/([^/]+)$/);
    if (req.method === "DELETE" && parentGoalPointMatch) {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin", "bcba", "rbt"])) return;
      const actor = currentUser(req, db);
      const session = db.sessions.find((item) => item.id === parentGoalPointMatch[1]);
      if (!session) {
        sendJson(res, 404, { errors: ["Session not found."] });
        return;
      }
      const client = db.clients.find((item) => item.id === session.clientId);
      if (!client || !canAccessClient(actor, client, db)) {
        sendJson(res, 403, { errors: ["You cannot access this client."] });
        return;
      }
      const [, sessionId, encodedGoalName, encodedTargetName] = parentGoalPointMatch;
      const goalName = decodeURIComponent(encodedGoalName);
      const targetName = decodeURIComponent(encodedTargetName);
      const result = removeParentGoalPointFromSession(session, goalName, targetName, url.searchParams.get("observationKey"));
      if (result.ambiguous) {
        sendJson(res, 409, { errors: ["Multiple caregiver observations match. Select a uniquely identified observation."] });
        return;
      }
      if (!result.removed) {
        sendJson(res, 404, { errors: ["Caregiver-training data point not found."] });
        return;
      }
      Object.assign(session, result.session, { updatedAt: new Date().toISOString() });
      logAudit(db, req, actor, "session-parent-goal-data-deleted", {
        clientId: session.clientId,
        details: { sessionId, goalName, targetName, date: session.date, serviceType: session.serviceType || "parent-training" }
      });
      await writeDb(db);
      sendJson(res, 200, session);
      return;
    }

    const noteMatch = url.pathname.match(/^\/api\/sessions\/([^/]+)\/note$/);
    if (req.method === "PUT" && noteMatch) {
      const db = await readDbWithUsers();
      if (!requireRole(req, res, db, ["admin", "bcba", "rbt"])) return;
      const payload = await readBody(req);
      const actor = currentUser(req, db);
      const session = db.sessions.find((item) => item.id === noteMatch[1]);
      if (!session) {
        sendJson(res, 404, { errors: ["Session not found."] });
        return;
      }
      const client = db.clients.find((item) => item.id === session.clientId);
      if (!client || !canAccessClient(actor, client, db)) {
        sendJson(res, 403, { errors: ["You cannot access this client."] });
        return;
      }
      const before = soapNoteAuditSnapshot(session);
      const action = String(payload.action || (payload.finalized ? "finalize" : "save-draft"));
      const isLocked = Boolean(session.finalized) || ["finalized", "amended"].includes(String(session.noteStatus || "").toLowerCase());
      if (isLocked && action !== "amend") {
        sendJson(res, 409, { errors: ["Finalized SOAP notes require the amendment workflow."] });
        return;
      }
      const validationErrors = validateSoapNotePayload(payload);
      if (validationErrors.length) {
        sendJson(res, 400, { errors: validationErrors });
        return;
      }
      if (action === "amend" && !String(payload.amendmentReason || "").trim()) {
        sendJson(res, 400, { errors: ["Amendment reason is required."] });
        return;
      }
      const now = new Date().toISOString();
      const beforeFinalizedSnapshot = session.finalizedSnapshot || {
        soapNote: String(session.soapNote || ""),
        date: String(session.date || ""),
        startTime: String(session.startTime || ""),
        endTime: String(session.endTime || ""),
        setting: String(session.setting || ""),
        caregiverPresent: Boolean(session.caregiverPresent),
        rbtPresent: Boolean(session.rbtPresent),
        providerSignature: String(session.providerSignature || ""),
        providerCredential: String(session.providerCredential || ""),
        signatureDate: String(session.signatureDate || ""),
        finalizedAt: String(session.finalizedAt || ""),
        finalizedBy: String(session.finalizedBy || "")
      };
      applySoapNotePayload(session, payload);
      if (action === "finalize") {
        session.finalized = true;
        session.noteStatus = "finalized";
        session.finalizedAt = session.finalizedAt || now;
        session.finalizedBy = actor.id;
        session.signatureDate = String(payload.signatureDate || now.slice(0, 10)).slice(0, 10);
        session.finalizedSnapshot = session.finalizedSnapshot || {
          soapNote: String(session.soapNote || ""),
          date: String(session.date || ""),
          startTime: String(session.startTime || ""),
          endTime: String(session.endTime || ""),
          setting: String(session.setting || ""),
          caregiverPresent: Boolean(session.caregiverPresent),
          rbtPresent: Boolean(session.rbtPresent),
          providerSignature: String(session.providerSignature || ""),
          providerCredential: String(session.providerCredential || ""),
          signatureDate: session.signatureDate,
          finalizedAt: session.finalizedAt,
          finalizedBy: session.finalizedBy
        };
      } else if (action === "amend") {
        session.finalized = true;
        session.noteStatus = "amended";
        session.amendedAt = now;
        session.amendedBy = actor.id;
        session.signatureDate = String(payload.signatureDate || now.slice(0, 10)).slice(0, 10);
        session.finalizedSnapshot = beforeFinalizedSnapshot;
        session.amendments = [
          ...(Array.isArray(session.amendments) ? session.amendments : []),
          {
            id: crypto.randomUUID(),
            reason: String(payload.amendmentReason || "").trim(),
            amendedAt: now,
            amendedBy: actor.id,
            before: beforeFinalizedSnapshot,
            after: {
              soapNote: String(session.soapNote || ""),
              date: String(session.date || ""),
              startTime: String(session.startTime || ""),
              endTime: String(session.endTime || ""),
              setting: String(session.setting || ""),
              caregiverPresent: Boolean(session.caregiverPresent),
              rbtPresent: Boolean(session.rbtPresent),
              providerSignature: String(session.providerSignature || ""),
              providerCredential: String(session.providerCredential || ""),
              signatureDate: String(session.signatureDate || "")
            }
          }
        ];
      } else {
        session.finalized = false;
        session.noteStatus = "draft";
        session.lastSavedAt = now;
        session.lastSavedBy = actor.id;
      }
      session.updatedAt = new Date().toISOString();
      const auditAction = action === "amend"
        ? "soap-note-amended"
        : (action === "finalize" ? "soap-note-finalized" : "soap-note-draft-saved");
      logAudit(db, req, actor, auditAction, {
        clientId: session.clientId,
        details: {
          sessionId: session.id,
          date: session.date,
          serviceType: session.serviceType || "97153",
          amendmentReason: action === "amend" ? String(payload.amendmentReason || "").trim() : "",
          before,
          after: soapNoteAuditSnapshot(session)
        }
      });
      await writeDb(db);
      sendJson(res, 200, session);
      return;
    }

    await serveStatic(req, res);
  } catch (error) {
    if ([403, 404, 409].includes(error.status)) {
      sendJson(res, error.status, { errors: [error.message] });
      return;
    }
    if (isDatabaseTlsError(error)) {
      console.error("Database TLS configuration error", { code: error?.code || null });
      sendJson(res, 503, {
        code: "DATABASE_UNAVAILABLE",
        errors: ["Secure database connection is temporarily unavailable. Please contact your administrator if this continues."]
      });
      return;
    }
    sendJson(res, 500, { errors: [error.message || "Unexpected server error."] });
  }
  });
}

const shouldAutostartServer = process.env.ABA_DISABLE_AUTOSTART !== "1";
if (shouldAutostartServer) {
  const server = createAppServer();
  server.listen(port, host, () => {
    console.log(`ABA practice MVP running at http://localhost:${port}`);
  });
}

function ensureDefaultUsers(db) {
  if (Array.isArray(db.users) && db.users.length) return false;
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_STARTER_USERS !== "true") {
    throw new Error("No production users found. Migrate or create admin users before starting with NODE_ENV=production.");
  }
  db.users = [
    defaultUser("admin", "Admin User", "admin", "admin123"),
    defaultUser("bcba", "BCBA User", "bcba", "bcba123"),
    defaultUser("rbt", "RBT User", "rbt", "rbt123"),
    defaultUser("readonly", "Read Only User", "read-only", "readonly123")
  ];
  return true;
}

function defaultUser(username, name, role, password) {
  const email = looksLikeEmail(username) ? normalizeEmail(username) : `${username}@local.test`;
  return {
    id: `user-${username}`,
    username,
    email,
    name,
    role,
    agency: DEFAULT_AGENCY,
    isMasterAdmin: role === "admin",
    passwordHash: hashPassword(password),
    active: true,
    mfaEnabled: false,
    mfaSecretEncrypted: "",
    mfaRecoveryCodeHashes: [],
    mfaEnrolledAt: "",
    lastLoginAt: "",
    createdAt: new Date().toISOString()
  };
}

function createUserRecord(payload, existingUsers, actor = null) {
  const username = String(payload.username || "").trim().toLowerCase();
  const email = normalizeEmail(payload.email);
  const name = text(payload.name);
  const password = String(payload.password || "");
  const role = validRole(payload.role);
  const agency = DEFAULT_AGENCY;
  const allowMasterAdmin = isMasterAdmin(actor) && role === "admin" && Boolean(payload.isMasterAdmin);
  if (!username) throw new Error("Username is required.");
  if (!name) throw new Error("Name is required.");
  if (!email) throw new Error("Verification email is required.");
  if (!looksLikeEmail(email)) throw new Error("Verification email must be a valid email address.");
  if (password.length < 6) throw new Error("Password must be at least 6 characters.");
  if (existingUsers.some((user) => user.username === username)) {
    throw new Error("That username already exists.");
  }
  if (existingUsers.some((existing) => normalizeEmail(existing.email) === email)) {
    throw new Error("That verification email is already assigned to another user.");
  }
  return {
    id: `user-${uniqueSlug(username, "user", existingUsers.map((user) => user.id))}`,
    username,
    email,
    name,
    role,
    agency,
    isMasterAdmin: allowMasterAdmin,
    passwordHash: hashPassword(password),
    active: true,
    mfaEnabled: false,
    mfaSecretEncrypted: "",
    mfaRecoveryCodeHashes: [],
    mfaEnrolledAt: "",
    lastLoginAt: "",
    createdAt: new Date().toISOString()
  };
}

function updateUserRecord(user, payload, actor, existingUsers = []) {
  const name = text(payload.name);
  const email = normalizeEmail(payload.email);
  if (!name) throw new Error("Name is required.");
  if (!email) throw new Error("Verification email is required.");
  if (!looksLikeEmail(email)) throw new Error("Verification email must be a valid email address.");
  if (existingUsers.some((existing) => existing.id !== user.id && normalizeEmail(existing.email) === email)) {
    throw new Error("That verification email is already assigned to another user.");
  }
  user.name = name;
  user.email = email;
  user.role = validRole(payload.role);
  user.agency = normalizeAgency(user.agency);
  user.isMasterAdmin = user.role === "admin" && isMasterAdmin(actor) ? Boolean(payload.isMasterAdmin) : false;
  user.active = Boolean(payload.active);
  if (!existingUsers.some((item) => item.id !== user.id && item.role === "admin" && item.active !== false && item.isMasterAdmin)
    && !(user.role === "admin" && user.active !== false && user.isMasterAdmin)) {
    throw new Error("At least one active master admin is required.");
  }
  if (payload.password) {
    const password = String(payload.password);
    if (password.length < 6) throw new Error("Password must be at least 6 characters.");
    user.passwordHash = hashPassword(password);
    user.passwordUpdatedAt = new Date().toISOString();
  }
  user.updatedAt = new Date().toISOString();
}

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function looksLikeEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || "").trim());
}

function validRole(role) {
  return ["admin", "bcba", "rbt", "read-only"].includes(role) ? role : "rbt";
}

function normalizeAgency(value, fallback = DEFAULT_AGENCY) {
  const agency = text(value);
  return AGENCIES.includes(agency) ? agency : fallback;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [, salt, hash] = String(stored || "").split(":");
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  return crypto.timingSafeEqual(Buffer.from(hash, "hex"), candidate);
}

function requiresMfa(user) {
  return mfaFeatureEnabled() && ["admin", "bcba", "rbt", "read-only"].includes(user?.role);
}

function userVerificationEmail(user) {
  const directEmail = normalizeEmail(user?.email);
  if (directEmail) return directEmail;
  return looksLikeEmail(user?.username) ? normalizeEmail(user.username) : "";
}

function maskEmail(email) {
  const normalized = normalizeEmail(email);
  const [localPart, domain = ""] = normalized.split("@");
  if (!localPart || !domain) return "";
  const prefix = localPart.length <= 2 ? localPart[0] || "*" : localPart.slice(0, 2);
  return `${prefix}${"*".repeat(Math.max(localPart.length - prefix.length, 1))}@${domain}`;
}

function newVerificationCode() {
  const min = 10 ** (VERIFICATION_CODE_LENGTH - 1);
  const max = (10 ** VERIFICATION_CODE_LENGTH) - 1;
  return String(crypto.randomInt(min, max + 1));
}

function verificationEmailConfig() {
  const host = String(process.env.SMTP_HOST || "").trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const user = String(process.env.SMTP_USER || "").trim();
  const pass = String(process.env.SMTP_PASSWORD || "").trim();
  const from = String(process.env.SMTP_FROM || "").trim();
  if (host && port && user && pass && from) {
    return {
      mode: "smtp",
      host,
      port,
      secure: String(process.env.SMTP_SECURE || "").trim() === "true" || port === 465,
      user,
      pass,
      from
    };
  }
  if (isVerificationDebugEnabled()) {
    return { mode: "debug", from: "debug@local.test" };
  }
  return null;
}

function isVerificationDebugEnabled() {
  if (process.env.NODE_ENV === "production") return false;
  const explicitSetting = String(process.env.EMAIL_VERIFICATION_DEBUG_CODES || "").trim().toLowerCase();
  if (explicitSetting === "true") return true;
  if (explicitSetting === "false") return false;
  return true;
}

async function loadEmailModule() {
  if (!emailModulePromise) {
    emailModulePromise = import("nodemailer").catch((error) => {
      console.error("Email dependency unavailable", { message: error?.message || String(error) });
      emailModulePromise = null;
      throw error;
    });
  }
  return emailModulePromise;
}

async function emailTransport() {
  const config = verificationEmailConfig();
  if (!config || config.mode !== "smtp") {
    throw new Error("Verification email is not configured.");
  }
  if (!emailTransportPromise) {
    emailTransportPromise = loadEmailModule().then((module) => module.default.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: {
        user: config.user,
        pass: config.pass
      }
    }));
  }
  return emailTransportPromise;
}

export function acceptedVerificationDelivery(info, email) {
  const target = normalizeEmail(email);
  const accepted = Array.isArray(info?.accepted)
    ? info.accepted.map((entry) => normalizeEmail(entry)).filter(Boolean)
    : [];
  const rejected = Array.isArray(info?.rejected)
    ? info.rejected.map((entry) => normalizeEmail(entry)).filter(Boolean)
    : [];
  if (!accepted.length) return false;
  if (target && rejected.includes(target)) return false;
  if (!target) return accepted.length > 0;
  return accepted.includes(target) || accepted.length > 0;
}

export function drainVerificationDebugDeliveries() {
  const deliveries = [...verificationDebugDeliveries];
  verificationDebugDeliveries.length = 0;
  return deliveries;
}

async function deliverVerificationCode(user, email, code) {
  const config = verificationEmailConfig();
  if (!config) {
    throw new Error("Verification email is not configured.");
  }
  if (config.mode === "debug") {
    verificationDebugDeliveries.push({
      username: user.username,
      email,
      code
    });
    return { debugCode: code };
  }
  const transport = await emailTransport();
  const info = await transport.sendMail({
    from: config.from,
    to: email,
    subject: "Your Triumph Workspace verification code",
    text: `Your verification code is ${code}. It expires in ${Math.round(VERIFICATION_CODE_TTL_SECONDS / 60)} minutes.`,
    html: `<p>Your verification code is <strong>${code}</strong>.</p><p>It expires in ${Math.round(VERIFICATION_CODE_TTL_SECONDS / 60)} minutes.</p>`
  });
  if (!acceptedVerificationDelivery(info, email)) {
    const error = new Error("We couldn't deliver a verification email to this address. Please check the email address or contact support.");
    error.code = "VERIFICATION_DELIVERY_FAILED";
    error.deliveryInfo = {
      acceptedCount: Array.isArray(info?.accepted) ? info.accepted.length : 0,
      rejectedCount: Array.isArray(info?.rejected) ? info.rejected.length : 0
    };
    throw error;
  }
  return {
    messageId: info?.messageId || "",
    acceptedCount: Array.isArray(info?.accepted) ? info.accepted.length : 0
  };
}

function ensureUserSecurityDefaults(db) {
  let changed = false;
  db.users = Array.isArray(db.users) ? db.users : [];
  db.users.forEach((user) => {
    if (typeof user.email !== "string") {
      user.email = looksLikeEmail(user.username) ? normalizeEmail(user.username) : "";
      changed = true;
    }
    if (typeof user.mfaEnabled !== "boolean") {
      user.mfaEnabled = false;
      changed = true;
    }
    if (!Array.isArray(user.mfaRecoveryCodeHashes)) {
      user.mfaRecoveryCodeHashes = [];
      changed = true;
    }
    if (typeof user.mfaSecretEncrypted !== "string") {
      user.mfaSecretEncrypted = "";
      changed = true;
    }
    if (typeof user.mfaEnrolledAt !== "string") {
      user.mfaEnrolledAt = "";
      changed = true;
    }
    if (typeof user.lastLoginAt !== "string") {
      user.lastLoginAt = "";
      changed = true;
    }
  });
  return changed;
}

function authFailure(res, status, code, message, extra = {}) {
  if (status === 401) clearAuthCookie(res);
  sendJson(res, status, { code, errors: [message], ...extra });
}

function authServiceUnavailable(res) {
  sendJson(res, 503, {
    code: "AUTH_UNAVAILABLE",
    errors: ["Authentication is temporarily unavailable. Please try again shortly or contact support."]
  });
}

async function startVerificationChallenge(session, user, { isResend = false } = {}) {
  const email = userVerificationEmail(user);
  if (!email) {
    throw new Error("No verification email is configured for this account. Please contact your administrator.");
  }
  if (isResend && Number(session.verificationResendCount || 0) >= VERIFICATION_RESEND_LIMIT) {
    const error = new Error("Too many verification code requests. Please sign in again.");
    error.code = "VERIFICATION_RESEND_LIMIT";
    throw error;
  }
  const code = newVerificationCode();
  session.stage = "pending-mfa-verify";
  session.verificationEmail = email;
  session.verificationEmailMasked = maskEmail(email);
  session.verificationCodeHash = hashPassword(code);
  session.verificationCodeExpiresAt = Date.now() + (VERIFICATION_CODE_TTL_SECONDS * 1000);
  session.verificationAttemptCount = 0;
  session.verificationResendCount = isResend
    ? Number(session.verificationResendCount || 0) + 1
    : 0;
  const delivery = await deliverVerificationCode(user, email, code);
  return {
    mfaRequired: true,
    verificationRequired: true,
    setupRequired: false,
    deliveryMethod: "email",
    destinationMask: session.verificationEmailMasked,
    expiresInSeconds: VERIFICATION_CODE_TTL_SECONDS,
    user: publicUser(user),
    message: `We sent a verification code to ${session.verificationEmailMasked}.`
      + (isVerificationDebugEnabled() && delivery.debugCode ? ` Development code: ${delivery.debugCode}` : "")
  };
}

function isDatabaseTlsError(error) {
  const message = String(error?.message || "").toLowerCase();
  return message.includes("self-signed certificate in certificate chain")
    || message.includes("unable to verify the first certificate")
    || message.includes("unable to get local issuer certificate")
    || message.includes("certificate has expired");
}

function createSessionRecord(userId, stage, extra = {}) {
  const now = Date.now();
  return {
    userId,
    createdAt: now,
    lastSeenAt: now,
    stage,
    ...extra
  };
}

function sanitizeRecoverableDrafts(payload = {}) {
  const intake = typeof payload.intake === "object" && payload.intake ? payload.intake : {};
  const session = typeof payload.session === "object" && payload.session ? payload.session : {};
  return {
    intake: structuredClone(intake),
    session: structuredClone(session),
    preservedAt: new Date().toISOString()
  };
}

function sessionStatus(req, db, { requireAuthenticatedMfa = true, touch = true } = {}) {
  const token = sessionToken(req);
  const session = token ? sessions.get(token) : null;
  if (!session) return { status: "missing" };
  const user = (db.users || []).find((item) => item.id === session.userId && item.active !== false);
  if (!user) {
    sessions.delete(token);
    return { status: "invalid-user" };
  }
  const now = Date.now();
  const maxAgeSeconds = session.stage === "authenticated" ? SESSION_ABSOLUTE_TIMEOUT_SECONDS : MFA_PENDING_TIMEOUT_SECONDS;
  if (now - Number(session.createdAt || 0) > maxAgeSeconds * 1000) {
    sessions.delete(token);
    return { status: "expired", reason: "absolute", user };
  }
  if (session.stage === "authenticated" && now - Number(session.lastSeenAt || 0) > SESSION_INACTIVITY_TIMEOUT_SECONDS * 1000) {
    sessions.delete(token);
    return { status: "expired", reason: "inactive", user };
  }
  if (!mfaFeatureEnabled() && session.stage !== "authenticated") {
    session.stage = "authenticated";
    session.verifiedAt = session.verifiedAt || new Date().toISOString();
  }
  if (touch) session.lastSeenAt = now;
  if (!requireAuthenticatedMfa) {
    return { status: "ok", token, session, user };
  }
  if (session.stage === "pending-email-setup") {
    return { status: "mfa-setup-required", token, session, user };
  }
  if (session.stage === "pending-mfa-setup") {
    return { status: "mfa-setup-required", token, session, user };
  }
  if (session.stage !== "authenticated") {
    return { status: "mfa-required", token, session, user };
  }
  return { status: "ok", token, session, user };
}

function currentUser(req, db) {
  const state = sessionStatus(req, db);
  return state.status === "ok" ? state.user : null;
}

function isMasterAdmin(user) {
  return user?.role === "admin" && user?.isMasterAdmin === true;
}

function userAgency(user) {
  return normalizeAgency(user?.agency);
}

function sessionToken(req) {
  return parseCookies(req.headers.cookie || "").aba_session || "";
}

function parseCookies(cookieHeader) {
  return cookieHeader.split(";").reduce((cookies, part) => {
    const [key, ...value] = part.trim().split("=");
    if (key) cookies[key] = decodeURIComponent(value.join("=") || "");
    return cookies;
  }, {});
}

function requireAuth(req, res, db, state = null) {
  state = state || sessionStatus(req, db);
  if (state.status === "ok") return true;
  if (state.status === "expired") {
    authFailure(res, 401, state.reason === "inactive" ? "SESSION_TIMEOUT" : "SESSION_EXPIRED", "Session expired. Please sign in again.");
    return false;
  }
  if (state.status === "mfa-setup-required") {
    authFailure(res, 401, "VERIFICATION_REQUIRED", "Email verification is required before accessing clinical data.");
    return false;
  }
  if (state.status === "mfa-required") {
    authFailure(res, 401, "VERIFICATION_REQUIRED", "Email verification is required before accessing clinical data.");
    return false;
  }
  authFailure(res, 401, "AUTH_REQUIRED", "Not signed in.");
  return false;
}

function requireRole(req, res, db, roles) {
  const state = sessionStatus(req, db);
  const user = state.status === "ok" ? state.user : null;
  if (!user) return requireAuth(req, res, db);
  if (!roles.includes(user.role)) {
    sendJson(res, 403, { errors: ["Your role cannot perform this action."] });
    return false;
  }
  return true;
}

function canAccessClient(user, client, db) {
  if (!user || !client) return false;
  if (user.role !== "rbt") return true;
  return (db?.clientUserAssignments || []).some((assignment) => (
    assignment.clientId === client.id && assignment.userId === user.id
  ));
}

function visibleClients(db, user) {
  return (db.clients || []).filter((client) => canAccessClient(user, client, db));
}

function visibleSessions(db, user) {
  const clientIds = new Set(visibleClients(db, user).map((client) => client.id));
  return (db.sessions || []).filter((session) => clientIds.has(session.clientId));
}

function visibleAppointments(db, user) {
  return ["admin", "bcba"].includes(user?.role) ? (db.appointments || []) : [];
}

function providerMatchingRequest(payload, db) {
  const request = {
    clientId: String(payload?.clientId || "").trim(),
    cptCode: String(payload?.cptCode || "").trim(),
    serviceLocationId: String(payload?.serviceLocationId || "").trim(),
    date: String(payload?.date || "").trim(),
    startTime: String(payload?.startTime || "").trim(),
    endTime: String(payload?.endTime || "").trim(),
    timezone: String(payload?.timezone || "").trim()
  };
  const errors = [];
  const client = (db.clients || []).find((item) => item.id === request.clientId);
  if (!client) errors.push("Select an existing client.");
  else if (client.status !== "active") errors.push("Client must be active.");
  if (!APPOINTMENT_SERVICE_CODES.has(request.cptCode)) {
    errors.push("Service code must be one of 97151, 97153, 97155, or 97156.");
  }
  const serviceLocation = clientServiceLocationRecords(client)
    .find((item) => item.id === request.serviceLocationId);
  if (!request.serviceLocationId || !serviceLocation || serviceLocation.isActive === false) {
    errors.push("Choose an active service location belonging to the selected client.");
  }
  if (!isValidDateOnly(request.date)) errors.push("Date must be a valid YYYY-MM-DD date.");
  const validStart = /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(request.startTime);
  const validEnd = /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(request.endTime);
  if (!validStart) errors.push("Start time must use HH:MM in 24-hour time.");
  if (!validEnd) errors.push("End time must use HH:MM in 24-hour time.");
  if (validStart && validEnd && request.endTime <= request.startTime) {
    errors.push("End time must be after start time; cross-midnight matching is not supported.");
  }
  if (!isValidIanaTimeZone(request.timezone)) errors.push("Timezone must be a valid IANA timezone.");

  let scheduledStartAt = "";
  let scheduledEndAt = "";
  if (!errors.length) {
    const start = localDateTimeToZonedTimestamp(request.date, request.startTime, request.timezone);
    const end = localDateTimeToZonedTimestamp(request.date, request.endTime, request.timezone);
    errors.push(...start.errors, ...end.errors);
    scheduledStartAt = start.timestamp;
    scheduledEndAt = end.timestamp;
  }
  return { request, client, serviceLocation, scheduledStartAt, scheduledEndAt, errors: [...new Set(errors)] };
}

class RecurringSeriesRequestError extends Error {
  constructor(status, errors) {
    super(errors[0] || "Recurring series request failed.");
    this.status = status;
    this.errors = errors;
  }
}

class AppointmentMutationRequestError extends Error {
  constructor(status, errors, extra = {}) {
    super(errors[0] || "Appointment mutation failed.");
    this.status = status;
    this.errors = errors;
    this.extra = extra;
  }
}

class ProviderAvailabilityRequestError extends Error {
  constructor(status, errors, extra = {}) {
    super(errors[0] || "Provider availability request failed.");
    this.status = status;
    this.errors = errors;
    this.extra = extra;
  }
}

class ProviderZoneRequestError extends Error {
  constructor(status, errors, extra = {}) {
    super(errors[0] || "Provider zone request failed.");
    this.status = status;
    this.errors = errors;
    this.extra = extra;
  }
}

function availabilityProviderSummary(provider) {
  return {
    id: provider.id,
    name: provider.name,
    role: provider.role
  };
}

function availabilityProvider(db, providerUserId) {
  return (db.users || []).find((user) => (
    user.id === String(providerUserId || "").trim()
    && user.active !== false
    && ["bcba", "rbt"].includes(user.role)
  )) || null;
}

function eligibleAvailabilityProviders(db) {
  return (db.users || [])
    .filter((user) => user.active !== false && ["bcba", "rbt"].includes(user.role))
    .map(availabilityProviderSummary)
    .sort((left, right) => (
      String(left.name || "").localeCompare(String(right.name || ""))
      || String(left.id || "").localeCompare(String(right.id || ""))
    ));
}

function providerAvailabilityResponse(profile) {
  return structuredClone(profile);
}

function providerAvailabilityAuditDetails(profile) {
  return {
    availabilityProfileId: profile.id,
    providerUserId: profile.providerUserId,
    effectiveDate: profile.effectiveDate,
    timezone: profile.timezone,
    active: profile.active,
    version: profile.version,
    weeklyBlockCount: Object.values(profile.weeklyAvailability || {})
      .reduce((total, blocks) => total + (Array.isArray(blocks) ? blocks.length : 0), 0)
  };
}

function requireProviderAvailabilityVersion(profile, expectedVersion) {
  const version = Number(expectedVersion);
  if (!Number.isInteger(version) || version < 1) {
    throw new ProviderAvailabilityRequestError(400, ["expectedVersion is required and must be a positive integer."]);
  }
  if (version !== profile.version) {
    throw new ProviderAvailabilityRequestError(409, [
      "Provider availability has changed. Reload it and try again."
    ], { currentVersion: profile.version });
  }
}

function providerZoneResponse(profile) {
  return structuredClone(profile);
}

function providerZoneAuditDetails(profile) {
  return {
    providerZoneProfileId: profile.id,
    providerUserId: profile.providerUserId,
    primaryZone: profile.primaryZone,
    acceptableZoneCount: profile.acceptableZones.length,
    active: profile.active,
    version: profile.version
  };
}

function requireProviderZoneVersion(profile, expectedVersion) {
  const version = Number(expectedVersion);
  if (!Number.isInteger(version) || version < 1) {
    throw new ProviderZoneRequestError(400, ["expectedVersion is required and must be a positive integer."]);
  }
  if (version !== profile.version) {
    throw new ProviderZoneRequestError(409, ["Provider zone preferences have changed. Reload them and try again."], { currentVersion: profile.version });
  }
}

function recurringSeriesRequestFields(payload = {}) {
  const providerUserId = String(payload.providerUserId ?? payload.providerId ?? "").trim();
  const serviceLocationId = String(payload.serviceLocationId ?? payload.locationId ?? "").trim();
  const rows = payload.recurrenceRows ?? payload.rows;
  return {
    clientId: String(payload.clientId || "").trim(),
    serviceCode: String(payload.serviceCode || "").trim(),
    providerUserId,
    serviceLocationId,
    timeZone: String(payload.timeZone || "").trim(),
    startDate: String(payload.startDate || "").trim(),
    endDate: String(payload.endDate || "").trim(),
    rows: Array.isArray(rows) ? rows.map((row) => ({
      weekday: Number(row?.weekday),
      startLocalTime: String(row?.startLocalTime || "").trim(),
      endLocalTime: String(row?.endLocalTime || "").trim()
    })) : rows,
    operationalNote: String(payload.operationalNote || "").trim()
  };
}

function recurringSeriesRequestFingerprint(fields) {
  return crypto.createHash("sha256")
    .update(JSON.stringify(fields))
    .digest("hex");
}

function lastDateInTwelveMonthSeries(startDate) {
  if (!isValidDateOnly(startDate)) return "";
  const [year, month, day] = startDate.split("-").map(Number);
  const anniversary = new Date(Date.UTC(year + 1, month - 1, day));
  anniversary.setUTCDate(anniversary.getUTCDate() - 1);
  return anniversary.toISOString().slice(0, 10);
}

function authoritativeAuthorizationRef(client) {
  const authorization = client?.profile?.authorization || {};
  return sanitizeAppointmentAuthorizationRef({
    number: authorization.number,
    startDate: authorization.startDate,
    endDate: authorization.endDate
  });
}

function recurringSeriesResponse(db, series, appointments, { replayed = false } = {}) {
  const revision = governingRecurringSeriesRevision(series, series.startDate)
    || activeRecurringSeriesRevisions(series)[0];
  const template = revision.template;
  const client = (db.clients || []).find((item) => item.id === series.clientId);
  const providerId = template.providerAssignments[0]?.userId || "";
  const provider = (db.users || []).find((item) => item.id === providerId);
  const location = clientServiceLocationRecords(client).find((item) => item.id === template.locationId);
  return {
    id: series.id,
    version: series.version,
    client: { id: client?.id || "", name: client?.name || "" },
    provider: { id: provider?.id || "", name: provider?.name || "", role: provider?.role || "" },
    serviceCode: template.serviceCode,
    serviceLocation: {
      id: location?.id || template.locationId,
      name: location?.name || template.locationSnapshot.label,
      settingType: location?.settingType || "",
      zone: location?.zone || template.locationSnapshot.zone
    },
    timeZone: series.timeZone,
    startDate: series.startDate,
    endDate: series.endDate,
    recurrenceRows: template.rows,
    appointmentCount: appointments.length,
    appointmentIds: appointments.map((appointment) => appointment.id),
    collisionWarnings: series.creationCollisionWarnings || [],
    schedulingWarnings: series.creationSchedulingWarnings || [],
    createdAt: series.createdAt,
    replayed
  };
}

function previousDateOnly(dateValue) {
  const [year, month, day] = String(dateValue || "").split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day - 1)).toISOString().slice(0, 10);
}

function nextDateOnly(dateValue) {
  const [year, month, day] = String(dateValue || "").split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
}

function appointmentLocalTime(timestamp, timeZone) {
  if (!isExplicitOffsetIsoTimestamp(timestamp) || !isValidIanaTimeZone(timeZone)) return "";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(new Date(timestamp));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.hour}:${values.minute}`;
}

function weekdayForDateOnly(dateValue) {
  if (!isValidDateOnly(dateValue)) return -1;
  const [year, month, day] = dateValue.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function recurringThisAndFutureEligibility(db, appointment) {
  if (!isRecurringOccurrence(appointment)) {
    return { eligible: false, reason: "This appointment is not part of a recurring series." };
  }
  const series = (db.recurringAppointmentSeries || []).find((item) => (
    item.id === appointment.recurrenceSeriesId
  ));
  if (!series || series.status !== "active") {
    return { eligible: false, reason: "The recurring series is not available for future edits." };
  }
  const effectiveDate = String(appointment.originalOccurrenceLocalDate || "");
  const activeRevisions = activeRecurringSeriesRevisions(series);
  const revision = governingRecurringSeriesRevision(series, effectiveDate);
  const revisionIndex = (series.revisions || []).indexOf(revision);
  if (!isValidDateOnly(effectiveDate) || !revision
    || !revision.template?.rows?.some((row) => row.rowId === appointment.recurrenceRowId)) {
    return { eligible: false, reason: "This occurrence does not have a current series anchor.", series };
  }
  if (activeRevisions.indexOf(revision) !== activeRevisions.length - 1) {
    return { eligible: false, reason: "A later series revision already governs future appointments.", series };
  }
  if (effectiveDate === revision.effectiveStartDate) {
    return { eligible: false, reason: "This occurrence begins the current series revision and cannot split it safely.", series };
  }
  const today = appointmentLocalDate(new Date().toISOString(), series.timeZone);
  if (today && effectiveDate < today) {
    return { eligible: false, reason: "Past occurrences cannot start a future-series revision.", series };
  }
  return { eligible: true, reason: "", series, revision, revisionIndex, effectiveDate };
}

function recurringSeriesAppointmentIsProtected(appointment) {
  return appointment.status !== "scheduled"
    || Boolean(appointment.recurrenceException)
    || Boolean(String(appointment.sessionId || appointment.linkedAt || appointment.linkedBy || "").trim());
}

function safeRecurringCollisionWarnings(warnings) {
  return (warnings || []).map(({ type, occurrenceLocalDate }) => ({
    type,
    occurrenceLocalDate
  }));
}

function reconcileRecurringSeriesFutureAppointments({
  db, actor, series, revisedSeries, effectiveDate, operationId, now
}) {
  const expansion = expandActiveRecurringSeries({
    series: revisedSeries,
    startDate: effectiveDate,
    endDate: revisedSeries.endDate
  });
  if (expansion.errors.length) return { status: 400, errors: expansion.errors };
  const desiredById = new Map(expansion.occurrences.map((occurrence) => (
    [occurrence.originalSlotIdentity, occurrence]
  )));
  const templatesByRevisionId = new Map(activeRecurringSeriesRevisions(revisedSeries).map((revision) => (
    [revision.id, revision.template]
  )));
  const existingSeriesAppointments = (db.appointments || []).filter((appointment) => (
    appointment.recurrenceSeriesId === series.id
    && appointment.originalOccurrenceLocalDate >= effectiveDate
  ));
  const existingByOccurrenceId = new Map(existingSeriesAppointments.map((appointment) => (
    [appointment.recurrenceOccurrenceId, appointment]
  )));
  const client = (db.clients || []).find((item) => item.id === series.clientId);
  const impactedAppointments = [];
  let updatedCount = 0;
  let createdCount = 0;
  let cancelledCount = 0;
  let protectedCount = 0;

  for (const appointment of existingSeriesAppointments) {
    if (recurringSeriesAppointmentIsProtected(appointment)) {
      protectedCount += 1;
      continue;
    }
    const desired = desiredById.get(appointment.recurrenceOccurrenceId);
    if (!desired) {
      appointment.status = "cancelled";
      appointment.cancellation = {
        category: "system",
        reason: "recurrence_schedule_change",
        note: "",
        cancelledAt: now,
        cancelledBy: actor.id
      };
      appointment.recurrenceException = {
        type: "removed_by_series",
        baseRevisionId: appointment.recurrenceRevisionId,
        operationId,
        createdAt: now,
        createdBy: actor.id
      };
      appointment.lastSeriesOperationId = operationId;
      appointment.updatedAt = now;
      appointment.updatedBy = actor.id;
      appointment.version += 1;
      cancelledCount += 1;
      impactedAppointments.push(appointment);
      continue;
    }
    const template = templatesByRevisionId.get(desired.recurrenceRevisionId);
    const serviceLocation = clientServiceLocationRecords(client).find((location) => location.id === template?.locationId);
    Object.assign(appointment, {
      serviceCode: template.serviceCode,
      providerAssignments: template.providerAssignments,
      scheduledStartAt: desired.scheduledStartAt,
      scheduledEndAt: desired.scheduledEndAt,
      timeZone: revisedSeries.timeZone,
      settingType: String(serviceLocation?.settingType || "").trim().toLowerCase(),
      locationId: template.locationId,
      locationSnapshot: template.locationSnapshot,
      authorizationRef: template.authorizationRef,
      notes: template.operationalNote,
      recurrenceRevisionId: desired.recurrenceRevisionId,
      lastSeriesOperationId: operationId,
      updatedAt: now,
      updatedBy: actor.id,
      version: appointment.version + 1
    });
    const validationErrors = validateAppointmentRecord(appointment, db, actor);
    if (validationErrors.length) return { status: 400, errors: validationErrors };
    updatedCount += 1;
    impactedAppointments.push(appointment);
  }

  for (const occurrence of expansion.occurrences) {
    if (existingByOccurrenceId.has(occurrence.originalSlotIdentity)) continue;
    const template = templatesByRevisionId.get(occurrence.recurrenceRevisionId);
    const serviceLocation = clientServiceLocationRecords(client).find((location) => location.id === template?.locationId);
    const recurrenceIdentity = sanitizeRecurrenceAppointmentIdentity({
      ...occurrence,
      recurrenceOccurrenceId: occurrence.originalSlotIdentity,
      generationKind: "generated",
      recurrenceException: null,
      lastSeriesOperationId: operationId
    });
    if (recurrenceIdentity.errors.length) return { status: 400, errors: recurrenceIdentity.errors };
    const appointment = {
      id: crypto.randomUUID(),
      agency: series.agency,
      clientId: series.clientId,
      serviceCode: template.serviceCode,
      providerAssignments: template.providerAssignments,
      scheduledStartAt: occurrence.scheduledStartAt,
      scheduledEndAt: occurrence.scheduledEndAt,
      timeZone: revisedSeries.timeZone,
      status: "scheduled",
      settingType: String(serviceLocation?.settingType || "").trim().toLowerCase(),
      locationId: template.locationId,
      locationSnapshot: template.locationSnapshot,
      authorizationRef: template.authorizationRef,
      notes: template.operationalNote,
      ...recurrenceIdentity.identity,
      sessionId: "",
      linkedAt: "",
      linkedBy: "",
      cancellation: null,
      replacesAppointmentId: "",
      replacedByAppointmentId: "",
      createdAt: now,
      createdBy: actor.id,
      updatedAt: now,
      updatedBy: actor.id,
      version: 1
    };
    const validationErrors = validateAppointmentRecord(appointment, db, actor);
    if (validationErrors.length) return { status: 400, errors: validationErrors };
    db.appointments.unshift(appointment);
    existingByOccurrenceId.set(appointment.recurrenceOccurrenceId, appointment);
    createdCount += 1;
    impactedAppointments.push(appointment);
  }

  const impactedIds = new Set(impactedAppointments.map((appointment) => appointment.id));
  const scheduling = appointmentSchedulingValidation(
    db,
    impactedAppointments.filter((appointment) => appointmentStatusBlocksScheduling(appointment.status)),
    { excludedAppointmentIds: [...impactedIds] }
  );
  if (scheduling.errors.length) return { status: 400, errors: scheduling.errors };
  const collisionWarnings = safeRecurringCollisionWarnings(recurringSeriesCollisionWarnings(
    impactedAppointments.filter((appointment) => !["cancelled", "no_show"].includes(appointment.status)),
    (db.appointments || []).filter((appointment) => !impactedIds.has(appointment.id))
  ));
  return {
    counts: { updatedCount, createdCount, cancelledCount, protectedCount },
    collisionWarnings,
    schedulingWarnings: scheduling.warnings
  };
}

function updateRecurringSeriesThisAndFutureOperation(selected, payload, db, actor) {
  const expectedAppointmentVersion = appointmentExpectedAppointmentVersion(payload);
  if (!expectedAppointmentVersion) {
    return { status: 400, errors: ["expectedAppointmentVersion is required and must be a positive integer."] };
  }
  if (expectedAppointmentVersion !== selected.version) {
    return {
      status: 409,
      errors: ["Appointment has changed. Reload it and try again."],
      extra: { currentVersion: selected.version }
    };
  }
  const expectedSeriesVersion = appointmentExpectedSeriesVersion(payload);
  if (!expectedSeriesVersion) {
    return { status: 400, errors: ["expectedSeriesVersion is required and must be a positive integer."] };
  }
  const eligibility = recurringThisAndFutureEligibility(db, selected);
  if (!eligibility.series) {
    return { status: 409, errors: [eligibility.reason || "The recurring series is unavailable."] };
  }
  const { series, revision, revisionIndex, effectiveDate } = eligibility;
  if (expectedSeriesVersion !== series.version) {
    return {
      status: 409,
      errors: ["The recurring series has changed. Reload the appointment and try again."],
      extra: { currentVersion: selected.version }
    };
  }
  if (!eligibility.eligible) return { status: 400, errors: [eligibility.reason] };
  if (payload.timeZone !== undefined && String(payload.timeZone || "").trim() !== series.timeZone) {
    return { status: 400, errors: ["The recurring series time zone cannot be changed."] };
  }

  const candidateResult = updateAppointmentRecord(selected, payload, db, actor, { skipSchedulingValidation: true });
  if (candidateResult.errors.length) return { status: 400, errors: candidateResult.errors };
  const candidate = candidateResult.appointment;
  const selectedLocalDate = appointmentLocalDate(candidate.scheduledStartAt, series.timeZone);
  const endLocalDate = appointmentLocalDate(candidate.scheduledEndAt, series.timeZone);
  const startLocalTime = appointmentLocalTime(candidate.scheduledStartAt, series.timeZone);
  const endLocalTime = appointmentLocalTime(candidate.scheduledEndAt, series.timeZone);
  if (!selectedLocalDate || selectedLocalDate !== endLocalDate || !startLocalTime || !endLocalTime) {
    return { status: 400, errors: ["The updated recurring time must remain within one valid local date."] };
  }

  const operationId = crypto.randomUUID();
  const revisionId = crypto.randomUUID();
  const now = new Date().toISOString();
  const newRows = revision.template.rows.map((row) => (
    row.rowId === selected.recurrenceRowId
      ? {
        ...row,
        weekday: weekdayForDateOnly(selectedLocalDate),
        startLocalTime,
        endLocalTime
      }
      : { ...row }
  ));
  const newRevision = {
    id: revisionId,
    effectiveStartDate: effectiveDate,
    effectiveEndDate: revision.effectiveEndDate,
    template: {
      serviceCode: candidate.serviceCode,
      providerAssignments: candidate.providerAssignments,
      locationId: candidate.locationId,
      locationSnapshot: candidate.locationSnapshot,
      rows: newRows,
      authorizationRef: revision.template.authorizationRef,
      operationalNote: candidate.notes
    },
    createdAt: now,
    createdBy: actor.id
  };
  const revisedSeries = {
    ...series,
    revisions: [
      ...series.revisions.map((item, index) => (
        index === revisionIndex ? { ...revision, effectiveEndDate: previousDateOnly(effectiveDate) } : item
      )),
      newRevision
    ],
    updatedAt: now,
    updatedBy: actor.id,
    version: series.version + 1
  };
  const sanitized = sanitizeRecurringSeriesRecord(revisedSeries, {
    clients: db.clients || [], users: db.users || [], validateReferences: true, requireActiveReferences: true
  });
  if (sanitized.errors.length) return { status: 400, errors: sanitized.errors };
  Object.assign(revisedSeries, sanitized.series);

  const reconciliation = reconcileRecurringSeriesFutureAppointments({
    db, actor, series, revisedSeries, effectiveDate, operationId, now
  });
  if (reconciliation.status) return reconciliation;
  Object.assign(series, revisedSeries);
  const { counts, collisionWarnings, schedulingWarnings } = reconciliation;
  return {
    response: {
      seriesVersion: series.version,
      effectiveDate,
      ...counts,
      collisionWarnings,
      schedulingWarnings
    },
    auditDetails: {
      seriesId: series.id,
      appointmentId: selected.id,
      scope: "this_and_future",
      effectiveDate,
      operationId,
      version: series.version,
      ...counts,
      collisionWarningCount: collisionWarnings.length
    }
  };
}

function earliestSafeRecurringSeriesFutureDate(series, now = new Date().toISOString()) {
  const today = appointmentLocalDate(now, series.timeZone);
  if (!today) return { errors: ["The current date could not be resolved in the recurring series time zone."] };
  let effectiveDate = series.startDate > today ? series.startDate : today;
  if (effectiveDate > series.endDate) {
    return { errors: ["This recurring series has no future portion to update."] };
  }
  if (effectiveDate === today) {
    const revision = governingRecurringSeriesRevision(series, today);
    if (!revision) return { errors: ["The active recurring-series timeline does not govern the current date."] };
    const todayExpansion = expandBoundedRecurrence({
      seriesId: series.id,
      revisionId: revision.id,
      startDate: today,
      endDate: today,
      timeZone: series.timeZone,
      rows: revision.template.rows
    });
    if (todayExpansion.errors.length) return { errors: todayExpansion.errors };
    const todayOccurrence = todayExpansion.occurrences[0];
    if (todayOccurrence && Date.parse(todayOccurrence.scheduledStartAt) <= Date.parse(now)) {
      effectiveDate = nextDateOnly(today);
    }
  }
  if (effectiveDate > series.endDate) {
    return { errors: ["This recurring series has no future portion to update."] };
  }
  return { effectiveDate, errors: [] };
}

function updateRecurringEntireSeriesFutureOperation(selected, payload, db, actor) {
  const expectedAppointmentVersion = appointmentExpectedAppointmentVersion(payload);
  if (!expectedAppointmentVersion) {
    return { status: 400, errors: ["expectedAppointmentVersion is required and must be a positive integer."] };
  }
  if (expectedAppointmentVersion !== selected.version) {
    return {
      status: 409,
      errors: ["Appointment has changed. Reload it and try again."],
      extra: { currentVersion: selected.version }
    };
  }
  const expectedSeriesVersion = appointmentExpectedSeriesVersion(payload);
  if (!expectedSeriesVersion) {
    return { status: 400, errors: ["expectedSeriesVersion is required and must be a positive integer."] };
  }
  if (!isRecurringOccurrence(selected)) {
    return { status: 400, errors: ["This appointment is not part of a recurring series."] };
  }
  const series = (db.recurringAppointmentSeries || []).find((item) => (
    item.id === selected.recurrenceSeriesId
  ));
  if (!series || series.status !== "active") {
    return { status: 409, errors: ["The recurring series is unavailable. Reload the appointment and try again."] };
  }
  if (expectedSeriesVersion !== series.version) {
    return {
      status: 409,
      errors: ["The recurring series has changed. Reload the appointment and try again."],
      extra: { currentVersion: selected.version }
    };
  }
  if (payload.timeZone !== undefined && String(payload.timeZone || "").trim() !== series.timeZone) {
    return { status: 400, errors: ["The recurring series time zone cannot be changed."] };
  }
  const now = new Date().toISOString();
  const boundary = earliestSafeRecurringSeriesFutureDate(series, now);
  if (boundary.errors.length) return { status: 400, errors: boundary.errors };
  let effectiveDate = boundary.effectiveDate;
  let governingRevision = governingRecurringSeriesRevision(series, effectiveDate);
  if (!governingRevision) {
    return { status: 400, errors: ["The active recurring-series timeline does not cover the future boundary."] };
  }

  const candidateResult = updateAppointmentRecord(selected, payload, db, actor, { skipSchedulingValidation: true });
  if (candidateResult.errors.length) return { status: 400, errors: candidateResult.errors };
  const candidate = candidateResult.appointment;
  if (!Array.isArray(payload.recurrenceRows) || !payload.recurrenceRows.length) {
    return { status: 400, errors: ["At least one future recurrence day is required."] };
  }
  const buildFutureRows = (revision) => {
    const governingRowsByWeekday = new Map((revision.template.rows || []).map((row) => [row.weekday, row]));
    return payload.recurrenceRows.map((row) => {
      const weekday = Number(row?.weekday);
      return {
        rowId: governingRowsByWeekday.get(weekday)?.rowId || crypto.randomUUID(),
        weekday,
        startLocalTime: String(row?.startLocalTime || "").trim(),
        endLocalTime: String(row?.endLocalTime || "").trim()
      };
    });
  };
  let futureRows = buildFutureRows(governingRevision);
  const today = appointmentLocalDate(now, series.timeZone);
  if (effectiveDate === today) {
    const proposedToday = expandBoundedRecurrence({
      seriesId: series.id,
      revisionId: governingRevision.id,
      startDate: today,
      endDate: today,
      timeZone: series.timeZone,
      rows: futureRows
    });
    if (proposedToday.errors.length) return { status: 400, errors: proposedToday.errors };
    const proposedOccurrence = proposedToday.occurrences[0];
    if (proposedOccurrence && Date.parse(proposedOccurrence.scheduledStartAt) <= Date.parse(now)) {
      effectiveDate = nextDateOnly(today);
      if (effectiveDate > series.endDate) {
        return { status: 400, errors: ["This recurring series has no future portion to update."] };
      }
      governingRevision = governingRecurringSeriesRevision(series, effectiveDate);
      if (!governingRevision) {
        return { status: 400, errors: ["The active recurring-series timeline does not cover the future boundary."] };
      }
      futureRows = buildFutureRows(governingRevision);
    }
  }
  const operationId = crypto.randomUUID();
  const replacementRevisions = [];
  const retainedRevisions = (series.revisions || []).map((revision) => {
    if (String(revision.status || "active") !== "active" || revision.effectiveEndDate < effectiveDate) return revision;
    const replacementId = crypto.randomUUID();
    const replacementStart = revision.effectiveStartDate < effectiveDate
      ? effectiveDate
      : revision.effectiveStartDate;
    replacementRevisions.push({
      id: replacementId,
      effectiveStartDate: replacementStart,
      effectiveEndDate: revision.effectiveEndDate,
      template: {
        serviceCode: candidate.serviceCode,
        providerAssignments: candidate.providerAssignments,
        locationId: candidate.locationId,
        locationSnapshot: candidate.locationSnapshot,
        rows: futureRows,
        authorizationRef: revision.template.authorizationRef,
        operationalNote: candidate.notes
      },
      createdAt: now,
      createdBy: actor.id,
      status: "active",
      supersededAt: "",
      supersededByRevisionId: "",
      supersededByOperationId: ""
    });
    if (revision.effectiveStartDate < effectiveDate) {
      return { ...revision, effectiveEndDate: previousDateOnly(effectiveDate) };
    }
    return {
      ...revision,
      status: "superseded",
      supersededAt: now,
      supersededByRevisionId: replacementId,
      supersededByOperationId: operationId
    };
  });
  const revisedSeries = {
    ...series,
    revisions: [...retainedRevisions, ...replacementRevisions],
    updatedAt: now,
    updatedBy: actor.id,
    version: series.version + 1
  };
  const sanitized = sanitizeRecurringSeriesRecord(revisedSeries, {
    clients: db.clients || [], users: db.users || [], validateReferences: true, requireActiveReferences: true
  });
  if (sanitized.errors.length) return { status: 400, errors: sanitized.errors };
  Object.assign(revisedSeries, sanitized.series);
  const reconciliation = reconcileRecurringSeriesFutureAppointments({
    db, actor, series, revisedSeries, effectiveDate, operationId, now
  });
  if (reconciliation.status) return reconciliation;
  Object.assign(series, revisedSeries);
  const { counts, collisionWarnings, schedulingWarnings } = reconciliation;
  return {
    response: {
      seriesVersion: series.version,
      effectiveDate,
      ...counts,
      collisionWarnings,
      schedulingWarnings
    },
    auditDetails: {
      seriesId: series.id,
      appointmentId: selected.id,
      scope: "entire_series_future",
      effectiveDate,
      operationId,
      version: series.version,
      ...counts,
      collisionWarningCount: collisionWarnings.length
    }
  };
}

function recurringSeriesCollisionWarnings(appointments, existingAppointments) {
  const warnings = [];
  for (const appointment of appointments) {
    for (const existing of existingAppointments || []) {
      if (["cancelled", "no_show"].includes(existing.status)) continue;
      if (Date.parse(existing.scheduledStartAt) >= Date.parse(appointment.scheduledEndAt)
        || Date.parse(existing.scheduledEndAt) <= Date.parse(appointment.scheduledStartAt)) continue;
      if (existing.clientId === appointment.clientId) {
        warnings.push({
          type: "client_overlap",
          occurrenceLocalDate: appointment.originalOccurrenceLocalDate
        });
      }
    }
  }
  return warnings;
}

function createRecurringSeriesOperation(payload, db, actor, { requestId } = {}) {
  const errors = [];
  const fields = recurringSeriesRequestFields(payload);
  const normalizedRequestId = String(requestId || "").trim();
  const bodyRequestId = String(payload?.requestId || "").trim();
  const headerRequestId = normalizedRequestId !== bodyRequestId ? normalizedRequestId : "";
  if (bodyRequestId && headerRequestId && bodyRequestId !== headerRequestId) {
    errors.push("requestId must match the Idempotency-Key header when both are provided.");
  }
  if (!normalizedRequestId) errors.push("requestId or an Idempotency-Key header is required.");
  if (normalizedRequestId && (normalizedRequestId.length < 8 || normalizedRequestId.length > 128)) {
    errors.push("requestId must be between 8 and 128 characters.");
  }
  if (errors.length) return { errors: [...new Set(errors)] };

  const fingerprint = recurringSeriesRequestFingerprint(fields);
  const existingSeries = (db.recurringAppointmentSeries || []).find((series) => (
    series.creationRequestId === normalizedRequestId
    && series.createdBy === actor.id
  ));
  if (existingSeries) {
    if (existingSeries.creationRequestFingerprint !== fingerprint) {
      errors.push("This requestId was already used for a different recurring series request.");
      return { errors };
    }
    const existingAppointments = (db.appointments || []).filter((appointment) => (
      appointment.recurrenceSeriesId === existingSeries.id
    ));
    return {
      errors: [],
      replayed: true,
      response: recurringSeriesResponse(db, existingSeries, existingAppointments, { replayed: true })
    };
  }

  const client = (db.clients || []).find((item) => item.id === fields.clientId);
  if (!client) errors.push("An existing client is required.");
  else {
    if (client.status === "archived") errors.push("Client must be active.");
  }
  if (!APPOINTMENT_SERVICE_CODES.has(fields.serviceCode)) {
    errors.push("Service code must be one of 97151, 97153, 97155, or 97156.");
  }
  const provider = (db.users || []).find((item) => item.id === fields.providerUserId);
  if (!provider) errors.push("An existing provider user is required.");
  else {
    if (provider.active === false) errors.push("Provider must be active.");
    if (APPOINTMENT_SERVICE_CODES.has(fields.serviceCode)
      && !providerRoleIsEligibleForService(provider.role, fields.serviceCode)) {
      errors.push(`Provider role is not permitted for service ${fields.serviceCode}.`);
    }
  }
  const serviceLocation = clientServiceLocationRecords(client).find((item) => item.id === fields.serviceLocationId);
  if (!fields.serviceLocationId || !serviceLocation || serviceLocation.isActive === false) {
    errors.push("Choose an active service location saved in the Client Profile.");
  }
  errors.push(...validateAppointmentDateRange(fields.startDate, fields.endDate));
  const maximumEndDate = lastDateInTwelveMonthSeries(fields.startDate);
  if (maximumEndDate && isValidDateOnly(fields.endDate) && fields.endDate > maximumEndDate) {
    errors.push(`Recurring series may cover at most 12 months (through ${maximumEndDate}).`);
  }
  if (!isValidIanaTimeZone(fields.timeZone)) errors.push("A valid IANA timezone is required.");
  if (fields.operationalNote.length > SHORT_OPERATIONAL_NOTE_MAX_LENGTH) {
    errors.push(`operationalNote must be ${SHORT_OPERATIONAL_NOTE_MAX_LENGTH} characters or fewer.`);
  }

  const now = new Date().toISOString();
  const seriesId = crypto.randomUUID();
  const revisionId = crypto.randomUUID();
  const operationId = crypto.randomUUID();
  const inputRows = Array.isArray(fields.rows) ? fields.rows : [];
  const rows = inputRows.map((row) => ({ ...row, rowId: crypto.randomUUID() }));
  const candidate = {
    id: seriesId,
    agency: userAgency(actor),
    clientId: fields.clientId,
    startDate: fields.startDate,
    endDate: fields.endDate,
    timeZone: fields.timeZone,
    status: "active",
    revisions: [{
      id: revisionId,
      effectiveStartDate: fields.startDate,
      effectiveEndDate: fields.endDate,
      template: {
        serviceCode: fields.serviceCode,
        providerAssignments: [{ userId: fields.providerUserId, assignmentRole: "primary" }],
        locationId: fields.serviceLocationId,
        locationSnapshot: {},
        rows,
        authorizationRef: authoritativeAuthorizationRef(client),
        operationalNote: fields.operationalNote
      },
      createdAt: now,
      createdBy: actor.id
    }],
    createdAt: now,
    createdBy: actor.id,
    updatedAt: now,
    updatedBy: actor.id,
    version: 1
  };
  const sanitized = sanitizeRecurringSeriesRecord(candidate, {
    clients: db.clients || [], users: db.users || [], validateReferences: true, requireActiveReferences: true
  });
  errors.push(...sanitized.errors);
  if (errors.length) return { errors: [...new Set(errors)] };

  const expansion = expandBoundedRecurrence({
    seriesId,
    revisionId,
    startDate: fields.startDate,
    endDate: fields.endDate,
    timeZone: fields.timeZone,
    rows: sanitized.series.revisions[0].template.rows
  });
  errors.push(...expansion.errors);
  if (!expansion.occurrences.length && !expansion.errors.length) {
    errors.push("The recurrence rows do not produce any appointments in the selected date range.");
  }
  const existingOccurrenceIds = new Set((db.appointments || []).map((item) => (
    String(item.recurrenceOccurrenceId || item.originalSlotIdentity || "").trim()
  )).filter(Boolean));
  if (expansion.occurrences.some((occurrence) => existingOccurrenceIds.has(occurrence.originalSlotIdentity))) {
    errors.push("A generated occurrence duplicates an existing original-slot identity.");
  }
  if (errors.length) return { errors: [...new Set(errors)] };

  const template = sanitized.series.revisions[0].template;
  const appointments = expansion.occurrences.map((occurrence) => {
    const recurrenceIdentity = sanitizeRecurrenceAppointmentIdentity({
      ...occurrence,
      recurrenceOccurrenceId: occurrence.originalSlotIdentity,
      generationKind: "generated",
      recurrenceException: null,
      lastSeriesOperationId: operationId
    });
    if (recurrenceIdentity.errors.length) errors.push(...recurrenceIdentity.errors);
    const appointment = {
      id: crypto.randomUUID(),
      agency: sanitized.series.agency,
      clientId: sanitized.series.clientId,
      serviceCode: template.serviceCode,
      providerAssignments: template.providerAssignments,
      scheduledStartAt: occurrence.scheduledStartAt,
      scheduledEndAt: occurrence.scheduledEndAt,
      timeZone: sanitized.series.timeZone,
      status: "scheduled",
      settingType: String(serviceLocation.settingType || "").trim().toLowerCase(),
      locationId: template.locationId,
      locationSnapshot: template.locationSnapshot,
      authorizationRef: template.authorizationRef,
      notes: template.operationalNote,
      ...recurrenceIdentity.identity,
      sessionId: "",
      linkedAt: "",
      linkedBy: "",
      cancellation: null,
      replacesAppointmentId: "",
      replacedByAppointmentId: "",
      createdAt: now,
      createdBy: actor.id,
      updatedAt: now,
      updatedBy: actor.id,
      version: 1
    };
    errors.push(...validateAppointmentRecord(appointment, db, actor));
    return appointment;
  });
  if (new Set(appointments.map((item) => item.recurrenceOccurrenceId)).size !== appointments.length) {
    errors.push("Generated occurrences must have unique original-slot identities.");
  }
  if (errors.length) return { errors: [...new Set(errors)] };

  const scheduling = appointmentSchedulingValidation(db, appointments);
  errors.push(...scheduling.errors);
  if (errors.length) return { errors: [...new Set(errors)] };

  const collisionWarnings = safeRecurringCollisionWarnings(
    recurringSeriesCollisionWarnings(appointments, db.appointments || [])
  );
  const series = {
    ...sanitized.series,
    creationRequestId: normalizedRequestId,
    creationRequestFingerprint: fingerprint,
    creationOperationId: operationId,
    creationCollisionWarnings: collisionWarnings,
    creationSchedulingWarnings: scheduling.warnings
  };
  const appointmentIds = appointments.map((appointment) => appointment.id);
  const auditAppointmentIds = appointmentIds.slice(0, RECURRING_SERIES_MAX_APPOINTMENT_IDS_IN_AUDIT);
  return {
    errors: [],
    replayed: false,
    series,
    appointments,
    auditDetails: {
      operationId,
      seriesId,
      revisionId,
      clientId: series.clientId,
      serviceCode: template.serviceCode,
      providerUserId: fields.providerUserId,
      serviceLocationId: fields.serviceLocationId,
      startDate: series.startDate,
      endDate: series.endDate,
      recurrenceRows: template.rows.map((row) => ({
        rowId: row.rowId,
        weekday: row.weekday,
        startLocalTime: row.startLocalTime,
        endLocalTime: row.endLocalTime
      })),
      appointmentCount: appointments.length,
      appointmentIds: auditAppointmentIds,
      omittedAppointmentIdCount: appointmentIds.length - auditAppointmentIds.length,
      version: series.version
    },
    response: recurringSeriesResponse(db, series, appointments)
  };
}

function validateAppointmentDateRange(startDate, endDate) {
  const errors = [];
  if (!isValidDateOnly(startDate)) errors.push("startDate must be a valid YYYY-MM-DD date.");
  if (!isValidDateOnly(endDate)) errors.push("endDate must be a valid YYYY-MM-DD date.");
  if (!errors.length && endDate < startDate) errors.push("endDate must be on or after startDate.");
  return errors;
}

function isValidDateOnly(value) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const [, year, month, day] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

function isValidIanaTimeZone(value) {
  const timeZone = String(value || "").trim();
  if (!timeZone) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

function isExplicitOffsetIsoTimestamp(value) {
  const timestamp = String(value || "").trim();
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(timestamp)
    && Number.isFinite(Date.parse(timestamp));
}

function appointmentLocalDate(timestamp, timeZone) {
  if (!isExplicitOffsetIsoTimestamp(timestamp) || !isValidIanaTimeZone(timeZone)) return "";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date(timestamp));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function sanitizeAppointmentProviderAssignments(value) {
  if (!Array.isArray(value)) return [];
  return value.map((assignment) => ({
    userId: String(assignment?.userId || "").trim(),
    assignmentRole: String(assignment?.assignmentRole || "").trim()
  }));
}

function sanitizeAppointmentLocationSnapshot(value) {
  return {
    label: String(value?.label || "").trim(),
    zone: String(value?.zone || "").trim(),
    addressLine1: String(value?.addressLine1 || "").trim(),
    addressLine2: String(value?.addressLine2 || "").trim(),
    city: String(value?.city || "").trim(),
    state: String(value?.state || "").trim(),
    postalCode: String(value?.postalCode || "").trim(),
    operationalNote: String(value?.operationalNote || "").trim()
  };
}

function sanitizeAppointmentAuthorizationRef(value) {
  return {
    number: String(value?.number || "").trim(),
    startDate: String(value?.startDate || "").trim(),
    endDate: String(value?.endDate || "").trim()
  };
}

function clientServiceLocationRecords(client) {
  return Array.isArray(client?.profile?.serviceLocations) ? client.profile.serviceLocations : [];
}

function setClientServiceLocationRecords(client, serviceLocations) {
  client.profile = {
    ...(client.profile || {}),
    serviceLocations
  };
}

function sanitizeClientServiceLocation(payload = {}, { current = null, now = new Date().toISOString() } = {}) {
  const settingType = String(payload.settingType ?? current?.settingType ?? "").trim().toLowerCase();
  const zone = String(payload.zone ?? current?.zone ?? "").trim();
  const name = String(payload.name ?? current?.name ?? "").trim();
  const isActive = current ? current.isActive !== false : true;
  const isPrimary = Boolean(payload.isPrimary ?? current?.isPrimary ?? false);
  const address = payload.address || {};
  const errors = [];
  if (!name) errors.push("Location name is required.");
  if (!CLIENT_SERVICE_LOCATION_SETTING_TYPES.has(settingType)) {
    errors.push("Setting type must be home, school, clinic, community, or other.");
  }
  if (!CLIENT_SERVICE_LOCATION_ZONES.has(zone)) errors.push("Choose an approved geographic zone.");
  if (!isActive && isPrimary) errors.push("An inactive service location cannot be Primary.");
  return {
    errors,
    location: {
      id: String(current?.id || ""),
      name,
      settingType,
      zone,
      address: {
        line1: String(address.line1 ?? current?.address?.line1 ?? "").trim(),
        line2: String(address.line2 ?? current?.address?.line2 ?? "").trim(),
        city: String(address.city ?? current?.address?.city ?? "").trim(),
        state: String(address.state ?? current?.address?.state ?? "FL").trim(),
        postalCode: String(address.postalCode ?? current?.address?.postalCode ?? "").trim()
      },
      operationalNote: String(payload.operationalNote ?? current?.operationalNote ?? "").trim(),
      isPrimary,
      isActive,
      createdAt: String(current?.createdAt || now),
      updatedAt: now
    }
  };
}

function clientServiceLocationAuditDetails(location) {
  return {
    locationId: location.id,
    name: location.name,
    settingType: location.settingType,
    zone: location.zone,
    isPrimary: location.isPrimary,
    isActive: location.isActive
  };
}

function structuredClientServiceLocations(client) {
  const locations = clientServiceLocationRecords(client);
  return locations.length ? locations : Array.isArray(client?.serviceLocations) ? client.serviceLocations : [];
}

function applyStructuredServiceLocationToAppointment(appointment, client, { profileOnly = false } = {}) {
  const structuredLocations = profileOnly
    ? clientServiceLocationRecords(client)
    : structuredClientServiceLocations(client);
  if (!structuredLocations.length) {
    return profileOnly ? ["Choose an active service location saved in the Client Profile."] : [];
  }
  const location = structuredLocations.find((item) => item.id === appointment.locationId && item.isActive !== false);
  if (!location) return ["Choose an active service location saved in the Client Profile."];
  appointment.settingType = String(location.settingType || "").trim().toLowerCase();
  appointment.locationId = String(location.id || "");
  appointment.locationSnapshot = sanitizeAppointmentLocationSnapshot({
    label: location.name || location.label,
    zone: location.zone,
    addressLine1: location.address?.line1 ?? location.addressLine1,
    addressLine2: location.address?.line2 ?? location.addressLine2,
    city: location.address?.city ?? location.city,
    state: location.address?.state ?? location.state,
    postalCode: location.address?.postalCode ?? location.postalCode,
    operationalNote: location.operationalNote
  });
  return [];
}

function appointmentCoreFromPayload(payload, current = null) {
  return {
    clientId: String(payload.clientId ?? current?.clientId ?? "").trim(),
    serviceCode: String(payload.serviceCode ?? current?.serviceCode ?? "").trim(),
    providerAssignments: sanitizeAppointmentProviderAssignments(
      payload.providerAssignments ?? current?.providerAssignments ?? []
    ),
    scheduledStartAt: String(payload.scheduledStartAt ?? current?.scheduledStartAt ?? "").trim(),
    scheduledEndAt: String(payload.scheduledEndAt ?? current?.scheduledEndAt ?? "").trim(),
    timeZone: String(payload.timeZone ?? current?.timeZone ?? "").trim(),
    status: String(payload.status ?? current?.status ?? "scheduled").trim(),
    settingType: String(payload.settingType ?? current?.settingType ?? "").trim(),
    locationId: String(payload.locationId ?? current?.locationId ?? "").trim(),
    locationSnapshot: sanitizeAppointmentLocationSnapshot(
      payload.locationSnapshot ?? current?.locationSnapshot ?? {}
    ),
    authorizationRef: sanitizeAppointmentAuthorizationRef(
      payload.authorizationRef ?? current?.authorizationRef ?? {}
    ),
    notes: String(payload.notes ?? current?.notes ?? "").trim()
  };
}

function validateAppointmentRecord(appointment, db, actor) {
  const errors = [];
  const client = (db.clients || []).find((item) => item.id === appointment.clientId);
  if (!client) {
    errors.push("An existing client is required.");
  } else {
    if (client.status === "archived") errors.push("Client must be active.");
    if (!canAccessClient(actor, client, db)) errors.push("You cannot schedule this client.");
  }

  if (!APPOINTMENT_SERVICE_CODES.has(appointment.serviceCode)) {
    errors.push("Service code must be one of 97151, 97153, 97155, or 97156.");
  }

  const assignments = appointment.providerAssignments || [];
  const primaryAssignments = assignments.filter((assignment) => assignment.assignmentRole === "primary");
  if (primaryAssignments.length !== 1) errors.push("Exactly one primary provider is required.");
  if (assignments.some((assignment) => !["primary", "secondary"].includes(assignment.assignmentRole))) {
    errors.push("Provider assignment role must be primary or secondary.");
  }
  if (assignments.some((assignment) => !assignment.userId)) errors.push("Every provider assignment requires a userId.");
  if (new Set(assignments.map((assignment) => assignment.userId)).size !== assignments.length) {
    errors.push("A provider can appear only once on an appointment.");
  }
  assignments.forEach((assignment) => {
    if (!assignment.userId) return;
    const provider = (db.users || []).find((user) => user.id === assignment.userId);
    if (!provider) {
      errors.push(`Provider ${assignment.userId} does not exist.`);
      return;
    }
    if (provider.active === false) errors.push(`Provider ${assignment.userId} must be active.`);
    if (APPOINTMENT_SERVICE_CODES.has(appointment.serviceCode)
      && !providerRoleIsEligibleForService(provider.role, appointment.serviceCode)) {
      errors.push(`Provider ${assignment.userId} role is not permitted for service ${appointment.serviceCode}.`);
    }
  });

  if (!isValidIanaTimeZone(appointment.timeZone)) errors.push("A valid IANA timezone is required.");
  if (!isExplicitOffsetIsoTimestamp(appointment.scheduledStartAt)) {
    errors.push("scheduledStartAt must be a valid ISO timestamp with an explicit offset.");
  }
  if (!isExplicitOffsetIsoTimestamp(appointment.scheduledEndAt)) {
    errors.push("scheduledEndAt must be a valid ISO timestamp with an explicit offset.");
  }
  if (isExplicitOffsetIsoTimestamp(appointment.scheduledStartAt)
    && isExplicitOffsetIsoTimestamp(appointment.scheduledEndAt)) {
    if (Date.parse(appointment.scheduledEndAt) <= Date.parse(appointment.scheduledStartAt)) {
      errors.push("scheduledEndAt must be after scheduledStartAt.");
    }
    if (isValidIanaTimeZone(appointment.timeZone)
      && appointmentLocalDate(appointment.scheduledStartAt, appointment.timeZone)
        !== appointmentLocalDate(appointment.scheduledEndAt, appointment.timeZone)) {
      errors.push("Cross-midnight appointments are not supported.");
    }
  }
  if (!APPOINTMENT_STATUSES.has(appointment.status)) errors.push("Appointment status is not supported.");
  if (!appointment.settingType) errors.push("Setting type is required.");

  const authorization = appointment.authorizationRef || {};
  if (authorization.startDate && !isValidDateOnly(authorization.startDate)) {
    errors.push("Authorization start date must use YYYY-MM-DD.");
  }
  if (authorization.endDate && !isValidDateOnly(authorization.endDate)) {
    errors.push("Authorization end date must use YYYY-MM-DD.");
  }
  if (authorization.startDate && authorization.endDate && authorization.endDate < authorization.startDate) {
    errors.push("Authorization end date must be on or after its start date.");
  }
  return errors;
}

function appointmentSchedulingValidation(db, proposedAppointments, { excludedAppointmentIds = [] } = {}) {
  return validateProviderScheduling({
    appointments: db.appointments || [],
    proposedAppointments,
    providerAvailabilityProfiles: db.providerAvailabilityProfiles || [],
    users: db.users || [],
    excludedAppointmentIds
  });
}

function createAppointmentRecord(payload, db, actor) {
  const errors = [];
  if (payload.id) errors.push("Appointment ID is server-managed.");
  if (payload.sessionId || payload.linkedAt || payload.linkedBy) {
    errors.push("Clinical linkage is not available in this phase.");
  }
  if (
    payload.recurrenceSeriesId
    || payload.recurrenceRevisionId
    || payload.recurrenceRowId
    || payload.recurrenceOccurrenceId
    || payload.originalOccurrenceLocalDate
    || payload.originalOccurrenceStartAt
    || payload.generationKind
    || payload.recurrenceException
    || payload.lastSeriesOperationId
  ) {
    errors.push("Recurring appointments are not available in this phase.");
  }
  if (payload.replacesAppointmentId || payload.replacedByAppointmentId) {
    errors.push("Rescheduling links are not available in this phase.");
  }
  if (payload.cancellation) errors.push("Use the cancellation endpoint to cancel an appointment.");
  if (payload.status && payload.status !== "scheduled") errors.push("New appointments must start as scheduled.");

  const client = (db.clients || []).find((item) => item.id === String(payload.clientId || "").trim());
  const now = new Date().toISOString();
  const appointment = {
    id: crypto.randomUUID(),
    agency: normalizeAgency(client?.agency || actor?.agency),
    ...appointmentCoreFromPayload(payload),
    status: "scheduled",
    recurrenceSeriesId: "",
    recurrenceRevisionId: "",
    recurrenceRowId: "",
    recurrenceOccurrenceId: "",
    originalOccurrenceLocalDate: "",
    originalOccurrenceStartAt: "",
    generationKind: "",
    recurrenceException: null,
    lastSeriesOperationId: "",
    sessionId: "",
    linkedAt: "",
    linkedBy: "",
    cancellation: null,
    replacesAppointmentId: "",
    replacedByAppointmentId: "",
    createdAt: now,
    createdBy: actor.id,
    updatedAt: now,
    updatedBy: actor.id,
    version: 1
  };
  if (client) errors.push(...applyStructuredServiceLocationToAppointment(appointment, client));
  errors.push(...validateAppointmentRecord(appointment, db, actor));
  const scheduling = errors.length
    ? { errors: [], warnings: [] }
    : appointmentSchedulingValidation(db, [appointment]);
  errors.push(...scheduling.errors);
  return { appointment, errors: [...new Set(errors)], warnings: scheduling.warnings };
}

function updateAppointmentRecord(current, payload, db, actor, { skipSchedulingValidation = false } = {}) {
  const errors = [];
  if (current.status === "cancelled") errors.push("Cancelled appointments cannot be updated.");
  if (payload.id !== undefined && payload.id !== current.id) errors.push("Appointment ID is immutable.");
  if (payload.clientId !== undefined && String(payload.clientId || "").trim() !== String(current.clientId || "")) {
    errors.push("Appointment clientId is immutable.");
  }
  if (payload.agency !== undefined && String(payload.agency).trim() !== String(current.agency || "")) {
    errors.push("Appointment agency is immutable.");
  }
  for (const field of ["sessionId", "linkedAt", "linkedBy"]) {
    if (payload[field] !== undefined && String(payload[field] || "") !== String(current[field] || "")) {
      errors.push(`${field} is immutable outside the explicit linkage workflow.`);
    }
  }
  for (const field of [
    "recurrenceSeriesId", "recurrenceRevisionId", "recurrenceRowId", "recurrenceOccurrenceId",
    "originalOccurrenceLocalDate", "originalOccurrenceStartAt", "generationKind", "lastSeriesOperationId",
    "replacesAppointmentId", "replacedByAppointmentId"
  ]) {
    if (payload[field] !== undefined && String(payload[field] || "") !== String(current[field] || "")) {
      errors.push(`${field} is not editable in this phase.`);
    }
  }
  if (payload.recurrenceException !== undefined) {
    errors.push("recurrenceException is server-managed and cannot be submitted by the client.");
  }
  if (payload.cancellation !== undefined && JSON.stringify(payload.cancellation) !== JSON.stringify(current.cancellation)) {
    errors.push("Use the cancellation endpoint to change cancellation data.");
  }
  if (payload.status === "cancelled") errors.push("Use the cancellation endpoint to cancel an appointment.");
  for (const field of ["createdAt", "createdBy"]) {
    if (payload[field] !== undefined && String(payload[field] || "") !== String(current[field] || "")) {
      errors.push(`${field} is server-managed and immutable.`);
    }
  }

  const locationIdWasProvided = Object.prototype.hasOwnProperty.call(payload, "locationId");
  const requestedLocationId = String(payload.locationId || "").trim();
  const locationChanged = locationIdWasProvided && requestedLocationId !== String(current.locationId || "");
  const core = appointmentCoreFromPayload({ ...payload, clientId: current.clientId }, current);
  if (!canTransitionAppointmentStatus(current.status, core.status)) {
    errors.push(`Appointment status cannot change from ${current.status} to ${core.status}.`);
  }
  const now = new Date().toISOString();
  const appointment = {
    ...current,
    ...core,
    agency: current.agency,
    id: current.id,
    sessionId: current.sessionId || "",
    linkedAt: current.linkedAt || "",
    linkedBy: current.linkedBy || "",
    cancellation: current.cancellation || null,
    recurrenceSeriesId: current.recurrenceSeriesId || "",
    recurrenceRevisionId: current.recurrenceRevisionId || "",
    recurrenceRowId: current.recurrenceRowId || "",
    recurrenceOccurrenceId: current.recurrenceOccurrenceId || "",
    originalOccurrenceLocalDate: current.originalOccurrenceLocalDate || "",
    originalOccurrenceStartAt: current.originalOccurrenceStartAt || "",
    generationKind: current.generationKind || "",
    recurrenceException: current.recurrenceException ?? null,
    lastSeriesOperationId: current.lastSeriesOperationId || "",
    replacesAppointmentId: current.replacesAppointmentId || "",
    replacedByAppointmentId: current.replacedByAppointmentId || "",
    createdAt: current.createdAt,
    createdBy: current.createdBy,
    updatedAt: now,
    updatedBy: actor.id,
    version: current.version + 1
  };
  if (locationChanged) {
    const client = (db.clients || []).find((item) => item.id === current.clientId);
    if (client) errors.push(...applyStructuredServiceLocationToAppointment(appointment, client, { profileOnly: true }));
  } else {
    appointment.locationId = current.locationId || "";
    appointment.settingType = current.settingType || "";
    appointment.locationSnapshot = current.locationSnapshot || sanitizeAppointmentLocationSnapshot();
  }
  errors.push(...validateAppointmentRecord(appointment, db, actor));
  const scheduling = errors.length || skipSchedulingValidation || !hasAppointmentSchedulingEditFields(payload)
    ? { errors: [], warnings: [] }
    : appointmentSchedulingValidation(db, [appointment], { excludedAppointmentIds: [current.id] });
  errors.push(...scheduling.errors);
  return { appointment, errors: [...new Set(errors)], warnings: scheduling.warnings };
}

function canTransitionAppointmentStatus(fromStatus, toStatus) {
  const transitions = {
    scheduled: new Set(["scheduled", "confirmed", "completed", "cancelled", "no_show"]),
    confirmed: new Set(["scheduled", "confirmed", "completed", "cancelled", "no_show"]),
    completed: new Set(["completed"]),
    no_show: new Set(["no_show"]),
    cancelled: new Set(["cancelled"])
  };
  return Boolean(transitions[fromStatus]?.has(toStatus));
}

function appointmentExpectedVersion(payload) {
  const version = Number(payload?.expectedVersion);
  return Number.isInteger(version) && version > 0 ? version : 0;
}

function appointmentExpectedAppointmentVersion(payload) {
  const version = Number(payload?.expectedAppointmentVersion);
  return Number.isInteger(version) && version > 0 ? version : 0;
}

function appointmentExpectedSeriesVersion(payload) {
  const version = Number(payload?.expectedSeriesVersion);
  return Number.isInteger(version) && version > 0 ? version : 0;
}

function isRecurringOccurrence(appointment) {
  return Boolean(String(appointment?.recurrenceSeriesId || "").trim());
}

function hasAppointmentSchedulingEditFields(payload = {}) {
  return [
    "serviceCode", "providerAssignments", "scheduledStartAt", "scheduledEndAt",
    "timeZone", "locationId", "notes"
  ].some((field) => Object.prototype.hasOwnProperty.call(payload, field));
}

function appointmentSchedulingMateriallyChanged(current, updated) {
  const comparable = (appointment) => ({
    serviceCode: appointment.serviceCode,
    providerAssignments: appointment.providerAssignments || [],
    scheduledStartAt: appointment.scheduledStartAt,
    scheduledEndAt: appointment.scheduledEndAt,
    timeZone: appointment.timeZone,
    settingType: appointment.settingType,
    locationId: appointment.locationId || "",
    locationSnapshot: appointment.locationSnapshot || sanitizeAppointmentLocationSnapshot(),
    notes: appointment.notes || ""
  });
  return JSON.stringify(comparable(current)) !== JSON.stringify(comparable(updated));
}

function recurringOccurrenceExceptionType(appointment) {
  return appointmentLocalDate(appointment.scheduledStartAt, appointment.timeZone)
    !== String(appointment.originalOccurrenceLocalDate || "")
    ? "moved"
    : "modified";
}

async function withAppointmentMutationLock(operation) {
  const run = appointmentMutationQueue.then(operation, operation);
  appointmentMutationQueue = run.catch(() => {});
  return run;
}

function appointmentCalendarSummary(appointment) {
  return {
    id: appointment.id,
    agency: appointment.agency,
    clientId: appointment.clientId,
    serviceCode: appointment.serviceCode,
    providerAssignments: appointment.providerAssignments || [],
    scheduledStartAt: appointment.scheduledStartAt,
    scheduledEndAt: appointment.scheduledEndAt,
    timeZone: appointment.timeZone,
    status: appointment.status,
    settingType: appointment.settingType,
    locationId: appointment.locationId || "",
    locationSnapshot: appointment.locationSnapshot || sanitizeAppointmentLocationSnapshot(),
    authorizationRef: appointment.authorizationRef || sanitizeAppointmentAuthorizationRef(),
    recurrenceSeriesId: appointment.recurrenceSeriesId || "",
    recurrenceRevisionId: appointment.recurrenceRevisionId || "",
    recurrenceRowId: appointment.recurrenceRowId || "",
    recurrenceOccurrenceId: appointment.recurrenceOccurrenceId || "",
    originalOccurrenceLocalDate: appointment.originalOccurrenceLocalDate || "",
    originalOccurrenceStartAt: appointment.originalOccurrenceStartAt || "",
    generationKind: appointment.generationKind || "",
    recurrenceException: appointment.recurrenceException ?? null,
    lastSeriesOperationId: appointment.lastSeriesOperationId || "",
    sessionId: appointment.sessionId || "",
    version: appointment.version
  };
}

function appointmentCancellationActorSummary(db, appointment) {
  const cancelledBy = String(appointment?.cancellation?.cancelledBy || "").trim();
  if (!cancelledBy) return null;
  const actor = (db.users || []).find((user) => user.id === cancelledBy);
  if (!actor) return null;
  const name = String(actor.name || "").trim();
  return name ? { name } : null;
}

function appointmentRecurrenceSummary(db, appointment) {
  const isRecurring = isRecurringOccurrence(appointment);
  if (!isRecurring) {
    return {
      isRecurring: false,
      isException: false,
      exceptionType: "",
      canEditThisAndFuture: false,
      thisAndFutureUnavailableReason: "",
      canEditEntireSeriesFuture: false,
      entireSeriesFutureUnavailableReason: "",
      futureRecurrenceRows: []
    };
  }
  const series = (db.recurringAppointmentSeries || []).find((item) => (
    item.id === appointment.recurrenceSeriesId
  ));
  const exceptionType = String(appointment.recurrenceException?.type || "").trim();
  const eligibility = recurringThisAndFutureEligibility(db, appointment);
  const futureBoundary = series?.status === "active"
    ? earliestSafeRecurringSeriesFutureDate(series)
    : { errors: ["The recurring series is not available for future edits."] };
  const futureRevision = futureBoundary.effectiveDate
    ? governingRecurringSeriesRevision(series, futureBoundary.effectiveDate)
    : null;
  return {
    isRecurring: true,
    seriesVersion: Number.isInteger(series?.version) ? series.version : null,
    isException: Boolean(exceptionType),
    exceptionType,
    canEditThisAndFuture: eligibility.eligible,
    thisAndFutureUnavailableReason: eligibility.eligible ? "" : eligibility.reason,
    canEditEntireSeriesFuture: Boolean(futureRevision && !futureBoundary.errors.length),
    entireSeriesFutureUnavailableReason: futureRevision
      ? ""
      : futureBoundary.errors[0] || "The recurring series has no future appointments to update.",
    futureRecurrenceRows: (futureRevision?.template?.rows || []).map((row) => ({
      weekday: row.weekday,
      startLocalTime: row.startLocalTime,
      endLocalTime: row.endLocalTime
    }))
  };
}

function appointmentDetailsResponse(db, appointment) {
  const {
    recurrenceSeriesId: ignoredSeriesId,
    recurrenceRevisionId: ignoredRevisionId,
    recurrenceRowId: ignoredRowId,
    recurrenceOccurrenceId: ignoredOccurrenceId,
    originalOccurrenceLocalDate: ignoredOriginalDate,
    originalOccurrenceStartAt: ignoredOriginalStart,
    generationKind: ignoredGenerationKind,
    recurrenceException: ignoredException,
    lastSeriesOperationId: ignoredOperationId,
    ...details
  } = appointment;
  return {
    ...details,
    recurrence: appointmentRecurrenceSummary(db, appointment),
    cancellationActor: appointmentCancellationActorSummary(db, appointment)
  };
}

function appointmentAuditDetails(appointment, { recurrenceScope = "", seriesVersion } = {}) {
  const details = {
    appointmentId: appointment.id,
    serviceCode: appointment.serviceCode,
    status: appointment.status,
    scheduledStartAt: appointment.scheduledStartAt,
    scheduledEndAt: appointment.scheduledEndAt,
    providerUserIds: (appointment.providerAssignments || []).map((assignment) => assignment.userId),
    version: appointment.version
  };
  if (recurrenceScope) {
    details.recurrence = {
      scope: recurrenceScope,
      isException: Boolean(appointment.recurrenceException),
      exceptionType: String(appointment.recurrenceException?.type || ""),
      seriesVersion
    };
  }
  return details;
}

function filterSessions(sessions, { clientId = "", startDate = "", endDate = "", serviceType = "" } = {}) {
  return (sessions || []).filter((session) => {
    if (clientId && session.clientId !== clientId) return false;
    if (startDate && session.date < startDate) return false;
    if (endDate && session.date > endDate) return false;
    if (serviceType && String(session.serviceType || "") !== String(serviceType)) return false;
    return true;
  });
}

function visibleSessionCounts(db, user) {
  const counts = {};
  visibleSessions(db, user).forEach((session) => {
    counts[session.clientId] = (counts[session.clientId] || 0) + 1;
  });
  return counts;
}

function visibleSessionSummaries(db, user) {
  const summaries = {};
  visibleSessions(db, user).forEach((session) => {
    const clientId = session.clientId;
    if (!clientId) return;
    const summary = summaries[clientId] || {
      count: 0,
      firstDate: "",
      lastDate: "",
      lastSessionId: "",
      lastServiceType: ""
    };
    const sessionDate = String(session.date || "");
    summary.count += 1;
    if (sessionDate && (!summary.firstDate || sessionDate < summary.firstDate)) {
      summary.firstDate = sessionDate;
    }
    if (sessionDate && (!summary.lastDate || sessionDate > summary.lastDate)) {
      summary.lastDate = sessionDate;
      summary.lastSessionId = session.id || "";
      summary.lastServiceType = session.serviceType || "";
    }
    summaries[clientId] = summary;
  });
  return summaries;
}

function visibleUsers(db, user) {
  return user?.role === "admin" ? (db.users || []) : [];
}

function visibleAuditLog(db, user) {
  if (isMasterAdmin(user)) return db.auditLog || [];
  const clientIds = new Set(visibleClients(db, user).map((client) => client.id));
  return (db.auditLog || []).filter((entry) => {
    if (entry.clientId) return clientIds.has(entry.clientId);
    return normalizeAgency(entry.agency) === userAgency(user);
  });
}

function visibleHistoricalImportBatches(db, user) {
  const clientIds = new Set(visibleClients(db, user).map((client) => client.id));
  return (db.historicalImportBatches || []).filter((batch) => clientIds.has(batch.clientId));
}

function historicalImportDuplicateMetadataSessions(sessions = [], clientId = "") {
  return (sessions || [])
    .filter((session) => (
      session.clientId === clientId
      && String(session.source || session.historicalImport?.source || "") === "historical_import"
    ))
    .map((session) => ({
      id: session.id,
      clientId: session.clientId,
      date: session.date,
      source: "historical_import",
      historicalImport: { source: "historical_import" },
      serviceType: session.serviceType || "",
      programs: (session.programs || []).map((program) => ({
        programId: program.programId || "",
        targets: (program.targets || []).map((target) => ({
          targetId: target.targetId || "",
          historicalImportMeasurementType: target.historicalImportMeasurementType || ""
        }))
      })),
      behaviors: (session.behaviors || []).map((behavior) => ({
        behaviorId: behavior.behaviorId || "",
        historicalImportMeasurementType: behavior.historicalImportMeasurementType || ""
      })),
      parentGoals: (session.parentGoals || []).map((goal) => ({
        goalName: goal.goalName || "",
        targetName: goal.targetName || "",
        historicalImportMeasurementType: goal.historicalImportMeasurementType || ""
      }))
    }));
}

function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    email: userVerificationEmail(user),
    name: user.name,
    role: user.role,
    agency: normalizeAgency(user.agency),
    isMasterAdmin: isMasterAdmin(user),
    active: user.active !== false,
    verificationMethod: "email",
    verificationRequired: requiresMfa(user),
    createdAt: user.createdAt || "",
    updatedAt: user.updatedAt || "",
    passwordUpdatedAt: user.passwordUpdatedAt || "",
    lastLoginAt: user.lastLoginAt || ""
  };
}

function assignmentPublicUser(user) {
  return {
    id: user.id,
    name: user.name,
    role: user.role,
    active: user.active !== false
  };
}

function compareAssignmentProviders(left, right) {
  return String(left.role || "").localeCompare(String(right.role || ""))
    || String(left.name || "").localeCompare(String(right.name || ""));
}

function clientAssignmentProviders(db, clientId) {
  return (db.clientUserAssignments || [])
    .filter((assignment) => assignment.clientId === clientId)
    .map((assignment) => {
      const user = (db.users || []).find((candidate) => candidate.id === assignment.userId);
      return user ? { ...assignment, provider: assignmentPublicUser(user) } : null;
    })
    .filter(Boolean)
    .sort((left, right) => compareAssignmentProviders(left.provider, right.provider));
}

function redactDb(db, user) {
  const { users, auditLog, appointments, recurringAppointmentSeries, providerAvailabilityProfiles, providerZoneProfiles, clientUserAssignments, ...publicDb } = db;
  return {
    ...publicDb,
    serviceZones: SERVICE_ZONE_VALUES,
    clients: visibleClients(db, user),
    sessions: visibleSessions(db, user),
    historicalImportBatches: visibleHistoricalImportBatches(db, user)
  };
}

function bootstrapDb(db, user) {
  const { users, auditLog, sessions, appointments, recurringAppointmentSeries, providerAvailabilityProfiles, providerZoneProfiles, clientUserAssignments, ...publicDb } = db;
  return {
    ...publicDb,
    serviceZones: SERVICE_ZONE_VALUES,
    clients: visibleClients(db, user),
    sessions: [],
    clientSessionCounts: visibleSessionCounts(db, user),
    clientSessionSummaries: visibleSessionSummaries(db, user),
    historicalImportBatches: []
  };
}

function practiceBackupPayload(db) {
  return {
    exportedAt: new Date().toISOString(),
    app: "ABA Practice MVP",
    version: 1,
    note: "This backup includes practice data and uploaded document metadata. Uploaded file contents remain in the local uploads folder; run npm run backup for a full local file backup.",
    data: {
      clients: db.clients || [],
      sessions: db.sessions || [],
      appointments: db.appointments || [],
      recurringAppointmentSeries: db.recurringAppointmentSeries || [],
      providerAvailabilityProfiles: db.providerAvailabilityProfiles || [],
      providerZoneProfiles: db.providerZoneProfiles || [],
      clientUserAssignments: db.clientUserAssignments || [],
      historicalImportBatches: db.historicalImportBatches || [],
      auditLog: db.auditLog || [],
      users: (db.users || []).map(publicUser)
    }
  };
}

function restorePracticeBackup(currentDb, backup) {
  if (!backup || backup.app !== "ABA Practice MVP" || !backup.data) {
    throw new Error("That file is not a valid ABA Practice MVP backup.");
  }
  const { clients, sessions, appointments, recurringAppointmentSeries, providerAvailabilityProfiles, providerZoneProfiles, clientUserAssignments, historicalImportBatches, auditLog } = backup.data;
  if (!Array.isArray(clients) || !Array.isArray(sessions)) {
    throw new Error("Backup must include clients and sessions.");
  }
  return {
    ...currentDb,
    clients,
    sessions,
    appointments: Array.isArray(appointments) ? appointments : [],
    recurringAppointmentSeries: Array.isArray(recurringAppointmentSeries) ? recurringAppointmentSeries : [],
    providerAvailabilityProfiles: Array.isArray(providerAvailabilityProfiles) ? providerAvailabilityProfiles : [],
    providerZoneProfiles: Array.isArray(providerZoneProfiles) ? providerZoneProfiles : [],
    clientUserAssignments: Array.isArray(clientUserAssignments) ? clientUserAssignments : (currentDb.clientUserAssignments || []),
    historicalImportBatches: Array.isArray(historicalImportBatches) ? historicalImportBatches : [],
    auditLog: Array.isArray(auditLog) ? auditLog : [],
    users: currentDb.users || []
  };
}

function behaviorPhaseAudit(action) {
  return action === "behavior-phase-changed" || action === "behavior-phase-corrected";
}

// Retain the decision chain beyond the rolling general audit window.
function retainAuditHistory(entries) {
  return entries.length <= 5000 ? entries : entries.filter((entry, index) => index < 5000 || behaviorPhaseAudit(entry.action) || entry.action === measurementCorrectionAction);
}

function logAudit(db, req, user, action, options = {}) {
  db.auditLog = db.auditLog || [];
  const client = (db.clients || []).find((item) => item.id === options.clientId);
  db.auditLog.unshift({
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    userId: user?.id || "",
    username: user?.username || "",
    userName: user?.name || "",
    role: user?.role || "",
    action: String(action || "event-recorded"),
    clientId: options.clientId || "",
    clientName: client?.name || "",
    agency: normalizeAgency(options.agency || client?.agency || user?.agency),
    details: cleanAuditDetails(options.details || {}),
    ip: req.socket.remoteAddress || ""
  });
  db.auditLog = retainAuditHistory(db.auditLog);
}

function cleanAuditDetails(details) {
  return Object.entries(details).reduce((clean, [key, value]) => {
    if (value === undefined || value === null) return clean;
    clean[key] = redactAuditValue(key, value);
    return clean;
  }, {});
}

function redactAuditValue(key, value) {
  if (Array.isArray(value)) return value.map((item) => redactAuditValue(key, item));
  if (value && typeof value === "object") {
    return Object.entries(value).reduce((nested, [nestedKey, nestedValue]) => {
      nested[nestedKey] = redactAuditValue(nestedKey, nestedValue);
      return nested;
    }, {});
  }
  if (/(note|soap|summary|recommendation|background|observation|medical)/i.test(String(key))) {
    return typeof value === "string" ? `[REDACTED ${String(value).length} chars]` : "[REDACTED]";
  }
  return value;
}

function userAuditSnapshot(user) {
  return {
    name: user.name || "",
    username: user.username || "",
    role: user.role || "",
    agency: normalizeAgency(user.agency),
    isMasterAdmin: isMasterAdmin(user),
    active: user.active !== false
  };
}

function clientProfileAuditSnapshot(client) {
  return {
    name: client.name || "",
    agency: normalizeAgency(client.agency),
    dob: client.dob || "",
    defaultSetting: client.defaultSetting || "",
    status: client.status || "active",
    caregivers: client.profile?.caregivers || "",
    school: client.profile?.school || "",
    diagnosis: client.profile?.diagnosis || "",
    communication: client.profile?.communication || "",
    notes: client.profile?.notes || "",
    authorization: {
      number: client.profile?.authorization?.number || "",
      funder: client.profile?.authorization?.funder || "",
      startDate: client.profile?.authorization?.startDate || "",
      endDate: client.profile?.authorization?.endDate || "",
      services: client.profile?.authorization?.services || {}
    },
    assessment: {
      type: client.profile?.assessment?.type || "",
      date: client.profile?.assessment?.date || "",
      conductedBy: client.profile?.assessment?.conductedBy || "",
      fileName: client.profile?.assessment?.fileName || ""
    }
  };
}

function documentAuditSnapshot(document) {
  return {
    id: document.id || "",
    type: document.type || "",
    date: document.date || "",
    fileName: document.fileName || "",
    notes: document.notes || "",
    url: document.url || ""
  };
}

function diffObjects(before, after, prefix = "") {
  const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  return [...keys].flatMap((key) => {
    const beforeValue = before?.[key];
    const afterValue = after?.[key];
    const path = prefix ? `${prefix}.${key}` : key;
    if (isPlainObject(beforeValue) && isPlainObject(afterValue)) {
      return diffObjects(beforeValue, afterValue, path);
    }
    if (JSON.stringify(beforeValue) === JSON.stringify(afterValue)) return [];
    return [`${path}: ${auditScalar(beforeValue)} -> ${auditScalar(afterValue)}`];
  });
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function auditScalar(value) {
  if (value === undefined || value === null || value === "") return "blank";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function soapNoteAuditSnapshot(session) {
  return {
    finalized: Boolean(session.finalized),
    status: normalizedSoapNoteStatus(session),
    noteLength: String(session.soapNote || "").length,
    date: String(session.date || ""),
    startTime: String(session.startTime || ""),
    endTime: String(session.endTime || ""),
    finalizedAt: String(session.finalizedAt || ""),
    amendedAt: String(session.amendedAt || ""),
    signatureDate: String(session.signatureDate || "")
  };
}

function normalizedSoapNoteStatus(note = {}) {
  const status = String(note.noteStatus || note.status || "").trim().toLowerCase();
  if (status === "amended") return "amended";
  if (status === "finalized" || note.finalized) return "finalized";
  return "draft";
}

function validateSoapNotePayload(payload = {}) {
  const errors = [];
  const date = String(payload.date || "").trim();
  if (date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      errors.push("Enter a valid service date.");
    } else if (date > new Date().toISOString().slice(0, 10)) {
      errors.push("Service date cannot be in the future.");
    }
  }
  const startTime = String(payload.startTime || "").trim();
  const endTime = String(payload.endTime || "").trim();
  if (startTime && !/^\d{2}:\d{2}$/.test(startTime)) errors.push("Enter a valid start time.");
  if (endTime && !/^\d{2}:\d{2}$/.test(endTime)) errors.push("Enter a valid end time.");
  if (/^\d{2}:\d{2}$/.test(startTime) && /^\d{2}:\d{2}$/.test(endTime) && endTime <= startTime) {
    errors.push("End time must be after start time.");
  }
  return errors;
}

function applySoapNotePayload(session, payload = {}) {
  if (Object.prototype.hasOwnProperty.call(payload, "soapNote")) {
    session.soapNote = String(payload.soapNote || "");
  }
  if (payload.date) session.date = String(payload.date).slice(0, 10);
  if (Object.prototype.hasOwnProperty.call(payload, "startTime")) session.startTime = String(payload.startTime || "");
  if (Object.prototype.hasOwnProperty.call(payload, "endTime")) session.endTime = String(payload.endTime || "");
  if (Object.prototype.hasOwnProperty.call(payload, "setting")) session.setting = String(payload.setting || "").trim();
  if (Object.prototype.hasOwnProperty.call(payload, "caregiverPresent")) session.caregiverPresent = Boolean(payload.caregiverPresent);
  if (Object.prototype.hasOwnProperty.call(payload, "rbtPresent")) session.rbtPresent = Boolean(payload.rbtPresent);
  if (Object.prototype.hasOwnProperty.call(payload, "providerSignature")) session.providerSignature = String(payload.providerSignature || "").trim();
  if (Object.prototype.hasOwnProperty.call(payload, "providerCredential")) session.providerCredential = String(payload.providerCredential || "").trim();
  if (Object.prototype.hasOwnProperty.call(payload, "signatureDate")) session.signatureDate = String(payload.signatureDate || "").slice(0, 10);
}

function treatmentPlanAuditSnapshot(client) {
  const programs = client.programs || [];
  const behaviors = client.behaviors || [];
  return {
    summary: {
      domains: (client.domains || []).length,
      programs: programs.length,
      targets: programs.reduce((sum, program) => sum + (program.targets || []).length, 0),
      behaviors: behaviors.length
    },
    programs: programs.map((program) => ({
      id: program.id,
      name: program.name,
      domain: program.domain,
      status: program.status || "active",
      objective: program.objective || "",
      targets: (program.targets || []).map((target) => ({
        id: target.id,
        name: target.name,
        status: target.status,
        maintenanceDate: target.maintenanceDate || ""
      }))
    })),
    behaviors: behaviors.map((behavior) => ({
      id: behavior.id,
      name: behavior.name,
      status: behavior.status
    })),
    soapNotes: [
      ...soapNoteHistoryAuditItems(client.note97151History || [], "97151"),
      ...soapNoteHistoryAuditItems(client.note97155History || [], "97155")
    ]
  };
}

function treatmentPlanChanges(before, after) {
  return {
    programsAdded: addedById(before.programs, after.programs).map((program) => program.name),
    programsRemoved: addedById(after.programs, before.programs).map((program) => program.name),
    programStatusChanges: programStatusChanges(before.programs, after.programs),
    targetsAdded: addedTargets(before.programs, after.programs),
    targetsRemoved: addedTargets(after.programs, before.programs),
    targetStatusChanges: targetStatusChanges(before.programs, after.programs),
    objectivesChanged: objectivesChanged(before.programs, after.programs),
    behaviorsAdded: addedById(before.behaviors, after.behaviors).map((behavior) => behavior.name),
    behaviorsRemoved: addedById(after.behaviors, before.behaviors).map((behavior) => behavior.name),
    soapNotes: soapNoteHistoryAuditChanges(before.soapNotes || [], after.soapNotes || [])
  };
}

function soapNoteHistoryAuditItems(entries, serviceCode) {
  return (Array.isArray(entries) ? entries : []).map((entry) => ({
    id: String(entry.id || ""),
    serviceCode,
    status: normalizedSoapNoteStatus(entry),
    date: String(entry.date || ""),
    updatedAt: String(entry.updatedAt || ""),
    finalizedAt: String(entry.finalizedAt || ""),
    amendedAt: String(entry.amendedAt || "")
  }));
}

function soapNoteHistoryAuditChanges(before = [], after = []) {
  const beforeById = new Map(before.map((entry) => [entry.id, entry]));
  return after
    .filter((entry) => {
      const previous = beforeById.get(entry.id);
      return !previous
        || previous.status !== entry.status
        || previous.date !== entry.date
        || previous.updatedAt !== entry.updatedAt
        || previous.finalizedAt !== entry.finalizedAt
        || previous.amendedAt !== entry.amendedAt;
    })
    .map((entry) => ({
      id: entry.id,
      serviceCode: entry.serviceCode,
      status: entry.status,
      date: entry.date
    }));
}

function addedById(before, after) {
  const existing = new Set(before.map((item) => item.id));
  return after.filter((item) => !existing.has(item.id));
}

function addedTargets(beforePrograms, afterPrograms) {
  return afterPrograms.flatMap((afterProgram) => {
    const beforeProgram = beforePrograms.find((program) => program.id === afterProgram.id);
    const beforeTargets = beforeProgram?.targets || [];
    return addedById(beforeTargets, afterProgram.targets || []).map((target) => `${afterProgram.name}: ${target.name}`);
  });
}

function programStatusChanges(beforePrograms, afterPrograms) {
  return afterPrograms.flatMap((afterProgram) => {
    const beforeProgram = beforePrograms.find((program) => program.id === afterProgram.id);
    if (!beforeProgram || beforeProgram.status === afterProgram.status) return [];
    return [`${afterProgram.name} ${beforeProgram.status || "active"} -> ${afterProgram.status || "active"}`];
  });
}

function targetStatusChanges(beforePrograms, afterPrograms) {
  return afterPrograms.flatMap((afterProgram) => {
    const beforeProgram = beforePrograms.find((program) => program.id === afterProgram.id);
    if (!beforeProgram) return [];
    return (afterProgram.targets || []).flatMap((target) => {
      const beforeTarget = (beforeProgram.targets || []).find((item) => item.id === target.id);
      if (!beforeTarget || beforeTarget.status === target.status) return [];
      return [`${afterProgram.name}: ${target.name} ${beforeTarget.status} -> ${target.status}`];
    });
  });
}

function objectivesChanged(beforePrograms, afterPrograms) {
  return afterPrograms.flatMap((afterProgram) => {
    const beforeProgram = beforePrograms.find((program) => program.id === afterProgram.id);
    if (!beforeProgram || beforeProgram.objective === afterProgram.objective) return [];
    return [afterProgram.name];
  });
}

function createClientRecord(payload, existingClients, actor = null) {
  const name = text(payload.name);
  return {
    id: uniqueSlug(name, "client", existingClients.map((client) => client.id)),
    name,
    agency: DEFAULT_AGENCY,
    dob: text(payload.dob),
    defaultSetting: text(payload.defaultSetting) || "Clinic",
    status: "active",
    profile: sanitizeClientProfile(payload),
    domains: [
      "Functional Communication",
      "Visual Perceptual Skills",
      "Transition Tolerance",
      "Listener Responding"
    ],
    programs: [],
    behaviors: [],
    workflowBoard: defaultClinicalWorkflowBoard(),
    planChangeLog: [],
    note97151: "",
    note97155: "",
    note97151History: [],
    note97155History: [],
    rbtPerformanceAreas: [],
    rbtFidelityObservations: [],
    createdAt: new Date().toISOString(),
    planUpdatedAt: ""
  };
}

function updateClientRecord(client, payload, actor = null) {
  const existingServiceLocations = clientServiceLocationRecords(client);
  client.name = text(payload.name);
  client.agency = normalizeAgency(client.agency);
  client.dob = text(payload.dob);
  client.defaultSetting = text(payload.defaultSetting) || "Clinic";
  client.status = payload.status === "archived" ? "archived" : "active";
  const profile = sanitizeClientProfile(payload, client.profile?.authorization);
  const previous = client.profile?.authorization;
  let revision = client.profile?.authorizationRevision || 0;
  if (JSON.stringify(previous || {}) !== JSON.stringify(profile.authorization) &&
      (hasAuthorization(previous) || hasAuthorization(profile.authorization))) {
    checkAuthorizationRevision(client, payload);
    if (previous && ["number", "startDate", "endDate"].some(key => previous[key] && previous[key] !== profile.authorization[key])) {
      throw Object.assign(new Error("Use New Authorization to replace a saved number or period."), { status: 409 });
    }
    validateAuthorizationPeriod(profile.authorization, client.profile?.authorizationHistory || []);
    revision++;
  }
  client.profile = {
    ...profile,
    ...(revision && { authorizationRevision: revision }),
    ...(client.profile?.authorizationHistory && { authorizationHistory: client.profile.authorizationHistory }),
    documents: client.profile?.documents || [],
    ...(existingServiceLocations.length ? { serviceLocations: existingServiceLocations } : {})
  };
  client.updatedAt = new Date().toISOString();
}

function sanitizeClientProfile(payload, previousAuthorization) {
  return {
    caregivers: text(payload.caregivers),
    school: text(payload.school),
    diagnosis: text(payload.diagnosis) || "Autism Spectrum Disorder",
    communication: text(payload.communication),
    notes: text(payload.profileNotes || payload.notes),
    authorization: profileAuthorization(payload, previousAuthorization),
    assessment: {
      type: text(payload.assessmentType),
      date: text(payload.assessmentDate),
      conductedBy: text(payload.assessmentConductedBy),
      fileName: text(payload.assessmentFileName),
      notes: text(payload.assessmentNotes)
    },
    funderReport: sanitizeFunderReport(payload.funderReport || {}),
    masteryCriteria: {
      thresholdPercent: sanitizeNumber(payload.masteryThresholdPercent, 90, 1, 100),
      consecutiveSessions: sanitizeNumber(payload.masteryConsecutiveSessions, 2, 1, 10),
      stagnantConsecutiveSessions: sanitizeNumber(payload.stagnantConsecutiveSessions, 3, 2, 10),
      stagnantMinimumGain: sanitizeNumber(payload.stagnantMinimumGain, 5, 1, 50)
    },
    graphPhaseLines: sanitizeGraphPhaseLines(payload.graphPhaseLines || {}),
    parentTrainingGoals: sanitizeParentGoals(payload.parentTrainingGoals || []),
    intakeInterview: sanitizeIntakeInterview(payload.intakeInterview || {}),
    documents: Array.isArray(payload.documents) ? payload.documents : []
  };
}

function sanitizeGraphPhaseLines(source) {
  if (!source || typeof source !== "object" || Array.isArray(source)) return {};
  const allowedPhaseTypes = new Set([
    "treatment",
    "environmental",
    "objective",
    "mastered",
    "baselineConditionChange",
    "environmentalChange",
    "objectiveChange",
    "targetMastered",
    "userTreatmentOverride"
  ]);
  const allowedSources = new Set(["auto", "user", "autoTreatment"]);
  const latestTreatmentLine = (lines = []) => {
    const records = (Array.isArray(lines) ? lines : [])
      .filter((line) => line?.phaseType === "treatment");
    if (!records.length) return null;
    return records.slice().sort((a, b) => {
      const updated = (b.updatedAt || "").localeCompare(a.updatedAt || "");
      if (updated) return updated;
      const sourcePriority = Number(b.source === "user") - Number(a.source === "user");
      if (sourcePriority) return sourcePriority;
      const created = (b.createdAt || "").localeCompare(a.createdAt || "");
      if (created) return created;
      return (a.date || "").localeCompare(b.date || "");
    })[0] || null;
  };
  return Object.entries(source).reduce((result, [graphKey, values]) => {
    const key = text(graphKey);
    if (!key || !Array.isArray(values)) return result;
    const lines = values.reduce((entries, line) => {
      const rawPhaseType = allowedPhaseTypes.has(text(line?.phaseType))
        ? text(line?.phaseType)
        : "environmental";
      const phaseType = rawPhaseType === "userTreatmentOverride"
        ? "treatment"
        : rawPhaseType === "environmentalChange"
          ? "environmental"
          : rawPhaseType === "objectiveChange"
            ? "objective"
            : rawPhaseType === "targetMastered"
              ? "mastered"
              : rawPhaseType;
      const sourceType = allowedSources.has(text(line?.source))
        ? text(line?.source)
        : rawPhaseType === "userTreatmentOverride"
          ? "user"
          : "user";
      const date = text(line?.date);
      const hidden = Boolean(line?.hidden);
      const deleted = Boolean(line?.deleted);
      const label = text(line?.label) || (phaseType === "treatment" ? "Treatment" : "");
      if (
        (phaseType === "environmental" && !deleted && !date)
        || (phaseType === "treatment" && !hidden && !deleted && !date)
      ) {
        return entries;
      }
      entries.push({
        ...(key.startsWith("parent:") && typeof line?.parentGoalName === "string" && line.parentGoalName ? { parentGoalName: line.parentGoalName } : {}),
        ...(key.startsWith("parent:") && line?.baselineObservationKey ? { baselineObservationKey: text(line.baselineObservationKey) } : {}),
        ...(line?.historicalDecision === true ? {historicalDecision:true,baselineBefore:line.baselineBefore === true,clinicalPhase:line.clinicalPhase === "baseline" ? "baseline" : "intervention",...(line.initial === true ? {initial:true} : {}),...(line.position === "after-date" ? {position:"after-date"} : {}),decidedBy:text(line.decidedBy),decidedAt:text(line.decidedAt),sessionId:text(line.sessionId)} : {}),
        ...(line?.effectiveAt ? {effectiveAt:text(line.effectiveAt),clinicalPhase:text(line.clinicalPhase),sessionId:text(line.sessionId),initial:Boolean(line.initial)} : {}),
        id: text(line?.id) || (phaseType === "treatment" ? `${key}:treatment` : `${key}:${date}:${label.toLowerCase()}`),
        graphId: key,
        graphType: text(line?.graphType) || key.split(":")[0] || "",
        targetId: text(line?.targetId),
        behaviorId: text(line?.behaviorId),
        caregiverTargetId: text(line?.caregiverTargetId),
        date,
        label,
        lineStyle: text(line?.lineStyle) === "solid" ? "solid" : "dashed",
        note: text(line?.note),
        phaseType,
        source: sourceType,
        editable: line?.editable !== false,
        hidden,
        deleted,
        createdAt: text(line?.createdAt),
        updatedAt: text(line?.updatedAt)
      });
      return entries;
    }, []);
    const treatmentLine = latestTreatmentLine(lines);
    const deduped = [
      ...lines.filter((line) => line.phaseType !== "treatment"),
      ...(treatmentLine ? [treatmentLine] : [])
    ];
    if (deduped.length) result[key] = deduped;
    return result;
  }, {});
}

function sanitizeFunderReport(payload) {
  const textField = (key) => text(payload[key]);
  const stringArray = (values) => Array.isArray(values) ? values.map((value) => text(value)).filter(Boolean) : [];
  const booleanMap = (values) => {
    if (!values || typeof values !== "object" || Array.isArray(values)) return {};
    return Object.entries(values).reduce((result, [key, value]) => {
      if (!key) return result;
      result[text(key)] = Boolean(value);
      return result;
    }, {});
  };
  const assessmentDocuments = (() => {
    const normalizeList = (values) => Array.isArray(values) ? values.reduce((result, item) => {
      const fileId = text(item?.fileId || item?.id);
      if (!fileId) return result;
      result.push({
        fileId,
        originalFileName: text(item?.originalFileName || item?.fileName),
        uploadedAt: text(item?.uploadedAt || item?.createdAt),
        fileSize: Number.isFinite(Number(item?.fileSize)) ? Math.max(0, Number(item.fileSize)) : 0,
        contentType: text(item?.contentType || item?.mimeType),
        storagePath: text(item?.storagePath || item?.relativePath || item?.s3Key),
        objectKey: text(item?.objectKey || item?.s3Key),
        clientId: text(item?.clientId),
        documentType: text(item?.documentType || item?.type)
      });
      return result;
    }, []) : [];
    return {
      assessmentGrid: normalizeList(payload.assessmentDocuments?.assessmentGrid),
      standardizedAssessmentGrid: normalizeList(payload.assessmentDocuments?.standardizedAssessmentGrid)
    };
  })();
  const customPhaseLines = (() => {
    return sanitizeGraphPhaseLines(payload.customPhaseLines);
  })();
  const clinicalSnapshot = sanitizeClinicalSnapshot(payload.clinicalSnapshot);
  return {
    ...(clinicalSnapshot ? { clinicalSnapshot } : {}),
    metadata: {
      clientId: text(payload.metadata?.clientId || payload.clientId),
      reportingPeriod: {
        startDate: text(payload.metadata?.reportingPeriod?.startDate || payload.startDate),
        endDate: text(payload.metadata?.reportingPeriod?.endDate || payload.endDate)
      },
      draftStatus: text(payload.metadata?.draftStatus || "draft") || "draft",
      createdAt: text(payload.metadata?.createdAt),
      updatedAt: text(payload.metadata?.updatedAt),
      lastSavedAt: text(payload.metadata?.lastSavedAt),
      generatedSectionAutofill: Object.fromEntries(Object.entries(payload.metadata?.generatedSectionAutofill || {}).map(([key, value]) => [key, text(value)]))
    },
    startDate: textField("startDate"),
    endDate: textField("endDate"),
    preparedBy: textField("preparedBy"),
    credential: textField("credential"),
    background: textField("background"),
    medicalConcerns: textField("medicalConcerns"),
    reasonReferral: textField("reasonReferral"),
    impactBehaviors: textField("impactBehaviors"),
    familyStrengths: textField("familyStrengths"),
    initialObservations: textField("initialObservations"),
    indirectAssessmentType: textField("indirectAssessmentType"),
    assessmentConductedBy: textField("assessmentConductedBy"),
    assessmentDate: textField("assessmentDate"),
    behaviorSupportPlan: textField("behaviorSupportPlan"),
    standardizedAssessmentType: textField("standardizedAssessmentType"),
    standardizedConductedBy: textField("standardizedConductedBy"),
    standardizedAssessmentDate: textField("standardizedAssessmentDate"),
    progressSummary: textField("progressSummary"),
    skillAcquisitionSummary: textField("skillAcquisitionSummary"),
    parentTrainingSummary: textField("parentTrainingSummary"),
    parentTrainingRecommendations: textField("parentTrainingRecommendations"),
    instructionalGoalsInfo: textField("instructionalGoalsInfo"),
    generalizationMaintenance: textField("generalizationMaintenance"),
    barriersToTreatmentSummary: textField("barriersToTreatmentSummary"),
    dischargeCriteria: textField("dischargeCriteria"),
    dischargeMaladaptiveBehaviors: textField("dischargeMaladaptiveBehaviors"),
    dischargeCommunication: textField("dischargeCommunication"),
    dischargeSocialization: textField("dischargeSocialization"),
    dischargeAdaptive: textField("dischargeAdaptive"),
    dischargeExecutive: textField("dischargeExecutive"),
    recommendations: textField("recommendations"),
    medicalNecessity: textField("medicalNecessity"),
    includedContent: {
      programIds: stringArray(payload.includedContent?.programIds),
      targetIds: stringArray(payload.includedContent?.targetIds),
      behaviorIds: stringArray(payload.includedContent?.behaviorIds),
      parentTrainingGoalIds: stringArray(payload.includedContent?.parentTrainingGoalIds)
    },
    settings: {
      excludedGraphs: stringArray(payload.settings?.excludedGraphs),
      graphPreferences: booleanMap(payload.settings?.graphPreferences),
      displaySettings: {
        compactGraphAnalysis: payload.settings?.displaySettings?.compactGraphAnalysis !== false,
        behaviorEntireHistory: payload.settings?.displaySettings?.behaviorEntireHistory === true
      }
    },
    assessmentDocuments,
    customPhaseLines,
    editedGraphAnalysis: (() => {
      const source = payload.editedGraphAnalysis;
      if (!source || typeof source !== "object" || Array.isArray(source)) return {};
      return Object.entries(source).reduce((result, [key, value]) => {
        if (!key) return result;
        result[text(key)] = text(value);
        return result;
      }, {});
    })(),
    fadePlanRows: Array.isArray(payload.fadePlanRows) ? payload.fadePlanRows.map((row) => ({
      phase: text(row.phase),
      actionStep: text(row.actionStep),
      criteria: text(row.criteria),
      timeFrame: text(row.timeFrame),
      bcbaReduction: text(row.bcbaReduction),
      rbtReduction: text(row.rbtReduction)
    })) : [],
    serviceHours: Array.isArray(payload.serviceHours) ? payload.serviceHours.map((row) => ({
      serviceCode: text(row.serviceCode),
      provider: text(row.provider),
      hours: text(row.hours),
      setting: text(row.setting)
    })) : []
  };
}

function defaultClinicalWorkflowBoard() {
  return [
    workflowCard("initial-assessment", "Conduct initial assessment", "1 week", "Completed assessment", ["97151"], [
      "Conduct and document the initial assessment"
    ]),
    workflowCard("week-1-2", "Assessment setup and curriculum probing", "Week 1-2", "Integrity checklist, programs on Rethink", ["97155"], [
      "Establish rapport",
      "Select and administer developmental curriculum (VB-MAPP, ABLLS-R, AFLS)",
      "Probe and write skill acquisition programs",
      "Collect ABC data for behaviors identified during assessment"
    ]),
    workflowCard("week-3-4", "Early implementation and behavior plan drafting", "Week 3-4", "Integrity checklist, behavior plan draft", ["97155"], [
      "Continue implementing skill acquisition programs",
      "Complete grid of developmental curriculum",
      "Probe behavior reduction strategies appropriate to client's skills"
    ]),
    workflowCard("week-5-6", "Caregiver presentation and plan drafting", "Week 5-6", "Integrity checklist, behavior plan draft", ["97155", "97156"], [
      "Complete all items of session task list",
      "Present developmental curriculum grid to caregivers",
      "Draft and complete behavior reduction plan"
    ]),
    workflowCard("week-7", "Review behavior plan with caregivers", "Week 7", "Integrity checklist, behavior plan draft", ["97155", "97156"], [
      "Complete all items of session task list",
      "Meet with caregivers to review behavior plan and collect feedback"
    ]),
    workflowCard("week-8-9", "Finalize signed behavior plan", "Week 8-9", "Signed behavior plan", ["97155", "97156"], [
      "Complete all items of session task list",
      "Finalize behavior plan and present final draft to caregiver",
      "Collect caregiver signature"
    ]),
    workflowCard("week-10-17", "Ongoing integrity checks", "Week 10-17", "Integrity checklists", ["97155"], [
      "Complete all items of session task list"
    ]),
    workflowCard("week-18-20", "Prepare for 6-month reassessment", "Week 18-20", "Integrity checklists", ["97155", "97156"], [
      "Complete all items of session task list",
      "Send standardized curriculums to caregivers in preparation for 6 month reassessment"
    ]),
    workflowCard("week-20-22", "Complete reassessment", "Week 20-22", "Completed reassessment", ["97151"], [
      "Complete and submit reassessment"
    ])
  ];
}

function workflowCard(id, title, timeline, deliverable, cptCodes, checklist) {
  return {
    id,
    title,
    timeline,
    deliverable,
    cptCodes,
    status: "todo",
    notes: "",
    checklist: checklist.map((label, index) => ({
      id: `${id}-item-${index + 1}`,
      label,
      done: false
    }))
  };
}

function sanitizeWorkflowBoard(board) {
  return (Array.isArray(board) && board.length ? board : defaultClinicalWorkflowBoard()).map((card, cardIndex) => ({
    id: text(card.id) || `workflow-card-${cardIndex + 1}`,
    title: text(card.title) || "Workflow task",
    timeline: text(card.timeline),
    deliverable: text(card.deliverable),
    cptCodes: (Array.isArray(card.cptCodes) ? card.cptCodes : [])
      .map((code) => text(code))
      .filter(Boolean),
    status: ["todo", "in-progress", "done"].includes(card.status) ? card.status : "todo",
    notes: text(card.notes),
    checklist: (Array.isArray(card.checklist) ? card.checklist : []).map((item, itemIndex) => ({
      id: text(item.id) || `${text(card.id) || `workflow-card-${cardIndex + 1}`}-item-${itemIndex + 1}`,
      label: text(item.label) || `Checklist item ${itemIndex + 1}`,
      done: Boolean(item.done)
    }))
  }));
}

function checkAuthorizationRevision(client, payload) {
  if ((payload.authorizationRevision ?? 0) !== (client.profile?.authorizationRevision || 0)) {
    throw Object.assign(new Error("Authorization changed. Reload the client before saving."), { status: 409 });
  }
}

function validateAuthorizationPeriod(period, history, requireDates = false) {
  const { startDate, endDate } = period;
  if (((requireDates || startDate) && !isValidDateOnly(startDate)) ||
      ((requireDates || endDate) && !isValidDateOnly(endDate)) || (startDate && endDate && startDate > endDate)) {
    throw Object.assign(new Error("Enter a valid authorization start and end date in chronological order."), { status: 400 });
  }
  if (startDate && endDate && history.some(item => item.authorization.startDate === startDate
      && item.authorization.endDate === endDate && item.authorization.number === period.number)) {
    throw Object.assign(new Error("That authorization number and date range already exist."), { status: 409 });
  }
}

function changeAuthorization(client, payload, actor, sessions) {
  checkAuthorizationRevision(client, payload);
  const profile = client.profile || {};
  const prior = profile.authorization || {};
  const history = profile.authorizationHistory || [];
  const archive = payload.authorizationAction === "archive";
  const existing = hasAuthorization(prior);
  if (archive && (!existing || payload.confirmed !== true)) {
    throw Object.assign(new Error("Confirm archiving an existing authorization."), { status: existing ? 400 : 409 });
  }
  // Start from blank fields so a missing allowance never inherits a previous approval.
  const next = profileAuthorization(archive ? {} : payload);
  if (!archive) validateAuthorizationPeriod(next, existing ? [{ authorization: prior }, ...history] : history, true);
  const now = new Date().toISOString();
  const entry = existing ? {
    id: crypto.randomUUID(), authorization: prior, status: archive ? "Archived" : "Superseded",
    archivedAt: now, archivedBy: actor.id, archivedByName: actor.name || actor.username,
    snapshot: { capturedAt: now, rows: authorizationUtilization(client, sessions, prior) }
  } : null;
  client.profile = { ...profile, authorization: next, authorizationRevision: (profile.authorizationRevision || 0) + 1,
    ...(entry && { authorizationHistory: [entry, ...history] }) };
  client.updatedAt = now;
  return { action: archive ? "authorization-archived" : existing ? "authorization-replaced" : "authorization-created",
    historyId: entry?.id };
}

function profileAuthorization(payload, previous) {
  previous ??= {
    number: "", funder: "", startDate: "", endDate: "", notes: "",
    services: Object.fromEntries(authorizationCodes.map(code => [code, { hours: "", units: "" }]))
  };
  const authorization = { ...previous, services: { ...previous.services } };
  for (const [key, field] of Object.entries({ number: "authorizationNumber", funder: "funder",
    startDate: "authorizationStart", endDate: "authorizationEnd", notes: "authorizationNotes" })) {
    if (!Object.hasOwn(payload, field)) continue;
    const value = text(payload[field]);
    if (value === (previous[key] ?? "")) continue;
    authorization[key] = value;
  }
  for (const code of authorizationCodes) {
    const field = "auth" + code + "Units";
    if (!Object.hasOwn(payload, field)) continue;
    const prior = previous.services?.[code] || {};
    const value = payload[field] ?? "";
    const blank = typeof value === "string" && !value.trim();
    const { approvedUnits, approvedHours } = authorizationAllowance({ units: value });
    if (!blank && approvedUnits === null) {
      throw Object.assign(new Error(`Enter nonnegative whole units for ${code}.`), { status: 400 });
    }
    // Leave unchanged legacy records intact, including their original entered hours.
    if (blank ? !String(prior.units ?? "").trim() : approvedUnits === authorizationAllowance(prior).approvedUnits) continue;
    const service = { ...prior, units: String(approvedUnits ?? ""), hours: String(approvedHours ?? "") };
    delete service.unitsVerified;
    authorization.services[code] = service;
  }
  return authorization;
}

function sanitizeNumber(value, fallback, min, max) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

function sanitizeIntakeInterview(interview) {
  return {
    interviewDate: text(interview.interviewDate),
    interviewedBy: text(interview.interviewedBy),
    autismDiagnosis: text(interview.autismDiagnosis),
    diagnosisSourceDate: text(interview.diagnosisSourceDate),
    priorEvaluations: text(interview.priorEvaluations),
    recentCdeDate: text(interview.recentCdeDate),
    vbMappLevel: text(interview.vbMappLevel),
    caregiversPresent: text(interview.caregiversPresent),
    householdMembers: text(interview.householdMembers),
    primaryCaregivers: text(interview.primaryCaregivers),
    pregnancyBirthComplications: text(interview.pregnancyBirthComplications),
    milestones: text(interview.milestones),
    earlyDevelopmentNotes: text(interview.earlyDevelopmentNotes),
    communicationMethod: text(interview.communicationMethod),
    strengths: text(interview.strengths),
    concerningBehaviors: text(interview.concerningBehaviors),
    behaviorDescription: text(interview.behaviorDescription),
    behaviorWhen: text(interview.behaviorWhen),
    behaviorTriggers: text(interview.behaviorTriggers),
    behaviorAfter: text(interview.behaviorAfter),
    behaviorResponse: text(interview.behaviorResponse),
    topPriorityBehavior: text(interview.topPriorityBehavior),
    currentServices: text(interview.currentServices),
    serviceFrequency: text(interview.serviceFrequency),
    serviceProgress: text(interview.serviceProgress),
    schoolAttendance: text(interview.schoolAttendance),
    schoolSetting: text(interview.schoolSetting),
    teacherConcerns: text(interview.teacherConcerns),
    peerInteraction: text(interview.peerInteraction),
    schoolChallenges: text(interview.schoolChallenges),
    previousAba: text(interview.previousAba),
    previousAbaDetails: text(interview.previousAbaDetails),
    previousAbaFocus: text(interview.previousAbaFocus),
    previousAbaEnded: text(interview.previousAbaEnded),
    medicalHistory: text(interview.medicalHistory),
    seizuresAllergiesMedications: text(interview.seizuresAllergiesMedications),
    sleepQuality: text(interview.sleepQuality),
    feedingConcerns: text(interview.feedingConcerns),
    painTolerance: text(interview.painTolerance),
    level1Manding: text(interview.level1Manding),
    level1Listener: text(interview.level1Listener),
    level1Imitation: text(interview.level1Imitation),
    level1Play: text(interview.level1Play),
    level1Social: text(interview.level1Social),
    level2Manding: text(interview.level2Manding),
    level2Tacting: text(interview.level2Tacting),
    level2Listener: text(interview.level2Listener),
    level2Intraverbals: text(interview.level2Intraverbals),
    level2Play: text(interview.level2Play),
    level2Social: text(interview.level2Social),
    level3Manding: text(interview.level3Manding),
    level3Tacting: text(interview.level3Tacting),
    level3Intraverbals: text(interview.level3Intraverbals),
    level3Listener: text(interview.level3Listener),
    level3PlaySocial: text(interview.level3PlaySocial),
    level3SchoolReadiness: text(interview.level3SchoolReadiness),
    preferredInterests: text(interview.preferredInterests),
    interviewNotes: text(interview.interviewNotes)
  };
}

export async function saveClientDocument(client, payload, options = {}) {
  const fileName = text(payload.fileName);
  const dataUrl = text(payload.dataUrl);
  if (!fileName || !dataUrl) {
    throw new Error("Document file is required.");
  }
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    throw new Error("Document upload could not be read.");
  }
  const id = crypto.randomUUID();
  const type = documentType(payload.documentType);
  const extension = safeExtension(fileName);
  const storedName = `${id}${extension}`;
  const body = Buffer.from(match[2], "base64");
  const mimeType = text(payload.mimeType) || match[1];
  const fileSize = Number.isFinite(Number(payload.fileSize)) ? Math.max(0, Number(payload.fileSize)) : body.length;
  const key = `${client.id}/${type}/${storedName}`;
  const preferredDocumentStore = options.documentStore || documentStore;
  const relativePathFallback = join("uploads", client.id, type, storedName);
  let relativePath = relativePathFallback;
  let s3Key = "";
  let storage = preferredDocumentStore;
  let storageWarning = "";
  const persistLocal = options.persistLocal || (async () => {
    const clientDir = join(uploadsDir, client.id, type);
    await mkdir(clientDir, { recursive: true });
    await writeFile(join(clientDir, storedName), body);
  });

  if (preferredDocumentStore === "s3") {
    try {
      const putS3Object = options.putS3Object || (await import("./lib/s3-storage.mjs")).putS3Object;
      await putS3Object(s3Config(), {
        key,
        body,
        contentType: mimeType
      });
      relativePath = "";
      s3Key = key;
    } catch (error) {
      storage = "local";
      storageWarning = "Secure cloud upload was unavailable, so the document was stored locally on the server instead.";
      relativePath = relativePathFallback;
      s3Key = "";
      console.error("Document upload fell back to local storage", {
        clientId: client.id,
        documentType: type,
        fileName,
        message: error?.message || String(error)
      });
      await persistLocal();
    }
  } else {
    await persistLocal();
  }

  client.profile = client.profile || {};
  client.profile.documents = client.profile.documents || [];
  const document = {
    id,
    type,
    date: text(payload.documentDate),
    notes: text(payload.notes),
    fileName,
    mimeType,
    contentType: mimeType,
    fileSize,
    relativePath,
    s3Key,
    storage,
    storageWarning,
    url: `/uploads/${key.split("/").map(encodeURIComponent).join("/")}`,
    createdAt: new Date().toISOString(),
    uploadedAt: new Date().toISOString()
  };
  client.profile.documents.unshift(document);
  client.updatedAt = new Date().toISOString();
  return document;
}

function documentType(type) {
  return [
    "authorization",
    "standardized-assessment",
    "fba-assessment",
    "behavior-support-plan",
    "funder-report",
    "other"
  ].includes(type) ? type : "other";
}

function safeExtension(fileName) {
  const extension = extname(fileName).toLowerCase().replace(/[^a-z0-9.]/g, "");
  return extension || ".bin";
}

function uniqueSlug(value, fallback, existingIds) {
  const base = text(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || fallback;
  let candidate = base;
  let index = 2;
  while (existingIds.includes(candidate)) {
    candidate = `${base}-${index}`;
    index += 1;
  }
  return candidate;
}

function text(value) {
  return String(value || "").trim();
}

function sanitizePrograms(programs) {
  return programs.map((program) => ({
    id: String(program.id),
    name: String(program.name || "Program"),
    domain: String(program.domain || "General"),
    status: ["active", "maintenance", "mastered", "paused"].includes(program.status) ? program.status : "active",
    masteredDate: program.masteredDate || "",
    masteryDate: program.masteryDate || "",
    objective: String(program.objective || ""),
    dataCollectionType: normalizeSkillDataCollectionType(program.dataCollectionType),
    targets: (program.targets || []).map((target) => ({
      id: String(target.id),
      name: String(target.name || "Target"),
      status: ["active", "maintenance", "mastered", "paused"].includes(target.status) ? target.status : "active",
      dateAdded: target.dateAdded || "",
      masteredDate: target.masteredDate || "",
      masteryDate: target.masteryDate || "",
      maintenanceDate: target.maintenanceDate || "",
      note: target.note || ""
    }))
  }));
}

function sanitizeDomains(domains) {
  return [...new Set(domains.map((domain) => String(domain || "").trim()).filter(Boolean))];
}

function sanitizeParentGoals(goals) {
  return goals
    .map((goal) => {
      const opportunities = Number(goal.opportunities || 0);
      const independent = Number(goal.independent || 0);
      const prompted = Number(goal.prompted || 0);
      const denominator = opportunities || independent + prompted;
      const status = ["active", "mastered"].includes(String(goal.status || "").toLowerCase())
        ? String(goal.status).toLowerCase()
        : "";
      const masteredDate = String(goal.masteredDate || "").trim();
      const masteredAt = String(goal.masteredAt || "").trim();
      return {
        ...(goal.id ? { id: String(goal.id) } : {}),
        ...(goal.parentTrainingGoalId ? { parentTrainingGoalId: String(goal.parentTrainingGoalId) } : {}),
        ...(goal.goalId ? { goalId: String(goal.goalId) } : {}),
        ...(goal.targetId ? { targetId: String(goal.targetId) } : {}),
        goalName: String(goal.goalName || "").trim(),
        targetName: String(goal.targetName || "").trim(),
        opportunities,
        independent,
        prompted,
        promptLevel: String(goal.promptLevel || "verbal"),
        fidelity: denominator > 0 ? Math.round((independent / denominator) * 100) : 0,
        ...(status ? { status } : {}),
        ...(masteredDate ? { masteredDate } : {}),
        ...(masteredAt ? { masteredAt } : {}),
        ...(typeof goal.mastered === "boolean" ? { mastered: goal.mastered } : {}),
        ...(typeof goal.active === "boolean" ? { active: goal.active } : {})
      };
    })
    .filter((goal) => goal.goalName && goal.targetName);
}

function sanitizeRbtPerformanceAreas(areas) {
  return areas
    .map((area) => ({
      id: String(area.id || crypto.randomUUID()),
      label: String(area.label || "").trim()
    }))
    .filter((area) => area.label);
}

function sanitizePlanChangeLog(changes) {
  return changes.map((change) => ({
    id: String(change.id || crypto.randomUUID()),
    clientId: String(change.clientId || ""),
    sessionId: String(change.sessionId || ""),
    sessionDate: String(change.sessionDate || change.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
    serviceCode: String(change.serviceCode || ""),
    context: String(change.context || ""),
    date: String(change.date || new Date().toISOString().slice(0, 10)),
    timestamp: String(change.timestamp || new Date().toISOString()),
    type: String(change.type || "plan-updated"),
    domain: String(change.domain || ""),
    programId: String(change.programId || ""),
    programName: String(change.programName || ""),
    objective: String(change.objective || ""),
    behaviorId: String(change.behaviorId || ""),
    behaviorName: String(change.behaviorName || ""),
    targetId: String(change.targetId || ""),
    targetName: String(change.targetName || ""),
    field: String(change.field || ""),
    fromValue: String(change.fromValue || ""),
    toValue: String(change.toValue || ""),
    note: String(change.note || ""),
    fromStatus: String(change.fromStatus || ""),
    toStatus: String(change.toStatus || "")
  }));
}

function savePlanSoapEdit(client, { record, expectedUpdatedAt }, actor, db, req) {
  const code = record?.serviceCode;
  const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
  if (!["97151", "97155"].includes(code) || !record.id || !String(record.note || "").trim()) fail("Enter note text before saving.");
  const key = "note" + code + "History";
  const history = client[key] || [];
  const previous = history.find(item => item.id === record.id);
  if (previous ? !expectedUpdatedAt || previous.updatedAt !== expectedUpdatedAt : expectedUpdatedAt !== null) {
    fail("This note changed in another editor. Copy your edits and reload to review the latest version.", 409);
  }
  const status = normalizedSoapNoteStatus(record);
  const locked = previous && normalizedSoapNoteStatus(previous) !== "draft";
  if (Boolean(locked) !== (status === "amended")) fail("Only finalized notes may be amended. Finalized notes require an amendment.", 409);
  if (status === "amended" && !record.amendmentReason?.trim()) fail("Amendment reason is required.");
  const errors = validateSoapNotePayload(record);
  if (errors.length) fail(errors.join(" "));
  const now = new Date(Math.max(Date.now(), (Date.parse(previous?.updatedAt) || 0) + 1)).toISOString();
  const [saved] = sanitizeNoteHistoryEntries([{
    ...record, createdAt: previous?.createdAt || now, updatedAt: now,
    sessionId: previous?.sessionId || record.sessionId || record.id,
    lastSavedBy: status === "draft" ? actor.id : previous?.lastSavedBy,
    lastSavedAt: status === "draft" ? now : previous?.lastSavedAt,
    finalizedAt: locked ? previous.finalizedAt : status === "finalized" ? now : "",
    finalizedBy: locked ? previous.finalizedBy : status === "finalized" ? actor.id : "",
    finalizedSnapshot: previous?.finalizedSnapshot || null,
    amendments: previous?.amendments || [],
    amendedAt: locked ? now : "", amendedBy: locked ? actor.id : ""
  }], code);
  if (locked) {
    const snapshot = ({note,date,startTime,endTime,setting,caregiverPresent,rbtPresent,providerSignature,providerCredential,signatureDate}) =>
      ({note,date,startTime,endTime,setting,caregiverPresent,rbtPresent,providerSignature,providerCredential,signatureDate});
    saved.amendments = [...saved.amendments, {
      id: crypto.randomUUID(), reason: saved.amendmentReason, amendedAt: now, amendedBy: actor.id,
      before: snapshot(previous), after: snapshot(saved)
    }];
  }
  // Preserve unmatched legacy text without manufacturing a second clinical record.
  const legacy = client["note" + code];
  if (legacy && !history.some(item => item.note === legacy)) client["legacyNote" + code] ??= legacy;
  client[key] = [saved, ...history.filter(item => item.id !== saved.id)];
  client["note" + code] = saved.note;
  client.soapHistoryRevision = crypto.randomUUID();
  const action = status === "draft" ? "soap-note-draft-saved" : status === "amended" ? "soap-note-amended" : "soap-note-finalized";
  logAudit(db, req, actor, action, { clientId: client.id, details: { serviceCode: code, noteId: saved.id, status } });
}

function sanitizeNoteHistoryEntries(entries, serviceCode) {
  if (!Array.isArray(entries)) return [];
  return entries
    .filter((entry) => entry && typeof entry === "object")
    .map((entry) => {
      const now = new Date().toISOString();
      const hadExplicitStatus = Boolean(entry.status || entry.noteStatus || entry.finalized);
      const status = hadExplicitStatus ? normalizedSoapNoteStatus(entry) : "finalized";
      const finalized = status === "finalized" || status === "amended";
      const finalizedAt = String(entry.finalizedAt || (finalized ? entry.updatedAt || entry.createdAt || now : ""));
      const finalizedBy = String(entry.finalizedBy || (finalized ? entry.lastSavedBy || "migration" : ""));
      const base = {
        id: String(entry.id || crypto.randomUUID()),
        sessionId: String(entry.sessionId || entry.id || ""),
        serviceCode,
        note: String(entry.note || ""),
        date: String(entry.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
        createdAt: String(entry.createdAt || now),
        updatedAt: String(entry.updatedAt || entry.createdAt || now),
        providerSignature: String(entry.providerSignature || ""),
        providerCredential: String(entry.providerCredential || ""),
        startTime: String(entry.startTime || ""),
        endTime: String(entry.endTime || ""),
        setting: String(entry.setting || ""),
        caregiverPresent: Boolean(entry.caregiverPresent),
        rbtPresent: Boolean(entry.rbtPresent),
        signatureDate: String(entry.signatureDate || ""),
        activityLabel: String(entry.activityLabel || ""),
        status,
        noteStatus: status,
        finalized,
        lastSavedAt: String(entry.lastSavedAt || ""),
        lastSavedBy: String(entry.lastSavedBy || ""),
        finalizedAt,
        finalizedBy,
        amendedAt: String(entry.amendedAt || ""),
        amendedBy: String(entry.amendedBy || ""),
        amendmentReason: String(entry.amendmentReason || ""),
        amendments: Array.isArray(entry.amendments) ? entry.amendments : []
      };
      return {
        ...base,
        finalizedSnapshot: entry.finalizedSnapshot || (finalized ? {
          note: base.note,
          date: base.date,
          startTime: base.startTime,
          endTime: base.endTime,
          setting: base.setting,
          caregiverPresent: base.caregiverPresent,
          rbtPresent: base.rbtPresent,
          providerSignature: base.providerSignature,
          providerCredential: base.providerCredential,
          signatureDate: base.signatureDate,
          finalizedAt: base.finalizedAt,
          finalizedBy: base.finalizedBy
        } : null)
      };
    })
    .filter((entry) => entry.note.trim())
    .sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
}

function createNoteHistoryEntry(serviceCode, note, metadata = {}) {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    sessionId: String(metadata.sessionId || ""),
    serviceCode,
    note: String(note || "").trim(),
    date: String(metadata.date || now.slice(0, 10)).slice(0, 10),
    createdAt: String(metadata.createdAt || now),
    updatedAt: String(metadata.updatedAt || now),
    providerSignature: String(metadata.providerSignature || ""),
    providerCredential: String(metadata.providerCredential || ""),
    startTime: String(metadata.startTime || ""),
    endTime: String(metadata.endTime || ""),
    setting: String(metadata.setting || ""),
    caregiverPresent: Boolean(metadata.caregiverPresent),
    rbtPresent: Boolean(metadata.rbtPresent),
    signatureDate: String(metadata.signatureDate || now.slice(0, 10)),
    activityLabel: String(metadata.activityLabel || ""),
    status: "finalized",
    noteStatus: "finalized",
    finalized: true,
    lastSavedAt: "",
    lastSavedBy: "",
    finalizedAt: String(metadata.finalizedAt || now),
    finalizedBy: String(metadata.finalizedBy || "migration"),
    amendedAt: "",
    amendedBy: "",
    amendmentReason: "",
    amendments: [],
    finalizedSnapshot: {
      note: String(note || "").trim(),
      date: String(metadata.date || now.slice(0, 10)).slice(0, 10),
      startTime: String(metadata.startTime || ""),
      endTime: String(metadata.endTime || ""),
      setting: String(metadata.setting || ""),
      caregiverPresent: Boolean(metadata.caregiverPresent),
      rbtPresent: Boolean(metadata.rbtPresent),
      providerSignature: String(metadata.providerSignature || ""),
      providerCredential: String(metadata.providerCredential || ""),
      signatureDate: String(metadata.signatureDate || now.slice(0, 10)),
      finalizedAt: String(metadata.finalizedAt || now),
      finalizedBy: String(metadata.finalizedBy || "migration")
    }
  };
}

function ensureClientNoteHistories(db) {
  let changed = false;
  db.clients = Array.isArray(db.clients) ? db.clients : [];
  db.clients.forEach((client) => {
    const legacy97151 = String(client.note97151 || "").trim();
    const legacy97155 = String(client.note97155 || "").trim();
    let note97151History = sanitizeNoteHistoryEntries(client.note97151History || [], "97151");
    let note97155History = sanitizeNoteHistoryEntries(client.note97155History || [], "97155");
    if (legacy97151 && !note97151History.length) {
      note97151History = [
        createNoteHistoryEntry("97151", legacy97151, {
          date: client.profile?.assessment?.date || client.planUpdatedAt || client.updatedAt || client.createdAt
        }),
        ...note97151History
      ];
      changed = true;
    }
    if (legacy97155 && !note97155History.length) {
      note97155History = [
        createNoteHistoryEntry("97155", legacy97155, {
          date: client.planUpdatedAt || client.updatedAt || client.createdAt
        }),
        ...note97155History
      ];
      changed = true;
    }
    const latest97151 = note97151History[0]?.note || "";
    const latest97155 = note97155History[0]?.note || "";
    if (!Array.isArray(client.note97151History) || JSON.stringify(client.note97151History) !== JSON.stringify(note97151History)) {
      client.note97151History = note97151History;
      changed = true;
    }
    if (!Array.isArray(client.note97155History) || JSON.stringify(client.note97155History) !== JSON.stringify(note97155History)) {
      client.note97155History = note97155History;
      changed = true;
    }
    if (!legacy97151 && latest97151) {
      client.note97151 = latest97151;
      changed = true;
    }
    if (!legacy97155 && latest97155) {
      client.note97155 = latest97155;
      changed = true;
    }
  });
  return changed;
}
