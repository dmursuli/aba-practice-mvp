import { behaviorDecisionDates } from "../public/report-behavior-levels.js";
import { graphPhaseStoreSource, sanitizeCustomPhaseLines, validReportDate } from "../public/report-utils.js";
import { historicalTargetInventory } from "./historical-targets.mjs";
import { buildParentTrainingChartModels, firstParentObservations, validParentObservation, validParentPhaseDate } from "../public/parent-training-graphs.js";
import { parentTrainingGoalKey } from "../public/parent-training-report.js";
import crypto from 'node:crypto';
import { clinicalPhaseOf, programPhaseAt } from '../public/charts.js';
import { graphNumericValue } from '../public/graph-values.js';
import { historicalProgramDates, skillObservationValue, skillIntroductionDates } from '../public/skill-graph-measurements.js';

export const BASELINE_REQUIRED = 'Collect at least one baseline observation before beginning treatment.';
export function programPhaseRecords(client, programId) {
  return graphPhaseStoreSource(client.profile)[`skill:${programId}`] || [];
}
function clinicalPhaseRecords(client, programId) {
  const key = `skill:${programId}`;
  return sanitizeCustomPhaseLines({ [key]: programPhaseRecords(client, programId) })[key] || [];
}
function fail(message, status = 400) { throw Object.assign(new Error(message), {status}); }
function appendPhase(client, programId, phase, context, now, initial = false) {
  const key = `skill:${programId}`;
  const record = {id:crypto.randomUUID(), graphId:key, graphType:'skill', phaseType:'environmental',
    clinicalPhase:phase, label:phase === 'intervention' ? 'Treatment' : 'Baseline', date:context.sessionDate,
    effectiveAt:now, sessionId:context.sessionId || '', initial, source:'user', lineStyle:'solid',
    editable:false, createdAt:now, updatedAt:now};
  client.profile = {...client.profile, graphPhaseLines:{...graphPhaseStoreSource(client.profile),
    [key]:[...programPhaseRecords(client,programId),record]}};
  return record;
}
// Called only for newly submitted program IDs, never at startup or during reads.
export function initializeNewProgramPhases(client, previousIds, context, now = new Date().toISOString()) {
  for (const program of client.programs || []) {
    if (!previousIds.has(program.id) && !programPhaseRecords(client,program.id).length) {
      appendPhase(client,program.id,'baseline',context,now,true);
    }
  }
}
export function hasProgramBaseline(db, client, programId) {
  const records=clinicalPhaseRecords(client,programId);
  const introductions = skillIntroductionDates(client.programs || [], client.planChangeLog);
  return (db.sessions || []).filter(session=>session.clientId===client.id).some(session =>
    (session.programs || []).filter(program=>program.programId===programId).some(program =>
      (program.targets || [program]).some(point=>{
        if (!point.targetId || point.targetId === programId || session.date < introductions.get(JSON.stringify([programId, point.targetId]))) return false;
        return skillObservationValue(point, undefined, session) !== null && programPhaseAt(records,{...point,x:session.date,recordedAt:point.recordedAt || session.recordedAt})==='baseline';
      })));
}

