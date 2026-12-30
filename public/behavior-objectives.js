export function objectiveTemplate() {
  return [20, 40, 60, 80, 95, 100].map((reduction, index) => ({
    label: index === 5 ? "LTO" : `STO ${index + 1}`, reduction, months: 3, status: "Active"
  }));
}

export function objectiveTarget(baseline, reduction) {
  if (!baseline || !Number.isFinite(baseline.value) || !Number.isFinite(reduction)
      || reduction < 0 || reduction > 100) return null;
  return Number((baseline.value * (100 - reduction) / 100).toPrecision(14));
}

const targetFormat = new Intl.NumberFormat("en-US", { useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatObjectiveTarget(value) {
  return targetFormat.format(value);
}

export function objectiveWording(name, baseline, { reduction, months }) {
  const target = objectiveTarget(baseline, reduction);
  const measure = baseline?.unit === "instances/session" ? "average frequency" : "measured level";
  const unit = baseline?.unit === "instances/session" ? "instances per session" : baseline?.unit;
  const limit = target === null ? "" : `, maintaining an average of no more than ${formatObjectiveTarget(target)} ${unit}`;
  return `The client will demonstrate a reduction of at least ${reduction}% in the ${measure} of ${name} from baseline${limit} across ${months} consecutive month${months === 1 ? "" : "s"}.`;
}
