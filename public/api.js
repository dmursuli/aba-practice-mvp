export async function login(username, password) {
  const response = await fetch("/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username, password })
  });
  return parseResponse(response);
}

export async function verifySignInCode(code) {
  const response = await fetch("/api/auth/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code })
  });
  return parseResponse(response);
}

export async function resendSignInCode() {
  const response = await fetch("/api/auth/verify/resend", {
    method: "POST",
    headers: { "content-type": "application/json" }
  });
  return parseResponse(response);
}

export async function setupVerificationEmail(email) {
  const response = await fetch("/api/auth/verify/setup-email", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email })
  });
  return parseResponse(response);
}

export async function touchSession() {
  const response = await fetch("/api/auth/ping", {
    method: "POST",
    headers: { "content-type": "application/json" }
  });
  return parseResponse(response);
}

export async function preserveDrafts(draftCache) {
  const response = await fetch("/api/auth/drafts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(draftCache)
  });
  return parseResponse(response);
}

export async function getRecoverableDrafts() {
  const response = await fetch("/api/auth/drafts");
  return parseResponse(response);
}

export async function logout(reason = "") {
  const response = await fetch("/api/auth/logout", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(reason ? { reason } : {})
  });
  return parseResponse(response);
}

export async function getCurrentUser() {
  const response = await fetch("/api/auth/me");
  return parseResponse(response, { suppressAuthEvent: true });
}

export async function getData() {
  const response = await fetch("/api/data");
  return parseResponse(response);
}

export async function getClientSessions(clientId, { startDate = "", endDate = "", serviceType = "", limit = "", offset = "", sort = "", timeoutMs = 15000 } = {}) {
  const url = new URL(`/api/clients/${clientId}/sessions`, window.location.origin);
  if (startDate) url.searchParams.set("startDate", startDate);
  if (endDate) url.searchParams.set("endDate", endDate);
  if (serviceType) url.searchParams.set("serviceType", serviceType);
  if (limit !== "") url.searchParams.set("limit", String(limit));
  if (offset !== "") url.searchParams.set("offset", String(offset));
  if (sort) url.searchParams.set("sort", sort);
  return fetchWithTimeout(url.pathname + url.search, timeoutMs);
}

export async function getClientTargetReviews(clientId, { timeoutMs = 15000 } = {}) {
  return fetchWithTimeout(`/api/clients/${encodeURIComponent(clientId)}/target-reviews`, timeoutMs);
}

export async function getHistoricalImportDuplicateMetadata(clientId, { timeoutMs = 15000 } = {}) {
  return fetchWithTimeout(`/api/clients/${clientId}/historical-import-duplicates`, timeoutMs);
}

export async function getVisibleSessions({ clientId = "", startDate = "", endDate = "", serviceType = "", timeoutMs = 15000 } = {}) {
  const url = new URL("/api/sessions", window.location.origin);
  if (clientId) url.searchParams.set("clientId", clientId);
  if (startDate) url.searchParams.set("startDate", startDate);
  if (endDate) url.searchParams.set("endDate", endDate);
  if (serviceType) url.searchParams.set("serviceType", serviceType);
  return fetchWithTimeout(url.pathname + url.search, timeoutMs);
}

export async function listSessionDrafts(clientId = "") {
  const query = clientId ? `?clientId=${encodeURIComponent(clientId)}` : "";
  return parseResponse(await fetch(`/api/session-drafts${query}`));
}

export async function createSessionDraft(clientId, payload) {
  return parseResponse(await fetch("/api/session-drafts", {
    method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({clientId,serviceType:"97153",payload})
  }));
}

export async function getSessionDraft(draftId) {
  return parseResponse(await fetch(`/api/session-drafts/${encodeURIComponent(draftId)}`));
}

export async function updateSessionDraft(draftId, expectedRevision, payload) {
  return parseResponse(await fetch(`/api/session-drafts/${encodeURIComponent(draftId)}`, {
    method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({expectedRevision,payload})
  }));
}

export async function completeSessionDraft(draftId, expectedRevision, session) {
  return parseResponse(await fetch(`/api/session-drafts/${encodeURIComponent(draftId)}/complete`, {
    method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({expectedRevision,session})
  }));
}

export async function getAppointments({ startDate = "", endDate = "", timeoutMs = 15000 } = {}) {
  const url = new URL("/api/appointments", window.location.origin);
  if (startDate) url.searchParams.set("startDate", startDate);
  if (endDate) url.searchParams.set("endDate", endDate);
  return fetchWithTimeout(url.pathname + url.search, timeoutMs);
}