// Mutate only the requested program's new phase records, the active session's
// newly appended observations, and append-only 97155 change history. No SOAP write.
export function applyProgramClinicalAction(db, clientId, programId, payload, actor, now = new Date().toISOString()) {
  if (!['admin','bcba'].includes(actor?.role)) fail('Only authorized treatment-planning roles may change program phases or save 97155 probes.',403);
  const client=db.clients.find(client=>client.id===clientId);
  const program=client?.programs?.find(program=>program.id===programId)
    || (client && payload.action==='classify-historical'
      ? historicalTargetInventory(client,db.sessions || []).find(program=>program.id===programId) : null);
  if (!program) fail('Program not found.',404);
  const context=payload.sessionContext || {};
  if (!context.sessionId || !/^\d{4}-\d{2}-\d{2}$/.test(context.sessionDate || '') || context.clientId!==clientId) fail('An active 97155 session and clinical date are required.');
  const note=(client.note97155History || []).find(note=>(note.sessionId || note.id)===context.sessionId);
  const noteStatus=String(note?.noteStatus || note?.status || '').trim().toLowerCase();
  if (note && (note.finalized || note.finalizedAt || note.amendedAt || String(note.id || '').startsWith('legacy-') || !['draft',''].includes(noteStatus))) fail('This 97155 note is closed. Start a new clinical session.',409);
  if (note?.lastSavedBy && note.lastSavedBy!==actor.id) fail('This active 97155 session belongs to another provider.',403);
  if (note && note.date!==context.sessionDate) fail('The active session date cannot change.',409);
  let session=(db.sessions || []).find(session=>session.id===context.sessionId);
  if (session && (session.clientId!==clientId || session.date!==context.sessionDate || !session.clinicalDataOnly || session.createdBy!==actor.id)) fail('The active clinical session does not match.',409);
  const records=clinicalPhaseRecords(client,programId);
  const phase=programPhaseAt(records,{x:context.sessionDate,recordedAt:now});
  let change;
  if (payload.action==='classify-historical') {
    if (payload.confirmed !== true) fail('Confirm the historical clinical phase decision before saving.');
    if (records.some(record=>clinicalPhaseOf(record))) fail('This program already has an explicit clinical phase. Review the existing phases instead.',409);
    const dates=historicalProgramDates(programId,(db.sessions || []).filter(session=>session.clientId===clientId),client);
    if (!dates.length) fail('No eligible recorded observations exist for this program.');
    if (!['first','date'].includes(payload.boundaryMode)) fail('Choose a historical Treatment boundary.');
    const singleHistoricalDate=payload.boundaryMode==='first' && dates.length===1;
    const date=payload.boundaryMode==='first' ? (dates[1] || dates[0]) : payload.startDate;
    if (!dates.includes(date)) fail('Choose a date containing an eligible recorded observation.');
    if (typeof payload.baselineBefore !== 'boolean') fail('Explicitly choose whether earlier observations are Baseline.');
    const baselineBefore=payload.boundaryMode==='first' || payload.baselineBefore;
    const key=`skill:${programId}`;
    const record={id:crypto.randomUUID(),graphId:key,graphType:'skill',phaseType:'environmental',
      clinicalPhase:'intervention',label:'Treatment',date,historicalDecision:true,baselineBefore,
      ...(singleHistoricalDate ? {effectiveAt:now,position:'after-date'} : {}),
      decidedBy:actor.id,decidedAt:now,sessionId:context.sessionId,source:'user',editable:false,lineStyle:'solid',
      createdAt:now,updatedAt:now,
      note:singleHistoricalDate
        ? `BCBA-entered historical classification. All historical observations on ${date} are Baseline; Treatment established afterward at confirmation.`
        : `BCBA-entered historical classification. Treatment from ${date}; earlier observations ${baselineBefore?'are Baseline':'remain unclassified'}.`};
    const additions=[];
    if (singleHistoricalDate) {
      // Date-only Baseline covers historical observations without inventing times.
      // The real confirmation time activates Treatment, even on today's date.
      const {effectiveAt,position,...baseline}=record;
      additions.push({...baseline,id:crypto.randomUUID(),clinicalPhase:'baseline',label:'Baseline',initial:true});
    }
    additions.push(record);
    client.profile={...client.profile,graphPhaseLines:{...graphPhaseStoreSource(client.profile),[key]:[...programPhaseRecords(client,programId),...additions]}};
    change={type:'program-phase-changed',toValue:'Treatment',note:record.note};
  } else if (payload.action==='start-treatment') {
    if (phase!=='baseline') fail('Start Treatment is available only while the program is in Baseline.',409);
    if (!hasProgramBaseline(db,client,programId)) fail(BASELINE_REQUIRED);
    appendPhase(client,programId,'intervention',context,now);
    change={type:'program-phase-changed',fromValue:'Baseline',toValue:'Treatment',note:'Baseline performance reviewed; treatment explicitly started.'};
  } else if (payload.action==='establish-baseline') {
    if (phase) fail('This program already has an explicit phase.',409);
    appendPhase(client,programId,'baseline',context,now,true);
    change={type:'program-phase-changed',toValue:'Baseline',note:'Baseline established prospectively.'};
  } else if (payload.action==='save-observation') {
    if (!phase) fail('Establish a program phase before saving a 97155 observation.');
    const target=program.targets?.find(target=>target.id===payload.targetId);
    if (!target) fail('Select a target in this program.');
    const value=graphNumericValue(payload.value);
    const type=program.dataCollectionType==='frequency' ? 'frequency' : 'percent_correct';
    if (value===null || value<0 || (type==='percent_correct' && value>100) || (type==='frequency' && !Number.isInteger(value))) fail('Enter a valid observation (0–100 percent or a nonnegative whole frequency).');
    if (!session) {
      session={id:context.sessionId,clientId,agency:client.agency,date:context.sessionDate,serviceType:'97155',serviceCode:'97155',clinicalDataOnly:true,
        status:'draft',createdBy:actor.id,therapist:actor.name || actor.username,createdAt:now,
        startTime:context.startTime || '',endTime:context.endTime || '',setting:context.setting || '',programs:[],behaviors:[]};
      (db.sessions ||= []).push(session);
    }
    let group=session.programs.find(group=>group.programId===programId);
    if (!group) {group={programId,targets:[]};session.programs.push(group);}
    group.targets.push({id:crypto.randomUUID(),targetId:target.id,dataCollectionType:type,
      [type==='frequency'?'frequency':'independence']:value,recordedAt:now,phase,
      phaseRecordId:records.filter(record => clinicalPhaseOf(record) && record.date<=context.sessionDate && (!record.effectiveAt || record.effectiveAt<=now)).slice().sort((a,b)=>a.date.localeCompare(b.date) || String(a.effectiveAt || '').localeCompare(String(b.effectiveAt || ''))).at(-1)?.id});
    change={type:'program-observation-recorded',targetId:target.id,targetName:target.name,
      fromValue:phase,toValue:String(value),note:`${phase==='baseline'?'Baseline probe':'Clinical observation'} recorded: ${value}${type==='percent_correct'?'%':' count'}.`};
  } else fail('Unsupported program action.');
  const entry={id:crypto.randomUUID(),clientId,sessionId:context.sessionId,sessionDate:context.sessionDate,date:context.sessionDate,
    serviceCode:'97155',context:'treatment-planning',timestamp:now,programId,programName:program.name,...change};
  client.planChangeLog=[...(client.planChangeLog || []),entry];
  return {client,session:session || null};
}

