import { objectiveTemplate, objectiveTarget, objectiveWording } from "./behavior-objectives.js";

export function openObjectiveEditor(behavior, { escapeHtml: escape, cryptoId, today, evaluations, candidate, canVerify, save }) {
  const plan = behavior.reductionObjectives || { version: 0, rows: [] };
  const base = plan.baseline || {};
  let preview = Boolean(candidate && !plan.baseline);
  const dialog = document.createElement("dialog");
  dialog.className = "objective-editor";
  dialog.setAttribute("aria-labelledby", "objective-title");
  dialog.innerHTML = `<form>
    <h2 id="objective-title">${escape(behavior.name)} objectives</h2>
    ${plan.baseline ? `<p>Saved ${base.source === "graph" ? "graph baseline" : "clinician-entered baseline"} · ${base.value} ${escape(base.unit)} · ${base.start} to ${base.end}</p>` : ""}
    ${candidate ? `<p>Calculated from ${candidate.sessionCount} baseline session${candidate.sessionCount === 1 ? "" : "s"} · ${candidate.value} ${escape(candidate.unit)} · ${candidate.start} to ${candidate.end}</p>
      <button type="button" class="secondary-button" data-toggle-baseline></button>
      <label><input type="checkbox" name="acceptBaseline"> I accept this calculated baseline${plan.baseline ? " in place of the saved baseline" : ""}.</label>`
      : '<p class="muted">Baseline unavailable from graph observations.</p>'}
    <p class="muted" data-baseline-mode></p>
    <div class="objective-baseline">
      <label>Baseline average<input name="average" type="number" min="0" step="any" value="${base.value ?? ""}"></label>
      <label>Measurement unit<input name="unit" placeholder="instances/session" value="${escape(base.unit || "")}"></label>
      <label>Reference start<input name="start" type="date" value="${base.start || ""}"></label>
      <label>Reference end<input name="end" type="date" value="${base.end || ""}"></label>
    </div>
    <label>Minimum monthly coverage for this behavior (screening only)
      <select name="minimumSegments">${[1, 2, 3, 4].map(n =>
        `<option value="${n}" ${n === (plan.minimumSegments ?? 4) ? "selected" : ""}>${n} of 4 segments${n === 4 ? " (default)" : ""}</option>`).join("")}</select>
    </label>
    <p class="muted">Screening uses complete monthly intervals starting on the effective date or the day after a preceding mastery.
      Each interval ends the day before the next monthly anniversary. Short months use their last day for missing anniversaries.
      Coverage counts segments with observed sessions (interval days 1–7, 8–14, 15–21 and 22–end).
      Changes to saved criteria take effect on the save date (UTC).
      Proposed effective dates come from Treatment or the preceding confirmed mastery. Leave the documented introduction blank
      unless supported by the clinical record. Intervals starting before that date cannot count toward mastery.
      Confirm one qualifying objective and save to review the next. Each needs its own complete intervals.</p>
    <p>Mastery is clinician-verified. Saved mastery decisions are locked. Copy a row to introduce revised criteria.</p>
    <div class="button-row">
      <button type="button" class="secondary-button" data-template>Append standard template (5 STOs + 1 LTO)</button>
      <button type="button" class="secondary-button" data-add>Add objective</button>
    </div>
    <div style="overflow:auto"><table aria-label="Behavior reduction objectives">
      <thead><tr><th>Objective</th><th>Reduction %</th><th>Consecutive months</th><th>Target maximum</th>
      <th>Plan status</th><th>Documented introduction</th><th>Suggested or confirmed mastery</th><th>Action</th></tr></thead>
    </table></div>
    <p role="alert" class="form-message"></p>
    <div class="button-row"><button class="primary-button" type="submit">Save objectives</button>
      <button type="button" class="secondary-button" data-cancel>Cancel</button></div>
  </form>`;
  const form = dialog.querySelector("form");
  const { average, unit, start, end } = form.elements;
  const table = form.querySelector("table");
  const baseline = () => average.value || unit.value || start.value || end.value
    ? { value: average.valueAsNumber, unit: unit.value.trim(), start: start.value, end: end.value } : null;
  const drafts = new Map();

  function append(row, saved = false) {
    const body = table.createTBody();
    const id = saved ? row.id : cryptoId();
    const locked = saved && row.status === "Mastered";
    const action = locked ? "Copy" : saved ? "" : "Remove";
    body.innerHTML = `<tr>
      <td><input aria-label="Objective" required value="${escape(row.label)}"></td>
      <td><input aria-label="Reduction percent" required type="number" min="0" max="100" step="any" value="${row.reduction ?? ""}"></td>
      <td><input aria-label="Consecutive months" required type="number" min="1" value="${row.months}"></td>
      <td data-limit></td>
      <td><select aria-label="Status">${(locked ? ["Mastered"] : ["Active", "On hold", "Discontinued"]).map(status =>
        `<option ${row.status === status ? "selected" : ""}>${status}</option>`).join("")}</select></td>
      <td>${row.introduced ? "" : locked ? "Undocumented" : '<button type="button" class="secondary-button" data-add-introduction>Add documented date</button>'}
        <input aria-label="Date introduced" type="date" autocomplete="off" ${row.introduced ? "" : "hidden"} value="${row.introduced || ""}"></td>
      <td><input aria-label="Date mastered" readonly type="date" max="${today}" value="${row.mastered || ""}"></td>
      <td>${action ? `<button type="button" class="secondary-button" data-action>${action}</button>` : "—"}</td>
    </tr><tr><td colspan="8">
      <label>Objective wording<textarea required rows="2">${escape(row.wording || "")}</textarea></label>
      ${locked ? `Verified by ${escape(row.verifiedBy || "unknown")}${row.verifiedAt ? " at " + escape(row.verifiedAt) : ""} · ${row.baseline
        ? `Baseline ${row.baseline.value} ${escape(row.baseline.unit)} (${row.baseline.start} to ${row.baseline.end})`
        : "No documented baseline"}` : `<button type="button" class="secondary-button" data-generate>Regenerate wording</button>
        <label hidden><input type="checkbox"> Confirm mastery on the suggested date as the reviewing BCBA.</label>`}
    </td></tr>`;
    const [label, reduction, months, status, introduced, mastered, wording, verify] = body.querySelectorAll("input,select,textarea");
    const limit = body.querySelector("[data-limit]");
    const result = evaluations?.get(id);
    const addIntroduction = body.querySelector("[data-add-introduction]");
    if (addIntroduction) addIntroduction.onclick = () => {
      addIntroduction.hidden = true;
      introduced.hidden = false;
      introduced.focus();
    };
    if (!locked && saved && plan.version > 1 && row.revisionEffective === undefined) {
      body.rows[1].cells[0].insertAdjacentHTML("beforeend",
        `<label>Documented revision effective date (leave blank if unknown)<input type="date" data-effective max="${today}"></label>`);
    }
    const effective = body.querySelector("[data-effective]");
    const summary = document.createElement("div");
    body.rows[1].cells[0].append(summary);
    if (!result) {
      summary.textContent = locked ? "Mastered" : saved ? "Pending — full history unavailable." : "Pending — save and reopen to evaluate.";
    } else {
      const heading = document.createElement("strong");
      heading.textContent = result.status;
      summary.append(heading, " · Required coverage " + result.minimumSegments + " of 4 segments per interval");
      if (result.transition && !locked) summary.append(" · Treatment began " + result.transition);
      summary.append(document.createElement("br"), locked
        ? "Saved effective date " + (result.effective || "undocumented")
        : "Proposed effective date (reconstructed) " + (result.effective || "Pending"));
      if (row.introduced) summary.append(" · Documented introduction " + row.introduced);
      if (row.revisionEffective) summary.append(" · Criteria effective " + row.revisionEffective);
      if (result.excludedPeriod) {
        summary.append(document.createElement("br"), "First period meeting numerical criteria only · "
          + result.excludedPeriod.date + " to " + result.excludedPeriod.end
          + " · Ineligible because it began before documented introduction.");
      }
      if (result.reason) summary.append(" · " + result.reason);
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
    if (locked) {
      body.querySelectorAll("input,select,textarea").forEach(field => field.disabled = true);
      limit.textContent = Number.isFinite(row.target) && row.baseline ? row.target + " " + row.baseline.unit : "—";
      body.querySelector("[data-action]").onclick = () => append({ ...row, status: "Active", introduced: "", mastered: "" });
      drafts.set(body, { read: () => ({ id }) });
      return;
    }
    let eligible = Boolean(canVerify && result?.suggested && (!row.introduced || result.start >= row.introduced));
    function invalidate() {
      eligible = false;
      verify.checked = false;
      verify.parentElement.hidden = true;
      mastered.value = "";
      summary.textContent = "Pending — save and reopen to evaluate edited criteria.";
    }
    let generated = row.generated ?? !row.wording;
    const read = () => ({ id, label: label.value, reduction: reduction.valueAsNumber, months: months.valueAsNumber,
      wording: wording.value, generated, status: verify.checked ? "Mastered" : status.value, introduced: introduced.value,
      proposedEffective: result?.effective,
      mastered: verify.checked ? mastered.value : "", confirmed: verify.checked, documentedEffective: effective?.value });
    function update(regenerate) {
      const criteria = read();
      const reference = baseline();
      if (saved && (regenerate || status.value !== row.status || label.value !== row.label
        || criteria.introduced !== (row.introduced || "") || criteria.wording !== row.wording)) {
        invalidate();
      }
      const target = objectiveTarget(reference, criteria.reduction);
      limit.textContent = target === null ? "—" : target + " " + reference.unit;
      if (regenerate && generated && Number.isFinite(criteria.reduction) && Number.isFinite(criteria.months)) {
        wording.value = objectiveWording(behavior.name, reference, criteria);
      }
      mastered.value = eligible ? result.suggested : "";
      mastered.disabled = !eligible;
      verify.parentElement.hidden = !eligible;
      verify.checked = false;
    }
    introduced.onchange = () => {
      if (introduced.value !== (row.introduced || "")) invalidate();
    };
    body.oninput = event => {
      if (event.target === verify) return;
      if (event.target === wording) generated = false;
      update(event.target === reduction || event.target === months);
    };
    body.querySelector("[data-generate]").onclick = () => { generated = true; update(true); };
    if (!saved) body.querySelector("[data-action]").onclick = () => { drafts.delete(body); body.remove(); };
    drafts.set(body, { read, update, invalidate });
    update(!saved || preview);
  }

  const fields = [average, unit, start, end];
  let manual = fields.map(field => field.value);
  function showBaseline() {
    const mode = form.querySelector("[data-baseline-mode]");
    mode.textContent = preview ? "Calculated baseline preview. Review the targets and accept before saving."
      : "Enter a documented baseline or leave all four fields blank if unknown.";
    if (!candidate) return;
    const accept = form.elements.acceptBaseline;
    accept.checked = false;
    accept.required = preview;
    accept.parentElement.hidden = !preview;
    form.querySelector("[data-toggle-baseline]").textContent = preview
      ? (plan.baseline ? "Keep saved baseline" : "Use manual entry") : "Review calculated baseline";
    const values = preview ? [candidate.value, candidate.unit, candidate.start, candidate.end] : manual;
    fields.forEach((field, index) => {
      field.value = values[index];
      field.readOnly = preview;
    });
    drafts.forEach(draft => draft.update?.(true));
  }
  if (candidate) form.querySelector("[data-toggle-baseline]").onclick = () => {
    if (!preview) manual = fields.map(field => field.value);
    preview = !preview;
    showBaseline();
  };
  showBaseline();
  plan.rows.forEach(row => append(row, true));
  form.elements.minimumSegments.onchange = () => drafts.forEach(draft => {
    draft.invalidate?.();
  });
  form.querySelector(".objective-baseline").oninput = () => drafts.forEach(draft => draft.update?.(true));
  form.querySelector("[data-template]").onclick = () => objectiveTemplate().forEach(row => append(row));
  form.querySelector("[data-add]").onclick = () => append({ label: "STO", months: 3, status: "Active" });
  form.querySelector("[data-cancel]").onclick = () => dialog.close();
  form.onsubmit = async event => {
    event.preventDefault();
    const submit = form.querySelector("[type=submit]");
    if (submit.disabled) return;
    submit.disabled = true;
    form.inert = true;
    dialog.oncancel = event => event.preventDefault();
    try {
      await save({ version: plan.version, minimumSegments: Number(form.elements.minimumSegments.value),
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
