function formatMetricValue(value, graphType) {
  if (value === null || value === undefined || value === "") return "Unavailable";
  if (typeof value === "number") {
    return graphType === "behavior" ? `${value}` : `${value}%`;
  }
  return String(value);
}

export function buildCompactGraphAnalysisSentence(entry, graphType) {
  if (!entry) return "";
  if (entry.treatmentObservationCount < 3 && entry.interpretation) return entry.interpretation;
  const metrics = [
    `Baseline: ${formatMetricValue(entry.baselineLevel, graphType)}`,
    `Treatment: ${formatMetricValue(entry.treatmentLevel ?? entry.treatmentAverage, graphType)}`,
    `Change: ${formatMetricValue(entry.changeFromBaseline ?? entry.difference, graphType)}${(entry.relativePercentChange || entry.percentChange) && !String(entry.relativePercentChange || entry.percentChange).includes("unavailable") ? ` (${entry.relativePercentChange || entry.percentChange})` : ""}`,
    `Trend: ${entry.trendDisplay || entry.trendDirection || "Unavailable"}`
  ];
  return `${metrics.join(". ")}. ${String(entry.interpretation || "").trim()}`.replace(/\s+/g, " ").trim();
}

export function parseNumberedObjectives(source = "") {
  const text = String(source || "").replace(/\r\n/g, "\n").trim();
  if (!text) return [];

  const matches = [...text.matchAll(/(?:^|[\n\s])(\d+)\.\s+(?=[A-Z"\[])/g)];
  if (!matches.length) {
    return [text.replace(/\s+/g, " ").trim()].filter(Boolean);
  }

  return matches.map((match, index) => {
    const numberToken = `${match[1]}.`;
    const numberIndex = match.index + match[0].lastIndexOf(numberToken);
    const contentStart = numberIndex + numberToken.length;
    const nextMatch = matches[index + 1];
    const nextIndex = nextMatch
      ? nextMatch.index + nextMatch[0].lastIndexOf(`${nextMatch[1]}.`)
      : text.length;
    return text
      .slice(contentStart, nextIndex)
      .replace(/\s+/g, " ")
      .trim();
  }).filter(Boolean);
}

function sortObjectKeys(value) {
  if (Array.isArray(value)) return value.map(sortObjectKeys);
  if (!value || typeof value !== "object") return value;
  return Object.keys(value).sort().reduce((result, key) => {
    result[key] = sortObjectKeys(value[key]);
    return result;
  }, {});
}

export function sanitizeTrendVisibilityMap(source = {}, allowedKeys = []) {
  const allowed = new Set((allowedKeys || []).filter(Boolean));
  return Object.entries(source || {}).reduce((result, [key, value]) => {
    if (allowed.has(key)) result[key] = Boolean(value);
    return result;
  }, {});
}

function sanitizeText(value) {
  return String(value || "").trim();
}

export function sanitizeAssessmentDocumentRefs(source = {}) {
  const normalizeList = (value) => {
    if (!Array.isArray(value)) return [];
    return value.reduce((result, item) => {
      const fileId = sanitizeText(item?.fileId || item?.id);
      if (!fileId) return result;
      result.push({
        fileId,
        originalFileName: sanitizeText(item?.originalFileName || item?.fileName),
        uploadedAt: sanitizeText(item?.uploadedAt || item?.createdAt),
        fileSize: Number.isFinite(Number(item?.fileSize)) ? Math.max(0, Number(item.fileSize)) : 0,
        contentType: sanitizeText(item?.contentType || item?.mimeType),
        storagePath: sanitizeText(item?.storagePath || item?.relativePath || item?.s3Key),
        objectKey: sanitizeText(item?.objectKey || item?.s3Key),
        clientId: sanitizeText(item?.clientId),
        documentType: sanitizeText(item?.documentType || item?.type)
      });
      return result;
    }, []);
  };

  return {
    assessmentGrid: normalizeList(source.assessmentGrid),
    standardizedAssessmentGrid: normalizeList(source.standardizedAssessmentGrid)
  };
}

function selectLatestTreatmentLine(lines = []) {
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
}

// Profile phases supersede the entire legacy store. Return source records intact for writes.
export function graphPhaseStoreSource(profile, legacy = profile?.funderReport?.customPhaseLines) {
  const lines = profile?.graphPhaseLines;
  return Object.keys(sanitizeCustomPhaseLines(lines)).length ? lines : legacy || {};
}

export function sanitizeCustomPhaseLines(source = {}) {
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
  return Object.entries(source).reduce((result, [graphKey, lines]) => {
    const key = sanitizeText(graphKey);
    if (!key || !Array.isArray(lines)) return result;
    const normalized = lines.reduce((entries, line) => {
      const phaseType = allowedPhaseTypes.has(sanitizeText(line?.phaseType))
        ? sanitizeText(line?.phaseType)
        : "environmental";
      const date = sanitizeText(line?.date);
      const hidden = Boolean(line?.hidden);
      const deleted = Boolean(line?.deleted);
      const label = sanitizeText(line?.label) || (phaseType === "userTreatmentOverride" ? "Treatment" : "");
      const normalizedPhaseType = phaseType === "userTreatmentOverride"
        ? "treatment"
        : phaseType === "environmentalChange"
          ? "environmental"
          : phaseType === "objectiveChange"
            ? "objective"
            : phaseType === "targetMastered"
              ? "mastered"
              : phaseType;
      const source = allowedSources.has(sanitizeText(line?.source))
        ? sanitizeText(line?.source)
        : phaseType === "userTreatmentOverride"
          ? "user"
          : "user";
      if (
        (normalizedPhaseType === "environmental" && !deleted && !date)
        || (normalizedPhaseType === "treatment" && !hidden && !deleted && !date)
      ) {
        return entries;
      }
      entries.push({
        ...(key.startsWith("parent:") && typeof line?.parentGoalName === "string" && line.parentGoalName ? { parentGoalName: line.parentGoalName } : {}),
        ...(key.startsWith("parent:") && line?.baselineObservationKey ? { baselineObservationKey: sanitizeText(line.baselineObservationKey) } : {}),
        ...(line?.historicalDecision === true ? {historicalDecision:true,baselineBefore:line.baselineBefore === true,clinicalPhase:line.clinicalPhase === "baseline" ? "baseline" : "intervention",decidedBy:sanitizeText(line.decidedBy),decidedAt:sanitizeText(line.decidedAt),sessionId:sanitizeText(line.sessionId)} : {}),
        ...(line?.historicalDecision && line.initial === true ? {initial:true} : {}),
        ...(line?.historicalDecision && line.position === "after-date" ? {position:"after-date"} : {}),
        ...(line?.effectiveAt ? {effectiveAt:sanitizeText(line.effectiveAt),clinicalPhase:sanitizeText(line.clinicalPhase),sessionId:sanitizeText(line.sessionId),initial:Boolean(line.initial)} : {}),
        id: sanitizeText(line?.id) || (normalizedPhaseType === "treatment" ? `${key}:treatment` : `${key}:${date}:${label.toLowerCase()}`),
        graphId: key,
        graphType: sanitizeText(line?.graphType) || key.split(":")[0] || "",
        targetId: sanitizeText(line?.targetId),
        behaviorId: sanitizeText(line?.behaviorId),
        caregiverTargetId: sanitizeText(line?.caregiverTargetId),
        date,
        label,
        lineStyle: sanitizeText(line?.lineStyle) === "solid" ? "solid" : "dashed",
        note: sanitizeText(line?.note),
        phaseType: normalizedPhaseType,
        source,
        editable: line?.editable !== false,
        hidden,
        deleted,
        createdAt: sanitizeText(line?.createdAt),
        updatedAt: sanitizeText(line?.updatedAt)
      });
      return entries;
    }, []);
    const treatmentLine = selectLatestTreatmentLine(normalized);
    const deduped = [
      ...normalized.filter((line) => line.phaseType !== "treatment"),
      ...(treatmentLine ? [treatmentLine] : [])
    ];
    if (deduped.length) {
      result[key] = deduped.sort((a, b) => {
        if (a.phaseType !== b.phaseType) {
          return a.phaseType === "treatment" ? -1 : 1;
        }
        return (a.date || "").localeCompare(b.date || "") || a.label.localeCompare(b.label);
      });
    }
    return result;
  }, {});
}

function normalizedKeyPart(value) {
  return sanitizeText(value).toLowerCase();
}

function normalizeSkillStatus(status = "active") {
  if (status === "maintenance") return "mastered";
  if (status === "paused") return "paused";
  return status === "mastered" ? "mastered" : "active";
}

const masteryDateFields = [
  "masteredDate",
  "masteryDate",
  "masteredAt",
  "completedAt",
  "statusChangedAt",
  "maintenanceDate"
];

function normalizeDateOnly(value = "") {
  const text = sanitizeText(value);
  if (!text) return "";
  const candidate = text.includes("T") ? text.slice(0, 10) : text;
  const match = candidate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return "";
  return validReportDate(candidate) ? candidate : "";
}

function explicitMasteryDate(source = {}) {
  for (const field of masteryDateFields) {
    const date = normalizeDateOnly(source?.[field]);
    if (date) return date;
  }
  return "";
}

function formatMasteryDate(value = "") {
  const date = normalizeDateOnly(value);
  if (!date) return "Mastery date unavailable";
  const [, year, month, day] = date.match(/^(\d{4})-(\d{2})-(\d{2})$/) || [];
  return `${Number(month)}/${Number(day)}/${year}`;
}

function isDateInRange(value = "", startDate = "", endDate = "") {
  const date = normalizeDateOnly(value);
  if (!date) return false;
  return (!startDate || date >= startDate) && (!endDate || date <= endDate);
}

export function skillAcquisitionGoalIdentity(goal = {}) {
  return sanitizeText(goal.programId || goal.goalId)
    || [
      normalizedKeyPart(goal.domain),
      normalizedKeyPart(goal.programName || goal.goalName),
      normalizedKeyPart(goal.objective)
    ].join("::");
}

export function skillAcquisitionTargetIdentity(target = {}) {
  return (target.programId && target.targetId ? JSON.stringify([sanitizeText(target.programId), sanitizeText(target.targetId)]) : sanitizeText(target.targetId))
    || [
      normalizedKeyPart(target.domain),
      normalizedKeyPart(target.programName),
      normalizedKeyPart(target.targetName)
    ].join("::");
}

export function summarizeSkillAcquisitionReport({
  programs = [],
  planChangeLog = [],
  addressed = null,
  startDate = "",
  endDate = ""
} = {}) {
  const goalMap = new Map();
  const goalChangeMap = new Map();
  const periodTargets = new Map();
  const historicalTargets = [];
  const targetStatusMap = {
    mastered: new Map(),
    paused: new Map(),
    active: new Map()
  };

  // Index once. A status change for a target is never a program mastery event.
  const programsById = new Map();
  const targetsById = new Map();
  function recordDecision(map, key, change) {
    const date = normalizeDateOnly(change.date);
    if (!key || !date) return;
    if (!map.has(key)) map.set(key, {});
    const history = map.get(key);
    if (normalizeSkillStatus(change.toStatus) === "mastered" && (!history.mastery || date < history.mastery.date)) {
      history.mastery = { ...change, date };
    }
    if (date <= endDate && (!history.last || date >= history.last.date)) history.last = { ...change, date };
    if (date > endDate && (!history.next || date < history.next.date)) history.next = { ...change, date };
  }
  for (const change of planChangeLog || []) {
    if (change?.type === "program-status-changed") recordDecision(programsById, skillAcquisitionGoalIdentity(change), change);
    if (change?.type === "target-status-changed" && change.programId && change.targetId) {
      recordDecision(targetsById, skillAcquisitionTargetIdentity(change), change);
    }
  }

  function statusAtEnd(item, history) {
    if (addressed && history?.next) return normalizeSkillStatus(history.next.fromStatus || history.last?.toStatus || item.status);
    return normalizeSkillStatus(item.status);
  }
  function decisionDate(item, history) {
    // A generic status timestamp is only evidence on an explicitly mastered record.
    const explicit = explicitMasteryDate({ masteredDate: item.masteredDate, masteryDate: item.masteryDate,
      masteredAt: item.masteredAt, maintenanceDate: item.maintenanceDate });
    const first = [explicit, history?.mastery?.date].filter(Boolean).sort()[0];
    return first || (normalizeSkillStatus(item.status) === "mastered" ? explicitMasteryDate(item) : "");
  }

  for (const program of programs || []) {
    const goal = {
      programId: sanitizeText(program.id), goalId: sanitizeText(program.id),
      programName: sanitizeText(program.name), goalName: sanitizeText(program.name),
      domain: normalizeDomainName(program.domain), objective: sanitizeText(program.objective)
    };
    const key = skillAcquisitionGoalIdentity(goal);
    const history = programsById.get(key);
    goal.status = statusAtEnd(program, history);
    goal.masteredDate = decisionDate(program, history);
    goalMap.set(key, goal);
    if (isDateInRange(goal.masteredDate, startDate, endDate)) goalChangeMap.set(key, goal);

    for (const target of program.targets || []) {
      const entry = { targetId: sanitizeText(target.id), targetName: sanitizeText(target.name),
        programId: goal.programId, programName: goal.programName, domain: goal.domain, objective: goal.objective };
      const id = skillAcquisitionTargetIdentity(entry);
      const changes = targetsById.get(id);
      entry.status = statusAtEnd(target, changes);
      const date = decisionDate(target, changes);
      entry.masteredDate = entry.status === "mastered" ? date : "";
      if (isDateInRange(date, startDate, endDate)) periodTargets.set(id, { ...entry, masteredDate: date });
      for (const map of Object.values(targetStatusMap)) map.delete(id);
      targetStatusMap[entry.status].set(id, entry);
    }
  }

  // Retain dated decisions for archived items; prefer the captured plan's domain and names.
  for (const [id, {mastery}] of programsById) {
    if (goalMap.has(id) || !mastery || !isDateInRange(mastery.date, startDate, endDate)) continue;
    goalChangeMap.set(id, { ...mastery, domain: normalizeDomainName(mastery.domain),
      programName: sanitizeText(mastery.programName), masteredDate: mastery.date, status: "mastered" });
  }
  for (const [id, {mastery}] of targetsById) {
    if (!mastery || !isDateInRange(mastery.date, startDate, endDate)
      || Object.values(targetStatusMap).some(map => map.has(id))) continue;
    const program = goalMap.get(mastery.programId);
    periodTargets.set(id, { ...mastery, domain: program?.domain || normalizeDomainName(mastery.domain),
      programName: program?.programName || sanitizeText(mastery.programName),
      targetName: sanitizeText(mastery.targetName), masteredDate: mastery.date });
  }

  if (addressed) {
    // Documented mastery is itself clinical work, even without a scored trial that day.
    const programIds = new Set([...addressed.programs, ...goalChangeMap.keys()]);
    for (const target of periodTargets.values()) programIds.add(target.programId);
    // A recorded visit can outlive its catalog entry. Keep the denominator
    // without assigning a status or guessing a replacement clinical domain.
    for (const programId of programIds) {
      if (goalMap.has(programId) || goalChangeMap.has(programId)) continue;
      const prior = programsById.get(programId)?.last;
      goalMap.set(programId, { programId, domain: prior?.domain || "Domain unavailable" });
    }
    for (const key of addressed.targets) {
      if (periodTargets.has(key) || Object.values(targetStatusMap).some(map => map.has(key))) continue;
      const [programId, targetId] = JSON.parse(key);
      const program = goalMap.get(programId) || goalChangeMap.get(programId);
      historicalTargets.push({ programId, targetId, domain: program?.domain || "Domain unavailable" });
    }
    for (const [key] of goalMap) if (!programIds.has(key)) goalMap.delete(key);
    for (const map of Object.values(targetStatusMap)) {
      for (const key of map.keys()) if (!addressed.targets.has(key) && !periodTargets.has(key)) map.delete(key);
    }
    // Achievements take precedence over later reopening in mutually exclusive period counts.
    for (const key of periodTargets.keys()) {
      targetStatusMap.active.delete(key);
      targetStatusMap.paused.delete(key);
    }
  }

  const masteredTargets = [...targetStatusMap.mastered.values()]
    .sort((a, b) => a.domain.localeCompare(b.domain) || a.programName.localeCompare(b.programName) || a.targetName.localeCompare(b.targetName));
  const masteredTargetsDuringPeriod = [...periodTargets.values()]
    .sort((a, b) => (a.masteredDate || "").localeCompare(b.masteredDate || "") || a.domain.localeCompare(b.domain) || a.programName.localeCompare(b.programName) || a.targetName.localeCompare(b.targetName));

  const masteredGoalsDuringPeriod = [...goalChangeMap.values()]
    .filter((goal) => isDateInRange(goal.masteredDate, startDate, endDate))
    .sort((a, b) => (a.masteredDate || "").localeCompare(b.masteredDate || "") || a.domain.localeCompare(b.domain) || a.programName.localeCompare(b.programName));
  const onHoldTargets = [...targetStatusMap.paused.values()].sort((a, b) => a.domain.localeCompare(b.domain) || a.programName.localeCompare(b.programName) || a.targetName.localeCompare(b.targetName));
  const activeTargets = [...targetStatusMap.active.values()].sort((a, b) => a.domain.localeCompare(b.domain) || a.programName.localeCompare(b.programName) || a.targetName.localeCompare(b.targetName));
  const domainBreakdown = buildSkillDomainBreakdown({
    goals: [...goalMap.values()],
    addressedTargets: addressed ? [...masteredTargets, ...historicalTargets] : null,
    masteredGoalsDuringPeriod,
    activeTargets,
    onHoldTargets,
    masteredTargetsDuringPeriod
  });

  return {
    masteredGoalsDuringPeriod,
    undatedMasteredGoals: [...goalMap.values()].filter(goal => goal.status === "mastered" && !goal.masteredDate).length,
    masteredTargetsDuringPeriod,
    masteredTargets,
    onHoldTargets,
    activeTargets,
    domainBreakdown,
    periodScoped: Boolean(addressed),
    debug: {
      masteredTargetsCount: masteredTargets.length,
      masteredTargetIds: masteredTargets.map((target) => target.targetId),
      masteredTargetGoalMap: masteredTargets.map((target) => ({
        targetId: target.targetId,
        programId: target.programId,
        programName: target.programName
      })),
      deduplicatedMasteredGoalIds: masteredGoalsDuringPeriod.map((goal) => goal.programId || goal.goalId).filter(Boolean),
      masteredGoalCount: masteredGoalsDuringPeriod.length,
      masteredTargetsDuringPeriodCount: masteredTargetsDuringPeriod.length,
      masteredTargetsDuringPeriodIds: masteredTargetsDuringPeriod.map((target) => target.targetId)
    },
    totals: {
      masteredGoals: masteredGoalsDuringPeriod.length,
      masteredTargets: masteredTargetsDuringPeriod.length,
      onHoldTargets: onHoldTargets.length,
      activeTargets: activeTargets.length,
      totalTargets: addressed ? domainBreakdown.reduce((sum,row) => sum + row.totalTargets, 0)
        : new Set([...periodTargets.keys(), ...targetStatusMap.paused.keys(), ...targetStatusMap.active.keys()]).size
    }
  };
}

function normalizeDomainName(value = "") {
  return sanitizeText(value || "General") || "General";
}

function skillDomainIdentity(value = "") {
  return normalizeDomainName(value).toLowerCase();
}

function toRoundedPercent(numerator, denominator, detailed) {
  if (!denominator) return "0%";
  return (100 * numerator / denominator).toFixed(detailed ? 1 : 0) + "%";
}

function buildSkillDomainBreakdown({ goals, masteredGoalsDuringPeriod, activeTargets, onHoldTargets,
  masteredTargetsDuringPeriod, addressedTargets }) {
  const domains = new Map();
  function domain(item) {
    const key = skillDomainIdentity(item.domain);
    if (!domains.has(key)) domains.set(key, {
      domain: normalizeDomainName(item.domain), activeGoals: 0, masteredGoals: 0, onHoldGoals: 0,
      activeTargets: 0, masteredTargets: 0, onHoldTargets: 0, programs: new Set(), targets: new Set()
    });
    return domains.get(key);
  }
  const achieved = new Set(masteredGoalsDuringPeriod.map(skillAcquisitionGoalIdentity));
  for (const goal of goals) {
    const row = domain(goal);
    const key = skillAcquisitionGoalIdentity(goal);
    row.programs.add(key);
    if (achieved.has(key)) continue;
    if (goal.status === "active") row.activeGoals++;
    if (goal.status === "paused") row.onHoldGoals++;
  }
  for (const goal of masteredGoalsDuringPeriod) {
    const row = domain(goal);
    row.programs.add(skillAcquisitionGoalIdentity(goal));
    row.masteredGoals++;
  }
  for (const [items, column] of [[activeTargets, "activeTargets"], [onHoldTargets, "onHoldTargets"],
    [masteredTargetsDuringPeriod, "masteredTargets"]]) {
    for (const target of items) {
      const row = domain(target);
      row.targets.add(skillAcquisitionTargetIdentity(target));
      row[column]++;
    }
  }
  // Previously mastered and undated items with measured work remain in the denominator.
  for (const target of addressedTargets || []) domain(target).targets.add(skillAcquisitionTargetIdentity(target));
  return [...domains.values()].map(({ programs, targets, ...row }) => ({
    ...row,
    ...(addressedTargets ? { totalGoals: programs.size, totalTargets: targets.size } : {}),
    percentGoalsMastered: toRoundedPercent(row.masteredGoals, programs.size, !!addressedTargets),
    percentTargetsMastered: toRoundedPercent(row.masteredTargets, targets.size, !!addressedTargets)
  })).sort((a, b) => a.domain.localeCompare(b.domain));
}

function skillGoalLabel(goal = {}) {
  const heading = sanitizeText(goal.domain) ? `${sanitizeText(goal.domain)}: ` : "";
  return `${heading}${sanitizeText(goal.objective || goal.programName || goal.goalName)} - Mastered: ${formatMasteryDate(goal.masteredDate)}`.trim();
}

function skillTargetLabel(target = {}, options = {}) {
  const prefix = [sanitizeText(target.programName), sanitizeText(target.domain)].filter(Boolean).join(" / ");
  const label = prefix
    ? `${prefix}: ${sanitizeText(target.targetName)}`
    : sanitizeText(target.targetName);
  return options.includeMasteryDate
    ? `${label} - Mastered: ${formatMasteryDate(target.masteredDate)}`
    : label;
}

export function buildEditableSkillAcquisitionSummary(model = {}) {
  const masteredGoals = Array.isArray(model.masteredGoalsDuringPeriod) ? model.masteredGoalsDuringPeriod : [];
  const masteredTargets = Array.isArray(model.masteredTargetsDuringPeriod)
    ? model.masteredTargetsDuringPeriod
    : Array.isArray(model.masteredTargets)
      ? model.masteredTargets
      : [];
  const onHoldTargets = Array.isArray(model.onHoldTargets) ? model.onHoldTargets : [];
  const activeTargets = Array.isArray(model.activeTargets) ? model.activeTargets : [];
  const domainBreakdown = Array.isArray(model.domainBreakdown) ? model.domainBreakdown : [];
  const totals = model.totals || {
    masteredGoals: masteredGoals.length,
    masteredTargets: masteredTargets.length,
    onHoldTargets: onHoldTargets.length,
    activeTargets: activeTargets.length,
    totalTargets: masteredTargets.length + onHoldTargets.length + activeTargets.length
  };
  const narrative = `During this authorization period, the client mastered ${masteredGoals.length} skill acquisition goal${masteredGoals.length === 1 ? "" : "s"} and ${masteredTargets.length} skill acquisition target${masteredTargets.length === 1 ? "" : "s"}. ${activeTargets.length} target${activeTargets.length === 1 ? "" : "s"} remain active and ${onHoldTargets.length} target${onHoldTargets.length === 1 ? "" : "s"} ${onHoldTargets.length === 1 ? "is" : "are"} currently on hold. Continued intervention is recommended to promote generalization, maintenance, and acquisition of remaining treatment targets.`;

  const lines = [
    "Status Summary:",
    `- Goals mastered during authorization period: ${totals.masteredGoals || 0}`,
    `- Mastered skill acquisition targets: ${totals.masteredTargets || 0} during authorization period`,
    `- Active skill acquisition targets: ${totals.activeTargets || 0}`,
    `- Skill acquisition targets on hold: ${totals.onHoldTargets || 0}`,
    `- Total skill acquisition targets reviewed: ${totals.totalTargets || 0}`
  ];

  const undatedTargets = (model.masteredTargets || []).filter(target => !target.masteredDate).length;
  if (undatedTargets || model.undatedMasteredGoals) {
    lines.push(`Mastery date unavailable for ${model.undatedMasteredGoals || 0} goal(s) and ${undatedTargets} target(s). These decisions cannot be attributed to this authorization period.`);
  }

  if (domainBreakdown.length && !model.periodScoped) {
    lines.push(
      "",
      "Domain Breakdown:",
      "| Domain | Active Goals | Mastered Goals | On-Hold Goals | % Goals Mastered | Active Targets | Mastered Targets | On-Hold Targets | % Targets Mastered |",
      "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |"
    );
    domainBreakdown.forEach((row) => {
      lines.push(`| ${row.domain} | ${row.activeGoals} | ${row.masteredGoals} | ${row.onHoldGoals} | ${row.percentGoalsMastered} | ${row.activeTargets} | ${row.masteredTargets} | ${row.onHoldTargets} | ${row.percentTargetsMastered} |`);
    });
  }

  lines.push(
    "",
    "Goals Mastered During Authorization Period:"
  );

  if (masteredGoals.length) {
    masteredGoals.forEach((goal) => lines.push(`- ${skillGoalLabel(goal)}`));
  } else {
    lines.push("No skill acquisition goals were mastered during this authorization period.");
  }

  lines.push("", "Mastered Skill Acquisition Targets:");
  if (masteredTargets.length) {
    masteredTargets.forEach((target) => lines.push(`- ${skillTargetLabel(target, { includeMasteryDate: true })}`));
  } else {
    lines.push("No skill acquisition targets were mastered during this authorization period.");
  }

  lines.push("", "On Hold Skill Acquisition Targets:");
  if (onHoldTargets.length) {
    onHoldTargets.forEach((target) => lines.push(`- ${skillTargetLabel(target)}`));
  } else {
    lines.push("No skill acquisition targets are currently on hold.");
  }

  lines.push("", "Narrative summary:", narrative);
  return lines.join("\n");
}

export function buildFunderDraftRecord({
  clientId = "",
  startDate = "",
  endDate = "",
  sections = {},
  generatedSectionAutofill = {},
  fadePlanRows = [],
  serviceHours = [],
  graphPreferences = {},
  excludedGraphs,
  includedContent = {},
  displaySettings = {},
  editedGraphAnalysis = {},
  assessmentDocuments = {},
  customPhaseLines = {},
  existingDraft = {},
  clinicalSnapshot = existingDraft.clinicalSnapshot,
  now = new Date().toISOString()
} = {}) {
  const previousCreatedAt = existingDraft?.metadata?.createdAt || existingDraft?.createdAt || now;
  return {
    ...(clinicalSnapshot ? { clinicalSnapshot } : {}),
    metadata: {
      clientId: String(clientId || ""),
      reportingPeriod: {
        startDate: String(startDate || ""),
        endDate: String(endDate || "")
      },
      draftStatus: "draft",
      createdAt: previousCreatedAt,
      updatedAt: now,
      lastSavedAt: now,
      generatedSectionAutofill: sortObjectKeys(generatedSectionAutofill)
    },
    startDate: String(startDate || ""),
    endDate: String(endDate || ""),
    ...sections,
    fadePlanRows: Array.isArray(fadePlanRows) ? fadePlanRows : [],
    serviceHours: Array.isArray(serviceHours) ? serviceHours : [],
    includedContent: {
      programIds: Array.isArray(includedContent.programIds) ? includedContent.programIds : [],
      targetIds: Array.isArray(includedContent.targetIds) ? includedContent.targetIds : [],
      behaviorIds: Array.isArray(includedContent.behaviorIds) ? includedContent.behaviorIds : [],
      parentTrainingGoalIds: Array.isArray(includedContent.parentTrainingGoalIds) ? includedContent.parentTrainingGoalIds : []
    },
    settings: {
      excludedGraphs: [...(excludedGraphs ?? existingDraft.settings?.excludedGraphs ?? [])].sort(),
      graphPreferences: sortObjectKeys(graphPreferences),
      displaySettings: sortObjectKeys(displaySettings)
    },
    editedGraphAnalysis: sortObjectKeys(editedGraphAnalysis),
    assessmentDocuments: sortObjectKeys(sanitizeAssessmentDocumentRefs(assessmentDocuments)),
    customPhaseLines: sortObjectKeys(sanitizeCustomPhaseLines(customPhaseLines))
  };
}

export function isLegacyGeneratedSkillAcquisitionSummary(value = "") {
  const text = String(value || "").trim();
  if (!text) return false;
  return text.includes("Status Summary:")
    && text.includes("Goals mastered during authorization period:")
    && text.includes("Mastered Skill Acquisition Targets:")
    && text.includes("On Hold Skill Acquisition Targets:")
    && text.includes("Narrative summary:");
}

export function estimateJsonBytes(value) {
  return new TextEncoder().encode(JSON.stringify(value || {})).length;
}

export function draftContainsLargeArtifacts(draft = {}) {
  const serialized = JSON.stringify(draft || {}).toLowerCase();
  return serialized.includes("data:application/pdf")
    || serialized.includes("data:image/")
    || serialized.includes("<html")
    || serialized.includes("<section class=\"report-document\"")
    || serialized.includes("base64,");
}

export function hasMeaningfulFunderReportDraft(draft = {}) {
  if (!draft || typeof draft !== "object") return false;
  const sections = Object.fromEntries(Object.entries(draft).filter(([key]) => !["metadata", "includedContent", "settings", "editedGraphAnalysis"].includes(key)));
  return Object.entries(sections).some(([key, value]) => {
    if (Array.isArray(value)) return value.length > 0;
    if (key === "assessmentDocuments") {
      return Object.values(sanitizeAssessmentDocumentRefs(value)).some((items) => items.length > 0);
    }
    if (key === "customPhaseLines") {
      return Object.values(sanitizeCustomPhaseLines(value)).some((items) => items.length > 0);
    }
    if (key === "assessmentGrid" || key === "standardizedAssessmentGrid") return false;
    return String(value || "").trim().length > 0;
  });
}

export const completedSessionDisclosure = "Each distinct session with a finalized SOAP note counts once. An amendment retains the original session identity.";

export function validReportDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

function withdrawnReportRecord(record) {
  return record.deleted || record.deletedAt || record.discarded || record.discardedAt
    || [record.status, record.noteStatus].some(status =>
      ["deleted", "discarded", "abandoned", "invalid"].includes(String(status || "").trim().toLowerCase()));
}

function reportRevisionTime(record) {
  return Date.parse(record.updatedAt || record.lastSavedAt || record.createdAt) || 0;
}

// Session rows have stable IDs. A SOAP version, an appointment, or another
// record on the same day cannot establish that two rows represent one visit.
export function reportSessionRecords(sessions, clientId, startDate, endDate, preferOnTie) {
  const fullHistory = startDate === undefined && endDate === undefined;
  if (!clientId || (!fullHistory && (!validReportDate(startDate) || !validReportDate(endDate) || startDate > endDate))) return [];
  const records = new Map();
  const disputed = new Set();
  for (const row of sessions) {
    if (row?.clientId !== clientId || typeof row.id !== "string" || !row.id.trim()) continue;
    const previous = records.get(row.id);
    if (previous) {
      const revision = reportRevisionTime(row) - reportRevisionTime(previous);
      if (revision < 0) continue;
      if (revision === 0) {
        // Equal revisions cannot resolve conflicting clinical dates or withdrawals.
        if (previous.date !== row.date || withdrawnReportRecord(previous) || withdrawnReportRecord(row)) disputed.add(row.id);
        else if (preferOnTie?.(row, previous)) records.set(row.id, row);
        continue;
      }
      disputed.delete(row.id);
    }
    records.set(row.id, row);
  }
  return [...records.values()].filter(row => !disputed.has(row.id) && !withdrawnReportRecord(row)
    && validReportDate(row.date) && (fullHistory || (row.date >= startDate && row.date <= endDate)));
}

function hasFinalizedSoap(record) {
  const snapshot = record.finalizedSnapshot;
  const status = String(record.noteStatus || record.status || "").trim().toLowerCase();
  if (record.finalized === false || (status && !["finalized", "amended"].includes(status))) return false;
  if (!status && record.finalized !== true) return false;
  if (![record.soapNote, record.note, snapshot?.soapNote, snapshot?.note].some(text => typeof text === "string" && text.trim())) return false;

  // The history migration can synthesize a final status, timestamp and snapshot.
  // An imported measurement or migrated note needs evidence of clinical sign-off.
  const signer = String(record.finalizedBy || snapshot?.finalizedBy || "").trim();
  if ([signer, snapshot?.finalizedBy].some(value => String(value || "").toLowerCase() === "migration")) return false;
  if (record.source === "historical_import" || record.historicalImport || record.note !== undefined) {
    const finalizedAt = record.finalizedAt || snapshot?.finalizedAt;
    if (!signer || !Number.isFinite(Date.parse(finalizedAt))) return false;
    if (record.note !== undefined && snapshot?.finalizedBy === record.lastSavedBy
        && snapshot?.finalizedAt === (record.updatedAt || record.createdAt) && signer === record.lastSavedBy) return false;
  }
  return true;
}

function preferUnconfirmedSoap(row, previous) {
  return !hasFinalizedSoap(row) && hasFinalizedSoap(previous);
}

export function reportSessionCounts(sessions, client, startDate, endDate) {
  const clientId = client?.id;
  const reviewed = reportSessionRecords(sessions, clientId, startDate, endDate, preferUnconfirmedSoap);
  const eligible = new Map(reviewed.map(row => [row.id, row]));
  const serviceCodes = new Set(["97153", "97155", "97156", "parent-training", "97151"]);
  const completed = new Set(reviewed.filter(row => !row.clinicalDataOnly
    && serviceCodes.has(String(row.serviceCode || row.serviceType || "97153")) && hasFinalizedSoap(row)).map(row => row.id));
  const parentCompleted = reviewed.filter(row => completed.has(row.id)
    && ["parent-training", "97156"].includes(String(row.serviceCode || row.serviceType))).length;

  // A 97151/97155 history can be the only record of a completed session.
  // Never revive a withdrawn, out-of-period, or date-disputed session via a linked note.
  const sessionIds = new Set(sessions.filter(row => row?.clientId === clientId).map(row => row.id));
  const history = ["97151", "97155"].flatMap(code => (client?.[`note${code}History`] || [])
    .filter(note => note && (!note.clientId || note.clientId === clientId))
    .map(note => ({ ...note, id: note.sessionId || note.id, clientId, serviceCode: code })));
  let standalone = 0;
  for (const note of reportSessionRecords(history, clientId, startDate, endDate, preferUnconfirmedSoap)) {
    if (!hasFinalizedSoap(note)) continue;
    const row = eligible.get(note.id);
    if (sessionIds.has(note.id) && (!row || row.date !== note.date || String(row.serviceCode || row.serviceType) !== note.serviceCode)) continue;
    if (!row) standalone++;
    completed.add(note.id);
  }
  return { reviewed: reviewed.length + standalone, completed: completed.size, parentCompleted };
}