// Called inside the scoped graph write transaction, against full client history.
export function appendParentPhaseDecision(client, sessions, payload, actor, now = new Date().toISOString()) {
  if (!["bcba", "admin"].includes(actor?.role)) fail("Clinical editing permission is required.", 403);
  const { graphKey, action, observationKey } = payload;
  const charts = buildParentTrainingChartModels(sessions.filter(session => session.clientId === client.id));
  const matches = charts.filter(item => `parent:${item.goalKey}` === graphKey);
  const chart = matches[0];
  const configured = (client.profile?.parentTrainingGoals || []).filter(goal =>
    `parent:${parentTrainingGoalKey({ goalName: goal.goalName })}` === graphKey);
  const names = new Set([...matches, ...configured].map(item => item.goalName));
  if (names.size > 1) fail("Multiple goal names share this graph identifier. A phase decision would affect both.", 409);
  if (!names.size) fail("Parent training goal not found.", 404);
  const store = graphPhaseStoreSource(client.profile);
  const existing = store[graphKey] || [];
  const [parentGoalName] = names;
  const records = (sanitizeCustomPhaseLines({ [graphKey]: existing })[graphKey] || [])
    .filter(record => !record.parentGoalName || record.parentGoalName === parentGoalName);
  const phases = records.filter(record => clinicalPhaseOf(record));
  const treatment = action === "start-treatment";
  if (!["first-baseline", "start-baseline", "start-treatment"].includes(action)) fail("Choose a clinical phase action.");
  if (action !== "first-baseline" && phases.some(record => !treatment || clinicalPhaseOf(record) !== "baseline")) {
    fail("This goal already has a clinical phase. Review the saved decisions.", 409);
  }
  const date = payload.date;
  let anchor;
  if (action === "first-baseline") {
    const candidates = chart ? firstParentObservations(chart) : [];
    anchor = candidates.find(point => point.parentObservationKey === observationKey);
    if (!observationKey || !anchor?.sessionId || anchor.x !== date) {
      fail("The first observation could not be uniquely identified. Review the current history.", 409);
    }
    if (phases.some(record => record.baselineObservationKey) || programPhaseAt(records, anchor)) {
      fail("This observation already has an explicit phase decision. Review the saved history.", 409);
    }
  }
  if (!validParentPhaseDate(date)) fail("Choose a valid clinical date.");
  if (treatment && phases.length) {
    if (phases.some(record => record.date >= date)) fail("Choose a Treatment date after the Baseline date.");
    const hasBaseline = chart?.series.some(item => item.points.some(point =>
      validParentObservation(point) && point.x < date && programPhaseAt(records, point) === "baseline"));
    if (!hasBaseline) fail(BASELINE_REQUIRED);
  }
  const record = {
    id: crypto.randomUUID(), graphId: graphKey, graphType: "parent", parentGoalName, phaseType: "environmental",
    date, label: anchor ? "Baseline (first observation)" : treatment ? "Treatment" : "Baseline", clinicalPhase: treatment ? "intervention" : "baseline",
    historicalDecision: true, baselineBefore: false, decidedAt: now, decidedBy: actor.id,
    sessionId: anchor?.sessionId || "", ...(anchor ? { baselineObservationKey: observationKey } : {}),
    source: "user", editable: false, lineStyle: "solid", createdAt: now, updatedAt: now
  };
  client.profile = { ...client.profile, graphPhaseLines: { ...store, [graphKey]: [...existing, record] } };
}

