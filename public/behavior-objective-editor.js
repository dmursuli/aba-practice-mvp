import { measurementKey, objectiveSelection } from "./behavior-objective-evaluation.js";
import { validReportDate } from "./report-utils.js";
import { formatObjectiveTarget, objectiveTemplate, objectiveTarget, objectiveWording } from "./behavior-objectives.js";

export function screeningMessage(result, requiredMonths) {
  if (result.suggested) return "Criterion met — Pending BCBA review";
  if (!result.months.length) {
    return result.reason?.startsWith("No complete monthly intervals")
      ? "Pending — Incomplete interval. " + result.reason : result.status;
  }
  const reasons = [];
  if (result.months.length < requiredMonths) reasons.push(`Incomplete intervals (${result.months.length} of ${requiredMonths} complete)`);
  if (result.months.some(month => !month.covered)) reasons.push("Insufficient coverage");
  if (result.earlier?.some(month => month.date >= result.start && month.reason.startsWith("Above target"))) reasons.push("Above target");
  return reasons.length ? "Pending — " + reasons.join(" · ") : result.status;
}

export function openObjectiveEditor(behavior, { escapeHtml: escape, cryptoId, today, evaluate, candidateFor, hasImports, correctImports, canVerify, treatmentDate, renderPhases, handlePhase, save }) {
  const plan = behavior.reductionObjectives || { version: 0, rows: [] };
  const base = plan.baseline || {};
  const initial = objectiveSelection(plan);
  let candidate;
  let preview = false;
  const dialog = document.createElement("dialog");
  dialog.className = "objective-editor";
  dialog.setAttribute("aria-labelledby", "objective-title");
  dialog.innerHTML = `<form>
    <h2 id="objective-title">${escape(behavior.name)} objectives</h2>
    <label>Objective measurement
      <select name="measurementType" required ${canVerify ? "" : "disabled"}>
        ${initial.type === "unsupported" ? '<option value="">Select a supported measurement</option>' : ""}
        <option value="frequency">Frequency (instances/session)</option>
        <option value="percentage">Percentage (%)</option>
        <option value="duration">Duration (time/session)</option>
      </select>
    </label>
    <label hidden>Duration unit
      <select name="durationUnit" ${canVerify ? "" : "disabled"}>
        <option value="">Select the documented time unit</option>
        <option value="seconds/session">Seconds per session</option>
        <option value="minutes/session">Minutes per session</option>
      </select>
    </label>
    <p data-measure-warning role="status"></p>
    <div data-correction hidden>
      <button type="button" class="secondary-button" data-review-imports aria-expanded="false">Correct historical measurement classification</button>
      <div data-import-review></div>
    </div>
    <p data-correction-status role="status"></p>
    <label hidden><input type="checkbox" name="confirmMeasurementRevision">
      I confirm the new measure for unverified objectives and have reviewed the baseline and wording.
      Revised criteria take effect on save. Mastered objectives retain their original measures.</label>
    <div class="objective-baseline">
      <label>Baseline average<input name="average" type="number" min="0" step="any" value="${base.value ?? ""}"></label>
      <label>Measurement unit<input name="unit" readonly value="${escape(base.unit || "")}"></label>
      <label>Baseline start date<input name="start" type="date" value="${base.start || ""}"></label>
      <label>Baseline end date<input name="end" type="date" value="${base.end || ""}"></label>
      <div>Treatment start date<strong data-treatment-date></strong>
        ${renderPhases ? '<button type="button" class="secondary-button" data-phases aria-expanded="false">Manage phases</button>' : ""}
      </div>
    </div>
    <div hidden data-timeline-phases></div>
    <p data-baseline-summary role="status"></p>
    <details data-settings ${!plan.baseline ? "open" : ""}><summary>Baseline and coverage</summary>
    ${plan.baseline ? `<p>Saved ${base.source === "graph" ? "graph baseline" : "clinician-entered baseline"} · ${base.value} ${escape(base.unit)} · ${base.start} to ${base.end}</p>` : ""}
    <div data-candidate hidden>
      <button type="button" class="secondary-button" data-toggle-baseline></button>
      <label><input type="checkbox" name="acceptBaseline"> I accept this calculated baseline${plan.baseline ? " in place of the saved baseline" : ""}.</label>
    </div>
    <p class="muted" data-baseline-mode></p>
    <label>Minimum monthly coverage for this behavior (screening only)
      <select name="minimumSegments">${[1, 2, 3, 4].map(n =>
        `<option value="${n}" ${n === (plan.minimumSegments ?? 4) ? "selected" : ""}>${n} of 4 segments${n === 4 ? " (default)" : ""}</option>`).join("")}</select>
    </label>
    <details><summary>How screening works</summary><p class="muted">The first start date comes from Treatment. Each later objective starts on the preceding confirmed mastery date.
      Screening begins the next day for those later objectives so observations count only once.
      Each interval ends the day before the next monthly anniversary. Short months use their last day for missing anniversaries.
      Coverage counts segments with observed sessions (interval days 1–7, 8–14, 15–21 and 22–end).
      Changes to saved criteria take effect on the save date (UTC).
      Proposed dates are confirmed when the BCBA saves mastery.
      Confirm one qualifying objective and save to review the next. Each needs its own complete intervals.</p>
    </details></details>
    <p class="muted">Select an objective to review its evidence. Copy a mastered objective to revise its criteria.</p>
    <div class="button-row">
      <button type="button" class="secondary-button" data-template>Append standard template (5 STOs + 1 LTO)</button>
      <button type="button" class="secondary-button" data-add>Add objective</button>
    </div>
    <div style="overflow:auto"><table aria-label="Behavior reduction objectives">
      <thead><tr><th>Objective</th><th>Reduction</th><th>Target maximum</th><th>Status</th></tr></thead>
      <tbody></tbody>
    </table></div>
    <p class="muted" data-preview role="status"></p>
    <div data-panels></div>
    <p role="alert" class="form-message"></p>
    <div class="button-row"><button class="primary-button" type="submit">Save objectives</button>
      <button type="button" class="secondary-button" data-cancel>Cancel</button></div>
  </form>`;
  const form = dialog.querySelector("form");
  const { average, unit, start, end, measurementType, durationUnit, confirmMeasurementRevision } = form.elements;
  if (!canVerify && !plan.version) {
    form.querySelector("[type=submit]").disabled = true;
    form.querySelector("[role=alert]").textContent = "A BCBA must select and save the objective measurement.";
  }
  measurementType.value = initial.type === "unsupported" ? "" : initial.type;
  if (initial.type === "duration") durationUnit.value = initial.unit;
  const revision = () => Boolean(plan.version && (measurementType.value !== initial.type
    || (initial.type === "duration" && durationUnit.value !== initial.unit)));
  const table = form.querySelector("table");
  const baseline = () => average.value || start.value || end.value
    ? { value: average.valueAsNumber, unit: unit.value.trim(), start: start.value, end: end.value } : null;
  const drafts = new Map();

  const settings = form.querySelector("[data-settings]");
  const panels = form.querySelector("[data-panels]");
  function select(panel) {
    for (const [item, draft] of drafts) {
      item.hidden = item !== panel;
      if (!item.hidden) draft.evidence();
      draft.button.setAttribute("aria-expanded", String(item === panel));
    }
  }

  function refresh() {
    const reference = baseline();
    const minimumSegments = Number(form.elements.minimumSegments.value);
    const baselineChanged = revision() || ["value", "unit", "start", "end"].some(key => reference?.[key] !== base[key]);
    settings.querySelector("summary").textContent = "Baseline and coverage · "
      + (Number.isFinite(reference?.value) ? reference.value + " " + reference.unit : "Baseline unavailable")
      + " · " + minimumSegments + "/4 segments";
    const items = [...drafts.values()];
    const rows = items.map(draft => draft.preview(baselineChanged));
    const results = evaluate({ ...plan, measurementType: measurementType.value, measurementUnit: unit.value, baseline: reference, minimumSegments, rows });
    let changed = baselineChanged || minimumSegments !== (plan.minimumSegments ?? 4);
    for (const draft of items) {
      const unsaved = draft.changed || baselineChanged || minimumSegments !== (plan.minimumSegments ?? 4);
      changed ||= unsaved;
      draft.display(results.get(draft.id), unsaved);
    }
    form.querySelector("[data-preview]").textContent = [
      changed && "Preview of unsaved criteria. Only saved, unchanged criteria can be confirmed.",
      panels.querySelector("input:checked") && "Mastery confirmation pending save. Save objectives to advance."
    ].filter(Boolean).join(" ");
  }

  function append(row, saved = false) {
    const body = document.createElement("section");
    body.className = "objective-detail";
    body.hidden = true;
    panels.append(body);
    const line = table.tBodies[0].insertRow();
    line.innerHTML = '<td><button type="button" class="objective-select"></button></td><td></td><td></td><td></td>';
    const button = line.querySelector("button");
    line.onclick = () => select(body);
    const id = saved ? row.id : cryptoId();
    const locked = saved && row.status === "Mastered";
    // Format old generated text for display without revising saved criteria on an unrelated save.
    const displayedWording = row.generated && row.wording
      ? row.wording.replace(/(no more than )(\d+(?:\.\d+)?(?:e[+-]?\d+)?)(?= )/i,
        (_, prefix, value) => prefix + formatObjectiveTarget(Number(value)))
      : row.wording || "";
    const action = locked ? "Copy" : saved ? "" : "Remove";
    body.innerHTML = `<div class="objective-fields">
      <label>Objective<input aria-label="Objective" required value="${escape(row.label)}"></label>
      <label>Reduction %<input aria-label="Reduction percent" required type="number" min="0" max="100" step="any" value="${row.reduction ?? ""}"></label>
      <label>Consecutive months<input aria-label="Consecutive months" required type="number" min="1" value="${row.months}"></label>
      <label>Plan status<select aria-label="Status">${(locked ? ["Mastered"] : ["Active", "On hold", "Discontinued"]).map(status =>
        `<option ${row.status === status ? "selected" : ""}>${status}</option>`).join("")}</select></label>
      <div>Target maximum<strong data-limit></strong></div>
      <div>Start date<strong data-start-date></strong></div>
      <div>${locked ? "Confirmed" : "Suggested"} mastery<strong data-mastery></strong></div>
      ${action ? `<button type="button" class="secondary-button" data-action>${action}</button>` : ""}
    </div>
      <label>Objective wording<textarea required rows="2">${escape(displayedWording)}</textarea></label>
      ${locked ? `Verified by ${escape(row.verifiedBy || "unknown")}${row.verifiedAt ? " at " + escape(row.verifiedAt) : ""} · ${row.baseline
        ? `Baseline ${row.baseline.value} ${escape(row.baseline.unit)} (${row.baseline.start} to ${row.baseline.end})`
        : "No documented baseline"}` : `<button type="button" class="secondary-button" data-generate>Regenerate wording</button>
        <label hidden><input type="checkbox"> Confirm mastery on the suggested date as the reviewing BCBA.</label>`}
    `;
    const [label, reduction, months, status, wording, verify] = body.querySelectorAll("input,select,textarea");
    const limit = body.querySelector("[data-limit]");
    let result;
    const startCell = body.querySelector("[data-start-date]");
    function showStart(date) {
      startCell.textContent = date
        ? date + (locked && row.effectiveDate && row.verifiedBy ? " · Confirmed" : " · Proposed")
        : "Pending";
    }
    if (!locked && saved && plan.version > 1 && row.revisionEffective === undefined) {
      body.insertAdjacentHTML("beforeend",
        `<label>Documented revision effective date (leave blank if unknown)<input type="date" data-effective max="${today}"></label>`);
    }
    const effective = body.querySelector("[data-effective]");
    const summary = document.createElement("div");
    body.append(summary);
    function evidence() {
      if (!result) return;
      summary.replaceChildren();
      const heading = document.createElement("strong");
      heading.textContent = screeningMessage(result, months.valueAsNumber);
      summary.append(heading, " · " + (locked ? row.baseline?.unit || "" : unit.value) + " · Required coverage " + result.minimumSegments + " of 4 segments per interval");
      if (draft.revision) summary.append(" · Criteria effective " + draft.revision);
      if (result.excludedPeriod) {
        summary.append(document.createElement("br"), "First period meeting numerical criteria only · "
          + result.excludedPeriod.date + " to " + result.excludedPeriod.end
          + " · Ineligible because it began before the recorded introduction on " + row.introduced + ".");
      }
      if (result.reason && !["Insufficient data", "Criterion not met"].includes(result.reason)
        && !heading.textContent.includes(result.reason)) summary.append(" · " + result.reason);
      if (result.start && result.end) {
        summary.append(result.suggested || locked ? " · First qualifying period " : " · Latest window ", result.start + " to " + result.end);
        if (result.suggested) summary.append(" · Suggested mastery date " + result.suggested);
        function intervalText(month) {
          const average = month.average === null ? "—" : Number(month.average.toFixed(4));
          return month.date + " to " + month.end + " · Average " + average
            + " · Observed sessions " + month.count + " · Coverage " + month.segments + "/4"
            + (month.covered ? " sufficient" : " insufficient");
        }
        for (const month of result.months) summary.append(document.createElement("br"), intervalText(month));
        if (result.earlier?.length) {
          const details = document.createElement("details");
          const title = document.createElement("summary");
          title.textContent = "Review excluded or failed intervals (" + result.earlier.length + ")";
          details.append(title);
          for (const month of result.earlier) {
            const line = document.createElement("div");
            line.textContent = intervalText(month) + " · " + month.reason;
            details.append(line);
          }
          summary.append(details);
        }
      }
    }
    let generated = row.generated ?? !row.wording;
    let wordingEdited = false;
    const read = () => locked ? { id } : ({
      id, label: label.value, reduction: reduction.valueAsNumber, months: months.valueAsNumber,
      wording: saved && !wordingEdited ? row.wording : wording.value, generated,
      status: verify.checked ? "Mastered" : status.value, introduced: row.introduced ?? "",
      proposedEffective: result?.effective, mastered: verify.checked ? result.suggested : "",
      confirmed: verify.checked, documentedEffective: effective?.value
    });
    function previewRow(baselineChanged) {
      if (locked) return row;
      const criteria = { ...read(), status: status.value };
      // Mirror saveObjectives' revision boundary without advancing a checked draft.
      const revised = saved && (baselineChanged || ["months", "reduction", "wording", "introduced"]
        .some(key => criteria[key] !== row[key]));
      draft.changed = !saved || revised || status.value !== row.status || label.value !== row.label || Boolean(effective?.value);
      criteria.revisionEffective = revised ? new Date().toISOString().slice(0, 10)
        : !saved ? null : effective?.value || row.revisionEffective;
      draft.revision = criteria.revisionEffective;
      return criteria;
    }
    function display(score, unsaved) {
      const previous = result;
      result = score;
      showStart(result.effective);
      const reference = locked ? row.baseline : baseline();
      const target = locked ? row.target : objectiveTarget(reference, reduction.valueAsNumber);
      const formatted = Number.isFinite(target) ? formatObjectiveTarget(target) : "";
      limit.textContent = formatted ? formatted + " " + (reference?.unit || "") : "—";
      button.textContent = label.value || "Objective";
      line.cells[1].textContent = reduction.value ? reduction.value + "%" : "—";
      line.cells[2].textContent = formatted ? "≤ " + formatted + " " + (reference?.unit || "") : "—";
      let state = "Active";
      if (locked) state = "Mastered";
      else if (status.value !== "Active") state = status.value;
      else if (result.reason.startsWith("Awaiting verified")) state = "Awaiting preceding objective";
      else if (result.suggested) state = "Criterion met — pending BCBA confirmation";
      else if (result.months.some(month => !month.covered)) state = "Insufficient data";
      else if (result.earlier?.some(month => month.date >= result.start && month.reason.startsWith("Above target"))) state = "Above target";
      else if (!result.months.length && !result.reason.startsWith("No complete")) state = "Insufficient data";
      line.cells[3].textContent = state;
      const date = locked ? row.mastered : result.suggested;
      body.querySelector("[data-mastery]").textContent = validReportDate(date) ? date : "Not yet determined";
      if (!locked) {
        const eligible = canVerify && !unsaved && result.suggested;
        if (!eligible || previous?.suggested !== result.suggested || previous?.effective !== result.effective) verify.checked = false;
        verify.parentElement.hidden = !eligible;
      }
      if (!body.hidden) evidence();
    }
    function regenerate() {
      if (locked || !generated) return;
      // Returning to the saved measure must not revise legacy generated wording.
      if (saved && row.generated && !revision() && reduction.valueAsNumber === row.reduction
        && months.valueAsNumber === row.months && ["value", "unit", "start", "end"].every(k => baseline()?.[k] === base[k])) {
        wordingEdited = false;
        wording.value = displayedWording;
        return;
      }
      wordingEdited = true;
      wording.value = reduction.value && months.value ? objectiveWording(behavior.name, baseline(), read()) : "";
    }
    const draft = { id, button, read, preview: previewRow, display, regenerate, evidence, revision: row.revisionEffective };
    drafts.set(body, draft);
    if (locked) {
      body.querySelectorAll("input,select,textarea").forEach(field => field.disabled = true);
      body.querySelector("[data-action]").onclick = () => add({ ...row, status: "Active", introduced: "", mastered: "" });
    } else {
      body.oninput = event => {
        if (event.target === wording) {
          generated = false;
          wordingEdited = true;
        }
        if (event.target === reduction || event.target === months) regenerate();
        refresh();
      };
      body.querySelector("[data-generate]").onclick = () => { generated = true; regenerate(); refresh(); };
      if (!saved) body.querySelector("[data-action]").onclick = () => {
        drafts.delete(body);
        body.remove();
        line.remove();
        select(panels.firstElementChild);
        refresh();
      };
      if (!saved || preview) regenerate();
    }
    return body;
  }

  function add(row) {
    select(append(row));
    refresh();
  }

  const fields = [average, unit, start, end];
  const manual = new Map();
  let selectedUnit;
  const values = () => fields.map(field => field.value);
  function showBaseline() {
    form.querySelector("[data-baseline-summary]").textContent = candidate
      ? "Calculated from " + candidate.sessionCount + " baseline session" + (candidate.sessionCount === 1 ? "" : "s")
        + " · " + formatObjectiveTarget(candidate.value) + " " + candidate.unit + " · " + candidate.start + " to " + candidate.end
        + (preview ? "" : " · Available for review under Baseline and coverage.") : "";
    const mode = form.querySelector("[data-baseline-mode]");
    mode.textContent = preview ? "Calculated baseline preview. Review the targets and accept before saving."
      : "Enter a documented baseline and dates or leave them blank if unknown.";
    const accept = form.elements.acceptBaseline;
    accept.checked = false;
    accept.required = preview;
    accept.parentElement.hidden = !preview;
    form.querySelector("[data-toggle-baseline]").textContent = preview
      ? (plan.baseline && !revision() ? "Keep saved baseline" : "Use manual entry") : "Review calculated baseline";
    const data = preview ? [candidate.value, candidate.unit, candidate.start, candidate.end]
      : manual.get(selectedUnit) || ["", selectedUnit, "", ""];
    fields.forEach((field, index) => {
      field.value = data[index];
      field.readOnly = field === unit || preview;
    });
    average.max = measurementType.value === "percentage" ? "100" : "";
    drafts.forEach(draft => draft.regenerate());
    refresh();
  }
  const correction = form.querySelector("[data-correction]");
  const review = form.querySelector("[data-import-review]");
  const toggle = form.querySelector("[data-review-imports]");
  const message = form.querySelector("[data-correction-status]");
  function closeReview() {
    review.replaceChildren();
    toggle.setAttribute("aria-expanded", "false");
    message.textContent = "";
  }
  async function runCorrection(approval) {
    if (form.inert) return;
    form.inert = true;
    dialog.oncancel = event => event.preventDefault();
    message.textContent = approval ? "Saving correction…" : "Loading historical imports…";
    try {
      const result = await correctImports(approval);
      closeReview();
      if (!approval) {
        if (!result.batches.length) {
          message.textContent = "No unambiguous percentage imports are available for correction.";
          return;
        }
        toggle.setAttribute("aria-expanded", "true");
        renderImportReview(review, result.batches, escape, runCorrection);
      } else {
        panels.querySelectorAll("input:checked").forEach(input => input.checked = false);
        switchMeasurement(true);
        message.textContent = result.corrected + " observations corrected to Frequency. "
          + (result.refreshed ? "Baseline review updated." : "Reload the plan before reviewing the baseline.");
      }
    } catch (error) {
      message.textContent = error.message;
    } finally {
      form.inert = false;
      dialog.oncancel = null;
    }
  }
  toggle.onclick = () => review.childElementCount ? closeReview() : runCorrection();
  function switchMeasurement(phaseChanged = false) {
    if (selectedUnit !== undefined && !preview) {
      if (average.value || start.value || end.value) manual.set(selectedUnit, values());
      else manual.delete(selectedUnit);
    }
    const type = measurementType.value;
    closeReview();
    correction.hidden = type !== "frequency" || !hasImports?.();
    durationUnit.parentElement.hidden = type !== "duration";
    durationUnit.required = type === "duration";
    selectedUnit = type === "duration" ? durationUnit.value : type === initial.type ? initial.unit
      : objectiveSelection({ measurementType: type }).unit;
    const key = measurementKey(type, selectedUnit);
    candidate = key && candidateFor(key);
    const original = selectedUnit === initial.unit && plan.baseline;
    preview = Boolean(candidate && ((phaseChanged && preview) || (!original && !manual.has(selectedUnit))));
    confirmMeasurementRevision.checked = false;
    confirmMeasurementRevision.required = revision();
    confirmMeasurementRevision.parentElement.hidden = !revision();
    form.querySelector("[data-candidate]").hidden = !candidate;
    form.querySelector("[data-treatment-date]").textContent = treatmentDate() || "Not established";
    form.querySelector("[data-measure-warning]").textContent = !key
      ? "Select a supported measurement and unit before saving."
      : (candidate ? "" : "Baseline unavailable from graph observations. No eligible baseline for " + selectedUnit + ". ")
        + (type === "duration" ? "Only durations with the selected time unit are eligible. Unitless values are excluded." : "");
    if (drafts.size || revision() || phaseChanged) settings.open = true;
    showBaseline();
  }
  if (plan.baseline) manual.set(initial.unit, values());
  measurementType.onchange = durationUnit.onchange = () => switchMeasurement();
  const phases = form.querySelector("[data-timeline-phases]");
  const manage = form.querySelector("[data-phases]");
  if (manage) {
    manage.onclick = () => {
      phases.hidden = !phases.hidden;
      manage.setAttribute("aria-expanded", String(!phases.hidden));
      if (phases.hidden) phases.replaceChildren();
      else renderPhases(phases);
    };
    phases.onclick = async event => {
      const button = event.target.closest("button");
      if (!button || form.inert) return;
      form.inert = true;
      dialog.oncancel = event => event.preventDefault();
      try {
        if (await handlePhase(button, phases)) {
          panels.querySelectorAll("input:checked").forEach(input => input.checked = false);
          switchMeasurement(true);
        }
      } finally {
        form.inert = false;
        dialog.oncancel = null;
      }
    };
  }
  form.querySelector("[data-toggle-baseline]").onclick = () => {
    if (!preview) manual.set(selectedUnit, values());
    preview = !preview;
    showBaseline();
  };
  switchMeasurement();
  plan.rows.forEach(row => append(row, true));
  select([...drafts.keys()][plan.rows.findIndex(row => row.status === "Active")] || panels.firstElementChild);
  refresh();
  dialog.addEventListener("observations-updated", refresh);
  form.elements.minimumSegments.onchange = refresh;
  form.querySelector(".objective-baseline").oninput = () => {
    drafts.forEach(draft => draft.regenerate());
    refresh();
  };
  form.querySelector("[data-template]").onclick = () => {
    select(objectiveTemplate().map(row => append(row))[0]);
    refresh();
  };
  form.querySelector("[data-add]").onclick = () => add({ label: "STO", months: 3, status: "Active" });
  form.addEventListener("invalid", event => {
    const panel = event.target.closest(".objective-detail");
    if (panel) select(panel);
    if (settings.contains(event.target)) settings.open = true;
  }, true);
  form.querySelector("[data-cancel]").onclick = () => dialog.close();
  form.onsubmit = async event => {
    event.preventDefault();
    const submit = form.querySelector("[type=submit]");
    if (submit.disabled) return;
    submit.disabled = true;
    form.inert = true;
    dialog.oncancel = event => event.preventDefault();
    try {
      await save({ version: plan.version, measurementType: measurementType.value, measurementUnit: unit.value,
        confirmMeasurementRevision: revision() && confirmMeasurementRevision.checked,
        minimumSegments: Number(form.elements.minimumSegments.value),
        baseline: preview ? candidate : baseline(), acceptBaseline: preview && form.elements.acceptBaseline.checked,
        timezoneOffset: new Date().getTimezoneOffset(), rows: Array.from(drafts.values(), draft => draft.read()) });
      dialog.close();
    } catch (error) {
      form.querySelector("[role=alert]").textContent = error.message;
      form.inert = false;
      dialog.oncancel = null;
      submit.disabled = false;
    }
  };
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}

