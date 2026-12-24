import { behaviorLevels } from "./report-behavior-levels.js";
import { behaviorObjectiveReport } from "./report-behavior-objectives.js";
import { clinicalPhaseOf } from "./charts.js";
import { validReportDate } from "./report-utils.js";
import { skillObservationValue, skillGraphMeasurement, skillIntroductionDates } from "./skill-graph-measurements.js";
export function generateSoapNote(session, lookups, client = {}) {
  const clientName = lookups.clientName(session.clientId);
  const caregiverText = session.caregiverPresent
    ? "Caregiver was present during the session."
    : "Caregiver was not present during the session.";
  const trainingText = session.caregiverTraining
    ? "Caregiver training occurred during the visit."
    : "Caregiver training did not occur during the visit.";
  const transitionText = transitionPhrase(session.transitions);
  const affectText = affectPhrase(session.affect);

  const dates = skillIntroductionDates(client?.programs || [], client?.planChangeLog);
  const percentages = [];
  const targetLines = targetEntries(session).map((target) => {
    const programName = lookups.programName(target.programId);
    const targetName = lookups.targetName(target.programId, target.targetId);
    const beforeIntroduction = session.date < dates.get(JSON.stringify([target.programId, target.targetId]));
    const value = beforeIntroduction ? null : skillObservationValue(target, undefined, session);
    const label = `${programName} - ${targetName}`;
    if (value === null) return `${label}: no performance measurement available.`;
    if (skillGraphMeasurement(target) === "frequency") return `${label}: frequency ${value}.`;
    percentages.push({ value, promptLevel: target.promptLevel });
    const trials = Number(target.trials) || Number(target.opportunities) || (Number(target.correct) + Number(target.incorrect));
    const counts = target.correct != null && trials > 0 ? ` (${target.correct}/${trials} correct)` : "";
    return `${label}: ${value}% independence${counts}, prompt level: ${target.promptLevel}.`;
  });

  const behaviorLines = session.behaviors.length
    ? session.behaviors.map((behavior) => {
        const parts = [`${lookups.behaviorName(behavior.behaviorId)}: ${behavior.frequency}`];
        if (behavior.duration) parts.push(`duration ${behavior.duration}`);
        if (behavior.intensity) parts.push(`intensity ${behavior.intensity}`);
        return `${parts.join(", ")}.`;
      })
    : ["No tracked behaviors were recorded during this session."];

  const averageIndependence = percentages.length
    ? Math.round(percentages.reduce((sum, entry) => sum + entry.value, 0) / percentages.length)
    : null;
  const promptsNeeded = percentages.some(entry => entry.promptLevel !== "independent");
  const totalBehavior = session.behaviors.reduce((sum, behavior) => sum + Number(behavior.frequency || 0), 0);
  const barrierText = session.barriers === "none"
    ? "No barriers to treatment were observed."
    : `Barrier noted: ${humanize(session.barriers)}${session.barrierText ? ` (${session.barrierText})` : ""}.`;

  const progressInterpretation = averageIndependence === null ? "No percentage independence measurement was available." : averageIndependence >= 80
    ? `${clientName} demonstrated strong performance across targeted skills.`
    : averageIndependence >= 50
      ? `${clientName} demonstrated emerging progress and benefited from continued teaching opportunities.`
      : `${clientName} required increased support to complete targeted responses.`;

  const promptInterpretation = averageIndependence === null ? "" : promptsNeeded
    ? "Prompting remains clinically indicated to support acquisition and reduce errors."
    : "Targets were completed independently with minimal additional prompting indicated today.";

  const behaviorInterpretation = totalBehavior > 0
    ? `Behavior occurred ${totalBehavior} time${totalBehavior === 1 ? "" : "s"} and may have interfered with instructional momentum.`
    : "Tracked behavior did not interfere with treatment delivery.";

  return [
    `S: ${clientName} participated in a ${session.setting} session on ${formatDate(session.date)} from ${session.startTime} to ${session.endTime}. Affect was ${affectText}. Transitions were ${transitionText}. ${caregiverText} ${trainingText}`,
    "",
    `O: Skill targets included ${targetLines.map((line) => line.replace(/\.$/, "")).join("; ")}. Behavior data: ${behaviorLines.map((line) => line.replace(/\.$/, "")).join("; ")}. ${barrierText}${session.notes ? ` Additional note: ${session.notes}` : ""}`,
    "",
    `A: ${progressInterpretation}${averageIndependence === null ? "" : ` Average independence was ${averageIndependence}%. ${promptInterpretation}`} ${behaviorInterpretation}`,
    "",
    "P: Continue the current treatment plan under 97153. Continue differential reinforcement, error correction, and prompting/fading strategies as clinically appropriate. Continue behavior intervention strategies and monitor frequency, duration, and intensity during upcoming sessions.",
    "",
    signatureBlock(session.providerSignature, session.providerCredential, session.date)
  ].join("\n");
}