export function appendBehaviorPhaseDecision(client, sessions, payload, actor, now = new Date().toISOString()) {
  const { graphKey, action, date, baselineBefore } = payload;
  if (!["admin", "bcba"].includes(actor?.role)) fail("Clinical access required.", 403);
  const behaviorId = graphKey.slice("behavior:".length);
  if (graphKey !== "behavior:" + behaviorId || behaviorId === "overview"
    || !client.behaviors?.some(item => item.id === behaviorId)) fail("Behavior not found.", 404);
  const correcting = action === "correct-decision";
  const treatment = correcting ? payload.phase === "treatment" : action === "start-treatment";
  if (!treatment && (correcting ? payload.phase !== "baseline" : action !== "start-baseline")) fail("Choose Baseline or Treatment.");
  if (payload.confirmed !== true || (treatment && typeof baselineBefore !== "boolean")
    || (!treatment && baselineBefore !== false)) fail("Confirm how earlier observations should be classified.");
  const store = graphPhaseStoreSource(client.profile);
  const existing = store[graphKey] || [];
  const records = (sanitizeCustomPhaseLines({ [graphKey]: existing })[graphKey] || [])
    .filter(record => clinicalPhaseOf(record) && !["auto", "autoTreatment"].includes(record.source));
  const reason = typeof payload.reason === "string" ? payload.reason.trim() : "";
  const original = correcting && records.find(record => record.id === payload.decisionId);
  const superseded = new Set();
  if (correcting) {
    if (!reason) fail("Enter a reason for the correction.");
    if (!original || original.effectiveAt || !["baseline", "intervention"].includes(clinicalPhaseOf(original))) {
      fail("This phase decision is unavailable or has changed. Reload the plan.", 409);
    }
    if (date === original.date && clinicalPhaseOf(original) === (treatment ? "intervention" : "baseline")
      && Boolean(original.baselineBefore) === baselineBefore) fail("Change the phase decision before saving.");
    superseded.add(original.id);
    // Confirming a legacy treatment line used to retain the underlying line
    // alongside its explicit decision. Both represent the same boundary.
    for (const other of records) {
      if (other.id === original.id) continue;
      if (other.date === original.date && original.historicalDecision && !other.historicalDecision
        && other.phaseType === "treatment" && clinicalPhaseOf(original) === "intervention") {
        superseded.add(other.id);
        continue;
      }
      if (other.date === original.date || (other.date < original.date ? date <= other.date : date >= other.date)) {
        fail("The corrected date must remain strictly between neighboring phase decisions.", 409);
      }
      if (baselineBefore && other.date < original.date) fail("Earlier phase decisions must be preserved.", 409);
    }
  }
  const latest = records.map(record => record.date).sort().at(-1);
  // A clinician may explicitly resolve the unknown period before a legacy line.
  const confirmLegacy = !correcting && treatment && latest === date && records.every(record =>
    !record.historicalDecision && !record.effectiveAt && record.phaseType === "treatment");
  if (!correcting && latest && date <= latest && !confirmLegacy) fail("Review the saved phases and choose a later date.", 409);
  const offset = payload.timezoneOffset;
  const today = Number.isInteger(offset) && Math.abs(offset) <= 840
    ? new Date(Date.parse(now) - offset * 60000).toISOString().slice(0, 10) : now.slice(0, 10);
  if (!validReportDate(date) || date > today || (date !== today && date !== original?.date && !confirmLegacy && !behaviorDecisionDates(sessions, client.id, behaviorId).includes(date))) {
    fail("Choose a date with a recorded observation for this behavior.");
  }
  if (!correcting && baselineBefore && records.length && !confirmLegacy) fail("Earlier phase decisions must be preserved.", 409);
  const record = {
    id: crypto.randomUUID(), graphId: graphKey, graphType: "behavior", behaviorId,
    phaseType: "environmental", clinicalPhase: treatment ? "intervention" : "baseline",
    label: treatment ? "Treatment" : "Baseline", date, historicalDecision: true, baselineBefore,
    decidedBy: actor.id, decidedAt: now, sessionId: "", source: "user", editable: false,
    lineStyle: "solid", createdAt: now, updatedAt: now
  };
  if (correcting) {
    const replaced = [];
    const effective = existing.flatMap(line => {
      const id = line?.id || sanitizeCustomPhaseLines({ [graphKey]: [line] })[graphKey]?.[0]?.id;
      if (!superseded.has(id)) return [line];
      replaced.push(line);
      return id === original.id ? [record] : [];
    });
    if (replaced.length !== superseded.size) fail("Ambiguous phase identity. Reload the plan.", 409);
    client.profile = { ...client.profile, graphPhaseLines: { ...store, [graphKey]: effective } };
    return { graphKey, original, replaced, corrected: record, reason };
  }
  client.profile = { ...client.profile, graphPhaseLines: { ...store, [graphKey]: [...existing, record] } };
  return record;
}