export async function getSchedulingCapacity({ startDate, endDate, timeoutMs = 15000 } = {}) {
  const url = new URL("/api/scheduling/capacity", window.location.origin);
  url.searchParams.set("start", startDate);
  url.searchParams.set("end", endDate);
  return fetchWithTimeout(url.pathname + url.search, timeoutMs);
}

export async function getAppointment(appointmentId, { timeoutMs = 15000 } = {}) {
  return fetchWithTimeout(`/api/appointments/${encodeURIComponent(appointmentId)}`, timeoutMs);
}

export async function getAppointmentOptions({ timeoutMs = 15000 } = {}) {
  return fetchWithTimeout("/api/appointment-options", timeoutMs);
}

export async function getProviderAvailabilityProfiles() {
  const response = await fetch("/api/provider-availability");
  return parseResponse(response);
}

export async function getProviderAvailability(providerUserId) {
  const response = await fetch(`/api/provider-availability/${encodeURIComponent(providerUserId)}`);
  return parseResponse(response);
}

export async function createProviderAvailability(availability) {
  const response = await fetch("/api/provider-availability", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(availability)
  });
  return parseResponse(response);
}

export async function updateProviderAvailability(providerUserId, availability) {
  const response = await fetch(`/api/provider-availability/${encodeURIComponent(providerUserId)}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(availability)
  });
  return parseResponse(response);
}

export async function deactivateProviderAvailability(providerUserId, expectedVersion) {
  const response = await fetch(`/api/provider-availability/${encodeURIComponent(providerUserId)}/deactivate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedVersion })
  });
  return parseResponse(response);
}

export async function getProviderZoneProfiles() {
  const response = await fetch("/api/provider-zones");
  return parseResponse(response);
}

export async function getProviderZones(providerUserId) {
  const response = await fetch(`/api/provider-zones/${encodeURIComponent(providerUserId)}`);
  return parseResponse(response);
}

export async function createProviderZones(profile) {
  const response = await fetch("/api/provider-zones", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(profile) });
  return parseResponse(response);
}

export async function updateProviderZones(providerUserId, profile) {
  const response = await fetch(`/api/provider-zones/${encodeURIComponent(providerUserId)}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(profile) });
  return parseResponse(response);
}

export async function deactivateProviderZones(providerUserId, expectedVersion) {
  const response = await fetch(`/api/provider-zones/${encodeURIComponent(providerUserId)}/deactivate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ expectedVersion }) });
  return parseResponse(response);
}

export async function findSchedulingProviderMatches(criteria) {
  const response = await fetch("/api/scheduling/provider-matches", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(criteria)
  });
  return parseResponse(response);
}

export async function createAppointment(appointment) {
  const response = await fetch("/api/appointments", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(appointment)
  });
  return parseResponse(response);
}

export async function createRecurringSeries(series, { timeoutMs = 20000 } = {}) {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch("/api/recurring-series", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "idempotency-key": series.requestId
      },
      body: JSON.stringify(series),
      signal: controller.signal
    });
    return await parseResponse(response);
  } catch (error) {
    if (error?.name === "AbortError") {
      const timeoutError = new Error("The request timed out. The series may have been created; retry to check safely.");
      timeoutError.code = "REQUEST_TIMEOUT";
      throw timeoutError;
    }
    throw error;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function updateAppointment(appointmentId, appointment) {
  const response = await fetch(`/api/appointments/${encodeURIComponent(appointmentId)}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(appointment)
  });
  return parseResponse(response);
}

export async function updateRecurringThisAndFuture(appointmentId, appointment) {
  const response = await fetch(`/api/appointments/${encodeURIComponent(appointmentId)}/this-and-future`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(appointment)
  });
  return parseResponse(response);
}

export async function updateRecurringEntireSeriesFuture(appointmentId, appointment) {
  const response = await fetch(`/api/appointments/${encodeURIComponent(appointmentId)}/entire-series-future`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(appointment)
  });
  return parseResponse(response);
}

export async function cancelAppointment(appointmentId, cancellation) {
  const response = await fetch(`/api/appointments/${encodeURIComponent(appointmentId)}/cancel`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(cancellation)
  });
  return parseResponse(response);
}

export async function getHistoricalImportBatches({ clientId = "" } = {}) {
  const url = new URL("/api/historical-imports", window.location.origin);
  if (clientId) url.searchParams.set("clientId", clientId);
  const response = await fetch(url.pathname + url.search);
  return parseResponse(response);
}

export async function getPracticeBackup() {
  const response = await fetch("/api/backup");
  return parseResponse(response);
}

export async function restorePracticeBackup(backup) {
  const response = await fetch("/api/backup/restore", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(backup)
  });
  return parseResponse(response);
}

export async function getAuditLog() {
  const response = await fetch("/api/audit");
  return parseResponse(response);
}

export async function getUsers() {
  const response = await fetch("/api/users");
  return parseResponse(response);
}

export async function getRbtFidelityHistory(rbtUserId = "") {
  const url = new URL("/api/rbt-fidelity-history", window.location.origin);
  if (rbtUserId) url.searchParams.set("rbtUserId", rbtUserId);
  const response = await fetch(url.pathname + url.search);
  return parseResponse(response);
}

export async function createUser(user) {
  const response = await fetch("/api/users", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(user)
  });
  return parseResponse(response);
}

export async function updateUser(userId, user) {
  const response = await fetch(`/api/users/${userId}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(user)
  });
  return parseResponse(response);
}