// Assessment findings are read from report-period records, never from a
// protocol session's change log. Keep free-text clinical notes out of SOAP.
export function assessmentBehaviorFindings({ behaviors, history, clientId, start, end, today, phaseConfig }) {
  if (!validReportDate(start) || !validReportDate(end) || end < start) return "";
  const configs = new Map(behaviors.map(item => [item.id, phaseConfig(item.id)]));
  const levels = behaviorLevels(history, end, configs);
  const report = behaviorObjectiveReport({ behaviors, history, clientId, start, end, today, levels,
    phaseConfig: id => configs.get(id) });
  const findings = report.details.map(item => item.name + " objectives: " +
    item.objectives.map(row => row.label + " — " + row.progress).join("; ") + ".");
  for (const behavior of behaviors) {
    const info = [];
    const [baseline, , , current] = levels.get(behavior.id);
    const reference = behavior.reductionObjectives?.baseline;
    if (reference && validReportDate(reference.end) && reference.end <= end) {
      info.push(`documented baseline ${reference.value} ${reference.unit} (${reference.start} to ${reference.end})`);
    } else if (baseline.count) {
      info.push(`baseline ${baseline.average} instances/session (${baseline.start} to ${baseline.end})`);
    }
    if (current.count && current.end >= start) {
      info.push(`four-week level ${current.average} instances/session (${current.start} to ${current.end}, n=${current.count})`);
    }
    for (const line of configs.get(behavior.id).phaseMarkers || []) {
      if (!["environmental", "environmentalChange"].includes(line.phaseType) || line.hidden || line.deleted
        || line.historicalDecision || line.effectiveAt || clinicalPhaseOf(line) || !line.label
        || !validReportDate(line.date) || line.date < start || line.date > end) continue;
      info.push(`graph annotation dated ${line.date}: “${line.label}”`);
    }
    if (info.length) findings.push(behavior.name + ": " + info.join("; ") + ".");
  }
  return findings.length ? " Behavior-reduction findings from the record include the following. " + findings.join(" ") : "";
}

export const NO_97155_TARGET_CHANGES_STATEMENT = "No skill acquisition target changes were documented for this session.";

export function planChangesFor97155Session(planChangeLog = [], sessionContext = "") {
  const context = normalize97155SessionContext(sessionContext);
  const entries = (Array.isArray(planChangeLog) ? planChangeLog : []).filter(change => {
    if (!["behavior-objectives-updated", "behavior-graph-activity"].includes(change?.type)) return true;
    // No date-only fallback or reconstruction from today's plan.
    return change.behaviorActivity && context.sessionId && change.sessionId === context.sessionId
      && context.clientId && change.clientId === context.clientId && change.serviceCode === "97155"
      && validReportDate(context.date) && change.sessionDate === context.date;
  });
  if (context.sessionId) {
    return entries.filter((change) => (
      matches97155Client(change, context.clientId)
      && String(change?.sessionId || change?.noteId || change?.soapNoteId || "").trim() === context.sessionId
    ));
  }
  if (!context.date) return [];
  return entries.filter((change) => (
    matches97155Client(change, context.clientId)
    && matches97155Context(change)
    && normalizeDateKey(change?.sessionDate || change?.date || change?.timestamp || change?.createdAt) === context.date
  ));
}