// The general graph editor cannot bypass the timed 97155 workflow or remove its
// provenance. Clinicians can append supported phase annotations prospectively.
export function validateManagedPhaseEdit(client, next, graphKey) {
  const saved = graphPhaseStoreSource(client.profile);
  for (const key of new Set([...Object.keys(saved), ...Object.keys(next)])) {
    if (!key.startsWith("behavior:") || saved[key] === next[key]) continue;
    const incoming = next[key] || [];
    const existing = saved[key] || [];
    // Legacy unscoped imports can still restore ordinary graph lines. A graph
    // editor must never create, replace or remove a clinical decision.
    if (graphKey !== key && ![...existing, ...incoming].some(line => line.historicalDecision || line.effectiveAt)) continue;
    const clinical = lines => (sanitizeCustomPhaseLines({ [key]: lines })[key] || [])
      .filter(line => clinicalPhaseOf(line) || line.historicalDecision || line.effectiveAt || line.phaseType === "treatment");
    if (JSON.stringify(clinical(existing)) !== JSON.stringify(clinical(incoming))) {
      fail("Use Treatment Plan to manage behavior phases.", 409);
    }
  }
  for (const [key, records] of Object.entries(saved)) {
    if (!Array.isArray(records)) continue;
    const managed=records.filter(record=>record.effectiveAt || record.historicalDecision);
    if (!managed.length) continue;
    const incoming=next[key] || [];
    for (const record of managed) {
      const match=incoming.find(item=>item.id===record.id);
      if (!match || Object.entries(record).some(([field,value])=>match[field]!==value)) fail('Timed program phases must be retained. Use the program clinical workflow to add a phase transition.',409);
    }
    const added=incoming.filter(record=>!records.some(old=>old.id===record.id));
    if (added.some(record=>clinicalPhaseOf(record)==='intervention')) fail('Use Start Treatment in Treatment Planning to begin intervention.',409);
  }
}