function renderImportReview(mount, batches, escape, submit) {
  mount.innerHTML = `<fieldset>
    <legend>Review historical imports · Percentage → Frequency (instances/session)</legend>
    <label>Import batch<select data-batch>${batches.map((batch, i) =>
      `<option value="${i}">${escape(batch.importedAt || "")} · ${escape(batch.batchId)} · ${batch.rows.length} eligible observations</option>`
    ).join("")}</select></label>
    <label><input type="checkbox" data-all> Select all eligible observations in this batch</label>
    <div data-rows style="max-height:12rem;overflow:auto"></div>
    <p>Only selected classifications change. This saves immediately, separately from objectives.</p>
    <label><input type="checkbox" data-confirm> I confirm the selected observations were recorded as frequency counts.</label>
    <button type="button" class="primary-button" disabled data-apply></button>
  </fieldset>`;
  const batch = mount.querySelector("[data-batch]");
  const list = mount.querySelector("[data-rows]");
  const all = mount.querySelector("[data-all]");
  const confirm = mount.querySelector("[data-confirm]");
  const apply = mount.querySelector("[data-apply]");
  const selected = () => Array.from(list.querySelectorAll("input:checked"), input => input.value);
  function update() {
    const count = selected().length;
    all.checked = count === batches[batch.value].rows.length;
    all.indeterminate = count > 0 && !all.checked;
    confirm.checked = false;
    confirm.disabled = !count;
    apply.disabled = true;
    apply.textContent = "Correct " + count + " selected observations";
  }
  batch.onchange = () => {
    list.innerHTML = batches[batch.value].rows.map(row =>
      `<label><input type="checkbox" value="${escape(row.rowId)}"> ${escape(row.date)} · Value ${row.value} · CSV header ${escape(row.header || "unavailable")} · ${escape(row.rowId)}</label>`
    ).join("");
    update();
  };
  all.onchange = () => {
    list.querySelectorAll("input").forEach(input => input.checked = all.checked);
    update();
  };
  list.onchange = update;
  confirm.onchange = () => apply.disabled = !confirm.checked;
  apply.onclick = () => {
    const { batchId, revision } = batches[batch.value];
    if (confirm.checked) submit({ batchId, revision, rowIds: selected(), confirmed: true });
  };
  batch.onchange();
}