export function summarize97155TargetChanges(changes = []) {
  const summary = {
    clinicalObservations: [],
    phaseTransitions: [],
    programsIntroduced: [],
    targetsIntroduced: [],
    targetsMastered: [],
    targetsOnHold: [],
    targetsReactivated: [],
    targetsModified: [],
    targetsRemoved: [],
    behaviorChanges: [],
    behaviorActivity: [],
    protocolModifications: []
  };

  const entries = Array.isArray(changes) ? changes : [];
  const finalLifecycleEvents = new Map();
  // savePlan appends audit events; preserve that order (including timestamp ties).
  // This index affects narrative only and never edits or removes audit records.
  entries.forEach((change, index) => {
    const type = String(change?.type || "").toLowerCase();
    if (!["target-status-changed", "target-removed", "target-deleted"].includes(type)) return;
    const program = change.programId || change.programName || "";
    const target = change.targetId || change.targetName;
    // Legacy named targets can be grouped; unnamed/unidentified events cannot safely be merged.
    const key = target ? JSON.stringify([program, target]) : index;
    finalLifecycleEvents.set(key, index);
  });
  const effectiveLifecycleIndexes = new Set(finalLifecycleEvents.values());

  entries.forEach((change, index) => {
    const type = String(change?.type || "").toLowerCase();
    const targetLabel = targetChangeLabel(change);
    const programLabel = programChangeLabel(change);
    const modificationLabel = modificationChangeLabel(change);

    if (type === "program-observation-recorded") {
      addUnique(summary.clinicalObservations, `${targetLabel}: ${change.note || "Observation recorded"}`);
      return;
    }
    if (type === "program-phase-changed") {
      addUnique(summary.phaseTransitions, `${programLabel}: ${change.fromValue ? `${change.fromValue} → ` : ""}${change.toValue || "Phase updated"}. ${change.note || ""}`);
      return;
    }
    if (type === "program-added") {
      addUnique(summary.programsIntroduced, programLabel);
      return;
    }
    if (type === "target-added" || type === "target-introduced") {
      addUnique(summary.targetsIntroduced, targetLabel);
      return;
    }
    if (type === "target-status-changed") {
      if (!effectiveLifecycleIndexes.has(index)) return;
      const toStatus = normalizeStatus(change?.toStatus);
      if (toStatus === "mastered") {
        addUnique(summary.targetsMastered, targetLabel);
      } else if (toStatus === "paused" || toStatus === "hold" || toStatus === "on hold") {
        addUnique(summary.targetsOnHold, targetLabel);
      } else if (toStatus === "active") {
        addUnique(summary.targetsReactivated, targetLabel);
      }
      return;
    }
    if (type === "target-modified" || type === "target-updated") {
      addUnique(summary.targetsModified, modificationLabel || targetLabel);
      return;
    }
    if (type === "target-removed" || type === "target-deleted") {
      if (!effectiveLifecycleIndexes.has(index)) return;
      addUnique(summary.targetsRemoved, targetLabel);
      return;
    }
    if (type === "behavior-objectives-updated" || type === "behavior-graph-activity") {
      if (change.behaviorActivity) addUnique(summary.behaviorActivity, change.behaviorName + ": " + change.behaviorActivity);
      return;
    }
    if (type.startsWith("behavior-")) {
      addUnique(summary.behaviorChanges, modificationLabel || targetLabel || programLabel);
      return;
    }
    if (
      type === "program-status-changed"
      || type === "program-modified"
      || type === "program-updated"
      || type === "domain-added"
      || type === "domain-removed"
      || type.includes("protocol")
      || type.includes("prompt")
      || type.includes("criteria")
      || type.includes("reinforcement")
      || type.includes("phase")
      || type.includes("procedure")
    ) {
      addUnique(summary.protocolModifications, modificationLabel || programLabel || targetLabel || humanize(type));
    }
  });

  return summary;
}

export function format97155TargetChangeSummary(summary = {}) {
  const sentences = [];
  if (summary.behaviorActivity?.length) sentences.push("Behavior-reduction activity documented for this session: " + summary.behaviorActivity.join(". ") + ".");
  if (summary.clinicalObservations?.length) sentences.push(`Recorded clinical data: ${summary.clinicalObservations.join("; ")}`);
  if (summary.phaseTransitions?.length) sentences.push(`Program phases: ${summary.phaseTransitions.join("; ")}`);
  if (summary.programsIntroduced?.length) {
    sentences.push(`Programs introduced during the session included ${summary.programsIntroduced.join(", ")}.`);
  }
  if (summary.targetsIntroduced?.length) {
    sentences.push(`Targets introduced during the session included ${summary.targetsIntroduced.join(", ")}.`);
  }
  if (summary.targetsMastered?.length) {
    sentences.push(`Targets mastered included ${summary.targetsMastered.join(", ")}.`);
  }
  if (summary.targetsOnHold?.length) {
    sentences.push(`Targets placed on hold included ${summary.targetsOnHold.join(", ")}.`);
  }
  if (summary.targetsReactivated?.length) {
    sentences.push(`Targets reactivated included ${summary.targetsReactivated.join(", ")}.`);
  }
  if (summary.targetsModified?.length) {
    sentences.push(`Targets modified included ${summary.targetsModified.join(", ")}.`);
  }
  if (summary.targetsRemoved?.length) {
    sentences.push(`Targets removed included ${summary.targetsRemoved.join(", ")}.`);
  }
  if (summary.behaviorChanges?.length) {
    sentences.push(`Behavior-reduction tracking changes included ${summary.behaviorChanges.join(", ")}.`);
  }
  if (summary.protocolModifications?.length) {
    sentences.push(`Protocol modifications documented during the session included ${summary.protocolModifications.join(", ")}.`);
  }

  const hasSkillTargetChanges = [
    summary.targetsIntroduced,
    summary.targetsMastered,
    summary.targetsOnHold,
    summary.targetsReactivated,
    summary.targetsModified,
    summary.targetsRemoved
  ].some((items) => items?.length);
  if (!hasSkillTargetChanges) {
    sentences.push(NO_97155_TARGET_CHANGES_STATEMENT);
  }
  return sentences.join(" ");
}