export async function createAuditEvent(event) {
  const response = await fetch("/api/audit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(event)
  });
  return parseResponse(response);
}

export async function createClient(profile) {
  const response = await fetch("/api/clients", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(profile)
  });
  return parseResponse(response);
}

export async function updateClientProfile(clientId, profile) {
  const response = await fetch(`/api/clients/${clientId}/profile`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(profile)
  });
  return parseResponse(response);
}

export async function getClientAssignments(clientId) {
  const response = await fetch(`/api/clients/${encodeURIComponent(clientId)}/assignments`);
  return parseResponse(response);
}

export async function assignClientProvider(clientId, userId) {
  const response = await fetch(`/api/clients/${encodeURIComponent(clientId)}/assignments`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ userId })
  });
  return parseResponse(response);
}

export async function removeClientProvider(clientId, userId) {
  const response = await fetch(`/api/clients/${encodeURIComponent(clientId)}/assignments/${encodeURIComponent(userId)}`, {
    method: "DELETE"
  });
  return parseResponse(response);
}

export async function createRbtFidelityObservation(clientId, observation) {
  const response = await fetch(`/api/clients/${encodeURIComponent(clientId)}/rbt-fidelity-observations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(observation)
  });
  return parseResponse(response);
}

export async function createClientServiceLocation(clientId, location) {
  const response = await fetch(`/api/clients/${encodeURIComponent(clientId)}/service-locations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(location)
  });
  return parseResponse(response);
}

