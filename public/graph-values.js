// Graph-time validation only: never infer the provenance of a stored zero.
export function graphNumericValue(value) {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && !value.trim()) return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

export function normalizeBehaviorPhase(value) {
  const phase = String(value || "").trim().toLowerCase();
  if (phase === "baseline") return "baseline";
  if (phase === "intervention" || phase === "treatment") return "intervention";
  return null;
}

export function documentedBehaviorPhase(observation) {
  // Both the old behavior form and importer wrote "intervention" for a blank phase.
  if (observation.phase === "intervention" && observation.phaseDocumented !== true) return null;
  return normalizeBehaviorPhase(observation.phase);
}