function affectPhrase(value) {
  return {
    happy: "happy",
    engaged: "engaged",
    neutral: "neutral",
    tired: "tired",
    upset: "upset"
  }[value] || "neutral";
}

function transitionPhrase(value) {
  return {
    smooth: "smooth",
    typical: "typical",
    delayed: "delayed",
    difficult: "difficult"
  }[value] || "typical";
}

function humanize(value) {
  return String(value).replace(/-/g, " ");
}

function normalizeDateKey(value = "") {
  const text = String(value || "").trim();
  if (!text) return "";
  const isoCandidate = text.includes("T") ? text.slice(0, 10) : text;
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoCandidate)) return isoCandidate;
  const parsed = new Date(text.includes("T") ? text : `${text}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString().slice(0, 10);
}

function normalize97155SessionContext(value = "") {
  if (value && typeof value === "object") {
    return {
      clientId: String(value.clientId || "").trim(),
      sessionId: String(value.sessionId || value.noteId || value.id || "").trim(),
      date: normalizeDateKey(value.sessionDate || value.date || value.selectedDate || "")
    };
  }
  return {
    clientId: "",
    sessionId: "",
    date: normalizeDateKey(value)
  };
}

function matches97155Client(change = {}, clientId = "") {
  const changeClientId = String(change.clientId || "").trim();
  return !clientId || !changeClientId || changeClientId === clientId;
}

function matches97155Context(change = {}) {
  const serviceCode = String(change.serviceCode || change.sessionType || change.code || "").trim().toLowerCase();
  const context = String(change.context || change.sessionContext || change.activityLabel || "").trim().toLowerCase();
  if (!serviceCode && !context) return true;
  return serviceCode === "97155"
    || context.includes("97155")
    || context.includes("treatment")
    || context.includes("protocol");
}

function normalizeStatus(value = "") {
  const status = String(value || "").trim().toLowerCase();
  if (status === "maintenance") return "mastered";
  if (status === "paused" || status === "on-hold" || status === "on hold") return "paused";
  return status;
}

function targetChangeLabel(change = {}) {
  const programName = String(change.programName || "").trim();
  const targetName = String(change.targetName || change.behaviorName || change.toValue || change.fromValue || "").trim();
  return [programName, targetName].filter(Boolean).join(": ") || "target";
}

function programChangeLabel(change = {}) {
  return String(change.programName || change.domain || change.targetName || change.behaviorName || "").trim();
}

function modificationChangeLabel(change = {}) {
  const label = (change.targetId || change.targetName)
    ? targetChangeLabel(change)
    : (programChangeLabel(change) || targetChangeLabel(change));
  const field = String(change.field || "").trim();
  const fromValue = String(change.fromValue || "").trim();
  const toValue = String(change.toValue || "").trim();
  if (field && fromValue && toValue) return `${label} (${humanize(field)} changed from ${fromValue} to ${toValue})`;
  if (field && toValue) return `${label} (${humanize(field)} updated to ${toValue})`;
  if (field) return `${label} (${humanize(field)} updated)`;
  return label;
}

function addUnique(list, value) {
  const text = String(value || "").trim();
  if (text && !list.includes(text)) list.push(text);
}

function formatDate(value) {
  if (!value) return "";
  return new Date(`${value}T00:00:00`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric"
  });
}

function signatureBlock(signature, credential, date) {
  const signedBy = signature?.trim() || "Provider signature";
  const credentialText = credential?.trim() ? `, ${credential.trim()}` : "";
  return `Provider signature: ${signedBy}${credentialText}\nDate signed: ${formatDate(date)}`;
}

function targetEntries(session) {
  return (session.programs || []).flatMap((program) => {
    if (Array.isArray(program.targets)) {
      return program.targets.map((target) => ({ ...target, programId: program.programId }));
    }
    return [{ ...program, targetId: program.targetId || program.programId }];
  });
}