export async function updateClientServiceLocation(clientId, locationId, location) {
  const response = await fetch(`/api/clients/${encodeURIComponent(clientId)}/service-locations/${encodeURIComponent(locationId)}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(location)
  });
  return parseResponse(response);
}

export async function deactivateClientServiceLocation(clientId, locationId) {
  const response = await fetch(`/api/clients/${encodeURIComponent(clientId)}/service-locations/${encodeURIComponent(locationId)}/deactivate`, {
    method: "POST",
    headers: { "content-type": "application/json" }
  });
  return parseResponse(response);
}

export async function setPrimaryClientServiceLocation(clientId, locationId) {
  const response = await fetch(`/api/clients/${encodeURIComponent(clientId)}/service-locations/${encodeURIComponent(locationId)}/primary`, {
    method: "POST",
    headers: { "content-type": "application/json" }
  });
  return parseResponse(response);
}

export async function updateClientGraphPhaseLines(clientId, graphPhaseLines, graphKey, activity) {
  const response = await fetch(`/api/clients/${clientId}/graph-phase-lines`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ graphPhaseLines, graphKey, activity })
  });
  return parseResponse(response);
}

export async function updateClientWorkflow(clientId, workflowBoard) {
  const response = await fetch(`/api/clients/${clientId}/workflow`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ workflowBoard })
  });
  return parseResponse(response);
}

export async function deleteClient(clientId) {
  const response = await fetch(`/api/clients/${clientId}`, {
    method: "DELETE"
  });
  return parseResponse(response);
}

export async function uploadClientDocument(clientId, document) {
  const response = await fetch(`/api/clients/${clientId}/documents`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(document)
  });
  return parseResponse(response);
}

export async function deleteClientDocument(clientId, documentId) {
  const response = await fetch(`/api/clients/${clientId}/documents/${documentId}`, {
    method: "DELETE"
  });
  return parseResponse(response);
}

export async function createSession(session) {
  const response = await fetch("/api/sessions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(session)
  });
  return parseResponse(response);
}

export async function historicalMeasurementCorrection(clientId, behaviorId, approval) {
  const path = "/api/clients/" + encodeURIComponent(clientId) + "/behaviors/" + encodeURIComponent(behaviorId) + "/measurement-correction";
  return parseResponse(await fetch(path, approval ? {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(approval)
  } : { cache: "no-store" }));
}

export async function importHistoricalData(payload) {
  const response = await fetch("/api/historical-imports", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  });
  return parseResponse(response);
}

export async function rollbackHistoricalImport(batchId) {
  const response = await fetch(`/api/historical-imports/${batchId}`, {
    method: "DELETE"
  });
  return parseResponse(response);
}

export async function updateNote(sessionId, soapNote, finalized) {
  const payload = soapNote && typeof soapNote === "object"
    ? soapNote
    : { soapNote, finalized };
  const response = await fetch(`/api/sessions/${sessionId}/note`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  });
  return parseResponse(response);
}

export async function deleteSession(sessionId) {
  const response = await fetch(`/api/sessions/${sessionId}`, {
    method: "DELETE"
  });
  return parseResponse(response);
}

export async function deleteSessionTargetData(sessionId, programId, targetId) {
  const response = await fetch(`/api/sessions/${sessionId}/targets/${programId}/${targetId}`, {
    method: "DELETE"
  });
  return parseResponse(response);
}

export async function deleteSessionBehaviorData(sessionId, behaviorId) {
  const response = await fetch(`/api/sessions/${sessionId}/behaviors/${behaviorId}`, {
    method: "DELETE"
  });
  return parseResponse(response);
}

export async function deleteSessionParentGoalData(sessionId, goalName, targetName, observationKey) {
  const query = observationKey ? `?observationKey=${encodeURIComponent(observationKey)}` : "";
  const response = await fetch(
    `/api/sessions/${sessionId}/parent-goals/${encodeURIComponent(goalName)}/${encodeURIComponent(targetName)}${query}`,
    { method: "DELETE" }
  );
  return parseResponse(response);
}

export async function updateClientPlan(clientId, plan) {
  const response = await fetch(`/api/clients/${clientId}/plan`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(plan)
  });
  return parseResponse(response);
}

async function parseResponse(response, { suppressAuthEvent = false } = {}) {
  const rawText = await response.text();
  let payload = {};
  if (rawText) {
    try {
      payload = JSON.parse(rawText);
    } catch {
      payload = { errors: [rawText] };
    }
  }
  if (!response.ok) {
    const message = payload.errors?.join(" ") || "Request failed.";
    const error = new Error(message);
    error.status = response.status;
    error.code = payload.code || "";
    error.details = payload;
    if (
      response.status === 401
      && typeof window !== "undefined"
      && !suppressAuthEvent
      && ["AUTH_REQUIRED", "SESSION_TIMEOUT", "SESSION_EXPIRED", "MFA_REQUIRED", "MFA_SETUP_REQUIRED", "VERIFICATION_REQUIRED", "VERIFICATION_EMAIL_REQUIRED"].includes(payload.code || "")
    ) {
      window.dispatchEvent(new CustomEvent("aba-auth-error", { detail: payload }));
    }
    throw error;
  }
  return payload;
}

async function fetchWithTimeout(path, timeoutMs) {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(path, { signal: controller.signal });
    return await parseResponse(response);
  } catch (error) {
    if (error?.name === "AbortError") {
      const timeoutError = new Error("Loading took too long. Please try again.");
      timeoutError.code = "REQUEST_TIMEOUT";
      throw timeoutError;
    }
    throw error;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function discardSessionDraft(draftId, expectedRevision) {
  return parseResponse(await fetch(`/api/session-drafts/${encodeURIComponent(draftId)}/discard`, {
    method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({expectedRevision})
  }));
}

export async function recordProgramClinicalAction(clientId, programId, payload) {
  return parseResponse(await fetch(`/api/clients/${encodeURIComponent(clientId)}/programs/${encodeURIComponent(programId)}/clinical-phase`, {
    method: "POST", headers: {"content-type":"application/json"}, body: JSON.stringify(payload)
  }));
}

export async function recordGraphPhaseDecision(clientId, payload) {
  return parseResponse(await fetch(`/api/clients/${encodeURIComponent(clientId)}/graph-phase-lines`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload)
  }));
}
