import { historicalMeasurementCorrection } from "./api.js";
import { behaviorObjectiveReport, renderBehaviorObjectives } from "./report-behavior-objectives.js";
import { objectiveSchedule, objectiveBaselineCandidate, treatmentStart } from "./behavior-objective-evaluation.js";
import { openObjectiveEditor } from "./behavior-objective-editor.js";
import { behaviorDecisionDates, behaviorLevels, behaviorNarrative } from "./report-behavior-levels.js";
import { applyReportGraphInclusion } from "./report-graph-inclusion.js";
import { buildParentTrainingChartModels, firstParentObservations } from "./parent-training-graphs.js";
import { authorizationAllowance, authorizationCodes, authorizationStatus, hasAuthorization, authorizationUtilization, sessionDurationMinutes, billingUnits } from "./authorization-utilization.js";
import { sanitizeClinicalSnapshot, snapshotPhaseConfig, reportSnapshotDisclosure } from "./report-snapshot.js";
import { recordGraphPhaseDecision, recordProgramClinicalAction, discardSessionDraft, assignClientProvider, cancelAppointment, completeSessionDraft, createAppointment, createProviderAvailability, createProviderZones, createRecurringSeries, createAuditEvent, createClient, createClientServiceLocation, createRbtFidelityObservation, createSession, createSessionDraft, createUser, deactivateClientServiceLocation, deactivateProviderAvailability, deactivateProviderZones, deleteClient, deleteClientDocument, deleteSession, deleteSessionBehaviorData, deleteSessionParentGoalData, deleteSessionTargetData, findSchedulingProviderMatches, getAppointment, getAppointmentOptions, getAppointments, getAuditLog, getClientAssignments, getClientSessions, getClientTargetReviews, getCurrentUser, getData, getHistoricalImportBatches, getHistoricalImportDuplicateMetadata, getPracticeBackup, getProviderAvailability, getProviderAvailabilityProfiles, getProviderZoneProfiles, getProviderZones, getRbtFidelityHistory, getRecoverableDrafts, getSchedulingCapacity, getSessionDraft, getUsers, getVisibleSessions, importHistoricalData, listSessionDrafts, login, logout, preserveDrafts, removeClientProvider, resendSignInCode, restorePracticeBackup, rollbackHistoricalImport, setPrimaryClientServiceLocation, setupVerificationEmail, touchSession, updateAppointment, updateProviderAvailability, updateProviderZones, updateRecurringEntireSeriesFuture, updateRecurringThisAndFuture, updateClientGraphPhaseLines, updateClientPlan, updateClientProfile, updateClientServiceLocation, updateClientWorkflow, updateNote, updateSessionDraft, updateUser, uploadClientDocument, verifySignInCode } from "./api.js";
import { behaviorPhaseAt, behaviorPhaseRecords, clinicalPhaseOf, programPhaseAt, graphObservationProvider, buildGraphAnalysis, buildLegendItems, drawLineChart, formatGraphDate, filterSeriesPointsByDateRange, redrawLineChartTrend } from "./charts.js";
import { graphScopeVisibility } from "./graph-ui.js";
import { graphNumericValue, documentedBehaviorPhase, normalizeBehaviorPhase } from "./graph-values.js";
import { historicalProgramDates, buildSkillMeasurementChart, recoverSkillEntries, skillIntroductionDates, skillObservationValue, skillGraphMeasurement, skillMeasurementSettings } from "./skill-graph-measurements.js";
import { behaviorObservationValues, behaviorMeasurementGate, behaviorMeasurementLabel, drawBehaviorMeasurementChart, buildBehaviorMeasurementAnalysis } from "./behavior-graph-measurements.js";
import { buildHistoricalImportCsvTemplate, normalizeHistoricalMeasurementType, parseHistoricalImportCsv, validateHistoricalImportRows } from "./historical-import-utils.js";
import { isParentTrainingRecord, adjustParentTrainingResponse, buildEditableParentTrainingSummary, explicitParentTrainingGoalState, filterMasteredGoalsForPeriod, parentTrainingCollectionMetrics, parentTrainingGoalKey, parentTrainingGoalLabel, parentTrainingGoalLifecycleState, parentTrainingGoalMasteryDate, summarizeParentTrainingReport } from "./parent-training-report.js";
import { calculateRbtFidelity, setRbtFidelityResponse } from "./rbt-fidelity.js";
import { completedSessionDisclosure, reportSessionCounts, reportSessionRecords, validReportDate, buildCompactGraphAnalysisSentence, buildEditableSkillAcquisitionSummary, buildFunderDraftRecord, estimateJsonBytes, graphPhaseStoreSource, hasMeaningfulFunderReportDraft, parseNumberedObjectives, sanitizeAssessmentDocumentRefs, sanitizeCustomPhaseLines, sanitizeTrendVisibilityMap, summarizeSkillAcquisitionReport } from "./report-utils.js";
import { assessmentBehaviorFindings, format97155TargetChangeSummary, generateSoapNote, planChangesFor97155Session, summarize97155TargetChanges } from "./soap.js";
import { availableBehaviorsForSession, availableTargetsForSession, dedupeBehaviorEntries, dedupeTargetEntries, duplicateBehaviorIds, duplicateTargetIdsFromPrograms, normalizeSkillDataCollectionType } from "./session-utils.js";

const state = {
  clients: [],
  serviceZones: [],
  programs: [],
  behaviors: [],
  sessions: [],
  scheduleSessions: [],
  scheduleAppointments: [],
  appointmentClients: [],
  appointmentProviders: [],
  appointmentServiceLocations: [],
  appointmentOptionsLoaded: false,
  appointmentOptionsLoading: false,
  appointmentSubmitting: false,
  recurringSeriesRequestId: "",
  recurringSeriesRequestSignature: "",
  editingServiceLocationId: "",
  serviceLocationSaving: false,
  selectedAppointmentId: "",
  selectedAppointmentDetails: null,
  appointmentDetailsLoading: false,
  appointmentDetailsError: "",
  appointmentDetailsRequestId: 0,
  appointmentEditing: false,
  appointmentEditSubmitting: false,
  appointmentEditConflict: false,
  appointmentEditOptionsLoading: false,
  appointmentEditError: "",
  appointmentEditInitialValues: "",
  appointmentCancelling: false,
  appointmentCancelSubmitting: false,
  appointmentCancelConflict: false,
  appointmentCancelError: "",
  appointmentCancelInitialValues: "",
  appointmentConfirming: false,
  appointmentConfirmSubmitting: false,
  appointmentConfirmConflict: false,
  appointmentConfirmError: "",
  appointmentDetailsNotice: "",
  preserveAppointmentDetailsOnScheduleRefresh: false,
  scheduleSuccessMessage: "",
  scheduleWeekStart: "",
  scheduleLoadedStartDate: "",
  scheduleLoadedEndDate: "",
  scheduleLoading: false,
  scheduleLoadError: "",
  scheduleRequestId: 0,
  activeScheduleSubview: "calendar",
  staffingMatchResult: null,
  staffingMatching: false,
  staffingMatchError: "",
  staffingAssignmentCandidateId: "",
  staffingAssignmentSubmitting: false,
  staffingAssignmentError: "",
  staffingScheduleCandidateId: "",
  staffingScheduleSubmitting: false,
  staffingRecurringCandidateId: "",
  staffingRecurringDraft: null,
  staffingRecurringStage: "edit",
  staffingRecurringSubmitting: false,
  staffingRecurringError: "",
  staffingRecurringRequestId: "",
  staffingRecurringRequestSignature: "",
  providerAvailabilityProviders: [],
  selectedProviderAvailabilityUserId: "",
  providerAvailabilityProfile: null,
  providerAvailabilityDraft: null,
  providerAvailabilityLoaded: false,
  providerAvailabilityLoading: false,
  providerAvailabilitySaving: false,
  providerAvailabilityMessage: "",
  providerZoneProviders: [],
  providerZoneValues: [],
  selectedProviderZoneUserId: "",
  providerZoneProfile: null,
  providerZoneDraft: null,
  providerZonesLoaded: false,
  providerZonesLoading: false,
  providerZonesSaving: false,
  providerZoneMessage: "",
  schedulingCapacity: null,
  schedulingCapacityLoading: false,
  schedulingCapacityError: "",
  schedulingCapacityWindow: "this_week",
  schedulingCapacityRole: "all",
  schedulingCapacityRequestId: 0,
  clientSessionCounts: {},
  clientSessionSummaries: {},
  auditLog: [],
  healthIssues: [],
  users: [],
  clientAssignments: [],
  clientAssignmentProviders: [],
  clientAssignmentsLoadedFor: "",
  clientAssignmentsCanManage: false,
  rbtFidelityDraft: {},
  rbtFidelityHistoryRbts: [],
  rbtFidelityHistoryObservations: [],
  selectedRbtFidelityHistoryUserId: "",
  historicalImportBatches: [],
  historicalImportDuplicateSessions: [],
  selectedSessionId: null,
  selectedSoapEntryKey: "",
  activeClientId: "",
  activeDomain: "",
  activeSessionTargetTab: "active",
  activeParentGoalTab: "active",
  activePlanDomain: "",
  activePlanProgramTab: "active",
  activePlanReviewFilter: "",
  activeGraphTab: "skills",
  activeGraphDomain: "",
  activeSoapHistoryTab: "97153",
  currentUser: null,
  skipNextSessionDraftRestore: false,
  durableSessionDraft: null,
  resumableSessionDraft: null,
  sessionDraftSaveQueue: Promise.resolve(),
  sessionDraftDebounceId: null,
  sessionDraftSaveState: "",
  sessionDraftSaveToken: 0,
  sessionDraftConflict: false,
  sessionDraftChecking: true,
  sessionDraftDecisionBusy: false,
  loadedSessionDomainKeys: [],
  authFlow: "password",
  authChallenge: null,
  graphTrendVisibility: {},
  behaviorGraphRangePreset: "default",
  behaviorGraphCustomStart: "",
  behaviorGraphCustomEnd: "",
  behaviorGraphShowPoints: false,
  behaviorGraphAnalyzeAllData: false,
  hiddenBehaviorSeries: {},
  graphAnalysisRenderToken: 0,
  graphAnalysisTaskId: 0,
  graphResizeFrameId: 0,
  graphDataManagerRows: {},
  skillGraphMeasurements: {},
  draftCache: {
    intake: {},
    session: {}
  },
  reportDraftClientId: "",
  reportExcludedGraphs: new Set(),
  reportDraftSavedSnapshot: "",
  reportDraftDirty: false,
  reportAssessmentDocuments: {
    assessmentGrid: [],
    standardizedAssessmentGrid: []
  },
  historicalImportRows: [],
  historicalImportPreview: null,
  healthVisibleLimit: 100,
  soapHistoryVisibleLimit: 40,
  reportChartObserver: null,
  reportCustomPhaseLines: {},
  graphPhaseCache: new WeakMap(),
  graphPhaseSaves: new Map(),
  sessionsLoadedScope: "none",
  sessionsLoadedClientId: "",
  sessionsLoadedStartDate: "",
  sessionsLoadedEndDate: "",
  sessionsLoadedOffset: 0,
  sessionsLoadedLimit: 0,
  sessionsLoadedTotal: 0,
  sessionsLoadedHasMore: false,
  sessionRequest: null,
  sessionsLoading: false,
  sessionsLoadError: "",
  targetReviewCache: {},
  targetReviewRequestId: 0,
  planSavePromise: null,
  active97155SessionId: "",
  soapAmendmentModeKey: "",
  inactivityTimerId: null,
  inactivityWarningTimerId: null,
  lastSessionTouchAt: 0
};

const roleViews = {
  admin: ["clients", "users", "session", "schedule", "intake", "workflow", "plan", "parent", "graphs", "import", "report", "soap", "billing", "health", "audit"],
  bcba: ["clients", "users", "session", "schedule", "intake", "workflow", "plan", "parent", "graphs", "import", "report", "soap", "billing", "health", "audit"],
  rbt: ["session", "graphs", "soap"],
  "read-only": ["graphs", "report", "soap"]
};

const appointmentCancellationReasons = {
  client: [
    ["client_cancelled", "Client cancelled"],
    ["illness", "Illness"],
    ["vacation", "Vacation"],
    ["family_emergency", "Family emergency"],
    ["no_show", "No-show"],
    ["other", "Other"]
  ],
  provider: [
    ["provider_cancelled", "Provider cancelled"],
    ["provider_illness", "Provider illness"],
    ["provider_pto", "Provider PTO"],
    ["provider_emergency", "Provider emergency"],
    ["other", "Other"]
  ],
  agency: [
    ["agency_cancelled", "Agency cancelled"],
    ["authorization_issue", "Authorization issue"],
    ["weather", "Weather"],
    ["staffing_issue", "Staffing issue"],
    ["scheduling_error", "Scheduling error"],
    ["other", "Other"]
  ]
};

const domainOptions = [
  "Functional Communication",
  "Visual Perceptual Skills",
  "Transition Tolerance",
  "Listener Responding"
];

const defaultRbtPerformanceAreas = [
  { id: "prepared", label: "Arrived prepared and followed the session plan" },
  { id: "targets", label: "Implemented acquisition targets as written" },
  { id: "prompting", label: "Used prompting and prompt fading correctly" },
  { id: "reinforcement", label: "Delivered reinforcement appropriately" },
  { id: "behavior", label: "Implemented behavior intervention procedures" },
  { id: "data", label: "Collected accurate session data" },
  { id: "engagement", label: "Maintained client engagement and instructional pace" },
  { id: "professional", label: "Responded to feedback and communicated professionally" }
];

const workflowColumns = [
  { id: "todo", label: "To do" },
  { id: "in-progress", label: "In progress" },
  { id: "done", label: "Done" }
];

const agencyOptions = ["Triumph ABA"];

const loginScreen = document.querySelector("#login-screen");
const loginForm = document.querySelector("#login-form");
const loginMessage = document.querySelector("#login-message");
const loginPanel = document.querySelector("#login-form");
const mfaVerifyPanel = document.querySelector("#mfa-verify-panel");
const verificationEmailForm = document.querySelector("#verification-email-form");
const verificationEmailMessage = document.querySelector("#verification-email-message");
const mfaVerifyForm = document.querySelector("#mfa-verify-form");
const mfaMessage = document.querySelector("#mfa-message");
const mfaCancelButtons = document.querySelectorAll("[data-auth-cancel]");
const resendSignInCodeButton = document.querySelector("#resend-sign-in-code");
const appRoot = document.querySelector("#app-root");
const currentUserLabel = document.querySelector("#current-user-label");
const logoutButton = document.querySelector("#logout-button");
const newUserForm = document.querySelector("#new-user-form");
const userList = document.querySelector("#user-list");
const newUserMessage = document.querySelector("#new-user-message");
const userManagementMessage = document.querySelector("#user-management-message");
const refreshUsersButton = document.querySelector("#refresh-users");
const rbtFidelityHistorySelect = document.querySelector("#rbt-fidelity-history-rbt");
const rbtFidelityHistoryMessage = document.querySelector("#rbt-fidelity-history-message");
const rbtFidelityHistoryChart = document.querySelector("#rbt-fidelity-history-chart");
const rbtFidelityChartTitle = document.querySelector("#rbt-fidelity-chart-title");
const rbtFidelityHistoryList = document.querySelector("#rbt-fidelity-history-list");
const form = document.querySelector("#session-form");
const clientProfileForm = document.querySelector("#client-profile-form");
const deleteClientButton = document.querySelector("#delete-client-button");
const clientDocumentForm = document.querySelector("#client-document-form");
const newClientForm = document.querySelector("#new-client-form");
const toggleNewClientButton = document.querySelector("#toggle-new-client");
const cancelNewClientButton = document.querySelector("#cancel-new-client");
const clientAssignmentForm = document.querySelector("#client-assignment-form");
const clientAssignmentProvider = document.querySelector("#client-assignment-provider");
const clientAssignmentList = document.querySelector("#client-assignment-list");
const clientAssignmentMessage = document.querySelector("#client-assignment-message");
const intakeForm = document.querySelector("#intake-form");
const bcbaSessionForm = document.querySelector("#bcba-session-form");
const parentTrainingForm = document.querySelector("#parent-training-form");
const rbtFeedbackSection = document.querySelector("#rbt-feedback-section");
const rbtFidelityScore = document.querySelector("#rbt-fidelity-score");
const rbtWrittenFeedback = document.querySelector("#rbt-written-feedback");
const rbtFeedbackHelp = document.querySelector("#rbt-feedback-help");
const rbtFidelityRows = document.querySelector("#rbt-fidelity-rows");
const rbtSupervisionUserSelect = document.querySelector("#rbt-supervision-user");
const addRbtPerformanceAreaButton = document.querySelector("#add-rbt-performance-area");
const workspaceClientSelect = document.querySelector("#workspace-client-select");
const clientSelect = document.querySelector("#client-select");
const managementClientSelect = document.querySelector("#management-client-select");
const bcbaClientSelect = document.querySelector("#bcba-client-select");
const parentClientSelect = document.querySelector("#parent-client-select");
const intakeClientSelect = document.querySelector("#intake-client-select");
const programList = document.querySelector("#program-list");
const targetStatusTabs = document.querySelector("#target-status-tabs");
const parentPhasePanel = document.querySelector("#parent-phase-panel");
const parentGoalList = document.querySelector("#parent-goal-list");
const parentGoalTabs = document.querySelector("#parent-goal-tabs");
const parentGoalEmpty = document.querySelector("#parent-goal-empty");
const domainTabs = document.querySelector("#domain-tabs");
const behaviorList = document.querySelector("#behavior-list");
const skillCharts = document.querySelector("#skill-charts");
const behaviorChartPanel = document.querySelector("#behavior-chart")?.closest(".chart-panel");
const graphRangeControls = document.querySelector("#graph-range-controls");
const behaviorGraphControls = document.querySelector("#behavior-graph-controls");
const behaviorCharts = document.querySelector("#behavior-charts");
const parentTrainingCharts = document.querySelector("#parent-training-charts");
const graphsClientSummary = document.querySelector("#graphs-client-summary");
const graphScopeTabs = document.querySelector("#graph-scope-tabs");
const graphDomainTabs = document.querySelector("#graph-domain-tabs");
const historicalImportForm = document.querySelector("#historical-import-form");
const historicalImportClientSelect = document.querySelector("#historical-import-client");
const historicalImportDataTypeSelect = document.querySelector("#historical-import-data-type");
const historicalImportMeasurementTypeSelect = document.querySelector("#historical-import-measurement-type");
const historicalImportReferenceSelect = document.querySelector("#historical-import-reference");
const historicalImportDuplicateStrategySelect = document.querySelector("#historical-import-duplicate-strategy");
const historicalImportCsvInput = document.querySelector("#historical-import-csv");
const historicalImportRows = document.querySelector("#historical-import-rows");
const historicalImportMessage = document.querySelector("#historical-import-message");
const historicalImportSummary = document.querySelector("#historical-import-summary");
const historicalImportPreviewTable = document.querySelector("#historical-import-preview-table");
const historicalImportBatches = document.querySelector("#historical-import-batches");
const historicalImportTemplateButton = document.querySelector("#historical-import-template");
const historicalImportAddRowButton = document.querySelector("#historical-import-add-row");
const historicalImportPreviewButton = document.querySelector("#historical-import-preview");
const reportClientSummary = document.querySelector("#report-client-summary");
const workflowBoard = document.querySelector("#workflow-board");
const workflowClientSummary = document.querySelector("#workflow-client-summary");
const workflowMessage = document.querySelector("#workflow-message");
const reportForm = document.querySelector("#funder-report-form");
const reportPreview = document.querySelector("#funder-report-preview");
const reportSectionNav = document.querySelector("#report-section-nav");
const assessmentGridDraftFiles = document.querySelector("#assessment-grid-draft-files");
const standardizedAssessmentGridDraftFiles = document.querySelector("#standardized-assessment-grid-draft-files");
const fadePlanRows = document.querySelector("#fade-plan-rows");
const addFadeRowButton = document.querySelector("#add-fade-row");
const serviceHourRows = document.querySelector("#service-hour-rows");
const addServiceHourRowButton = document.querySelector("#add-service-hour-row");
const printFunderReportButton = document.querySelector("#print-funder-report");
const downloadFunderTextButton = document.querySelector("#download-funder-text");
const downloadFunderHtmlButton = document.querySelector("#download-funder-html");
const saveFunderReportButton = document.querySelector("#save-funder-report");
const resumeFunderReportButton = document.querySelector("#resume-funder-report");
const funderExportStatus = document.querySelector("#funder-export-status");
const note97151Editor = document.querySelector("#note-97151");
const note97151Status = document.querySelector("#note-97151-status");
const generate97151Button = document.querySelector("#generate-97151-note");
const planNote97151Editor = document.querySelector("#plan-note-97151");
const planNote97151Status = document.querySelector("#plan-note-97151-status");
const generatePlan97151Button = document.querySelector("#generate-plan-97151-note");
const soapClientSummary = document.querySelector("#soap-client-summary");
const soapCodeLabel = document.querySelector("#soap-code-label");
const soapHistoryTabs = document.querySelector("#soap-history-tabs");
const planReview = document.querySelector("#plan-review");
const planDomainTabs = document.querySelector("#plan-domain-tabs");
const programGraphModal = document.querySelector("#program-graph-modal");
const programGraphModalTitle = document.querySelector("#program-graph-modal-title");
const programGraphModalSubtitle = document.querySelector("#program-graph-modal-subtitle");
const programGraphModalCanvas = document.querySelector("#program-graph-modal-canvas");
const clientManagementSummary = document.querySelector("#client-management-summary");
const clientProfileMessage = document.querySelector("#client-profile-message");
const serviceLocationList = document.querySelector("#service-location-list");
const serviceLocationLegacyMessage = document.querySelector("#service-location-legacy-message");
const serviceLocationEditor = document.querySelector("#service-location-editor");
const serviceLocationEditorTitle = document.querySelector("#service-location-editor-title");
const serviceLocationMessage = document.querySelector("#service-location-message");
const addServiceLocationButton = document.querySelector("#add-service-location");
const saveServiceLocationButton = document.querySelector("#save-service-location");
const cancelServiceLocationButton = document.querySelector("#cancel-service-location");
const authorizationUsage = document.querySelector("#authorization-usage");
const authorizationUsageNote = document.querySelector("#authorization-usage-note");
const clientDocumentMessage = document.querySelector("#client-document-message");
const clientDocumentList = document.querySelector("#client-document-list");
const clientAdminToolbar = document.querySelector("#client-admin-toolbar");
const exportClientPackageButton = document.querySelector("#export-client-package");
const downloadPracticeBackupButton = document.querySelector("#download-practice-backup");
const restorePracticeBackupButton = document.querySelector("#restore-practice-backup");
const newClientMessage = document.querySelector("#new-client-message");
const intakeMessage = document.querySelector("#intake-message");
const intakeSummary = document.querySelector("#intake-summary");
const planClientSummary = document.querySelector("#plan-client-summary");
const planStatusTabs = document.querySelector("#plan-status-tabs");
const parentClientSummary = document.querySelector("#parent-client-summary");
const addProgramForm = document.querySelector("#add-program-form");
const addDomainButton = document.querySelector("#add-domain");
const deleteDomainButton = document.querySelector("#delete-domain");
const note97155Editor = document.querySelector("#note-97155");
const note97155Status = document.querySelector("#note-97155-status");
const generate97155Button = document.querySelector("#generate-97155-note");
const planMessage = document.querySelector("#plan-message");
const parentMessage = document.querySelector("#parent-message");
const formMessage = document.querySelector("#form-message");
const sessionDraftStatus = document.querySelector("#session-draft-status");
const sessionCollectionControls = document.querySelector("#session-collection-controls");
const discardSessionDraftButton = document.querySelector("#discard-session-draft");
const checkSessionDraftButton = document.querySelector("#check-session-draft");
const resumeSessionDraftButton = document.querySelector("#resume-session-draft");
const noteStatus = document.querySelector("#note-status");
const soapEditor = document.querySelector("#soap-note");
const soapStatusLabel = document.querySelector("#soap-note-status-label");
const soapNoteMeta = document.querySelector("#soap-note-meta");
const soapServiceDate = document.querySelector("#soap-service-date");
const soapSignatureDate = document.querySelector("#soap-signature-date");
const soapStartTime = document.querySelector("#soap-start-time");
const soapEndTime = document.querySelector("#soap-end-time");
const soapSetting = document.querySelector("#soap-setting");
const soapCaregiverPresent = document.querySelector("#soap-caregiver-present");
const soapRbtPresent = document.querySelector("#soap-rbt-present");
const soapProviderSignature = document.querySelector("#soap-provider-signature");
const soapProviderCredential = document.querySelector("#soap-provider-credential");
const soapSubjective = document.querySelector("#soap-subjective");
const soapObjective = document.querySelector("#soap-objective");
const soapAssessment = document.querySelector("#soap-assessment");
const soapPlan = document.querySelector("#soap-plan");
const soapAmendmentReason = document.querySelector("#soap-amendment-reason");
const selectedSoapNoteTitle = document.querySelector("#selected-soap-note-title");
const saveSoapDraftButton = document.querySelector("#save-soap-draft");
const finalizeButton = document.querySelector("#finalize-note");
const amendSoapNoteButton = document.querySelector("#amend-soap-note");
const printSoapNoteButton = document.querySelector("#print-soap-note");
const downloadSoapTextButton = document.querySelector("#download-soap-text");
const downloadSoapHtmlButton = document.querySelector("#download-soap-html");
const auditClientFilter = document.querySelector("#audit-client-filter");
const auditUserFilter = document.querySelector("#audit-user-filter");
const auditActionFilter = document.querySelector("#audit-action-filter");
const auditStartFilter = document.querySelector("#audit-start-filter");
const auditEndFilter = document.querySelector("#audit-end-filter");
const auditMessage = document.querySelector("#audit-message");
const auditLogTable = document.querySelector("#audit-log-table");
const refreshAuditLogButton = document.querySelector("#refresh-audit-log");
const exportAuditCsvButton = document.querySelector("#export-audit-csv");
const exportAuditJsonButton = document.querySelector("#export-audit-json");
const billingClientFilter = document.querySelector("#billing-client-filter");
const billingProviderFilter = document.querySelector("#billing-provider-filter");
const billingCodeFilter = document.querySelector("#billing-code-filter");
const billingStartFilter = document.querySelector("#billing-start-filter");
const billingEndFilter = document.querySelector("#billing-end-filter");
const billingReadyFilter = document.querySelector("#billing-ready-filter");
const refreshBillingExportButton = document.querySelector("#refresh-billing-export");
const exportBillingCsvButton = document.querySelector("#export-billing-csv");
const billingMessage = document.querySelector("#billing-message");
const billingSummary = document.querySelector("#billing-summary");
const billingTable = document.querySelector("#billing-table");
const schedulePreviousWeekButton = document.querySelector("#schedule-previous-week");
const scheduleTodayButton = document.querySelector("#schedule-today");
const scheduleNextWeekButton = document.querySelector("#schedule-next-week");
const scheduleWeekRange = document.querySelector("#schedule-week-range");
const scheduleClientFilter = document.querySelector("#schedule-client-filter");
const scheduleServiceFilter = document.querySelector("#schedule-service-filter");
const scheduleMessage = document.querySelector("#schedule-message");
const scheduleWeekGrid = document.querySelector("#schedule-week-grid");
const scheduleSubviewButtons = document.querySelectorAll("[data-schedule-subview-button]");
const scheduleAddAppointmentButton = document.querySelector("#schedule-add-appointment");
const staffingMatchForm = document.querySelector("#staffing-match-form");
const staffingClientSelect = document.querySelector("#staffing-client");
const staffingLocationSelect = document.querySelector("#staffing-location");
const staffingFindProvidersButton = document.querySelector("#staffing-find-providers");
const staffingMessage = document.querySelector("#staffing-message");
const staffingResults = document.querySelector("#staffing-results");
const staffingConfirmationModal = document.querySelector("#staffing-confirmation-modal");
const staffingConfirmationTitle = document.querySelector("#staffing-confirmation-title");
const staffingConfirmationContent = document.querySelector("#staffing-confirmation-content");
const staffingConfirmationMessage = document.querySelector("#staffing-confirmation-message");
const staffingConfirmationSubmit = document.querySelector("#staffing-confirmation-submit");
const staffingConfirmationCloseButtons = document.querySelectorAll("[data-close-staffing-confirmation]");
const staffingScheduleModal = document.querySelector("#staffing-schedule-modal");
const staffingScheduleTitle = document.querySelector("#staffing-schedule-title");
const staffingScheduleContent = document.querySelector("#staffing-schedule-content");
const staffingScheduleSubmit = document.querySelector("#staffing-schedule-submit");
const staffingScheduleCloseButtons = document.querySelectorAll("[data-close-staffing-schedule]");
const staffingRecurringModal = document.querySelector("#staffing-recurring-modal");
const staffingRecurringTitle = document.querySelector("#staffing-recurring-title");
const staffingRecurringForm = document.querySelector("#staffing-recurring-form");
const staffingRecurringContent = document.querySelector("#staffing-recurring-content");
const staffingRecurringMessage = document.querySelector("#staffing-recurring-message");
const staffingRecurringBack = document.querySelector("#staffing-recurring-back");
const staffingRecurringSubmit = document.querySelector("#staffing-recurring-submit");
const staffingRecurringCloseButtons = document.querySelectorAll("[data-close-staffing-recurring]");
const providerAvailabilityProvider = document.querySelector("#provider-availability-provider");
const providerAvailabilityStatus = document.querySelector("#provider-availability-status");
const providerAvailabilityForm = document.querySelector("#provider-availability-form");
const providerAvailabilityWeek = document.querySelector("#provider-availability-week");
const providerAvailabilityMessage = document.querySelector("#provider-availability-message");
const providerAvailabilitySaveButton = document.querySelector("#provider-availability-save");
const providerAvailabilityDeactivateButton = document.querySelector("#provider-availability-deactivate");
const providerZoneProvider = document.querySelector("#provider-zone-provider");
const providerZoneStatus = document.querySelector("#provider-zone-status");
const providerZoneForm = document.querySelector("#provider-zone-form");
const providerZonePrimary = document.querySelector("#provider-zone-primary");
const providerZoneAcceptable = document.querySelector("#provider-zone-acceptable");
const providerZoneLegacy = document.querySelector("#provider-zone-legacy");
const providerZoneMessage = document.querySelector("#provider-zone-message");
const providerZoneSaveButton = document.querySelector("#provider-zone-save");
const providerZoneDeactivateButton = document.querySelector("#provider-zone-deactivate");
const capacityWindowSelect = document.querySelector("#capacity-window");
const capacityRoleSelect = document.querySelector("#capacity-role");
const capacityRangeLabel = document.querySelector("#capacity-range-label");
const capacityMessage = document.querySelector("#capacity-message");
const capacitySummary = document.querySelector("#capacity-summary");
const capacityProviderList = document.querySelector("#capacity-provider-list");
const capacityClientList = document.querySelector("#capacity-client-list");
const appointmentModal = document.querySelector("#appointment-modal");
const appointmentForm = document.querySelector("#appointment-form");
const appointmentFormFields = document.querySelector("#appointment-form-fields");
const appointmentFormMessage = document.querySelector("#appointment-form-message");
const appointmentLocationHelp = document.querySelector("#appointment-location-help");
const appointmentSettingDisplay = document.querySelector("#appointment-setting-display");
const appointmentZoneDisplay = document.querySelector("#appointment-zone-display");
const appointmentFormDescription = document.querySelector("#appointment-form-description");
const appointmentSingleTimeFields = document.querySelector("#appointment-single-time-fields");
const appointmentRecurrenceFields = document.querySelector("#appointment-recurrence-fields");
const appointmentRecurrenceRows = document.querySelector("#appointment-recurrence-rows");
const appointmentAddRecurrenceDayButton = document.querySelector("#appointment-add-recurrence-day");
const appointmentSubmitButton = document.querySelector("#appointment-submit");
const appointmentCloseButtons = document.querySelectorAll("[data-close-appointment]");
const appointmentDetailsModal = document.querySelector("#appointment-details-modal");
const appointmentDetailsContent = document.querySelector("#appointment-details-content");
const appointmentDetailsCloseButtons = document.querySelectorAll("[data-close-appointment-details]");
const healthMessage = document.querySelector("#health-message");
const healthSummary = document.querySelector("#health-summary");
const healthReportTable = document.querySelector("#health-report-table");
const runHealthCheckButton = document.querySelector("#run-health-check");
const exportHealthCsvButton = document.querySelector("#export-health-csv");
const exportHealthJsonButton = document.querySelector("#export-health-json");

const graphsMessage = ensureGraphsMessage();
const programGraphModalLegend = ensureProgramGraphModalLegend();
const programGraphModalAnalysis = ensureProgramGraphModalAnalysis();
const intakeVbMappLevelSelect = document.querySelector("#intake-vbmapp-level");
const intakeDraftFields = [
  "interviewDate",
  "interviewedBy",
  "autismDiagnosis",
  "diagnosisSourceDate",
  "priorEvaluations",
  "recentCdeDate",
  "vbMappLevel",
  "caregiversPresent",
  "householdMembers",
  "primaryCaregivers",
  "pregnancyBirthComplications",
  "milestones",
  "earlyDevelopmentNotes",
  "communicationMethod",
  "strengths",
  "concerningBehaviors",
  "behaviorDescription",
  "behaviorWhen",
  "behaviorTriggers",
  "behaviorAfter",
  "behaviorResponse",
  "topPriorityBehavior",
  "currentServices",
  "serviceFrequency",
  "serviceProgress",
  "schoolAttendance",
  "schoolSetting",
  "teacherConcerns",
  "peerInteraction",
  "schoolChallenges",
  "previousAba",
  "previousAbaDetails",
  "previousAbaFocus",
  "previousAbaEnded",
  "medicalHistory",
  "seizuresAllergiesMedications",
  "sleepQuality",
  "feedingConcerns",
  "painTolerance",
  "level1Manding",
  "level1Listener",
  "level1Imitation",
  "level1Play",
  "level1Social",
  "level2Manding",
  "level2Tacting",
  "level2Listener",
  "level2Intraverbals",
  "level2Play",
  "level2Social",
  "level3Manding",
  "level3Tacting",
  "level3Intraverbals",
  "level3Listener",
  "level3PlaySocial",
  "level3SchoolReadiness",
  "preferredInterests",
  "interviewNotes"
];
const sessionDraftFields = [
  "date",
  "therapist",
  "setting",
  "startTime",
  "endTime",
  "caregiverPresent",
  "caregiverTraining",
  "affect",
  "transitions",
  "barriers",
  "barrierText",
  "notes",
  "providerSignature",
  "providerCredential"
];

const sessionPreloadLimits = {
  activePrograms: 4,
  maintenancePrograms: 2,
  behaviors: 2
};

const INACTIVITY_TIMEOUT_MS = 45 * 60 * 1000;
const INACTIVITY_WARNING_MS = 40 * 60 * 1000;
const SESSION_TOUCH_DEBOUNCE_MS = 60 * 1000;
const SOAP_SESSION_PAGE_SIZE = 40;

const planNoteEdits = new Map();
const soapEdits = new Map();
const soapFields = [soapSubjective, soapObjective, soapAssessment, soapPlan, soapEditor, soapServiceDate,
  soapSignatureDate, soapStartTime, soapEndTime, soapSetting, soapCaregiverPresent, soapRbtPresent,
  soapProviderSignature, soapProviderCredential, soapAmendmentReason];
let soapSaving = false;
const soapEditKey = entry => JSON.stringify([state.activeClientId, entry?.key]);

init().catch(handleBootstrapFailure);

async function init() {
  setDefaultDate();
  bindEvents();
  await restoreSession();
}

async function restoreSession() {
  try {
    const { user } = await getCurrentUser();
    state.currentUser = user;
    await startAuthenticatedApp();
  } catch (error) {
    if (["VERIFICATION_REQUIRED", "MFA_REQUIRED", "VERIFICATION_EMAIL_REQUIRED"].includes(error.code)) {
      state.authChallenge = error.details;
      showAuthStep("mfa-verify", error.details);
      return;
    }
    const message = error.code === "SESSION_TIMEOUT"
      ? "Session timed out due to inactivity."
      : error.code === "VERIFICATION_UNAVAILABLE"
        ? error.message
      : error.code === "AUTH_UNAVAILABLE"
        ? "Authentication is temporarily unavailable. Please try again shortly or contact support."
        : "";
    showLogin(message);
  }
}

async function startAuthenticatedApp() {
  const requested = requestedWorkspaceState();
  showApp();
  state.lastSessionTouchAt = Date.now();
  startInactivityTimer();
  await refreshData();
  await restoreRecoverableDrafts();
  if (requested.clientId && state.clients.some((client) => client.id === requested.clientId)) {
    state.activeClientId = requested.clientId;
  }
  preloadTargetRows();
  preloadBehaviorRows();
  preloadParentRows();
  preloadFadePlanRows();
  preloadServiceHourRows();
  render();
  await switchView(requested.view || currentView());
  await refreshDurableSessionDraftOffer();
}

async function restoreRecoverableDrafts() {
  try {
    const drafts = await getRecoverableDrafts();
    if (drafts?.intake && Object.keys(drafts.intake).length) {
      state.draftCache.intake = { ...state.draftCache.intake, ...drafts.intake };
    }
    const restoredIntake = drafts?.intake && Object.keys(drafts.intake).length;
    if (restoredIntake) {
      const parts = [];
      if (restoredIntake) parts.push("intake drafts");
      formMessage.textContent = `Recovered ${parts.join(" and ")} from your last timed-out session.`;
      intakeMessage.textContent = formMessage.textContent;
    }
  } catch {}
}

async function preserveRecoverableDrafts() {
  try {
    const clientId = currentClient()?.id || clientSelect.value || intakeClientSelect.value;
    if (clientId && form) saveSessionDraft();
    if (clientId && intakeForm) saveIntakeDraft();
    await flushDurableSessionDraft().catch(() => {});
    await preserveDrafts({ ...state.draftCache, session:{} });
  } catch {}
}

function startInactivityTimer() {
  clearInactivityTimer();
  if (!state.currentUser) return;
  state.inactivityWarningTimerId = window.setTimeout(async () => {
    await preserveRecoverableDrafts();
    const staySignedIn = window.confirm("Your session will expire soon due to inactivity. Stay signed in?");
    if (!staySignedIn) {
      try {
        await preserveRecoverableDrafts();
        await logout("timeout");
      } catch {}
      handleAuthFailureEvent({ code: "SESSION_TIMEOUT", errors: ["You were signed out due to inactivity."] });
      return;
    }
    try {
      await touchSession();
      state.lastSessionTouchAt = Date.now();
    } catch {
      handleAuthFailureEvent({ code: "SESSION_TIMEOUT", errors: ["You were signed out due to inactivity."] });
      return;
    }
    startInactivityTimer();
  }, INACTIVITY_WARNING_MS);
  state.inactivityTimerId = window.setTimeout(async () => {
    try {
      await preserveRecoverableDrafts();
      await logout("timeout");
    } catch {}
    handleAuthFailureEvent({ code: "SESSION_TIMEOUT", errors: ["You were signed out due to inactivity."] });
  }, INACTIVITY_TIMEOUT_MS);
}

function clearInactivityTimer() {
  if (state.inactivityTimerId) {
    window.clearTimeout(state.inactivityTimerId);
    state.inactivityTimerId = null;
  }
  if (state.inactivityWarningTimerId) {
    window.clearTimeout(state.inactivityWarningTimerId);
    state.inactivityWarningTimerId = null;
  }
}

function resetInactivityTimer() {
  if (!state.currentUser) return;
  maybeTouchAuthenticatedSession();
  startInactivityTimer();
}

function maybeTouchAuthenticatedSession() {
  const now = Date.now();
  if (now - Number(state.lastSessionTouchAt || 0) < SESSION_TOUCH_DEBOUNCE_MS) return;
  state.lastSessionTouchAt = now;
  touchSession().catch(() => {
    handleAuthFailureEvent({ code: "SESSION_TIMEOUT", errors: ["You were signed out due to inactivity."] });
  });
}

async function refreshData() {
  const data = await getData();
  Object.assign(state, data, {
    sessions: [],
    clientSessionCounts: data.clientSessionCounts || {},
    clientSessionSummaries: data.clientSessionSummaries || {},
    historicalImportBatches: [],
    historicalImportDuplicateSessions: [],
    sessionsLoadedScope: "none",
    sessionsLoadedClientId: "",
    sessionsLoadedStartDate: "",
    sessionsLoadedEndDate: "",
    sessionsLoadedOffset: 0,
    sessionsLoadedLimit: 0,
    sessionsLoadedTotal: 0,
    sessionsLoadedHasMore: false,
    sessionRequest: null,
    sessionsLoading: false,
    sessionsLoadError: "",
    targetReviewCache: {},
    targetReviewRequestId: state.targetReviewRequestId + 1
  });
  if (!clientSelect.value && state.clients[0]) clientSelect.value = state.clients[0].id;
  populateDomainSelect(addProgramForm.elements.programDomain);
}

async function refreshDataAndCurrentViewSessions() {
  await refreshData();
  await ensureSessionDataForView(currentView(), { force: true });
}

async function refreshUsers(showMessage = true) {
  if (state.currentUser?.role !== "admin") return;
  try {
    const payload = await getUsers();
    state.users = payload.users || [];
    renderUsers();
    if (showMessage) userManagementMessage.textContent = "Users refreshed.";
  } catch (error) {
    userManagementMessage.textContent = error.message;
  }
}

async function refreshRbtFidelityHistory() {
  if (!["admin", "bcba"].includes(state.currentUser?.role)) return;
  rbtFidelityHistoryMessage.textContent = "Loading fidelity history...";
  try {
    const payload = await getRbtFidelityHistory(state.selectedRbtFidelityHistoryUserId);
    state.rbtFidelityHistoryRbts = payload.rbts || [];
    state.rbtFidelityHistoryObservations = payload.observations || [];
    state.selectedRbtFidelityHistoryUserId = payload.selectedRbtUserId || "";
    rbtFidelityHistoryMessage.textContent = "";
    renderRbtFidelityHistory();
  } catch (error) {
    rbtFidelityHistoryMessage.textContent = error.message;
  }
}

function renderRbtFidelityHistory() {
  if (!rbtFidelityHistorySelect || !rbtFidelityHistoryChart || !rbtFidelityHistoryList) return;
  const rbts = state.rbtFidelityHistoryRbts;
  rbtFidelityHistorySelect.innerHTML = rbts.length
    ? rbts.map((rbt) => `<option value="${escapeHtml(rbt.id)}">${escapeHtml(rbt.name)}</option>`).join("")
    : '<option value="">No RBT users available</option>';
  rbtFidelityHistorySelect.disabled = !rbts.length;
  if (state.selectedRbtFidelityHistoryUserId) {
    rbtFidelityHistorySelect.value = state.selectedRbtFidelityHistoryUserId;
  }
  const selectedRbt = rbts.find((rbt) => rbt.id === state.selectedRbtFidelityHistoryUserId);
  const observations = state.rbtFidelityHistoryObservations;
  rbtFidelityChartTitle.textContent = selectedRbt
    ? `${selectedRbt.name} fidelity over time`
    : "Fidelity over time";
  drawLineChart(rbtFidelityHistoryChart, observations.length ? [{
    name: "Fidelity",
    points: observations.map((observation) => ({
      x: observation.observationDate,
      y: observation.fidelityPercent,
      phase: "intervention",
      clientName: observation.clientName,
      supervisorName: observation.supervisingUserName
    }))
  }] : [], {
    maxY: 100,
    yStep: 10,
    yLabel: "fidelity %",
    suppressAutoTreatmentBoundary: true,
    emptyMessage: selectedRbt ? "No fidelity observations for this RBT" : "Select an RBT"
  });
  if (!selectedRbt) {
    rbtFidelityHistoryList.innerHTML = '<p class="muted">No RBT users are available for review.</p>';
    return;
  }
  if (!observations.length) {
    rbtFidelityHistoryList.innerHTML = '<p class="muted">No completed fidelity observations for this RBT.</p>';
    return;
  }
  rbtFidelityHistoryList.innerHTML = observations.slice().reverse().map((observation) => `
    <div class="document-row">
      <div>
        <strong>${formatDate(observation.observationDate)} · ${observation.fidelityPercent}% fidelity</strong>
        <span>Client: ${escapeHtml(observation.clientName)}</span>
        <span>Supervising BCBA: ${escapeHtml(observation.supervisingUserName)}</span>
      </div>
    </div>
  `).join("");
}

function ensureGraphsMessage() {
  if (!graphsClientSummary?.parentElement) return { textContent: "" };
  const existing = document.querySelector("#graphs-message");
  if (existing) return existing;
  const node = document.createElement("p");
  node.id = "graphs-message";
  node.className = "form-message";
  node.setAttribute("role", "status");
  graphsClientSummary.insertAdjacentElement("afterend", node);
  return node;
}

function ensureProgramGraphModalLegend() {
  const existing = document.querySelector("#program-graph-modal-legend");
  if (existing) return existing;
  if (!programGraphModalCanvas?.parentElement) return null;
  const node = document.createElement("div");
  node.id = "program-graph-modal-legend";
  programGraphModalCanvas.insertAdjacentElement("afterend", node);
  return node;
}

function ensureProgramGraphModalAnalysis() {
  const existing = document.querySelector("#program-graph-modal-analysis");
  if (existing) return existing;
  const legend = ensureProgramGraphModalLegend();
  if (!legend?.parentElement) return null;
  const node = document.createElement("div");
  node.id = "program-graph-modal-analysis";
  legend.insertAdjacentElement("afterend", node);
  return node;
}

function viewNeedsClientSessions(view = currentView()) {
  return ["clients", "session", "workflow", "parent", "graphs", "report", "soap"].includes(view);
}

function viewNeedsAllVisibleSessions(view = currentView()) {
  return ["billing", "health"].includes(view);
}

function loadedSessions() {
  return Array.isArray(state.sessions) ? state.sessions : [];
}

function loadedSessionRangeMatches(clientId, range = {}) {
  if (state.sessionsLoadedScope === "all") return true;
  if (state.sessionsLoadedScope === "client" && state.sessionsLoadedClientId === clientId) return true;
  return state.sessionsLoadedScope === "clientRange"
    && state.sessionsLoadedClientId === clientId
    && (state.sessionsLoadedStartDate || "") === (range.startDate || "")
    && (state.sessionsLoadedEndDate || "") === (range.endDate || "");
}

function loadedSessionPageMatches(clientId) {
  return state.sessionsLoadedScope === "clientPage"
    && state.sessionsLoadedClientId === clientId
    && Number(state.sessionsLoadedLimit || 0) === SOAP_SESSION_PAGE_SIZE;
}

function rerenderSessionBackedView(view = currentView()) {
  if (view === "clients") renderAuthorizationUsage();
  if (view === "session") renderSummary();
  if (view === "workflow") renderWorkflowBoard();
  if (view === "parent") renderParentSummary();
  if (view === "graphs") {
    renderGraphsSummary();
    renderCharts();
  }
  if (view === "import") renderHistoricalImport();
  if (view === "report") {
    renderReportSummary();
    renderFunderReportPreview();
  }
  if (view === "soap") {
    renderSoapSummary();
    renderHistory();
    renderNote();
  }
  if (view === "billing") renderBillingExport();
  if (view === "health") runDataHealthCheck();
}

// Each load owns its writes until another view requests a different session scope.
async function loadSessionScope({ clientId = "", scope, query = {}, append = false, errorMessage }) {
  const request = Symbol("session load");
  state.sessionRequest = request;
  state.sessionsLoading = true;
  state.sessionsLoadError = "";
  if (append) renderHistory();
  else rerenderSessionBackedView();
  try {
    const payload = clientId ? await getClientSessions(clientId, query) : await getVisibleSessions();
    if (state.sessionRequest !== request) return false;
    const sessions = payload.sessions || [];
    if (append) {
      const knownIds = new Set(loadedSessions().map(session => session.id));
      state.sessions = [...loadedSessions(), ...sessions.filter(session => !knownIds.has(session.id))];
      state.soapHistoryVisibleLimit += SOAP_SESSION_PAGE_SIZE;
    } else {
      state.sessions = sessions;
    }
    state.sessionsLoadedScope = scope;
    state.sessionsLoadedClientId = clientId;
    state.sessionsLoadedStartDate = query.startDate || "";
    state.sessionsLoadedEndDate = query.endDate || "";
    state.sessionsLoadedOffset = 0;
    state.sessionsLoadedLimit = query.limit || 0;
    state.sessionsLoadedTotal = Number(payload.total ?? state.sessions.length);
    state.sessionsLoadedHasMore = Boolean(payload.hasMore);
    return true;
  } catch (error) {
    if (state.sessionRequest !== request) return false;
    if (!append) {
      state.sessions = [];
      state.sessionsLoadedScope = "none";
      state.sessionsLoadedClientId = "";
      state.sessionsLoadedStartDate = "";
      state.sessionsLoadedEndDate = "";
      state.sessionsLoadedOffset = 0;
      state.sessionsLoadedLimit = 0;
      state.sessionsLoadedTotal = 0;
      state.sessionsLoadedHasMore = false;
    }
    state.sessionsLoadError = error.message || errorMessage;
    return false;
  } finally {
    if (state.sessionRequest === request) {
      state.sessionsLoading = false;
      document.querySelector(".objective-editor[open]")?.dispatchEvent(new Event("observations-updated"));
      if (append && currentView() === "soap") {
        renderHistory();
        renderSoapSummary();
      } else {
        rerenderSessionBackedView();
      }
    }
  }
}

function hasFullClientSessions(clientId) {
  return state.sessionsLoadedScope === "all" ||
    (state.sessionsLoadedScope === "client" && state.sessionsLoadedClientId === clientId);
}

async function ensureClientSessionsLoaded(clientId = state.activeClientId, { force = false } = {}) {
  if (!clientId) return false;
  if (!force && !state.sessionsLoading && hasFullClientSessions(clientId)) return true;
  return loadSessionScope({ clientId, scope: "client", errorMessage: "We couldn't load session data." });
}

function recentClientSessionRange(clientId = state.activeClientId) {
  const summary = currentClientSessionSummary(clientId);
  const endDate = summary.lastDate || dateInputValue();
  return {
    startDate: shiftIsoDate(endDate, -29),
    endDate
  };
}

async function ensureRecentClientSessionsLoaded(clientId = state.activeClientId, { force = false } = {}) {
  if (!clientId) return;
  const query = recentClientSessionRange(clientId);
  if (!force && !state.sessionsLoading && loadedSessionRangeMatches(clientId, query)) return;
  return loadSessionScope({ clientId, scope: "clientRange", query, errorMessage: "We couldn't load recent session data." });
}

async function ensureSoapSessionsLoaded(clientId = state.activeClientId, { force = false } = {}) {
  if (!clientId) return;
  if (!force && !state.sessionsLoading && loadedSessionPageMatches(clientId)) return;
  return loadSessionScope({ clientId, scope: "clientPage",
    query: { limit: SOAP_SESSION_PAGE_SIZE, offset: 0, sort: "desc" },
    errorMessage: "We couldn't load SOAP history." });
}

async function loadMoreSoapSessions() {
  const clientId = state.activeClientId;
  if (!clientId || state.sessionsLoading || !loadedSessionPageMatches(clientId) || !state.sessionsLoadedHasMore) return;
  return loadSessionScope({ clientId, scope: "clientPage", append: true,
    query: { limit: SOAP_SESSION_PAGE_SIZE, offset: loadedSessions().length, sort: "desc" },
    errorMessage: "We couldn't load more SOAP history." });
}

async function ensureGraphSessionsLoaded(clientId = state.activeClientId, { force = false } = {}) {
  // Keep complete clinical history available; display filtering happens downstream.
  await ensureClientSessionsLoaded(clientId, { force });
}

function reportSessionRange() {
  const fallback = defaultReportDateRange();
  return {
    startDate: reportForm?.elements?.startDate?.value || fallback.startDate || "",
    endDate: reportForm?.elements?.endDate?.value || fallback.endDate || ""
  };
}

async function ensureReportSessionsLoaded(clientId = state.activeClientId, { force = false } = {}) {
  // Keep complete clinical history available; display filtering happens downstream.
  await ensureClientSessionsLoaded(clientId, { force });
}

async function ensureAllVisibleSessionsLoaded({ force = false } = {}) {
  if (!force && !state.sessionsLoading && state.sessionsLoadedScope === "all") return;
  return loadSessionScope({ scope: "all", errorMessage: "We couldn't load session data." });
}

async function ensureSessionDataForView(view = currentView(), { force = false, clientId = state.activeClientId } = {}) {
  if (viewNeedsAllVisibleSessions(view)) {
    await ensureAllVisibleSessionsLoaded({ force });
    return;
  }
  if (view === "graphs") {
    await ensureGraphSessionsLoaded(clientId, { force });
    return;
  }
  if (view === "report") {
    await ensureReportSessionsLoaded(clientId, { force });
    return;
  }
  if (view === "session") {
    await ensureRecentClientSessionsLoaded(clientId, { force });
    return;
  }
  if (view === "soap") {
    await ensureSoapSessionsLoaded(clientId, { force });
    return;
  }
  if (viewNeedsClientSessions(view)) {
    await ensureClientSessionsLoaded(clientId, { force });
    if (view === "parent") renderParentPhaseControls();
  }
}

function targetReviewCacheEntry(clientId = state.activeClientId) {
  return state.targetReviewCache?.[clientId] || null;
}

function targetReviewCacheKey(programId, targetId) {
  return `${programId}\u0000${targetId}`;
}

function invalidateTargetReviews(clientId) {
  const cached = targetReviewCacheEntry(clientId);
  if (!clientId || !cached) return;
  state.targetReviewCache = {
    ...state.targetReviewCache,
    [clientId]: { ...cached, status: "stale" }
  };
}

async function ensureTargetReviewsLoaded(clientId = state.activeClientId, { force = false } = {}) {
  if (!clientId) return;
  const cached = targetReviewCacheEntry(clientId);
  if (!force && cached?.status === "ready") return;
  const requestId = ++state.targetReviewRequestId;
  state.targetReviewCache = {
    ...state.targetReviewCache,
    [clientId]: {
      ...cached,
      status: "loading",
      requestId,
      error: ""
    }
  };
  if (currentView() === "plan" && state.activeClientId === clientId) renderPlanReview();
  try {
    const snapshot = await getClientTargetReviews(clientId);
    if (targetReviewCacheEntry(clientId)?.requestId !== requestId) return;
    if (snapshot.clientId !== clientId) throw new Error("Target review response did not match the selected client.");
    const reviewsByKey = Object.fromEntries((snapshot.targets || []).map((review) => (
      [targetReviewCacheKey(review.programId, review.targetId), review]
    )));
    state.targetReviewCache = {
      ...state.targetReviewCache,
      [clientId]: {
        status: "ready",
        requestId,
        error: "",
        snapshot: { ...snapshot, reviewsByKey }
      }
    };
  } catch (error) {
    if (targetReviewCacheEntry(clientId)?.requestId !== requestId) return;
    state.targetReviewCache = {
      ...state.targetReviewCache,
      [clientId]: {
        ...cached,
        status: "error",
        requestId,
        error: error.message || "Target review classifications could not be loaded."
      }
    };
  }
  if (currentView() === "plan" && state.activeClientId === clientId) renderPlanReview();
}

async function refreshHistoricalImportBatches(showMessage = false) {
  const clientId = currentClient()?.id;
  if (!clientId || !historicalImportBatches) return;
  try {
    const payload = await getHistoricalImportBatches({ clientId });
    state.historicalImportBatches = payload.historicalImportBatches || [];
    renderHistoricalImportSummary();
    renderHistoricalImportBatches();
    if (showMessage) historicalImportMessage.textContent = "Historical import batches refreshed.";
  } catch (error) {
    historicalImportMessage.textContent = error.message || "We couldn't load historical import batches.";
  }
}

async function refreshHistoricalImportDuplicateMetadata() {
  const clientId = currentClient()?.id;
  if (!clientId) {
    state.historicalImportDuplicateSessions = [];
    return;
  }
  try {
    const payload = await getHistoricalImportDuplicateMetadata(clientId);
    state.historicalImportDuplicateSessions = payload.sessions || [];
  } catch (error) {
    state.historicalImportDuplicateSessions = [];
    if (historicalImportMessage) {
      historicalImportMessage.textContent = error.message || "We couldn't load the import duplicate index.";
    }
  }
}

function bindEvents() {
  loginForm.addEventListener("submit", handleLogin);
  verificationEmailForm?.addEventListener("submit", handleSetupVerificationEmail);
  mfaVerifyForm?.addEventListener("submit", handleVerifyMfa);
  resendSignInCodeButton?.addEventListener("click", handleResendSignInCode);
  mfaCancelButtons.forEach((button) => button.addEventListener("click", handleCancelAuthFlow));
  logoutButton.addEventListener("click", handleLogout);
  newUserForm.addEventListener("submit", handleCreateUser);
  newUserForm.elements.role?.addEventListener("change", syncUserRoleControls);
  userList.addEventListener("click", handleUserListClick);
  userList.addEventListener("change", handleUserListChange);
  refreshUsersButton.addEventListener("click", refreshUsers);
  rbtFidelityHistorySelect?.addEventListener("change", () => {
    state.selectedRbtFidelityHistoryUserId = rbtFidelityHistorySelect.value;
    void refreshRbtFidelityHistory();
  });
  document.querySelectorAll("[data-view-button]").forEach((button) => {
    button.addEventListener("click", (event) => handleViewTabClick(event, button.dataset.viewButton));
  });
  document.querySelectorAll("[data-navigation-category]").forEach((button) => {
    button.addEventListener("click", () => syncWorkspaceNavigationGroups(button.dataset.navigationCategory));
  });
  document.querySelector("#add-program").addEventListener("click", () => { addFirstAvailableTargetRow(); saveSessionDraft({immediate:true,forceStart:true}); });
  document.querySelector("#add-maintenance-target").addEventListener("click", () => { addFirstAvailableTargetRow("maintenance"); saveSessionDraft({immediate:true,forceStart:true}); });
  document.querySelector("#add-behavior").addEventListener("click", () => { addFirstAvailableBehaviorRow(); saveSessionDraft({immediate:true,forceStart:true}); });
  document.querySelector("#add-parent-goal").addEventListener("click", () => {
    state.activeParentGoalTab = "active";
    addParentGoalRow();
  });
  workspaceClientSelect.addEventListener("change", () => switchActiveClientWithDraft(workspaceClientSelect.value));
  managementClientSelect.addEventListener("change", () => switchActiveClientWithDraft(managementClientSelect.value));
  clientSelect.addEventListener("change", () => switchActiveClientWithDraft(clientSelect.value));
  historicalImportClientSelect?.addEventListener("change", () => setActiveClient(historicalImportClientSelect.value));
  historicalImportDataTypeSelect?.addEventListener("change", handleHistoricalImportTypeChange);
  historicalImportMeasurementTypeSelect?.addEventListener("change", () => {
    state.historicalImportPreview = null;
    historicalImportMessage.textContent = "";
    renderHistoricalImport();
  });
  historicalImportReferenceSelect?.addEventListener("change", () => {
    state.historicalImportPreview = null;
    renderHistoricalImport();
  });
  historicalImportDuplicateStrategySelect?.addEventListener("change", () => {
    state.historicalImportPreview = null;
    renderHistoricalImport();
  });
  historicalImportAddRowButton?.addEventListener("click", handleAddHistoricalImportRow);
  historicalImportPreviewButton?.addEventListener("click", handlePreviewHistoricalImport);
  historicalImportTemplateButton?.addEventListener("click", handleDownloadHistoricalImportTemplate);
  historicalImportCsvInput?.addEventListener("change", handleHistoricalImportCsvSelected);
  historicalImportRows?.addEventListener("input", handleHistoricalImportRowInput);
  historicalImportRows?.addEventListener("change", handleHistoricalImportRowInput);
  historicalImportRows?.addEventListener("click", handleHistoricalImportRowClick);
  historicalImportBatches?.addEventListener("click", handleHistoricalImportBatchClick);
  form.addEventListener("input", (event) => {
    const row = event.target.closest(".program-row");
    if (row) updateProgramIndependence(row);
    const clinicalRow = event.target.closest(".program-row, .behavior-row");
    saveSessionDraft({ immediate:Boolean(clinicalRow),forceStart:Boolean(clinicalRow) });
  });
  form.addEventListener("change", (event) => {
    if (event.target.matches('[data-field="programId"]')) {
      const row = event.target.closest(".program-row");
      syncTargetOptions(row);
      syncSkillCollectionMode(row);
      row.dataset.lastTargetId = row.querySelector('[data-field="targetId"]').value || "";
      renderDomainTabs();
      refreshTargetAvailability();
    }
    if (event.target.matches('[data-field="targetId"]')) {
      const row = event.target.closest(".program-row");
      if (selectedTargetIds(programList, row).has(event.target.value)) {
        event.target.value = row.dataset.lastTargetId || "";
        syncTargetOptions(row, event.target.value);
        formMessage.textContent = "This target is already in the session.";
      } else {
        row.dataset.lastTargetId = event.target.value || "";
      }
      syncSkillCollectionMode(row);
      refreshTargetAvailability();
    }
    if (event.target.matches('[data-field="behaviorId"]')) {
      const row = event.target.closest(".behavior-row");
      if (selectedBehaviorIds(behaviorList, row).has(event.target.value)) {
        event.target.value = row.dataset.lastBehaviorId || "";
        syncBehaviorOptions(row, event.target.value);
        formMessage.textContent = "This target is already in the session.";
      } else {
        row.dataset.lastBehaviorId = event.target.value || "";
      }
      refreshBehaviorAvailability();
    }
    saveSessionDraft({ immediate:event.target.matches('[data-field="promptLevel"], [data-field="phase"], [data-field="targetId"], [data-field="behaviorId"]') });
  });
  form.addEventListener("submit", handleSubmit);
  resumeSessionDraftButton?.addEventListener("click", resumeDurableSessionDraft);
  discardSessionDraftButton?.addEventListener("click", discardDurableSessionDraft);
  checkSessionDraftButton?.addEventListener("click", refreshDurableSessionDraftOffer);
  clientProfileForm.addEventListener("submit", handleClientProfileSubmit);
  document.getElementById("new-authorization").addEventListener("click", openNewAuthorization);
  document.getElementById("archive-authorization").addEventListener("click", archiveAuthorization);
  clientProfileForm.addEventListener("input", event => {
    const code = event.target.dataset.authorizationUnits;
    if (code) displayApprovedHours(code);
  });
  addServiceLocationButton?.addEventListener("click", () => openServiceLocationEditor());
  cancelServiceLocationButton?.addEventListener("click", closeServiceLocationEditor);
  saveServiceLocationButton?.addEventListener("click", handleSaveServiceLocation);
  serviceLocationList?.addEventListener("click", handleServiceLocationAction);
  deleteClientButton.addEventListener("click", handleDeleteClient);
  clientDocumentForm.addEventListener("submit", handleClientDocumentSubmit);
  clientDocumentList.addEventListener("click", handleClientDocumentClick);
  clientAssignmentForm?.addEventListener("submit", handleClientAssignmentSubmit);
  clientAssignmentList?.addEventListener("click", handleClientAssignmentClick);
  exportClientPackageButton.addEventListener("click", handleExportClientPackage);
  downloadPracticeBackupButton.addEventListener("click", handleDownloadPracticeBackup);
  restorePracticeBackupButton.addEventListener("click", handleRestorePracticeBackup);
  newClientForm.addEventListener("submit", handleNewClientSubmit);
  toggleNewClientButton?.addEventListener("click", toggleNewClientForm);
  cancelNewClientButton?.addEventListener("click", closeNewClientForm);
  intakeClientSelect.addEventListener("change", () => setActiveClient(intakeClientSelect.value));
  intakeVbMappLevelSelect.addEventListener("change", updateVbMappVisibility);
  intakeVbMappLevelSelect.addEventListener("input", updateVbMappVisibility);
  intakeForm.addEventListener("input", saveIntakeDraft);
  intakeForm.addEventListener("submit", handleIntakeSubmit);
  workflowBoard?.addEventListener("change", handleWorkflowBoardChange);
  workflowBoard?.addEventListener("focusout", handleWorkflowBoardBlur);
  parentPhasePanel.addEventListener("toggle", renderParentPhaseControls);
  parentPhasePanel.querySelector("[data-parent-phase-goal]").addEventListener("change", renderParentPhaseControls);
  parentPhasePanel.addEventListener("click", handleParentPhaseDecision);
  parentTrainingForm.addEventListener("input", (event) => {
    const row = event.target.closest(".parent-goal-row");
    if (row) updateParentGoalScore(row);
  });
  historicalImportForm?.addEventListener("submit", handleCommitHistoricalImport);
  parentTrainingForm.addEventListener("submit", handleParentTrainingSubmit);
  bcbaSessionForm.elements.rbtPresent.addEventListener("change", toggleRbtFeedbackSection);
  rbtFeedbackSection.addEventListener("change", handleRbtFidelityChange);
  rbtFeedbackSection.addEventListener("focusout", handleRbtPerformanceAreaEdit);
  rbtFeedbackSection.addEventListener("click", handleRbtPerformanceAreaClick);
  addRbtPerformanceAreaButton.addEventListener("click", handleAddRbtPerformanceArea);
  addProgramForm.addEventListener("submit", handleAddProgram);
  addDomainButton.addEventListener("click", handleAddDomain);
  deleteDomainButton.addEventListener("click", handleDeleteDomain);
  skillCharts.addEventListener("click", handleGraphDataDeleteClick);
  skillCharts.addEventListener("click", handleGraphPhaseLineClick);
  skillCharts.addEventListener("submit", handleGraphPhaseLineSubmit);
  skillCharts.addEventListener("change", handleGraphAnalysisControlChange);
  skillCharts.addEventListener("toggle", handleGraphDataManagerToggle, true);
  behaviorCharts.addEventListener("click", handleGraphDataDeleteClick);
  behaviorCharts.addEventListener("click", handleGraphPhaseLineClick);
  behaviorCharts.addEventListener("submit", handleGraphPhaseLineSubmit);
  behaviorChartPanel?.addEventListener("click", handleGraphPhaseLineClick);
  behaviorChartPanel?.addEventListener("submit", handleGraphPhaseLineSubmit);
  behaviorChartPanel?.addEventListener("change", handleGraphAnalysisControlChange);
  behaviorCharts.addEventListener("change", handleGraphAnalysisControlChange);
  behaviorCharts.addEventListener("toggle", handleGraphDataManagerToggle, true);
  behaviorCharts.addEventListener("click", handleGraphAnalysisClick);
  skillCharts.addEventListener("click", handleGraphAnalysisClick);
  parentTrainingCharts.addEventListener("click", handleGraphDataDeleteClick);
  parentTrainingCharts.addEventListener("click", handleGraphPhaseLineClick);
  parentTrainingCharts.addEventListener("submit", handleGraphPhaseLineSubmit);
  parentTrainingCharts.addEventListener("change", handleGraphAnalysisControlChange);
  parentTrainingCharts.addEventListener("toggle", handleGraphDataManagerToggle, true);
  parentTrainingCharts.addEventListener("click", handleGraphAnalysisClick);
  programGraphModal?.addEventListener("change", handleGraphAnalysisControlChange);
  programGraphModal?.addEventListener("click", handleGraphAnalysisClick);
  reportPreview?.addEventListener("click", handleGraphPhaseLineClick);
  reportPreview?.addEventListener("submit", handleGraphPhaseLineSubmit);
  reportPreview?.addEventListener("toggle", handleReportPreviewToggle, true);
  document.querySelector("#report-graph-picker").addEventListener("toggle", event => {
    if (!event.target.open) return;
    const sessions = filteredReportSessions().slice().reverse();
    const context = reportClinicalContext();
    for (const spec of reportChartSpecs()) {
      renderReportChartSection(reportPreview.querySelector(spec.selector), sessions, spec.kind, context);
    }
  });
  reportForm.addEventListener("submit", handleGenerateFunderReport);
  reportForm.addEventListener("input", handleReportDraftInput);
  reportForm.addEventListener("change", handleReportFormChange);
  reportForm.addEventListener("click", handleReportFormClick);
  reportSectionNav?.addEventListener("click", handleReportSectionNavClick);
  addFadeRowButton.addEventListener("click", () => {
    addFadePlanRow();
    markReportDraftDirty();
  });
  addServiceHourRowButton.addEventListener("click", () => {
    addServiceHourRow();
    markReportDraftDirty();
  });
  printFunderReportButton.addEventListener("click", handlePrintFunderReport);
  downloadFunderTextButton.addEventListener("click", () => handleDownloadFunderReport("txt"));
  downloadFunderHtmlButton.addEventListener("click", () => handleDownloadFunderReport("html"));
  saveFunderReportButton?.addEventListener("click", () => handleSaveFunderReportDraft());
  document.querySelector("#refresh-report-clinical")?.addEventListener("click", handleRefreshReportClinicalSnapshot);
  resumeFunderReportButton?.addEventListener("click", resumeSavedFunderReportDraft);
  generate97151Button.addEventListener("click", handleGenerate97151Note);
  const saveAssessment = event => handleSave97151Note(event).catch(error => {
    note97151Status.textContent = planNote97151Status.textContent = error.message;
  });
  note97151Editor.addEventListener("blur", saveAssessment);
  generatePlan97151Button.addEventListener("click", handleGenerate97151Note);
  planNote97151Editor.addEventListener("blur", saveAssessment);
  generate97155Button.addEventListener("click", async () => {
    if (planNoteEdits.has(state.activeClientId)) {
      note97155Status.textContent = "Finish saving your edits before generating a note.";
      return;
    }
    generate97155Button.disabled = true;
    try { await handleGenerate97155Note(); render97155Note(); }
    catch (error) { note97155Status.textContent = error.message; }
    finally { generate97155Button.disabled = false; }
  });
  note97155Editor.addEventListener("input", () => {
    const id = state.activeClientId;
    const edit = planNoteEdits.get(id) || { record: latestNoteHistoryEntry("97155") || { id: cryptoId() } };
    edit.text = note97155Editor.value;
    planNoteEdits.set(id, edit);
    note97155Status.textContent = "Unsaved changes.";
  });
  note97155Editor.addEventListener("blur", handleSave97155Note);
  planReview.addEventListener("change", handlePlanStatusChange);
  planReview.addEventListener("click", handlePlanClick);
  programGraphModal?.addEventListener("click", handleProgramGraphModalClick);
  programGraphModal?.addEventListener("click", handleGraphPhaseLineClick);
  programGraphModal?.addEventListener("submit", handleGraphPhaseLineSubmit);
  saveSoapDraftButton?.addEventListener("click", () => runSoapAction(handleSaveSoapDraft));
  finalizeButton.addEventListener("click", () => runSoapAction(handleFinalize));
  amendSoapNoteButton?.addEventListener("click", () => runSoapAction(handleAmendSoapNote));
  printSoapNoteButton.addEventListener("click", handlePrintSoapNote);
  downloadSoapTextButton.addEventListener("click", () => handleDownloadSoapNote("txt"));
  downloadSoapHtmlButton.addEventListener("click", () => handleDownloadSoapNote("html"));
  [
    soapSubjective,
    soapObjective,
    soapAssessment,
    soapPlan,
    soapEditor
  ].forEach((field) => {
    field?.addEventListener("input", handleSoapTextInput);
  });
  for (const field of soapFields) field.addEventListener("input", rememberSoapEdit);
  [auditClientFilter, auditUserFilter, auditActionFilter, auditStartFilter, auditEndFilter].forEach((field) => {
    field.addEventListener("input", renderAuditLog);
  });
  refreshAuditLogButton.addEventListener("click", refreshAuditLog);
  exportAuditCsvButton.addEventListener("click", () => exportAuditLog("csv"));
  exportAuditJsonButton.addEventListener("click", () => exportAuditLog("json"));
  [billingClientFilter, billingProviderFilter, billingCodeFilter, billingStartFilter, billingEndFilter, billingReadyFilter].forEach((field) => {
    field.addEventListener("input", renderBillingExport);
  });
  refreshBillingExportButton.addEventListener("click", renderBillingExport);
  exportBillingCsvButton.addEventListener("click", exportBillingCsv);
  schedulePreviousWeekButton?.addEventListener("click", () => changeScheduleWeek(-7));
  scheduleTodayButton?.addEventListener("click", showCurrentScheduleWeek);
  scheduleNextWeekButton?.addEventListener("click", () => changeScheduleWeek(7));
  scheduleClientFilter?.addEventListener("change", handleScheduleFilterChange);
  scheduleServiceFilter?.addEventListener("change", handleScheduleFilterChange);
  scheduleWeekGrid?.addEventListener("click", handleScheduleAppointmentSelection);
  scheduleAddAppointmentButton?.addEventListener("click", openAppointmentForm);
  staffingClientSelect?.addEventListener("change", handleStaffingClientChange);
  staffingMatchForm?.addEventListener("input", handleStaffingCriteriaChange);
  staffingMatchForm?.addEventListener("submit", handleFindStaffingProviders);
  staffingResults?.addEventListener("click", handleStaffingResultClick);
  staffingConfirmationSubmit?.addEventListener("click", handleConfirmStaffingAssignment);
  staffingConfirmationCloseButtons.forEach((button) => button.addEventListener("click", closeStaffingConfirmation));
  staffingScheduleSubmit?.addEventListener("click", handleConfirmStaffingSchedule);
  staffingScheduleCloseButtons.forEach((button) => button.addEventListener("click", closeStaffingSchedule));
  staffingRecurringForm?.addEventListener("submit", handleStaffingRecurringSubmit);
  staffingRecurringForm?.addEventListener("input", handleStaffingRecurringInput);
  staffingRecurringContent?.addEventListener("click", handleStaffingRecurringContentClick);
  staffingRecurringBack?.addEventListener("click", returnToStaffingRecurringEditor);
  staffingRecurringCloseButtons.forEach((button) => button.addEventListener("click", closeStaffingRecurring));
  providerAvailabilityProvider?.addEventListener("change", handleProviderAvailabilityProviderChange);
  providerAvailabilityForm?.addEventListener("submit", handleSaveProviderAvailability);
  providerAvailabilityForm?.addEventListener("input", syncProviderAvailabilityDraftFromForm);
  providerAvailabilityWeek?.addEventListener("click", handleProviderAvailabilityWeekClick);
  providerAvailabilityDeactivateButton?.addEventListener("click", handleDeactivateProviderAvailability);
  providerZoneProvider?.addEventListener("change", handleProviderZoneProviderChange);
  providerZonePrimary?.addEventListener("change", handleProviderZonePrimaryChange);
  providerZoneForm?.addEventListener("submit", handleSaveProviderZones);
  providerZoneDeactivateButton?.addEventListener("click", handleDeactivateProviderZones);
  capacityWindowSelect?.addEventListener("change", handleCapacityWindowChange);
  capacityRoleSelect?.addEventListener("change", handleCapacityRoleChange);
  appointmentForm?.elements?.clientId?.addEventListener("change", renderAppointmentServiceLocations);
  appointmentForm?.elements?.serviceCode?.addEventListener("change", renderAppointmentProviderOptions);
  appointmentForm?.elements?.serviceLocationIndex?.addEventListener("change", syncAppointmentSettingFromLocation);
  appointmentForm?.elements?.repeat?.addEventListener("change", applyAppointmentRecurrenceMode);
  appointmentAddRecurrenceDayButton?.addEventListener("click", addAppointmentRecurrenceRow);
  appointmentRecurrenceRows?.addEventListener("click", handleAppointmentRecurrenceRowClick);
  appointmentRecurrenceRows?.addEventListener("change", updateAppointmentRecurrenceControls);
  appointmentForm?.addEventListener("submit", handleCreateAppointment);
  appointmentCloseButtons.forEach((button) => button.addEventListener("click", closeAppointmentForm));
  appointmentDetailsContent?.addEventListener("click", handleAppointmentDetailsAction);
  appointmentDetailsContent?.addEventListener("change", handleAppointmentEditChange);
  appointmentDetailsContent?.addEventListener("submit", handleUpdateAppointment);
  appointmentDetailsContent?.addEventListener("submit", handleCancelAppointment);
  appointmentDetailsContent?.addEventListener("submit", handleConfirmAppointment);
  appointmentDetailsCloseButtons.forEach((button) => button.addEventListener("click", requestCloseAppointmentDetails));
  resetAppointmentRecurrenceForm();
  scheduleSubviewButtons.forEach((button) => {
    button.addEventListener("click", () => {
      void switchScheduleSubview(button.dataset.scheduleSubviewButton);
    });
  });
  runHealthCheckButton.addEventListener("click", runDataHealthCheck);
  exportHealthCsvButton.addEventListener("click", () => exportHealthReport("csv"));
  exportHealthJsonButton.addEventListener("click", () => exportHealthReport("json"));
  healthReportTable?.addEventListener("click", handleDataHealthClick);
  window.addEventListener("resize", scheduleGraphResizeRender);
  window.addEventListener("beforeprint", () => {
    if (currentView() === "report") {
      void prepareFunderReportForExport();
    }
  });
  window.addEventListener("aba-auth-error", (event) => handleAuthFailureEvent(event.detail));
  window.addEventListener("keydown", handleAppointmentDetailsKeydown);
  window.addEventListener("keydown", handleStaffingConfirmationKeydown);
  window.addEventListener("keydown", handleStaffingScheduleKeydown);
  window.addEventListener("keydown", handleStaffingRecurringKeydown);
  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) {
      if (!state.currentUser && !state.authChallenge) showLogin();
      return;
    }
    if (state.currentUser) {
      restoreSession();
      return;
    }
    if (!state.authChallenge) showLogin();
  });
  ["click", "keydown", "mousemove", "touchstart", "scroll"].forEach((eventName) => {
    window.addEventListener(eventName, resetInactivityTimer, { passive: true });
  });
}

function scheduleGraphResizeRender() {
  if (currentView() !== "graphs") return;
  if (state.graphResizeFrameId) return;
  state.graphResizeFrameId = window.requestAnimationFrame(() => {
    state.graphResizeFrameId = 0;
    renderCharts();
  });
}

async function handleLogin(event) {
  event.preventDefault();
  loginMessage.textContent = "";
  const values = new FormData(loginForm);
  try {
    const payload = await login(values.get("username"), values.get("password"));
    loginForm.reset();
    if (payload.user && !payload.verificationRequired && !payload.mfaRequired) {
      state.currentUser = payload.user;
      state.authChallenge = null;
      await startAuthenticatedApp();
      return;
    }
    state.authChallenge = payload;
    showAuthStep("mfa-verify", payload);
  } catch (error) {
    loginMessage.textContent = error.message;
  }
}

async function handleLogout() {
  await flushDurableSessionDraft().catch(() => {});
  await logout().catch(() => {});
  resetSensitiveState();
  showLogin();
}

async function handleVerifyMfa(event) {
  event.preventDefault();
  if (!mfaVerifyForm) return;
  mfaMessage.textContent = "";
  const values = new FormData(mfaVerifyForm);
  try {
    const payload = await verifySignInCode(values.get("code"));
    state.currentUser = payload.user;
    state.authChallenge = null;
    mfaVerifyForm.reset();
    await startAuthenticatedApp();
  } catch (error) {
    mfaMessage.textContent = error.message;
  }
}

async function handleResendSignInCode() {
  if (!state.authChallenge) return;
  mfaMessage.textContent = "";
  try {
    const payload = await resendSignInCode();
    state.authChallenge = payload;
    showAuthStep("mfa-verify", payload);
  } catch (error) {
    mfaMessage.textContent = error.message;
  }
}

async function handleSetupVerificationEmail(event) {
  event.preventDefault();
  if (!verificationEmailForm) return;
  verificationEmailMessage.textContent = "";
  const values = new FormData(verificationEmailForm);
  try {
    const payload = await setupVerificationEmail(values.get("email"));
    state.authChallenge = payload;
    showAuthStep("mfa-verify", payload);
  } catch (error) {
    verificationEmailMessage.textContent = error.message;
  }
}

async function handleCancelAuthFlow() {
  await logout().catch(() => {});
  resetSensitiveState();
  showLogin();
}

function handleHistoricalImportTypeChange() {
  historicalImportMessage.textContent = "";
  populateHistoricalImportMeasurementSelect(true);
  populateHistoricalImportReferenceSelect();
  state.historicalImportRows = [blankHistoricalImportRow(currentHistoricalImportDataType())];
  state.historicalImportPreview = null;
  renderHistoricalImport();
}

function handleAddHistoricalImportRow() {
  state.historicalImportRows.push(blankHistoricalImportRow(currentHistoricalImportDataType()));
  state.historicalImportPreview = null;
  renderHistoricalImport();
}

function handleHistoricalImportRowInput(event) {
  const rowNode = event.target.closest("[data-historical-row]");
  if (!rowNode) return;
  const row = state.historicalImportRows.find((item) => item.id === rowNode.dataset.historicalRow);
  if (!row) return;
  row[event.target.dataset.importField] = event.target.value;
  if (!state.historicalImportPreview) return;
  state.historicalImportPreview = null;
  historicalImportMessage.textContent = "";
  renderHistoricalImportSummary();
  renderHistoricalImportPreview();
}

function handleHistoricalImportRowClick(event) {
  const removeButton = event.target.closest("[data-import-remove]");
  if (!removeButton) return;
  state.historicalImportRows = state.historicalImportRows.filter((row) => row.id !== removeButton.dataset.importRemove);
  if (!state.historicalImportRows.length) {
    state.historicalImportRows = [blankHistoricalImportRow(currentHistoricalImportDataType())];
  }
  state.historicalImportPreview = null;
  renderHistoricalImport();
}

async function handleHistoricalImportCsvSelected(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  historicalImportMessage.textContent = "";
  try {
    const dataType = currentHistoricalImportDataType();
    const parsedRows = parseHistoricalImportCsv(await file.text(), dataType);
    if (dataType !== currentHistoricalImportDataType()) return;
    if (!parsedRows.length) {
      historicalImportMessage.textContent = "That CSV file did not include any import rows.";
      return;
    }
    if (dataType === "behavior") {
      const inferred = normalizeHistoricalMeasurementType(parsedRows[0].inferredMeasurementHeader, dataType);
      if (inferred) historicalImportMeasurementTypeSelect.value = inferred;
    }
    state.historicalImportRows = parsedRows.map((row) => ({
      inferredMeasurementHeader: row.inferredMeasurementHeader,
      id: crypto.randomUUID(),
      rowNumber: row.__rowNumber,
      date: row.date || "",
      value: row.value ?? "",
      denominator: row.denominator || "",
      phase: currentHistoricalImportDataType() === "behavior" ? normalizeBehaviorPhase(row.phase) || "" : row.phase || "",
      setting: row.setting || currentClient()?.defaultSetting || "",
      notes: row.notes || ""
    }));
    if (!state.historicalImportRows.length) {
      state.historicalImportRows = [blankHistoricalImportRow(currentHistoricalImportDataType())];
    }
    state.historicalImportPreview = null;
    renderHistoricalImport();
    historicalImportMessage.textContent = `Loaded ${parsedRows.length} row${parsedRows.length === 1 ? "" : "s"} from ${file.name}. Preview before importing.`;
  } catch (error) {
    historicalImportMessage.textContent = error.message || "Could not read that CSV file.";
  } finally {
    historicalImportCsvInput.value = "";
  }
}

function handleDownloadHistoricalImportTemplate() {
  const csv = buildHistoricalImportCsvTemplate(currentHistoricalImportDataType(), currentHistoricalImportMeasurementType());
  downloadFile(`historical-import-template-${currentHistoricalImportDataType()}.csv`, csv, "text/csv");
}

async function handlePreviewHistoricalImport() {
  await refreshHistoricalImportDuplicateMetadata();
  const preview = validateHistoricalImportRows({
    client: currentClient(),
    sessions: state.historicalImportDuplicateSessions,
    dataType: currentHistoricalImportDataType(),
    measurementType: currentHistoricalImportMeasurementType(),
    selectedReference: currentHistoricalImportReference(),
    rows: historicalImportRowsToPayload(),
    duplicateStrategy: historicalImportDuplicateStrategySelect.value,
    today: new Date()
  });
  state.historicalImportPreview = preview;
  renderHistoricalImport();
  historicalImportMessage.textContent = preview.summary.errorRows
    ? "Review the blocked rows below before importing."
    : `Preview ready. ${preview.summary.importableRows} row${preview.summary.importableRows === 1 ? "" : "s"} can be imported.`;
}

async function handleCommitHistoricalImport(event) {
  event.preventDefault();
  await refreshHistoricalImportDuplicateMetadata();
  const preview = validateHistoricalImportRows({
    client: currentClient(),
    sessions: state.historicalImportDuplicateSessions,
    dataType: currentHistoricalImportDataType(),
    measurementType: currentHistoricalImportMeasurementType(),
    selectedReference: currentHistoricalImportReference(),
    rows: historicalImportRowsToPayload(),
    duplicateStrategy: historicalImportDuplicateStrategySelect.value,
    today: new Date()
  });
  state.historicalImportPreview = preview;
  renderHistoricalImport();
  if (preview.summary.measurementConflict) {
    historicalImportMessage.textContent = "Resolve measurement conflicts below before importing.";
    return;
  }
  if (preview.summary.importableRows === 0) {
    historicalImportMessage.textContent = preview.summary.errorRows
      ? "No valid rows are ready to import yet."
      : "Nothing is ready to import yet.";
    return;
  }
  if (historicalImportDuplicateStrategySelect.value === "cancel" && preview.rows.some((row) => row.existingDuplicate)) {
    historicalImportMessage.textContent = "Duplicates were found. Choose Skip duplicates or Replace duplicates, or cancel the import.";
    return;
  }
  try {
    const payload = await importHistoricalData({
      clientId: currentClient()?.id,
      dataType: currentHistoricalImportDataType(),
      measurementType: currentHistoricalImportMeasurementType(),
      selectedReference: currentHistoricalImportReference(),
      duplicateStrategy: historicalImportDuplicateStrategySelect.value,
      rows: historicalImportRowsToPayload()
    });
    await refreshDataAndCurrentViewSessions();
    await refreshHistoricalImportBatches(false);
    await refreshHistoricalImportDuplicateMetadata();
    state.historicalImportRows = [blankHistoricalImportRow(currentHistoricalImportDataType())];
    state.historicalImportPreview = null;
    render();
    historicalImportMessage.textContent = `Historical import saved. Imported ${payload.results?.created || 0}, replaced ${payload.results?.updated || 0}, skipped ${payload.results?.skipped || 0}, errors ${payload.results?.invalid || 0}.`;
  } catch (error) {
    state.historicalImportPreview = error.details?.preview || state.historicalImportPreview;
    renderHistoricalImport();
    historicalImportMessage.textContent = error.message;
  }
}

async function handleHistoricalImportBatchClick(event) {
  const rollbackButton = event.target.closest("[data-import-rollback]");
  if (!rollbackButton) return;
  if (!window.confirm("Rollback this historical import batch? This will remove created rows and restore any updated imported values.")) {
    return;
  }
  try {
    await rollbackHistoricalImport(rollbackButton.dataset.importRollback);
    await refreshDataAndCurrentViewSessions();
    await refreshHistoricalImportBatches(false);
    await refreshHistoricalImportDuplicateMetadata();
    state.historicalImportPreview = null;
    render();
    historicalImportMessage.textContent = "Historical import batch rolled back.";
  } catch (error) {
    historicalImportMessage.textContent = error.message;
  }
}

function showAuthStep(step, details = {}) {
  state.authFlow = step;
  loginScreen.classList.remove("hidden");
  appRoot.classList.add("hidden");
  loginPanel?.classList.toggle("hidden", step !== "password");
  mfaVerifyPanel?.classList.toggle("hidden", step !== "mfa-verify");
  loginMessage.textContent = step === "password" ? "" : loginMessage.textContent;
  if (step === "mfa-verify") {
    const requiresEmailSetup = Boolean(details.setupRequired);
    verificationEmailForm?.classList.toggle("hidden", !requiresEmailSetup);
    mfaVerifyForm?.classList.toggle("hidden", requiresEmailSetup);
    resendSignInCodeButton?.classList.toggle("hidden", requiresEmailSetup);
    if (requiresEmailSetup) {
      verificationEmailMessage.textContent = details.message || "Enter the email address you want to use for sign-in verification.";
      verificationEmailForm?.reset();
      const emailInput = verificationEmailForm?.elements?.email;
      if (emailInput && details.user?.email) emailInput.value = details.user.email;
    } else {
      verificationEmailMessage.textContent = "";
      mfaMessage.textContent = details.message || "Enter the 6-digit verification code we emailed to you.";
      mfaVerifyForm?.reset();
    }
  }
}

function resetSensitiveState() {
  clearInactivityTimer();
  state.currentUser = null;
  state.clients = [];
  state.serviceZones = [];
  state.programs = [];
  state.behaviors = [];
  state.sessions = [];
  state.scheduleSessions = [];
  state.scheduleAppointments = [];
  state.appointmentClients = [];
  state.appointmentProviders = [];
  state.appointmentServiceLocations = [];
  state.appointmentOptionsLoaded = false;
  state.appointmentOptionsLoading = false;
  state.appointmentSubmitting = false;
  state.recurringSeriesRequestId = "";
  state.recurringSeriesRequestSignature = "";
  state.editingServiceLocationId = "";
  state.serviceLocationSaving = false;
  state.selectedAppointmentId = "";
  state.selectedAppointmentDetails = null;
  state.appointmentDetailsLoading = false;
  state.appointmentDetailsError = "";
  state.appointmentDetailsRequestId += 1;
  state.appointmentEditing = false;
  state.appointmentEditSubmitting = false;
  state.appointmentEditConflict = false;
  state.appointmentEditOptionsLoading = false;
  state.appointmentEditError = "";
  state.appointmentEditInitialValues = "";
  resetAppointmentCancellationState();
  resetAppointmentConfirmationState();
  state.appointmentDetailsNotice = "";
  state.preserveAppointmentDetailsOnScheduleRefresh = false;
  state.scheduleSuccessMessage = "";
  state.scheduleWeekStart = "";
  state.scheduleLoadedStartDate = "";
  state.scheduleLoadedEndDate = "";
  state.scheduleLoading = false;
  state.scheduleLoadError = "";
  state.scheduleRequestId += 1;
  state.staffingMatchResult = null;
  state.staffingMatching = false;
  state.staffingMatchError = "";
  state.staffingAssignmentCandidateId = "";
  state.staffingAssignmentSubmitting = false;
  state.staffingAssignmentError = "";
  state.staffingScheduleCandidateId = "";
  state.staffingScheduleSubmitting = false;
  state.staffingRecurringCandidateId = "";
  state.staffingRecurringDraft = null;
  state.staffingRecurringStage = "edit";
  state.staffingRecurringSubmitting = false;
  state.staffingRecurringError = "";
  state.staffingRecurringRequestId = "";
  state.staffingRecurringRequestSignature = "";
  staffingConfirmationModal?.classList.add("hidden");
  staffingConfirmationModal?.setAttribute("aria-hidden", "true");
  staffingScheduleModal?.classList.add("hidden");
  staffingScheduleModal?.setAttribute("aria-hidden", "true");
  staffingRecurringModal?.classList.add("hidden");
  staffingRecurringModal?.setAttribute("aria-hidden", "true");
  state.providerAvailabilityProviders = [];
  state.selectedProviderAvailabilityUserId = "";
  state.providerAvailabilityProfile = null;
  state.providerAvailabilityDraft = null;
  state.providerAvailabilityLoaded = false;
  state.providerAvailabilityLoading = false;
  state.providerAvailabilitySaving = false;
  state.providerAvailabilityMessage = "";
  state.providerZoneProviders = [];
  state.providerZoneValues = [];
  state.selectedProviderZoneUserId = "";
  state.providerZoneProfile = null;
  state.providerZoneDraft = null;
  state.providerZonesLoaded = false;
  state.providerZonesLoading = false;
  state.providerZonesSaving = false;
  state.providerZoneMessage = "";
  state.schedulingCapacity = null;
  state.schedulingCapacityLoading = false;
  state.schedulingCapacityError = "";
  state.schedulingCapacityWindow = "this_week";
  state.schedulingCapacityRole = "all";
  state.schedulingCapacityRequestId += 1;
  state.clientSessionCounts = {};
  state.clientSessionSummaries = {};
  state.auditLog = [];
  state.users = [];
  state.historicalImportBatches = [];
  state.historicalImportDuplicateSessions = [];
  state.selectedSessionId = null;
  state.selectedSoapEntryKey = "";
  soapEdits.clear();
  planNoteEdits.clear();
  state.activeClientId = "";
  state.graphPhaseSaves = new Map();
  state.reportCustomPhaseLines = {};
  state.active97155SessionId = "";
  state.activeDomain = "";
  state.activeGraphDomain = "";
  state.activePlanDomain = "";
  state.activeSoapHistoryTab = "97153";
  state.loadedSessionDomainKeys = [];
  state.authChallenge = null;
  state.authFlow = "password";
  state.draftCache = { intake: {}, session: {} };
  if (state.sessionDraftDebounceId) window.clearTimeout(state.sessionDraftDebounceId);
  state.durableSessionDraft = null;
  state.resumableSessionDraft = null;
  state.sessionDraftDebounceId = null;
  state.sessionDraftSaveQueue = Promise.resolve();
  state.sessionDraftSaveToken = 0;
  state.sessionDraftConflict = false;
  state.sessionDraftChecking = true;
  state.sessionDraftDecisionBusy = false;
  updateSessionDraftControls();
  setSessionDraftSaveStatus("");
  state.historicalImportRows = [];
  state.historicalImportPreview = null;
  state.healthVisibleLimit = 100;
  state.soapHistoryVisibleLimit = 40;
  state.reportChartObserver?.disconnect?.();
  state.reportChartObserver = null;
  state.sessionRequest = null;
  state.sessionsLoadedScope = "none";
  state.sessionsLoadedClientId = "";
  state.sessionsLoadedStartDate = "";
  state.sessionsLoadedEndDate = "";
  state.sessionsLoadedOffset = 0;
  state.sessionsLoadedLimit = 0;
  state.sessionsLoadedTotal = 0;
  state.sessionsLoadedHasMore = false;
  state.sessionsLoading = false;
  state.sessionsLoadError = "";
  state.targetReviewCache = {};
  state.targetReviewRequestId += 1;
  state.lastSessionTouchAt = 0;
  currentUserLabel.textContent = "";
  clearSensitiveDom();
  appRoot.classList.add("hidden");
  try {
    window.history.replaceState({}, "", "/");
  } catch {}
}

function handleAuthFailureEvent(detail = {}) {
  if (["VERIFICATION_REQUIRED", "VERIFICATION_EMAIL_REQUIRED"].includes(detail.code)) {
    state.authChallenge = detail;
    showAuthStep("mfa-verify", detail);
    return;
  }
  resetSensitiveState();
  const message = detail.code === "SESSION_TIMEOUT"
    ? "You were signed out due to inactivity."
    : detail.code === "SESSION_EXPIRED"
      ? "Session expired. Please sign in again."
      : detail.code === "VERIFICATION_UNAVAILABLE"
        ? detail.errors?.[0] || "Verification email is not configured for this account."
      : detail.code === "AUTH_UNAVAILABLE"
        ? "Authentication is temporarily unavailable. Please try again shortly or contact support."
      : detail.errors?.[0] || "";
  showLogin(message);
}

function handleBootstrapFailure(error) {
  console.error("App bootstrap failed", { message: error?.message || String(error) });
  resetSensitiveState();
  showLogin("We couldn't load the sign-in experience. Please refresh or contact support if this continues.");
}

function clearSensitiveDom() {
  const soapHistoryList = document.querySelector("#soap-history-list");
  const graphLegends = document.querySelectorAll(".graph-legend");
  [
    soapEditor,
    soapServiceDate,
    soapSignatureDate,
    soapStartTime,
    soapEndTime,
    soapSetting,
    soapProviderSignature,
    soapProviderCredential,
    soapSubjective,
    soapObjective,
    soapAssessment,
    soapPlan,
    soapAmendmentReason,
    note97151Editor,
    planNote97151Editor,
    note97155Editor,
    rbtWrittenFeedback
  ].forEach((field) => {
    if (field) field.value = "";
  });
  [
    selectedSoapNoteTitle,
    soapStatusLabel,
    soapNoteMeta,
    currentUserLabel,
    soapClientSummary,
    planClientSummary,
    parentClientSummary,
    intakeSummary,
    graphsMessage,
    healthSummary,
    billingSummary,
    clientManagementSummary,
    reportClientSummary,
    workflowClientSummary,
    funderExportStatus
  ].forEach((node) => {
    if (node) node.textContent = "";
  });
  [
    programList,
    behaviorList,
    parentGoalList,
    targetStatusTabs,
    domainTabs,
    planDomainTabs,
    graphDomainTabs,
    planReview,
    clientDocumentList,
    auditLogTable,
    billingTable,
    healthReportTable,
    soapHistoryList,
    reportPreview,
    workflowBoard,
    skillCharts,
    behaviorCharts,
    parentTrainingCharts
  ].forEach((node) => {
    if (node) node.innerHTML = "";
  });
  graphLegends.forEach((node) => {
    node.innerHTML = "";
  });
  if (programGraphModalCanvas) {
    const ctx = programGraphModalCanvas.getContext("2d");
    ctx?.clearRect(0, 0, programGraphModalCanvas.width, programGraphModalCanvas.height);
  }
}

async function handleCreateUser(event) {
  event.preventDefault();
  newUserMessage.textContent = "";
  const values = new FormData(newUserForm);
  try {
    await createUser({
      name: values.get("name"),
      username: values.get("username"),
      email: values.get("email"),
      role: values.get("role"),
      password: values.get("password")
    });
    newUserForm.reset();
    syncAdminAgencyControls();
    newUserMessage.textContent = "User created.";
    await refreshUsers(false);
    await refreshAuditLog(false);
  } catch (error) {
    newUserMessage.textContent = error.message;
  }
}

async function handleUserListChange(event) {
  const row = event.target.closest("[data-user-row]");
  if (!row || !event.target.matches("[data-user-field]")) return;
  if (event.target.matches('[data-user-field="role"]')) {
    syncUserRowRoleControls(row);
  }
  await saveUserRow(row, false);
}

async function handleUserListClick(event) {
  const row = event.target.closest("[data-user-row]");
  if (!row) return;
  const reset = event.target.closest("[data-reset-password]");
  const save = event.target.closest("[data-save-user]");
  if (reset) {
    const password = window.prompt("Temporary password");
    if (!password) return;
    await saveUserRow(row, true, password);
  }
  if (save) await saveUserRow(row, false);
}

async function saveUserRow(row, resetPassword, password = "") {
  userManagementMessage.textContent = "";
  try {
    await updateUser(row.dataset.userRow, {
      name: row.querySelector('[data-user-field="name"]').value,
      email: row.querySelector('[data-user-field="email"]').value,
      role: row.querySelector('[data-user-field="role"]').value,
      active: row.querySelector('[data-user-field="active"]').value === "true",
      password: resetPassword ? password : ""
    });
    userManagementMessage.textContent = resetPassword ? "Password reset." : "User updated.";
    await refreshUsers(false);
    await refreshAuditLog(false);
  } catch (error) {
    userManagementMessage.textContent = error.message;
  }
}

function showLogin(message = "") {
  state.authFlow = "password";
  loginScreen.classList.remove("hidden");
  appRoot.classList.add("hidden");
  loginPanel?.classList.remove("hidden");
  mfaVerifyPanel?.classList.add("hidden");
  verificationEmailForm?.classList.add("hidden");
  verificationEmailForm?.reset();
  verificationEmailMessage.textContent = "";
  mfaVerifyForm?.classList.remove("hidden");
  mfaVerifyForm?.reset();
  mfaMessage.textContent = "";
  resendSignInCodeButton?.classList.remove("hidden");
  loginMessage.textContent = message;
}

function showApp() {
  loginScreen.classList.add("hidden");
  appRoot.classList.remove("hidden");
  currentUserLabel.textContent = `${state.currentUser?.name || "User"} (${roleLabel(state.currentUser?.role)})`;
  applyRoleAccess();
}

function defaultReportDateRange() {
  const today = new Date();
  const endDate = dateInputValue(today);
  const sixMonthsAgo = new Date(today);
  sixMonthsAgo.setMonth(today.getMonth() - 6);
  return {
    startDate: dateInputValue(sixMonthsAgo),
    endDate
  };
}

function resetFunderReportForm() {
  if (!reportForm) return;
  reportForm.reset();
  state.reportExcludedGraphs.clear();
  state.reportAssessmentDocuments = sanitizeAssessmentDocumentRefs({});
  syncGraphPhaseLineState();
  const range = defaultReportDateRange();
  reportForm.elements.startDate.value = range.startDate;
  reportForm.elements.endDate.value = range.endDate;
  preloadFadePlanRows();
  preloadServiceHourRows();
  renderReportAssessmentDraftFiles();
}

function setDefaultDate() {
  const today = new Date();
  const todayValue = dateInputValue(today);
  form.elements.date.value = todayValue;
  bcbaSessionForm.elements.date.value = todayValue;
  parentTrainingForm.elements.date.value = todayValue;
  const reportRange = defaultReportDateRange();
  reportForm.elements.endDate.value = reportRange.endDate;
  reportForm.elements.startDate.value = reportRange.startDate;
  toggleRbtFeedbackSection();
}

function populateSelect(select, items, selected = "") {
  select.innerHTML = items.map((item) => (
    `<option value="${item.id}">${clientOptionLabel(item)}</option>`
  )).join("");
  if (selected) select.value = selected;
}

function clientOptionLabel(client) {
  const archivedSuffix = client.status === "archived" ? " (archived)" : "";
  return `${client.name}${archivedSuffix}`;
}

function workflowClients() {
  return state.clients.filter((client) => client.status !== "archived");
}

async function switchActiveClientWithDraft(clientId) {
  if (state.sessionDraftDecisionBusy || (state.sessionDraftConflict && hasMeaningfulSessionDraft(sessionDraftPayload()))) {
    [workspaceClientSelect,managementClientSelect,clientSelect].forEach(select => { if (select) select.value=state.activeClientId; });
    setSessionDraftSaveStatus("error","Resolve the saved-session decision before changing clients. Your current entries remain on screen.");
    return;
  }
  // Wait for a first create as well as updates before changing client context.
  try {
    await flushDurableSessionDraft();
    if (state.sessionDraftConflict) throw new Error("Draft conflict");
  } catch {
    [workspaceClientSelect,managementClientSelect,clientSelect].forEach(select => { if (select) select.value=state.activeClientId; });
    setSessionDraftSaveStatus("error","Unable to save. Resolve the session draft before changing clients.");
    return;
  }
  if (state.durableSessionDraft && state.durableSessionDraft.clientId !== clientId) {
    state.durableSessionDraft=null;
    state.sessionDraftConflict=false;
  }
  setActiveClient(clientId);
}

function setActiveClient(clientId, { resetSession = true } = {}) {
  if (!clientId) return;
  state.sessionDraftChecking = true;
  updateSessionDraftControls();
  if (state.activeClientId !== clientId) state.active97155SessionId = "";
  if (state.activeClientId !== clientId) {
    state.sessionRequest = null;
    state.sessionsLoading = false;
    closeProgramGraphModal();
  }
  state.activeClientId = clientId;
  [
    workspaceClientSelect,
    clientSelect,
    managementClientSelect,
    bcbaClientSelect,
    parentClientSelect,
    intakeClientSelect,
    historicalImportClientSelect
  ].forEach((select) => {
    if (select) select.value = clientId;
  });
  if (resetSession) {
    state.selectedSessionId = null;
    state.selectedSoapEntryKey = "";
    state.activeDomain = "";
    state.activePlanDomain = "";
    state.activePlanReviewFilter = "";
    state.activeGraphDomain = "";
    state.activeParentGoalTab = "active";
    state.historicalImportRows = [];
    state.historicalImportPreview = null;
    state.historicalImportDuplicateSessions = [];
    state.soapHistoryVisibleLimit = 40;
    syncSettingFromClient();
    resetRows();
  }
  if (["client", "clientRange", "clientPage"].includes(state.sessionsLoadedScope) && state.sessionsLoadedClientId !== clientId) {
    state.sessions = [];
    state.sessionsLoadedScope = "none";
    state.sessionsLoadedClientId = "";
    state.sessionsLoadedStartDate = "";
    state.sessionsLoadedEndDate = "";
    state.sessionsLoadedOffset = 0;
    state.sessionsLoadedLimit = 0;
    state.sessionsLoadedTotal = 0;
    state.sessionsLoadedHasMore = false;
  }
  syncGraphPhaseLineState(currentClient());
  state.clientAssignments = [];
  state.clientAssignmentProviders = [];
  state.clientAssignmentsLoadedFor = "";
  state.rbtFidelityDraft = {};
  if (rbtWrittenFeedback) rbtWrittenFeedback.value = "";
  render();
  if (["clients", "plan"].includes(currentView())) void refreshClientAssignments();
  void ensureSessionDataForView(currentView(), { force: true, clientId });
  if (currentView() === "plan") void ensureTargetReviewsLoaded(clientId, { force: true });
  if (currentView() === "import") {
    void refreshHistoricalImportBatches(false);
    void refreshHistoricalImportDuplicateMetadata();
  }
  syncWorkspaceUrl(currentView());
  void refreshDurableSessionDraftOffer();
}

function addProgramRow(programId = "", targetId = "", values = {}) {
  const allowDuplicateExisting = Boolean(values.__allowDuplicateExisting);
  if (targetId && !allowDuplicateExisting && selectedTargetIds().has(targetId)) {
    formMessage.textContent = "This target is already in the session.";
    return null;
  }
  const suppressRefresh = Boolean(values.__suppressRefresh);
  const node = document.querySelector("#program-template").content.cloneNode(true);
  const row = node.querySelector(".program-row");
  const entryMode = values.entryMode || "active";
  populateSelect(row.querySelector('[data-field="programId"]'), clientPrograms(), programId);
  row.querySelector('[data-field="entryMode"]').value = entryMode;
  syncTargetOptions(row, targetId);
  row.dataset.lastTargetId = row.querySelector('[data-field="targetId"]').value || "";
  row.querySelector('[data-field="trials"]').value = values.trials ?? 0;
  row.querySelector('[data-field="correct"]').value = values.correct ?? 0;
  row.querySelector('[data-field="incorrect"]').value = values.incorrect ?? (values.correct != null && values.trials != null ? Math.max(values.trials - values.correct, 0) : 0);
  row.querySelector('[data-field="frequency"]').value = values.frequency ?? "";
  row.querySelector('[data-field="promptLevel"]').value = values.promptLevel || "independent";
  row.querySelector('[data-field="phase"]').value = values.phase || "intervention";
  row.querySelector("[data-remove]").addEventListener("click", () => {
    row.remove();
    renderDomainTabs();
    refreshTargetAvailability();
    saveSessionDraft({ immediate:true,forceStart:true });
  });
  row.responseHistory = [];
  row.querySelector("[data-record-zero]").addEventListener("click", () => {
    row.querySelector('[data-field="frequency"]').value = "0";
    changeSkillFrequency(row, 0);
  });
  row.querySelectorAll("[data-record-response]").forEach((button) => {
    button.addEventListener("click", () => recordSkillResponse(row, button.dataset.recordResponse, Number(button.dataset.responseStep || 1)));
  });
  row.querySelector("[data-undo-response]").addEventListener("click", () => undoSkillResponse(row));
  row.querySelectorAll("[data-frequency-step]").forEach((button) => {
    button.addEventListener("click", () => changeSkillFrequency(row, Number(button.dataset.frequencyStep || 0)));
  });
  row.querySelectorAll("input, select").forEach((input) => {
    input.addEventListener("input", () => {
      syncTrialBalance(row, input.dataset.field);
      updateProgramIndependence(row);
    });
  });
  programList.append(row);
  sortSessionProgramRows();
  syncSkillCollectionMode(row, values.dataCollectionType);
  updateProgramIndependence(row);
  if (!suppressRefresh) renderDomainTabs();
  refreshTargetAvailability();
  saveSessionDraft();
  return row;
}

function preloadTargetRows() {
  programList.innerHTML = "";
  state.activeSessionTargetTab = "active";
  state.loadedSessionDomainKeys = [];
}

function addFirstAvailableTargetRow(status = "active", preferredDomain = state.activeDomain) {
  const used = selectedTargetIds();
  const assignable = sessionAssignableTargets(status).filter(({ target }) => !used.has(target.id));
  const available = assignable.find(({ program }) => !preferredDomain || (program.domain || "General") === preferredDomain)
    || assignable[0];

  if (!available) {
    formMessage.textContent = status === "maintenance"
      ? "No maintenance targets are available to add."
      : "All active targets are already on this session.";
    return;
  }
  addProgramRow(available.program.id, available.target.id, { entryMode: status });
}

function addBehaviorRow(behaviorId = "", values = {}) {
  const allowDuplicateExisting = Boolean(values.__allowDuplicateExisting);
  if (behaviorId && !allowDuplicateExisting && selectedBehaviorIds().has(behaviorId)) {
    formMessage.textContent = "This target is already in the session.";
    return null;
  }
  const node = document.querySelector("#behavior-template").content.cloneNode(true);
  const row = node.querySelector(".behavior-row");
  syncBehaviorOptions(row, behaviorId);
  row.dataset.lastBehaviorId = row.querySelector('[data-field="behaviorId"]').value || "";
  row.querySelector('[data-field="frequency"]').value = values.frequency ?? 0;
  row.querySelector('[data-field="duration"]').value = values.duration || "";
  row.querySelector('[data-field="intensity"]').value = values.intensity || "";
  const phase = documentedBehaviorPhase(values);
  row.querySelector('[data-field="phase"]').value = phase === "intervention" ? "treatment" : phase || "";
  row.querySelector("[data-remove]").addEventListener("click", () => {
    row.remove();
    refreshBehaviorAvailability();
    saveSessionDraft({ immediate:true,forceStart:true });
  });
  row.querySelectorAll("[data-behavior-frequency-step]").forEach((button) => {
    button.addEventListener("click", () => changeBehaviorFrequency(row, Number(button.dataset.behaviorFrequencyStep || 0)));
  });
  row.querySelectorAll("input, select").forEach((input) => {
    input.addEventListener("input", () => {
      if (input.dataset.field === "frequency") updateBehaviorFrequencyDisplay(row);
    });
  });
  behaviorList.append(row);
  updateBehaviorFrequencyDisplay(row);
  refreshBehaviorAvailability();
  saveSessionDraft();
  return row;
}

function preloadBehaviorRows() {
  behaviorList.innerHTML = "";
  clientBehaviors()
    .filter((behavior) => behavior.status !== "inactive")
    .slice(0, sessionPreloadLimits.behaviors)
    .forEach((behavior) => addBehaviorRow(behavior.id));
}

function addFirstAvailableBehaviorRow() {
  const used = selectedBehaviorIds();
  const available = clientBehaviors().filter((behavior) => behavior.status !== "inactive").find((behavior) => !used.has(behavior.id));
  if (!available) {
    formMessage.textContent = "All active behaviors are already on this session.";
    return;
  }
  addBehaviorRow(available.id);
}

function addParentGoalRow(goal = {}, { goalIndex = "" } = {}) {
  const normalizedGoal = normalizeParentGoal(goal);
  if (parentGoalLifecycle(normalizedGoal) === "mastered") {
    const row = document.createElement("article");
    const masteryDate = parentTrainingGoalMasteryDate(normalizedGoal);
    row.className = "data-row parent-goal-row parent-goal-mastered-row";
    row.dataset.parentGoalState = "mastered";
    row.dataset.parentGoalIndex = String(goalIndex);
    row.innerHTML = `
      <div class="parent-goal-mastered-heading">
        <span class="parent-goal-status">Mastered</span>
      </div>
      <strong class="parent-goal-mastered-goal">${escapeHtml(normalizedGoal.goalName)}</strong>
      <div class="parent-goal-mastered-target"><span>Target</span><p>${escapeHtml(normalizedGoal.targetName)}</p></div>
      ${masteryDate ? `<p class="parent-goal-mastered-date">Mastered ${escapeHtml(formatDate(masteryDate))}</p>` : ""}
    `;
    parentGoalList.append(row);
    renderParentGoalTabs();
    return row;
  }
  const node = document.querySelector("#parent-goal-template").content.cloneNode(true);
  const row = node.querySelector(".parent-goal-row");
  row.dataset.parentGoalState = "active";
  row.dataset.parentGoalEditable = "true";
  row.dataset.parentGoalIndex = String(goalIndex);
  row.querySelector('[data-field="goalName"]').value = goal.goalName || "";
  row.querySelector('[data-field="targetName"]').value = goal.targetName || "";
  row.querySelector('[data-field="opportunities"]').value = goal.opportunities ?? 0;
  row.querySelector('[data-field="independent"]').value = goal.independent ?? 0;
  row.querySelector('[data-field="prompted"]').value = goal.prompted ?? 0;
  row.querySelector('[data-field="promptLevel"]').value = goal.promptLevel || "verbal";
  row.responseHistory = [];
  row.querySelector("[data-remove]").addEventListener("click", () => {
    row.remove();
    renderParentGoalTabs();
  });
  row.querySelector("[data-mark-parent-goal-mastered]")?.addEventListener("click", () => {
    void handleMarkParentGoalMastered(row);
  });
  row.querySelectorAll("[data-parent-goal-response]").forEach((button) => {
    button.addEventListener("click", () => recordParentGoalResponse(row, button.dataset.parentGoalResponse, Number(button.dataset.responseStep || 1)));
  });
  row.querySelector("[data-undo-parent-goal-response]")?.addEventListener("click", () => undoParentGoalResponse(row));
  row.querySelectorAll("input, select").forEach((input) => {
    input.addEventListener("input", () => updateParentGoalScore(row));
    input.addEventListener("change", () => updateParentGoalScore(row));
  });
  parentGoalList.append(row);
  updateParentGoalScore(row);
  renderParentGoalTabs();
  return row;
}

function preloadParentRows() {
  parentGoalList.innerHTML = "";
  const goals = currentParentTrainingGoals();
  if (goals.length) {
    goals.forEach((goal, goalIndex) => addParentGoalRow(goal, { goalIndex }));
    renderParentGoalTabs();
    return;
  }
  renderParentGoalTabs();
}

function addFadePlanRow(rowData = {}) {
  const node = document.querySelector("#fade-plan-row-template").content.cloneNode(true);
  const row = node.querySelector(".fade-plan-row");
  Object.entries({
    phase: rowData.phase || "",
    actionStep: rowData.actionStep || "",
    criteria: rowData.criteria || "",
    timeFrame: rowData.timeFrame || "",
    bcbaReduction: rowData.bcbaReduction || "",
    rbtReduction: rowData.rbtReduction || ""
  }).forEach(([field, value]) => {
    row.querySelector(`[data-field="${field}"]`).value = value;
  });
  row.querySelector("[data-remove]").addEventListener("click", () => {
    row.remove();
    markReportDraftDirty();
  });
  fadePlanRows.append(row);
}

function preloadFadePlanRows() {
  fadePlanRows.innerHTML = "";
  defaultFadePlanRows().forEach((row) => addFadePlanRow(row));
}

function addServiceHourRow(rowData = {}) {
  const node = document.querySelector("#service-hour-row-template").content.cloneNode(true);
  const row = node.querySelector(".service-hours-row");
  Object.entries({
    serviceCode: rowData.serviceCode || "",
    provider: rowData.provider || "",
    hours: rowData.hours || "",
    setting: rowData.setting || ""
  }).forEach(([field, value]) => {
    row.querySelector(`[data-field="${field}"]`).value = value;
  });
  row.querySelector("[data-remove]").addEventListener("click", () => {
    row.remove();
    markReportDraftDirty();
  });
  serviceHourRows.append(row);
}

function preloadServiceHourRows() {
  serviceHourRows.innerHTML = "";
  defaultServiceHourRows().forEach((row) => addServiceHourRow(row));
}

function updateParentGoalScore(row) {
  if (row.dataset.parentGoalEditable !== "true") return;
  const counts = parentTrainingCollectionMetrics(readDataRow(row));
  row.querySelector('[data-field="opportunities"]').value = String(counts.opportunities);
  row.querySelector('[data-field="independent"]').value = String(counts.independent);
  row.querySelector('[data-field="prompted"]').value = String(counts.prompted);
  row.querySelector("[data-parent-goal-independent-summary]").textContent = String(counts.independent);
  row.querySelector("[data-parent-goal-prompted-summary]").textContent = String(counts.prompted);
  row.querySelector("[data-parent-goal-opportunities-summary]").textContent = String(counts.opportunities);
  row.querySelectorAll('[data-parent-goal-response="independent"][data-response-step="-1"]').forEach((button) => {
    button.disabled = counts.independent <= 0;
  });
  row.querySelectorAll('[data-parent-goal-response="prompted"][data-response-step="-1"]').forEach((button) => {
    button.disabled = counts.prompted <= 0;
  });
  const score = counts.fidelity;
  row.querySelector("[data-parent-goal-score]").textContent = `${score}%`;
  const goal = normalizeParentGoal(readDataRow(row));
  const review = parentGoalReview(goal);
  row.classList.remove("mastered-target", "mastery-ready-target", "mastery-close-target", "stagnant-target");
  if (review.className) row.classList.add(review.state === "mastered" ? "mastery-ready-target" : review.className);
  const reviewBox = row.querySelector("[data-parent-goal-review]");
  if (reviewBox) reviewBox.innerHTML = review.message;
  row.dataset.parentGoalState = "active";
  applyParentGoalFilter();
}

function recordParentGoalResponse(row, response, step = 1) {
  if (!['independent', 'prompted'].includes(response)) return;
  const current = parentTrainingCollectionMetrics(readDataRow(row));
  if (step < 0 && current[response] <= 0) return;
  const next = adjustParentTrainingResponse(current, response, step);
  row.querySelector(`[data-field="${response}"]`).value = String(next[response]);
  if (step < 0) {
    const historyIndex = row.responseHistory.lastIndexOf(response);
    if (historyIndex >= 0) row.responseHistory.splice(historyIndex, 1);
  } else {
    row.responseHistory.push(response);
  }
  row.querySelector("[data-undo-parent-goal-response]").disabled = row.responseHistory.length === 0;
  updateParentGoalScore(row);
}

function undoParentGoalResponse(row) {
  const response = row.responseHistory.pop();
  if (!response) return;
  const next = adjustParentTrainingResponse(readDataRow(row), response, -1);
  row.querySelector(`[data-field="${response}"]`).value = String(next[response]);
  row.querySelector("[data-undo-parent-goal-response]").disabled = row.responseHistory.length === 0;
  updateParentGoalScore(row);
}

function parentGoalLifecycle(goal) {
  const explicitState = explicitParentTrainingGoalState(goal);
  if (explicitState) return explicitState;
  return parentTrainingGoalLifecycleState(goal, { legacyMastered: parentGoalReview(goal).state === "mastered" });
}

function parentTrainingGoalsFromRows() {
  const storedGoals = currentParentTrainingGoals();
  return [...parentGoalList.querySelectorAll(".parent-goal-row")].map((row) => {
    const storedIndex = row.dataset.parentGoalIndex === "" ? -1 : Number(row.dataset.parentGoalIndex);
    const storedGoal = Number.isInteger(storedIndex) && storedIndex >= 0 ? storedGoals[storedIndex] : null;
    if (row.dataset.parentGoalEditable !== "true") return normalizeParentGoal(storedGoal || {});
    return normalizeParentGoal({ ...(storedGoal || {}), ...readDataRow(row), status: "active" });
  });
}

async function handleMarkParentGoalMastered(row) {
  const rows = [...parentGoalList.querySelectorAll(".parent-goal-row")];
  const rowIndex = rows.indexOf(row);
  const goals = parentTrainingGoalsFromRows();
  const goal = goals[rowIndex];
  if (!goal || parentGoalLifecycle(goal) === "mastered") return;
  const label = parentTrainingGoalLabel(goal);
  if (!window.confirm(`Mark this parent-training goal as mastered?\n\n${label}`)) return;
  const client = currentClient();
  if (!client) return;
  const button = row.querySelector("[data-mark-parent-goal-mastered]");
  if (button) button.disabled = true;
  try {
    goals[rowIndex] = {
      ...goal,
      status: "mastered",
      masteredDate: dateInputValue()
    };
    const updated = await updateClientProfile(client.id, {
      ...currentClientProfilePayload(client),
      parentTrainingGoals: goals
    });
    replaceClient(updated);
    preloadParentRows();
    parentMessage.textContent = `${label} marked mastered.`;
  } catch (error) {
    if (button) button.disabled = false;
    parentMessage.textContent = error.message;
  }
}

function renderParentGoalTabs() {
  if (!parentGoalTabs || !parentGoalList) return;
  const counts = { active: 0, mastered: 0 };
  [...parentGoalList.querySelectorAll(".parent-goal-row")].forEach((row) => {
    const rowState = row.dataset.parentGoalState === "mastered" ? "mastered" : "active";
    counts[rowState] += 1;
  });

  if (!["active", "mastered"].includes(state.activeParentGoalTab)) state.activeParentGoalTab = "active";

  parentGoalTabs.innerHTML = ["active", "mastered"].map((tab) => `
    <button type="button" class="domain-tab ${tab === state.activeParentGoalTab ? "active" : ""}" data-parent-goal-tab="${tab}">
      ${tab === "active" ? "Active" : "Mastered"} (${counts[tab]})
    </button>
  `).join("");

  parentGoalTabs.querySelectorAll("[data-parent-goal-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      state.activeParentGoalTab = button.dataset.parentGoalTab;
      renderParentGoalTabs();
    });
  });

  applyParentGoalFilter();
}

function applyParentGoalFilter() {
  if (!parentGoalList) return;
  [...parentGoalList.querySelectorAll(".parent-goal-row")].forEach((row) => {
    const rowState = row.dataset.parentGoalState === "mastered" ? "mastered" : "active";
    row.classList.toggle("hidden", rowState !== state.activeParentGoalTab);
  });
  const visibleCount = [...parentGoalList.querySelectorAll(".parent-goal-row")]
    .filter((row) => !row.classList.contains("hidden")).length;
  if (parentGoalEmpty) {
    parentGoalEmpty.textContent = visibleCount
      ? ""
      : state.activeParentGoalTab === "mastered" ? "No mastered parent-training goals." : "No active parent-training goals.";
  }
}

function updateProgramIndependence(row) {
  const correct = row.querySelector('[data-field="correct"]').value;
  const incorrect = row.querySelector('[data-field="incorrect"]').value;
  const trials = row.querySelector('[data-field="trials"]').value;
  const value = skillObservationValue({ correct, incorrect, trials }, "percent_correct");
  row.querySelector("[data-independence]").textContent = value !== null ? `${value}%`
    : Number(trials) === 0 && !Number(correct) && !Number(incorrect) ? "No opportunities" : "Unmeasured";
  row.querySelector("[data-correct-summary]").textContent = correct;
  row.querySelector("[data-incorrect-summary]").textContent = incorrect;
  row.querySelector("[data-trials-summary]").textContent = trials;
  row.querySelectorAll('[data-record-response="correct"][data-response-step="-1"]').forEach((button) => {
    button.disabled = correct <= 0;
  });
  row.querySelectorAll('[data-record-response="incorrect"][data-response-step="-1"]').forEach((button) => {
    button.disabled = incorrect <= 0;
  });
}

function syncSkillCollectionMode(row, savedType = "") {
  const programId = row.querySelector('[data-field="programId"]').value;
  const program = clientPrograms().find((item) => item.id === programId);
  const dataCollectionType = normalizeSkillDataCollectionType(savedType || program?.dataCollectionType);
  row.querySelector('[data-field="dataCollectionType"]').value = dataCollectionType;
  row.querySelector("[data-percent-collection]").classList.toggle("hidden", dataCollectionType !== "percent_correct");
  row.querySelector("[data-frequency-collection]").classList.toggle("hidden", dataCollectionType !== "frequency");
  const frequency = Math.max(0, Number(row.querySelector('[data-field="frequency"]').value || 0));
  row.querySelector("[data-frequency-summary]").textContent = row.querySelector('[data-field="frequency"]').value || "Unmeasured";
  row.querySelector('[data-frequency-step="-1"]').disabled = frequency <= 0;
  row.querySelector("[data-record-zero]").hidden = row.querySelector('[data-field="frequency"]').value !== "";
  row.responseHistory = [];
  row.querySelector("[data-undo-response]").disabled = true;
  updateProgramIndependence(row);
}

function recordSkillResponse(row, response, step = 1) {
  if (!['correct', 'incorrect'].includes(response)) return;
  const field = row.querySelector(`[data-field="${response}"]`);
  const current = Math.max(0, Number(field.value || 0));
  if (step < 0 && current <= 0) return;
  const change = step < 0 ? -1 : 1;
  field.value = String(Math.max(0, current + change));
  const trialsField = row.querySelector('[data-field="trials"]');
  trialsField.value = String(Math.max(0, Number(trialsField.value || 0) + change));
  if (change > 0) {
    row.responseHistory.push(response);
  } else {
    const historyIndex = row.responseHistory.lastIndexOf(response);
    if (historyIndex >= 0) row.responseHistory.splice(historyIndex, 1);
  }
  row.querySelector("[data-undo-response]").disabled = row.responseHistory.length === 0;
  updateProgramIndependence(row);
  saveSessionDraft({ immediate:true,forceStart:true });
}

function undoSkillResponse(row) {
  const response = row.responseHistory.pop();
  if (!response) return;
  const field = row.querySelector(`[data-field="${response}"]`);
  field.value = String(Math.max(0, Number(field.value || 0) - 1));
  const trialsField = row.querySelector('[data-field="trials"]');
  trialsField.value = String(Math.max(0, Number(trialsField.value || 0) - 1));
  row.querySelector("[data-undo-response]").disabled = row.responseHistory.length === 0;
  updateProgramIndependence(row);
  saveSessionDraft({ immediate:true,forceStart:true });
}

function changeSkillFrequency(row, step) {
  const field = row.querySelector('[data-field="frequency"]');
  const frequency = Math.max(0, Math.floor(Number(field.value || 0) + step));
  field.value = String(frequency);
  row.querySelector("[data-frequency-summary]").textContent = String(frequency);
  row.querySelector('[data-frequency-step="-1"]').disabled = frequency <= 0;
  row.querySelector("[data-record-zero]").hidden = row.querySelector('[data-field="frequency"]').value !== "";
  saveSessionDraft({ immediate:true,forceStart:true });
}

function updateBehaviorFrequencyDisplay(row) {
  const field = row.querySelector('[data-field="frequency"]');
  const frequency = Math.max(0, Number(field.value || 0));
  row.querySelector("[data-behavior-frequency-summary]").textContent = String(frequency);
  row.querySelector('[data-behavior-frequency-step="-1"]').disabled = frequency <= 0;
}

function changeBehaviorFrequency(row, step) {
  const field = row.querySelector('[data-field="frequency"]');
  const frequency = Math.max(0, Number(field.value || 0) + (step < 0 ? -1 : 1));
  field.value = String(frequency);
  updateBehaviorFrequencyDisplay(row);
  saveSessionDraft({ immediate:true,forceStart:true });
}

function syncTrialBalance(row, sourceField = "") {
  if (!["correct", "incorrect"].includes(sourceField) || row.querySelector(`[data-field="${sourceField}"]`).value === "") return;
  const trialsField = row.querySelector('[data-field="trials"]');
  const correctField = row.querySelector('[data-field="correct"]');
  const incorrectField = row.querySelector('[data-field="incorrect"]');
  const trials = Math.max(Number(trialsField.value || 0), 0);
  let correct = Math.max(Number(correctField.value || 0), 0);
  let incorrect = Math.max(Number(incorrectField.value || 0), 0);

  if (trials <= 0) {
    if (sourceField === "correct") {
      incorrect = 0;
    } else if (sourceField === "incorrect") {
      correct = 0;
    }
  } else if (sourceField === "incorrect") {
    incorrect = Math.min(incorrect, trials);
    correct = Math.max(trials - incorrect, 0);
  } else {
    correct = Math.min(correct, trials);
    incorrect = Math.max(trials - correct, 0);
  }

  correctField.value = String(correct);
  incorrectField.value = String(incorrect);
}

async function handleSubmit(event) {
  event.preventDefault();
  formMessage.textContent = "";

  try {
    if (state.sessionDraftConflict || state.sessionDraftChecking || state.sessionDraftDecisionBusy || state.resumableSessionDraft) throw new Error("A newer saved session exists. Resume it before finishing.");
    if (!state.durableSessionDraft) saveSessionDraft({ immediate:true,forceStart:true });
    const draft = await flushDurableSessionDraft();
    if (!draft || state.sessionDraftConflict) throw new Error("The in-progress session could not be saved. Try again before finishing.");
    const payload = buildSessionPayload();
    payload.soapNote = generateSoapNote(payload, lookups(), currentClient());
    const completed = await completeSessionDraft(draft.id,draft.revision,payload);
    const saved = completed.session;
    state.selectedSessionId = saved.id;
    state.selectedSoapEntryKey = saved.id;
    state.skipNextSessionDraftRestore = true;
    clearSessionDraft(payload.clientId);
    state.durableSessionDraft = null;
    state.resumableSessionDraft = null;
    state.sessionDraftConflict = false;
    setSessionDraftSaveStatus("");
    updateSessionDraftControls();
    await refreshDataAndCurrentViewSessions();
    resetRows();
    render();
    formMessage.textContent = "Session saved. Graphs and SOAP note updated.";
  } catch (error) {
    if (error.status === 409) {
      state.sessionDraftConflict=true;
      state.resumableSessionDraft=error.details?.draft || state.durableSessionDraft;
      updateSessionDraftControls();
    }
    formMessage.textContent = error.message;
  }
}

async function handleClientProfileSubmit(event) {
  event.preventDefault();
  clientProfileMessage.textContent = "";
  const client = currentClient();
  if (!client) return;

  try {
    const updated = await updateClientProfile(client.id, readClientProfileForm());
    const index = state.clients.findIndex((item) => item.id === updated.id);
    if (index >= 0) state.clients[index] = updated;
    invalidateTargetReviews(updated.id);
    clientSelect.value = updated.id;
    clientProfileMessage.textContent = "Client profile saved.";
    render();
  } catch (error) {
    clientProfileMessage.textContent = error.message;
  }
}

function storedClientServiceLocations(client = currentClient()) {
  return Array.isArray(client?.profile?.serviceLocations) ? client.profile.serviceLocations : [];
}

function replaceClientInState(updated) {
  const index = state.clients.findIndex((item) => item.id === updated.id);
  if (index >= 0) state.clients[index] = updated;
}

function serviceLocationSettingLabel(settingType) {
  return ({
    home: "Home",
    school: "School",
    clinic: "Clinic",
    community: "Community",
    other: "Other"
  })[settingType] || "Other";
}

function renderClientServiceLocations() {
  if (!serviceLocationList) return;
  const client = currentClient();
  const locations = storedClientServiceLocations(client);
  if (serviceLocationLegacyMessage) {
    serviceLocationLegacyMessage.classList.toggle("hidden", !client || locations.length > 0);
    serviceLocationLegacyMessage.textContent = client && !locations.length
      ? `No structured Service Locations are saved. Scheduling will continue using the legacy Default setting (${client.defaultSetting || "not set"}) until locations are added.`
      : "";
  }
  if (!client) {
    serviceLocationList.innerHTML = '<p class="muted">Select a client to manage Service Locations.</p>';
    return;
  }
  if (!locations.length) {
    serviceLocationList.innerHTML = '<p class="muted">Add the client\'s first structured service location.</p>';
    return;
  }
  serviceLocationList.innerHTML = locations.map((location) => `
    <article class="service-location-card${location.isActive === false ? " is-inactive" : ""}">
      <div class="service-location-card-heading">
        <div>
          <h4>${escapeHtml(location.name || "Service location")}</h4>
          <p>${escapeHtml(serviceLocationSettingLabel(location.settingType))} · ${escapeHtml(location.zone || "Zone not set")}</p>
        </div>
        <div class="service-location-badges">
          ${location.isPrimary ? '<span class="status-badge primary">Primary</span>' : ""}
          <span class="status-badge ${location.isActive === false ? "inactive" : "active"}">${location.isActive === false ? "Inactive" : "Active"}</span>
        </div>
      </div>
      ${location.operationalNote ? `<p class="service-location-note"><strong>Operational note:</strong> ${escapeHtml(location.operationalNote)}</p>` : ""}
      <div class="button-row">
        <button type="button" class="secondary-button" data-service-location-action="edit" data-location-id="${escapeHtml(location.id)}">Edit</button>
        ${location.isActive !== false && !location.isPrimary ? `<button type="button" class="secondary-button" data-service-location-action="primary" data-location-id="${escapeHtml(location.id)}">Set as Primary</button>` : ""}
        ${location.isActive !== false ? `<button type="button" class="secondary-button danger-button" data-service-location-action="deactivate" data-location-id="${escapeHtml(location.id)}">Deactivate</button>` : ""}
      </div>
    </article>
  `).join("");
}

function serviceLocationEditorField(id) {
  return document.querySelector(`#${id}`);
}

function renderServiceLocationZoneOptions(currentZone = "") {
  const select = serviceLocationEditorField("service-location-zone");
  if (!select) return;
  const zones = Array.isArray(state.serviceZones) ? state.serviceZones : [];
  const legacyZone = currentZone && !zones.includes(currentZone) ? currentZone : "";
  select.innerHTML = [
    '<option value="">Select a zone</option>',
    ...zones.map((zone) => `<option value="${escapeHtml(zone)}">${escapeHtml(zone)}</option>`),
    ...(legacyZone ? [`<option value="${escapeHtml(legacyZone)}" disabled>${escapeHtml(legacyZone)} (legacy — select an operational zone)</option>`] : [])
  ].join("");
  select.value = currentZone;
}

function openServiceLocationEditor(locationId = "") {
  const location = storedClientServiceLocations().find((item) => item.id === locationId) || null;
  state.editingServiceLocationId = location?.id || "";
  if (serviceLocationEditorTitle) serviceLocationEditorTitle.textContent = location ? "Edit Service Location" : "Add Service Location";
  renderServiceLocationZoneOptions(location?.zone || "");
  const values = {
    "service-location-name": location?.name || "",
    "service-location-setting-type": location?.settingType || "home",
    "service-location-zone": location?.zone || "",
    "service-location-address-line1": location?.address?.line1 || "",
    "service-location-address-line2": location?.address?.line2 || "",
    "service-location-city": location?.address?.city || "",
    "service-location-state": location?.address?.state || "FL",
    "service-location-postal-code": location?.address?.postalCode || "",
    "service-location-operational-note": location?.operationalNote || ""
  };
  Object.entries(values).forEach(([id, value]) => {
    const field = serviceLocationEditorField(id);
    if (field) field.value = value;
  });
  const primary = serviceLocationEditorField("service-location-primary");
  if (primary) primary.checked = Boolean(location?.isPrimary);
  serviceLocationEditor?.classList.remove("hidden");
  serviceLocationEditor?.removeAttribute("disabled");
  if (serviceLocationMessage) serviceLocationMessage.textContent = "";
  serviceLocationEditorField("service-location-name")?.focus();
}

function closeServiceLocationEditor() {
  state.editingServiceLocationId = "";
  serviceLocationEditor?.classList.add("hidden");
  serviceLocationEditor?.setAttribute("disabled", "");
  if (serviceLocationMessage) serviceLocationMessage.textContent = "";
}

function readServiceLocationEditor() {
  return {
    name: serviceLocationEditorField("service-location-name")?.value || "",
    settingType: serviceLocationEditorField("service-location-setting-type")?.value || "",
    zone: serviceLocationEditorField("service-location-zone")?.value || "",
    address: {
      line1: serviceLocationEditorField("service-location-address-line1")?.value || "",
      line2: serviceLocationEditorField("service-location-address-line2")?.value || "",
      city: serviceLocationEditorField("service-location-city")?.value || "",
      state: serviceLocationEditorField("service-location-state")?.value || "",
      postalCode: serviceLocationEditorField("service-location-postal-code")?.value || ""
    },
    operationalNote: serviceLocationEditorField("service-location-operational-note")?.value || "",
    isPrimary: Boolean(serviceLocationEditorField("service-location-primary")?.checked)
  };
}

async function handleSaveServiceLocation() {
  const client = currentClient();
  if (!client || state.serviceLocationSaving) return;
  const payload = readServiceLocationEditor();
  const errors = [];
  if (!String(payload.name).trim()) errors.push("Location name is required.");
  if (!String(payload.settingType).trim()) errors.push("Setting type is required.");
  if (!String(payload.zone).trim()) errors.push("Geographic zone is required.");
  else if (!state.serviceZones.includes(String(payload.zone).trim())) errors.push("Choose one of the six operational service areas.");
  if (errors.length) {
    serviceLocationMessage.textContent = errors.join(" ");
    return;
  }
  state.serviceLocationSaving = true;
  saveServiceLocationButton.disabled = true;
  serviceLocationMessage.textContent = "Saving Service Location…";
  try {
    const updated = state.editingServiceLocationId
      ? await updateClientServiceLocation(client.id, state.editingServiceLocationId, payload)
      : await createClientServiceLocation(client.id, payload);
    replaceClientInState(updated);
    closeServiceLocationEditor();
    renderClientServiceLocations();
    clientProfileMessage.textContent = "Service Location saved.";
  } catch (error) {
    serviceLocationMessage.textContent = error.message || "Could not save the Service Location.";
  } finally {
    state.serviceLocationSaving = false;
    saveServiceLocationButton.disabled = false;
  }
}

async function handleServiceLocationAction(event) {
  const button = event.target.closest("[data-service-location-action]");
  if (!button || state.serviceLocationSaving) return;
  const locationId = button.dataset.locationId || "";
  const action = button.dataset.serviceLocationAction;
  if (action === "edit") {
    openServiceLocationEditor(locationId);
    return;
  }
  const client = currentClient();
  if (!client) return;
  const location = storedClientServiceLocations(client).find((item) => item.id === locationId);
  if (!location) return;
  if (action === "deactivate" && !window.confirm(`Deactivate ${location.name}? Existing appointment snapshots will not change.`)) return;
  state.serviceLocationSaving = true;
  button.disabled = true;
  try {
    const updated = action === "primary"
      ? await setPrimaryClientServiceLocation(client.id, locationId)
      : await deactivateClientServiceLocation(client.id, locationId);
    replaceClientInState(updated);
    closeServiceLocationEditor();
    renderClientServiceLocations();
    clientProfileMessage.textContent = action === "primary" ? "Primary Service Location updated." : "Service Location deactivated.";
  } catch (error) {
    clientProfileMessage.textContent = error.message || "Could not update the Service Location.";
  } finally {
    state.serviceLocationSaving = false;
    button.disabled = false;
  }
}

async function handleDeleteClient() {
  const client = currentClient();
  if (!client) return;
  const sessionCount = state.clientSessionCounts?.[client.id] || loadedSessions().filter((session) => session.clientId === client.id).length;
  const confirmMessage = `Delete ${client.name}? This will also remove ${sessionCount} session${sessionCount === 1 ? "" : "s"} and any uploaded documents for this client.`;
  if (!window.confirm(confirmMessage)) return;

  clientProfileMessage.textContent = "";
  try {
    await deleteClient(client.id);
    await refreshData();
    state.activeClientId = workflowClients()[0]?.id || state.clients[0]?.id || "";
    state.selectedSessionId = null;
    state.selectedSoapEntryKey = "";
    resetRows();
    render();
    clientProfileMessage.textContent = `${client.name} deleted.`;
  } catch (error) {
    clientProfileMessage.textContent = error.message;
  }
}

function toggleNewClientForm() {
  if (newClientForm.classList.contains("hidden")) {
    newClientForm.reset();
    newClientMessage.textContent = "";
    newClientForm.classList.remove("hidden");
    toggleNewClientButton.setAttribute("aria-expanded", "true");
    newClientForm.elements.name?.focus();
    return;
  }
  closeNewClientForm();
}

function closeNewClientForm() {
  newClientForm.reset();
  newClientMessage.textContent = "";
  newClientForm.classList.add("hidden");
  toggleNewClientButton?.setAttribute("aria-expanded", "false");
}

async function handleNewClientSubmit(event) {
  event.preventDefault();
  newClientMessage.textContent = "";
  const values = new FormData(newClientForm);

  try {
    const client = await createClient({
      name: values.get("name"),
      dob: values.get("dob"),
      defaultSetting: values.get("defaultSetting"),
      diagnosis: values.get("diagnosis")
    });
    syncAdminAgencyControls();
    await refreshData();
    state.activeClientId = client.id;
    setActiveClient(client.id);
    closeNewClientForm();
    clientProfileMessage.textContent = `${client.name} created. Add programs and behaviors under Treatment plan.`;
  } catch (error) {
    newClientMessage.textContent = error.message;
  }
}

async function handleClientDocumentSubmit(event) {
  event.preventDefault();
  clientDocumentMessage.textContent = "";
  const client = currentClient();
  const file = clientDocumentForm.elements.documentFile.files[0];
  if (!client || !file) return;

  try {
    const dataUrl = await readFileAsDataUrl(file);
    await uploadClientDocument(client.id, {
      documentType: clientDocumentForm.elements.documentType.value,
      documentDate: clientDocumentForm.elements.documentDate.value,
      notes: clientDocumentForm.elements.documentNotes.value,
      fileName: file.name,
      mimeType: file.type || "application/octet-stream",
      dataUrl
    });
    clientDocumentForm.reset();
    clientDocumentMessage.textContent = "Document uploaded.";
    await refreshData();
    render();
  } catch (error) {
    clientDocumentMessage.textContent = error.message;
  }
}

async function handleClientDocumentClick(event) {
  const remove = event.target.closest("[data-delete-document]");
  if (!remove) return;
  const client = currentClient();
  const document = client?.profile?.documents?.find((item) => item.id === remove.dataset.deleteDocument);
  if (!client || !document) return;
  if (!window.confirm(`Delete ${document.fileName || "this document"}?`)) return;

  try {
    await deleteClientDocument(client.id, document.id);
    clientDocumentMessage.textContent = "Document deleted.";
    await refreshData();
    render();
  } catch (error) {
    clientDocumentMessage.textContent = error.message;
  }
}

function handleExportClientPackage() {
  const client = currentClient();
  if (!client) {
    clientProfileMessage.textContent = "Select a client before exporting.";
    return;
  }
  const reportDocument = reportPreview.querySelector(".report-document");
  const payload = {
    exportedAt: new Date().toISOString(),
    app: "ABA Practice MVP",
    client: structuredClone(client),
    treatmentPlan: {
      domains: client.domains || [],
      programs: client.programs || [],
      behaviors: client.behaviors || [],
      planChangeLog: client.planChangeLog || [],
      rbtPerformanceAreas: client.rbtPerformanceAreas || []
    },
    sessions: currentSessions(),
    notes: {
      note97151: client.note97151 || "",
      note97155: client.note97155 || "",
      note97151History: client.note97151History || [],
      note97155History: client.note97155History || [],
      soapNotes: currentSessions().map((session) => ({
        sessionId: session.id,
        serviceType: session.serviceType || "97153",
        date: session.date,
        finalized: Boolean(session.finalized),
        soapNote: session.soapNote || ""
      }))
    },
    documents: client.profile?.documents || [],
    generatedFunderReport: reportDocument ? {
      text: reportDocument.innerText,
      html: reportDocument.outerHTML
    } : null
  };
  downloadFile(
    `${safeFilename(client.name)}-client-package-${new Date().toISOString().slice(0, 10)}.json`,
    JSON.stringify(payload, null, 2),
    "application/json"
  );
  createAuditEvent({
    action: "client-package-exported",
    clientId: client.id,
    details: { sessions: currentSessions().length, documents: (client.profile?.documents || []).length }
  }).then(() => refreshAuditLog(false)).catch(() => {});
  clientProfileMessage.textContent = "Client package exported.";
}

async function handleDownloadPracticeBackup() {
  clientProfileMessage.textContent = "Preparing practice backup...";
  try {
    const backup = await getPracticeBackup();
    downloadFile(
      `aba-practice-backup-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(backup, null, 2),
      "application/json"
    );
    await refreshAuditLog(false);
    clientProfileMessage.textContent = "Practice backup downloaded.";
  } catch (error) {
    clientProfileMessage.textContent = error.message;
  }
}

function handleRestorePracticeBackup() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "application/json,.json";
  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const backup = JSON.parse(await readFileAsText(file));
      validateBackupFile(backup);
      const clients = backup.data.clients.length;
      const sessions = backup.data.sessions.length;
      const confirmed = window.confirm(
        `Restore ${file.name}?\n\nThis will replace current clients, sessions, treatment plans, notes, reports, and audit entries with the backup data.\n\nCurrent login users and passwords will be preserved. Uploaded file contents are not restored by this browser backup.\n\nBackup contains ${clients} client(s) and ${sessions} session(s).`
      );
      if (!confirmed) {
        clientProfileMessage.textContent = "Restore canceled.";
        return;
      }
      clientProfileMessage.textContent = "Restoring practice backup...";
      await restorePracticeBackup(backup);
      await refreshDataAndCurrentViewSessions();
      if (state.clients.length && !state.clients.some((client) => client.id === clientSelect.value)) clientSelect.value = state.clients[0].id;
      await refreshAuditLog(false);
      render();
      clientProfileMessage.textContent = "Practice backup restored.";
    } catch (error) {
      clientProfileMessage.textContent = error.message || "Could not restore backup.";
    }
  });
  input.click();
}

function validateBackupFile(backup) {
  if (!backup || backup.app !== "ABA Practice MVP" || !backup.data) {
    throw new Error("That file is not a valid ABA Practice MVP backup.");
  }
  if (!Array.isArray(backup.data.clients) || !Array.isArray(backup.data.sessions)) {
    throw new Error("Backup must include clients and sessions.");
  }
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(reader.result));
    reader.addEventListener("error", () => reject(new Error("Could not read the selected file.")));
    reader.readAsDataURL(file);
  });
}

function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(reader.result));
    reader.addEventListener("error", () => reject(new Error("Could not read the selected file.")));
    reader.readAsText(file);
  });
}

function displayApprovedHours(code, form = clientProfileForm) {
  const input = form.elements["auth" + code + "Units"];
  const { approvedHours } = authorizationAllowance({ units: input.value });
  input.closest("fieldset").querySelector("output").value = approvedHours === null
    ? "Enter approved units" : formatUsageNumber(approvedHours);
}

function readAuthorizationEntries() {
  const changes = {};
  for (const code of authorizationCodes) {
    const input = clientProfileForm.elements["auth" + code + "Units"];
    if (input.value !== input.dataset.savedValue) changes[input.name] = input.value;
  }
  return changes;
}

function readClientProfileForm() {
  const values = new FormData(clientProfileForm);
  return {
    name: values.get("name"),
    dob: values.get("dob"),
    defaultSetting: values.get("defaultSetting"),
    status: values.get("status"),
    caregivers: values.get("caregivers"),
    school: values.get("school"),
    diagnosis: values.get("diagnosis"),
    communication: values.get("communication"),
    profileNotes: values.get("profileNotes"),
    masteryThresholdPercent: values.get("masteryThresholdPercent"),
    masteryConsecutiveSessions: values.get("masteryConsecutiveSessions"),
    stagnantConsecutiveSessions: values.get("stagnantConsecutiveSessions"),
    stagnantMinimumGain: values.get("stagnantMinimumGain"),
    authorizationRevision: Number(clientProfileForm.dataset.authorizationRevision),
    authorizationNumber: values.get("authorizationNumber"),
    funder: values.get("funder"),
    authorizationStart: values.get("authorizationStart"),
    authorizationEnd: values.get("authorizationEnd"),
    authorizationNotes: values.get("authorizationNotes"),
    ...readAuthorizationEntries(),
    assessmentType: values.get("assessmentType"),
    assessmentDate: values.get("assessmentDate"),
    assessmentConductedBy: values.get("assessmentConductedBy"),
    assessmentFileName: clientProfileForm.elements.assessmentFile.files[0]?.name || currentClient()?.profile?.assessment?.fileName || "",
    assessmentNotes: values.get("assessmentNotes"),
    funderReport: structuredClone(currentClient()?.profile?.funderReport || {}),
    intakeInterview: structuredClone(currentClient()?.profile?.intakeInterview || {}),
    parentTrainingGoals: structuredClone(currentClient()?.profile?.parentTrainingGoals || []),
    documents: structuredClone(currentClient()?.profile?.documents || [])
  };
}

function readIntakeInterviewForm() {
  const values = new FormData(intakeForm);
  return {
    interviewDate: values.get("interviewDate"),
    interviewedBy: values.get("interviewedBy"),
    autismDiagnosis: values.get("autismDiagnosis"),
    diagnosisSourceDate: values.get("diagnosisSourceDate"),
    priorEvaluations: values.get("priorEvaluations"),
    recentCdeDate: values.get("recentCdeDate"),
    vbMappLevel: values.get("vbMappLevel"),
    caregiversPresent: values.get("caregiversPresent"),
    householdMembers: values.get("householdMembers"),
    primaryCaregivers: values.get("primaryCaregivers"),
    pregnancyBirthComplications: values.get("pregnancyBirthComplications"),
    milestones: values.get("milestones"),
    earlyDevelopmentNotes: values.get("earlyDevelopmentNotes"),
    communicationMethod: values.get("communicationMethod"),
    strengths: values.get("strengths"),
    concerningBehaviors: values.get("concerningBehaviors"),
    behaviorDescription: values.get("behaviorDescription"),
    behaviorWhen: values.get("behaviorWhen"),
    behaviorTriggers: values.get("behaviorTriggers"),
    behaviorAfter: values.get("behaviorAfter"),
    behaviorResponse: values.get("behaviorResponse"),
    topPriorityBehavior: values.get("topPriorityBehavior"),
    currentServices: values.get("currentServices"),
    serviceFrequency: values.get("serviceFrequency"),
    serviceProgress: values.get("serviceProgress"),
    schoolAttendance: values.get("schoolAttendance"),
    schoolSetting: values.get("schoolSetting"),
    teacherConcerns: values.get("teacherConcerns"),
    peerInteraction: values.get("peerInteraction"),
    schoolChallenges: values.get("schoolChallenges"),
    previousAba: values.get("previousAba"),
    previousAbaDetails: values.get("previousAbaDetails"),
    previousAbaFocus: values.get("previousAbaFocus"),
    previousAbaEnded: values.get("previousAbaEnded"),
    medicalHistory: values.get("medicalHistory"),
    seizuresAllergiesMedications: values.get("seizuresAllergiesMedications"),
    sleepQuality: values.get("sleepQuality"),
    feedingConcerns: values.get("feedingConcerns"),
    painTolerance: values.get("painTolerance"),
    level1Manding: values.get("level1Manding"),
    level1Listener: values.get("level1Listener"),
    level1Imitation: values.get("level1Imitation"),
    level1Play: values.get("level1Play"),
    level1Social: values.get("level1Social"),
    level2Manding: values.get("level2Manding"),
    level2Tacting: values.get("level2Tacting"),
    level2Listener: values.get("level2Listener"),
    level2Intraverbals: values.get("level2Intraverbals"),
    level2Play: values.get("level2Play"),
    level2Social: values.get("level2Social"),
    level3Manding: values.get("level3Manding"),
    level3Tacting: values.get("level3Tacting"),
    level3Intraverbals: values.get("level3Intraverbals"),
    level3Listener: values.get("level3Listener"),
    level3PlaySocial: values.get("level3PlaySocial"),
    level3SchoolReadiness: values.get("level3SchoolReadiness"),
    preferredInterests: values.get("preferredInterests"),
    interviewNotes: values.get("interviewNotes")
  };
}

function intakeDraftStorageKey(clientId) {
  return `aba-intake-draft:${clientId || "unknown"}`;
}

function intakeDraftPayload() {
  return intakeDraftFields.reduce((draft, field) => {
    draft[field] = intakeForm.elements[field]?.value || "";
    return draft;
  }, {});
}

function saveIntakeDraft() {
  const clientId = intakeClientSelect.value || currentClient()?.id;
  if (!clientId || !intakeForm) return;
  state.draftCache.intake[clientId] = intakeDraftPayload();
}

function loadIntakeDraft(clientId) {
  if (!clientId) return null;
  return structuredClone(state.draftCache.intake[clientId] || null);
}

function clearIntakeDraft(clientId) {
  if (!clientId) return;
  delete state.draftCache.intake[clientId];
}

function sessionDraftStorageKey(clientId) {
  return `aba-session-draft:${clientId || "unknown"}`;
}

function sessionDraftPayload() {
  const fields = sessionDraftFields.reduce((draft, field) => {
    draft[field] = form.elements[field]?.value || "";
    return draft;
  }, {});
  return {
    fields,
    programs: [...programList.querySelectorAll(".program-row")].map((row) => ({
      ...readDataRow(row),
      responseHistory:Array.isArray(row.responseHistory) ? [...row.responseHistory] : []
    })),
    behaviors: [...behaviorList.querySelectorAll(".behavior-row")].map((row) => readDataRow(row))
  };
}

function setSessionDraftSaveStatus(status, message="") {
  state.sessionDraftSaveState = status;
  if (sessionDraftStatus) sessionDraftStatus.textContent = message || ({saving:"Saving…",saved:"Saved just now",error:"Unable to save"}[status] || "");
}

function updateSessionDraftControls() {
  const offered = state.resumableSessionDraft;
  const candidate = offered || state.durableSessionDraft;
  const blocked = state.sessionDraftChecking || state.sessionDraftDecisionBusy || state.sessionDraftConflict || Boolean(offered);
  if (sessionCollectionControls) sessionCollectionControls.disabled = blocked;
  resumeSessionDraftButton?.classList.toggle("hidden", !offered || offered.status !== "in_progress");
  if (resumeSessionDraftButton && offered) resumeSessionDraftButton.textContent = `Resume session${offered.lastSavedAt ? ` — saved ${formatDateTime(offered.lastSavedAt)}` : ""}`;
  discardSessionDraftButton?.classList.toggle("hidden", !candidate || candidate.status !== "in_progress");
  checkSessionDraftButton?.classList.toggle("hidden", !state.sessionDraftChecking && !(state.sessionDraftConflict && offered?.status !== "in_progress"));
  for (const button of [resumeSessionDraftButton,discardSessionDraftButton,checkSessionDraftButton]) if (button) button.disabled = state.sessionDraftDecisionBusy;
}

async function refreshDurableSessionDraftOffer() {
  const clientId = currentClient()?.id;
  const user = state.currentUser;
  state.sessionDraftChecking = true;
  updateSessionDraftControls();
  if (!clientId || !user) return;
  try {
    const { drafts=[] } = await listSessionDrafts(clientId);
    if (currentClient()?.id !== clientId || state.currentUser !== user) return;
    const draft = drafts[0] || null;
    if (!draft && state.sessionDraftConflict) state.durableSessionDraft = null;
    state.resumableSessionDraft = state.durableSessionDraft?.id === draft?.id ? null : draft;
    state.sessionDraftChecking = false;
    state.sessionDraftConflict = state.sessionDraftConflict && Boolean(state.resumableSessionDraft);
    setSessionDraftSaveStatus("", draft && state.resumableSessionDraft ? "An unfinished session exists. Resume it or discard it before collecting a new session." : "");
    updateSessionDraftControls();
  } catch (error) {
    if (currentClient()?.id !== clientId || state.currentUser !== user) return;
    setSessionDraftSaveStatus("error","Unable to check saved sessions. Check again before collecting data.");
    updateSessionDraftControls();
  }
}

async function persistDurableSessionDraft(payload, saveToken) {
  if (state.sessionDraftConflict || state.sessionDraftDecisionBusy || state.sessionDraftChecking) return null;
  setSessionDraftSaveStatus("saving");
  try {
    if (!state.durableSessionDraft) {
      const created = await createSessionDraft(currentClient()?.id || clientSelect.value,payload);
      if (created.resumable) {
        state.resumableSessionDraft = created;
        state.sessionDraftConflict = true;
        if (resumeSessionDraftButton) resumeSessionDraftButton.classList.remove("hidden");
        setSessionDraftSaveStatus("error","An unfinished session exists. Your current entries are preserved. Discard the saved draft to keep these entries, or resume it to replace them.");
        updateSessionDraftControls();
        return null;
      }
      state.durableSessionDraft = created;
    } else {
      state.durableSessionDraft = await updateSessionDraft(state.durableSessionDraft.id,state.durableSessionDraft.revision,payload);
    }
    if (saveToken === state.sessionDraftSaveToken) {
      setSessionDraftSaveStatus("saved",`Saved just now${state.durableSessionDraft.lastSavedAt ? ` (${formatDateTime(state.durableSessionDraft.lastSavedAt)})` : ""}`);
    }
    updateSessionDraftControls();
    return state.durableSessionDraft;
  } catch (error) {
    if (error.status === 409) {
      state.sessionDraftConflict = true;
      state.resumableSessionDraft = error.details?.draft || state.resumableSessionDraft;
      setSessionDraftSaveStatus("error","The saved draft changed. Your current entries are preserved. Review Resume/Discard before continuing.");
      if (resumeSessionDraftButton) resumeSessionDraftButton.classList.remove("hidden");
    } else if (saveToken === state.sessionDraftSaveToken) {
      setSessionDraftSaveStatus("error","Unable to save. Your latest changes are still on this screen.");
    }
    updateSessionDraftControls();
    throw error;
  }
}

function enqueueDurableSessionDraftSave(payload, requestedToken=++state.sessionDraftSaveToken) {
  const saveToken = requestedToken;
  state.sessionDraftSaveQueue = state.sessionDraftSaveQueue.catch(()=>{}).then(() => persistDurableSessionDraft(payload,saveToken));
  return state.sessionDraftSaveQueue;
}

function scheduleDurableSessionDraftSave({ immediate=false }={}) {
  if (state.sessionDraftRestoring || state.sessionDraftConflict || state.sessionDraftChecking || state.sessionDraftDecisionBusy || state.resumableSessionDraft) return;
  setSessionDraftSaveStatus("saving");
  const requestedToken = ++state.sessionDraftSaveToken;
  if (state.sessionDraftDebounceId) window.clearTimeout(state.sessionDraftDebounceId);
  const run = () => {
    state.sessionDraftDebounceId = null;
    void enqueueDurableSessionDraftSave(sessionDraftPayload(),requestedToken).catch(()=>{});
  };
  if (immediate) run();
  else state.sessionDraftDebounceId = window.setTimeout(run,700);
}

async function flushDurableSessionDraft() {
  if (state.sessionDraftDebounceId) {
    window.clearTimeout(state.sessionDraftDebounceId);
    state.sessionDraftDebounceId = null;
    await enqueueDurableSessionDraftSave(sessionDraftPayload());
  }
  await state.sessionDraftSaveQueue;
  return state.durableSessionDraft;
}

function saveSessionDraft(options={}) {
  if (state.sessionDraftRestoring || state.sessionDraftChecking || state.sessionDraftDecisionBusy || state.sessionDraftConflict || state.resumableSessionDraft) return;
  const clientId = clientSelect.value || currentClient()?.id;
  if (!clientId || !form) return;
  const draft = sessionDraftPayload();
  if (!state.durableSessionDraft && !options.forceStart && !hasMeaningfulSessionDraft(draft)) {
    clearSessionDraft(clientId);
    return;
  }
  state.draftCache.session[clientId] = structuredClone(draft);
  scheduleDurableSessionDraftSave(options);
}

function loadSessionDraft(clientId) {
  if (!clientId) return null;
  return structuredClone(state.draftCache.session[clientId] || null);
}

function clearSessionDraft(clientId) {
  if (!clientId) return;
  delete state.draftCache.session[clientId];
}

function restoreSessionDraft() {
  const client = currentClient();
  if (!client || !form) return;
  if (state.skipNextSessionDraftRestore) {
    state.skipNextSessionDraftRestore = false;
    return;
  }
  const draft = loadSessionDraft(client.id);
  if (!draft || !hasMeaningfulSessionDraft(draft)) return;
  Object.entries(draft.fields || {}).forEach(([field, value]) => {
    if (form.elements[field]) form.elements[field].value = value || "";
  });
  if (Array.isArray(draft.programs)) {
    programList.innerHTML = "";
    state.loadedSessionDomainKeys = [];
    draft.programs.forEach((row) => {
      addProgramRow(row.programId, row.targetId, { ...row, __suppressRefresh: true, __allowDuplicateExisting: true });
      const program = clientPrograms().find((item) => item.id === row.programId);
      markSessionDomainLoaded(row.entryMode || "active", program?.domain || "General");
    });
  }
  if (Array.isArray(draft.behaviors)) {
    behaviorList.innerHTML = "";
    draft.behaviors.forEach((row) => addBehaviorRow(row.behaviorId, { ...row, __allowDuplicateExisting: true }));
  }
  formMessage.textContent = "Unsaved session draft restored.";
}

function applyDurableSessionDraftPayload(draft) {
  if (!draft?.payload) return;
  state.sessionDraftRestoring = true;
  try {
    const payload = draft.payload;
    Object.entries(payload.fields || {}).forEach(([field,value]) => { if (form.elements[field]) form.elements[field].value=value ?? ""; });
    programList.innerHTML = "";
    state.loadedSessionDomainKeys = [];
    (payload.programs || []).forEach(values => {
      const row = addProgramRow(values.programId,values.targetId,{...values,__suppressRefresh:true,__allowDuplicateExisting:true});
      if (row) {
        row.responseHistory = Array.isArray(values.responseHistory) ? [...values.responseHistory] : [];
        row.querySelector("[data-undo-response]").disabled = row.responseHistory.length === 0;
      }
    });
    behaviorList.innerHTML = "";
    (payload.behaviors || []).forEach(values => addBehaviorRow(values.behaviorId,{...values,__allowDuplicateExisting:true}));
    renderDomainTabs();refreshTargetAvailability();refreshBehaviorAvailability();
  } finally { state.sessionDraftRestoring=false; }
}

async function resumeDurableSessionDraft() {
  const offered = state.resumableSessionDraft;
  if (!offered || state.sessionDraftDecisionBusy) return;
  if (!window.confirm("Resume this saved session? Any current entries on this screen will be replaced with the saved draft.")) return;
  const user = state.currentUser;
  state.sessionDraftDecisionBusy = true;
  updateSessionDraftControls();
  try {
    const draft = await getSessionDraft(offered.id);
    if (currentClient()?.id !== offered.clientId || state.currentUser !== user) return;
    if (draft.status !== "in_progress") throw new Error("This draft is no longer resumable.");
    if (state.sessionDraftDebounceId) window.clearTimeout(state.sessionDraftDebounceId);
    state.sessionDraftDebounceId = null;
    await state.sessionDraftSaveQueue.catch(()=>{});
    state.durableSessionDraft=draft;state.resumableSessionDraft=null;state.sessionDraftConflict=false;state.sessionDraftChecking=false;
    applyDurableSessionDraftPayload(draft);
    setSessionDraftSaveStatus("saved",`Session resumed — saved ${formatDateTime(draft.lastSavedAt)}`);
  } catch (error) { setSessionDraftSaveStatus("error","Unable to resume the saved session. Check saved sessions again."); state.sessionDraftChecking=true; }
  finally { state.sessionDraftDecisionBusy=false; updateSessionDraftControls(); }
}

async function discardDurableSessionDraft() {
  const offered = state.resumableSessionDraft || state.durableSessionDraft;
  if (!offered || state.sessionDraftDecisionBusy) return;
  if (!window.confirm("Discard this unfinished session draft? Data collected in this draft will no longer be resumable.")) return;
  // A conflict may concern a different draft/revision than the entries still on screen.
  const preserveCurrentEntries = Boolean(state.resumableSessionDraft);
  const savePreservedEntries = state.sessionDraftConflict;
  const user = state.currentUser;
  state.sessionDraftDecisionBusy = true;
  updateSessionDraftControls();
  if (state.sessionDraftDebounceId) window.clearTimeout(state.sessionDraftDebounceId);
  state.sessionDraftDebounceId = null;
  try {
    await state.sessionDraftSaveQueue.catch(()=>{});
    await discardSessionDraft(offered.id,offered.revision);
    if (currentClient()?.id !== offered.clientId || state.currentUser !== user) return;
    state.durableSessionDraft=null;state.resumableSessionDraft=null;state.sessionDraftConflict=false;
    clearSessionDraft(offered.clientId);
    if (!preserveCurrentEntries) {
      form.reset();
      clientSelect.value=offered.clientId;
      form.elements.date.value=dateInputValue();
      syncSettingFromClient();
      applyDurableSessionDraftPayload({payload:{programs:[],behaviors:[]}});
    }
    state.sessionDraftDecisionBusy=false;
    if (savePreservedEntries) saveSessionDraft({immediate:true,forceStart:true});
    setSessionDraftSaveStatus("",preserveCurrentEntries ? "Saved draft discarded. Your current entries remain on screen; continue to save them as a new session." : "Draft discarded. You can start a new session.");
  } catch (error) {
    if (error.status === 409) {
      state.resumableSessionDraft=error.details?.draft || offered;
      state.sessionDraftConflict=true;
    }
    setSessionDraftSaveStatus("error","Draft was not discarded. Your entries remain on screen. The saved draft may have changed; review it before confirming again.");
  } finally { state.sessionDraftDecisionBusy=false; updateSessionDraftControls(); }
}

function hasMeaningfulSessionDraft(draft) {
  if (!draft) return false;
  const fields = draft.fields || {};
  const meaningfulFieldValues = [
    fields.therapist,
    fields.startTime,
    fields.endTime,
    fields.notes,
    fields.barrierText,
    fields.providerSignature,
    fields.providerCredential
  ].some((value) => String(value || "").trim());
  if (meaningfulFieldValues) return true;

  const meaningfulProgramRows = (draft.programs || []).some((row) => {
    if (normalizeSkillDataCollectionType(row.dataCollectionType) === "frequency") {
      return row.frequency != null && row.frequency !== ""
        || String(row.promptLevel || "independent") !== "independent"
        || String(row.phase || "intervention") !== "intervention";
    }
    const trials = Number(row.trials ?? 0);
    const correct = Number(row.correct ?? 0);
    const incorrect = Number(row.incorrect ?? 0);
    return (
      trials !== 0
      || correct !== 0
      || incorrect !== 0
      || String(row.promptLevel || "independent") !== "independent"
      || String(row.phase || "intervention") !== "intervention"
    );
  });
  if (meaningfulProgramRows) return true;

  const meaningfulBehaviorRows = (draft.behaviors || []).some((row) => (
    Number(row.frequency || 0) > 0
    || String(row.duration || "").trim()
    || String(row.intensity || "").trim()
    || Boolean(row.phase)
  ));
  if (meaningfulBehaviorRows) return true;

  return (draft.programs || []).length > sessionPreloadLimits.activePrograms + sessionPreloadLimits.maintenancePrograms
    || (draft.behaviors || []).length > sessionPreloadLimits.behaviors;
}

function syncClientProfileForm() {
  const client = currentClient();
  clientProfileForm.querySelectorAll("input, select, textarea, button").forEach((field) => {
    field.disabled = !client;
  });
  deleteClientButton.classList.toggle("hidden", !canEditAdmin());
  deleteClientButton.disabled = !client || !canEditAdmin();
  clientAdminToolbar?.classList.toggle("hidden", !canEditAdmin());
  document.querySelectorAll("[data-admin-only]").forEach((section) => {
    section.classList.toggle("hidden", !canEditAdmin());
  });
  syncAdminAgencyControls();
  if (!client) {
    closeServiceLocationEditor();
    renderClientServiceLocations();
    renderAuthorizationUsage();
    document.getElementById("authorization-message").textContent = "";
    return;
  }
  managementClientSelect.value = client.id;
  clientProfileForm.elements.status.value = client.status === "archived" ? "archived" : "active";
  clientProfileForm.elements.name.value = client.name || "";
  clientProfileForm.elements.dob.value = client.dob || "";
  clientProfileForm.elements.defaultSetting.value = client.defaultSetting || "";
  clientProfileForm.elements.caregivers.value = client.profile?.caregivers || client.caregivers || "";
  clientProfileForm.elements.school.value = client.profile?.school || client.school || "";
  clientProfileForm.elements.diagnosis.value = client.profile?.diagnosis || client.diagnosis || "Autism Spectrum Disorder";
  clientProfileForm.elements.communication.value = client.profile?.communication || "";
  clientProfileForm.elements.profileNotes.value = client.profile?.notes || client.profileNotes || "";
  clientProfileForm.elements.masteryThresholdPercent.value = client.profile?.masteryCriteria?.thresholdPercent || 90;
  clientProfileForm.elements.masteryConsecutiveSessions.value = client.profile?.masteryCriteria?.consecutiveSessions || 2;
  clientProfileForm.elements.stagnantConsecutiveSessions.value = client.profile?.masteryCriteria?.stagnantConsecutiveSessions || 3;
  clientProfileForm.elements.stagnantMinimumGain.value = client.profile?.masteryCriteria?.stagnantMinimumGain || 5;
  syncAuthorizationFields(client);
  clientProfileForm.elements.assessmentType.value = client.profile?.assessment?.type || "";
  clientProfileForm.elements.assessmentDate.value = client.profile?.assessment?.date || "";
  clientProfileForm.elements.assessmentConductedBy.value = client.profile?.assessment?.conductedBy || "";
  clientProfileForm.elements.assessmentNotes.value = client.profile?.assessment?.notes || "";
  clientProfileForm.elements.assessmentFile.value = "";
  if (state.editingServiceLocationId && !storedClientServiceLocations(client).some((item) => item.id === state.editingServiceLocationId)) {
    closeServiceLocationEditor();
  }
  renderClientServiceLocations();
  renderAuthorizationUsage();
}

function syncIntakeInterviewForm() {
  const client = currentClient();
  if (!intakeForm) return;
  intakeForm.querySelectorAll("input, select, textarea, button").forEach((field) => {
    field.disabled = !client;
  });
  if (!client) {
    if (intakeSummary) intakeSummary.innerHTML = "";
    return;
  }
  intakeClientSelect.value = client.id;
  const interview = client.profile?.intakeInterview || {};
  Object.entries(interview).forEach(([key, value]) => {
    if (intakeForm.elements[key]) intakeForm.elements[key].value = value || "";
  });
  Object.keys(readIntakeInterviewForm()).forEach((key) => {
    if (intakeForm.elements[key] && !(key in interview)) intakeForm.elements[key].value = "";
  });
  const draft = loadIntakeDraft(client.id);
  if (draft) {
    Object.entries(draft).forEach(([key, value]) => {
      if (intakeForm.elements[key]) intakeForm.elements[key].value = value || "";
    });
    intakeMessage.textContent = "Unsaved intake draft restored.";
  }
  updateVbMappVisibility();
  if (intakeSummary) {
    intakeSummary.innerHTML = `
      <div><strong>${client.name}</strong><span>Client</span></div>
      <div><strong>${interview.interviewDate ? formatDate(interview.interviewDate) : "Not saved"}</strong><span>Interview date</span></div>
      <div><strong>${interview.interviewedBy || "Not entered"}</strong><span>Interviewed by</span></div>
    `;
  }
}

function updateVbMappVisibility() {
  const selectedLevel = Number(intakeVbMappLevelSelect?.value || 0);
  document.querySelectorAll("[data-vbmapp-section]").forEach((section) => {
    const level = Number(section.dataset.vbmappSection || 0);
    const shouldHide = selectedLevel > 0 && level > selectedLevel;
    section.classList.toggle("hidden", shouldHide);
    section.hidden = shouldHide;
  });
}

async function handleIntakeSubmit(event) {
  event.preventDefault();
  intakeMessage.textContent = "";
  const client = currentClient();
  if (!client) return;
  try {
    const updated = await updateClientProfile(client.id, {
      ...currentClientProfilePayload(client),
      intakeInterview: readIntakeInterviewForm()
    });
    replaceClient(updated);
    clearIntakeDraft(client.id);
    applyIntakeInterviewToReport(true);
    render();
    intakeMessage.textContent = "Intake interview saved and report narrative refreshed.";
  } catch (error) {
    intakeMessage.textContent = error.message;
  }
}

async function handleParentTrainingSubmit(event) {
  event.preventDefault();
  parentMessage.textContent = "";

  try {
    const payload = buildParentTrainingPayload();
    const client = currentClient();
    if (client) {
      const updatedClient = await updateClientProfile(client.id, {
        ...currentClientProfilePayload(client),
        parentTrainingGoals: parentTrainingGoalsFromRows()
      });
      replaceClient(updatedClient);
    }
    payload.soapNote = generateParentTrainingNote(payload, lookups());
    const saved = await createSession(payload);
    state.selectedSessionId = saved.id;
    parentMessage.textContent = "97156 SOAP note generated and parent training session saved.";
    await refreshDataAndCurrentViewSessions();
    preloadParentRows();
    render();
  } catch (error) {
    parentMessage.textContent = error.message;
  }
}

function buildParentTrainingPayload() {
  const values = new FormData(parentTrainingForm);
  const parentGoals = [...parentGoalList.querySelectorAll('.parent-goal-row[data-parent-goal-editable="true"]')]
    .map((row) => normalizeParentGoal(readDataRow(row)));
  if (!parentGoals.length) throw new Error("At least one parent training goal is required.");
  return {
    clientId: clientSelect.value,
    date: values.get("date"),
    therapist: values.get("bcba"),
    startTime: values.get("startTime"),
    endTime: values.get("endTime"),
    setting: values.get("setting"),
    caregiverPresent: true,
    caregiverTraining: true,
    affect: "engaged",
    transitions: "typical",
    barriers: "none",
    barrierText: "",
    notes: values.get("notes"),
    serviceType: "parent-training",
    parentTraining: {
      caregiverName: values.get("caregiverName"),
      trainingFocus: values.get("trainingFocus")
    },
    parentGoals,
    providerSignature: values.get("providerSignature"),
    providerCredential: values.get("providerCredential"),
    programs: [],
    behaviors: []
  };
}

function normalizeParentGoal(goal) {
  const opportunities = Number(goal.opportunities || 0);
  const independent = Number(goal.independent || 0);
  const prompted = Number(goal.prompted || 0);
  const denominator = opportunities || independent + prompted;
  return {
    ...(goal.id ? { id: String(goal.id) } : {}),
    ...(goal.parentTrainingGoalId ? { parentTrainingGoalId: String(goal.parentTrainingGoalId) } : {}),
    ...(goal.goalId ? { goalId: String(goal.goalId) } : {}),
    ...(goal.targetId ? { targetId: String(goal.targetId) } : {}),
    goalName: goal.goalName?.trim() || "Parent training goal",
    targetName: goal.targetName?.trim() || "Caregiver target",
    opportunities,
    independent,
    prompted,
    promptLevel: goal.promptLevel || "verbal",
    fidelity: denominator > 0 ? Math.round((independent / denominator) * 100) : 0,
    ...(["active", "mastered"].includes(String(goal.status || "").toLowerCase()) ? { status: String(goal.status).toLowerCase() } : {}),
    ...(goal.masteredDate ? { masteredDate: String(goal.masteredDate) } : {}),
    ...(goal.masteredAt ? { masteredAt: String(goal.masteredAt) } : {}),
    ...(typeof goal.mastered === "boolean" ? { mastered: goal.mastered } : {}),
    ...(typeof goal.active === "boolean" ? { active: goal.active } : {})
  };
}

function generateParentTrainingNote(session, lookups) {
  const clientName = lookups.clientName(session.clientId);
  const parentGoals = session.parentGoals || [];
  const goalText = parentGoals.length
    ? parentGoals.map((goal) => `${goal.goalName} - ${goal.targetName}: ${goal.fidelity}% caregiver fidelity (${goal.independent}/${goal.opportunities || goal.independent + goal.prompted} independent), prompt level ${goal.promptLevel}`).join("; ")
    : "No parent training goal data were collected.";
  const averageFidelity = parentGoals.length
    ? Math.round(parentGoals.reduce((sum, goal) => sum + Number(goal.fidelity || 0), 0) / parentGoals.length)
    : 0;
  return [
    `S: ${session.therapist} completed a parent training session for ${clientName} on ${formatDate(session.date)} from ${session.startTime} to ${session.endTime} in the ${session.setting} setting. Caregiver trained: ${session.parentTraining?.caregiverName || "caregiver"}. Training focus was ${session.parentTraining?.trainingFocus || "caregiver training"}.`,
    "",
    `O: Parent training goal data: ${goalText}.${session.notes ? ` Session note: ${session.notes}` : ""}`,
    "",
    `A: Caregiver training was completed with direct BCBA coaching. Average caregiver fidelity during the session was ${averageFidelity}%. Parent training goals should be reviewed separately from client skill-acquisition programming.`,
    "",
    `P: Continue caregiver coaching on ${session.parentTraining?.trainingFocus || "current treatment goals"}. Continue updating goals and targets as caregiver performance, client progress, and behavior data indicate.`,
    "",
    signatureBlock(session.providerSignature, session.providerCredential, session.date)
  ].join("\n");
}

function buildSessionPayload() {
  const values = new FormData(form);
  const targets = [...programList.querySelectorAll(".program-row")].map((row) => normalizeTarget(readDataRow(row)));
  const behaviors = [...behaviorList.querySelectorAll(".behavior-row")].map((row) => normalizeBehavior(readDataRow(row)));
  const duplicates = duplicateTargetNames(targets);
  if (duplicates.length) {
    throw new Error(`Each target can only appear once per session. Remove duplicate: ${duplicates.join(", ")}.`);
  }
  const duplicateBehaviors = duplicateBehaviorNames(behaviors);
  if (duplicateBehaviors.length) {
    throw new Error(`Each behavior can only appear once per session. Remove duplicate: ${duplicateBehaviors.join(", ")}.`);
  }
  return {
    clientId: values.get("clientId"),
    date: values.get("date"),
    therapist: values.get("therapist"),
    startTime: values.get("startTime"),
    endTime: values.get("endTime"),
    setting: values.get("setting"),
    caregiverPresent: values.get("caregiverPresent") === "true",
    caregiverTraining: values.get("caregiverTraining") === "true",
    affect: values.get("affect"),
    transitions: values.get("transitions"),
    barriers: values.get("barriers"),
    barrierText: values.get("barrierText"),
    notes: values.get("notes"),
    providerSignature: values.get("providerSignature"),
    providerCredential: values.get("providerCredential"),
    programs: groupTargetsByProgram(targets),
    behaviors
  };
}

function behaviorEntriesForSession(session) {
  return dedupeBehaviorEntries(session.behaviors || []);
}

function readDataRow(row) {
  return [...row.querySelectorAll("[data-field]")].reduce((data, field) => {
    data[field.dataset.field] = field.value;
    return data;
  }, {});
}

function normalizeTarget(target) {
  const dataCollectionType = normalizeSkillDataCollectionType(target.dataCollectionType);
  if (dataCollectionType === "frequency") {
    return {
      programId: target.programId,
      targetId: target.targetId,
      dataCollectionType,
      frequency: graphNumericValue(target.frequency),
      promptLevel: target.promptLevel,
      phase: target.phase === "baseline" ? "baseline" : "intervention"
    };
  }
  const trials = graphNumericValue(target.trials);
  const correct = graphNumericValue(target.correct);
  const incorrect = graphNumericValue(target.incorrect);
  return {
    programId: target.programId,
    targetId: target.targetId,
    dataCollectionType,
    trials,
    correct,
    incorrect,
    promptLevel: target.promptLevel,
    phase: target.phase === "baseline" ? "baseline" : "intervention",
    independence: skillObservationValue({ trials, correct, incorrect }, "percent_correct")
  };
}

function groupTargetsByProgram(targets) {
  return targets.reduce((programs, target) => {
    let program = programs.find((item) => item.programId === target.programId);
    if (!program) {
      program = { programId: target.programId, targets: [] };
      programs.push(program);
    }
    program.targets.push({
      targetId: target.targetId,
      dataCollectionType: target.dataCollectionType,
      trials: target.trials,
      correct: target.correct,
      incorrect: target.incorrect,
      frequency: target.frequency,
      promptLevel: target.promptLevel,
      phase: target.phase,
      independence: target.independence
    });
    return programs;
  }, []);
}

function normalizeBehavior(behavior) {
  return {
    behaviorId: behavior.behaviorId,
    frequency: Number(behavior.frequency || 0),
    duration: behavior.duration || "",
    intensity: behavior.intensity || "",
    phase: normalizeBehaviorPhase(behavior.phase),
    ...(documentedBehaviorPhase(behavior) === "intervention" && { phaseDocumented: true })
  };
}

function resetRows() {
  preloadTargetRows();
  preloadBehaviorRows();
  preloadParentRows();
}

function render() {
  const availableClients = workflowClients();
  const selectedClientId = availableClients.find((client) => client.id === state.activeClientId)?.id
    || availableClients[0]?.id
    || state.clients[0]?.id
    || "";
  state.activeClientId = selectedClientId;
  populateSelect(workspaceClientSelect, availableClients, selectedClientId);
  populateSelect(clientSelect, availableClients, selectedClientId);
  populateSelect(managementClientSelect, state.clients, selectedClientId);
  populateSelect(bcbaClientSelect, availableClients, selectedClientId);
  populateSelect(parentClientSelect, availableClients, selectedClientId);
  populateSelect(intakeClientSelect, availableClients, selectedClientId);
  populateDomainSelect(addProgramForm.elements.programDomain, addProgramForm.elements.programDomain.value || clientDomains()[0]);
  syncSettingFromClient();
  // Durable 97153 drafts are offered explicitly after authorization is restored.
  syncBcbaSessionDefaults();
  syncParentTrainingDefaults();
  syncClientProfileForm();
  syncIntakeInterviewForm();
  syncFunderReportDraftForClient();
  renderClientManagementSummary();
  renderClientDocuments();
  renderClientAssignments();
  renderSummary();
  renderWorkflowBoard();
  renderSoapSummary();
  renderDomainTabs();
  renderGraphsSummary();
  renderHistoricalImport();
  renderReportSummary();
  renderPlanReview();
  renderParentSummary();
  renderRbtFidelityRows();
  render97151Note();
  render97155Note();
  renderHistory();
  renderNote();
  renderAuditFilters();
  renderAuditLog();
  renderDataHealth();
  renderUsers();
  renderScheduleAccessControls();
  renderSchedule();
  if (currentView() === "report") renderFunderReportPreview();
}

function syncBcbaSessionDefaults() {
  const client = currentClient();
  bcbaSessionForm.elements.clientId.value = client?.id || "";
  if (client && !bcbaSessionForm.elements.setting.value) {
    bcbaSessionForm.elements.setting.value = client.defaultSetting;
  }
  syncRbtSupervisionProviderOptions();
}

function syncRbtSupervisionProviderOptions() {
  if (!rbtSupervisionUserSelect) return;
  const selected = rbtSupervisionUserSelect.value;
  const rbts = state.clientAssignments
    .map((assignment) => assignment.provider)
    .filter((provider) => provider?.role === "rbt" && provider.active !== false);
  rbtSupervisionUserSelect.innerHTML = rbts.length
    ? `<option value="">Select assigned RBT</option>${rbts.map((provider) => (
        `<option value="${escapeHtml(provider.id)}">${escapeHtml(provider.name)}</option>`
      )).join("")}`
    : '<option value="">No assigned RBTs available</option>';
  if (rbts.some((provider) => provider.id === selected)) rbtSupervisionUserSelect.value = selected;
  rbtSupervisionUserSelect.disabled = bcbaSessionForm.elements.rbtPresent.value !== "true" || !rbts.length;
}

function syncParentTrainingDefaults() {
  const client = currentClient();
  parentTrainingForm.elements.clientId.value = client?.id || "";
  if (client && !parentTrainingForm.elements.setting.value) {
    parentTrainingForm.elements.setting.value = client.defaultSetting;
  }
}

function currentHistoricalImportDataType() {
  return historicalImportDataTypeSelect?.value || "skill";
}

function historicalImportMeasurementOptions(dataType = currentHistoricalImportDataType()) {
  if (dataType === "behavior") {
    return [
      { id: "frequency", name: "Frequency" },
      { id: "duration", name: "Duration" },
      { id: "rate", name: "Rate" },
      { id: "percentage", name: "Percentage" }
    ];
  }
  if (dataType === "caregiver_training") return [{ id: "fidelity", name: "Fidelity" }];
  return [{ id: "percentage", name: "Percentage / Independence" }];
}

function currentHistoricalImportMeasurementType() {
  const options = historicalImportMeasurementOptions();
  return historicalImportMeasurementTypeSelect?.value || options[0]?.id || "percentage";
}

function populateHistoricalImportMeasurementSelect(reset = false) {
  if (!historicalImportMeasurementTypeSelect) return;
  const options = historicalImportMeasurementOptions();
  const current = !reset && options.some((option) => option.id === historicalImportMeasurementTypeSelect.value)
    ? historicalImportMeasurementTypeSelect.value
    : options[0]?.id;
  historicalImportMeasurementTypeSelect.innerHTML = options.map((option) => (
    `<option value="${escapeHtml(option.id)}" ${option.id === current ? "selected" : ""}>${escapeHtml(option.name)}</option>`
  )).join("");
}

function skillImportOptions() {
  return clientPrograms().flatMap((program) => (
    (program.targets || []).map((target) => ({
      id: JSON.stringify([program.id, target.id]),
      targetId: target.id,
      programId: program.id,
      domain: program.domain || "General",
      goal: program.name,
      target: target.name,
      label: `${program.name} - ${target.name} (${program.domain || "General"})`
    }))
  ));
}

function behaviorImportOptions() {
  return clientBehaviors().map((behavior) => ({
    id: behavior.id,
    label: behavior.name
  }));
}

function caregiverImportOptions() {
  return currentParentTrainingGoals().map((goal) => ({
    id: `${goal.goalName}::${goal.targetName}`,
    goal: goal.goalName,
    target: goal.targetName,
    label: `${goal.goalName} - ${goal.targetName}`
  }));
}

function findSkillImportOption(targetId = "") {
  return skillImportOptions().find((option) => option.id === targetId) || null;
}

function findBehaviorImportOption(behaviorId = "") {
  return behaviorImportOptions().find((option) => option.id === behaviorId) || null;
}

function findCaregiverImportOption(compositeId = "") {
  return caregiverImportOptions().find((option) => option.id === compositeId) || null;
}

function historicalImportReferenceOptions(dataType = currentHistoricalImportDataType()) {
  if (dataType === "behavior") return behaviorImportOptions();
  if (dataType === "caregiver_training") return caregiverImportOptions();
  return skillImportOptions();
}

function populateHistoricalImportReferenceSelect() {
  if (!historicalImportReferenceSelect) return;
  const options = historicalImportReferenceOptions();
  const current = options.some((option) => option.id === historicalImportReferenceSelect.value)
    ? historicalImportReferenceSelect.value
    : options[0]?.id;
  historicalImportReferenceSelect.innerHTML = options.map((option) => (
    `<option value="${escapeHtml(option.id)}" ${option.id === current ? "selected" : ""}>${escapeHtml(option.label)}</option>`
  )).join("");
}

function currentHistoricalImportReference() {
  const dataType = currentHistoricalImportDataType();
  const referenceId = historicalImportReferenceSelect?.value || "";
  if (dataType === "behavior") return findBehaviorImportOption(referenceId);
  if (dataType === "caregiver_training") return findCaregiverImportOption(referenceId);
  return findSkillImportOption(referenceId);
}

function currentHistoricalImportReferenceLabel() {
  const reference = currentHistoricalImportReference();
  if (!reference) return "No target selected";
  if (currentHistoricalImportDataType() === "behavior") return reference.label;
  if (currentHistoricalImportDataType() === "caregiver_training") return `${reference.goal} - ${reference.target}`;
  return `${reference.goal} - ${reference.target}`;
}

function historicalImportValueLabel(measurementType = currentHistoricalImportMeasurementType()) {
  return {
    frequency: "Frequency",
    duration: "Duration",
    rate: "Rate",
    percentage: "Percentage",
    fidelity: "Fidelity",
    percentage_independence: "Percentage / Independence"
  }[measurementType] || "Value";
}

function blankHistoricalImportRow(dataType = currentHistoricalImportDataType()) {
  const today = dateInputValue();
  const client = currentClient();
  return {
    id: crypto.randomUUID(),
    date: today,
    value: "",
    denominator: dataType === "caregiver_training" ? "10" : "",
    phase: "",
    setting: client?.defaultSetting || "",
    notes: ""
  };
}

function ensureHistoricalImportRows() {
  if (state.historicalImportRows.length) return;
  state.historicalImportRows = [blankHistoricalImportRow()];
}

function renderHistoricalImportRows() {
  if (!historicalImportRows) return;
  ensureHistoricalImportRows();
  const dataType = currentHistoricalImportDataType();
  const measurementType = currentHistoricalImportMeasurementType();
  const measurementLabel = historicalImportValueLabel(measurementType);
  historicalImportRows.innerHTML = state.historicalImportRows.map((row) => `
    <tr data-historical-row="${escapeHtml(row.id)}">
      <td><input type="date" data-import-field="date" value="${escapeHtml(row.date || "")}"></td>
      <td><input type="number" min="0" step="0.01" data-import-field="value" value="${escapeHtml(row.value ?? "")}" placeholder="${escapeHtml(measurementLabel)}"></td>
      <td>
        <strong>${escapeHtml(measurementLabel)}</strong>
        ${dataType === "behavior" ? "" : `<input type="number" min="1" step="1" data-import-field="denominator" value="${escapeHtml(row.denominator || "")}" placeholder="Denominator">`}
      </td>
      <td>
        <select data-import-field="phase">
          <option value="" ${!row.phase ? "selected" : ""}>${dataType === "behavior" ? "Unknown" : "Auto"}</option>
          <option value="baseline" ${row.phase === "baseline" ? "selected" : ""}>Baseline</option>
          <option value="intervention" ${row.phase === "intervention" ? "selected" : ""}>Treatment</option>
        </select>
      </td>
      <td><input type="text" data-import-field="setting" value="${escapeHtml(row.setting || "")}" placeholder="home, clinic, school"></td>
      <td><textarea rows="2" data-import-field="notes" placeholder="Historical source notes">${escapeHtml(row.notes || "")}</textarea></td>
      <td><button type="button" class="danger-button" data-import-remove="${escapeHtml(row.id)}">Remove</button></td>
    </tr>
  `).join("");
}

function historicalImportRowsToPayload() {
  const dataType = currentHistoricalImportDataType();
  const measurementType = currentHistoricalImportMeasurementType();
  const reference = currentHistoricalImportReference();
  return state.historicalImportRows.map((row) => {
    if (dataType === "skill") {
      return {
        date: row.date,
        dataType,
        domain: reference?.domain || "",
        goal: reference?.goal || "",
        target: reference?.target || "",
        programId: reference?.programId || "",
        targetId: reference?.targetId || "",
        measurementType,
        value: row.value,
        denominator: row.denominator,
        phase: row.phase,
        setting: row.setting,
        notes: row.notes,
        rowNumber: row.rowNumber || ""
      };
    }
    if (dataType === "behavior") {
      return {
        date: row.date,
        dataType,
        goal: reference?.label || "",
        target: reference?.label || "",
        targetId: reference?.id || "",
        inferredMeasurementHeader: row.inferredMeasurementHeader,
        measurementType,
        value: row.value,
        phase: row.phase,
        setting: row.setting,
        notes: row.notes,
        rowNumber: row.rowNumber || ""
      };
    }
    return {
      date: row.date,
      dataType,
      goal: reference?.goal || "",
      target: reference?.target || "",
      measurementType,
      value: row.value,
      denominator: row.denominator,
      phase: row.phase,
      setting: row.setting,
      notes: row.notes,
      rowNumber: row.rowNumber || ""
    };
  });
}

function renderHistoricalImportSummary() {
  if (!historicalImportSummary) return;
  const preview = state.historicalImportPreview;
  if (currentHistoricalImportDataType() === "behavior") {
    const headers = [...new Set(state.historicalImportRows.map(row => row.inferredMeasurementHeader || "Manual entry"))];
    historicalImportSummary.innerHTML = `
      <div><strong>${escapeHtml(currentHistoricalImportReferenceLabel())}</strong><span>Behavior</span></div>
      <div><strong>${escapeHtml(historicalImportValueLabel())}</strong><span>Selected measurement</span></div>
      <div><strong>${escapeHtml(headers.join(", "))}</strong><span>CSV measurement header</span></div>
      <div><strong>${state.historicalImportRows.length}</strong><span>Observations staged</span></div>
      ${preview ? `<div><strong>${preview.summary.importableRows}</strong><span>Ready to import</span></div>
        <div><strong>${preview.summary.errorRows}</strong><span>Rows with errors</span></div>
        <div><strong>${preview.summary.warningRows}</strong><span>Rows with warnings</span></div>` : ""}`;
    return;
  }
  if (!preview) {
    historicalImportSummary.innerHTML = `
      <div><strong>${state.historicalImportRows.length}</strong><span>Rows staged</span></div>
      <div><strong>${escapeHtml(currentHistoricalImportReferenceLabel())}</strong><span>Selected target</span></div>
      <div><strong>${(state.historicalImportBatches || []).filter((batch) => batch.clientId === currentClient()?.id && batch.status === "committed").length}</strong><span>Committed batches</span></div>
    `;
    return;
  }
  historicalImportSummary.innerHTML = `
    <div><strong>${preview.summary.totalRows}</strong><span>Rows reviewed</span></div>
    <div><strong>${preview.summary.importableRows}</strong><span>Rows ready to import</span></div>
    <div><strong>${preview.summary.warningRows}</strong><span>Rows with warnings</span></div>
    <div><strong>${preview.summary.errorRows}</strong><span>Rows with errors</span></div>
    <div><strong>${escapeHtml(currentHistoricalImportReferenceLabel())}</strong><span>Selected target</span></div>
  `;
}

function renderHistoricalImportPreview() {
  if (!historicalImportPreviewTable) return;
  const preview = state.historicalImportPreview;
  if (!preview) {
    historicalImportPreviewTable.innerHTML = '<p class="muted">Preview staged rows to review validation, warnings, duplicates, and commit actions.</p>';
    return;
  }
  historicalImportPreviewTable.innerHTML = `
    ${preview.summary.measurementConflict ? '<p role="alert">Import blocked. Resolve measurement conflicts before saving any rows.</p>' : ""}
    <p><strong>Selected ${currentHistoricalImportDataType() === "behavior" ? "Behavior" : currentHistoricalImportDataType() === "caregiver_training" ? "Caregiver Target" : "Skill Target"}:</strong> ${escapeHtml(currentHistoricalImportReferenceLabel())}</p>
    <div class="report-table-wrap">
      <table class="fade-plan-table">
        <thead>
          <tr>
            <th>Row</th>
            <th>Date</th>
            <th>Value</th>
            <th>Status</th>
            <th>Warnings / errors</th>
          </tr>
        </thead>
        <tbody>
          ${preview.rows.map((row) => {
            const issueBadges = [
              ...row.errors.map((message) => `<div class="import-badge import-badge--error">${escapeHtml(message)}</div>`),
              ...row.warnings.map((message) => `<div class="import-badge import-badge--warning">${escapeHtml(message)}</div>`)
            ].join(" ");
            const statusLabel = row.errors.length
              ? "Error"
              : row.commitAction === "skip"
                ? "Duplicate skipped"
                : row.commitAction === "update"
                  ? "Replace duplicate"
                  : preview.summary.measurementConflict ? "Blocked" : "Ready";
            return `
              <tr>
                <td>${row.rowNumber}</td>
                <td>${escapeHtml(formatDate(row.raw.date))}</td>
                <td>${escapeHtml(row.raw.value)}</td>
                <td><span class="import-badge ${row.errors.length ? "import-badge--error" : row.commitAction === "skip" ? "import-badge--warning" : "import-badge--success"}">${escapeHtml(statusLabel)}</span></td>
                <td>${issueBadges || '<span class="muted">No issues detected.</span>'}</td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function renderHistoricalImportBatches() {
  if (!historicalImportBatches) return;
  const clientId = currentClient()?.id;
  const batches = (state.historicalImportBatches || []).filter((batch) => batch.clientId === clientId);
  if (!batches.length) {
    historicalImportBatches.innerHTML = '<p class="muted">No historical import batches have been saved for this client yet.</p>';
    return;
  }
  historicalImportBatches.innerHTML = `
    <div class="report-table-wrap">
      <table class="fade-plan-table">
        <thead>
          <tr>
            <th>Imported</th>
            <th>Type</th>
            <th>Rows</th>
            <th>Results</th>
            <th>Status</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          ${batches.map((batch) => `
            <tr>
              <td>${escapeHtml(formatDate(batch.importedAt))}<br><span class="muted">${escapeHtml(batch.importedByName || "")}</span></td>
              <td>${escapeHtml(capitalize(batch.dataType.replace(/_/g, " ")))}</td>
              <td>${Number(batch.rowCount || 0)}</td>
              <td>
                Created ${Number(batch.resultCounts?.created || 0)}<br>
                Updated ${Number(batch.resultCounts?.updated || 0)}<br>
                Skipped ${Number(batch.resultCounts?.skipped || 0)}
              </td>
              <td>${escapeHtml(capitalize(batch.status || "committed"))}</td>
              <td>${batch.status === "committed" ? `<button type="button" class="secondary-button" data-import-rollback="${escapeHtml(batch.id)}">Rollback batch</button>` : ""}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function renderHistoricalImport() {
  if (!historicalImportForm) return;
  const availableClients = workflowClients();
  populateSelect(historicalImportClientSelect, availableClients, state.activeClientId);
  populateHistoricalImportMeasurementSelect();
  populateHistoricalImportReferenceSelect();
  ensureHistoricalImportRows();
  renderHistoricalImportRows();
  renderHistoricalImportSummary();
  renderHistoricalImportPreview();
  renderHistoricalImportBatches();
}

function currentParentTrainingGoals() {
  return structuredClone(currentClient()?.profile?.parentTrainingGoals || []);
}

function currentMasteryCriteria() {
  return {
    thresholdPercent: Number(currentClient()?.profile?.masteryCriteria?.thresholdPercent || 90),
    consecutiveSessions: Number(currentClient()?.profile?.masteryCriteria?.consecutiveSessions || 2),
    stagnantConsecutiveSessions: Number(currentClient()?.profile?.masteryCriteria?.stagnantConsecutiveSessions || 3),
    stagnantMinimumGain: Number(currentClient()?.profile?.masteryCriteria?.stagnantMinimumGain || 5)
  };
}

function parentGoalSessionHistory(goal) {
  const normalizedGoal = normalizeParentGoal(goal);
  return currentSessions()
    .filter((session) => session.serviceType === "parent-training")
    .map((session) => {
      const match = (session.parentGoals || []).find((item) => (
        normalizeParentGoal(item).goalName === normalizedGoal.goalName
        && normalizeParentGoal(item).targetName === normalizedGoal.targetName
      ));
      return match ? { session, goal: normalizeParentGoal(match) } : null;
    })
    .filter(Boolean)
    .sort((a, b) => {
      const aValue = `${a.session.date}T${a.session.startTime || "00:00"}`;
      const bValue = `${b.session.date}T${b.session.startTime || "00:00"}`;
      return bValue.localeCompare(aValue);
    });
}

function parentGoalReview(goal) {
  const criteria = currentMasteryCriteria();
  const sessions = parentGoalSessionHistory(goal);
  const currentScore = Number(goal.fidelity || 0);
  if (!sessions.length) {
    return {
      state: "none",
      className: "",
      message: ""
    };
  }

  const fidelitySessions = sessions.map((item) => ({
    session: item.session,
    entry: { independence: Number(item.goal.fidelity || 0) }
  }));
  const base = stagnantReviewForTarget(criteria, fidelitySessions, {
    state: "none",
    threshold: criteria.thresholdPercent,
    consecutiveSessions: criteria.consecutiveSessions,
    matchedDates: [],
    previewScores: fidelitySessions.slice(0, criteria.consecutiveSessions).map(({ entry }) => Number(entry.independence || 0)).reverse()
  });
  const masteryWindow = findMasteryWindow(fidelitySessions, criteria.consecutiveSessions, criteria.thresholdPercent);
  const recentScores = fidelitySessions.slice(0, criteria.consecutiveSessions).map(({ entry }) => Number(entry.independence || 0));
  const nearThreshold = recentScores.length >= criteria.consecutiveSessions
    && recentScores.every((score) => score >= Math.max(criteria.thresholdPercent - 10, 0));
  const averageScore = recentScores.length
    ? Math.round(recentScores.reduce((sum, score) => sum + score, 0) / recentScores.length)
    : currentScore;
  const stateValue = masteryWindow
    ? "mastered"
    : base.state === "stagnant"
      ? "stagnant"
      : nearThreshold && averageScore >= criteria.thresholdPercent - 5
        ? "close"
        : "none";

  if (stateValue === "mastered") {
    return {
      state: stateValue,
      className: "mastered-target",
      message: `
        <div class="mastery-review-hint mastery-review-hint-mastered">
          <strong>Meeting mastery criteria</strong>
          <span>${escapeHtml(goal.targetName)} reached ${criteria.thresholdPercent}% across ${criteria.consecutiveSessions} consecutive parent-training sessions.</span>
        </div>
      `
    };
  }
  if (stateValue === "close") {
    return {
      state: stateValue,
      className: "mastery-close-target",
      message: `
        <div class="mastery-review-hint mastery-review-hint-close">
          <strong>Close to mastery</strong>
          <span>${escapeHtml(goal.targetName)} is trending near criterion (${recentScores.reverse().join("%, ")}%).</span>
        </div>
      `
    };
  }
  if (stateValue === "stagnant") {
    return {
      state: stateValue,
      className: "stagnant-target",
      message: `
        <div class="mastery-review-hint mastery-review-hint-stagnant">
          <strong>Stagnant</strong>
          <span>${escapeHtml(goal.targetName)} has not meaningfully improved across recent caregiver-training sessions.</span>
        </div>
      `
    };
  }
  return {
    state: "none",
    className: "",
    message: ""
  };
}

function requestedWorkspaceState() {
  const url = new URL(window.location.href);
  return {
    view: url.searchParams.get("view") || "",
    clientId: url.searchParams.get("client") || ""
  };
}

function currentView() {
  return document.querySelector("[data-view-button].active")?.dataset.viewButton || allowedViews()[0] || "session";
}

function buildWorkspaceUrl({ view = currentView(), clientId = state.activeClientId } = {}) {
  const url = new URL(window.location.href);
  if (view) {
    url.searchParams.set("view", view);
  } else {
    url.searchParams.delete("view");
  }
  if (clientId) {
    url.searchParams.set("client", clientId);
  } else {
    url.searchParams.delete("client");
  }
  return url;
}

function syncWorkspaceUrl(view = currentView()) {
  window.history.replaceState(window.history.state, "", buildWorkspaceUrl({ view }).toString());
}

function handleViewTabClick(event, view) {
  if ((event.metaKey || event.ctrlKey || event.shiftKey) && allowedViews().includes(view)) {
    window.open(buildWorkspaceUrl({ view }).toString(), "_blank", "noopener");
    return;
  }
  switchView(view);
}

async function switchView(view) {
  if (!allowedViews().includes(view)) {
    view = allowedViews()[0] || "session";
  }
  if (currentView() === "graphs" && view !== "graphs") state.graphAnalysisRenderToken += 1;
  if (view !== "plan") closeProgramGraphModal();
  if (view !== "schedule") closeAppointmentDetails();
  document.querySelectorAll("[data-view-button]").forEach((button) => {
    const isActive = button.dataset.viewButton === view;
    button.classList.toggle("active", isActive);
    if (isActive) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  syncWorkspaceNavigationGroups();
  document.querySelectorAll("[data-view-panel]").forEach((panel) => {
    panel.classList.toggle("hidden", panel.dataset.viewPanel !== view);
  });
  const graphTokenBeforeLoad = state.graphAnalysisRenderToken;
  if (viewNeedsClientSessions(view) || viewNeedsAllVisibleSessions(view)) {
    await ensureSessionDataForView(view, { clientId: state.activeClientId });
    if (currentView() !== view) return;
  }
  if (view === "schedule") await switchScheduleSubview(state.activeScheduleSubview);
  if (view === "clients") await refreshClientAssignments();
  if (view === "plan") {
    await refreshClientAssignments();
    await ensureTargetReviewsLoaded(state.activeClientId, { force: true });
  }
  if (view === "graphs" && graphTokenBeforeLoad === state.graphAnalysisRenderToken) renderCharts();
  if (view === "import") {
    void refreshHistoricalImportBatches(false);
    void refreshHistoricalImportDuplicateMetadata();
  }
  if (view === "report") renderFunderReportPreview();
  if (view === "billing") renderBillingExport();
  if (view === "audit") refreshAuditLog(false);
  if (view === "health") runDataHealthCheck();
  if (view === "users") {
    refreshUsers(false);
    await refreshRbtFidelityHistory();
  }
  if (currentView() === view) syncWorkspaceUrl(view);
}

function scheduleDateValue(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

async function switchScheduleSubview(subview) {
  const allowedSubviews = ["calendar", "staffing", "availability", "zones", "capacity"];
  const selectedSubview = allowedSubviews.includes(subview) ? subview : "calendar";
  if (selectedSubview !== "calendar") closeAppointmentDetails();
  state.activeScheduleSubview = selectedSubview;
  document.querySelectorAll("[data-schedule-subview-button]").forEach((button) => {
    const isActive = button.dataset.scheduleSubviewButton === selectedSubview;
    button.classList.toggle("active", isActive);
    button.setAttribute("aria-selected", String(isActive));
  });
  document.querySelectorAll("[data-schedule-subview-panel]").forEach((panel) => {
    panel.classList.toggle("hidden", panel.dataset.scheduleSubviewPanel !== selectedSubview);
  });
  if (selectedSubview === "calendar") await ensureScheduleWeekLoaded();
  if (selectedSubview === "staffing") renderStaffing();
  if (selectedSubview === "availability") await ensureProviderAvailabilityLoaded();
  if (selectedSubview === "zones") await ensureProviderZonesLoaded();
  if (selectedSubview === "capacity") await loadSchedulingCapacity();
}

function capacityRange(windowValue = state.schedulingCapacityWindow, today = new Date()) {
  const currentMonday = scheduleMonday(today);
  const start = windowValue === "next_week" || windowValue === "next_four_weeks"
    ? addScheduleDays(currentMonday, 7)
    : currentMonday;
  const days = windowValue === "next_four_weeks" ? 28 : 7;
  return { startDate: scheduleDateValue(start), endDate: scheduleDateValue(addScheduleDays(start, days - 1)) };
}

function capacityHours(value) {
  return `${Number(value || 0).toFixed(2).replace(/\.00$/, "").replace(/(\.\d)0$/, "$1")}h`;
}

function capacityCoverageLabel(status) {
  if (status === "no_rbt_assigned") return "No RBT assigned";
  if (status === "assigned_no_97153_scheduled") return "Assigned — no 97153 scheduled";
  return "Scheduled";
}

function renderSchedulingCapacity() {
  if (!capacityProviderList || !capacityClientList) return;
  const payload = state.schedulingCapacity;
  const range = capacityRange();
  if (capacityWindowSelect) capacityWindowSelect.value = state.schedulingCapacityWindow;
  if (capacityRoleSelect) capacityRoleSelect.value = state.schedulingCapacityRole;
  if (capacityRangeLabel) capacityRangeLabel.textContent = `${range.startDate} – ${range.endDate}`;
  setSchedulingFeedback(capacityMessage, state.schedulingCapacityError, "error");
  if (state.schedulingCapacityLoading) {
    capacitySummary.innerHTML = "";
    capacityProviderList.innerHTML = '<div class="capacity-empty-state">Loading provider capacity…</div>';
    capacityClientList.innerHTML = '<div class="capacity-empty-state">Loading client coverage…</div>';
    return;
  }
  if (!payload) {
    capacitySummary.innerHTML = "";
    capacityProviderList.innerHTML = '<div class="capacity-empty-state">Capacity data is unavailable.</div>';
    capacityClientList.innerHTML = '<div class="capacity-empty-state">Client coverage data is unavailable.</div>';
    return;
  }
  const providers = (payload.providerCapacity || []).filter((item) => (
    state.schedulingCapacityRole === "all" || item.provider.role === state.schedulingCapacityRole
  ));
  const providersWithCapacity = providers.filter((item) => item.availability?.remainingHours > 0).length;
  const missingAvailability = providers.filter((item) => !item.availabilityConfigured).length;
  capacitySummary.innerHTML = [
    ["Providers", providers.length],
    ["With remaining capacity", providersWithCapacity],
    ["Availability not configured", missingAvailability],
    ["Clients without an RBT", payload.summary.clientsWithoutAssignedRbts],
    ["Assigned without 97153", payload.summary.clientsAssignedWithout97153]
  ].map(([label, value]) => `<div class="capacity-summary-card"><strong>${escapeHtml(value)}</strong><span>${escapeHtml(label)}</span></div>`).join("");
  capacityProviderList.innerHTML = providers.length ? providers.map((item) => {
    const availability = item.availability;
    const zoneText = item.zone
      ? [item.zone.primaryZone, ...(item.zone.acceptableZones || [])].filter(Boolean).join(" · ")
      : "Zones not configured";
    const assignmentText = item.provider.role === "rbt"
      ? `${item.assignedClientCount} assigned client${item.assignedClientCount === 1 ? "" : "s"}`
      : "BCBA clinical access";
    return `<article class="capacity-card">
      <div class="capacity-card-heading"><div><strong>${escapeHtml(item.provider.name)}</strong><span>${escapeHtml(item.provider.role.toUpperCase())}</span></div><span class="capacity-status ${availability ? "is-configured" : "is-unconfigured"}">${availability ? "Availability configured" : "Not configured"}</span></div>
      <div class="capacity-metrics">
        <div><span>Scheduled</span><strong>${capacityHours(item.scheduledHours)}</strong></div>
        <div><span>Confirmed</span><strong>${capacityHours(item.confirmedHours)}</strong></div>
        <div><span>Blocking total</span><strong>${capacityHours(item.totalBlockingHours)}</strong></div>
        <div><span>Available</span><strong>${availability ? capacityHours(availability.availableHours) : "—"}</strong></div>
        <div><span>Remaining</span><strong>${availability ? capacityHours(availability.remainingHours) : "—"}</strong></div>
        <div><span>Utilization</span><strong>${availability?.utilizationPercent === null || !availability ? "—" : `${escapeHtml(availability.utilizationPercent)}%`}</strong></div>
      </div>
      <div class="capacity-card-meta"><span>${escapeHtml(assignmentText)}</span><span>${escapeHtml(zoneText)}</span></div>
    </article>`;
  }).join("") : '<div class="capacity-empty-state">No active providers match this role filter.</div>';
  const clients = payload.clientCoverage || [];
  capacityClientList.innerHTML = clients.length ? clients.map((item) => `<article class="capacity-client-row">
    <div><strong>${escapeHtml(item.client.name)}</strong><span>${escapeHtml(item.serviceLocationZone || "Zone not configured")}</span></div>
    <div><strong>${escapeHtml(item.activeRbtAssignmentCount)}</strong><span>Active RBT${item.multipleRbtsAssigned ? "s" : ""}</span></div>
    <div><strong>${capacityHours(item.scheduled97153Hours)}</strong><span>97153 scheduled + confirmed</span></div>
    <span class="capacity-coverage-status is-${escapeHtml(item.coverageStatus)}">${escapeHtml(capacityCoverageLabel(item.coverageStatus))}</span>
  </article>`).join("") : '<div class="capacity-empty-state">No active clients.</div>';
}

async function loadSchedulingCapacity() {
  const requestId = ++state.schedulingCapacityRequestId;
  const range = capacityRange();
  state.schedulingCapacityLoading = true;
  state.schedulingCapacityError = "";
  renderSchedulingCapacity();
  try {
    const payload = await getSchedulingCapacity(range);
    if (requestId !== state.schedulingCapacityRequestId) return;
    state.schedulingCapacity = payload;
  } catch (error) {
    if (requestId !== state.schedulingCapacityRequestId) return;
    state.schedulingCapacity = null;
    state.schedulingCapacityError = error.message;
  } finally {
    if (requestId === state.schedulingCapacityRequestId) {
      state.schedulingCapacityLoading = false;
      renderSchedulingCapacity();
    }
  }
}

function handleCapacityWindowChange() {
  state.schedulingCapacityWindow = capacityWindowSelect?.value || "this_week";
  state.schedulingCapacity = null;
  void loadSchedulingCapacity();
}

function handleCapacityRoleChange() {
  state.schedulingCapacityRole = capacityRoleSelect?.value || "all";
  renderSchedulingCapacity();
}

function staffingActiveClients() {
  return (state.clients || [])
    .filter((client) => client.status !== "archived")
    .sort((left, right) => String(left.name || "").localeCompare(String(right.name || "")));
}

function staffingActiveLocations(clientId = staffingClientSelect?.value || "") {
  const client = (state.clients || []).find((item) => item.id === clientId);
  return (client?.profile?.serviceLocations || []).filter((location) => location.isActive !== false);
}

function renderStaffingFormOptions() {
  if (!staffingMatchForm || !staffingClientSelect || !staffingLocationSelect) return;
  const selectedClientId = staffingClientSelect.value;
  const clients = staffingActiveClients();
  staffingClientSelect.innerHTML = [
    '<option value="">Select a client</option>',
    ...clients.map((client) => `<option value="${escapeHtml(client.id)}">${escapeHtml(client.name)}</option>`)
  ].join("");
  if (clients.some((client) => client.id === selectedClientId)) staffingClientSelect.value = selectedClientId;

  const selectedLocationId = staffingLocationSelect.value;
  const locations = staffingActiveLocations();
  staffingLocationSelect.innerHTML = !staffingClientSelect.value
    ? '<option value="">Select a client first</option>'
    : locations.length
      ? ['<option value="">Select a service location</option>', ...locations.map((location) => (
        `<option value="${escapeHtml(location.id)}">${escapeHtml(location.name || location.label || "Service location")} · ${escapeHtml(location.zone || "Zone not set")}</option>`
      ))].join("")
      : '<option value="">No active service locations</option>';
  if (locations.some((location) => location.id === selectedLocationId)) staffingLocationSelect.value = selectedLocationId;
  staffingLocationSelect.disabled = !staffingClientSelect.value || !locations.length || state.staffingMatching;
  if (!staffingMatchForm.elements.date.value) staffingMatchForm.elements.date.value = scheduleDateValue(new Date());
  staffingFindProvidersButton.disabled = state.staffingMatching || !staffingClientSelect.value || !locations.length;
  staffingFindProvidersButton.textContent = state.staffingMatching ? "Finding providers…" : "Find providers";
  if (!state.staffingMatchError) {
    setSchedulingFeedback(
      staffingMessage,
      staffingClientSelect.value && !locations.length
        ? "This client has no active structured service location. Add one in Client Profile before matching."
        : "",
      "warning"
    );
  }
}

function setSchedulingFeedback(element, message, tone = "") {
  if (!element) return;
  element.textContent = String(message || "");
  element.dataset.tone = message ? tone : "";
}

function staffingEmptyGroupMessage(groupKey) {
  if (groupKey === "best_match") return "No best matches for this request.";
  if (groupKey === "good_match") return "No good matches for this request.";
  if (groupKey === "other_options") return "No other eligible providers.";
  return "No unavailable or conflicted providers.";
}

function staffingCandidates() {
  return (state.staffingMatchResult?.groups || []).flatMap((group) => group.candidates || []);
}

function staffingCandidate(providerUserId) {
  return staffingCandidates().find((candidate) => candidate.provider.userId === providerUserId) || null;
}

function canStaffCandidate(candidate) {
  return Boolean(
    candidate
    && state.staffingMatchResult?.request?.cptCode === "97153"
    && state.staffingMatchResult?.permissions?.canManageClientAssignments
    && candidate.provider?.role === "rbt"
    && candidate.caseAssignment?.status === "not_assigned"
  );
}

function staffingSchedulingReadiness(candidate) {
  const request = state.staffingMatchResult?.request;
  const reasons = [];
  if (!candidate || !request || !state.staffingMatchResult?.permissions?.canCreateAppointments) {
    reasons.push("Scheduling is not available.");
  } else {
    if (candidate.provider?.role === "rbt"
      && request.cptCode === "97153"
      && candidate.caseAssignment?.status !== "assigned") {
      reasons.push("Staff this case before scheduling.");
    }
    if (candidate.availability?.status === "outside") reasons.push("Outside configured availability.");
    if (candidate.schedule?.status === "conflict") reasons.push(candidate.schedule.label || "Scheduling conflict.");
  }
  return {
    ready: reasons.length === 0,
    reasons,
    missingAvailability: candidate?.availability?.status === "not_configured"
  };
}

function staffingRecurringReadiness(candidate) {
  const result = state.staffingMatchResult;
  const request = result?.request;
  const client = (state.clients || []).find((item) => item.id === request?.clientId && item.status !== "archived");
  const hasLocation = activeStructuredClientServiceLocations(request?.clientId).some((location) => (
    location.id === request?.serviceLocationId
  ));
  const reasons = [];
  if (!candidate || !request || !result?.permissions?.canCreateAppointments) {
    reasons.push("Recurring scheduling is not available.");
  } else {
    if (!client) reasons.push("Choose an active client.");
    if (!hasLocation) reasons.push("Choose an active structured service location.");
    if (candidate.provider?.role === "rbt"
      && request.cptCode === "97153"
      && candidate.caseAssignment?.status !== "assigned") {
      reasons.push("Staff this case before recurring scheduling.");
    }
  }
  return { ready: reasons.length === 0, reasons };
}

function staffingCandidateCard(candidate) {
  const showCaseStatus = state.staffingMatchResult?.request?.cptCode === "97153"
    && candidate.provider?.role === "rbt"
    && candidate.caseAssignment;
  const caseAccess = candidate.provider?.role === "bcba"
    ? { status: "bcba", label: "BCBA clinical access" }
    : showCaseStatus ? candidate.caseAssignment : null;
  const readiness = staffingSchedulingReadiness(candidate);
  const recurringReadiness = staffingRecurringReadiness(candidate);
  const canStaff = canStaffCandidate(candidate);
  return `
    <article class="staffing-candidate-card">
      <div class="staffing-candidate-heading">
        <strong>${escapeHtml(candidate.provider.name)}</strong>
        <span class="staffing-role-badge">${escapeHtml(String(candidate.provider.role || "").toUpperCase())}</span>
      </div>
      <div class="staffing-candidate-factors">
        <span class="staffing-factor zone-${escapeHtml(candidate.zone.status)}">${escapeHtml(candidate.zone.label)}</span>
        <span class="staffing-factor availability-${escapeHtml(candidate.availability.status)}">${escapeHtml(candidate.availability.label)}</span>
        <span class="staffing-factor schedule-${escapeHtml(candidate.schedule.status)}">${escapeHtml(candidate.schedule.label)}</span>
      </div>
      ${caseAccess ? `
        <div class="staffing-case-status case-${escapeHtml(caseAccess.status)}">
          <span>Case access</span>
          <strong>${escapeHtml(caseAccess.label)}</strong>
        </div>
      ` : ""}
      ${readiness.missingAvailability ? '<p class="staffing-schedule-note is-warning">Availability is not configured; scheduling is permitted under the current transitional rule.</p>' : ""}
      ${readiness.reasons.map((reason) => `<p class="staffing-schedule-note is-blocked">${escapeHtml(reason)}</p>`).join("")}
      ${(canStaff || readiness.ready || recurringReadiness.ready) ? `
        <div class="staffing-candidate-actions">
          ${canStaff ? `<button type="button" class="primary-button staffing-case-action" data-staff-case-provider-id="${escapeHtml(candidate.provider.userId)}">Staff this case</button>` : ""}
          ${readiness.ready ? `<button type="button" class="primary-button staffing-case-action" data-schedule-provider-id="${escapeHtml(candidate.provider.userId)}">Schedule</button>` : ""}
          ${recurringReadiness.ready ? `<button type="button" class="secondary-button staffing-case-action" data-recurring-provider-id="${escapeHtml(candidate.provider.userId)}">Recurring</button>` : ""}
        </div>
      ` : ""}
    </article>
  `;
}

function renderStaffingConfirmation() {
  if (!staffingConfirmationModal || !staffingConfirmationContent || !staffingConfirmationSubmit) return;
  const candidate = staffingCandidate(state.staffingAssignmentCandidateId);
  const request = state.staffingMatchResult?.request;
  const client = (state.clients || []).find((item) => item.id === request?.clientId);
  if (!candidate || !client) {
    closeStaffingConfirmation();
    return;
  }
  staffingConfirmationTitle.textContent = `Staff ${candidate.provider.name} to ${client.name}?`;
  staffingConfirmationContent.innerHTML = `
    <div class="staffing-confirmation-provider">
      <strong>${escapeHtml(candidate.provider.name)}</strong>
      <span>${escapeHtml(roleLabel(candidate.provider.role))}</span>
    </div>
    <div class="staffing-candidate-factors">
      <span class="staffing-factor zone-${escapeHtml(candidate.zone.status)}">${escapeHtml(candidate.zone.label)}</span>
      <span class="staffing-factor availability-${escapeHtml(candidate.availability.status)}">${escapeHtml(candidate.availability.label)}</span>
      <span class="staffing-factor schedule-${escapeHtml(candidate.schedule.status)}">${escapeHtml(candidate.schedule.label)}</span>
    </div>
    <p>This will add ${escapeHtml(candidate.provider.name)} to ${escapeHtml(client.name)}’s treatment team and grant the RBT access to ${escapeHtml(client.name)}’s assigned clinical records according to the existing client-assignment rules.</p>
    <p class="muted">Case assignment is separate from availability for this requested time. No appointment will be created.</p>
  `;
  staffingConfirmationMessage.textContent = state.staffingAssignmentError;
  staffingConfirmationSubmit.disabled = state.staffingAssignmentSubmitting;
  staffingConfirmationSubmit.textContent = state.staffingAssignmentSubmitting ? "Staffing…" : "Confirm staffing";
  staffingConfirmationCloseButtons.forEach((button) => { button.disabled = state.staffingAssignmentSubmitting; });
}

function openStaffingConfirmation(providerUserId) {
  const candidate = staffingCandidate(providerUserId);
  if (!canStaffCandidate(candidate) || !staffingConfirmationModal) return;
  state.staffingAssignmentCandidateId = providerUserId;
  state.staffingAssignmentError = "";
  state.staffingAssignmentSubmitting = false;
  staffingConfirmationModal.classList.remove("hidden");
  staffingConfirmationModal.setAttribute("aria-hidden", "false");
  renderStaffingConfirmation();
  staffingConfirmationSubmit?.focus();
}

function closeStaffingConfirmation() {
  if (state.staffingAssignmentSubmitting || !staffingConfirmationModal) return;
  const providerUserId = state.staffingAssignmentCandidateId;
  state.staffingAssignmentCandidateId = "";
  state.staffingAssignmentError = "";
  staffingConfirmationModal.classList.add("hidden");
  staffingConfirmationModal.setAttribute("aria-hidden", "true");
  if (providerUserId) {
    staffingResults?.querySelector(`[data-staff-case-provider-id="${CSS.escape(providerUserId)}"]`)?.focus();
  }
}

function handleStaffingResultClick(event) {
  const staffButton = event.target.closest("[data-staff-case-provider-id]");
  if (staffButton) {
    openStaffingConfirmation(staffButton.dataset.staffCaseProviderId);
    return;
  }
  const scheduleButton = event.target.closest("[data-schedule-provider-id]");
  if (scheduleButton) {
    openStaffingSchedule(scheduleButton.dataset.scheduleProviderId);
    return;
  }
  const recurringButton = event.target.closest("[data-recurring-provider-id]");
  if (recurringButton) openStaffingRecurring(recurringButton.dataset.recurringProviderId);
}

function handleStaffingConfirmationKeydown(event) {
  if (event.key === "Escape" && !staffingConfirmationModal?.classList.contains("hidden")) closeStaffingConfirmation();
}

function staffingServiceLabel(serviceCode) {
  return ({
    "97151": "Behavior identification assessment",
    "97153": "Direct treatment",
    "97155": "Protocol modification",
    "97156": "Caregiver guidance"
  })[serviceCode] || "Service";
}

function renderStaffingScheduleConfirmation() {
  if (!staffingScheduleModal || !staffingScheduleContent || !staffingScheduleSubmit) return;
  const candidate = staffingCandidate(state.staffingScheduleCandidateId);
  const result = state.staffingMatchResult;
  const request = result?.request;
  const client = (state.clients || []).find((item) => item.id === request?.clientId);
  const readiness = staffingSchedulingReadiness(candidate);
  if (!candidate || !client || !request || !readiness.ready) {
    closeStaffingSchedule();
    return;
  }
  const accessLabel = candidate.provider.role === "rbt"
    ? candidate.caseAssignment?.label || "Assigned to this client"
    : "BCBA clinical access";
  const timeLabel = scheduleAppointmentTimeLabel({
    scheduledStartAt: result.context?.scheduledStartAt,
    scheduledEndAt: result.context?.scheduledEndAt,
    timeZone: request.timezone
  });
  const locationLabel = result.context?.serviceLocation?.label || "Service location";
  const locationZone = result.context?.serviceLocation?.zone || "";
  staffingScheduleTitle.textContent = `Schedule ${candidate.provider.name}?`;
  staffingScheduleContent.innerHTML = `
    <div class="staffing-schedule-summary">
      <div><span>Client</span><strong>${escapeHtml(client.name)}</strong></div>
      <div><span>Provider</span><strong>${escapeHtml(candidate.provider.name)}, ${escapeHtml(String(candidate.provider.role || "").toUpperCase())}</strong></div>
      <div><span>Service</span><strong>${escapeHtml(request.cptCode)} — ${escapeHtml(staffingServiceLabel(request.cptCode))}</strong></div>
      <div><span>Location</span><strong>${escapeHtml(locationLabel)}${locationZone ? ` — ${escapeHtml(locationZone)}` : ""}</strong></div>
      <div><span>Date</span><strong>${escapeHtml(formatDate(request.date))}</strong></div>
      <div><span>Time</span><strong>${escapeHtml(timeLabel)}</strong></div>
    </div>
    <div class="staffing-candidate-factors">
      <span class="staffing-factor zone-${escapeHtml(candidate.zone.status)}">${escapeHtml(candidate.zone.label)}</span>
      <span class="staffing-factor availability-${escapeHtml(candidate.availability.status)}">${escapeHtml(candidate.availability.label)}</span>
      <span class="staffing-factor schedule-${escapeHtml(candidate.schedule.status)}">${escapeHtml(candidate.schedule.label)}</span>
      <span class="staffing-factor">${escapeHtml(accessLabel)}</span>
    </div>
    ${readiness.missingAvailability ? '<p class="staffing-schedule-note is-warning">Provider Availability is not configured. The current transitional rule permits scheduling, and the server will recheck before creation.</p>' : ""}
    <p class="muted">This creates one scheduled appointment only. It does not create a recurring series or change case assignments.</p>
  `;
  staffingScheduleSubmit.disabled = state.staffingScheduleSubmitting;
  staffingScheduleSubmit.textContent = state.staffingScheduleSubmitting ? "Scheduling…" : "Confirm appointment";
  staffingScheduleCloseButtons.forEach((button) => { button.disabled = state.staffingScheduleSubmitting; });
}

function openStaffingSchedule(providerUserId) {
  const candidate = staffingCandidate(providerUserId);
  if (!staffingSchedulingReadiness(candidate).ready || !staffingScheduleModal) return;
  state.staffingScheduleCandidateId = providerUserId;
  state.staffingScheduleSubmitting = false;
  staffingScheduleModal.classList.remove("hidden");
  staffingScheduleModal.setAttribute("aria-hidden", "false");
  renderStaffingScheduleConfirmation();
  staffingScheduleSubmit?.focus();
}

function closeStaffingSchedule() {
  if (state.staffingScheduleSubmitting || !staffingScheduleModal) return;
  const providerUserId = state.staffingScheduleCandidateId;
  state.staffingScheduleCandidateId = "";
  staffingScheduleModal.classList.add("hidden");
  staffingScheduleModal.setAttribute("aria-hidden", "true");
  if (providerUserId) {
    staffingResults?.querySelector(`[data-schedule-provider-id="${CSS.escape(providerUserId)}"]`)?.focus();
  }
}

function handleStaffingScheduleKeydown(event) {
  if (event.key === "Escape" && !staffingScheduleModal?.classList.contains("hidden")) closeStaffingSchedule();
}

function staffingAppointmentPayload(candidate, result = state.staffingMatchResult) {
  return {
    clientId: result.request.clientId,
    serviceCode: result.request.cptCode,
    providerAssignments: [{ userId: candidate.provider.userId, assignmentRole: "primary" }],
    scheduledStartAt: result.context.scheduledStartAt,
    scheduledEndAt: result.context.scheduledEndAt,
    timeZone: result.request.timezone,
    locationId: result.request.serviceLocationId,
    notes: ""
  };
}

async function refreshCurrentStaffingMatches() {
  const request = state.staffingMatchResult?.request;
  if (!request) return;
  state.staffingMatchResult = await findSchedulingProviderMatches({ ...request });
  renderStaffingResults();
}

async function verifyStaffingRbtAssignment(candidate, clientId) {
  if (candidate.provider.role !== "rbt") return;
  const snapshot = await getClientAssignments(clientId);
  if (!(snapshot.assignments || []).some((assignment) => assignment.userId === candidate.provider.userId)) {
    throw new Error("Staff this case before scheduling.");
  }
}

async function handleConfirmStaffingSchedule() {
  const candidate = staffingCandidate(state.staffingScheduleCandidateId);
  const result = state.staffingMatchResult;
  const client = (state.clients || []).find((item) => item.id === result?.request?.clientId);
  if (!candidate || !client || !staffingSchedulingReadiness(candidate).ready || state.staffingScheduleSubmitting) return;
  state.staffingScheduleSubmitting = true;
  renderStaffingScheduleConfirmation();
  try {
    await verifyStaffingRbtAssignment(candidate, result.request.clientId);
    await createAppointment(staffingAppointmentPayload(candidate, result));
  } catch (error) {
    state.staffingScheduleSubmitting = false;
    closeStaffingSchedule();
    let refreshMessage = "";
    try {
      await refreshCurrentStaffingMatches();
      refreshMessage = " Provider matches were refreshed.";
    } catch {
      refreshMessage = " Refresh provider matches before trying again.";
    }
    setSchedulingFeedback(staffingMessage, `Appointment was not created. ${error.message || "Unable to schedule this provider."}${refreshMessage}`, "error");
    return;
  }
  state.staffingScheduleSubmitting = false;
  closeStaffingSchedule();
  state.scheduleLoadedStartDate = "";
  state.scheduleLoadedEndDate = "";
  try {
    await refreshCurrentStaffingMatches();
  } catch {
    // Appointment creation already succeeded; a match refresh failure must not reverse the success state.
  }
  setSchedulingFeedback(staffingMessage, `Appointment scheduled with ${candidate.provider.name}.`, "success");
}

function staffingRecurringDefaultDraft(candidate, result = state.staffingMatchResult) {
  const request = result.request;
  return {
    clientId: request.clientId,
    providerUserId: candidate.provider.userId,
    serviceCode: request.cptCode,
    serviceLocationId: request.serviceLocationId,
    timeZone: request.timezone,
    startDate: request.date,
    endDate: "",
    recurrenceRows: [{
      weekday: appointmentWeekdayForDate(request.date),
      startLocalTime: request.startTime,
      endLocalTime: request.endTime
    }],
    operationalNote: ""
  };
}

function staffingRecurringUnsignedPayload(draft = state.staffingRecurringDraft) {
  return {
    clientId: String(draft?.clientId || ""),
    serviceCode: String(draft?.serviceCode || ""),
    providerUserId: String(draft?.providerUserId || ""),
    serviceLocationId: String(draft?.serviceLocationId || ""),
    timeZone: String(draft?.timeZone || ""),
    startDate: String(draft?.startDate || ""),
    endDate: String(draft?.endDate || ""),
    recurrenceRows: (draft?.recurrenceRows || []).map((row) => ({
      weekday: Number(row.weekday),
      startLocalTime: String(row.startLocalTime || ""),
      endLocalTime: String(row.endLocalTime || "")
    })),
    operationalNote: String(draft?.operationalNote || "").trim()
  };
}

function staffingRecurringSubmissionPayload(draft = state.staffingRecurringDraft) {
  const unsignedPayload = staffingRecurringUnsignedPayload(draft);
  const signature = JSON.stringify(unsignedPayload);
  if (!state.staffingRecurringRequestId || state.staffingRecurringRequestSignature !== signature) {
    state.staffingRecurringRequestId = recurringSeriesRequestId();
    state.staffingRecurringRequestSignature = signature;
  }
  return { requestId: state.staffingRecurringRequestId, ...unsignedPayload };
}

function syncStaffingRecurringDraftFromForm() {
  if (!staffingRecurringForm || state.staffingRecurringStage !== "edit" || !state.staffingRecurringDraft) return;
  const formData = new FormData(staffingRecurringForm);
  state.staffingRecurringDraft = {
    ...state.staffingRecurringDraft,
    startDate: String(formData.get("recurrenceStartDate") || ""),
    endDate: String(formData.get("recurrenceEndDate") || ""),
    recurrenceRows: appointmentRecurrenceRowValues(formData),
    operationalNote: String(formData.get("notes") || "").trim()
  };
  const signature = JSON.stringify(staffingRecurringUnsignedPayload());
  if (state.staffingRecurringRequestSignature && state.staffingRecurringRequestSignature !== signature) {
    state.staffingRecurringRequestId = "";
    state.staffingRecurringRequestSignature = "";
  }
}

function validStaffingRecurringDate(value) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const [, year, month, day] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function staffingRecurringMaximumEndDate(startDate) {
  if (!validStaffingRecurringDate(startDate)) return "";
  const [year, month, day] = startDate.split("-").map(Number);
  const anniversary = new Date(Date.UTC(year + 1, month - 1, day));
  anniversary.setUTCDate(anniversary.getUTCDate() - 1);
  return anniversary.toISOString().slice(0, 10);
}

function validateStaffingRecurringDraft(draft = state.staffingRecurringDraft) {
  const errors = [];
  if (!validStaffingRecurringDate(draft?.startDate)) errors.push("Start date is required.");
  if (!validStaffingRecurringDate(draft?.endDate)) errors.push("End date is required.");
  if (validStaffingRecurringDate(draft?.startDate) && validStaffingRecurringDate(draft?.endDate)) {
    if (draft.endDate < draft.startDate) errors.push("End date must be on or after start date.");
    const maximumEndDate = staffingRecurringMaximumEndDate(draft.startDate);
    if (maximumEndDate && draft.endDate > maximumEndDate) {
      errors.push(`Recurring series may cover at most 12 months (through ${formatDate(maximumEndDate)}).`);
    }
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: String(draft?.timeZone || "") }).format(new Date());
  } catch {
    errors.push("A valid IANA timezone is required.");
  }
  const rows = Array.isArray(draft?.recurrenceRows) ? draft.recurrenceRows : [];
  if (!rows.length) errors.push("At least one recurrence day is required.");
  if (rows.length > 7) errors.push("At most seven recurrence days are allowed.");
  const weekdays = rows.map((row) => Number(row.weekday));
  if (new Set(weekdays).size !== weekdays.length) errors.push("Each recurrence weekday may be used only once.");
  rows.forEach((row, index) => {
    if (!Number.isInteger(row.weekday) || row.weekday < 0 || row.weekday > 6) errors.push(`Recurrence day ${index + 1} requires a weekday.`);
    if (!/^\d{2}:\d{2}$/.test(row.startLocalTime)) errors.push(`Recurrence day ${index + 1} requires a start time.`);
    if (!/^\d{2}:\d{2}$/.test(row.endLocalTime)) errors.push(`Recurrence day ${index + 1} requires an end time.`);
    if (row.startLocalTime && row.endLocalTime && row.endLocalTime <= row.startLocalTime) {
      errors.push(`Recurrence day ${index + 1} end time must be after its start time; cross-midnight appointments are not supported.`);
    }
  });
  if (!activeStructuredClientServiceLocations(draft?.clientId).some((location) => location.id === draft?.serviceLocationId)) {
    errors.push("Choose an active structured service location.");
  }
  return [...new Set(errors)];
}

function staffingRecurringTimeLabel(value) {
  const [hour, minute] = String(value || "").split(":").map(Number);
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return String(value || "");
  return new Date(2000, 0, 1, hour, minute).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function staffingRecurringRowsSummary(rows) {
  const weekdayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  return (rows || []).map((row) => `
    <li><strong>${escapeHtml(weekdayNames[row.weekday] || "Weekday")}</strong> ${escapeHtml(staffingRecurringTimeLabel(row.startLocalTime))}–${escapeHtml(staffingRecurringTimeLabel(row.endLocalTime))}</li>
  `).join("");
}

function updateStaffingRecurringControls() {
  const rowsContainer = staffingRecurringContent?.querySelector("#staffing-recurring-rows");
  const rows = [...(rowsContainer?.querySelectorAll("[data-appointment-recurrence-row]") || [])];
  const selectedWeekdays = rows.map((row) => row.querySelector('[name="recurrenceWeekday"]')?.value || "");
  rows.forEach((row, rowIndex) => {
    const select = row.querySelector('[name="recurrenceWeekday"]');
    [...(select?.options || [])].forEach((option) => {
      option.disabled = selectedWeekdays.some((value, index) => index !== rowIndex && value === option.value);
    });
    const remove = row.querySelector("[data-remove-recurrence-day]");
    if (remove) remove.disabled = rows.length === 1;
  });
  const add = staffingRecurringContent?.querySelector("#staffing-recurring-add-day");
  if (add) {
    add.disabled = rows.length >= 7;
    add.classList.toggle("hidden", rows.length >= 7);
  }
}

function renderStaffingRecurring() {
  if (!staffingRecurringContent || !staffingRecurringSubmit || !staffingRecurringTitle || !staffingRecurringMessage) return;
  const candidate = staffingCandidate(state.staffingRecurringCandidateId);
  const result = state.staffingMatchResult;
  const request = result?.request;
  const client = (state.clients || []).find((item) => item.id === request?.clientId);
  const draft = state.staffingRecurringDraft;
  if (!candidate || !client || !request || !draft || !staffingRecurringReadiness(candidate).ready) {
    closeStaffingRecurring();
    return;
  }
  const location = activeStructuredClientServiceLocations(draft.clientId).find((item) => item.id === draft.serviceLocationId);
  const accessLabel = candidate.provider.role === "rbt"
    ? candidate.caseAssignment?.label || "Assigned to this client"
    : "BCBA clinical access";
  const contextMarkup = `
    <div class="staffing-schedule-summary">
      <div><span>Client</span><strong>${escapeHtml(client.name)}</strong></div>
      <div><span>Provider</span><strong>${escapeHtml(candidate.provider.name)}, ${escapeHtml(String(candidate.provider.role || "").toUpperCase())}</strong></div>
      <div><span>Service</span><strong>${escapeHtml(draft.serviceCode)} — ${escapeHtml(staffingServiceLabel(draft.serviceCode))}</strong></div>
      <div><span>Location</span><strong>${escapeHtml(location?.label || "Service location")}${location?.zone ? ` — ${escapeHtml(location.zone)}` : ""}</strong></div>
      <div><span>Time zone</span><strong>${escapeHtml(draft.timeZone)}</strong></div>
      <div><span>Access</span><strong>${escapeHtml(accessLabel)}</strong></div>
    </div>`;
  if (state.staffingRecurringStage === "confirm") {
    staffingRecurringTitle.textContent = `Create recurring schedule for ${candidate.provider.name}?`;
    staffingRecurringContent.innerHTML = `
      ${contextMarkup}
      <div class="staffing-candidate-factors">
        <span class="staffing-factor zone-${escapeHtml(candidate.zone.status)}">${escapeHtml(candidate.zone.label)}</span>
        <span class="staffing-factor">${escapeHtml(accessLabel)}</span>
      </div>
      <div class="staffing-recurring-confirmation">
        <p><strong>${escapeHtml(formatDate(draft.startDate))}</strong> through <strong>${escapeHtml(formatDate(draft.endDate))}</strong></p>
        <ul>${staffingRecurringRowsSummary(draft.recurrenceRows)}</ul>
      </div>
      ${candidate.availability?.status === "not_configured" ? '<p class="staffing-schedule-note is-warning">Provider Availability is not configured. Scheduling is permitted under the current transitional rule.</p>' : ""}
      <p class="muted">The server will check every occurrence for provider eligibility, availability, scheduling conflicts, timezone validity, and recurrence limits. If any occurrence is invalid, nothing will be created.</p>
    `;
    staffingRecurringBack?.classList.remove("hidden");
    staffingRecurringSubmit.textContent = state.staffingRecurringSubmitting ? "Creating…" : "Confirm recurring schedule";
  } else {
    staffingRecurringTitle.textContent = `Create recurring schedule with ${candidate.provider.name}`;
    staffingRecurringContent.innerHTML = `
      ${contextMarkup}
      <div class="staffing-recurring-fields">
        <label>Start date<input type="date" name="recurrenceStartDate" value="${escapeHtml(draft.startDate)}" required></label>
        <label>End date<input type="date" name="recurrenceEndDate" value="${escapeHtml(draft.endDate)}" required><span class="field-help">Required. Series may cover at most 12 months.</span></label>
        <section class="staffing-recurring-schedule" aria-labelledby="staffing-recurring-pattern-heading">
          <div class="appointment-recurrence-heading">
            <strong id="staffing-recurring-pattern-heading">Weekday and time pattern</strong>
            <span class="field-help">Each weekday may be used once.</span>
          </div>
          <div id="staffing-recurring-rows">${draft.recurrenceRows.map(appointmentRecurrenceRowMarkup).join("")}</div>
          <button type="button" class="secondary-button appointment-add-day" id="staffing-recurring-add-day">+ Add Day</button>
        </section>
        <label class="staffing-recurring-note">Operational scheduling note<textarea name="notes" rows="2">${escapeHtml(draft.operationalNote)}</textarea></label>
      </div>
      ${candidate.availability?.status === "not_configured" ? '<p class="staffing-schedule-note is-warning">Provider Availability is not configured. Scheduling is permitted under the current transitional rule.</p>' : ""}
      <p class="muted">The requested Staffing date and time are defaults only. Review and define the full recurring pattern before continuing.</p>
    `;
    staffingRecurringBack?.classList.add("hidden");
    staffingRecurringSubmit.textContent = "Review recurring schedule";
    updateStaffingRecurringControls();
  }
  staffingRecurringMessage.textContent = state.staffingRecurringError;
  staffingRecurringSubmit.disabled = state.staffingRecurringSubmitting;
  staffingRecurringBack.disabled = state.staffingRecurringSubmitting;
  staffingRecurringCloseButtons.forEach((button) => { button.disabled = state.staffingRecurringSubmitting; });
}

function openStaffingRecurring(providerUserId) {
  const candidate = staffingCandidate(providerUserId);
  if (!staffingRecurringReadiness(candidate).ready || !staffingRecurringModal) return;
  state.staffingRecurringCandidateId = providerUserId;
  state.staffingRecurringDraft = staffingRecurringDefaultDraft(candidate);
  state.staffingRecurringStage = "edit";
  state.staffingRecurringSubmitting = false;
  state.staffingRecurringError = "";
  state.staffingRecurringRequestId = "";
  state.staffingRecurringRequestSignature = "";
  staffingRecurringModal.classList.remove("hidden");
  staffingRecurringModal.setAttribute("aria-hidden", "false");
  renderStaffingRecurring();
  staffingRecurringForm?.elements?.recurrenceStartDate?.focus();
}

function closeStaffingRecurring() {
  if (state.staffingRecurringSubmitting || !staffingRecurringModal) return;
  const providerUserId = state.staffingRecurringCandidateId;
  state.staffingRecurringCandidateId = "";
  state.staffingRecurringDraft = null;
  state.staffingRecurringStage = "edit";
  state.staffingRecurringError = "";
  state.staffingRecurringRequestId = "";
  state.staffingRecurringRequestSignature = "";
  staffingRecurringModal.classList.add("hidden");
  staffingRecurringModal.setAttribute("aria-hidden", "true");
  if (providerUserId) {
    staffingResults?.querySelector(`[data-recurring-provider-id="${CSS.escape(providerUserId)}"]`)?.focus();
  }
}

function handleStaffingRecurringInput() {
  if (state.staffingRecurringStage !== "edit") return;
  syncStaffingRecurringDraftFromForm();
  state.staffingRecurringError = "";
  if (staffingRecurringMessage) staffingRecurringMessage.textContent = "";
  updateStaffingRecurringControls();
}

function handleStaffingRecurringContentClick(event) {
  if (state.staffingRecurringStage !== "edit") return;
  const addButton = event.target.closest("#staffing-recurring-add-day");
  if (addButton) {
    syncStaffingRecurringDraftFromForm();
    const used = new Set(state.staffingRecurringDraft.recurrenceRows.map((row) => Number(row.weekday)));
    const weekday = [0, 1, 2, 3, 4, 5, 6].find((value) => !used.has(value));
    if (weekday === undefined) return;
    const source = state.staffingRecurringDraft.recurrenceRows.at(-1) || { startLocalTime: "09:00", endLocalTime: "10:00" };
    state.staffingRecurringDraft.recurrenceRows.push({
      weekday,
      startLocalTime: source.startLocalTime,
      endLocalTime: source.endLocalTime
    });
    renderStaffingRecurring();
    return;
  }
  const removeButton = event.target.closest("[data-remove-recurrence-day]");
  if (!removeButton) return;
  syncStaffingRecurringDraftFromForm();
  if (state.staffingRecurringDraft.recurrenceRows.length <= 1) return;
  const row = removeButton.closest("[data-appointment-recurrence-row]");
  const rows = [...staffingRecurringContent.querySelectorAll("[data-appointment-recurrence-row]")];
  const index = rows.indexOf(row);
  if (index >= 0) state.staffingRecurringDraft.recurrenceRows.splice(index, 1);
  renderStaffingRecurring();
}

function returnToStaffingRecurringEditor() {
  if (state.staffingRecurringSubmitting) return;
  state.staffingRecurringStage = "edit";
  state.staffingRecurringError = "";
  renderStaffingRecurring();
  staffingRecurringForm?.elements?.recurrenceStartDate?.focus();
}

async function handleStaffingRecurringSubmit(event) {
  event.preventDefault();
  if (state.staffingRecurringSubmitting || !state.staffingRecurringDraft) return;
  if (state.staffingRecurringStage === "edit") {
    syncStaffingRecurringDraftFromForm();
    const errors = validateStaffingRecurringDraft();
    if (errors.length) {
      state.staffingRecurringError = errors.join(" ");
      renderStaffingRecurring();
      staffingRecurringMessage?.focus({ preventScroll: true });
      return;
    }
    state.staffingRecurringStage = "confirm";
    state.staffingRecurringError = "";
    renderStaffingRecurring();
    staffingRecurringSubmit?.focus();
    return;
  }
  const candidate = staffingCandidate(state.staffingRecurringCandidateId);
  if (!candidate || !staffingRecurringReadiness(candidate).ready) return;
  state.staffingRecurringSubmitting = true;
  state.staffingRecurringError = "";
  renderStaffingRecurring();
  try {
    await verifyStaffingRbtAssignment(candidate, state.staffingRecurringDraft.clientId);
    const result = await createRecurringSeries(staffingRecurringSubmissionPayload());
    const providerName = candidate.provider.name;
    state.staffingRecurringSubmitting = false;
    closeStaffingRecurring();
    state.scheduleLoadedStartDate = "";
    state.scheduleLoadedEndDate = "";
    try {
      await refreshCurrentStaffingMatches();
    } catch {
      // Series creation already succeeded; a match refresh failure must not reverse the success state.
    }
    setSchedulingFeedback(staffingMessage, `Recurring schedule created with ${providerName}. ${recurringSeriesSuccessMessage(result)}`, "success");
  } catch (error) {
    state.staffingRecurringSubmitting = false;
    state.staffingRecurringError = `Recurring schedule was not created. ${error.message || "Unable to create the recurring schedule."}`;
    renderStaffingRecurring();
    staffingRecurringMessage?.focus({ preventScroll: true });
  }
}

function handleStaffingRecurringKeydown(event) {
  if (event.key === "Escape" && !staffingRecurringModal?.classList.contains("hidden")) closeStaffingRecurring();
}

async function handleConfirmStaffingAssignment() {
  const candidate = staffingCandidate(state.staffingAssignmentCandidateId);
  const clientId = state.staffingMatchResult?.request?.clientId;
  const client = (state.clients || []).find((item) => item.id === clientId);
  if (!canStaffCandidate(candidate) || !clientId || !client || state.staffingAssignmentSubmitting) return;
  state.staffingAssignmentSubmitting = true;
  state.staffingAssignmentError = "";
  renderStaffingConfirmation();
  try {
    await assignClientProvider(clientId, candidate.provider.userId);
    candidate.caseAssignment = { status: "assigned", label: "Assigned to this client" };
    state.staffingAssignmentSubmitting = false;
    closeStaffingConfirmation();
    setSchedulingFeedback(staffingMessage, `${candidate.provider.name} was added to ${client.name}’s treatment team. No appointment was created.`, "success");
    renderStaffingResults();
    if (state.clientAssignmentsLoadedFor === clientId && currentClient()?.id === clientId) {
      await refreshClientAssignments();
    }
  } catch (error) {
    state.staffingAssignmentSubmitting = false;
    if (error.status === 409) {
      candidate.caseAssignment = { status: "assigned", label: "Already assigned to this client" };
      closeStaffingConfirmation();
      setSchedulingFeedback(staffingMessage, `${candidate.provider.name} is already assigned to ${client.name}. No appointment was created.`, "info");
      renderStaffingResults();
      return;
    }
    state.staffingAssignmentError = error.message || "Unable to staff this case.";
    renderStaffingConfirmation();
  }
}

function renderStaffingResults() {
  if (!staffingResults || !staffingMessage) return;
  if (state.staffingMatching) {
    setSchedulingFeedback(staffingMessage, "", "");
    staffingResults.innerHTML = '<div class="staffing-empty-state"><strong>Finding eligible providers…</strong><span>Checking service area, availability, and scheduling conflicts.</span></div>';
    return;
  }
  if (state.staffingMatchError) {
    setSchedulingFeedback(staffingMessage, state.staffingMatchError, "error");
    staffingResults.innerHTML = '<div class="staffing-empty-state is-error"><strong>Provider matching could not be completed.</strong><span>Review the request and try again.</span></div>';
    return;
  }
  const result = state.staffingMatchResult;
  if (!result) {
    staffingResults.innerHTML = '<div class="staffing-empty-state"><strong>Choose a client, service, location, and time to find providers.</strong><span>Staffing and scheduling happen only when you select an action.</span></div>';
    return;
  }
  const groups = result.groups || [];
  const candidateCount = groups.reduce((total, group) => total + (group.candidates || []).length, 0);
  if (!candidateCount) {
    setSchedulingFeedback(staffingMessage, "", "");
    staffingResults.innerHTML = '<div class="staffing-empty-state"><strong>No active providers are eligible for this service.</strong><span>No assignments or appointments were changed.</span></div>';
    return;
  }
  const zoneNotice = result.context?.serviceLocation?.hasCurrentOperationalZone === false
    ? '<p class="staffing-zone-notice">Service location does not have a current operational zone. Providers remain visible without a zone preference ranking.</p>'
    : "";
  staffingResults.innerHTML = `${zoneNotice}<div class="staffing-results-heading"><div><span>Provider results</span><strong>${candidateCount} eligible provider${candidateCount === 1 ? "" : "s"}</strong></div></div>${groups.map((group) => `
    <section class="staffing-result-group" aria-labelledby="staffing-group-${escapeHtml(group.key)}">
      <div class="staffing-result-heading">
        <h4 id="staffing-group-${escapeHtml(group.key)}">${escapeHtml(group.label)}</h4>
        <span>${group.candidates.length}</span>
      </div>
      <div class="staffing-candidate-list">
        ${group.candidates.length
          ? group.candidates.map(staffingCandidateCard).join("")
          : `<p class="staffing-group-empty">${escapeHtml(staffingEmptyGroupMessage(group.key))}</p>`}
      </div>
    </section>
  `).join("")}`;
}

function renderStaffing() {
  renderStaffingFormOptions();
  renderStaffingResults();
}

function handleStaffingClientChange() {
  closeStaffingConfirmation();
  closeStaffingSchedule();
  closeStaffingRecurring();
  state.staffingMatchResult = null;
  state.staffingMatchError = "";
  setSchedulingFeedback(staffingMessage, "", "");
  staffingLocationSelect.value = "";
  renderStaffing();
}

function handleStaffingCriteriaChange() {
  if (state.staffingMatching) return;
  closeStaffingConfirmation();
  closeStaffingSchedule();
  closeStaffingRecurring();
  state.staffingMatchResult = null;
  state.staffingMatchError = "";
  setSchedulingFeedback(staffingMessage, "", "");
  renderStaffingResults();
}

async function handleFindStaffingProviders(event) {
  event.preventDefault();
  if (!staffingMatchForm || state.staffingMatching) return;
  const formData = new FormData(staffingMatchForm);
  state.staffingMatching = true;
  state.staffingMatchError = "";
  state.staffingMatchResult = null;
  renderStaffing();
  try {
    state.staffingMatchResult = await findSchedulingProviderMatches({
      clientId: String(formData.get("clientId") || ""),
      cptCode: String(formData.get("cptCode") || ""),
      serviceLocationId: String(formData.get("serviceLocationId") || ""),
      date: String(formData.get("date") || ""),
      startTime: String(formData.get("startTime") || ""),
      endTime: String(formData.get("endTime") || ""),
      timezone: String(formData.get("timezone") || "America/New_York")
    });
  } catch (error) {
    state.staffingMatchError = error.message || "Unable to find provider matches.";
  } finally {
    state.staffingMatching = false;
    renderStaffing();
  }
}

const providerAvailabilityWeekdays = [
  ["monday", "Monday"],
  ["tuesday", "Tuesday"],
  ["wednesday", "Wednesday"],
  ["thursday", "Thursday"],
  ["friday", "Friday"],
  ["saturday", "Saturday"],
  ["sunday", "Sunday"]
];

function emptyProviderAvailabilityWeek() {
  return Object.fromEntries(providerAvailabilityWeekdays.map(([day]) => [day, []]));
}

function newProviderAvailabilityDraft() {
  return {
    effectiveDate: scheduleDateValue(new Date()),
    timezone: "America/New_York",
    weeklyAvailability: emptyProviderAvailabilityWeek()
  };
}

function providerAvailabilityDraftFromProfile(profile) {
  if (!profile) return newProviderAvailabilityDraft();
  return {
    effectiveDate: String(profile.effectiveDate || ""),
    timezone: String(profile.timezone || "America/New_York"),
    weeklyAvailability: Object.fromEntries(providerAvailabilityWeekdays.map(([day]) => [
      day,
      Array.isArray(profile.weeklyAvailability?.[day])
        ? profile.weeklyAvailability[day].map((block) => ({ start: String(block.start || ""), end: String(block.end || "") }))
        : []
    ]))
  };
}

function renderProviderAvailability() {
  if (!providerAvailabilityProvider || !providerAvailabilityForm || !providerAvailabilityWeek) return;
  const currentSelection = state.selectedProviderAvailabilityUserId;
  providerAvailabilityProvider.innerHTML = [
    '<option value="">Select a provider</option>',
    ...state.providerAvailabilityProviders.map((provider) => (
      `<option value="${escapeHtml(provider.id)}">${escapeHtml(provider.name)} (${escapeHtml(String(provider.role || "").toUpperCase())})</option>`
    ))
  ].join("");
  providerAvailabilityProvider.value = currentSelection;
  providerAvailabilityProvider.disabled = state.providerAvailabilityLoading || state.providerAvailabilitySaving;

  const draft = state.providerAvailabilityDraft || newProviderAvailabilityDraft();
  providerAvailabilityForm.elements.effectiveDate.value = draft.effectiveDate;
  providerAvailabilityForm.elements.timezone.value = draft.timezone;
  providerAvailabilityWeek.innerHTML = providerAvailabilityWeekdays.map(([day, label]) => {
    const blocks = draft.weeklyAvailability?.[day] || [];
    const blockMarkup = blocks.length
      ? blocks.map((block, index) => `
          <div class="provider-availability-block" data-availability-block="${index}">
            <label><span>Start</span><input type="time" value="${escapeHtml(block.start)}" data-availability-time="start" required></label>
            <label><span>End</span><input type="time" value="${escapeHtml(block.end)}" data-availability-time="end" required></label>
            <button type="button" class="secondary-button" data-availability-action="remove" data-day="${day}" data-index="${index}" aria-label="Remove ${label} availability block">Remove</button>
          </div>`).join("")
      : '<p class="muted provider-availability-none">No availability configured.</p>';
    return `
      <section class="provider-availability-day" data-availability-day="${day}">
        <div class="provider-availability-day-heading">
          <h4>${label}</h4>
          <button type="button" class="secondary-button" data-availability-action="add" data-day="${day}">Add block</button>
        </div>
        <div class="provider-availability-blocks">${blockMarkup}</div>
      </section>`;
  }).join("");

  const hasProvider = Boolean(currentSelection);
  const profile = state.providerAvailabilityProfile;
  if (state.providerAvailabilityLoading) {
    providerAvailabilityStatus.textContent = "Loading provider availability...";
    providerAvailabilityStatus.dataset.status = "loading";
  } else if (!hasProvider) {
    providerAvailabilityStatus.textContent = state.providerAvailabilityProviders.length
      ? "Select an active BCBA or RBT provider."
      : "No active BCBA or RBT providers are available.";
    providerAvailabilityStatus.dataset.status = "not-configured";
  } else if (!profile) {
    providerAvailabilityStatus.textContent = "No availability profile configured for this provider.";
    providerAvailabilityStatus.dataset.status = "not-configured";
  } else if (!profile.active) {
    providerAvailabilityStatus.textContent = `Availability is inactive. Saving will reactivate version ${profile.version + 1}.`;
    providerAvailabilityStatus.dataset.status = "inactive";
  } else {
    providerAvailabilityStatus.textContent = `Active availability · version ${profile.version}`;
    providerAvailabilityStatus.dataset.status = "active";
  }
  const controlsDisabled = !hasProvider || state.providerAvailabilityLoading || state.providerAvailabilitySaving;
  Array.from(providerAvailabilityForm.elements).forEach((element) => { element.disabled = controlsDisabled; });
  providerAvailabilitySaveButton.textContent = state.providerAvailabilitySaving ? "Saving..." : "Save changes";
  providerAvailabilityDeactivateButton.classList.toggle("hidden", !profile?.active);
  providerAvailabilityDeactivateButton.disabled = controlsDisabled;
  providerAvailabilityMessage.textContent = state.providerAvailabilityMessage;
  providerAvailabilityMessage.dataset.tone = !state.providerAvailabilityMessage
    ? ""
    : /saved|deactivated/i.test(state.providerAvailabilityMessage) ? "success" : "error";
}

async function ensureProviderAvailabilityLoaded({ force = false } = {}) {
  if (state.providerAvailabilityLoading) return;
  if (state.providerAvailabilityLoaded && !force) {
    renderProviderAvailability();
    return;
  }
  state.providerAvailabilityLoading = true;
  state.providerAvailabilityMessage = "";
  renderProviderAvailability();
  try {
    const payload = await getProviderAvailabilityProfiles();
    state.providerAvailabilityProviders = payload.providers || [];
    if (!state.providerAvailabilityProviders.some((provider) => provider.id === state.selectedProviderAvailabilityUserId)) {
      state.selectedProviderAvailabilityUserId = state.providerAvailabilityProviders[0]?.id || "";
    }
    state.providerAvailabilityLoaded = true;
    await loadSelectedProviderAvailability();
  } catch (error) {
    state.providerAvailabilityMessage = error.message;
    state.providerAvailabilityProfile = null;
    state.providerAvailabilityDraft = newProviderAvailabilityDraft();
  } finally {
    state.providerAvailabilityLoading = false;
    renderProviderAvailability();
  }
}

async function loadSelectedProviderAvailability() {
  const providerUserId = state.selectedProviderAvailabilityUserId;
  if (!providerUserId) {
    state.providerAvailabilityProfile = null;
    state.providerAvailabilityDraft = newProviderAvailabilityDraft();
    renderProviderAvailability();
    return;
  }
  state.providerAvailabilityLoading = true;
  state.providerAvailabilityMessage = "";
  renderProviderAvailability();
  try {
    const payload = await getProviderAvailability(providerUserId);
    if (providerUserId !== state.selectedProviderAvailabilityUserId) return;
    state.providerAvailabilityProfile = payload.profile || null;
    state.providerAvailabilityDraft = providerAvailabilityDraftFromProfile(payload.profile);
  } catch (error) {
    state.providerAvailabilityMessage = error.message;
    state.providerAvailabilityProfile = null;
    state.providerAvailabilityDraft = newProviderAvailabilityDraft();
  } finally {
    state.providerAvailabilityLoading = false;
    renderProviderAvailability();
  }
}

function syncProviderAvailabilityDraftFromForm() {
  if (!providerAvailabilityForm || !providerAvailabilityWeek) return;
  const weeklyAvailability = emptyProviderAvailabilityWeek();
  providerAvailabilityWeek.querySelectorAll("[data-availability-day]").forEach((daySection) => {
    const day = daySection.dataset.availabilityDay;
    weeklyAvailability[day] = Array.from(daySection.querySelectorAll("[data-availability-block]")).map((block) => ({
      start: block.querySelector('[data-availability-time="start"]')?.value || "",
      end: block.querySelector('[data-availability-time="end"]')?.value || ""
    }));
  });
  state.providerAvailabilityDraft = {
    effectiveDate: providerAvailabilityForm.elements.effectiveDate.value,
    timezone: providerAvailabilityForm.elements.timezone.value.trim(),
    weeklyAvailability
  };
}

function validateProviderAvailabilityDraft(draft) {
  const errors = [];
  const dateMatch = String(draft?.effectiveDate || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!dateMatch) {
    errors.push("Enter a valid effective date.");
  } else {
    const [, year, month, day] = dateMatch.map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
      errors.push("Enter a valid effective date.");
    }
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: String(draft?.timezone || "") }).format(new Date());
  } catch {
    errors.push("Enter a valid IANA timezone, such as America/New_York.");
  }
  const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  const weeklyAvailability = emptyProviderAvailabilityWeek();
  providerAvailabilityWeekdays.forEach(([day, label]) => {
    const blocks = Array.isArray(draft?.weeklyAvailability?.[day]) ? draft.weeklyAvailability[day] : [];
    weeklyAvailability[day] = blocks.map((block) => ({
      start: String(block.start || "").trim(),
      end: String(block.end || "").trim()
    })).sort((left, right) => left.start.localeCompare(right.start) || left.end.localeCompare(right.end));
    const seen = new Set();
    weeklyAvailability[day].forEach((block) => {
      if (!timePattern.test(block.start) || !timePattern.test(block.end)) {
        errors.push(`${label} blocks require valid start and end times.`);
      } else if (block.start >= block.end) {
        errors.push(`${label} end time must be after start time; cross-midnight blocks are not supported.`);
      }
      const key = `${block.start}-${block.end}`;
      if (seen.has(key)) errors.push(`${label} contains a duplicate availability block.`);
      seen.add(key);
    });
    for (let index = 1; index < weeklyAvailability[day].length; index += 1) {
      if (weeklyAvailability[day][index].start < weeklyAvailability[day][index - 1].end) {
        errors.push(`${label} availability blocks must not overlap.`);
        break;
      }
    }
  });
  return {
    payload: {
      effectiveDate: String(draft?.effectiveDate || ""),
      timezone: String(draft?.timezone || "").trim(),
      weeklyAvailability
    },
    errors: [...new Set(errors)]
  };
}

async function handleProviderAvailabilityProviderChange() {
  state.selectedProviderAvailabilityUserId = providerAvailabilityProvider.value;
  await loadSelectedProviderAvailability();
}

function handleProviderAvailabilityWeekClick(event) {
  const button = event.target.closest("[data-availability-action]");
  if (!button || state.providerAvailabilitySaving) return;
  syncProviderAvailabilityDraftFromForm();
  const day = button.dataset.day;
  const blocks = state.providerAvailabilityDraft?.weeklyAvailability?.[day];
  if (!Array.isArray(blocks)) return;
  if (button.dataset.availabilityAction === "add") blocks.push({ start: "09:00", end: "17:00" });
  if (button.dataset.availabilityAction === "remove") blocks.splice(Number(button.dataset.index), 1);
  state.providerAvailabilityMessage = "";
  renderProviderAvailability();
}

async function handleSaveProviderAvailability(event) {
  event.preventDefault();
  if (!state.selectedProviderAvailabilityUserId || state.providerAvailabilitySaving) return;
  syncProviderAvailabilityDraftFromForm();
  const validation = validateProviderAvailabilityDraft(state.providerAvailabilityDraft);
  if (validation.errors.length) {
    state.providerAvailabilityMessage = validation.errors.join(" ");
    renderProviderAvailability();
    return;
  }
  state.providerAvailabilitySaving = true;
  state.providerAvailabilityMessage = "";
  renderProviderAvailability();
  try {
    const profile = state.providerAvailabilityProfile
      ? await updateProviderAvailability(state.selectedProviderAvailabilityUserId, {
          ...validation.payload,
          expectedVersion: state.providerAvailabilityProfile.version
        })
      : await createProviderAvailability({
          providerUserId: state.selectedProviderAvailabilityUserId,
          ...validation.payload
        });
    state.providerAvailabilityProfile = profile;
    state.providerAvailabilityDraft = providerAvailabilityDraftFromProfile(profile);
    state.providerAvailabilityMessage = "Provider availability saved.";
  } catch (error) {
    state.providerAvailabilityMessage = error.message;
  } finally {
    state.providerAvailabilitySaving = false;
    renderProviderAvailability();
  }
}

async function handleDeactivateProviderAvailability() {
  const profile = state.providerAvailabilityProfile;
  if (!profile?.active || state.providerAvailabilitySaving) return;
  if (!window.confirm("Deactivate this provider's recurring availability? The saved history will be retained.")) return;
  state.providerAvailabilitySaving = true;
  state.providerAvailabilityMessage = "";
  renderProviderAvailability();
  try {
    state.providerAvailabilityProfile = await deactivateProviderAvailability(profile.providerUserId, profile.version);
    state.providerAvailabilityMessage = "Provider availability deactivated.";
  } catch (error) {
    state.providerAvailabilityMessage = error.message;
  } finally {
    state.providerAvailabilitySaving = false;
    renderProviderAvailability();
  }
}

function providerZoneDraftFromProfile(profile) {
  return { primaryZone: profile?.primaryZone || "", acceptableZones: [...(profile?.acceptableZones || [])] };
}

function syncProviderZoneDraft() {
  state.providerZoneDraft = {
    primaryZone: providerZonePrimary?.value || "",
    acceptableZones: Array.from(providerZoneAcceptable?.querySelectorAll('input[type="checkbox"]:checked') || []).map((input) => input.value)
  };
}

function renderProviderZones() {
  if (!providerZoneProvider || !providerZoneForm) return;
  const draft = state.providerZoneDraft || providerZoneDraftFromProfile(null);
  providerZoneProvider.innerHTML = ['<option value="">Select a provider</option>', ...state.providerZoneProviders.map((provider) => `<option value="${escapeHtml(provider.id)}">${escapeHtml(provider.name)} (${escapeHtml(provider.role.toUpperCase())})</option>`)].join("");
  providerZoneProvider.value = state.selectedProviderZoneUserId;
  const legacyPrimary = draft.primaryZone && !state.providerZoneValues.includes(draft.primaryZone) ? draft.primaryZone : "";
  const legacyAcceptable = draft.acceptableZones.filter((zone) => !state.providerZoneValues.includes(zone));
  const legacyZones = [...new Set([legacyPrimary, ...legacyAcceptable].filter(Boolean))];
  providerZonePrimary.innerHTML = [
    '<option value="">Select a primary service area</option>',
    ...state.providerZoneValues.map((zone) => `<option value="${escapeHtml(zone)}">${escapeHtml(zone)}</option>`),
    ...(legacyPrimary ? [`<option value="${escapeHtml(legacyPrimary)}" disabled>${escapeHtml(legacyPrimary)} (legacy — select an operational zone)</option>`] : [])
  ].join("");
  providerZonePrimary.value = draft.primaryZone;
  providerZoneAcceptable.innerHTML = state.providerZoneValues.map((zone) => `
    <label class="provider-zone-option"><input type="checkbox" value="${escapeHtml(zone)}" ${draft.acceptableZones.includes(zone) ? "checked" : ""} ${zone === draft.primaryZone ? "disabled" : ""}><span>${escapeHtml(zone)}</span></label>
  `).join("");
  const profile = state.providerZoneProfile;
  const hasProvider = Boolean(state.selectedProviderZoneUserId);
  providerZoneStatus.textContent = state.providerZonesLoading ? "Loading provider zones..." : !hasProvider
    ? (state.providerZoneProviders.length ? "Select an active BCBA or RBT provider." : "No eligible providers")
    : !profile ? "No service-area preferences configured for this provider."
      : profile.active ? `Active · Version ${profile.version}` : `Inactive · Saving will reactivate version ${profile.version + 1}`;
  providerZoneStatus.dataset.status = state.providerZonesLoading ? "loading" : !profile ? "not-configured" : profile.active ? "active" : "inactive";
  if (providerZoneLegacy) {
    providerZoneLegacy.classList.toggle("hidden", !legacyZones.length);
    providerZoneLegacy.textContent = legacyZones.length
      ? `Legacy saved area${legacyZones.length === 1 ? "" : "s"}: ${legacyZones.join(", ")}. Select operational service areas before saving; the stored profile remains unchanged until then.`
      : "";
  }
  const disabled = !hasProvider || state.providerZonesLoading || state.providerZonesSaving;
  providerZoneProvider.disabled = state.providerZonesLoading || state.providerZonesSaving;
  Array.from(providerZoneForm.elements).forEach((element) => { element.disabled = disabled || (element.type === "checkbox" && element.value === draft.primaryZone); });
  providerZoneSaveButton.disabled = disabled || Boolean(legacyPrimary);
  providerZoneSaveButton.textContent = state.providerZonesSaving ? "Saving..." : "Save changes";
  providerZoneDeactivateButton.classList.toggle("hidden", !profile?.active);
  providerZoneMessage.textContent = state.providerZoneMessage;
  providerZoneMessage.dataset.tone = !state.providerZoneMessage
    ? ""
    : /saved|deactivated/i.test(state.providerZoneMessage) ? "success" : "error";
}

async function ensureProviderZonesLoaded({ force = false } = {}) {
  if (state.providerZonesLoading) return;
  if (state.providerZonesLoaded && !force) return renderProviderZones();
  state.providerZonesLoading = true;
  renderProviderZones();
  try {
    const payload = await getProviderZoneProfiles();
    state.providerZoneProviders = payload.providers || [];
    state.providerZoneValues = payload.zones || [];
    if (!state.providerZoneProviders.some((provider) => provider.id === state.selectedProviderZoneUserId)) state.selectedProviderZoneUserId = state.providerZoneProviders[0]?.id || "";
    state.providerZonesLoaded = true;
    await loadSelectedProviderZones();
  } catch (error) {
    state.providerZoneMessage = error.message;
  } finally {
    state.providerZonesLoading = false;
    renderProviderZones();
  }
}

async function loadSelectedProviderZones() {
  const providerUserId = state.selectedProviderZoneUserId;
  if (!providerUserId) {
    state.providerZoneProfile = null;
    state.providerZoneDraft = providerZoneDraftFromProfile(null);
    return renderProviderZones();
  }
  state.providerZonesLoading = true;
  state.providerZoneMessage = "";
  renderProviderZones();
  try {
    const payload = await getProviderZones(providerUserId);
    if (providerUserId !== state.selectedProviderZoneUserId) return;
    state.providerZoneProfile = payload.profile || null;
    state.providerZoneDraft = providerZoneDraftFromProfile(payload.profile);
  } catch (error) {
    state.providerZoneMessage = error.message;
  } finally {
    state.providerZonesLoading = false;
    renderProviderZones();
  }
}

async function handleProviderZoneProviderChange() {
  state.selectedProviderZoneUserId = providerZoneProvider.value;
  await loadSelectedProviderZones();
}

function handleProviderZonePrimaryChange() {
  syncProviderZoneDraft();
  state.providerZoneDraft.acceptableZones = state.providerZoneDraft.acceptableZones.filter((zone) => zone !== state.providerZoneDraft.primaryZone);
  renderProviderZones();
}

async function handleSaveProviderZones(event) {
  event.preventDefault();
  if (!state.selectedProviderZoneUserId || state.providerZonesSaving) return;
  syncProviderZoneDraft();
  if (!state.providerZoneDraft.primaryZone) {
    state.providerZoneMessage = "Choose a primary zone.";
    return renderProviderZones();
  }
  state.providerZonesSaving = true;
  state.providerZoneMessage = "";
  renderProviderZones();
  try {
    const profile = state.providerZoneProfile
      ? await updateProviderZones(state.selectedProviderZoneUserId, { ...state.providerZoneDraft, expectedVersion: state.providerZoneProfile.version })
      : await createProviderZones({ providerUserId: state.selectedProviderZoneUserId, ...state.providerZoneDraft });
    state.providerZoneProfile = profile;
    state.providerZoneDraft = providerZoneDraftFromProfile(profile);
    state.providerZoneMessage = "Provider zone preferences saved.";
  } catch (error) {
    state.providerZoneMessage = error.message;
  } finally {
    state.providerZonesSaving = false;
    renderProviderZones();
  }
}

async function handleDeactivateProviderZones() {
  const profile = state.providerZoneProfile;
  if (!profile?.active || state.providerZonesSaving) return;
  if (!window.confirm("Deactivate this provider's zone preferences? The saved profile will be retained.")) return;
  state.providerZonesSaving = true;
  renderProviderZones();
  try {
    state.providerZoneProfile = await deactivateProviderZones(profile.providerUserId, profile.version);
    state.providerZoneMessage = "Provider zone preferences deactivated.";
  } catch (error) {
    state.providerZoneMessage = error.message;
  } finally {
    state.providerZonesSaving = false;
    renderProviderZones();
  }
}

function scheduleMonday(date = new Date()) {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const daysSinceMonday = (monday.getDay() + 6) % 7;
  monday.setDate(monday.getDate() - daysSinceMonday);
  return monday;
}

function addScheduleDays(date, days) {
  const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  result.setDate(result.getDate() + days);
  return result;
}

function ensureScheduleWeekStart() {
  const selected = parseDateOnly(state.scheduleWeekStart);
  if (selected) return selected;
  const monday = scheduleMonday(new Date());
  state.scheduleWeekStart = scheduleDateValue(monday);
  return monday;
}

function scheduleWeekRangeValues() {
  const start = ensureScheduleWeekStart();
  const end = addScheduleDays(start, 6);
  return {
    start,
    end,
    startDate: scheduleDateValue(start),
    endDate: scheduleDateValue(end)
  };
}

function scheduleWeekDates() {
  const { start } = scheduleWeekRangeValues();
  return Array.from({ length: 7 }, (_, index) => addScheduleDays(start, index));
}

function changeScheduleWeek(days) {
  closeAppointmentDetails();
  const start = ensureScheduleWeekStart();
  state.scheduleWeekStart = scheduleDateValue(addScheduleDays(start, days));
  void ensureScheduleWeekLoaded({ force: true });
}

function showCurrentScheduleWeek() {
  closeAppointmentDetails();
  state.scheduleWeekStart = scheduleDateValue(scheduleMonday(new Date()));
  void ensureScheduleWeekLoaded({ force: true });
}

function canonicalScheduleServiceCode(session) {
  const serviceType = String(session?.serviceType || "").trim();
  if (serviceType === "parent-training") return "97156";
  return serviceType || "97153";
}

function scheduleSessionSummary(session) {
  return {
    id: String(session?.id || ""),
    clientId: String(session?.clientId || ""),
    date: String(session?.date || "").slice(0, 10),
    serviceCode: canonicalScheduleServiceCode(session),
    startTime: String(session?.startTime || ""),
    endTime: String(session?.endTime || ""),
    setting: String(session?.setting || "")
  };
}

function scheduleAppointmentSummary(appointment) {
  return {
    id: String(appointment?.id || ""),
    clientId: String(appointment?.clientId || ""),
    serviceCode: String(appointment?.serviceCode || ""),
    providerUserId: String(
      (appointment?.providerAssignments || []).find((assignment) => assignment.assignmentRole === "primary")?.userId || ""
    ),
    scheduledStartAt: String(appointment?.scheduledStartAt || ""),
    scheduledEndAt: String(appointment?.scheduledEndAt || ""),
    timeZone: String(appointment?.timeZone || ""),
    settingType: String(appointment?.settingType || ""),
    status: String(appointment?.status || "scheduled")
  };
}

async function ensureAppointmentOptions({ force = false } = {}) {
  if (state.appointmentOptionsLoading) return;
  if (state.appointmentOptionsLoaded && !force) return;
  state.appointmentOptionsLoading = true;
  try {
    const payload = await getAppointmentOptions();
    state.appointmentClients = payload.clients || [];
    state.appointmentProviders = payload.providers || [];
    state.appointmentOptionsLoaded = true;
  } finally {
    state.appointmentOptionsLoading = false;
  }
}

async function ensureScheduleWeekLoaded({ force = false } = {}) {
  const { startDate, endDate } = scheduleWeekRangeValues();
  if (!force
    && state.scheduleLoadedStartDate === startDate
    && state.scheduleLoadedEndDate === endDate
    && !state.scheduleLoadError) {
    renderSchedule();
    return;
  }

  const requestId = state.scheduleRequestId + 1;
  state.scheduleRequestId = requestId;
  state.scheduleLoading = true;
  state.scheduleLoadError = "";
  renderSchedule();

  try {
    const [sessionPayload, appointmentPayload] = await Promise.all([
      getVisibleSessions({ startDate, endDate }),
      getAppointments({ startDate, endDate }),
      ensureAppointmentOptions()
    ]);
    if (requestId !== state.scheduleRequestId) return;
    state.scheduleSessions = (sessionPayload.sessions || []).map(scheduleSessionSummary);
    state.scheduleAppointments = (appointmentPayload.appointments || []).map(scheduleAppointmentSummary);
    state.scheduleLoadedStartDate = startDate;
    state.scheduleLoadedEndDate = endDate;
  } catch (error) {
    if (requestId !== state.scheduleRequestId) return;
    state.scheduleSessions = [];
    state.scheduleAppointments = [];
    state.scheduleLoadedStartDate = "";
    state.scheduleLoadedEndDate = "";
    state.scheduleLoadError = error.message || "Unable to load the schedule for this week.";
  } finally {
    if (requestId !== state.scheduleRequestId) return;
    state.scheduleLoading = false;
    renderSchedule();
  }
}

function canCreateAppointments() {
  return ["admin", "bcba"].includes(state.currentUser?.role || "");
}

function canEditAppointments() {
  return ["admin", "bcba"].includes(state.currentUser?.role || "");
}

function canCancelAppointments() {
  return ["admin", "bcba"].includes(state.currentUser?.role || "");
}

function canConfirmAppointments() {
  return ["admin", "bcba"].includes(state.currentUser?.role || "");
}

function canConfirmAppointment(appointment = state.selectedAppointmentDetails) {
  return canConfirmAppointments() && appointment?.status === "scheduled";
}

function canCancelAppointment(appointment = state.selectedAppointmentDetails) {
  return canCancelAppointments() && ["scheduled", "confirmed"].includes(appointment?.status || "");
}

function renderScheduleAccessControls() {
  scheduleAddAppointmentButton?.classList.toggle("hidden", !canCreateAppointments());
}

function appointmentProviderIsEligible(provider, serviceCode) {
  return Boolean(provider?.eligibleServiceCodes?.includes(String(serviceCode || "")));
}

function renderAppointmentClientOptions() {
  const select = appointmentForm?.elements?.clientId;
  if (!select) return;
  const selectedId = select.value;
  select.innerHTML = [
    '<option value="">Select an active client</option>',
    ...state.appointmentClients.map((client) => (
      `<option value="${escapeHtml(client.id)}">${escapeHtml(client.name)}</option>`
    ))
  ].join("");
  if (state.appointmentClients.some((client) => client.id === selectedId)) select.value = selectedId;
}

function canonicalAppointmentSettingType(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (["home", "clinic", "school", "community", "telehealth", "other"].includes(normalized)) return normalized;
  if (/\b(home|house)\b/.test(normalized)) return "home";
  if (/\bschool\b/.test(normalized)) return "school";
  if (/\bclinic\b/.test(normalized)) return "clinic";
  if (/\bcommunity\b/.test(normalized)) return "community";
  if (/\btelehealth\b/.test(normalized)) return "telehealth";
  return normalized ? "other" : "";
}

function normalizeClientServiceLocation(location, index = 0) {
  if (typeof location === "string") {
    const label = location.trim();
    return label ? {
      id: "",
      label,
      settingType: canonicalAppointmentSettingType(label),
      zone: "",
      operationalNote: "",
      isPrimary: false,
      isActive: true,
      addressLine1: "",
      addressLine2: "",
      city: "",
      state: "",
      postalCode: ""
    } : null;
  }
  const address = location?.address || {};
  const label = String(location?.label || location?.name || location?.settingType || location?.type || `Service location ${index + 1}`).trim();
  if (!label) return null;
  return {
    id: String(location?.id || "").trim(),
    label,
    settingType: canonicalAppointmentSettingType(location?.settingType || location?.type || label),
    zone: String(location?.zone || "").trim(),
    operationalNote: String(location?.operationalNote || "").trim(),
    isPrimary: Boolean(location?.isPrimary),
    isActive: location?.isActive !== false,
    addressLine1: String(location?.addressLine1 || address.line1 || "").trim(),
    addressLine2: String(location?.addressLine2 || address.line2 || "").trim(),
    city: String(location?.city || address.city || "").trim(),
    state: String(location?.state || address.state || "").trim(),
    postalCode: String(location?.postalCode || address.postalCode || address.zip || "").trim()
  };
}

function clientServiceLocations(clientId) {
  const client = state.clients.find((item) => item.id === clientId);
  if (!client) return [];
  const profileLocations = Array.isArray(client.profile?.serviceLocations) ? client.profile.serviceLocations : [];
  const legacyStructuredLocations = Array.isArray(client.serviceLocations) ? client.serviceLocations : [];
  const savedLocations = profileLocations.length ? profileLocations : legacyStructuredLocations;
  if (savedLocations.length) {
    return savedLocations
    .map(normalizeClientServiceLocation)
    .filter((location) => location && location.isActive !== false);
  }
  return legacyDefaultSettingLocations(client.defaultSetting);
}

function activeStructuredClientServiceLocations(clientId) {
  const client = state.clients.find((item) => item.id === clientId);
  const locations = Array.isArray(client?.profile?.serviceLocations) ? client.profile.serviceLocations : [];
  return locations
    .map(normalizeClientServiceLocation)
    .filter((location) => location?.id && location.isActive !== false);
}

function appointmentServiceLocationsForMode(clientId, isRecurring) {
  return isRecurring
    ? activeStructuredClientServiceLocations(clientId)
    : clientServiceLocations(clientId);
}

function legacyDefaultSettingLocations(defaultSetting) {
  const rawValue = String(defaultSetting || "").trim();
  if (!rawValue) return [];
  const recognizedTypes = [...rawValue.toLowerCase().matchAll(/\b(home|clinic|school|community|telehealth)\b/g)]
    .map((match) => match[1])
    .filter((settingType, index, values) => values.indexOf(settingType) === index);
  if (recognizedTypes.length > 1) {
    return recognizedTypes.map((settingType) => normalizeClientServiceLocation({
      label: settingType.charAt(0).toUpperCase() + settingType.slice(1),
      settingType
    })).filter(Boolean);
  }
  const defaultLocation = normalizeClientServiceLocation(rawValue);
  return defaultLocation ? [defaultLocation] : [];
}

function appointmentLocationIcon(location) {
  const settingType = location?.settingType || canonicalAppointmentSettingType(location?.label);
  return ({ home: "🏠", school: "🏫", clinic: "🏥", community: "🌳", telehealth: "💻" })[settingType] || "📍";
}

function selectedAppointmentServiceLocation(formData = null) {
  const rawIndex = formData
    ? String(formData.get("serviceLocationIndex") || "")
    : String(appointmentForm?.elements?.serviceLocationIndex?.value || "");
  if (!/^\d+$/.test(rawIndex)) return null;
  return state.appointmentServiceLocations[Number(rawIndex)] || null;
}

function appointmentWeekdayForDate(dateValue) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateValue || ""))) return 1;
  const [year, month, day] = dateValue.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function appointmentRecurrenceRowMarkup({ weekday = 1, startLocalTime = "09:00", endLocalTime = "10:00" } = {}) {
  const weekdayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  return `
    <div class="appointment-recurrence-row" data-appointment-recurrence-row>
      <label>
        Weekday
        <select name="recurrenceWeekday" required>
          ${weekdayNames.map((name, value) => `<option value="${value}"${value === Number(weekday) ? " selected" : ""}>${name}</option>`).join("")}
        </select>
      </label>
      <label>
        Start time
        <input type="time" name="recurrenceStartTime" value="${escapeHtml(startLocalTime)}" required>
      </label>
      <label>
        End time
        <input type="time" name="recurrenceEndTime" value="${escapeHtml(endLocalTime)}" required>
      </label>
      <button type="button" class="secondary-button" data-remove-recurrence-day>Remove</button>
    </div>
  `;
}

function resetAppointmentRecurrenceRows(weekday = 1) {
  if (!appointmentRecurrenceRows) return;
  appointmentRecurrenceRows.innerHTML = appointmentRecurrenceRowMarkup({ weekday });
  updateAppointmentRecurrenceControls();
}

function appointmentRecurrenceRowValues(formData) {
  const weekdays = formData.getAll("recurrenceWeekday");
  const startTimes = formData.getAll("recurrenceStartTime");
  const endTimes = formData.getAll("recurrenceEndTime");
  return weekdays.map((weekday, index) => ({
    weekday: Number(weekday),
    startLocalTime: String(startTimes[index] || ""),
    endLocalTime: String(endTimes[index] || "")
  }));
}

function updateAppointmentRecurrenceControls() {
  const rows = [...(appointmentRecurrenceRows?.querySelectorAll("[data-appointment-recurrence-row]") || [])];
  const selectedWeekdays = rows.map((row) => row.querySelector('[name="recurrenceWeekday"]')?.value || "");
  const recurrenceEnabled = Boolean(appointmentForm?.elements?.repeat?.checked);
  rows.forEach((row, rowIndex) => {
    const select = row.querySelector('[name="recurrenceWeekday"]');
    [...(select?.options || [])].forEach((option) => {
      option.disabled = selectedWeekdays.some((value, index) => index !== rowIndex && value === option.value);
    });
    const remove = row.querySelector("[data-remove-recurrence-day]");
    if (remove) remove.disabled = !recurrenceEnabled || rows.length === 1;
  });
  if (appointmentAddRecurrenceDayButton) {
    appointmentAddRecurrenceDayButton.disabled = !recurrenceEnabled || rows.length >= 7;
    appointmentAddRecurrenceDayButton.classList.toggle("hidden", rows.length >= 7);
  }
}

function addAppointmentRecurrenceRow() {
  if (!appointmentRecurrenceRows || !appointmentForm?.elements?.repeat?.checked) return;
  const used = new Set([...appointmentRecurrenceRows.querySelectorAll('[name="recurrenceWeekday"]')].map((select) => Number(select.value)));
  const weekday = [0, 1, 2, 3, 4, 5, 6].find((value) => !used.has(value));
  if (weekday === undefined) return;
  appointmentRecurrenceRows.insertAdjacentHTML("beforeend", appointmentRecurrenceRowMarkup({ weekday }));
  updateAppointmentRecurrenceControls();
}

function handleAppointmentRecurrenceRowClick(event) {
  const removeButton = event.target.closest("[data-remove-recurrence-day]");
  if (!removeButton || !appointmentRecurrenceRows) return;
  const rows = appointmentRecurrenceRows.querySelectorAll("[data-appointment-recurrence-row]");
  if (rows.length <= 1) return;
  removeButton.closest("[data-appointment-recurrence-row]")?.remove();
  updateAppointmentRecurrenceControls();
}

function applyAppointmentRecurrenceMode() {
  const preferredLocationId = selectedAppointmentServiceLocation()?.id || "";
  const isRecurring = Boolean(appointmentForm?.elements?.repeat?.checked);
  appointmentSingleTimeFields?.classList.toggle("hidden", isRecurring);
  appointmentRecurrenceFields?.classList.toggle("hidden", !isRecurring);
  appointmentSingleTimeFields?.querySelectorAll("input").forEach((input) => {
    input.disabled = isRecurring;
  });
  appointmentRecurrenceFields?.querySelectorAll("input, select").forEach((input) => {
    input.disabled = !isRecurring;
  });
  if (appointmentFormDescription) {
    appointmentFormDescription.textContent = isRecurring
      ? "Create a bounded recurring appointment series. This does not create clinical sessions or SOAP notes."
      : "Create one scheduled appointment. This does not create a clinical session or SOAP note.";
  }
  renderAppointmentServiceLocations({ preferredLocationId });
  updateAppointmentRecurrenceControls();
  setAppointmentFormBusy(state.appointmentSubmitting);
}

function resetAppointmentRecurrenceForm(weekday = 1) {
  state.recurringSeriesRequestId = "";
  state.recurringSeriesRequestSignature = "";
  if (appointmentForm?.elements?.repeat) appointmentForm.elements.repeat.checked = false;
  resetAppointmentRecurrenceRows(weekday);
  applyAppointmentRecurrenceMode();
}

function syncAppointmentSettingFromLocation() {
  const location = selectedAppointmentServiceLocation();
  if (appointmentSettingDisplay) {
    appointmentSettingDisplay.value = location?.settingType ? scheduleSettingLabel(location.settingType) : "";
  }
  if (appointmentZoneDisplay) appointmentZoneDisplay.value = location
    ? String(location.zone || "Not assigned")
    : "";
}

function renderAppointmentServiceLocations({ preferredLocationId = "" } = {}) {
  const select = appointmentForm?.elements?.serviceLocationIndex;
  const clientId = appointmentForm?.elements?.clientId?.value || "";
  if (!select) return;
  const isRecurring = Boolean(appointmentForm?.elements?.repeat?.checked);
  const previouslySelectedId = preferredLocationId || selectedAppointmentServiceLocation()?.id || "";
  state.appointmentServiceLocations = appointmentServiceLocationsForMode(clientId, isRecurring);
  if (!clientId) {
    select.innerHTML = '<option value="">Select a client first</option>';
    if (appointmentLocationHelp) appointmentLocationHelp.textContent = "Locations are reused from the Client Profile.";
    syncAppointmentSettingFromLocation();
    return;
  }
  if (!state.appointmentServiceLocations.length) {
    select.innerHTML = `<option value="">${isRecurring ? "No active structured Service Locations" : "No saved service locations"}</option>`;
    if (appointmentLocationHelp) appointmentLocationHelp.textContent = isRecurring
      ? "Recurring series require an active structured Service Location. Update the Client Profile before scheduling."
      : "Add or reactivate a structured Service Location in the Client Profile before scheduling.";
    syncAppointmentSettingFromLocation();
    return;
  }
  const multipleLocations = state.appointmentServiceLocations.length > 1;
  select.innerHTML = [
    ...(multipleLocations ? ['<option value="">Select a service location</option>'] : []),
    ...state.appointmentServiceLocations.map((location, index) => (
      `<option value="${index}">${appointmentLocationIcon(location)} ${escapeHtml(location.label)}</option>`
    ))
  ].join("");
  const preferredIndex = state.appointmentServiceLocations.findIndex((location) => location.id === previouslySelectedId);
  const primaryIndex = state.appointmentServiceLocations.findIndex((location) => location.isPrimary);
  if (preferredIndex >= 0) select.value = String(preferredIndex);
  else if (!multipleLocations) select.value = "0";
  else if (primaryIndex >= 0) select.value = String(primaryIndex);
  if (appointmentLocationHelp) {
    appointmentLocationHelp.textContent = multipleLocations && primaryIndex < 0
      ? "Choose one of the saved Client Profile locations."
      : multipleLocations
        ? "The Primary Client Profile location was selected automatically."
      : "Automatically selected from the Client Profile.";
  }
  syncAppointmentSettingFromLocation();
}

function showAppointmentFormMessage(message, { isError = false } = {}) {
  if (!appointmentFormMessage) return;
  appointmentFormMessage.textContent = String(message || "");
  appointmentFormMessage.classList.toggle("appointment-form-error", isError && Boolean(message));
  if (isError && message) {
    appointmentFormMessage.scrollIntoView({ block: "nearest" });
    appointmentFormMessage.focus({ preventScroll: true });
  }
}

function renderAppointmentProviderOptions() {
  const select = appointmentForm?.elements?.providerUserId;
  if (!select) return;
  const serviceCode = appointmentForm.elements.serviceCode.value;
  const selectedId = select.value;
  const providers = state.appointmentProviders.filter((provider) => appointmentProviderIsEligible(provider, serviceCode));
  select.innerHTML = [
    `<option value="">${["97151", "97153", "97155", "97156"].includes(serviceCode) ? "Select an active provider" : "Select a service code first"}</option>`,
    ...providers.map((provider) => (
      `<option value="${escapeHtml(provider.id)}">${escapeHtml(provider.name)} (${escapeHtml(provider.role.toUpperCase())})</option>`
    ))
  ].join("");
  if (providers.some((provider) => provider.id === selectedId)) select.value = selectedId;
}

function setAppointmentFormBusy(isBusy) {
  if (appointmentFormFields) appointmentFormFields.disabled = isBusy;
  if (appointmentSubmitButton) {
    appointmentSubmitButton.disabled = isBusy;
    const isRecurring = Boolean(appointmentForm?.elements?.repeat?.checked);
    appointmentSubmitButton.textContent = state.appointmentSubmitting
      ? (isRecurring ? "Creating series…" : "Creating…")
      : (isRecurring ? "Create Recurring Series" : "Create Appointment");
  }
}

async function openAppointmentForm() {
  if (!canCreateAppointments() || !appointmentModal || !appointmentForm) return;
  appointmentModal.classList.remove("hidden");
  appointmentModal.setAttribute("aria-hidden", "false");
  showAppointmentFormMessage("Loading active clients and eligible providers…");
  setAppointmentFormBusy(true);
  const { startDate, endDate } = scheduleWeekRangeValues();
  appointmentForm.elements.date.min = startDate;
  appointmentForm.elements.date.max = endDate;
  appointmentForm.elements.date.value = startDate;
  appointmentForm.elements.recurrenceStartDate.value = startDate;
  appointmentForm.elements.recurrenceEndDate.value = "";
  resetAppointmentRecurrenceRows(appointmentWeekdayForDate(startDate));
  applyAppointmentRecurrenceMode();
  try {
    await ensureAppointmentOptions({ force: true });
    renderAppointmentClientOptions();
    renderAppointmentServiceLocations();
    renderAppointmentProviderOptions();
    showAppointmentFormMessage(state.appointmentClients.length
      ? ""
      : "No active clients are available for your agency.");
    setAppointmentFormBusy(false);
    appointmentForm.elements.clientId.focus();
  } catch (error) {
    showAppointmentFormMessage(error.message || "Unable to load appointment form options.", { isError: true });
  }
}

function closeAppointmentForm() {
  if (state.appointmentSubmitting || !appointmentModal) return;
  appointmentModal.classList.add("hidden");
  appointmentModal.setAttribute("aria-hidden", "true");
  showAppointmentFormMessage("");
  appointmentForm?.reset();
  resetAppointmentRecurrenceForm();
}

function zonedAppointmentTimestamp(dateValue, timeValue, timeZone) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateValue) || !/^\d{2}:\d{2}$/.test(timeValue) || !timeZone) return "";
  const [year, month, day] = dateValue.split("-").map(Number);
  const [hour, minute] = timeValue.split(":").map(Number);
  const targetUtc = Date.UTC(year, month - 1, day, hour, minute);
  let instant = targetUtc;
  let formatter;
  try {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    });
  } catch {
    return "";
  }
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(instant)).map((part) => [part.type, part.value]));
    const observedUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
    instant += targetUtc - observedUtc;
  }
  const verified = Object.fromEntries(formatter.formatToParts(new Date(instant)).map((part) => [part.type, part.value]));
  if (`${verified.year}-${verified.month}-${verified.day}` !== dateValue || `${verified.hour}:${verified.minute}` !== timeValue) return "";
  const offsetMinutes = Math.round((targetUtc - instant) / 60000);
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const absoluteOffset = Math.abs(offsetMinutes);
  const offset = `${sign}${String(Math.floor(absoluteOffset / 60)).padStart(2, "0")}:${String(absoluteOffset % 60).padStart(2, "0")}`;
  return `${dateValue}T${timeValue}:00${offset}`;
}

function appointmentFormPayload(formData) {
  const date = String(formData.get("date") || "");
  const timeZone = String(formData.get("timeZone") || "");
  const serviceLocation = selectedAppointmentServiceLocation(formData) || {};
  return {
    clientId: String(formData.get("clientId") || ""),
    serviceCode: String(formData.get("serviceCode") || ""),
    providerAssignments: [{
      userId: String(formData.get("providerUserId") || ""),
      assignmentRole: "primary"
    }],
    scheduledStartAt: zonedAppointmentTimestamp(date, String(formData.get("startTime") || ""), timeZone),
    scheduledEndAt: zonedAppointmentTimestamp(date, String(formData.get("endTime") || ""), timeZone),
    timeZone,
    settingType: canonicalAppointmentSettingType(serviceLocation.settingType || serviceLocation.label),
    locationId: String(serviceLocation.id || ""),
    locationSnapshot: {
      label: String(serviceLocation.label || ""),
      zone: String(serviceLocation.zone || ""),
      addressLine1: String(serviceLocation.addressLine1 || ""),
      addressLine2: String(serviceLocation.addressLine2 || ""),
      city: String(serviceLocation.city || ""),
      state: String(serviceLocation.state || ""),
      postalCode: String(serviceLocation.postalCode || ""),
      operationalNote: String(serviceLocation.operationalNote || "")
    },
    notes: String(formData.get("notes") || "").trim()
  };
}

function recurringSeriesFormPayload(formData, requestId) {
  const serviceLocation = selectedAppointmentServiceLocation(formData) || {};
  return {
    requestId,
    clientId: String(formData.get("clientId") || ""),
    serviceCode: String(formData.get("serviceCode") || ""),
    providerUserId: String(formData.get("providerUserId") || ""),
    serviceLocationId: String(serviceLocation.id || ""),
    timeZone: String(formData.get("timeZone") || ""),
    startDate: String(formData.get("recurrenceStartDate") || ""),
    endDate: String(formData.get("recurrenceEndDate") || ""),
    recurrenceRows: appointmentRecurrenceRowValues(formData),
    operationalNote: String(formData.get("notes") || "").trim()
  };
}

function recurringSeriesRequestId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `series-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function recurringSeriesSubmissionPayload(formData) {
  const unsignedPayload = recurringSeriesFormPayload(formData, "");
  const signature = JSON.stringify(unsignedPayload);
  if (!state.recurringSeriesRequestId || state.recurringSeriesRequestSignature !== signature) {
    state.recurringSeriesRequestId = recurringSeriesRequestId();
    state.recurringSeriesRequestSignature = signature;
  }
  return recurringSeriesFormPayload(formData, state.recurringSeriesRequestId);
}

function recurringSeriesSuccessMessage(result) {
  const appointmentCount = Number(result?.appointmentCount || 0);
  const warnings = Array.isArray(result?.collisionWarnings) ? result.collisionWarnings : [];
  const base = `Recurring series created — ${appointmentCount} appointment${appointmentCount === 1 ? "" : "s"} scheduled.`;
  const availabilityWarning = schedulingWarningsMessage(result);
  if (!warnings.length) return `${base}${availabilityWarning}`;
  const clientCount = warnings.filter((warning) => warning.type === "client_overlap").length;
  const dates = [...new Set(warnings.map((warning) => warning.occurrenceLocalDate).filter(Boolean))];
  const breakdown = [
    clientCount ? `${clientCount} client` : ""
  ].filter(Boolean).join(", ");
  const dateSummary = dates.length ? ` across ${dates.length} date${dates.length === 1 ? "" : "s"}` : "";
  return `${base} ${warnings.length} client scheduling overlap${warnings.length === 1 ? " was" : "s were"} detected${breakdown ? ` (${breakdown}${dateSummary})` : dateSummary}; review is needed.${availabilityWarning}`;
}

function schedulingWarningsMessage(result) {
  const messages = [...new Set((result?.schedulingWarnings || []).map((warning) => warning?.message).filter(Boolean))];
  return messages.length ? ` Warning: ${messages.join(" ")}` : "";
}

function validateAppointmentForm(formData) {
  const errors = [];
  const required = [
    ["clientId", "Client"],
    ["serviceCode", "Service code"],
    ["providerUserId", "Primary provider"],
    ["timeZone", "Time zone"],
    ["serviceLocationIndex", "Service Location"]
  ];
  const isRecurring = String(formData.get("repeat") || "") === "on";
  required.push(...(isRecurring ? [
    ["recurrenceStartDate", "Start date"],
    ["recurrenceEndDate", "End date"]
  ] : [
    ["date", "Date"],
    ["startTime", "Start time"],
    ["endTime", "End time"]
  ]));
  required.forEach(([name, label]) => {
    if (!String(formData.get(name) || "").trim()) errors.push(`${label} is required.`);
  });
  if (String(formData.get("clientId") || "") && !state.appointmentServiceLocations.length) {
    errors.push("The selected client has no saved service location. Update the Client Profile before scheduling.");
  }
  const serviceLocation = selectedAppointmentServiceLocation(formData);
  if (serviceLocation && !canonicalAppointmentSettingType(serviceLocation.settingType || serviceLocation.label)) {
    errors.push("The selected service location does not have a usable setting.");
  }
  const serviceCode = String(formData.get("serviceCode") || "");
  if (serviceCode && !["97151", "97153", "97155", "97156"].includes(serviceCode)) {
    errors.push("Choose a supported service code.");
  }
  const provider = state.appointmentProviders.find((item) => item.id === String(formData.get("providerUserId") || ""));
  if (provider && !appointmentProviderIsEligible(provider, serviceCode)) {
    errors.push("Choose an active provider who is eligible for the selected service code.");
  }
  if (isRecurring && (!serviceLocation?.id || !activeStructuredClientServiceLocations(String(formData.get("clientId") || "")).some((location) => location.id === serviceLocation.id))) {
    errors.push("Recurring series require an active structured Service Location from the Client Profile.");
  }
  if (isRecurring) {
    const startDate = String(formData.get("recurrenceStartDate") || "");
    const endDate = String(formData.get("recurrenceEndDate") || "");
    if (startDate && endDate && endDate < startDate) errors.push("End date must be on or after start date.");
    const rows = appointmentRecurrenceRowValues(formData);
    if (!rows.length) errors.push("At least one recurrence day is required.");
    const weekdays = rows.map((row) => row.weekday);
    if (new Set(weekdays).size !== weekdays.length) errors.push("Each recurrence weekday may be used only once.");
    rows.forEach((row, index) => {
      if (!Number.isInteger(row.weekday) || row.weekday < 0 || row.weekday > 6) errors.push(`Recurrence day ${index + 1} requires a weekday.`);
      if (!/^\d{2}:\d{2}$/.test(row.startLocalTime)) errors.push(`Recurrence day ${index + 1} requires a start time.`);
      if (!/^\d{2}:\d{2}$/.test(row.endLocalTime)) errors.push(`Recurrence day ${index + 1} requires an end time.`);
      if (row.startLocalTime && row.endLocalTime && row.endLocalTime <= row.startLocalTime) {
        errors.push(`Recurrence day ${index + 1} end time must be after its start time.`);
      }
    });
    return [...new Set(errors)];
  }
  const date = String(formData.get("date") || "");
  const { startDate, endDate } = scheduleWeekRangeValues();
  if (date && (date < startDate || date > endDate)) errors.push("Date must be within the visible calendar week.");
  const startTime = String(formData.get("startTime") || "");
  const endTime = String(formData.get("endTime") || "");
  if (startTime && endTime && endTime <= startTime) {
    errors.push("End time must be after start time; cross-midnight appointments are not supported.");
  }
  const timeZone = String(formData.get("timeZone") || "");
  if (date && startTime && timeZone && !zonedAppointmentTimestamp(date, startTime, timeZone)) {
    errors.push("Start time is not valid in the selected time zone.");
  }
  if (date && endTime && timeZone && !zonedAppointmentTimestamp(date, endTime, timeZone)) {
    errors.push("End time is not valid in the selected time zone.");
  }
  return [...new Set(errors)];
}

async function handleCreateAppointment(event) {
  event.preventDefault();
  if (state.appointmentSubmitting || !appointmentForm) return;
  const formData = new FormData(appointmentForm);
  const errors = validateAppointmentForm(formData);
  if (errors.length) {
    showAppointmentFormMessage(errors.join(" "), { isError: true });
    return;
  }
  state.appointmentSubmitting = true;
  const isRecurring = String(formData.get("repeat") || "") === "on";
  showAppointmentFormMessage(isRecurring ? "Creating recurring series…" : "Creating appointment…");
  setAppointmentFormBusy(true);
  try {
    if (isRecurring) {
      const result = await createRecurringSeries(recurringSeriesSubmissionPayload(formData));
      state.scheduleSuccessMessage = recurringSeriesSuccessMessage(result);
    } else {
      const result = await createAppointment(appointmentFormPayload(formData));
      state.scheduleSuccessMessage = `Appointment created successfully.${schedulingWarningsMessage(result)}`;
    }
    state.appointmentSubmitting = false;
    closeAppointmentForm();
    await ensureScheduleWeekLoaded({ force: true });
  } catch (error) {
    showAppointmentFormMessage(error.message || "Unable to create the appointment.", { isError: true });
  } finally {
    state.appointmentSubmitting = false;
    setAppointmentFormBusy(false);
  }
}

function renderScheduleFilters() {
  if (!scheduleClientFilter) return;
  const selectedClientId = scheduleClientFilter.value;
  scheduleClientFilter.innerHTML = [
    '<option value="">All clients</option>',
    ...state.clients.map((client) => (
      `<option value="${escapeHtml(client.id)}">${escapeHtml(client.name)}</option>`
    ))
  ].join("");
  scheduleClientFilter.value = state.clients.some((client) => client.id === selectedClientId)
    ? selectedClientId
    : "";
}

function filteredScheduleSessions() {
  const clientId = scheduleClientFilter?.value || "";
  const serviceCode = scheduleServiceFilter?.value || "";
  return state.scheduleSessions
    .filter((session) => (
      (!clientId || session.clientId === clientId)
      && (!serviceCode || session.serviceCode === serviceCode)
    ))
    .sort((a, b) => (
      a.date.localeCompare(b.date)
      || a.startTime.localeCompare(b.startTime)
      || a.endTime.localeCompare(b.endTime)
      || a.id.localeCompare(b.id)
    ));
}

function filteredScheduleAppointments() {
  const clientId = scheduleClientFilter?.value || "";
  const serviceCode = scheduleServiceFilter?.value || "";
  return state.scheduleAppointments
    .filter((appointment) => (
      (!clientId || appointment.clientId === clientId)
      && (!serviceCode || appointment.serviceCode === serviceCode)
    ))
    .sort((a, b) => (
      a.scheduledStartAt.localeCompare(b.scheduledStartAt)
      || a.scheduledEndAt.localeCompare(b.scheduledEndAt)
      || a.id.localeCompare(b.id)
    ));
}

function scheduleClientName(clientId) {
  return state.clients.find((client) => client.id === clientId)?.name || "Unknown client";
}

function scheduleTimeLabel(session) {
  if (session.startTime && session.endTime) return `${session.startTime}–${session.endTime}`;
  return session.startTime || session.endTime || "Time not entered";
}

function scheduleAppointmentDate(appointment) {
  if (!appointment.scheduledStartAt || !appointment.timeZone) return "";
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: appointment.timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(new Date(appointment.scheduledStartAt));
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
  } catch {
    return "";
  }
}

function scheduleAppointmentTimeLabel(appointment) {
  try {
    const formatter = new Intl.DateTimeFormat(undefined, {
      timeZone: appointment.timeZone,
      hour: "numeric",
      minute: "2-digit"
    });
    return `${formatter.format(new Date(appointment.scheduledStartAt))}–${formatter.format(new Date(appointment.scheduledEndAt))}`;
  } catch {
    return "Time unavailable";
  }
}

function scheduleProviderName(userId) {
  return state.appointmentProviders.find((provider) => provider.id === userId)?.name || "Unknown provider";
}

function scheduleSettingLabel(settingType) {
  const value = String(settingType || "").replaceAll("_", " ").trim();
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : "Setting not entered";
}

function scheduleStatusLabel(status) {
  const value = String(status || "scheduled").replaceAll("_", " ").trim();
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : "Scheduled";
}

function appointmentCancellationCategory(appointment) {
  const storedCategory = String(appointment?.cancellation?.category || "").trim();
  if (storedCategory === "system" || appointment?.recurrence?.exceptionType === "removed_by_series") return "system";
  if (appointmentCancellationReasons[storedCategory]) return storedCategory;
  const reason = String(appointment?.cancellation?.reason || "").trim();
  if (["client_cancelled", "illness", "vacation", "family_emergency", "no_show"].includes(reason)) return "client";
  if (["provider_cancelled", "provider_illness", "provider_pto", "provider_emergency"].includes(reason)) return "provider";
  if (["agency_cancelled", "authorization_issue", "weather", "staffing_issue", "scheduling_error"].includes(reason)) return "agency";
  return "";
}

function appointmentCancellationReasonLabel(appointment) {
  const reason = String(appointment?.cancellation?.reason || "").trim();
  if (reason === "recurrence_schedule_change") return "Recurring schedule changed";
  const category = appointmentCancellationCategory(appointment);
  const option = appointmentCancellationReasons[category]?.find(([value]) => value === reason)
    || Object.values(appointmentCancellationReasons).flat().find(([value]) => value === reason);
  return option?.[1] || (reason ? scheduleStatusLabel(reason) : "Unavailable");
}

function scheduleAppointmentColorClass(serviceCode) {
  return ["97151", "97153", "97155", "97156"].includes(serviceCode) ? `schedule-cpt-${serviceCode}` : "";
}

function appointmentPrimaryProviderId(appointment) {
  return String((appointment?.providerAssignments || [])
    .find((assignment) => assignment.assignmentRole === "primary")?.userId || "");
}

function appointmentDetailDateTime(timestamp, timeZone, options) {
  if (!timestamp) return "Unavailable";
  try {
    return new Intl.DateTimeFormat(undefined, { timeZone, ...options }).format(new Date(timestamp));
  } catch {
    return "Unavailable";
  }
}

function appointmentDurationLabel(appointment) {
  const durationMinutes = Math.round((Date.parse(appointment?.scheduledEndAt) - Date.parse(appointment?.scheduledStartAt)) / 60000);
  if (!Number.isFinite(durationMinutes) || durationMinutes <= 0) return "Unavailable";
  const hours = Math.floor(durationMinutes / 60);
  const minutes = durationMinutes % 60;
  return [hours ? `${hours} hr` : "", minutes ? `${minutes} min` : ""].filter(Boolean).join(" ");
}

function appointmentLocationLabel(appointment) {
  const location = appointment?.locationSnapshot || {};
  const label = String(location.label || "").trim();
  const legacyLocations = legacyDefaultSettingLocations(label);
  if (legacyLocations.length > 1) {
    const storedSetting = canonicalAppointmentSettingType(appointment?.settingType);
    return legacyLocations.find((item) => item.settingType === storedSetting)?.label
      || scheduleSettingLabel(storedSetting);
  }
  return label || "Location not entered";
}

function appointmentGeographicZone(appointment) {
  const location = appointment?.locationSnapshot || {};
  return String(
    location.zone
    || location.zoneName
    || location.zoneLabel
    || location.geographicZone
    || appointment?.zoneName
    || appointment?.zoneLabel
    || appointment?.geographicZone
    || appointment?.zoneId
    || ""
  ).trim();
}

function appointmentEditTimeValue(timestamp, timeZone) {
  if (!timestamp || !timeZone) return "";
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      hour: "2-digit",
      minute: "2-digit"
    }).formatToParts(new Date(timestamp)).map((part) => [part.type, part.value]));
    return `${parts.hour}:${parts.minute}`;
  } catch {
    return "";
  }
}

function appointmentEditFormValues() {
  const form = appointmentDetailsContent?.querySelector("#appointment-edit-form");
  return form ? JSON.stringify([...new FormData(form).entries()]) : "";
}

function appointmentEditHasChanges() {
  return Boolean(state.appointmentEditInitialValues
    && appointmentEditFormValues() !== state.appointmentEditInitialValues);
}

function appointmentEditLocations(appointment = state.selectedAppointmentDetails) {
  return activeStructuredClientServiceLocations(appointment?.clientId || "");
}

function appointmentEditSelectedLocation(form = appointmentDetailsContent?.querySelector("#appointment-edit-form")) {
  const locationId = String(form?.elements?.locationId?.value || "");
  return appointmentEditLocations().find((location) => location.id === locationId) || null;
}

function syncAppointmentEditLocationDetails() {
  const form = appointmentDetailsContent?.querySelector("#appointment-edit-form");
  if (!form) return;
  const location = appointmentEditSelectedLocation(form);
  const keepingCurrent = form.elements.locationId?.value === "__current__";
  const appointment = state.selectedAppointmentDetails;
  const settingType = location?.settingType || (keepingCurrent ? appointment?.settingType : "");
  const zone = location?.zone || (keepingCurrent ? appointmentGeographicZone(appointment) : "");
  if (form.elements.settingDisplay) {
    form.elements.settingDisplay.value = settingType ? scheduleSettingLabel(settingType) : "";
  }
  if (form.elements.zoneDisplay) form.elements.zoneDisplay.value = zone || "";
}

function renderAppointmentEditProviderOptions() {
  const form = appointmentDetailsContent?.querySelector("#appointment-edit-form");
  const select = form?.elements?.providerUserId;
  if (!select) return;
  const serviceCode = form.elements.serviceCode.value;
  const selectedId = select.value;
  const providers = state.appointmentProviders.filter((provider) => appointmentProviderIsEligible(provider, serviceCode));
  select.innerHTML = [
    `<option value="">${["97151", "97153", "97155", "97156"].includes(serviceCode) ? "Select an active provider" : "Select a service code first"}</option>`,
    ...providers.map((provider) => (
      `<option value="${escapeHtml(provider.id)}">${escapeHtml(provider.name)} (${escapeHtml(provider.role.toUpperCase())})</option>`
    ))
  ].join("");
  if (providers.some((provider) => provider.id === selectedId)) select.value = selectedId;
}

function appointmentEditLocationOptions(appointment) {
  const locations = appointmentEditLocations(appointment);
  const currentLocationId = String(appointment?.locationId || "");
  const currentLocation = locations.find((location) => location.id === currentLocationId);
  const legacyLabel = appointmentLocationLabel(appointment);
  return {
    locations,
    selectedValue: currentLocation ? currentLocation.id : "__current__",
    html: [
      ...(!currentLocation ? [
        `<option value="__current__">Current legacy location: ${escapeHtml(legacyLabel)} (not selectable for new edits)</option>`
      ] : []),
      ...locations.map((location) => (
        `<option value="${escapeHtml(location.id)}">${appointmentLocationIcon(location)} ${escapeHtml(location.label)}</option>`
      ))
    ].join("")
  };
}

function appointmentEntireSeriesRowMarkup({ weekday = 1, startLocalTime = "09:00", endLocalTime = "10:00" } = {}) {
  const weekdayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  return `
    <div class="appointment-recurrence-row" data-entire-series-recurrence-row>
      <label>
        Weekday
        <select name="futureRecurrenceWeekday" required disabled>
          ${weekdayNames.map((name, value) => `<option value="${value}"${value === Number(weekday) ? " selected" : ""}>${name}</option>`).join("")}
        </select>
      </label>
      <label>
        Start time
        <input type="time" name="futureRecurrenceStartTime" value="${escapeHtml(startLocalTime)}" required disabled>
      </label>
      <label>
        End time
        <input type="time" name="futureRecurrenceEndTime" value="${escapeHtml(endLocalTime)}" required disabled>
      </label>
      <button type="button" class="secondary-button" data-appointment-edit-action="remove-future-recurrence-day">Remove Day</button>
    </div>
  `;
}

function appointmentEntireSeriesRowValues(formData) {
  const weekdays = formData.getAll("futureRecurrenceWeekday");
  const startTimes = formData.getAll("futureRecurrenceStartTime");
  const endTimes = formData.getAll("futureRecurrenceEndTime");
  return weekdays.map((weekday, index) => ({
    weekday: Number(weekday),
    startLocalTime: String(startTimes[index] || ""),
    endLocalTime: String(endTimes[index] || "")
  }));
}

function syncAppointmentEntireSeriesEditor() {
  const form = appointmentDetailsContent?.querySelector("#appointment-edit-form");
  const editor = form?.querySelector("#appointment-entire-series-schedule");
  if (!form || !editor) return;
  const enabled = form.elements.editScope?.value === "entire_series_future";
  editor.classList.toggle("hidden", !enabled);
  form.querySelectorAll("[data-selected-occurrence-schedule-field]").forEach((field) => {
    field.classList.toggle("hidden", enabled);
  });
  editor.querySelectorAll("select, input").forEach((field) => { field.disabled = !enabled; });
  const rows = [...editor.querySelectorAll("[data-entire-series-recurrence-row]")];
  editor.querySelector("[data-appointment-edit-action='add-future-recurrence-day']").disabled = !enabled || rows.length >= 7;
  rows.forEach((row) => {
    row.querySelector("[data-appointment-edit-action='remove-future-recurrence-day']").disabled = !enabled || rows.length === 1;
  });
}

function addAppointmentEntireSeriesRow() {
  const container = appointmentDetailsContent?.querySelector("#appointment-entire-series-rows");
  if (!container || container.children.length >= 7) return;
  const used = new Set([...container.querySelectorAll('[name="futureRecurrenceWeekday"]')].map((field) => Number(field.value)));
  const weekday = [1, 2, 3, 4, 5, 6, 0].find((value) => !used.has(value));
  if (weekday === undefined) return;
  container.insertAdjacentHTML("beforeend", appointmentEntireSeriesRowMarkup({ weekday }));
  syncAppointmentEntireSeriesEditor();
}

function removeAppointmentEntireSeriesRow(button) {
  const container = appointmentDetailsContent?.querySelector("#appointment-entire-series-rows");
  if (!container || container.children.length <= 1) return;
  button.closest("[data-entire-series-recurrence-row]")?.remove();
  syncAppointmentEntireSeriesEditor();
}

function renderAppointmentEditForm(appointment) {
  const locationOptions = appointmentEditLocationOptions(appointment);
  const providerId = appointmentPrimaryProviderId(appointment);
  const date = scheduleAppointmentDate(appointment);
  const startTime = appointmentEditTimeValue(appointment.scheduledStartAt, appointment.timeZone);
  const endTime = appointmentEditTimeValue(appointment.scheduledEndAt, appointment.timeZone);
  appointmentDetailsContent.innerHTML = `
    <form id="appointment-edit-form">
      ${appointment.recurrence?.isRecurring ? `
        <fieldset class="appointment-recurrence-scope-message">
          <legend>Apply changes to</legend>
          <label>
            <input type="radio" name="editScope" value="this_appointment_only" checked>
            This appointment only
          </label>
          <label>
            <input type="radio" name="editScope" value="this_and_future"${appointment.recurrence.canEditThisAndFuture ? "" : " disabled"}>
            This and future appointments
          </label>
          <label>
            <input type="radio" name="editScope" value="entire_series_future"${appointment.recurrence.canEditEntireSeriesFuture ? "" : " disabled"}>
            Entire series (future appointments only)
          </label>
          <span class="field-help">For This and Future, Date changes this recurrence row's weekday; the effective date remains the selected occurrence's original series date. Past, completed, linked, cancelled, no-show, confirmed, and individually modified appointments remain unchanged. Eligible future scheduled appointments are reconciled.</span>
          ${appointment.recurrence.canEditThisAndFuture ? "" : `
            <span class="field-help">${escapeHtml(appointment.recurrence.thisAndFutureUnavailableReason || "This appointment cannot start a future-series change.")}</span>
          `}
          ${appointment.recurrence.canEditEntireSeriesFuture ? "" : `
            <span class="field-help">${escapeHtml(appointment.recurrence.entireSeriesFutureUnavailableReason || "This series has no future appointments to update.")}</span>
          `}
        </fieldset>
      ` : ""}
      <fieldset id="appointment-edit-fields">
        <div class="form-grid appointment-form-grid">
          <label>
            Client
            <input type="text" value="${escapeHtml(scheduleClientName(appointment.clientId))}" readonly>
            <input type="hidden" name="clientId" value="${escapeHtml(appointment.clientId)}">
            <span class="field-help">Client identity cannot be changed.</span>
          </label>
          <label>
            Service code
            <select name="serviceCode" required>
              ${["97151", "97153", "97155", "97156"].map((code) => (
                `<option value="${code}"${appointment.serviceCode === code ? " selected" : ""}>${code}</option>`
              )).join("")}
            </select>
          </label>
          <label>
            Primary provider
            <select name="providerUserId" required data-current-provider-id="${escapeHtml(providerId)}"></select>
          </label>
          <label data-selected-occurrence-schedule-field>
            Date
            <input type="date" name="date" value="${escapeHtml(date)}" required>
          </label>
          <label data-selected-occurrence-schedule-field>
            Start time
            <input type="time" name="startTime" value="${escapeHtml(startTime)}" required>
          </label>
          <label data-selected-occurrence-schedule-field>
            End time
            <input type="time" name="endTime" value="${escapeHtml(endTime)}" required>
          </label>
          <label>
            Time zone
            <input type="text" value="${escapeHtml(appointment.timeZone || "")}" readonly>
            <span class="field-help">The appointment's existing time zone is preserved.</span>
          </label>
          <label>
            Service Location
            <select name="locationId" required>${locationOptions.html}</select>
            <span class="field-help">${locationOptions.selectedValue === "__current__"
              ? "The current legacy location is preserved unless you choose an active structured Service Location."
              : "Only active structured Client Profile locations are available."}</span>
          </label>
          <label>
            Setting
            <input type="text" name="settingDisplay" readonly>
            <span class="field-help">Derived from Service Location.</span>
          </label>
          <label>
            Geographic zone
            <input type="text" name="zoneDisplay" readonly>
            <span class="field-help">Derived from Service Location.</span>
          </label>
          <label class="appointment-note-field">
            Operational scheduling note
            <textarea name="notes" rows="3" placeholder="Scheduling logistics only; do not enter clinical narrative.">${escapeHtml(appointment.notes || "")}</textarea>
          </label>
        </div>
        ${appointment.recurrence?.isRecurring ? `
          <section class="appointment-recurrence-schedule hidden" id="appointment-entire-series-schedule">
            <div class="appointment-recurrence-heading">
              <strong>Future recurring schedule</strong>
              <span>Changes will apply to eligible future appointments in this recurring series. Past and protected appointments will not be changed.</span>
            </div>
            <div id="appointment-entire-series-rows">
              ${(appointment.recurrence.futureRecurrenceRows?.length
                ? appointment.recurrence.futureRecurrenceRows
                : [{ weekday: appointmentWeekdayForDate(date), startLocalTime: startTime, endLocalTime: endTime }]
              ).map((row) => appointmentEntireSeriesRowMarkup(row)).join("")}
            </div>
            <button type="button" class="secondary-button appointment-add-day" data-appointment-edit-action="add-future-recurrence-day">+ Add Day</button>
          </section>
        ` : ""}
      </fieldset>
      <p id="appointment-edit-message" class="form-message" role="status" aria-live="polite">${escapeHtml(state.appointmentEditError)}</p>
      <section id="appointment-edit-conflict" class="appointment-edit-conflict${state.appointmentEditConflict ? "" : " hidden"}" role="alert">
        <strong>This appointment was changed by another user. Reload the latest version before editing.</strong>
        <div class="form-actions appointment-details-actions">
          <button type="button" class="secondary-button" data-appointment-edit-action="reload">Reload Latest Appointment</button>
          <button type="button" class="secondary-button" data-appointment-edit-action="cancel">Cancel Edit</button>
        </div>
      </section>
      <div class="form-actions appointment-details-actions${state.appointmentEditConflict ? " hidden" : ""}" id="appointment-edit-actions">
        <button type="button" class="secondary-button" data-appointment-edit-action="cancel">Cancel Edit</button>
        <button type="submit" class="primary-button" id="appointment-edit-submit">Save Appointment</button>
      </div>
    </form>
  `;
  const form = appointmentDetailsContent.querySelector("#appointment-edit-form");
  form.elements.locationId.value = locationOptions.selectedValue;
  form.elements.providerUserId.value = providerId;
  renderAppointmentEditProviderOptions();
  form.elements.providerUserId.value = state.appointmentProviders.some((provider) => (
    provider.id === providerId && appointmentProviderIsEligible(provider, appointment.serviceCode)
  )) ? providerId : "";
  syncAppointmentEditLocationDetails();
  syncAppointmentEntireSeriesEditor();
  state.appointmentEditInitialValues = appointmentEditFormValues();
  setAppointmentEditBusy(state.appointmentEditSubmitting);
}

function validateAppointmentEditForm(formData) {
  const errors = [];
  for (const [name, label] of [
    ["serviceCode", "Service code"], ["providerUserId", "Primary provider"], ["date", "Date"],
    ["startTime", "Start time"], ["endTime", "End time"], ["locationId", "Service Location"]
  ]) {
    if (!String(formData.get(name) || "").trim()) errors.push(`${label} is required.`);
  }
  const serviceCode = String(formData.get("serviceCode") || "");
  if (!["97151", "97153", "97155", "97156"].includes(serviceCode)) errors.push("Choose a supported service code.");
  const provider = state.appointmentProviders.find((item) => item.id === String(formData.get("providerUserId") || ""));
  if (provider && !appointmentProviderIsEligible(provider, serviceCode)) {
    errors.push("Choose a provider who is eligible for the selected service code.");
  }
  const locationId = String(formData.get("locationId") || "");
  if (locationId !== "__current__" && !appointmentEditLocations().some((location) => location.id === locationId)) {
    errors.push("Choose an active structured Service Location from the Client Profile.");
  }
  const date = String(formData.get("date") || "");
  const startTime = String(formData.get("startTime") || "");
  const endTime = String(formData.get("endTime") || "");
  const timeZone = String(state.selectedAppointmentDetails?.timeZone || "");
  if (startTime && endTime && endTime <= startTime) {
    errors.push("End time must be after start time; cross-midnight appointments are not supported.");
  }
  if (date && startTime && !zonedAppointmentTimestamp(date, startTime, timeZone)) {
    errors.push("Start time is not valid in the appointment time zone.");
  }
  if (date && endTime && !zonedAppointmentTimestamp(date, endTime, timeZone)) {
    errors.push("End time is not valid in the appointment time zone.");
  }
  if (String(formData.get("editScope") || "") === "entire_series_future") {
    const rows = appointmentEntireSeriesRowValues(formData);
    if (!rows.length) errors.push("At least one future recurrence day is required.");
    if (rows.length > 7) errors.push("At most seven future recurrence days are supported.");
    if (new Set(rows.map((row) => row.weekday)).size !== rows.length) {
      errors.push("Each future recurrence weekday may be used only once.");
    }
    rows.forEach((row) => {
      if (!Number.isInteger(row.weekday) || row.weekday < 0 || row.weekday > 6) {
        errors.push("Choose a valid weekday for every future recurrence day.");
      }
      if (!/^\d{2}:\d{2}$/.test(row.startLocalTime) || !/^\d{2}:\d{2}$/.test(row.endLocalTime)) {
        errors.push("Enter valid start and end times for every future recurrence day.");
      } else if (row.endLocalTime <= row.startLocalTime) {
        errors.push("Every future recurrence end time must be after its start time.");
      }
    });
  }
  return [...new Set(errors)];
}

function appointmentEditPayload(formData) {
  const appointment = state.selectedAppointmentDetails;
  const date = String(formData.get("date") || "");
  const timeZone = String(appointment?.timeZone || "");
  const locationId = String(formData.get("locationId") || "");
  return {
    ...(appointment?.recurrence?.isRecurring
      ? {
        expectedAppointmentVersion: Number(appointment?.version),
        expectedSeriesVersion: Number(appointment?.recurrence?.seriesVersion)
      }
      : { expectedVersion: Number(appointment?.version) }),
    clientId: String(appointment?.clientId || ""),
    serviceCode: String(formData.get("serviceCode") || ""),
    providerAssignments: [{
      userId: String(formData.get("providerUserId") || ""),
      assignmentRole: "primary"
    }],
    scheduledStartAt: zonedAppointmentTimestamp(date, String(formData.get("startTime") || ""), timeZone),
    scheduledEndAt: zonedAppointmentTimestamp(date, String(formData.get("endTime") || ""), timeZone),
    timeZone,
    ...(locationId === "__current__" ? {} : { locationId }),
    notes: String(formData.get("notes") || "").trim()
  };
}

function appointmentEntireSeriesFuturePayload(formData) {
  return {
    ...appointmentEditPayload(formData),
    recurrenceRows: appointmentEntireSeriesRowValues(formData)
  };
}

function setAppointmentEditBusy(isBusy) {
  const form = appointmentDetailsContent?.querySelector("#appointment-edit-form");
  const fieldset = form?.querySelector("#appointment-edit-fields");
  const submit = form?.querySelector("#appointment-edit-submit");
  if (fieldset) fieldset.disabled = isBusy;
  if (submit) {
    submit.disabled = isBusy || state.appointmentEditConflict;
    submit.textContent = isBusy ? "Saving…" : "Save Appointment";
  }
}

function appointmentDateIsInVisibleWeek(appointment) {
  const date = scheduleAppointmentDate(appointment);
  const { startDate, endDate } = scheduleWeekRangeValues();
  return Boolean(date && date >= startDate && date <= endDate);
}

function appointmentCancellationFormValues() {
  const form = appointmentDetailsContent?.querySelector("#appointment-cancel-form");
  return form ? JSON.stringify([...new FormData(form).entries()]) : "";
}

function appointmentCancellationHasChanges() {
  return Boolean(state.appointmentCancelInitialValues
    && appointmentCancellationFormValues() !== state.appointmentCancelInitialValues);
}

function renderAppointmentCancellationReasonOptions() {
  const form = appointmentDetailsContent?.querySelector("#appointment-cancel-form");
  const category = String(form?.elements?.category?.value || "");
  const select = form?.elements?.reason;
  if (!select) return;
  const selectedReason = select.value;
  const reasons = appointmentCancellationReasons[category] || [];
  select.innerHTML = [
    `<option value="">${category ? "Select a cancellation reason" : "Select a category first"}</option>`,
    ...reasons.map(([value, label]) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`)
  ].join("");
  select.disabled = !category || state.appointmentCancelSubmitting || state.appointmentCancelConflict;
  if (reasons.some(([value]) => value === selectedReason)) select.value = selectedReason;
}

function renderAppointmentCancellationForm(appointment) {
  const timeZone = String(appointment.timeZone || "");
  const date = appointmentDetailDateTime(appointment.scheduledStartAt, timeZone, {
    weekday: "long", year: "numeric", month: "long", day: "numeric"
  });
  const startTime = appointmentDetailDateTime(appointment.scheduledStartAt, timeZone, { hour: "numeric", minute: "2-digit" });
  const endTime = appointmentDetailDateTime(appointment.scheduledEndAt, timeZone, { hour: "numeric", minute: "2-digit" });
  appointmentDetailsContent.innerHTML = `
    <form id="appointment-cancel-form">
      <div class="appointment-cancel-heading">
        <h4>Cancel appointment</h4>
        <p>This is an operational cancellation. It will not delete the appointment or create or change a clinical record.</p>
      </div>
      <section class="appointment-cancel-summary" aria-labelledby="appointment-cancel-summary-title">
        <h4 id="appointment-cancel-summary-title">Appointment being cancelled</h4>
        <dl class="appointment-details-grid">
          <div><dt>Client</dt><dd>${escapeHtml(scheduleClientName(appointment.clientId))}</dd></div>
          <div><dt>Provider</dt><dd>${escapeHtml(scheduleProviderName(appointmentPrimaryProviderId(appointment)))}</dd></div>
          <div><dt>Service code</dt><dd>${escapeHtml(appointment.serviceCode || "Unavailable")}</dd></div>
          <div><dt>Current status</dt><dd>${escapeHtml(scheduleStatusLabel(appointment.status))}</dd></div>
          <div><dt>Date</dt><dd>${escapeHtml(date)}</dd></div>
          <div><dt>Start time</dt><dd>${escapeHtml(startTime)}</dd></div>
          <div><dt>End time</dt><dd>${escapeHtml(endTime)}</dd></div>
          <div><dt>Service location</dt><dd>${escapeHtml(appointmentLocationLabel(appointment))}</dd></div>
        </dl>
      </section>
      <fieldset id="appointment-cancel-fields">
        <div class="form-grid appointment-cancel-grid">
          <label>
            Cancellation category
            <select name="category" required>
              <option value="">Select a category</option>
              <option value="client">Client</option>
              <option value="provider">Provider</option>
              <option value="agency">Agency</option>
            </select>
          </label>
          <label>
            Cancellation reason
            <select name="reason" required disabled>
              <option value="">Select a category first</option>
            </select>
          </label>
          <label class="appointment-note-field">
            Cancellation note <span class="muted">(optional)</span>
            <textarea name="note" rows="3" maxlength="360" placeholder="Short operational note only; do not enter clinical narrative."></textarea>
          </label>
          <label class="appointment-cancel-confirmation">
            <input type="checkbox" name="confirmed" value="yes" required>
            <span>Cancel this appointment? The appointment will remain in scheduling history and will not be deleted.</span>
          </label>
        </div>
      </fieldset>
      <p id="appointment-cancel-message" class="form-message" role="status" aria-live="polite">${escapeHtml(state.appointmentCancelError)}</p>
      <section id="appointment-cancel-conflict" class="appointment-edit-conflict${state.appointmentCancelConflict ? "" : " hidden"}" role="alert">
        <strong>This appointment was changed by another user. Reload the latest version before cancelling.</strong>
        <div class="form-actions appointment-details-actions">
          <button type="button" class="secondary-button" data-appointment-edit-action="reload-cancellation">Reload Latest Appointment</button>
          <button type="button" class="secondary-button" data-appointment-edit-action="close-cancellation">Close Cancellation</button>
        </div>
      </section>
      <div class="form-actions appointment-details-actions${state.appointmentCancelConflict ? " hidden" : ""}" id="appointment-cancel-actions">
        <button type="button" class="secondary-button" data-appointment-edit-action="close-cancellation">Keep Appointment</button>
        <button type="submit" class="danger-button" id="appointment-cancel-submit">Cancel Appointment</button>
      </div>
    </form>
  `;
  renderAppointmentCancellationReasonOptions();
  state.appointmentCancelInitialValues = appointmentCancellationFormValues();
  setAppointmentCancelBusy(state.appointmentCancelSubmitting);
  appointmentDetailsContent.querySelector("#appointment-cancel-form [name=category]")?.focus();
}

function validateAppointmentCancellationForm(formData) {
  const errors = [];
  const category = String(formData.get("category") || "");
  const reason = String(formData.get("reason") || "");
  const note = String(formData.get("note") || "").trim();
  if (!appointmentCancellationReasons[category]) errors.push("Cancellation category is required.");
  if (!reason) errors.push("Cancellation reason is required.");
  else if (!appointmentCancellationReasons[category]?.some(([value]) => value === reason)) {
    errors.push("Choose a cancellation reason for the selected category.");
  }
  if (note.length > 360) errors.push("Cancellation note must be 360 characters or fewer.");
  if (formData.get("confirmed") !== "yes") errors.push("Confirm that this appointment should be cancelled.");
  return [...new Set(errors)];
}

function appointmentCancellationPayload(formData) {
  return {
    expectedVersion: Number(state.selectedAppointmentDetails?.version),
    ...(state.selectedAppointmentDetails?.recurrence?.isRecurring
      ? { expectedSeriesVersion: Number(state.selectedAppointmentDetails.recurrence.seriesVersion) }
      : {}),
    category: String(formData.get("category") || ""),
    reason: String(formData.get("reason") || ""),
    note: String(formData.get("note") || "").trim()
  };
}

function setAppointmentCancelBusy(isBusy) {
  const form = appointmentDetailsContent?.querySelector("#appointment-cancel-form");
  const fieldset = form?.querySelector("#appointment-cancel-fields");
  const submit = form?.querySelector("#appointment-cancel-submit");
  if (fieldset) fieldset.disabled = isBusy || state.appointmentCancelConflict;
  if (submit) {
    submit.disabled = isBusy || state.appointmentCancelConflict;
    submit.textContent = isBusy ? "Cancelling…" : "Cancel Appointment";
  }
}

function resetAppointmentCancellationState() {
  state.appointmentCancelling = false;
  state.appointmentCancelSubmitting = false;
  state.appointmentCancelConflict = false;
  state.appointmentCancelError = "";
  state.appointmentCancelInitialValues = "";
}

function resetAppointmentConfirmationState() {
  state.appointmentConfirming = false;
  state.appointmentConfirmSubmitting = false;
  state.appointmentConfirmConflict = false;
  state.appointmentConfirmError = "";
}

function renderAppointmentConfirmationForm(appointment) {
  const timeZone = String(appointment.timeZone || "");
  const date = appointmentDetailDateTime(appointment.scheduledStartAt, timeZone, {
    weekday: "long", year: "numeric", month: "long", day: "numeric"
  });
  const startTime = appointmentDetailDateTime(appointment.scheduledStartAt, timeZone, { hour: "numeric", minute: "2-digit" });
  const endTime = appointmentDetailDateTime(appointment.scheduledEndAt, timeZone, { hour: "numeric", minute: "2-digit" });
  appointmentDetailsContent.innerHTML = `
    <form id="appointment-confirm-form">
      <div class="appointment-confirm-heading">
        <h4>Confirm appointment</h4>
        <p>Confirmation records operational review only. It does not mean service was rendered or create a clinical record.</p>
      </div>
      <section class="appointment-confirm-summary" aria-labelledby="appointment-confirm-summary-title">
        <h4 id="appointment-confirm-summary-title">Appointment being confirmed</h4>
        <dl class="appointment-details-grid">
          <div><dt>Client</dt><dd>${escapeHtml(scheduleClientName(appointment.clientId))}</dd></div>
          <div><dt>Provider</dt><dd>${escapeHtml(scheduleProviderName(appointmentPrimaryProviderId(appointment)))}</dd></div>
          <div><dt>Service code</dt><dd>${escapeHtml(appointment.serviceCode || "Unavailable")}</dd></div>
          <div><dt>Current status</dt><dd>${escapeHtml(scheduleStatusLabel(appointment.status))}</dd></div>
          <div><dt>Date</dt><dd>${escapeHtml(date)}</dd></div>
          <div><dt>Start time</dt><dd>${escapeHtml(startTime)}</dd></div>
          <div><dt>End time</dt><dd>${escapeHtml(endTime)}</dd></div>
          <div><dt>Service location</dt><dd>${escapeHtml(appointmentLocationLabel(appointment))}</dd></div>
        </dl>
      </section>
      <p class="appointment-confirm-question">Confirm this appointment as scheduled?</p>
      <p id="appointment-confirm-message" class="form-message" role="status" aria-live="polite">${escapeHtml(state.appointmentConfirmError)}</p>
      <section id="appointment-confirm-conflict" class="appointment-edit-conflict${state.appointmentConfirmConflict ? "" : " hidden"}" role="alert">
        <strong>This appointment was changed by another user. Reload the latest version before confirming.</strong>
        <div class="form-actions appointment-details-actions">
          <button type="button" class="secondary-button" data-appointment-edit-action="reload-confirmation">Reload Latest Appointment</button>
          <button type="button" class="secondary-button" data-appointment-edit-action="close-confirmation">Close Confirmation</button>
        </div>
      </section>
      <div class="form-actions appointment-details-actions${state.appointmentConfirmConflict ? " hidden" : ""}" id="appointment-confirm-actions">
        <button type="button" class="secondary-button" data-appointment-edit-action="close-confirmation">Close Confirmation</button>
        <button type="submit" class="primary-button" id="appointment-confirm-submit">Confirm Appointment</button>
      </div>
    </form>
  `;
  setAppointmentConfirmBusy(state.appointmentConfirmSubmitting);
  appointmentDetailsContent.querySelector("#appointment-confirm-submit")?.focus();
}

function appointmentConfirmationPayload() {
  return {
    expectedVersion: Number(state.selectedAppointmentDetails?.version),
    ...(state.selectedAppointmentDetails?.recurrence?.isRecurring
      ? { expectedSeriesVersion: Number(state.selectedAppointmentDetails.recurrence.seriesVersion) }
      : {}),
    status: "confirmed"
  };
}

function setAppointmentConfirmBusy(isBusy) {
  const submit = appointmentDetailsContent?.querySelector("#appointment-confirm-submit");
  if (submit) {
    submit.disabled = isBusy || state.appointmentConfirmConflict;
    submit.textContent = isBusy ? "Confirming…" : "Confirm Appointment";
  }
}

function beginAppointmentConfirmation() {
  const appointment = state.selectedAppointmentDetails;
  if (!appointment || !canConfirmAppointment(appointment) || state.appointmentEditing
    || state.appointmentCancelling || state.appointmentConfirmSubmitting) return;
  state.appointmentConfirming = true;
  state.appointmentConfirmConflict = false;
  state.appointmentConfirmError = "";
  state.appointmentDetailsNotice = "";
  renderAppointmentDetails();
}

function closeAppointmentConfirmation() {
  if (!state.appointmentConfirming || state.appointmentConfirmSubmitting) return;
  resetAppointmentConfirmationState();
  renderAppointmentDetails();
}

async function handleConfirmAppointment(event) {
  if (event.target?.id !== "appointment-confirm-form") return;
  event.preventDefault();
  if (state.appointmentConfirmSubmitting || state.appointmentConfirmConflict
    || !canConfirmAppointment(state.selectedAppointmentDetails)) return;
  state.appointmentConfirmSubmitting = true;
  const message = appointmentDetailsContent.querySelector("#appointment-confirm-message");
  if (message) message.textContent = "Confirming appointment…";
  setAppointmentConfirmBusy(true);
  try {
    const appointmentId = state.selectedAppointmentDetails.id;
    const confirmed = await updateAppointment(appointmentId, appointmentConfirmationPayload());
    resetAppointmentConfirmationState();
    state.selectedAppointmentDetails = confirmed;
    const successMessage = "Appointment confirmed successfully.";
    state.scheduleSuccessMessage = successMessage;
    state.appointmentDetailsNotice = successMessage;
    state.preserveAppointmentDetailsOnScheduleRefresh = true;
    await ensureScheduleWeekLoaded({ force: true });
    try {
      state.selectedAppointmentDetails = await getAppointment(appointmentId);
    } catch {
      state.selectedAppointmentDetails = confirmed;
    }
    renderAppointmentDetails();
  } catch (error) {
    if (error.status === 409) {
      state.appointmentConfirmConflict = true;
      appointmentDetailsContent.querySelector("#appointment-confirm-conflict")?.classList.remove("hidden");
      appointmentDetailsContent.querySelector("#appointment-confirm-actions")?.classList.add("hidden");
      if (message) message.textContent = "";
    } else if (message) {
      message.textContent = error.message || "Unable to confirm the appointment.";
    }
  } finally {
    state.appointmentConfirmSubmitting = false;
    state.preserveAppointmentDetailsOnScheduleRefresh = false;
    setAppointmentConfirmBusy(false);
  }
}

function beginAppointmentCancellation() {
  const appointment = state.selectedAppointmentDetails;
  if (!canCancelAppointment(appointment) || !appointment
    || state.appointmentEditing || state.appointmentConfirming || state.appointmentCancelSubmitting) return;
  state.appointmentCancelling = true;
  state.appointmentCancelConflict = false;
  state.appointmentCancelError = "";
  state.appointmentCancelInitialValues = "";
  state.appointmentDetailsNotice = "";
  renderAppointmentDetails();
}

async function closeAppointmentCancellation() {
  if (!state.appointmentCancelling || state.appointmentCancelSubmitting) return;
  if (state.appointmentCancelConflict) {
    await reloadLatestAppointment({ confirmDiscard: false });
    return;
  }
  if (appointmentCancellationHasChanges()
    && !window.confirm("Discard this cancellation without cancelling the appointment?")) return;
  resetAppointmentCancellationState();
  renderAppointmentDetails();
}

async function handleCancelAppointment(event) {
  if (event.target?.id !== "appointment-cancel-form") return;
  event.preventDefault();
  if (state.appointmentCancelSubmitting || state.appointmentCancelConflict || !state.selectedAppointmentDetails) return;
  const formData = new FormData(event.target);
  const errors = validateAppointmentCancellationForm(formData);
  const message = appointmentDetailsContent.querySelector("#appointment-cancel-message");
  if (errors.length) {
    if (message) message.textContent = errors.join(" ");
    return;
  }
  state.appointmentCancelSubmitting = true;
  if (message) message.textContent = "Cancelling appointment…";
  setAppointmentCancelBusy(true);
  try {
    const appointmentId = state.selectedAppointmentDetails.id;
    const cancelled = await cancelAppointment(appointmentId, appointmentCancellationPayload(formData));
    resetAppointmentCancellationState();
    state.selectedAppointmentDetails = cancelled;
    const successMessage = "Appointment cancelled successfully. It remains in scheduling history.";
    state.scheduleSuccessMessage = successMessage;
    state.appointmentDetailsNotice = successMessage;
    state.preserveAppointmentDetailsOnScheduleRefresh = true;
    await ensureScheduleWeekLoaded({ force: true });
    try {
      state.selectedAppointmentDetails = await getAppointment(appointmentId);
    } catch {
      state.selectedAppointmentDetails = cancelled;
    }
    renderAppointmentDetails();
  } catch (error) {
    if (error.status === 409) {
      state.appointmentCancelConflict = true;
      appointmentDetailsContent.querySelector("#appointment-cancel-conflict")?.classList.remove("hidden");
      appointmentDetailsContent.querySelector("#appointment-cancel-actions")?.classList.add("hidden");
      if (message) message.textContent = "";
    } else if (message) {
      message.textContent = error.message || "Unable to cancel the appointment.";
    }
  } finally {
    state.appointmentCancelSubmitting = false;
    state.preserveAppointmentDetailsOnScheduleRefresh = false;
    setAppointmentCancelBusy(false);
  }
}

function renderAppointmentDetails() {
  if (!appointmentDetailsContent) return;
  if (state.appointmentDetailsLoading) {
    appointmentDetailsContent.innerHTML = '<div class="schedule-state">Loading appointment details…</div>';
    return;
  }
  if (state.appointmentDetailsError) {
    appointmentDetailsContent.innerHTML = `
      <div class="schedule-state schedule-state-error">
        <strong>Appointment unavailable</strong>
        <span>${escapeHtml(state.appointmentDetailsError)}</span>
      </div>
    `;
    return;
  }
  const appointment = state.selectedAppointmentDetails;
  if (!appointment) {
    appointmentDetailsContent.innerHTML = '<div class="schedule-state">Appointment details are unavailable.</div>';
    return;
  }
  if (state.appointmentEditing) {
    if (state.appointmentEditOptionsLoading) {
      appointmentDetailsContent.innerHTML = '<div class="schedule-state">Loading appointment edit options…</div>';
      return;
    }
    renderAppointmentEditForm(appointment);
    return;
  }
  if (state.appointmentCancelling) {
    renderAppointmentCancellationForm(appointment);
    return;
  }
  if (state.appointmentConfirming) {
    renderAppointmentConfirmationForm(appointment);
    return;
  }
  const timeZone = String(appointment.timeZone || "");
  const date = appointmentDetailDateTime(appointment.scheduledStartAt, timeZone, {
    weekday: "long", year: "numeric", month: "long", day: "numeric"
  });
  const startTime = appointmentDetailDateTime(appointment.scheduledStartAt, timeZone, { hour: "numeric", minute: "2-digit" });
  const endTime = appointmentDetailDateTime(appointment.scheduledEndAt, timeZone, { hour: "numeric", minute: "2-digit" });
  const createdAt = appointmentDetailDateTime(appointment.createdAt, undefined, { dateStyle: "medium", timeStyle: "short" });
  const updatedAt = appointmentDetailDateTime(appointment.updatedAt, undefined, { dateStyle: "medium", timeStyle: "short" });
  const summaryDate = appointmentDetailDateTime(appointment.scheduledStartAt, timeZone, {
    weekday: "long", month: "long", day: "numeric"
  });
  const timeRange = scheduleAppointmentTimeLabel(appointment);
  const clientName = scheduleClientName(appointment.clientId);
  const providerName = scheduleProviderName(appointmentPrimaryProviderId(appointment));
  const status = scheduleStatusLabel(appointment.status);
  const zone = appointmentGeographicZone(appointment) || "Not assigned";
  const note = String(appointment.notes || "").trim();
  const isCancelled = appointment.status === "cancelled";
  const isConfirmed = appointment.status === "confirmed";
  const cancellation = appointment.cancellation || {};
  const cancellationCategory = appointmentCancellationCategory(appointment);
  const cancelledAt = appointmentDetailDateTime(cancellation.cancelledAt, undefined, { dateStyle: "medium", timeStyle: "short" });
  const cancelledByName = String(appointment.cancellationActor?.name || "").trim() || "Unavailable";
  appointmentDetailsContent.innerHTML = `
    ${state.appointmentDetailsNotice ? `<p class="form-message appointment-details-notice" role="status">${escapeHtml(state.appointmentDetailsNotice)}</p>` : ""}
    <div class="appointment-details-summary ${escapeHtml(scheduleAppointmentColorClass(appointment.serviceCode))}${isCancelled ? " appointment-details-cancelled" : ""}">
      <span class="schedule-record-label">${isCancelled ? "Cancelled appointment" : isConfirmed ? "Confirmed appointment" : "Scheduled appointment"}</span>
      <strong class="appointment-summary-title">${escapeHtml(appointment.serviceCode || "Unavailable")} <span aria-hidden="true">•</span> ${escapeHtml(status)}</strong>
      <span class="appointment-summary-client">${escapeHtml(clientName)}</span>
      <span>${escapeHtml(summaryDate)}</span>
      <span>${escapeHtml(timeRange)}</span>
      <span class="appointment-summary-provider"><b>Primary provider:</b> ${escapeHtml(providerName)}</span>
    </div>
    <div class="appointment-details-sections">
      <section class="appointment-detail-group" aria-labelledby="appointment-detail-summary-title">
        <h4 id="appointment-detail-summary-title">Appointment summary</h4>
        <dl class="appointment-details-grid">
          <div><dt>Client</dt><dd>${escapeHtml(clientName)}</dd></div>
          <div><dt>Primary provider</dt><dd>${escapeHtml(providerName)}</dd></div>
          <div><dt>Service code</dt><dd>${escapeHtml(appointment.serviceCode || "Unavailable")}</dd></div>
          <div><dt>Status</dt><dd>${escapeHtml(status)}</dd></div>
        </dl>
      </section>
      <section class="appointment-detail-group" aria-labelledby="appointment-detail-schedule-title">
        <h4 id="appointment-detail-schedule-title">Schedule</h4>
        <dl class="appointment-details-grid">
          <div><dt>Date</dt><dd>${escapeHtml(date)}</dd></div>
          <div><dt>Start time</dt><dd>${escapeHtml(startTime)}</dd></div>
          <div><dt>End time</dt><dd>${escapeHtml(endTime)}</dd></div>
          <div><dt>Duration</dt><dd>${escapeHtml(appointmentDurationLabel(appointment))}</dd></div>
          <div><dt>Time zone</dt><dd>${escapeHtml(timeZone || "Unavailable")}</dd></div>
        </dl>
      </section>
      <section class="appointment-detail-group" aria-labelledby="appointment-detail-location-title">
        <h4 id="appointment-detail-location-title">Location</h4>
        <dl class="appointment-details-grid">
          <div><dt>Service location</dt><dd>${escapeHtml(appointmentLocationLabel(appointment))}</dd></div>
          <div><dt>Setting</dt><dd>${escapeHtml(scheduleSettingLabel(appointment.settingType))}</dd></div>
          <div><dt>Geographic zone</dt><dd>${escapeHtml(zone)}</dd></div>
        </dl>
      </section>
      ${isCancelled ? `
        <section class="appointment-detail-group appointment-cancellation-history" aria-labelledby="appointment-detail-cancellation-title">
          <h4 id="appointment-detail-cancellation-title">Cancellation</h4>
          <dl class="appointment-details-grid">
            <div><dt>Cancellation category</dt><dd>${escapeHtml(cancellationCategory ? scheduleStatusLabel(cancellationCategory) : "Unavailable")}</dd></div>
            <div><dt>Cancellation reason</dt><dd>${escapeHtml(appointmentCancellationReasonLabel(appointment))}</dd></div>
            <div><dt>Cancelled date/time</dt><dd>${escapeHtml(cancelledAt)}</dd></div>
            <div><dt>Cancelled by</dt><dd>${escapeHtml(cancelledByName)}</dd></div>
            ${String(cancellation.note || "").trim() ? `<div class="appointment-cancellation-note"><dt>Cancellation note</dt><dd>${escapeHtml(String(cancellation.note).trim())}</dd></div>` : ""}
          </dl>
        </section>
      ` : ""}
      <section class="appointment-detail-group" aria-labelledby="appointment-detail-administrative-title">
        <h4 id="appointment-detail-administrative-title">Administrative</h4>
        <dl class="appointment-details-grid">
          <div><dt>Created</dt><dd>${escapeHtml(createdAt)}</dd></div>
          <div><dt>Updated</dt><dd>${escapeHtml(updatedAt)}</dd></div>
        </dl>
      </section>
    </div>
    ${note ? `
      <section class="appointment-operational-note" aria-labelledby="appointment-operational-note-title">
        <h4 id="appointment-operational-note-title">Operational scheduling note</h4>
        <p>${escapeHtml(note)}</p>
      </section>
    ` : ""}
    ${!isCancelled && (canConfirmAppointment(appointment) || canEditAppointments() || canCancelAppointment(appointment)) ? `
      <div class="form-actions appointment-details-actions">
        ${canConfirmAppointment(appointment) ? '<button type="button" class="primary-button" data-appointment-edit-action="confirm-appointment">Confirm Appointment</button>' : ""}
        ${canEditAppointments() ? '<button type="button" class="primary-button" data-appointment-edit-action="edit">Edit Appointment</button>' : ""}
        ${canCancelAppointment(appointment) ? '<button type="button" class="secondary-button danger-button" data-appointment-edit-action="cancel-appointment">Cancel Appointment</button>' : ""}
      </div>
    ` : ""}
  `;
}

async function beginAppointmentEdit() {
  if (!canEditAppointments() || !state.selectedAppointmentDetails
    || state.selectedAppointmentDetails.status === "cancelled" || state.appointmentCancelling || state.appointmentConfirming
    || state.appointmentEditSubmitting) return;
  state.appointmentEditing = true;
  state.appointmentEditConflict = false;
  state.appointmentEditError = "";
  state.appointmentDetailsNotice = "";
  state.appointmentEditOptionsLoading = true;
  renderAppointmentDetails();
  try {
    await ensureAppointmentOptions({ force: true });
  } catch (error) {
    state.appointmentEditError = error.message || "Unable to load appointment edit options.";
  } finally {
    state.appointmentEditOptionsLoading = false;
    renderAppointmentDetails();
  }
}

async function reloadLatestAppointment({ confirmDiscard = true } = {}) {
  if (!state.selectedAppointmentId) return;
  const hasUnsavedChanges = (state.appointmentEditing && appointmentEditHasChanges())
    || (state.appointmentCancelling && appointmentCancellationHasChanges());
  if (confirmDiscard && hasUnsavedChanges
    && !window.confirm("Discard your unsaved changes and reload the latest appointment?")) return;
  const appointmentId = state.selectedAppointmentId;
  const requestId = state.appointmentDetailsRequestId + 1;
  state.appointmentDetailsRequestId = requestId;
  state.appointmentEditing = false;
  state.appointmentEditConflict = false;
  state.appointmentEditError = "";
  state.appointmentEditInitialValues = "";
  resetAppointmentCancellationState();
  resetAppointmentConfirmationState();
  state.appointmentDetailsNotice = "";
  state.appointmentDetailsLoading = true;
  state.appointmentDetailsError = "";
  renderAppointmentDetails();
  try {
    const appointment = await getAppointment(appointmentId);
    if (requestId !== state.appointmentDetailsRequestId || state.selectedAppointmentId !== appointmentId) return;
    state.selectedAppointmentDetails = appointment;
  } catch (error) {
    if (requestId !== state.appointmentDetailsRequestId || state.selectedAppointmentId !== appointmentId) return;
    state.selectedAppointmentDetails = null;
    state.appointmentDetailsError = error.message || "Unable to reload this appointment.";
  } finally {
    if (requestId !== state.appointmentDetailsRequestId || state.selectedAppointmentId !== appointmentId) return;
    state.appointmentDetailsLoading = false;
    renderAppointmentDetails();
  }
}

async function cancelAppointmentEdit() {
  if (!state.appointmentEditing || state.appointmentEditSubmitting) return;
  if (appointmentEditHasChanges() && !window.confirm("Discard your unsaved appointment changes?")) return;
  if (state.appointmentEditConflict) {
    await reloadLatestAppointment({ confirmDiscard: false });
    return;
  }
  state.appointmentEditing = false;
  state.appointmentEditConflict = false;
  state.appointmentEditError = "";
  state.appointmentEditInitialValues = "";
  renderAppointmentDetails();
}

async function handleUpdateAppointment(event) {
  if (event.target?.id !== "appointment-edit-form") return;
  event.preventDefault();
  if (state.appointmentEditSubmitting || state.appointmentEditConflict || !state.selectedAppointmentDetails) return;
  const formData = new FormData(event.target);
  const errors = validateAppointmentEditForm(formData);
  const message = appointmentDetailsContent.querySelector("#appointment-edit-message");
  if (errors.length) {
    if (message) message.textContent = errors.join(" ");
    return;
  }
  state.appointmentEditSubmitting = true;
  if (message) message.textContent = "Saving appointment…";
  setAppointmentEditBusy(true);
  try {
    const appointmentId = state.selectedAppointmentDetails.id;
    const editScope = String(formData.get("editScope") || "");
    const thisAndFuture = editScope === "this_and_future";
    const entireSeriesFuture = editScope === "entire_series_future";
    const recurringSeriesOperation = thisAndFuture || entireSeriesFuture;
    const operation = entireSeriesFuture
      ? await updateRecurringEntireSeriesFuture(appointmentId, appointmentEntireSeriesFuturePayload(formData))
      : thisAndFuture
        ? await updateRecurringThisAndFuture(appointmentId, appointmentEditPayload(formData))
        : await updateAppointment(appointmentId, appointmentEditPayload(formData));
    const appointment = recurringSeriesOperation ? await getAppointment(appointmentId) : operation;
    const movedOutsideWeek = !appointmentDateIsInVisibleWeek(appointment);
    state.selectedAppointmentDetails = appointment;
    state.appointmentEditing = false;
    state.appointmentEditConflict = false;
    state.appointmentEditError = "";
    state.appointmentEditInitialValues = "";
    const overlapWarning = recurringSeriesOperation && operation.collisionWarnings?.length
      ? ` Review ${operation.collisionWarnings.length} scheduling overlap warning${operation.collisionWarnings.length === 1 ? "" : "s"}.`
      : "";
    const availabilityWarning = schedulingWarningsMessage(operation);
    const successMessage = recurringSeriesOperation
      ? `${entireSeriesFuture ? "Future recurring series" : "This and future appointments"} updated: ${operation.updatedCount} updated, ${operation.createdCount} created, ${operation.cancelledCount} removed from the schedule, and ${operation.protectedCount} protected.${overlapWarning}${availabilityWarning}`
      : movedOutsideWeek
        ? `Appointment updated successfully and moved to ${formatDate(scheduleAppointmentDate(appointment))}, outside the visible week.${availabilityWarning}`
        : `Appointment updated successfully.${availabilityWarning}`;
    state.scheduleSuccessMessage = successMessage;
    state.appointmentDetailsNotice = successMessage;
    state.preserveAppointmentDetailsOnScheduleRefresh = true;
    await ensureScheduleWeekLoaded({ force: true });
    renderAppointmentDetails();
  } catch (error) {
    if (error.status === 409) {
      state.appointmentEditConflict = true;
      const conflict = appointmentDetailsContent.querySelector("#appointment-edit-conflict");
      conflict?.classList.remove("hidden");
      const actions = appointmentDetailsContent.querySelector("#appointment-edit-actions");
      actions?.classList.add("hidden");
      if (message) message.textContent = "";
    } else if (message) {
      message.textContent = error.message || "Unable to update the appointment.";
    }
  } finally {
    state.appointmentEditSubmitting = false;
    state.preserveAppointmentDetailsOnScheduleRefresh = false;
    setAppointmentEditBusy(false);
  }
}

function handleAppointmentDetailsAction(event) {
  const button = event.target.closest("[data-appointment-edit-action]");
  if (!button) return;
  const action = button.dataset.appointmentEditAction;
  if (action === "edit") void beginAppointmentEdit();
  if (action === "cancel") void cancelAppointmentEdit();
  if (action === "reload") void reloadLatestAppointment();
  if (action === "cancel-appointment") beginAppointmentCancellation();
  if (action === "close-cancellation") void closeAppointmentCancellation();
  if (action === "reload-cancellation") void reloadLatestAppointment({ confirmDiscard: false });
  if (action === "confirm-appointment") beginAppointmentConfirmation();
  if (action === "close-confirmation") closeAppointmentConfirmation();
  if (action === "reload-confirmation") void reloadLatestAppointment({ confirmDiscard: false });
  if (action === "add-future-recurrence-day") addAppointmentEntireSeriesRow();
  if (action === "remove-future-recurrence-day") removeAppointmentEntireSeriesRow(button);
}

function handleAppointmentEditChange(event) {
  if (event.target?.name === "serviceCode") renderAppointmentEditProviderOptions();
  if (event.target?.name === "locationId") syncAppointmentEditLocationDetails();
  if (event.target?.name === "editScope") syncAppointmentEntireSeriesEditor();
  if (event.target?.name === "category") renderAppointmentCancellationReasonOptions();
}

function requestCloseAppointmentDetails() {
  if (state.appointmentEditSubmitting || state.appointmentCancelSubmitting || state.appointmentConfirmSubmitting) return;
  if (state.appointmentEditing && appointmentEditHasChanges()
    && !window.confirm("Discard your unsaved appointment changes and close?")) return;
  if (state.appointmentCancelling && appointmentCancellationHasChanges()
    && !window.confirm("Discard this cancellation and close?")) return;
  closeAppointmentDetails();
}

async function openAppointmentDetails(appointmentId) {
  if (!appointmentDetailsModal || !appointmentId) return;
  const requestId = state.appointmentDetailsRequestId + 1;
  state.appointmentDetailsRequestId = requestId;
  state.selectedAppointmentId = appointmentId;
  state.selectedAppointmentDetails = null;
  state.appointmentDetailsLoading = true;
  state.appointmentDetailsError = "";
  state.appointmentDetailsNotice = "";
  state.appointmentEditing = false;
  state.appointmentEditSubmitting = false;
  state.appointmentEditConflict = false;
  state.appointmentEditOptionsLoading = false;
  state.appointmentEditError = "";
  state.appointmentEditInitialValues = "";
  resetAppointmentCancellationState();
  resetAppointmentConfirmationState();
  appointmentDetailsModal.classList.remove("hidden");
  appointmentDetailsModal.setAttribute("aria-hidden", "false");
  renderAppointmentDetails();
  appointmentDetailsModal.querySelector("[data-close-appointment-details]")?.focus();
  try {
    const appointment = await getAppointment(appointmentId);
    if (requestId !== state.appointmentDetailsRequestId || state.selectedAppointmentId !== appointmentId) return;
    state.selectedAppointmentDetails = appointment;
  } catch (error) {
    if (requestId !== state.appointmentDetailsRequestId || state.selectedAppointmentId !== appointmentId) return;
    state.appointmentDetailsError = error.message || "Unable to load this appointment.";
  } finally {
    if (requestId !== state.appointmentDetailsRequestId || state.selectedAppointmentId !== appointmentId) return;
    state.appointmentDetailsLoading = false;
    renderAppointmentDetails();
  }
}

function closeAppointmentDetails() {
  state.appointmentDetailsRequestId += 1;
  state.selectedAppointmentId = "";
  state.selectedAppointmentDetails = null;
  state.appointmentDetailsLoading = false;
  state.appointmentDetailsError = "";
  state.appointmentEditing = false;
  state.appointmentEditSubmitting = false;
  state.appointmentEditConflict = false;
  state.appointmentEditOptionsLoading = false;
  state.appointmentEditError = "";
  state.appointmentEditInitialValues = "";
  resetAppointmentCancellationState();
  resetAppointmentConfirmationState();
  state.appointmentDetailsNotice = "";
  appointmentDetailsModal?.classList.add("hidden");
  appointmentDetailsModal?.setAttribute("aria-hidden", "true");
  if (appointmentDetailsContent) appointmentDetailsContent.innerHTML = "";
}

function handleScheduleAppointmentSelection(event) {
  const appointmentButton = event.target.closest("[data-schedule-appointment-id]");
  if (!appointmentButton) return;
  void openAppointmentDetails(appointmentButton.dataset.scheduleAppointmentId);
}

function handleAppointmentDetailsKeydown(event) {
  if (event.key === "Escape" && !appointmentDetailsModal?.classList.contains("hidden")) requestCloseAppointmentDetails();
}

function handleScheduleFilterChange() {
  renderSchedule();
}

function closeUnavailableAppointmentDetails(visibleAppointments) {
  if (!state.preserveAppointmentDetailsOnScheduleRefresh
    && state.selectedAppointmentId
    && !visibleAppointments.some((appointment) => appointment.id === state.selectedAppointmentId)) {
    closeAppointmentDetails();
  }
}

function renderSchedule() {
  if (!scheduleWeekGrid || !scheduleWeekRange || !scheduleMessage) return;
  const { startDate, endDate } = scheduleWeekRangeValues();
  renderScheduleFilters();
  scheduleWeekRange.textContent = `${formatDate(startDate)} – ${formatDate(endDate)}`;

  if (state.scheduleLoading) {
    setSchedulingFeedback(scheduleMessage, "Loading sessions and appointments…", "info");
    scheduleWeekGrid.innerHTML = '<div class="schedule-state">Loading the visible calendar week…</div>';
    return;
  }

  if (state.scheduleLoadError) {
    setSchedulingFeedback(scheduleMessage, state.scheduleLoadError, "error");
    scheduleWeekGrid.innerHTML = '<div class="schedule-state schedule-state-error">The visible calendar week could not be loaded.</div>';
    return;
  }

  const sessions = filteredScheduleSessions();
  const appointments = filteredScheduleAppointments();
  closeUnavailableAppointmentDetails(appointments);
  const scheduleFeedback = state.scheduleSuccessMessage
    || (sessions.length || appointments.length ? "" : "No appointments scheduled for this week.");
  setSchedulingFeedback(scheduleMessage, scheduleFeedback, state.scheduleSuccessMessage ? "success" : "info");
  state.scheduleSuccessMessage = "";
  scheduleWeekGrid.innerHTML = scheduleWeekDates().map((date) => {
    const dateValue = scheduleDateValue(date);
    const daySessions = sessions.filter((session) => session.date === dateValue);
    const dayAppointments = appointments.filter((appointment) => scheduleAppointmentDate(appointment) === dateValue);
    const dayName = date.toLocaleDateString(undefined, { weekday: "long" });
    const dayDate = date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    return `
      <section class="schedule-day" aria-label="${escapeHtml(`${dayName}, ${formatDate(dateValue)}`)}">
        <div class="schedule-day-heading">
          <strong>${escapeHtml(dayName)}</strong>
          <span>${escapeHtml(dayDate)}</span>
        </div>
        <div class="schedule-day-records">
          ${dayAppointments.map((appointment) => `
            <button type="button" class="schedule-record schedule-appointment-record ${escapeHtml(scheduleAppointmentColorClass(appointment.serviceCode))}${appointment.status === "cancelled" ? " schedule-appointment-cancelled" : appointment.status === "confirmed" ? " schedule-appointment-confirmed" : ""}" data-schedule-appointment-id="${escapeHtml(appointment.id)}" aria-label="Open ${escapeHtml(scheduleStatusLabel(appointment.status).toLowerCase())} appointment details for ${escapeHtml(scheduleClientName(appointment.clientId))}, service ${escapeHtml(appointment.serviceCode)}">
              <span class="schedule-record-label">${appointment.status === "cancelled" ? "Cancelled appointment" : appointment.status === "confirmed" ? "Confirmed appointment" : "Scheduled appointment"}</span>
              <strong class="schedule-record-time">${escapeHtml(scheduleAppointmentTimeLabel(appointment))}</strong>
              <strong class="schedule-record-client">${escapeHtml(scheduleClientName(appointment.clientId))}</strong>
              <span class="schedule-record-meta"><b>${escapeHtml(appointment.serviceCode)}</b> · ${escapeHtml(scheduleProviderName(appointment.providerUserId))}</span>
              <span>${escapeHtml(scheduleSettingLabel(appointment.settingType))}</span>
              ${appointment.status === "cancelled" ? '<span class="schedule-cancelled-label">Cancelled</span>' : ""}
              ${appointment.status === "confirmed" ? '<span class="schedule-confirmed-label">Confirmed</span>' : ""}
            </button>
          `).join("")}
          ${daySessions.map((session) => `
            <article class="schedule-record schedule-completed-record">
              <span class="schedule-record-label">Completed session</span>
              <strong class="schedule-record-time">${escapeHtml(scheduleTimeLabel(session))}</strong>
              <strong class="schedule-record-client">${escapeHtml(scheduleClientName(session.clientId))}</strong>
              <span class="schedule-record-meta"><b>${escapeHtml(session.serviceCode)}</b></span>
              ${session.setting ? `<span>${escapeHtml(session.setting)}</span>` : ""}
            </article>
          `).join("")}
          ${dayAppointments.length || daySessions.length ? "" : '<span class="schedule-day-empty">No scheduled services</span>'}
        </div>
      </section>
    `;
  }).join("");
}

function handleReportSectionNavClick(event) {
  const button = event.target.closest("[data-report-section-target]");
  if (!button) return;
  const section = document.getElementById(button.dataset.reportSectionTarget);
  if (!section) return;
  if (section.tagName === "DETAILS") {
    section.open = true;
  }
  section.scrollIntoView({ behavior: "smooth", block: "start" });
}

function syncWorkspaceNavigationGroups(category = "") {
  const nav = document.querySelector(".view-switcher");
  if (!nav) return;
  const grouped = ["admin", "bcba"].includes(state.currentUser?.role);
  const groups = [...nav.querySelectorAll("[data-navigation-group]")];
  const availableGroups = groups.filter((group) => group.querySelector("[data-view-button]:not(.hidden)"));
  const currentCategory = nav.querySelector("[data-view-button].active")?.closest("[data-navigation-group]")?.dataset.navigationGroup;
  const requestedCategory = category || currentCategory;
  const selectedCategory = availableGroups.find((group) => group.dataset.navigationGroup === requestedCategory)?.dataset.navigationGroup
    || availableGroups[0]?.dataset.navigationGroup || "";
  nav.classList.toggle("is-grouped", grouped);
  nav.querySelector(".navigation-categories")?.classList.toggle("hidden", !grouped);
  nav.querySelectorAll("[data-navigation-category]").forEach((button) => {
    const available = availableGroups.some((group) => group.dataset.navigationGroup === button.dataset.navigationCategory);
    button.classList.toggle("hidden", !available);
    button.setAttribute("aria-pressed", String(grouped && button.dataset.navigationCategory === selectedCategory));
  });
  groups.forEach((group) => {
    const available = availableGroups.includes(group);
    group.classList.toggle("hidden", !available || (grouped && group.dataset.navigationGroup !== selectedCategory));
    if (grouped && available) {
      group.setAttribute("role", "group");
      group.setAttribute("aria-labelledby", `navigation-${group.dataset.navigationGroup}-label`);
    } else {
      group.removeAttribute("role");
      group.removeAttribute("aria-labelledby");
    }
  });
}

function applyRoleAccess() {
  const views = allowedViews();
  document.querySelectorAll("[data-admin-user-management]").forEach((section) => {
    section.classList.toggle("hidden", state.currentUser?.role !== "admin");
  });
  document.querySelectorAll("[data-view-button]").forEach((button) => {
    button.classList.toggle("hidden", !views.includes(button.dataset.viewButton));
  });
  document.querySelectorAll("[data-view-panel]").forEach((panel) => {
    if (!views.includes(panel.dataset.viewPanel)) panel.classList.add("hidden");
  });
  const active = document.querySelector("[data-view-button].active:not(.hidden)");
  switchView(active?.dataset.viewButton || views[0] || "session");
}

function allowedViews() {
  return roleViews[state.currentUser?.role] || [];
}

function canEditAdmin() {
  return state.currentUser?.role === "admin";
}

function canEditClinical() {
  return ["admin", "bcba"].includes(state.currentUser?.role);
}

function roleLabel(role) {
  return {
    admin: "Admin",
    bcba: "BCBA",
    rbt: "RBT",
    "read-only": "Read-only"
  }[role] || "User";
}

function capitalize(value = "") {
  return String(value)
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (match) => match.toUpperCase());
}

function syncSettingFromClient() {
  const client = currentClient();
  if (client && !form.elements.setting.value) form.elements.setting.value = client.defaultSetting;
}

function masteryReviewForTarget(programId, targetId) {
  const target = clientPrograms().find((program) => program.id === programId)?.targets?.find((item) => item.id === targetId);
  if (target?.status === "mastered") {
    return { state: "mastered", threshold: 0, consecutiveSessions: 0, matchedDates: [], previewScores: [] };
  }
  const snapshot = targetReviewCacheEntry()?.snapshot;
  const criteria = snapshot?.criteria || currentMasteryCriteria();
  const review = snapshot?.reviewsByKey?.[targetReviewCacheKey(programId, targetId)];
  return {
    state: review?.classification || "none",
    threshold: criteria.thresholdPercent,
    consecutiveSessions: criteria.consecutiveSessions,
    stagnantConsecutiveSessions: criteria.stagnantConsecutiveSessions,
    stagnantMinimumGain: criteria.stagnantMinimumGain,
    matchedDates: review?.matchedDates || [],
    previewScores: review?.previewScores || []
  };
}

function findMasteryWindow(qualifyingSessions, consecutiveSessions, thresholdPercent) {
  for (let start = 0; start <= qualifyingSessions.length - consecutiveSessions; start += 1) {
    const window = qualifyingSessions.slice(start, start + consecutiveSessions);
    if (window.every(({ entry }) => Number(entry.independence || 0) >= thresholdPercent)) {
      return window;
    }
  }
  return null;
}

function masteryReviewCounts() {
  const counts = targetReviewCacheEntry()?.snapshot?.counts || {
    ready: 0,
    close: 0,
    stagnant: 0,
    mastered: 0,
    none: 0
  };
  return {...counts, stagnant: clientPrograms().reduce((sum, program) => sum + (program.targets || [])
    .filter(target => activeStagnantTarget(program, target)).length, 0)};
}

function activeStagnantTarget(program, target) {
  return String(target.status || "active").toLowerCase() === "active"
    && masteryReviewForTarget(program.id, target.id).state === "stagnant";
}

function stagnantReviewForTarget(criteria, qualifyingSessions, baseResult) {
  if (baseResult.state !== "none") return baseResult;
  if (qualifyingSessions.length < criteria.stagnantConsecutiveSessions) return baseResult;

  const stagnantSessions = qualifyingSessions.slice(0, criteria.stagnantConsecutiveSessions).reverse();
  const stagnantScores = stagnantSessions.map(({ entry }) => Number(entry.independence || 0));
  const newestScore = stagnantScores[stagnantScores.length - 1] || 0;
  const oldestScore = stagnantScores[0] || 0;
  const improvement = newestScore - oldestScore;
  const scoreRange = Math.max(...stagnantScores) - Math.min(...stagnantScores);
  const averageScore = Math.round(stagnantScores.reduce((sum, score) => sum + score, 0) / stagnantScores.length);
  const stagnant = improvement < criteria.stagnantMinimumGain
    && scoreRange <= criteria.stagnantMinimumGain
    && averageScore < criteria.thresholdPercent - 5;

  return stagnant
    ? {
        ...baseResult,
        state: "stagnant",
        stagnantConsecutiveSessions: criteria.stagnantConsecutiveSessions,
        stagnantMinimumGain: criteria.stagnantMinimumGain,
        matchedDates: stagnantSessions.map(({ session }) => session.date),
        previewScores: stagnantScores
      }
    : baseResult;
}

function renderSummary() {
  const client = currentClient();
  const sessions = currentSessions();
  const sessionCount = sessions.length || state.clientSessionCounts?.[client?.id] || 0;
  const activeTargets = clientPrograms().flatMap((program) => program.targets || []).filter((target) => target.status === "active").length;
  const maintenanceTargets = clientPrograms().flatMap((program) => {
    const programStatus = normalizePlanStatus(program.status || "active");
    return (program.targets || []).filter((target) => sessionTargetMatchesTab(programStatus, target, "maintenance"));
  }).length;
  document.querySelector("#client-summary").innerHTML = client
    ? `
      <div><strong>${client.name}</strong><span>Client</span></div>
      <div><strong>${sessionCount}</strong><span>Sessions</span></div>
      <div><strong>${activeTargets} / ${maintenanceTargets}</strong><span>Active / maintenance targets</span></div>
    `
    : "<p>No client selected.</p>";
}

function renderWorkflowBoard() {
  if (!workflowBoard || !workflowClientSummary) return;
  const client = currentClient();
  const board = clientWorkflowBoard();
  const counts = workflowColumns.reduce((acc, column) => {
    acc[column.id] = board.filter((card) => card.status === column.id).length;
    return acc;
  }, {});
  const completedItems = board.reduce((sum, card) => sum + (card.checklist || []).filter((item) => item.done).length, 0);
  const totalItems = board.reduce((sum, card) => sum + (card.checklist || []).length, 0);

  workflowClientSummary.innerHTML = client
    ? `
      <div><strong>${client.name}</strong><span>Client</span></div>
      <div><strong>${workflowCycleLabel(client)}</strong><span>Authorization cycle</span></div>
      <div><strong>${counts.todo || 0}</strong><span>To do</span></div>
      <div><strong>${counts["in-progress"] || 0}</strong><span>In progress</span></div>
      <div><strong>${counts.done || 0}</strong><span>Done</span></div>
      <div><strong>${completedItems}/${totalItems}</strong><span>Checklist items complete</span></div>
      <div><strong>Auto</strong><span>Updated from chart evidence</span></div>
    `
    : "";

  workflowBoard.innerHTML = workflowColumns.map((column) => `
    <section class="workflow-column">
      <div class="workflow-column-heading">
        <h3>${column.label}</h3>
        <span>${counts[column.id] || 0} card${counts[column.id] === 1 ? "" : "s"}</span>
      </div>
      <div class="workflow-card-list">
        ${board.filter((card) => card.status === column.id).map((card) => renderWorkflowCard(card)).join("") || '<p class="muted">Nothing here yet.</p>'}
      </div>
    </section>
  `).join("");

  workflowMessage.textContent = "";
}

function renderWorkflowCard(card) {
  const completed = (card.checklist || []).filter((item) => item.done).length;
  const total = (card.checklist || []).length;
  const statusLabel = workflowColumns.find((column) => column.id === card.status)?.label || "To do";
  return `
    <article class="workflow-card workflow-card--${escapeHtml(card.status)}" data-workflow-card="${card.id}">
      <div class="workflow-card-header">
        <div>
          <p class="eyebrow">${escapeHtml(card.timeline)}</p>
          <h4>${escapeHtml(card.title)}</h4>
        </div>
        <span class="workflow-status-chip workflow-status-chip--${escapeHtml(card.status)}">${escapeHtml(statusLabel)}</span>
      </div>
      <div class="workflow-meta-row">
        <span class="metric-pill">${escapeHtml(card.deliverable)}</span>
        ${(card.cptCodes || []).map((code) => `<span class="health-badge">${escapeHtml(code)}</span>`).join("")}
        <span class="muted">${completed}/${total} checklist items complete</span>
      </div>
      ${card.evidence?.length ? `
        <div class="workflow-evidence-list">
          ${card.evidence.map((item) => `<span class="workflow-evidence-pill">${escapeHtml(item)}</span>`).join("")}
        </div>
      ` : '<p class="muted">Waiting on assessment fields, uploaded documents, notes, or session activity.</p>'}
      <div class="workflow-checklist">
        ${(card.checklist || []).map((item) => `
          <label class="workflow-checklist-item ${item.done ? "is-complete" : ""}">
            <input type="checkbox" ${item.done ? "checked" : ""} disabled>
            <span>${escapeHtml(item.label)}</span>
          </label>
        `).join("")}
      </div>
      <label>
        Notes
        <textarea rows="3" data-workflow-notes="${card.id}" placeholder="Client-specific notes, blockers, or follow-up">${escapeHtml(card.notes || "")}</textarea>
      </label>
    </article>
  `;
}

async function handleWorkflowBoardChange(event) {
  const statusSelect = event.target.closest("[data-workflow-status]");
  if (statusSelect) {
    const board = clientWorkflowBoard();
    const card = board.find((item) => item.id === statusSelect.dataset.workflowStatus);
    if (!card) return;
    card.status = statusSelect.value;
    await saveWorkflowBoard(board, "Workflow status updated.");
    return;
  }
  const checklistInput = event.target.closest("[data-workflow-check]");
  if (checklistInput) {
    const [cardId, itemId] = checklistInput.dataset.workflowCheck.split(":");
    const board = clientWorkflowBoard();
    const card = board.find((item) => item.id === cardId);
    const item = card?.checklist?.find((entry) => entry.id === itemId);
    if (!item) return;
    item.done = checklistInput.checked;
    await saveWorkflowBoard(board, "Workflow checklist updated.");
  }
}

async function handleWorkflowBoardBlur(event) {
  const notesField = event.target.closest("[data-workflow-notes]");
  if (!notesField) return;
  const board = clientWorkflowBoard();
  const card = board.find((item) => item.id === notesField.dataset.workflowNotes);
  if (!card || (card.notes || "") === notesField.value.trim()) return;
  card.notes = notesField.value.trim();
  await saveWorkflowBoard(board, "Workflow notes saved.");
}

async function saveWorkflowBoard(board, message = "") {
  try {
    const updated = await updateClientWorkflow(currentClient().id, board);
    replaceClient(updated);
    render();
    workflowMessage.textContent = message;
  } catch (error) {
    workflowMessage.textContent = error.message;
  }
}

function sessionAssignableTargets(status = "active") {
  return clientPrograms().flatMap((program) => {
    const programStatus = normalizePlanStatus(program.status || "active");
    if (status === "active" && programStatus === "mastered") return [];
    return (program.targets || [])
      .filter((target) => sessionTargetMatchesTab(programStatus, target, status))
      .map((target) => ({ program, target }));
  });
}

function programHasSessionContentForTab(program, status = "active") {
  const programStatus = normalizePlanStatus(program.status || "active");
  const targets = program.targets || [];
  if (!targets.length) {
    return status === "active" ? programStatus === "active" : programStatus === "mastered";
  }
  return targets.some((target) => sessionTargetMatchesTab(programStatus, target, status));
}

function sessionAvailableDomains(status = state.activeSessionTargetTab) {
  return clientDomains().filter((domain) => (
    clientPrograms().some((program) => (
      (program.domain || "General") === domain
      && programHasSessionContentForTab(program, status)
    ))
  ));
}

function sessionDomainLoadKey(status, domain) {
  return `${status}:${domain || "General"}`;
}

function markSessionDomainLoaded(status, domain) {
  const key = sessionDomainLoadKey(status, domain);
  if (!state.loadedSessionDomainKeys.includes(key)) {
    state.loadedSessionDomainKeys.push(key);
  }
}

function ensureDomainSessionRowsLoaded(status = state.activeSessionTargetTab, domain = state.activeDomain) {
  if (!programList || !domain) return;
  const key = sessionDomainLoadKey(status, domain);
  if (state.loadedSessionDomainKeys.includes(key)) return;

  const used = selectedTargetIds();
  const rowsToAdd = sessionAssignableTargets(status)
    .filter(({ program, target }) => (program.domain || "General") === domain && !used.has(target.id));

  rowsToAdd.forEach(({ program, target }) => {
    addProgramRow(program.id, target.id, { entryMode: status, __suppressRefresh: true });
  });

  markSessionDomainLoaded(status, domain);
}

function sessionTargetMatchesTab(programStatus, target, tab) {
  const targetStatus = normalizePlanStatus(target?.status || "active");
  if (tab === "maintenance") {
    if (programStatus === "mastered") return targetStatus !== "paused";
    return targetStatus === "mastered";
  }
  return targetStatus === "active";
}

function renderGraphsSummary() {
  const client = currentClient();
  const sessions = currentSessions();
  const sessionCount = sessions.length || state.clientSessionCounts?.[client?.id] || 0;
  const targetCount = clientPrograms().flatMap((program) => program.targets || []).length;
  graphsClientSummary.innerHTML = client
    ? `
      <div><strong>${client.name}</strong><span>Client</span></div>
      <div><strong>${sessionCount}</strong><span>Sessions graphed</span></div>
      <div><strong>${targetCount}</strong><span>Total targets</span></div>
    `
    : "";
}

function renderBillingExport() {
  if (!billingClientFilter || !billingTable || !billingSummary) return;
  if (state.sessionsLoading) {
    billingSummary.innerHTML = `
      <div><strong>...</strong><span>Sessions</span></div>
      <div><strong>...</strong><span>Billing-ready</span></div>
      <div><strong>...</strong><span>Total units</span></div>
    `;
    if (billingMessage) billingMessage.textContent = "Loading billing data...";
    billingTable.innerHTML = '<p class="muted">Loading session data...</p>';
    return;
  }
  const clientValue = billingClientFilter.value;
  billingClientFilter.innerHTML = '<option value="">All clients</option>' + state.clients.map((client) => (
    `<option value="${escapeHtml(client.id)}">${escapeHtml(client.name)}</option>`
  )).join("");
  billingClientFilter.value = clientValue;

  const rows = filteredBillingSessions();
  const readyRows = rows.filter((row) => row.ready);
  const totalUnits = rows.reduce((sum, row) => sum + row.units, 0);
  billingSummary.innerHTML = `
    <div><strong>${rows.length}</strong><span>Sessions</span></div>
    <div><strong>${readyRows.length}</strong><span>Billing-ready</span></div>
    <div><strong>${totalUnits}</strong><span>Total units</span></div>
  `;
  if (billingMessage) {
    billingMessage.textContent = rows.length
      ? `${readyRows.length} billing-ready session${readyRows.length === 1 ? "" : "s"} in the current filter.`
      : "No sessions match the current billing filters.";
  }
  if (!rows.length) {
    billingTable.innerHTML = '<p class="muted">No billing rows match the current filter.</p>';
    return;
  }
  billingTable.innerHTML = `
    <div class="report-table-wrap">
      <table class="fade-plan-table audit-table">
        <thead>
          <tr>
            <th>Client</th>
            <th>Date</th>
            <th>Code</th>
            <th>Provider</th>
            <th>Start</th>
            <th>End</th>
            <th>Minutes</th>
            <th>Units</th>
            <th>Setting</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map((row) => `
            <tr>
              <td>${escapeHtml(row.clientName)}</td>
              <td>${escapeHtml(formatDate(row.date))}</td>
              <td>${escapeHtml(row.code)}</td>
              <td>${escapeHtml(row.provider)}</td>
              <td>${escapeHtml(row.startTime)}</td>
              <td>${escapeHtml(row.endTime)}</td>
              <td>${escapeHtml(String(row.minutes))}</td>
              <td>${escapeHtml(String(row.units))}</td>
              <td>${escapeHtml(row.setting)}</td>
              <td>${escapeHtml(row.ready ? "Ready" : row.statusLabel)}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function renderParentPhaseControls() {
  if (!parentPhasePanel.open || currentView() !== "parent") return;
  const goalSelect = parentPhasePanel.querySelector("[data-parent-phase-goal]");
  const controls = parentPhasePanel.querySelector("[data-parent-phase-controls]");
  const clientId = currentClient()?.id;
  const selected = parentPhasePanel.dataset.clientId === clientId ? goalSelect.value : "";
  parentPhasePanel.dataset.clientId = clientId || "";
  parentPhasePanel.querySelector("[data-parent-phase-message]").textContent = "";
  goalSelect.replaceChildren();
  controls.replaceChildren();
  if (!clientId || state.sessionsLoading || !hasFullClientSessions(clientId)) {
    controls.textContent = state.sessionsLoadError || "Full client history is required to review phases.";
    return;
  }
  const charts = buildParentTrainingChartModels(currentSessions());
  const goals = new Map(currentParentTrainingGoals().filter(goal => goal.goalName)
    .map(goal => [parentTrainingGoalKey({ goalName: goal.goalName }), goal.goalName]));
  for (const chart of charts) goals.set(chart.goalKey, chart.goalName);
  for (const [key, name] of goals) goalSelect.add(new Option(name, key));
  if (goals.has(selected)) goalSelect.value = selected;
  if (!goalSelect.value) {
    controls.textContent = "No saved parent training goals.";
    return;
  }
  const selectedName = goals.get(goalSelect.value);
  const records = storedPhaseLinesForGraph(graphTrendKey("parent", goalSelect.value))
    .filter(record => clinicalPhaseOf(record) && (!record.parentGoalName || record.parentGoalName === selectedName));
  controls.innerHTML = records.length ? `<ul>${records.map(record => `<li>${escapeHtml(record.label)} · ${escapeHtml(formatGraphDate(record.date))}</li>`).join("")}</ul>`
    : "<p>Clinical phase not established.</p>";
  if (!canEditClinical()) return;
  const chart = charts.find(item => item.goalName === selectedName);
  if (records.some(record => record.baselineObservationKey && !chart?.series.some(item =>
    item.points.some(point => point.parentObservationKey === record.baselineObservationKey && point.x === record.date)))) {
    controls.insertAdjacentHTML("beforeend", "<p>The saved Baseline observation is missing or ambiguous. Review the original decision and observation history.</p>");
  }
  const candidates = chart && !records.some(record => record.baselineObservationKey) ? firstParentObservations(chart) : [];
  const first = candidates.filter(point => !programPhaseAt(records, point));
  if (first.length) {
    controls.insertAdjacentHTML("beforeend", `<label>First recorded observation
      <select data-first-observation data-date="${escapeHtml(first[0].x)}">
        ${candidates.length > 1 ? '<option value="">Identify the first observation on this date</option>' : ""}
        ${first.map(point => `<option value="${escapeHtml(point.parentObservationKey)}" ${point.sessionId && point.parentObservationKey ? "" : "disabled"}>${escapeHtml([point.x, point.recordedAt || point.startTime, point.targetName, point.y + "%", point.provider, point.sessionId].filter(Boolean).join(" · "))}</option>`).join("")}
      </select></label>
      <button type="button" data-parent-phase-action="first-baseline" ${first.some(point => point.sessionId && point.parentObservationKey) ? "" : "disabled"}>Save Baseline for selected observation</button>
      <p class="muted">This decision applies only to the selected observation.${first.some(point => !point.sessionId || !point.parentObservationKey) ? " Rows without a unique observation reference cannot be selected." : ""}</p>`);
  }
  if (records.some(record => clinicalPhaseOf(record) !== "baseline")) return;
  controls.insertAdjacentHTML("beforeend", `<label>Phase start date <input type="date" data-parent-phase-date value="${dateInputValue()}"></label>
    <p class="muted">A date boundary applies to all targets for this goal from the selected day onward.</p>
    ${records.length ? "" : '<button type="button" data-parent-phase-action="start-baseline">Start Baseline on date</button>'}
    <button type="button" data-parent-phase-action="start-treatment">Start Treatment on date</button>`);
}

async function handleParentPhaseDecision(event) {
  const button = event.target.closest("[data-parent-phase-action]");
  if (!button || button.disabled || !canEditClinical()) return;
  const clientId = currentClient()?.id;
  if (!clientId || clientId !== parentPhasePanel.dataset.clientId || !hasFullClientSessions(clientId)) return;
  const goal = parentPhasePanel.querySelector("[data-parent-phase-goal]");
  const graphKey = graphTrendKey("parent", goal.value);
  const message = parentPhasePanel.querySelector("[data-parent-phase-message]");
  const action = button.dataset.parentPhaseAction;
  const first = action === "first-baseline" ? parentPhasePanel.querySelector("[data-first-observation]") : null;
  const date = first ? first.dataset.date : parentPhasePanel.querySelector("[data-parent-phase-date]").value;
  if (!date || (first && !first.value)) {
    message.textContent = first ? "Identify the first observation before saving." : "Choose a phase start date.";
    return;
  }
  const decision = first ? `Baseline for this observation only: ${first.selectedOptions[0].textContent}`
    : `${action === "start-treatment" ? "Treatment" : "Baseline"} for all observations on and after ${date}`;
  if (!window.confirm(`Save this phase decision for ${goal.selectedOptions[0].textContent}?\n\n${decision}`)) return;
  button.disabled = true;
  const user = state.currentUser;
  try {
    const updated = await recordGraphPhaseDecision(clientId, { graphKey, action, date, observationKey: first?.value });
    if (state.currentUser !== user) return;
    replaceClient(updated);
    if (currentClient()?.id === clientId) {
      renderParentPhaseControls();
      if (graphKey === graphTrendKey("parent", goal.value)) message.textContent = "Clinical phase saved.";
      rerenderGraphSurfaces();
    }
  } catch (error) {
    if (currentClient()?.id === clientId) message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

function renderParentSummary() {
  renderParentPhaseControls();
  const client = currentClient();
  const activeTargets = clientPrograms().flatMap((program) => program.targets || []).filter((target) => target.status === "active").length;
  const activeBehaviors = clientBehaviors().filter((behavior) => behavior.status !== "inactive").length;
  const parentReviews = currentParentTrainingGoals().map((goal) => parentGoalReview(goal).state);
  const masteredGoals = parentReviews.filter((stateValue) => stateValue === "mastered").length;
  const closeGoals = parentReviews.filter((stateValue) => stateValue === "close").length;
  parentClientSummary.innerHTML = client
    ? `
      <div><strong>${client.name}</strong><span>Client</span></div>
      <div><strong>${activeTargets}</strong><span>Active targets</span></div>
      <div><strong>${activeBehaviors}</strong><span>Behaviors tracked</span></div>
      <div><strong>${masteredGoals} / ${closeGoals}</strong><span>Meeting mastery / close</span></div>
    `
    : "";
}

function renderClientManagementSummary() {
  const activeClients = state.clients.filter((client) => client.status !== "archived").length;
  const archivedClients = state.clients.filter((client) => client.status === "archived").length;
  const client = currentClient();
  clientManagementSummary.innerHTML = `
    <div><strong>${state.clients.length}</strong><span>Total clients</span></div>
    <div><strong>${activeClients} / ${archivedClients}</strong><span>Active / archived</span></div>
    <div><strong>${client?.name || "None"}</strong><span>Selected client</span></div>
  `;
}

function syncAuthorizationFields(client) {
  const period = client.profile?.authorization || {};
  const fields = clientProfileForm.elements;
  clientProfileForm.dataset.authorizationRevision = client.profile?.authorizationRevision || 0;
  fields.authorizationNumber.value = period.number || "";
  fields.funder.value = period.funder || "";
  fields.authorizationStart.value = period.startDate || "";
  fields.authorizationEnd.value = period.endDate || "";
  fields.authorizationNotes.value = period.notes || "";
  for (const code of authorizationCodes) {
    const input = fields["auth" + code + "Units"];
    input.value = period.services?.[code]?.units ?? "";
    input.dataset.savedValue = input.value;
    displayApprovedHours(code);
  }
  document.getElementById("authorization-message").textContent = "";
  document.getElementById("new-authorization").hidden = !canEditClinical();
  document.getElementById("archive-authorization").hidden = !canEditClinical() || !hasAuthorization(period);
}

async function saveAuthorizationAction(client, changes) {
  const updated = await updateClientProfile(client.id, changes);
  replaceClientInState(updated);
  if (currentClient()?.id !== client.id) return;
  syncAuthorizationFields(updated);
  renderAuthorizationUsage();
  document.getElementById("authorization-message").textContent = changes.authorizationAction === "archive"
    ? "Authorization archived." : "New authorization saved.";
}

async function archiveAuthorization(event) {
  const client = currentClient();
  const button = event.currentTarget;
  if (!client || !canEditClinical() || button.disabled) return;
  const period = client.profile.authorization;
  if (!window.confirm(`Archive saved authorization ${period.number || ""} (${period.startDate || "?"} to ${period.endDate || "?"})? This saves a utilization snapshot and clears the current authorization. Unsaved authorization edits are excluded.`)) return;
  button.disabled = true;
  try {
    await saveAuthorizationAction(client, { authorizationAction: "archive", confirmed: true,
      authorizationRevision: Number(clientProfileForm.dataset.authorizationRevision) });
  } catch (error) {
    document.getElementById("authorization-message").textContent = error.message;
  } finally { button.disabled = false; }
}

function openNewAuthorization() {
  const client = currentClient();
  if (!client || !canEditClinical()) return;
  const authorizationRevision = Number(clientProfileForm.dataset.authorizationRevision);
  const dialog = document.createElement("dialog");
  dialog.className = "authorization-dialog";
  dialog.setAttribute("aria-labelledby", "new-authorization-title");
  dialog.innerHTML = `<form>
    <h3 id="new-authorization-title">New Authorization</h3>
    <p>Saving preserves the previous saved authorization and its utilization snapshot in history. Usage is based on the new dates, including any overlapping days.</p>
    <p role="alert" class="form-message"></p>
    <div class="button-row"><button type="submit" class="primary-button">Save Authorization</button>
    <button type="button" class="secondary-button">Cancel</button></div>
  </form>`;
  const form = dialog.querySelector("form");
  const fields = document.getElementById("authorization-fields").cloneNode(true);
  fields.removeAttribute("id");
  fields.querySelectorAll("[id]").forEach(node => node.id = "new-" + node.id);
  fields.querySelectorAll("output").forEach(node => node.setAttribute("for", "new-" + node.getAttribute("for")));
  fields.querySelectorAll("input,textarea").forEach(input => input.value = "");
  form.querySelector("[role=alert]").before(...fields.children);
  form.elements.authorizationStart.required = form.elements.authorizationEnd.required = true;
  for (const code of authorizationCodes) displayApprovedHours(code, form);
  form.oninput = event => {
    if (event.target.dataset.authorizationUnits) displayApprovedHours(event.target.dataset.authorizationUnits, form);
  };
  form.querySelector("[type=button]").onclick = () => dialog.close();
  form.onsubmit = async event => {
    event.preventDefault();
    if (form.inert || client.id !== currentClient()?.id) return;
    form.inert = true;
    dialog.oncancel = event => event.preventDefault();
    try {
      await saveAuthorizationAction(client, { ...Object.fromEntries(new FormData(form)),
        authorizationAction: "replace", authorizationRevision });
      dialog.close();
    } catch (error) {
      form.querySelector("[role=alert]").textContent = error.message;
      form.inert = false;
      dialog.oncancel = null;
    }
  };
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}

function renderAuthorizationHistory(client, currentUsage) {
  const history = document.getElementById("authorization-history");
  const status = document.getElementById("authorization-status");
  history.replaceChildren();
  const period = client?.profile?.authorization || {};
  const currentStatus = authorizationStatus(period, dateInputValue());
  status.textContent = currentStatus === "Expired" ? "Expired · No longer valid for service" : currentStatus;
  status.className = currentStatus === "Expired" ? "health-badge high" : "muted";
  const entries = [...(client?.profile?.authorizationHistory || [])];
  if (currentStatus === "Expired") entries.unshift({ status: currentStatus, authorization: period });
  if (!entries.length) history.textContent = "No previous authorization periods.";
  for (const entry of entries) {
    const auth = entry.authorization;
    const live = entry.snapshot ? null : currentUsage;
    const rows = entry.snapshot?.rows || live;
    const totals = rows?.[0]?.periodValid ? rows.map(row =>
      row.code + " " + row.usedUnits + "/" + (row.approvedUnits ?? "—")).join(" · ") : "Unavailable";
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = `${auth.number || "No number"} · ${auth.startDate || "?"} to ${auth.endDate || "?"} · ${entry.status} · `;
    const action = document.createElement("b");
    action.textContent = "View Details";
    const utilization = document.createElement("p");
    utilization.className = "muted";
    utilization.textContent = (entry.snapshot ? "Snapshot" : "Current") + " used/approved units · " + totals;
    summary.append(action, utilization);
    details.append(summary);
    details.ontoggle = () => {
      if (!details.open || details.children.length > 1) return;
      const recalculated = live || (currentUsage ? authorizationUtilization(client, loadedSessions(), auth) : null);
      const panel = document.createElement("section");
      panel.innerHTML = `<p>${escapeHtml(auth.funder || "")} ${escapeHtml(auth.notes || "")}</p>
        ${entry.snapshot ? `<h4>Archived Snapshot</h4>
          <p>Captured ${escapeHtml(formatDateTime(entry.snapshot.capturedAt))} by ${escapeHtml(entry.archivedByName || entry.archivedBy)}</p>
          <div class="summary-strip authorization-cards">${authorizationCards(entry.snapshot.rows, true)}</div>`
          : "<p>Expired by date. No archive snapshot has been taken.</p>"}
        <h4>Current Recalculation</h4>
        ${recalculated ? `<div class="summary-strip authorization-cards">${authorizationCards(recalculated, true)}</div>`
          : "<p>Complete service history is unavailable.</p>"}`;
      details.append(panel);
    };
    history.append(details);
  }
}

function renderAuthorizationUsage() {
  if (!authorizationUsage || !authorizationUsageNote) return;
  const client = currentClient();
  const ready = client && hasFullClientSessions(client.id) && !state.sessionsLoading && !state.sessionsLoadedHasMore;
  const usage = ready ? authorizationUsageByCode(client) : null;
  renderAuthorizationHistory(client, usage);
  if (!client) {
    authorizationUsage.innerHTML = "";
    authorizationUsageNote.textContent = "";
    return;
  }
  if (!ready) {
    authorizationUsage.innerHTML = "";
    authorizationUsageNote.textContent = state.sessionsLoadError || "Loading complete service history…";
    return;
  }
  authorizationUsage.innerHTML = authorizationCards(usage);
  authorizationUsageNote.textContent = "Utilization updates automatically from saved clinical services within the selected authorization period. Recorded hours use actual duration. Units round per encounter. Equivalent hours use 4 units per hour.";
}

function authorizationCards(usage, historical = false) {
  return usage.map(row => {
    const hours = value => formatUsageNumber(value) + " hours";
    const units = value => formatUsageNumber(value) + " units";
    const allowance = row.approvedUnits === null ? (historical ? "Units not recorded" : "Enter approved units")
      : units(row.approvedUnits) + " · " + hours(row.approvedHours) + " equivalent";
    const over = row.remainingUnits < 0;
    const balance = row.remainingUnits === null ? "Balance unavailable"
      : over ? units(-row.remainingUnits) + " (" + hours(-row.remainingHours) + ") over authorization"
      : units(row.remainingUnits) + " remaining · " + hours(row.remainingHours) + " equivalent";
    const percent = row.percentUsed === null ? "Unavailable" : row.percentUsed + "% of units";
    return `<div>
      <strong>${row.code}</strong>
      <span>Approved</span>
      <b>${allowance}</b>
      <span>Used · ${row.periodValid ? units(row.usedUnits) + " · " + hours(row.usedHours) + " recorded" : "Check authorization dates"}</span>
      <span class="${over ? "auth-warning" : row.percentUsed === null ? "" : row.percentUsed >= 80 ? "health-badge medium" : "health-badge low"}">${balance}</span>
      <span>Utilization · ${percent}</span>
    </div>`;
  }).join("");
}

function authorizationUsageByCode(client) {
  return authorizationUtilization(client, loadedSessions());
}

function roundUsage(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function formatUsageNumber(value) {
  return roundUsage(value).toFixed(Number.isInteger(roundUsage(value)) ? 0 : 2);
}

function renderUsers() {
  if (!userList) return;
  if (state.currentUser?.role !== "admin") {
    userList.innerHTML = '<p class="muted">Admin access is required.</p>';
    return;
  }
  if (!state.users.length) {
    userList.innerHTML = '<p class="muted">No users found.</p>';
    return;
  }
  userList.innerHTML = state.users.map((user) => `
    <div class="user-row" data-user-row="${escapeHtml(user.id)}">
      <label>
        Name
        <input type="text" value="${escapeHtml(user.name)}" data-user-field="name">
      </label>
      <label>
        Username
        <input type="text" value="${escapeHtml(user.username)}" disabled>
      </label>
      <label>
        Verification email
        <input type="email" value="${escapeHtml(user.email || "")}" data-user-field="email">
      </label>
      <label>
        Role
        <select data-user-field="role">
          ${["admin", "bcba", "rbt", "read-only"].map((role) => `
            <option value="${role}" ${user.role === role ? "selected" : ""}>${roleLabel(role)}</option>
          `).join("")}
        </select>
      </label>
      <label>
        Status
        <select data-user-field="active">
          <option value="true" ${user.active ? "selected" : ""}>Active</option>
          <option value="false" ${!user.active ? "selected" : ""}>Inactive</option>
        </select>
      </label>
      <div class="button-row">
        <button type="button" class="secondary-button" data-save-user>Save</button>
        <button type="button" class="delete-button" data-reset-password>Reset password</button>
      </div>
    </div>
  `).join("");
  userList.querySelectorAll("[data-user-row]").forEach((row) => syncUserRowRoleControls(row));
}

function syncAdminAgencyControls() {
  document.querySelectorAll("[data-master-admin-only]").forEach((section) => {
    section.classList.add("hidden");
  });
  syncUserRoleControls();
}

function syncUserRoleControls() {
  return;
}

function syncUserRowRoleControls(row) {
  const roleField = row.querySelector('[data-user-field="role"]');
  const masterField = row.querySelector('[data-user-field="isMasterAdmin"]');
  if (!roleField || !masterField) return;
  const isAdminRole = roleField.value === "admin";
  masterField.disabled = !isAdminRole;
  if (!isAdminRole) masterField.checked = false;
}

function renderClientDocuments() {
  const client = currentClient();
  const documents = client?.profile?.documents || [];
  clientDocumentForm.querySelectorAll("input, select, textarea, button").forEach((field) => {
    field.disabled = !client || !canEditClinical();
  });
  if (!client) {
    clientDocumentList.innerHTML = '<p class="muted">Select a client to upload documents.</p>';
    return;
  }
  if (!documents.length) {
    clientDocumentList.innerHTML = '<p class="muted">No documents uploaded yet.</p>';
    return;
  }
  clientDocumentList.innerHTML = documents.map((document) => `
    <div class="document-row">
      <div>
        <strong>${escapeHtml(document.fileName || "Document")}</strong>
        <span>${escapeHtml(documentTypeLabel(document.type))}${document.date ? ` - ${formatDate(document.date)}` : ""}</span>
        ${document.notes ? `<span>${escapeHtml(document.notes)}</span>` : ""}
      </div>
      <div class="button-row">
        <a class="secondary-link" href="${escapeHtml(document.url)}" target="_blank" rel="noopener">Open</a>
        ${canEditClinical() ? `<button type="button" class="delete-button" data-delete-document="${escapeHtml(document.id)}">Delete</button>` : ""}
      </div>
    </div>
  `).join("");
}

async function refreshClientAssignments() {
  const client = currentClient();
  if (!client || !["admin", "bcba", "rbt"].includes(state.currentUser?.role)) return;
  try {
    const payload = await getClientAssignments(client.id);
    if (currentClient()?.id !== client.id) return;
    state.clientAssignments = payload.assignments || [];
    state.clientAssignmentProviders = payload.providers || [];
    state.clientAssignmentsCanManage = Boolean(payload.canManage);
    state.clientAssignmentsLoadedFor = client.id;
    clientAssignmentMessage.textContent = "";
    renderClientAssignments();
    syncRbtSupervisionProviderOptions();
  } catch (error) {
    clientAssignmentMessage.textContent = error.message;
  }
}

function renderClientAssignments() {
  if (!clientAssignmentList || !clientAssignmentForm || !clientAssignmentProvider) return;
  const client = currentClient();
  const loaded = client && state.clientAssignmentsLoadedFor === client.id;
  clientAssignmentForm.classList.toggle("hidden", !state.clientAssignmentsCanManage || !client);
  const assignedIds = new Set(state.clientAssignments.map((assignment) => assignment.userId));
  const providers = state.clientAssignmentProviders.filter((provider) => (
    !assignedIds.has(provider.id)
    && (state.currentUser?.role === "admin" || provider.role === "rbt")
  ));
  clientAssignmentProvider.innerHTML = providers.length
    ? providers.map((provider) => `<option value="${escapeHtml(provider.id)}">${escapeHtml(provider.name)} (${roleLabel(provider.role)})</option>`).join("")
    : '<option value="">No eligible providers available</option>';
  clientAssignmentProvider.disabled = !providers.length;
  const submit = clientAssignmentForm.querySelector('button[type="submit"]');
  if (submit) submit.disabled = !providers.length;
  if (!client) {
    clientAssignmentList.innerHTML = '<p class="muted">Select a client to view the case team.</p>';
    return;
  }
  if (!loaded) {
    clientAssignmentList.innerHTML = '<p class="muted">Loading case team…</p>';
    return;
  }
  if (!state.clientAssignments.length) {
    clientAssignmentList.innerHTML = '<p class="muted">No providers assigned yet.</p>';
    return;
  }
  clientAssignmentList.innerHTML = state.clientAssignments.map((assignment) => {
    const provider = assignment.provider || {};
    const canRemove = state.clientAssignmentsCanManage
      && (state.currentUser?.role === "admin" || provider.role === "rbt");
    return `
      <div class="document-row">
        <div><strong>${escapeHtml(provider.name || "Provider")}</strong><span>${roleLabel(provider.role)}</span></div>
        ${canRemove ? `<button type="button" class="delete-button" data-remove-client-provider="${escapeHtml(provider.id)}">Remove</button>` : ""}
      </div>
    `;
  }).join("");
}

async function handleClientAssignmentSubmit(event) {
  event.preventDefault();
  const client = currentClient();
  const userId = clientAssignmentProvider?.value;
  if (!client || !userId) return;
  try {
    await assignClientProvider(client.id, userId);
    await refreshClientAssignments();
    clientAssignmentMessage.textContent = "Provider assigned.";
  } catch (error) {
    clientAssignmentMessage.textContent = error.message;
  }
}

async function handleClientAssignmentClick(event) {
  const button = event.target.closest("[data-remove-client-provider]");
  const client = currentClient();
  if (!button || !client) return;
  try {
    await removeClientProvider(client.id, button.dataset.removeClientProvider);
    await refreshClientAssignments();
    clientAssignmentMessage.textContent = "Provider removed.";
  } catch (error) {
    clientAssignmentMessage.textContent = error.message;
  }
}

async function refreshAuditLog(showMessage = true) {
  if (!["admin", "bcba"].includes(state.currentUser?.role)) return;
  try {
    const payload = await getAuditLog();
    state.auditLog = payload.auditLog || [];
    renderAuditFilters();
    renderAuditLog();
    if (showMessage) auditMessage.textContent = "Audit log refreshed.";
  } catch (error) {
    auditMessage.textContent = error.message;
  }
}

function renderAuditFilters() {
  if (!auditClientFilter) return;
  const clientValue = auditClientFilter.value;
  const userValue = auditUserFilter.value;
  const actionValue = auditActionFilter.value;
  auditClientFilter.innerHTML = '<option value="">All clients</option>' + state.clients.map((client) => (
    `<option value="${escapeHtml(client.id)}">${escapeHtml(client.name)}</option>`
  )).join("");
  auditUserFilter.innerHTML = '<option value="">All users</option>' + [...new Map(state.auditLog.map((entry) => [
    entry.userId,
    { id: entry.userId, name: entry.userName || entry.username || "Unknown user" }
  ])).values()].filter((user) => user.id).map((user) => (
    `<option value="${escapeHtml(user.id)}">${escapeHtml(user.name)}</option>`
  )).join("");
  auditActionFilter.innerHTML = '<option value="">All actions</option>' + [...new Set(state.auditLog.map((entry) => entry.action).filter(Boolean))]
    .sort()
    .map((action) => `<option value="${escapeHtml(action)}">${escapeHtml(actionLabel(action))}</option>`)
    .join("");
  auditClientFilter.value = clientValue;
  auditUserFilter.value = userValue;
  auditActionFilter.value = actionValue;
}

function renderAuditLog() {
  if (!auditLogTable) return;
  const entries = filteredAuditEntries();
  if (!entries.length) {
    auditLogTable.innerHTML = '<p class="muted">No audit entries match the current filters.</p>';
    return;
  }
  auditLogTable.innerHTML = `
    <div class="report-table-wrap">
      <table class="fade-plan-table audit-table">
        <thead>
          <tr>
            <th>Date/time</th>
            <th>User</th>
            <th>Role</th>
            <th>Action</th>
            <th>Client</th>
            <th>Details</th>
          </tr>
        </thead>
        <tbody>
          ${entries.map((entry) => `
            <tr>
              <td>${escapeHtml(formatDateTime(entry.timestamp))}</td>
              <td>${escapeHtml(entry.userName || "Unknown")}</td>
              <td>${escapeHtml(roleLabel(entry.role))}</td>
              <td>${escapeHtml(actionLabel(entry.action))}</td>
              <td>${escapeHtml(entry.clientName || "")}</td>
              <td>${escapeHtml(auditDetails(entry.details))}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function filteredAuditEntries() {
  const start = auditStartFilter.value;
  const end = auditEndFilter.value;
  return state.auditLog.filter((entry) => (
    (!auditClientFilter.value || entry.clientId === auditClientFilter.value)
    && (!auditUserFilter.value || entry.userId === auditUserFilter.value)
    && (!auditActionFilter.value || entry.action === auditActionFilter.value)
    && (!start || entry.timestamp.slice(0, 10) >= start)
    && (!end || entry.timestamp.slice(0, 10) <= end)
  ));
}

function filteredBillingSessions() {
  return billingRows()
    .filter((row) => (
      (!billingClientFilter?.value || row.clientId === billingClientFilter.value)
      && (!billingProviderFilter?.value || row.provider.toLowerCase().includes(billingProviderFilter.value.trim().toLowerCase()))
      && (!billingCodeFilter?.value || row.codeValue === billingCodeFilter.value)
      && (!billingStartFilter?.value || row.date >= billingStartFilter.value)
      && (!billingEndFilter?.value || row.date <= billingEndFilter.value)
      && ((billingReadyFilter?.value || "ready") === "all" || row.ready)
    ))
    .sort((a, b) => a.date.localeCompare(b.date) || a.clientName.localeCompare(b.clientName));
}

function billingRows() {
  return loadedSessions().map((session) => billingRow(session));
}

function billingRow(session) {
  const client = state.clients.find((item) => item.id === session.clientId);
  const minutes = sessionDurationMinutes(session.startTime, session.endTime);
  const units = billingUnits(minutes);
  const codeValue = session.serviceType === "parent-training" ? "97156" : (session.serviceType || "97153");
  const readyChecks = {
    finalized: Boolean(session.finalized),
    signature: Boolean(session.providerSignature),
    note: Boolean(String(session.soapNote || "").trim()),
    timing: Boolean(session.startTime && session.endTime),
    client: Boolean(client)
  };
  const ready = Object.values(readyChecks).every(Boolean);
  const statusLabel = !readyChecks.client
    ? "Missing client"
    : !readyChecks.timing
      ? "Missing time"
      : !readyChecks.note
        ? "Missing note"
        : !readyChecks.signature
          ? "Missing signature"
          : !readyChecks.finalized
            ? "Draft note"
            : "Ready";
  return {
    id: session.id,
    clientId: session.clientId,
    clientName: client?.name || "Unknown client",
    date: session.date,
    code: codeValue,
    codeValue,
    provider: session.therapist || "",
    credential: session.providerCredential || "",
    startTime: session.startTime || "",
    endTime: session.endTime || "",
    minutes,
    units,
    setting: session.setting || "",
    ready,
    statusLabel,
    authorizationNumber: client?.profile?.authorization?.number || ""
  };
}


function exportBillingCsv() {
  const rows = filteredBillingSessions();
  if (!rows.length) {
    if (billingMessage) billingMessage.textContent = "No billing sessions to export.";
    return;
  }
  const headers = ["client", "date_of_service", "code", "provider", "credential", "start_time", "end_time", "minutes", "units", "setting", "authorization_number", "status"];
  const csvRows = [headers, ...rows.map((row) => ([
    row.clientName,
    row.date,
    row.code,
    row.provider,
    row.credential,
    row.startTime,
    row.endTime,
    row.minutes,
    row.units,
    row.setting,
    row.authorizationNumber,
    row.ready ? "ready" : row.statusLabel.toLowerCase()
  ]))];
  downloadFile(`billing-export-${new Date().toISOString().slice(0, 10)}.csv`, csvRows.map(csvRow).join("\n"), "text/csv");
  if (billingMessage) billingMessage.textContent = `${rows.length} billing row${rows.length === 1 ? "" : "s"} exported.`;
}

function exportAuditLog(format) {
  const entries = filteredAuditEntries();
  if (format === "json") {
    downloadFile(`audit-log-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(entries, null, 2), "application/json");
    return;
  }
  const headers = ["timestamp", "userName", "role", "action", "clientName", "details"];
  const rows = [headers, ...entries.map((entry) => [
    entry.timestamp,
    entry.userName || "",
    entry.role || "",
    actionLabel(entry.action),
    entry.clientName || "",
    auditDetails(entry.details)
  ])];
  downloadFile(`audit-log-${new Date().toISOString().slice(0, 10)}.csv`, rows.map(csvRow).join("\n"), "text/csv");
}

function runDataHealthCheck() {
  if (state.sessionsLoading) {
    state.healthIssues = [];
    renderDataHealth();
    if (healthMessage) healthMessage.textContent = "Loading session data...";
    return;
  }
  state.healthVisibleLimit = 100;
  state.healthIssues = buildDataHealthIssues();
  renderDataHealth();
  if (healthMessage) {
    healthMessage.textContent = state.healthIssues.length
      ? `${state.healthIssues.length} item${state.healthIssues.length === 1 ? "" : "s"} need review.`
      : "No data health issues found.";
  }
}

function renderDataHealth() {
  if (!healthSummary || !healthReportTable) return;
  const issues = state.healthIssues || [];
  const counts = healthSeverityCounts(issues);
  const visibleLimit = Math.max(1, Number(state.healthVisibleLimit || 100));
  const visibleIssues = issues.slice(0, visibleLimit);
  healthSummary.innerHTML = `
    <div><strong>${counts.high}</strong><span>High priority</span></div>
    <div><strong>${counts.medium}</strong><span>Medium priority</span></div>
    <div><strong>${counts.low}</strong><span>Low priority</span></div>
    <div><strong>${issues.length}</strong><span>Total items</span></div>
  `;
  if (!issues.length) {
    healthReportTable.innerHTML = '<p class="muted">Run a health check to review data quality.</p>';
    return;
  }
  healthReportTable.innerHTML = `
    <p class="muted">Showing ${Math.min(visibleIssues.length, issues.length)} of ${issues.length} data health item${issues.length === 1 ? "" : "s"}.</p>
    <div class="report-table-wrap">
      <table class="fade-plan-table audit-table health-table">
        <thead>
          <tr>
            <th>Priority</th>
            <th>Client</th>
            <th>Area</th>
            <th>Issue</th>
            <th>Recommended next step</th>
          </tr>
        </thead>
        <tbody>
          ${visibleIssues.map((issue) => `
            <tr>
              <td><span class="health-badge ${escapeHtml(issue.severity)}">${escapeHtml(priorityLabel(issue.severity))}</span></td>
              <td>${escapeHtml(issue.clientName || "Practice")}</td>
              <td>${escapeHtml(issue.area)}</td>
              <td>${escapeHtml(issue.issue)}</td>
              <td>${escapeHtml(issue.recommendation)}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
    ${visibleIssues.length < issues.length ? '<button type="button" class="secondary-button" data-health-show-more>Show next 100 items</button>' : ""}
  `;
}

function handleDataHealthClick(event) {
  if (!event.target.closest("[data-health-show-more]")) return;
  state.healthVisibleLimit = Math.min((state.healthIssues || []).length, Number(state.healthVisibleLimit || 100) + 100);
  renderDataHealth();
}

function buildDataHealthIssues() {
  const issues = [];
  if (!state.clients.length) {
    issues.push(healthIssue("high", "", "Client management", "No clients are set up.", "Create a client before entering sessions."));
  }
  state.clients.forEach((client) => {
    const clientSessions = loadedSessions().filter((session) => session.clientId === client.id);
    checkClientProfileHealth(client, clientSessions, issues);
    checkTreatmentPlanHealth(client, clientSessions, issues);
    checkSessionHealth(client, clientSessions, issues);
  });
  return issues.sort((a, b) => severityRank(a.severity) - severityRank(b.severity) || a.clientName.localeCompare(b.clientName) || a.area.localeCompare(b.area));
}

function checkClientProfileHealth(client, sessions, issues) {
  const auth = client.profile?.authorization || {};
  if (auth.endDate) {
    const days = daysUntil(auth.endDate);
    if (days < 0) {
      issues.push(healthIssue("high", client.name, "Authorization", `Authorization expired on ${formatDate(auth.endDate)}.`, "Update authorization dates before continuing services."));
    } else if (days <= 30) {
      issues.push(healthIssue("medium", client.name, "Authorization", `Authorization expires in ${days} day${days === 1 ? "" : "s"}.`, "Start reauthorization planning."));
    }
  } else {
    issues.push(healthIssue("medium", client.name, "Authorization", "Authorization end date is missing.", "Add authorization effective dates in Client Management."));
  }
  if (!client.profile?.authorization?.number) {
    issues.push(healthIssue("low", client.name, "Authorization", "Authorization number is missing.", "Add the authorization number in Client Management."));
  }
  if (!sessions.length) {
    issues.push(healthIssue("medium", client.name, "Sessions", "No sessions are documented for this client.", "Enter a test or real session before reviewing graphs."));
  }
  (client.profile?.documents || []).forEach((document) => {
    if (!document.fileName || !document.url) {
      issues.push(healthIssue("medium", client.name, "Documents", `${documentTypeLabel(document.type)} is missing file metadata.`, "Re-upload or remove the document entry."));
    }
  });
}

function checkTreatmentPlanHealth(client, sessions, issues) {
  const programs = client.programs || [];
  const behaviors = client.behaviors || [];
  if (!programs.length) {
    issues.push(healthIssue("high", client.name, "Treatment plan", "No skill acquisition programs are configured.", "Add programs and targets in Treatment plan."));
  }
  programs.forEach((program) => {
    if (!(program.targets || []).length) {
      issues.push(healthIssue("medium", client.name, "Treatment plan", `${program.name} has no targets.`, "Add targets or remove the empty program."));
    }
    if (!program.objective) {
      issues.push(healthIssue("low", client.name, "Treatment plan", `${program.name} does not have an objective.`, "Add the BCBA-authored objective under Treatment plan."));
    }
    (program.targets || []).forEach((target) => {
      if (target.status === "active" && !hasTargetData(sessions, program.id, target.id)) {
        issues.push(healthIssue("low", client.name, "Skill data", `${program.name} - ${target.name} has no session data yet.`, "Collect baseline or intervention data when implemented."));
      }
    });
  });
  behaviors.filter((behavior) => behavior.status !== "paused").forEach((behavior) => {
    if (!hasBehaviorData(sessions, behavior.id)) {
      issues.push(healthIssue("low", client.name, "Behavior data", `${behavior.name} has no graph data yet.`, "Collect frequency data when the behavior is tracked."));
    }
  });
  if ((client.planChangeLog || []).length && !client.note97155) {
    issues.push(healthIssue("medium", client.name, "97155 note", "Treatment plan changes exist but no 97155 note is saved.", "Generate or document the 97155 note."));
  }
}

function checkSessionHealth(client, sessions, issues) {
  sessions.forEach((session) => {
    const label = `${formatDate(session.date)} ${session.serviceType || "97153"}`;
    if (!session.providerSignature) {
      issues.push(healthIssue("high", client.name, "Signature", `${label} is missing provider signature.`, "Open the session/note workflow and add the provider signature."));
    }
    if (!session.soapNote) {
      issues.push(healthIssue("high", client.name, "SOAP note", `${label} has no SOAP note.`, "Generate and review the SOAP note."));
    } else if (!session.finalized) {
      issues.push(healthIssue("medium", client.name, "SOAP note", `${label} SOAP note is still a draft.`, "Review and finalize the note when complete."));
    }
    if (session.date > dateInputValue()) {
      issues.push(healthIssue("medium", client.name, "Session date", `${label} is dated in the future.`, "Confirm the session date."));
    }
    if ((session.serviceType || "97153") === "97153" && !targetEntriesForSession(session).length) {
      issues.push(healthIssue("high", client.name, "Skill data", `${label} has no skill target data.`, "Add implemented targets or delete the incomplete entry."));
    }
    if (session.serviceType === "parent-training" && !(session.parentGoals || []).length) {
      issues.push(healthIssue("high", client.name, "Parent training", `${label} has no parent training goal data.`, "Add parent training goals and fidelity data."));
    }
  });
}

function targetEntriesForSession(session) {
  return dedupeTargetEntries((session.programs || []).flatMap((program) => (
    Array.isArray(program.targets)
      ? program.targets.map((target) => ({ ...target, programId: program.programId }))
      : [{ ...program, targetId: program.targetId || program.programId }]
  )).filter((target) => target.targetId));
}

function hasTargetData(sessions, programId, targetId) {
  return sessions.some((session) => targetEntriesForSession(session).some((target) => target.programId === programId && target.targetId === targetId));
}

function hasBehaviorData(sessions, behaviorId) {
  return sessions.some((session) => behaviorEntriesForSession(session).some((behavior) => behavior.behaviorId === behaviorId));
}

function healthIssue(severity, clientName, area, issue, recommendation) {
  return { severity, clientName, area, issue, recommendation };
}

function healthSeverityCounts(issues) {
  return issues.reduce((counts, issue) => {
    counts[issue.severity] = (counts[issue.severity] || 0) + 1;
    return counts;
  }, { high: 0, medium: 0, low: 0 });
}

function severityRank(severity) {
  return { high: 0, medium: 1, low: 2 }[severity] ?? 3;
}

function priorityLabel(severity) {
  return { high: "High", medium: "Medium", low: "Low" }[severity] || "Review";
}

function daysUntil(dateValue) {
  const today = new Date(new Date().toISOString().slice(0, 10));
  const target = new Date(`${dateValue}T00:00:00`);
  return Math.ceil((target - today) / 86400000);
}

function exportHealthReport(format) {
  const issues = state.healthIssues.length ? state.healthIssues : buildDataHealthIssues();
  if (format === "json") {
    downloadFile(`data-health-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(issues, null, 2), "application/json");
    return;
  }
  const headers = ["severity", "client", "area", "issue", "recommendation"];
  const rows = [headers, ...issues.map((issue) => [
    priorityLabel(issue.severity),
    issue.clientName || "Practice",
    issue.area,
    issue.issue,
    issue.recommendation
  ])];
  downloadFile(`data-health-${new Date().toISOString().slice(0, 10)}.csv`, rows.map(csvRow).join("\n"), "text/csv");
}

function csvRow(values) {
  return values.map((value) => `"${String(value || "").replace(/"/g, '""')}"`).join(",");
}

function auditDetails(details = {}) {
  if (!details || !Object.keys(details).length) return "";
  return Object.entries(details).map(([key, value]) => `${key}: ${auditValue(value)}`).join("; ");
}

function auditValue(value) {
  if (Array.isArray(value)) return value.length ? value.join(", ") : "none";
  if (value && typeof value === "object") {
    return Object.entries(value)
      .map(([key, nested]) => `${key}=${auditValue(nested)}`)
      .join(", ");
  }
  return String(value ?? "");
}

function actionLabel(action) {
  return String(action || "").split("-").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ");
}

function formatDateTime(value) {
  if (!value) return "";
  return new Date(value).toLocaleString();
}

function documentTypeLabel(type) {
  return {
    "authorization": "Authorization",
    "standardized-assessment": "Standardized assessment",
    "fba-assessment": "FBA / assessment grid",
    "behavior-support-plan": "Behavior support plan",
    "funder-report": "Funder report attachment",
    "other": "Other"
  }[type] || "Document";
}

function reportAssessmentFieldConfig(fieldName) {
  return {
    assessmentGrid: {
      documentType: "fba-assessment",
      label: "Assessment grid",
      mount: assessmentGridDraftFiles
    },
    standardizedAssessmentGrid: {
      documentType: "standardized-assessment",
      label: "Standardized assessment grid",
      mount: standardizedAssessmentGridDraftFiles
    }
  }[fieldName] || null;
}

function reportAssessmentDocumentRefsFromClient(fieldName, client = currentClient()) {
  const config = reportAssessmentFieldConfig(fieldName);
  if (!config || !client?.profile?.documents?.length) return [];
  return client.profile.documents
    .filter((document) => document.type === config.documentType)
    .map((document) => reportAssessmentDocumentRef(document, client.id))
    .filter(Boolean);
}

function reportAssessmentDocumentRef(document, clientId = currentClient()?.id || "") {
  if (!document?.id) return null;
  return {
    fileId: document.id,
    originalFileName: document.fileName || "",
    uploadedAt: document.uploadedAt || document.createdAt || "",
    fileSize: Number(document.fileSize || 0),
    contentType: document.contentType || document.mimeType || "",
    storagePath: document.relativePath || document.s3Key || "",
    objectKey: document.s3Key || "",
    clientId,
    documentType: document.type || ""
  };
}

function reportAssessmentRefs(fieldName) {
  const savedRefs = sanitizeAssessmentDocumentRefs(state.reportAssessmentDocuments)[fieldName] || [];
  return savedRefs;
}

function setReportAssessmentRefs(fieldName, refs) {
  state.reportAssessmentDocuments = {
    ...sanitizeAssessmentDocumentRefs(state.reportAssessmentDocuments),
    [fieldName]: sanitizeAssessmentDocumentRefs({ [fieldName]: refs })[fieldName] || []
  };
}

function currentClientDocumentById(fileId) {
  return (currentClient()?.profile?.documents || []).find((document) => document.id === fileId) || null;
}

function renderReportAssessmentDraftFiles() {
  ["assessmentGrid", "standardizedAssessmentGrid"].forEach((fieldName) => {
    const config = reportAssessmentFieldConfig(fieldName);
    if (!config?.mount) return;
    const refs = reportAssessmentRefs(fieldName);
    if (!refs.length) {
      config.mount.innerHTML = `<p class="muted">No ${escapeHtml(config.label.toLowerCase())} attached to this draft.</p>`;
      return;
    }
    config.mount.innerHTML = `
      <div class="report-upload-draft-list">
        ${refs.map((ref) => {
          const document = currentClientDocumentById(ref.fileId);
          const fileName = escapeHtml(ref.originalFileName || "Uploaded file");
          const uploadedAt = ref.uploadedAt ? formatDateTime(ref.uploadedAt) : "Upload time unavailable";
          const fileSize = ref.fileSize ? `${Math.max(1, Math.round(ref.fileSize / 1024))} KB` : "Size unavailable";
          if (!document) {
            return `
              <div class="report-upload-draft-item report-upload-draft-item-missing">
                <div>
                  <strong>${fileName}</strong>
                  <span>Stored file reference is missing from client documents.</span>
                </div>
                <button type="button" class="delete-button" data-remove-report-attachment="${escapeHtml(fieldName)}" data-file-id="${escapeHtml(ref.fileId)}">Remove</button>
              </div>
            `;
          }
          return `
            <div class="report-upload-draft-item">
              <div>
                <strong>${fileName}</strong>
                <span>${escapeHtml(uploadedAt)} - ${escapeHtml(fileSize)}</span>
              </div>
              <div class="report-upload-draft-actions">
                <a class="secondary-button" href="${escapeHtml(document.url)}" target="_blank" rel="noopener">View / download</a>
                <button type="button" class="delete-button" data-remove-report-attachment="${escapeHtml(fieldName)}" data-file-id="${escapeHtml(ref.fileId)}">Remove</button>
              </div>
            </div>
          `;
        }).join("")}
      </div>
    `;
  });
}

function storedPhaseLinesForGraph(graphKey) {
  return graphPhaseLineStoreForClient()[graphKey] || [];
}

function selectTreatmentPhaseRecord(lines = []) {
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

function graphPhaseLineStoreForClient(client = currentClient(), legacy = client?.profile?.funderReport?.customPhaseLines) {
  const pending = state.graphPhaseSaves.get(client?.id);
  if (pending) return pending.store;
  if (!client) return {};
  const profileLines = client.profile?.graphPhaseLines;
  const cached = state.graphPhaseCache.get(client);
  if (cached && cached.profileLines === profileLines && cached.legacy === legacy) return cached.store;
  const store = sanitizeCustomPhaseLines(graphPhaseStoreSource(client.profile, legacy));
  state.graphPhaseCache.set(client, { profileLines, legacy, store });
  return store;
}

function syncGraphPhaseLineState(client = currentClient()) {
  if (client?.id !== currentClient()?.id) return;
  state.reportCustomPhaseLines = graphPhaseLineStoreForClient(client);
}

function customPhaseLinesForGraph(graphKey) {
  return storedPhaseLinesForGraph(graphKey).filter((line) => line.phaseType === "environmental" && !line.deleted);
}

function treatmentPhaseRecordForGraph(graphKey) {
  return selectTreatmentPhaseRecord(storedPhaseLinesForGraph(graphKey));
}

function setPhaseLinesForGraph(graphKey, lines) {
  const client = currentClient();
  if (!client) return;
  const currentStore = { ...graphPhaseLineStoreForClient(client) };
  const graphLines = sanitizeCustomPhaseLines({ [graphKey]: lines })[graphKey] || [];
  if (graphLines.length) {
    currentStore[graphKey] = graphLines;
  } else {
    const removed = currentStore[graphKey] || [];
    delete currentStore[graphKey];
    // An explicitly cleared final graph must keep the legacy report fallback suppressed.
    if (removed.length && !Object.keys(currentStore).length && Object.keys(sanitizeCustomPhaseLines(client.profile?.funderReport?.customPhaseLines)).length) {
      currentStore[graphKey] = removed.map(line => ({ ...line, deleted: true }));
    }
  }
  const previous = state.graphPhaseSaves.get(client.id);
  state.graphPhaseSaves.set(client.id, { graphKey, store: currentStore, save: previous?.save });
  state.reportCustomPhaseLines = currentStore;
}

function setCustomPhaseLinesForGraph(graphKey, lines) {
  const retained = storedPhaseLinesForGraph(graphKey).filter((line) => line.phaseType !== "environmental" || line.deleted);
  setPhaseLinesForGraph(graphKey, [
    ...retained,
    ...lines
  ]);
}

function setTreatmentPhaseOverrideForGraph(graphKey, line) {
  const nonTreatmentLines = storedPhaseLinesForGraph(graphKey).filter((item) => item.phaseType !== "treatment");
  setPhaseLinesForGraph(graphKey, [
    ...nonTreatmentLines,
    ...(line ? [line] : [])
  ]);
}

function graphPhaseLineMeta(graphKey) {
  const [graphType, scopedId = ""] = String(graphKey || "").split(":");
  return {
    graphId: graphKey,
    graphType,
    targetId: graphType === "skill" ? scopedId : "",
    behaviorId: graphType === "behavior" && scopedId !== "overview" ? scopedId : "",
    caregiverTargetId: graphType === "parent" ? scopedId : ""
  };
}

function buildTreatmentPhaseLineRecord(graphKey, values = {}) {
  const now = new Date().toISOString();
  const existing = treatmentPhaseRecordForGraph(graphKey);
  return sanitizeCustomPhaseLines({
    [graphKey]: [{
      id: existing?.id || values.id || `${graphKey}:treatment`,
      ...graphPhaseLineMeta(graphKey),
      date: values.date || existing?.date || "",
      label: values.label || existing?.label || "Treatment",
      lineStyle: values.lineStyle === "dashed" ? "dashed" : "solid",
      note: values.note ?? existing?.note ?? "",
      phaseType: "treatment",
      source: values.source || existing?.source || "user",
      editable: true,
      hidden: values.hidden ?? existing?.hidden ?? false,
      deleted: values.deleted ?? existing?.deleted ?? false,
      createdAt: existing?.createdAt || values.createdAt || now,
      updatedAt: now
    }]
  })[graphKey]?.[0] || null;
}

async function persistGraphPhaseLinesForCurrentClient() {
  const client = currentClient();
  const saves = state.graphPhaseSaves;
  const pending = saves.get(client?.id);
  if (!pending) return null;
  const write = async () => {
    if (saves !== state.graphPhaseSaves) throw new Error("The signed-in session changed.");
    const updated = await updateClientGraphPhaseLines(client.id, pending.store, pending.graphKey, pending.activity);
    if (saves === state.graphPhaseSaves) replaceClient(updated);
    return updated;
  };
  // Every queued payload includes preceding edits. A failed write invalidates its dependents.
  pending.save = pending.save ? pending.save.then(write) : write();
  try {
    return await pending.save;
  } finally {
    if (saves.get(client.id) === pending) {
      saves.delete(client.id);
      if (saves === state.graphPhaseSaves && client.id === currentClient()?.id) syncGraphPhaseLineState();
    }
  }
}

function graphSeriesDateRange(series = []) {
  const dates = [...new Set((series || []).flatMap((item) => (item.points || []).map((point) => point.x)).filter(Boolean))].sort();
  return {
    startDate: dates[0] || "",
    endDate: dates[dates.length - 1] || ""
  };
}

function graphPhaseMarkers(graphKey, automaticMarkers = []) {
  return [
    ...(automaticMarkers || []),
    ...customPhaseLinesForGraph(graphKey)
  ];
}

function graphPhaseConfig(graphKey, series = [], automaticMarkers = []) {
  return {
    treatmentPhaseLine: graphTreatmentPhaseLine(graphKey, series),
    phaseMarkers: graphPhaseMarkers(graphKey, automaticMarkers)
  };
}

function graphTreatmentPhaseLine(graphKey, series = []) {
  const override = treatmentPhaseRecordForGraph(graphKey);
  if (graphKey.startsWith("behavior:") && ["auto", "autoTreatment"].includes(override?.source)) return null;
  if (override?.deleted) {
    return {
      id: override.id,
      date: override.date || "",
      label: override.label || "Treatment",
      lineStyle: override.lineStyle === "dashed" ? "dashed" : "solid",
      note: override.note || "",
      hidden: true,
      deleted: true,
      sourceType: "userTreatmentOverride",
      phaseType: "baselineToTreatment"
    };
  }
  if (override?.hidden) {
    return {
      id: override.id,
      date: override.date || "",
      label: override.label || "Treatment",
      lineStyle: override.lineStyle === "dashed" ? "dashed" : "solid",
      note: override.note || "",
      hidden: true,
      sourceType: override.source === "auto" ? "autoTreatment" : "userTreatmentOverride",
      phaseType: "baselineToTreatment"
    };
  }
  if (override?.date) {
    return {
      ...(graphKey.startsWith("behavior:") && (override.historicalDecision || override.effectiveAt) ? override : {}),
      id: override.id,
      date: override.date,
      label: override.label || "Treatment",
      lineStyle: override.lineStyle === "dashed" ? "dashed" : "solid",
      note: override.note || "",
      hidden: false,
      sourceType: override.source === "auto" ? "autoTreatment" : "userTreatmentOverride",
      phaseType: "baselineToTreatment"
    };
  }
  return null;
}

function renderCustomPhaseLineManager(graphKey, series, options = {}) {
  // Reports retain graph annotations but omit the editing/detail surface.
  if (options.readOnly) return "";
  const behaviorGraph = graphKey.startsWith("behavior:");
  const events = behaviorGraph && graphKey !== "behavior:overview";
  const editable = !behaviorGraph || canEditClinical();
  // An event need not coincide with a visit or fall inside the current viewport.
  const range = events ? { startDate: "", endDate: "" } : graphSeriesDateRange(series);
  const markers = options.phaseConfig ? options.phaseConfig.phaseMarkers : customPhaseLinesForGraph(graphKey);
  const lines = behaviorGraph ? markers.filter(line => !clinicalPhaseOf(line) && !line.historicalDecision && !line.effectiveAt) : markers;
  const treatmentLine = options.phaseConfig ? options.phaseConfig.treatmentPhaseLine : graphTreatmentPhaseLine(graphKey, series);
  const treatmentRecord = options.phaseConfig ? treatmentLine : treatmentPhaseRecordForGraph(graphKey);
  const managedProgramPhase = lines.some(line => line.effectiveAt || line.historicalDecision);
  const editingId = options.editingId || "";
  const editingLine = editingId ? lines.find((line) => line.id === editingId) : null;
  const editingTreatment = !behaviorGraph && options.editingTreatment === true;
  const submitLabel = events ? (editingLine ? "Save Event Marker" : "Add Event Marker")
    : editingLine ? "Save phase line" : "Add phase line";
  const actionLabel = events ? "Event markers" : "Environmental phase lines";
  if (options.readOnly && !lines.length && !treatmentLine) return "";
  const listMarkup = lines.length
    ? `
      <div class="graph-phase-line-list">
        ${lines.map((line) => `
          <div class="graph-phase-line-item">
            <div>
              ${line.label ? `<strong>${escapeHtml(line.label)}</strong>` : ""}
              <span>${escapeHtml(formatGraphDate(line.date))} - ${escapeHtml(line.lineStyle)}</span>
              ${line.note ? `<p class="graph-phase-line-note">${escapeHtml(line.note)}</p>` : ""}
            </div>
            ${!editable || line.editable === false ? "" : `
              <div class="graph-phase-line-actions">
                <button type="button" class="secondary-button" data-edit-phase-line="${escapeHtml(graphKey)}" data-phase-line-id="${escapeHtml(line.id)}">Edit</button>
                <button type="button" class="delete-button" data-delete-phase-line="${escapeHtml(graphKey)}" data-phase-line-id="${escapeHtml(line.id)}">Delete</button>
              </div>
            `}
          </div>
        `).join("")}
      </div>
    `
    : events ? '<p class="muted">No event markers saved for this behavior.</p>'
    : '<p class="muted">No custom environmental phase lines saved for this graph.</p>';

  const treatmentSummary = behaviorGraph
    ? `<p class="muted">Manage clinical phases for each behavior in Treatment Plan.</p>
        ${behaviorPhaseRecords({ phaseMarkers: markers, treatmentPhaseLine: treatmentLine })
          .sort((a,b) => a.date.localeCompare(b.date)).map(line =>
            `<p><strong>${escapeHtml(line.label || "Treatment")}</strong> · ${escapeHtml(formatGraphDate(line.date))}
            ${line.baselineBefore ? " · Earlier unclassified observations count as Baseline" : ""}
            ${line.note ? ` · ${escapeHtml(line.note)}` : ""}</p>`).join("")}`
    : treatmentRecord?.deleted
    ? `
        <div class="graph-phase-line-item graph-phase-line-item-treatment">
          <div>
            <strong>${escapeHtml(treatmentRecord.label || "Treatment")}</strong>
            <span>${graphKey.startsWith("behavior:") ? "Treatment boundary deleted." : "Deleted - observations have no configured phase."}</span>
            ${treatmentRecord.note ? `<p class="graph-phase-line-note">${escapeHtml(treatmentRecord.note)}</p>` : ""}
          </div>
          ${options.readOnly ? "" : `
            <div class="graph-phase-line-actions">
              <button type="button" class="secondary-button" data-reset-treatment-phase-line="${escapeHtml(graphKey)}">Clear treatment configuration</button>
            </div>
          `}
        </div>
      `
    : managedProgramPhase
      ? `<p class="muted">${graphKey.startsWith("parent:") ? "Goal phases are managed in Parent Training." : "Program phases are managed in Treatment Planning."} Saved clinical transitions are retained.</p>`
    : !treatmentLine
      ? `<p class="muted">No explicit treatment phase line. Phase-dependent analysis requires an explicit clinical phase.</p>
          ${options.readOnly ? "" : `<button type="button" class="secondary-button" data-edit-treatment-phase-line="${escapeHtml(graphKey)}">Add treatment phase line</button>`}`
    : treatmentLine.hidden
      ? `
        <div class="graph-phase-line-item graph-phase-line-item-treatment">
          <div>
            <strong>${escapeHtml(treatmentLine.label || "Treatment")}</strong>
            <span>${graphKey.startsWith("behavior:") ? "Treatment boundary hidden." : "Hidden - observations have no configured phase."}</span>
            ${treatmentLine.note ? `<p class="graph-phase-line-note">${escapeHtml(treatmentLine.note)}</p>` : ""}
          </div>
          ${options.readOnly ? "" : `
            <div class="graph-phase-line-actions">
              <button type="button" class="secondary-button" data-edit-treatment-phase-line="${escapeHtml(graphKey)}">Edit</button>
              <button type="button" class="delete-button" data-delete-treatment-phase-line="${escapeHtml(graphKey)}">Delete</button>
              <button type="button" class="secondary-button" data-reset-treatment-phase-line="${escapeHtml(graphKey)}">Clear treatment configuration</button>
            </div>
          `}
        </div>
      `
      : `
        <div class="graph-phase-line-item graph-phase-line-item-treatment">
          <div>
            <strong>${escapeHtml(treatmentLine.label || "Treatment")}</strong>
            <span>${escapeHtml(formatGraphDate(treatmentLine.date))} - ${escapeHtml(treatmentLine.lineStyle)}</span>
            ${treatmentLine.note ? `<p class="graph-phase-line-note">${escapeHtml(treatmentLine.note)}</p>` : ""}
          </div>
          ${options.readOnly ? "" : `
            <div class="graph-phase-line-actions">
              <button type="button" class="secondary-button" data-edit-treatment-phase-line="${escapeHtml(graphKey)}">Edit</button>
              <button type="button" class="delete-button" data-hide-treatment-phase-line="${escapeHtml(graphKey)}">Hide</button>
              <button type="button" class="delete-button" data-delete-treatment-phase-line="${escapeHtml(graphKey)}">Delete</button>
              <button type="button" class="secondary-button" data-reset-treatment-phase-line="${escapeHtml(graphKey)}">Clear treatment configuration</button>
            </div>
          `}
        </div>
      `;

  const treatmentEditableLine = treatmentLine || treatmentRecord || { date: "", label: "Treatment", lineStyle: "solid" };
  const treatmentFormMarkup = !options.readOnly && editingTreatment && treatmentEditableLine
    ? `
      <form class="graph-phase-line-form" data-phase-line-form="${escapeHtml(graphKey)}" data-phase-line-kind="treatment" data-start-date="${escapeHtml(range.startDate)}" data-end-date="${escapeHtml(range.endDate)}">
        <input type="hidden" name="phaseLineId" value="${escapeHtml(treatmentEditableLine.id || `${graphKey}:treatment`)}">
        <label>
          Treatment start date
          <input type="date" name="phaseLineDate" value="${escapeHtml(treatmentEditableLine.date || "")}" required>
        </label>
        <label>
          Label
          <input type="text" name="phaseLineLabel" value="${escapeHtml(treatmentEditableLine.label || "Treatment")}" maxlength="80" required>
        </label>
        <label>
          Line style
          <select name="phaseLineStyle">
            <option value="solid" ${treatmentEditableLine.lineStyle !== "dashed" ? "selected" : ""}>Solid</option>
            <option value="dashed" ${treatmentEditableLine.lineStyle === "dashed" ? "selected" : ""}>Dashed</option>
          </select>
        </label>
        <label>
          Note
          <textarea name="phaseLineNote" rows="2" placeholder="Optional clinical note">${escapeHtml(treatmentEditableLine.note || "")}</textarea>
        </label>
        <div class="graph-phase-line-form-actions">
          <button type="submit" class="primary-button">Save treatment phase line</button>
          <button type="button" class="secondary-button" data-cancel-treatment-phase-line="${escapeHtml(graphKey)}">Cancel</button>
        </div>
      </form>
    `
    : "";

  if (!editable) {
    return `
      <section class="graph-phase-line-panel graph-phase-line-panel-readonly" aria-label="${escapeHtml(actionLabel)}">
        <div class="graph-analysis-toolbar">
          <strong>Clinical phases</strong>
        </div>
        ${treatmentSummary}
        <div class="graph-analysis-toolbar">
          <strong>${escapeHtml(actionLabel)}</strong>
        </div>
        ${listMarkup}
      </section>
    `;
  }

  return `
    <section class="graph-phase-line-panel" data-phase-line-panel="${escapeHtml(graphKey)}">
      <div class="graph-analysis-toolbar">
        <strong>${behaviorGraph ? "Clinical phases" : "Treatment phase line"}</strong>
      </div>
      ${treatmentSummary}
      ${treatmentFormMarkup}
      <div class="graph-analysis-toolbar">
        <strong>${escapeHtml(actionLabel)}</strong>
      </div>
      ${listMarkup}
      <form class="graph-phase-line-form" data-phase-line-form="${escapeHtml(graphKey)}" data-phase-line-kind="environmental" data-start-date="${escapeHtml(range.startDate)}" data-end-date="${escapeHtml(range.endDate)}">
        <input type="hidden" name="phaseLineId" value="${escapeHtml(editingLine?.id || "")}">
        <label>
          Date
          <input type="date" name="phaseLineDate" value="${escapeHtml(editingLine?.date || "")}" ${range.startDate ? `min="${escapeHtml(range.startDate)}"` : ""} ${range.endDate ? `max="${escapeHtml(range.endDate)}"` : ""} required>
        </label>
        <label>
          ${events ? "Event label" : "Label (optional)"}
          <input type="text" name="phaseLineLabel" value="${escapeHtml(editingLine?.label || "")}" ${events ? 'required maxlength="80"' : ""} placeholder="Medication change, new RBT">
        </label>
        <label>
          Line style
          <select name="phaseLineStyle">
            <option value="dashed" ${editingLine?.lineStyle !== "solid" ? "selected" : ""}>Dashed</option>
            <option value="solid" ${editingLine?.lineStyle === "solid" ? "selected" : ""}>Solid</option>
          </select>
        </label>
        <label>
          ${events ? "Clinical note (optional)" : "Note"}
          ${events ? `<textarea name="phaseLineNote" rows="2" placeholder="Optional clinical note">${escapeHtml(editingLine?.note || "")}</textarea>`
            : `<input type="text" name="phaseLineNote" value="${escapeHtml(editingLine?.note || "")}" placeholder="Optional environmental note">`}
        </label>
        ${events ? `<label><input type="checkbox" name="link97155"> Document this annotation edit in the 97155 session for ${escapeHtml(currentPlanChangeDate())}</label>` : ""}
        <div class="graph-phase-line-form-actions">
          <button type="submit" class="secondary-button">${escapeHtml(submitLabel)}</button>
          ${editingLine ? `<button type="button" class="secondary-button" data-cancel-phase-line="${escapeHtml(graphKey)}">Cancel</button>` : ""}
        </div>
      </form>
    </section>
  `;
}

function handleReportDraftInput() {
  markReportDraftDirty();
}

async function handleReportFormChange(event) {
  const checkbox = event.target.closest?.("[data-report-graph-choice]");
  if (checkbox) {
    if (!canEditClinical()) return;
    const key = checkbox.dataset.reportGraphChoice;
    const [start, end] = JSON.parse(key);
    if (start !== reportForm.elements.startDate.value || end !== reportForm.elements.endDate.value) return;
    if (checkbox.checked) state.reportExcludedGraphs.delete(key);
    else state.reportExcludedGraphs.add(key);
    markReportDraftDirty();
    const kind = checkbox.closest("[data-graph-choices]").dataset.graphChoices;
    const sessions = filteredReportSessions().slice().reverse();
    for (const spec of reportChartSpecs()) {
      if (spec.kind !== kind) continue;
      const container = reportPreview.querySelector(spec.selector);
      if (!container) continue;
      container.dataset.reportChartRendered = "false";
      renderReportChartSection(container, sessions, spec.kind, reportClinicalContext());
    }
    reportForm.querySelector(`[data-report-graph-choice="${CSS.escape(key)}"]`)?.focus();
    return;
  }
  const fileField = event?.target?.name;
  if (fileField === "assessmentGrid" || fileField === "standardizedAssessmentGrid") {
    await handleReportAssessmentUpload(event.target);
  }
  if (event?.target?.name === "startDate" || event?.target?.name === "endDate") {
    await ensureReportSessionsLoaded(state.activeClientId, { force: true });
  }
  markReportDraftDirty();
  renderReportSummary();
  if (currentView() === "report") renderFunderReportPreview();
}

function handleReportFormClick(event) {
  const remove = event.target.closest("[data-remove-report-attachment]");
  if (!remove) return;
  handleReportAttachmentRemove(remove.dataset.removeReportAttachment, remove.dataset.fileId);
}

async function handleReportAssessmentUpload(input) {
  const client = currentClient();
  const fieldName = input?.name;
  const config = reportAssessmentFieldConfig(fieldName);
  const file = input?.files?.[0];
  if (!client || !config || !file) return;

  const duplicate = reportAssessmentRefs(fieldName).some((ref) => (
    ref.originalFileName === file.name
    && Number(ref.fileSize || 0) === Number(file.size || 0)
    && (ref.contentType || "") === (file.type || "application/octet-stream")
  ));
  if (duplicate) {
    input.value = "";
    funderExportStatus.textContent = `${config.label} is already attached to this draft.`;
    return;
  }

  try {
    funderExportStatus.textContent = `Uploading ${config.label.toLowerCase()}...`;
    const dataUrl = await readFileAsDataUrl(file);
    const documentDate = fieldName === "standardizedAssessmentGrid"
      ? reportForm.elements.standardizedAssessmentDate?.value || ""
      : reportForm.elements.assessmentDate?.value || "";
    const document = await uploadClientDocument(client.id, {
      documentType: config.documentType,
      documentDate,
      notes: `Attached from funder report draft (${config.label})`,
      fileName: file.name,
      mimeType: file.type || "application/octet-stream",
      fileSize: file.size || 0,
      dataUrl
    });
    currentClient().profile = currentClient().profile || {};
    currentClient().profile.documents = currentClient().profile.documents || [];
    currentClient().profile.documents = [
      document,
      ...currentClient().profile.documents.filter((item) => item.id !== document.id)
    ];
    const nextRefs = [...reportAssessmentRefs(fieldName), reportAssessmentDocumentRef(document, client.id)].filter(Boolean);
    setReportAssessmentRefs(fieldName, nextRefs);
    renderReportAssessmentDraftFiles();
    input.value = "";
    markReportDraftDirty();
    funderExportStatus.textContent = document.storageWarning
      ? `${config.label} uploaded and attached to this draft. ${document.storageWarning}`
      : `${config.label} uploaded and attached to this draft.`;
  } catch (error) {
    funderExportStatus.textContent = `${config.label} upload failed: ${error.message}`;
  }
}

async function handleReportAttachmentRemove(fieldName, fileId) {
  if (!canEditClinical() || state.reportAttachmentRemovalPending) return;
  const config = reportAssessmentFieldConfig(fieldName);
  const ref = reportAssessmentRefs(fieldName).find((item) => item.fileId === fileId);
  if (!config || !ref) return;
  if (!window.confirm(`Remove ${ref.originalFileName || config.label} from this draft? The stored file will remain available in client documents.`)) return;
  const previousRefs = reportAssessmentRefs(fieldName);
  state.reportAttachmentRemovalPending = true;
  try {
    setReportAssessmentRefs(fieldName, previousRefs.filter((item) => item.fileId !== fileId));
    markReportDraftDirty();
    const saved = await handleSaveFunderReportDraft();
    if (!saved) {
      setReportAssessmentRefs(fieldName, previousRefs);
      return;
    }
    funderExportStatus.textContent = `${config.label} removed from the saved draft. The stored file is unchanged.`;
  } finally {
    state.reportAttachmentRemovalPending = false;
    renderReportAssessmentDraftFiles();
    if (currentView() === "report") renderFunderReportPreview();
  }
}

function reportGraphPreferenceKeys(context = null) {
  const client = currentClient();
  return [
    ...(context?.programs || clientPrograms()).map((program) => graphTrendKey("skill", program.id)),
    ...(context?.behaviors || clientBehaviors()).map((behavior) => graphTrendKey("behavior", behavior.id)),
    graphTrendKey("behavior", "overview"),
    ...(client ? (context?.caregiverGoals || currentParentTrainingGoals()).map((goal) => graphTrendKey("parent", parentTrainingGoalKey(goal))) : [])
  ];
}

function currentReportIncludedContent(context = null) {
  const programs = context ? context.programs : clientPrograms();
  const behaviors = context ? context.behaviors : clientBehaviors();
  const caregiverGoals = context ? context.caregiverGoals : currentParentTrainingGoals();
  return {
    programIds: programs.map((program) => program.id),
    targetIds: programs.flatMap((program) => (program.targets || []).map((target) => target.id)).filter(Boolean),
    behaviorIds: behaviors.map((behavior) => behavior.id).filter(Boolean),
    parentTrainingGoalIds: caregiverGoals.map((goal) => parentTrainingGoalKey(goal)).filter(Boolean)
  };
}

function reportClinicalContext() {
  const snapshot = currentClient()?.profile?.funderReport?.clinicalSnapshot;
  return snapshot?.version === 1 && snapshot.clientId === currentClient()?.id ? snapshot : null;
}

function reportContextDisclosure() {
  if (currentClient()?.profile?.funderReport?.metadata?.draftStatus === "finalized") {
    return "Saved narrative from a finalized report. Counts and graphs here use current session records. Consult the issued copy for the original totals.";
  }
  return reportSnapshotDisclosure(reportClinicalContext(), hasMeaningfulFunderReportDraft(currentClient()?.profile?.funderReport || {}));
}

function reportPlanPrograms() {
  const programs = clientPrograms();
  if (programs.every(program => program.domain)) return programs;
  // Mirror groupedProgramsByDomain without changing the underlying plan.
  const fallback = clientDomains()[0];
  return programs.map(program => program.domain ? program : { ...program, domain: fallback });
}

function captureReportClinicalSnapshot() {
  const client = currentClient();
  const programs = reportPlanPrograms();
  const keys = new Set(reportGraphPreferenceKeys());
  currentParentTrainingGoals().forEach(({ goalName }) => keys.add(graphTrendKey("parent", parentTrainingGoalKey({ goalName }))));
  buildParentTrainingChartModels(filteredReportSessions()).forEach(chart => keys.add(graphTrendKey("parent", chart.goalKey)));
  const phases = Object.fromEntries([...keys].map(key => {
    const program = programs.find(item => key === graphTrendKey("skill", item.id));
    return [key, graphPhaseConfig(key, [], program ? masteryMarkersForProgram(program.id) : [])];
  }));
  return sanitizeClinicalSnapshot({
    version: 1, capturedAt: new Date().toISOString(), capturedBy: state.currentUser?.id,
    clientId: client.id, clientName: client.name, sourcePlanUpdatedAt: client.planUpdatedAt,
    preparationDate: dateInputValue(),
    reportingPeriod: { startDate: reportForm.elements.startDate.value, endDate: reportForm.elements.endDate.value },
    programs, behaviors: clientBehaviors(), caregiverGoals: currentParentTrainingGoals(),
    masteryCriteria: currentMasteryCriteria(), planChangeLog: client.planChangeLog || [], phases,
    defaults: {
      background: defaultBackgroundInformation(), medicalConcerns: defaultMedicalConcerns(),
      reasonReferral: defaultReasonForReferral(), impactBehaviors: defaultImpactOfBehaviors(),
      familyStrengths: defaultFamilyStrengths(), initialObservations: defaultInitialObservations(),
      instructionalGoalsInfo: defaultInstructionalGoalsInfo(), generalizationMaintenance: defaultGeneralizationMaintenance(),
      barriersToTreatmentSummary: defaultBarriersToTreatmentSummary(), recommendations: defaultRecommendations(),
      medicalNecessity: defaultMedicalNecessity(), dischargeCriteria: defaultDischargeCriteria()
    }
  });
}

async function handleRefreshReportClinicalSnapshot() {
  if (!canEditClinical()) return;
  if (!window.confirm("Replace this report's clinical snapshot with current treatment configuration? Existing narrative will be preserved. This captures today's configuration, not historical configuration for the reporting period. Session observations remain live.")) return;
  await handleSaveFunderReportDraft(true);
}

function currentFunderReportDraft() {
  if (!reportForm) return {};
  const values = new FormData(reportForm);
  const sections = {};
  const generatedSectionAutofill = {};
  const existingDraft = currentClient()?.profile?.funderReport || {};
  const context = reportClinicalContext();
  values.forEach((value, key) => {
    if (key === "assessmentGrid" || key === "standardizedAssessmentGrid") return;
    sections[key] = String(value || "");
  });
  [...reportForm.elements].forEach((field) => {
    if (!field?.name || field.type === "file") return;
    if (field.dataset?.autofillValue) {
      generatedSectionAutofill[field.name] = String(field.dataset.autofillValue || "");
    }
  });
  const assessmentDocuments = sanitizeAssessmentDocumentRefs({
    assessmentGrid: reportAssessmentRefs("assessmentGrid"),
    standardizedAssessmentGrid: reportAssessmentRefs("standardizedAssessmentGrid")
  });
  return buildFunderDraftRecord({
    clientId: currentClient()?.id || "",
    startDate: sections.startDate || "",
    endDate: sections.endDate || "",
    sections,
    generatedSectionAutofill,
    fadePlanRows: readFadePlanRows(),
    serviceHours: readServiceHourRows(),
    excludedGraphs: [...state.reportExcludedGraphs],
    graphPreferences: sanitizeTrendVisibilityMap(state.graphTrendVisibility, reportGraphPreferenceKeys(context)),
    includedContent: currentReportIncludedContent(context),
    displaySettings: {
      compactGraphAnalysis: true,
      behaviorEntireHistory: document.querySelector("#report-behavior-range").value === "history"
    },
    assessmentDocuments,
    customPhaseLines: graphPhaseLineStoreForClient(),
    editedGraphAnalysis: structuredClone(existingDraft.editedGraphAnalysis || {}),
    existingDraft
  });
}

function applyFunderReportDraft(draft = {}) {
  if (!reportForm) return;
  const rows = Array.isArray(draft.fadePlanRows) ? draft.fadePlanRows : [];
  const serviceRows = Array.isArray(draft.serviceHours) ? draft.serviceHours : [];
  document.querySelector("#report-behavior-range").value = draft.settings?.displaySettings?.behaviorEntireHistory === true ? "history" : "authorization";
  state.reportExcludedGraphs = new Set(draft.settings?.excludedGraphs || []);
  const graphPreferences = draft.settings?.graphPreferences || {};
  const generatedSectionAutofill = draft.metadata?.generatedSectionAutofill || {};
  const restoredAssessmentDocuments = sanitizeAssessmentDocumentRefs(draft.assessmentDocuments || {});
  state.reportAssessmentDocuments = {
    assessmentGrid: Object.hasOwn(draft.assessmentDocuments || {}, "assessmentGrid")
      ? restoredAssessmentDocuments.assessmentGrid
      : reportAssessmentDocumentRefsFromClient("assessmentGrid"),
    standardizedAssessmentGrid: Object.hasOwn(draft.assessmentDocuments || {}, "standardizedAssessmentGrid")
      ? restoredAssessmentDocuments.standardizedAssessmentGrid
      : reportAssessmentDocumentRefsFromClient("standardizedAssessmentGrid")
  };
  state.reportCustomPhaseLines = graphPhaseLineStoreForClient(currentClient(), draft.customPhaseLines);
  reportGraphPreferenceKeys(draft.clinicalSnapshot).forEach((key) => {
    if (Object.hasOwn(graphPreferences, key)) {
      state.graphTrendVisibility[key] = Boolean(graphPreferences[key]);
    } else {
      delete state.graphTrendVisibility[key];
    }
  });
  [...reportForm.elements].forEach((field) => {
    if (!field?.name || field.type === "file") return;
    if (["startDate", "endDate"].includes(field.name) && !draft[field.name] && !hasMeaningfulFunderReportDraft(draft)) return;
    if (Object.hasOwn(draft, field.name)) {
      field.value = String(draft[field.name] || "");
    }
    const restoredAutofill = generatedSectionAutofill[field.name];
    if (field.name === "skillAcquisitionSummary") {
      // Match only the complete generated block, including the older short count format.
      const untouched = field.value === restoredAutofill;
      field.value = field.value.replace(/^Status Summary:\r?\n- Goals mastered during authorization period: \d+\r?\n- Mastered skill acquisition targets: \d+(?: during authorization period)?\r?\n- Active skill acquisition targets: \d+\r?\n- Skill acquisition targets on hold: \d+\r?\n- Total skill acquisition targets reviewed: \d+(?:\r?\n(?:\r?\n)?|$)/gm, "");
      if (untouched) {
        field.dataset.autofillValue = field.value;
        return;
      }
    }
    if (typeof restoredAutofill === "string" && restoredAutofill) {
      field.dataset.autofillValue = restoredAutofill;
      // Retire the old sentence only when the saved autofill proves the text was untouched.
      if (draft.metadata?.draftStatus === "draft" && field.name === "progressSummary" && field.value === restoredAutofill) {
        field.value = restoredAutofill.replace(/ Average skill independence was [^ ]+%\.(?= Behavior data were reviewed across tracked behaviors for treatment planning\.$)/, "");
        field.dataset.autofillValue = field.value;
      }
    } else {
      delete field.dataset.autofillValue;
    }
  });
  fadePlanRows.innerHTML = "";
  (rows.length ? rows : defaultFadePlanRows()).forEach((row) => addFadePlanRow(row));
  serviceHourRows.innerHTML = "";
  (serviceRows.length ? serviceRows : defaultServiceHourRows()).forEach((row) => addServiceHourRow(row));
  renderReportAssessmentDraftFiles();
}

function reportDraftSnapshot(draft = currentFunderReportDraft()) {
  return JSON.stringify(draft);
}

function savedDraftLastSavedAt(draft = currentClient()?.profile?.funderReport || {}) {
  return draft?.metadata?.lastSavedAt || draft?.metadata?.updatedAt || "";
}

function updateResumeDraftButtonState(draft = currentClient()?.profile?.funderReport || {}) {
  if (!resumeFunderReportButton) return;
  const hasDraft = hasMeaningfulFunderReportDraft(draft);
  resumeFunderReportButton.disabled = !hasDraft;
  const timestamp = savedDraftLastSavedAt(draft);
  resumeFunderReportButton.textContent = hasDraft && timestamp
    ? `Resume saved draft (${formatDateTime(timestamp)})`
    : "Resume saved draft";
}

function markReportDraftDirty() {
  const client = currentClient();
  if (!client || state.reportDraftClientId !== client.id) return;
  const dirty = reportDraftSnapshot() !== state.reportDraftSavedSnapshot;
  state.reportDraftDirty = dirty;
  if (dirty) {
    funderExportStatus.textContent = "Unsaved report changes.";
  } else if (funderExportStatus.textContent === "Unsaved report changes.") {
    funderExportStatus.textContent = "";
  }
}

function syncFunderReportDraftForClient() {
  const client = currentClient();
  if (!client || !reportForm) return;
  if (state.reportDraftClientId === client.id) {
    markReportDraftDirty();
    updateResumeDraftButtonState(client.profile?.funderReport || {});
    return;
  }
  const savedDraft = structuredClone(client.profile?.funderReport || {});
  resetFunderReportForm();
  applyFunderReportDraft(savedDraft);
  state.reportDraftClientId = client.id;
  state.reportDraftSavedSnapshot = reportDraftSnapshot();
  state.reportDraftDirty = false;
  updateResumeDraftButtonState(savedDraft);
  if (hasMeaningfulFunderReportDraft(savedDraft)) {
    const lastSavedAt = savedDraftLastSavedAt(savedDraft);
    funderExportStatus.textContent = lastSavedAt
      ? `Saved report draft restored from ${formatDateTime(lastSavedAt)}.`
      : "Saved report draft restored.";
  } else if (funderExportStatus.textContent === "Saved report draft restored." || funderExportStatus.textContent === "Unsaved report changes.") {
    funderExportStatus.textContent = "";
  }
}

function resumeSavedFunderReportDraft() {
  const draft = structuredClone(currentClient()?.profile?.funderReport || {});
  if (!hasMeaningfulFunderReportDraft(draft)) {
    funderExportStatus.textContent = "No saved report draft is available for this client yet.";
    return;
  }
  resetFunderReportForm();
  applyFunderReportDraft(draft);
  renderReportSummary();
  renderFunderReportPreview();
  state.reportDraftSavedSnapshot = reportDraftSnapshot();
  state.reportDraftDirty = false;
  const lastSavedAt = savedDraftLastSavedAt(draft);
  funderExportStatus.textContent = lastSavedAt
    ? `Saved report draft resumed from ${formatDateTime(lastSavedAt)}.`
    : "Saved report draft resumed.";
}

function renderReportSummary() {
  const client = currentClient();
  const issue = reportSessionIssue();
  const counts = issue ? null : currentReportSessionCounts();
  if (!reportClinicalContext()) applyIntakeInterviewToReport();
  if (!issue) {
    syncParentTrainingReportFields();
    syncProgressSummaryField(false, counts);
    syncSkillAcquisitionSummaryField();
  }
  reportClientSummary.innerHTML = client
    ? `
      <div><strong>${client.name}</strong><span>Client</span></div>
      <div><strong>${formatDate(reportForm.elements.startDate.value)}</strong><span>Report start</span></div>
      <div><strong>${issue ? escapeHtml(issue) : counts.reviewed}</strong><span>Sessions reviewed</span></div>
      <div title="${escapeHtml(completedSessionDisclosure)}"><strong>${issue ? escapeHtml(issue) : counts.completed}</strong><span>Sessions completed</span></div>
    `
    : "";
}

function syncProgressSummaryField(force = false, counts) {
  if (!reportForm) return;
  setGeneratedReportField("progressSummary", buildReportProgressSummary(counts), force);
}

function skillAcquisitionReportModel(startDate, endDate, context = reportClinicalContext(), sessions = filteredReportSessions(startDate, endDate)) {
  const addressed = { programs: new Set(), targets: new Set() };
  const measuredCount = reportTargetCount(sessions, context, addressed);
  const model = summarizeSkillAcquisitionReport({
    addressed,
    programs: context?.programs || reportPlanPrograms(),
    planChangeLog: context?.planChangeLog || currentClient()?.planChangeLog || [],
    startDate,
    endDate
  });
  return { ...model, measuredCount };
}

function renderSkillDomainSummary(model) {
  function table(title, unit) {
    const columns = ["total", "mastered", "active", "onHold"].map(key => key + unit);
    const rows = model.domainBreakdown.filter(row => row[columns[0]] > 0);
    if (!rows.length) return `<h4>${title}</h4><p>No ${title.toLowerCase()} addressed during this period.</p>`;
    const totals = [0, 0, 0, 0];
    function cells([total, mastered, active, paused], percentage = (100 * mastered / total).toFixed(1) + "%") {
      return `<td>${total}</td><td>${mastered}</td><td>${active}</td><td>${paused}</td><td>${percentage}</td>`;
    }
    return `<div class="report-table-wrap">
      <table class="fade-plan-table report-breakdown-table" data-domain-mastery="${unit}">
        <caption><strong>${title} by clinical domain</strong></caption>
        <thead><tr><th scope="col">Domain</th><th scope="col">Addressed</th><th scope="col">Mastered this period</th><th scope="col">Active</th><th scope="col">On hold</th><th scope="col">% mastered</th></tr></thead>
        <tbody>${rows.map(row => {
          const counts = columns.map(key => row[key]);
          counts.forEach((count, i) => totals[i] += count);
          return `<tr><th scope="row">${escapeHtml(row.domain)}</th>${cells(counts, row["percent" + unit + "Mastered"])}</tr>`;
        }).join("")}</tbody>
        <tfoot><tr><th scope="row">All domains</th>${cells(totals)}</tr></tfoot>
      </table>
    </div>`;
  }
  return `${table("Programs", "Goals")}${table("Targets", "Targets")}
    <p class="muted">Addressed includes measured observations and documented mastery decisions in the selected period. Each item counts once. Mastery this period takes precedence over reopening. Items with data but no current status, prior mastery or undated mastery can appear in the total without appearing in a status column.</p>`;
}

function syncSkillAcquisitionSummaryField(force = false) {
  if (!reportForm) return;
  const model = skillAcquisitionReportModel(reportForm.elements.startDate.value, reportForm.elements.endDate.value);
  setGeneratedReportField("skillAcquisitionSummary", buildEditableSkillAcquisitionSummary(model), force);
}

function buildFunderReportPreviewMarkup() {
  const client = currentClient();
  const context = reportClinicalContext();
  const fallback = (key, build) => context ? context.defaults[key] : build();
  const sessions = filteredReportSessions();
  const counts = currentReportSessionCounts();
  const values = new FormData(reportForm);
  const skills = skillAcquisitionReportModel(values.get("startDate"), values.get("endDate"), context, sessions);
  return `
    <section class="report-document">
      <p class="muted">${escapeHtml(reportContextDisclosure())}</p>
      <div class="report-title-block">
        <p class="eyebrow">Funder report</p>
        <h2>${escapeHtml(context?.clientName || client?.name || "Client")}</h2>
        <p>${formatDate(values.get("startDate"))} - ${formatDate(values.get("endDate"))}</p>
      </div>
      <div class="report-stat-grid">
        <div><strong>${counts.reviewed}</strong><span>Sessions reviewed</span></div>
        <div><strong>${counts.completed}</strong><span>Sessions completed</span></div>
        <div><strong>${skills.measuredCount}</strong><span>Targets with data</span></div>
      </div>
      <p>The review includes distinct dated clinical records, including eligible historical imports. ${completedSessionDisclosure}</p>
      <section>
        <h3>Background Information</h3>
        ${reportParagraph(values.get("background") || fallback("background", defaultBackgroundInformation))}
      </section>
      <section>
        <h3>Medical Concerns</h3>
        ${reportParagraph(values.get("medicalConcerns") || fallback("medicalConcerns", defaultMedicalConcerns))}
      </section>
      <section>
        <h3>Reason for Referral</h3>
        ${reportParagraph(values.get("reasonReferral") || fallback("reasonReferral", defaultReasonForReferral))}
      </section>
      <section>
        <h3>Impact of Behaviors</h3>
        ${reportParagraph(values.get("impactBehaviors") || fallback("impactBehaviors", defaultImpactOfBehaviors))}
      </section>
      <section>
        <h3>Client and Family Strengths</h3>
        ${reportParagraph(values.get("familyStrengths") || fallback("familyStrengths", defaultFamilyStrengths))}
      </section>
      <section>
        <h3>Initial Observations</h3>
        ${reportParagraph(values.get("initialObservations") || fallback("initialObservations", defaultInitialObservations))}
      </section>
      <section>
        <h3>Functional Assessment</h3>
        <div class="report-detail-grid">
          <div><strong>Indirect assessment type</strong><span>${escapeHtml(values.get("indirectAssessmentType") || "Not entered")}</span></div>
          <div><strong>Conducted by</strong><span>${escapeHtml(values.get("assessmentConductedBy") || "Not entered")}</span></div>
          <div><strong>Date</strong><span>${values.get("assessmentDate") ? formatDate(values.get("assessmentDate")) : "Not entered"}</span></div>
        </div>
        ${safeReportFilePreview("assessmentGrid", "Assessment grid")}
      </section>
      <section>
        <h3>Behavior Support Plan</h3>
        ${reportParagraph(values.get("behaviorSupportPlan") || "Behavior support plan content can be pasted by the supervising BCBA.")}
      </section>
      <section>
        <h3>Behavior Reduction</h3>
        <p>Behavioral levels are reported across consecutive six-month periods to evaluate longitudinal treatment outcomes. Current levels of responding are calculated using the most recent four weeks of treatment data to characterize the client's current clinical presentation.</p>
        <div data-report-behavior-objectives></div>
        <div id="report-behavior-charts" class="chart-zone" data-report-lazy-chart="behavior-details"></div>
      </section>
      <section>
        <h3>Progress Summary</h3>
        ${reportParagraph(values.get("progressSummary") || buildReportProgressSummary(counts))}
      </section>
      <section>
        <h3>Standardized Assessment</h3>
        <div class="report-detail-grid">
          <div><strong>Assessment type</strong><span>${escapeHtml(values.get("standardizedAssessmentType") || "Not entered")}</span></div>
          <div><strong>Conducted by</strong><span>${escapeHtml(values.get("standardizedConductedBy") || "Not entered")}</span></div>
          <div><strong>Date</strong><span>${values.get("standardizedAssessmentDate") ? formatDate(values.get("standardizedAssessmentDate")) : "Not entered"}</span></div>
        </div>
        ${safeReportFilePreview("standardizedAssessmentGrid", "Standardized assessment grid")}
      </section>
      <section>
        <h3>Skill Acquisition Graphs</h3>
        <div id="report-skill-charts" class="chart-zone" data-report-lazy-chart="skills"></div>
      </section>
      <section>
        <h3>Skill Acquisition Goal and Target Summary</h3>
        ${renderSkillDomainSummary(skills)}
        ${renderParentTrainingProgressSummary(values.get("skillAcquisitionSummary") || buildEditableSkillAcquisitionSummary(skills))}
      </section>
      <section>
        <h3>Parent Training</h3>
        ${renderParentTrainingReportSummary(values.get("startDate"), values.get("endDate"), {
          summaryText: values.get("parentTrainingSummary"),
          recommendationText: values.get("parentTrainingRecommendations")
        })}
        <div id="report-parent-training-charts" class="chart-zone" data-report-lazy-chart="parent-training"></div>
      </section>
      <section>
        <h3>Instructional Goals Information</h3>
        ${reportParagraph(values.get("instructionalGoalsInfo") || fallback("instructionalGoalsInfo", defaultInstructionalGoalsInfo))}
      </section>
      <section>
        <h3>Integration, Generalization, and Maintenance</h3>
        ${reportParagraph(values.get("generalizationMaintenance") || fallback("generalizationMaintenance", defaultGeneralizationMaintenance))}
      </section>
      <section>
        <h3>Barriers to Treatment</h3>
        ${reportParagraph(values.get("barriersToTreatmentSummary") || fallback("barriersToTreatmentSummary", defaultBarriersToTreatmentSummary))}
      </section>
      <section>
        <h3>Discharge Criteria</h3>
        ${renderDischargeCriteria(values, context)}
      </section>
      <section>
        <h3>Fade Out Plan</h3>
        ${renderFadePlanTable()}
      </section>
      <section>
        <h3>Recommendations</h3>
        ${reportParagraph(values.get("recommendations") || fallback("recommendations", defaultRecommendations))}
        ${renderServiceHoursTable()}
      </section>
      <section>
        <h3>Medical Necessity and Justification</h3>
        ${reportParagraph(values.get("medicalNecessity") || fallback("medicalNecessity", defaultMedicalNecessity))}
      </section>
      <section class="report-signature">
        <p><strong>Prepared by:</strong> ${escapeHtml(values.get("preparedBy") || "Provider")}${values.get("credential") ? `, ${escapeHtml(values.get("credential"))}` : ""}</p>
        <p><strong>Date:</strong> ${formatDate(context?.preparationDate || dateInputValue())}</p>
      </section>
    </section>
  `;
}

function reportBehaviorPhasesChanged(snapshot) {
  if (!snapshot) return false;
  const signature = config => JSON.stringify(behaviorPhaseRecords(config).map(record => [
    record.id, record.date, record.effectiveAt || "", clinicalPhaseOf(record), record.baselineBefore === true
  ]));
  const keys = new Set([...Object.keys(snapshot.phases || {}), ...Object.keys(graphPhaseLineStoreForClient())]);
  for (const key of keys) {
    if (key.startsWith("behavior:") && signature(snapshotPhaseConfig(snapshot, key)) !== signature(graphPhaseConfig(key))) return true;
  }
  return false;
}

function renderFunderReportPreview() {
  if (!reportPreview || !reportForm) return;
  const refreshButton = document.querySelector("#refresh-report-clinical");
  const finalized = currentClient()?.profile?.funderReport?.metadata?.draftStatus === "finalized";
  if (refreshButton) refreshButton.hidden = !canEditClinical() || finalized;
  const warning = document.querySelector("#report-phase-warning");
  if (warning) {
    warning.hidden = !reportBehaviorPhasesChanged(reportClinicalContext());
    warning.textContent = finalized
      ? "Behavior phases have changed since this finalized report was captured. Its saved configuration is preserved."
      : "Behavior phases have changed. This report still uses saved phases. Select Refresh from current treatment to update the clinical snapshot.";
  }
  const contextNote = document.querySelector("#report-clinical-context");
  if (contextNote) contextNote.textContent = reportContextDisclosure();
  const issue = reportSessionIssue();
  if (issue) {
    reportPreview.textContent = issue;
    return;
  }
  try {
    reportPreview.innerHTML = buildFunderReportPreviewMarkup();
    reportPreview.querySelectorAll("img[data-report-attachment-src]").forEach((image) => {
      image.addEventListener("error", () => {
        image.hidden = true;
        image.insertAdjacentHTML("afterend", '<p class="muted">Image preview unavailable. Use the download link above.</p>');
      }, { once: true });
    });
  } catch (error) {
    console.error("Funder report preview render failed", { message: error?.message || String(error) });
    reportPreview.innerHTML = `
      <section class="report-document">
        <div class="status-message warning">
          The funder report preview could not be fully rendered. Uploaded assessment documents will be skipped while you continue editing.
        </div>
      </section>
    `;
    funderExportStatus.textContent = "One uploaded assessment document could not be loaded.";
    return;
  }
  try {
    drawFunderReportCharts(filteredReportSessions().slice().reverse());
  } catch (error) {
    console.error("Funder report chart render failed", { message: error?.message || String(error) });
    funderExportStatus.textContent = "One chart could not be rendered, but the report content is still available.";
  }
}

async function handleSaveFunderReportDraft(refreshClinical = false) {
  if (!canEditClinical()) return;
  const client = currentClient();
  if (!client) return;
  funderExportStatus.textContent = "";
  try {
    if (!await ensureClientSessionsLoaded(client.id) || currentClient()?.id !== client.id) {
      funderExportStatus.textContent = "The report could not be saved before its session records were loaded.";
      return false;
    }
    const draft = currentFunderReportDraft();
    const isNew = !hasMeaningfulFunderReportDraft(client.profile?.funderReport || {});
    if (refreshClinical || isNew) {
      draft.clinicalSnapshot = captureReportClinicalSnapshot();
      draft.includedContent = currentReportIncludedContent(draft.clinicalSnapshot);
      draft.clinicalSnapshotAction = refreshClinical ? "refresh" : "capture";
    }
    const updated = await updateClientProfile(client.id, {
      reportOnly: true,
      funderReport: draft
    });
    replaceClient(updated);
    state.reportDraftClientId = updated.id;
    state.reportDraftSavedSnapshot = reportDraftSnapshot(draft);
    state.reportDraftDirty = false;
    updateResumeDraftButtonState(updated.profile?.funderReport || draft);
    funderExportStatus.textContent = `Draft saved ${new Date().toLocaleString()}. Lightweight draft payload: about ${Math.max(1, Math.round(estimateJsonBytes(draft) / 1024))} KB.`;
    if (currentView() === "report") renderFunderReportPreview();
    return true;
  } catch (error) {
    funderExportStatus.textContent = `Draft save failed: ${error.message}`;
    return false;
  }
}

function buildReportProgressSummary(counts = currentReportSessionCounts()) {
  const clientName = reportClinicalContext()?.clientName || currentClient()?.name || "the client";
  return `The reporting period for ${clientName} includes ${counts.reviewed} documented session record${counts.reviewed === 1 ? "" : "s"}. Sessions completed: ${counts.completed}.`;
}

function applyIntakeInterviewToReport(force = false) {
  const interview = currentClient()?.profile?.intakeInterview;
  if (!interview || !reportForm) return;
  setReportFieldFromInterview("background", interviewBackground(interview), defaultBackgroundInformation(), force);
  setReportFieldFromInterview("medicalConcerns", interviewMedicalConcerns(interview), defaultMedicalConcerns(), force);
  setReportFieldFromInterview("reasonReferral", interviewReasonForReferral(interview), defaultReasonForReferral(), force);
  setReportFieldFromInterview("impactBehaviors", interviewImpactOfBehaviors(interview), defaultImpactOfBehaviors(), force);
  setReportFieldFromInterview("familyStrengths", interviewFamilyStrengths(interview), defaultFamilyStrengths(), force);
  setReportFieldFromInterview("initialObservations", interviewInitialObservations(interview), defaultInitialObservations(), force);
  setSimpleReportFieldFromInterview("assessmentConductedBy", interview.interviewedBy || "", force);
  setSimpleReportFieldFromInterview("assessmentDate", interview.interviewDate || "", force);
  setSimpleReportFieldFromInterview("indirectAssessmentType", "Caregiver interview", force);
}

function setReportFieldFromInterview(name, value, fallbackDefault, force = false) {
  const field = reportForm.elements[name];
  if (!field || !value) return;
  const previous = field.dataset.autofillValue || "";
  const current = field.value || "";
  if (hasMeaningfulFunderReportDraft(currentClient()?.profile?.funderReport || {}) && current && !force) return;
  if (force || !current || current === fallbackDefault || current === previous) {
    field.value = value;
    field.dataset.autofillValue = value;
  }
}

function setSimpleReportFieldFromInterview(name, value, force = false) {
  const field = reportForm.elements[name];
  if (!field || !value) return;
  const previous = field.dataset.autofillValue || "";
  if (hasMeaningfulFunderReportDraft(currentClient()?.profile?.funderReport || {}) && field.value && !force) return;
  if (force || !field.value || field.value === previous) {
    field.value = value;
    field.dataset.autofillValue = value;
  }
}

function setGeneratedReportField(name, value, force = false) {
  const field = reportForm.elements[name];
  if (!field) return;
  const nextValue = String(value || "");
  const previous = field.dataset.autofillValue || "";
  const current = field.value || "";
  const draft = currentClient()?.profile?.funderReport || {};
  if (!force) {
    if (draft.metadata?.draftStatus === "finalized" || current !== previous) return;
    if (draft[name] && (draft.metadata?.draftStatus !== "draft"
      || draft[name] !== draft.metadata.generatedSectionAutofill?.[name])) return;
  }
  field.value = nextValue;
  field.dataset.autofillValue = nextValue;
}

function parentTrainingReportModel(startDate, endDate, context = reportClinicalContext()) {
  const parentSessions = parentTrainingSessionsForRange(startDate, endDate);
  const criteria = context?.masteryCriteria || currentMasteryCriteria();
  const currentGoals = context?.caregiverGoals || currentParentTrainingGoals();
  const lifecycle = goal => context ? (explicitParentTrainingGoalState(goal) || "active") : parentGoalLifecycle(goal);
  const goalReviewsByKey = Object.fromEntries(
    currentGoals.map((goal) => [parentTrainingGoalKey(goal), lifecycle(goal)])
  );
  const masteredGoalsDuringPeriod = filterMasteredGoalsForPeriod(
    currentGoals.flatMap((goal) => {
      if (lifecycle(goal) !== "mastered") return [];
      const explicitState = explicitParentTrainingGoalState(goal);
      const explicitDate = parentTrainingGoalMasteryDate(goal);
      if (explicitState === "mastered") {
        return [{ ...goal, ...(explicitDate ? { masteredDate: explicitDate } : {}) }];
      }
      if (context) return [];
      const history = parentGoalSessionHistory(goal);
      const fidelitySessions = history.map((item) => ({
        session: item.session,
        entry: { independence: Number(item.goal.fidelity || 0) }
      }));
      const masteryWindow = findMasteryWindow(fidelitySessions, criteria.consecutiveSessions, criteria.thresholdPercent);
      if (!masteryWindow?.length) return [];
      const masteryDate = masteryWindow[0]?.session?.date;
      if (!masteryDate) return [];
      return [{
        ...goal,
        masteredDate: masteryDate
      }];
    }),
    startDate,
    endDate
  );
  const model = summarizeParentTrainingReport({
    parentSessions,
    currentGoals,
    goalReviewsByKey,
    masteredGoalsDuringPeriod
  });
  const completed = currentReportSessionCounts(startDate, endDate).parentCompleted;
  return { ...model, completed, summaryText: `${model.summaryText} Sessions completed: ${completed}.` };
}

function syncParentTrainingReportFields(force = false) {
  if (!reportForm) return;
  const model = parentTrainingReportModel(reportForm.elements.startDate.value, reportForm.elements.endDate.value);
  setGeneratedReportField("parentTrainingSummary", buildEditableParentTrainingSummary(model), force);
  setGeneratedReportField("parentTrainingRecommendations", model.recommendationText, force);
}

function renderSoapSummary() {
  const client = currentClient();
  const entry = selectedSoapEntry();
  const session = entry?.type === "session" ? entry.session : null;
  const serviceCode = entry?.type === "97151"
    ? "97151"
    : entry?.type === "97155"
      ? "97155"
      : (session ? sessionCodeLabel(session) : "Session notes");
  const selectedLabel = entry?.type === "97151"
    ? formatDate(entry.record?.date || "")
    : entry?.type === "97155"
      ? formatDate(entry.record?.date || "")
      : (session ? formatDate(session.date) : "None");
  const statusLabel = entry ? soapStatusLabelText(soapEntryStatus(entry)) : "No note";
  const activityLabel = entry ? soapEntryActivityLabel(entry) : "No note selected";
  soapCodeLabel.textContent = serviceCode;
  soapClientSummary.innerHTML = client
    ? `
      <div><strong>${client.name}</strong><span>Client</span></div>
      <div><strong>${selectedLabel}</strong><span>${entry?.type === "session" ? "Selected session" : "Selected note"}</span></div>
      <div><strong>${escapeHtml(activityLabel)}</strong><span>Activity</span></div>
      <div><strong>${serviceCode}</strong><span>Service code</span></div>
      <div><strong>${statusLabel}</strong><span>Note status</span></div>
    `
    : "";
}

function renderPlanReview() {
  const programs = clientPrograms();
  const behaviors = clientBehaviors();
  const client = currentClient();
  const activeBehaviors = behaviors.filter(behavior => behavior.status !== "inactive").length;
  const activePrograms = programs.filter((program) => programMatchesPlanTab(program, "active")).length;
  const pausedPrograms = programs.filter((program) => programMatchesPlanTab(program, "paused")).length;
  const masteredPrograms = programs.filter((program) => programMatchesPlanTab(program, "mastered")).length;
  const activeTargets = programs.flatMap((program) => program.targets || []).filter((target) => target.status === "active").length;
  const pausedTargets = programs.flatMap((program) => program.targets || []).filter((target) => normalizePlanStatus(target.status) === "paused").length;
  const targetReviewEntry = targetReviewCacheEntry();
  const targetReviewsReady = targetReviewEntry?.status === "ready";
  const masteryCounts = masteryReviewCounts();
  planClientSummary.innerHTML = client
    ? `
      <div><strong>${client.name}</strong><span>Client</span></div>
      <div><strong>${activePrograms} / ${pausedPrograms} / ${masteredPrograms}</strong><span>Active / on hold / mastered programs</span></div>
      <div><strong>${activeTargets}</strong><span>Active targets</span></div>
      <div><strong>${pausedTargets}</strong><span>On hold targets</span></div>
      <div><strong>${activeBehaviors}</strong><span>Active behaviors</span></div>
      <div><strong>${targetReviewsReady ? `${masteryCounts.ready} / ${masteryCounts.close} / ${masteryCounts.stagnant}` : "Loading…"}</strong><span>Ready / close / stagnant</span></div>
    `
    : "";

  renderPlanStatusTabs(programs, activeBehaviors);
  if (state.activePlanProgramTab === "behaviors") {
    planDomainTabs.innerHTML = "";
    planReview.innerHTML = renderPlanBehaviorSection(behaviors);
    bindPlanReviewInputs();
    return;
  }

  const visiblePrograms = programs
    .filter((program) => programHasPlanContentForTab(program, state.activePlanProgramTab))
    .sort((a, b) => {
      if (state.activePlanProgramTab !== "mastered" && state.activePlanReviewFilter !== "mastered") return 0;
      const aDate = resolvePlanProgramMasteryDate(a);
      const bDate = resolvePlanProgramMasteryDate(b);
      if (aDate && bDate) return bDate.localeCompare(aDate) || String(a.name || "").localeCompare(String(b.name || ""));
      if (aDate) return -1;
      if (bDate) return 1;
      return String(a.name || "").localeCompare(String(b.name || ""));
    });
  if (!visiblePrograms.length) {
    planDomainTabs.innerHTML = "";
    planReview.innerHTML = state.activePlanReviewFilter
      ? `<p class="muted">No ${escapeHtml(state.activePlanReviewFilter)} targets found in this treatment plan.</p>`
      : state.activePlanProgramTab === "mastered"
      ? '<p class="muted">No mastered programs yet.</p>'
      : state.activePlanProgramTab === "paused"
        ? '<p class="muted">No on-hold goals yet.</p>'
        : '<p class="muted">No active goals yet.</p>';
    planReview.insertAdjacentHTML("beforeend", renderHistoricalTargets());
    bindPlanReviewInputs();
    return;
  }
  const groupedPrograms = groupedProgramsByDomain(visiblePrograms);
  renderPlanDomainTabs(groupedPrograms);

  planReview.innerHTML = `
    <section class="plan-status-legend">
      <button type="button" class="health-badge mastery-close-badge ${state.activePlanReviewFilter === "close" ? "is-active" : ""}" data-review-jump="close" aria-pressed="${state.activePlanReviewFilter === "close"}" ${targetReviewsReady ? "" : "disabled"}>Close (${targetReviewsReady ? masteryCounts.close : "…"})</button>
      <button type="button" class="health-badge mastery-ready-badge ${state.activePlanReviewFilter === "ready" ? "is-active" : ""}" data-review-jump="ready" aria-pressed="${state.activePlanReviewFilter === "ready"}" ${targetReviewsReady ? "" : "disabled"}>Ready (${targetReviewsReady ? masteryCounts.ready : "…"})</button>
      <button type="button" class="health-badge mastered-badge ${state.activePlanReviewFilter === "mastered" ? "is-active" : ""}" data-review-jump="mastered" aria-pressed="${state.activePlanReviewFilter === "mastered"}" ${targetReviewsReady ? "" : "disabled"}>Mastered targets (${targetReviewsReady ? masteryCounts.mastered : "…"})</button>
      <button type="button" class="health-badge stagnant-badge ${state.activePlanReviewFilter === "stagnant" ? "is-active" : ""}" data-review-jump="stagnant" aria-pressed="${state.activePlanReviewFilter === "stagnant"}" ${targetReviewsReady ? "" : "disabled"}>Stagnant (${targetReviewsReady ? masteryCounts.stagnant : "…"})</button>
    </section>
    ${!targetReviewsReady
      ? `<p class="plan-review-filter-note">${escapeHtml(targetReviewEntry?.error || "Calculating target-review classifications…")}</p>`
      : state.activePlanReviewFilter
        ? `<p class="plan-review-filter-note">Showing all ${escapeHtml(state.activePlanReviewFilter)} targets across domains. Click the same badge again to clear.</p>`
        : ""}
    ${groupedPrograms.map(([domain, domainPrograms]) => `
    <section class="plan-domain ${state.activePlanReviewFilter || domain === state.activePlanDomain ? "" : "hidden"}" data-plan-domain="${escapeHtml(domain)}">
      <div class="plan-domain-heading">
        <h3>${escapeHtml(domain)}</h3>
        <span>${domainPrograms.length} program${domainPrograms.length === 1 ? "" : "s"}</span>
      </div>
      ${domainPrograms.map((program) => renderPlanProgram(program, state.activePlanProgramTab)).join("")}
    </section>
  `).join("")}
  `;

  planReview.insertAdjacentHTML("beforeend", renderHistoricalTargets());
  bindPlanReviewInputs();
}

function historicalProgramsForPlan() {
  const entry = targetReviewCacheEntry();
  return entry?.status === "ready" ? entry.snapshot?.historicalPrograms || [] : [];
}

function renderHistoricalTargets() {
  const programs = historicalProgramsForPlan();
  if (!programs.length) return "";
  return `<section class="plan-domain historical-targets"><h3>Historical targets</h3>
    <p class="muted">These targets have saved observations but are not in the current treatment plan. They are excluded from active target and mastery-review counts.</p>
    ${programs.map(program => `<section class="plan-program">
      <h4>${escapeHtml(program.name)}</h4>
      <ul>${program.targets.map(target => `<li>${escapeHtml(target.name)} <span class="muted">Historical / not currently active</span></li>`).join("")}</ul>
      <button type="button" class="secondary-button" data-open-historical-graph="${escapeHtml(program.id)}">View historical graph</button>
      ${renderProgramPhaseControls({...program,historicalOnly:true})}
    </section>`).join("")}</section>`;
}

function renderPlanStatusTabs(programs, activeBehaviors) {
  if (!planStatusTabs) return;
  const counts = {
    active: programs.filter((program) => programMatchesPlanTab(program, "active")).length,
    paused: programs.filter((program) => programMatchesPlanTab(program, "paused")).length,
    mastered: programs.filter((program) => programMatchesPlanTab(program, "mastered")).length,
    behaviors: activeBehaviors
  };
  const labels = { active: "Active goals", paused: "On hold", mastered: "Mastered programs", behaviors: "Behavior Reduction" };
  planStatusTabs.innerHTML = Object.keys(labels).map((tab) => `
    <button type="button" class="domain-tab ${tab === state.activePlanProgramTab ? "active" : ""}" data-plan-status-tab="${tab}">
      ${labels[tab]}${counts[tab] || tab === "behaviors" ? ` (${counts[tab]})` : ""}
    </button>
  `).join("");
  planStatusTabs.querySelectorAll("[data-plan-status-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      state.activePlanProgramTab = button.dataset.planStatusTab;
      state.activePlanReviewFilter = "";
      renderPlanReview();
    });
  });
}

function normalizePlanStatus(status = "active") {
  if (status === "maintenance") return "mastered";
  if (status === "paused") return "paused";
  return status === "mastered" ? "mastered" : "active";
}

function normalizeMasteryDate(value = "") {
  const date = parseDateOnly(value);
  return date ? dateInputValue(date) : "";
}

function formatMasteryDate(value = "") {
  const date = normalizeMasteryDate(value);
  if (!date) return "Mastery date unavailable";
  const [, year, month, day] = date.match(/^(\d{4})-(\d{2})-(\d{2})$/) || [];
  return `${Number(month)}/${Number(day)}/${year}`;
}

function explicitPlanMasteryDate(record = {}) {
  return [
    record.masteredDate,
    record.masteryDate,
    record.masteredAt,
    record.completedAt,
    record.statusChangedAt,
    record.maintenanceDate
  ].map(normalizeMasteryDate).find(Boolean) || "";
}

function firstPlanMasteryChangeDate({ programId = "", targetId = "", type = "" } = {}) {
  return (currentClient()?.planChangeLog || [])
    .filter((change) => (
      change.toStatus === "mastered"
      && (!type || change.type === type)
      && (!programId || change.programId === programId)
      && (!targetId || change.targetId === targetId)
    ))
    .map((change) => normalizeMasteryDate(change.date))
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b))[0] || "";
}

function resolvePlanTargetMasteryDate(program, target) {
  // A program-wide log alone cannot establish when this particular target
  // was mastered (it may have been paused or added later).
  return explicitPlanMasteryDate(target)
    || firstPlanMasteryChangeDate({
      type: "target-status-changed",
      programId: program?.id,
      targetId: target?.id
    });
}

function resolvePlanProgramMasteryDate(program) {
  const explicitDate = explicitPlanMasteryDate(program)
    || firstPlanMasteryChangeDate({
      type: "program-status-changed",
      programId: program?.id
    });
  if (explicitDate) return explicitDate;
  const requiredTargets = (program?.targets || [])
    .filter((target) => normalizePlanStatus(target.status || "active") !== "paused");
  if (!requiredTargets.length) return "";
  const masteredTargetDates = requiredTargets
    .filter((target) => normalizePlanStatus(target.status || "active") === "mastered")
    .map((target) => resolvePlanTargetMasteryDate(program, target))
    .filter(Boolean);
  if (masteredTargetDates.length !== requiredTargets.length) return "";
  return masteredTargetDates.sort((a, b) => b.localeCompare(a))[0] || "";
}

function bindPlanReviewInputs() {
  planReview.querySelectorAll("[data-program-name], [data-program-objective], [data-target-name], [data-target-note], [data-behavior-name], [data-plan-parent-goal], [data-plan-parent-target], [data-plan-parent-opportunities], [data-plan-parent-independent], [data-plan-parent-prompted]").forEach((input) => {
    input.addEventListener("blur", handlePlanTextEdit);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        input.blur();
      }
    });
  });
  planReview.querySelectorAll("[data-program-domain]").forEach((select) => {
    select.addEventListener("change", handleProgramDomainChange);
  });
  planReview.querySelectorAll("[data-plan-parent-prompt-level]").forEach((select) => {
    select.addEventListener("change", handlePlanTextEdit);
  });
  planReview.querySelectorAll("[data-program-collection-type]").forEach((select) => {
    select.addEventListener("change", handlePlanTextEdit);
  });
}

function renderBehaviorPhaseEditor(mount, behaviorId, decisionId = "") {
  const config = graphPhaseConfig(graphTrendKey("behavior", behaviorId));
  const phases = behaviorPhaseRecords(config);
  // A legacy treatment line and its confirmed decision share a single boundary.
  const records = phases.filter(line => !(line.phaseType === "treatment" && !line.historicalDecision &&
    phases.some(other => other.historicalDecision && other.date === line.date && clinicalPhaseOf(other) === "intervention")))
    .sort((a, b) => a.date.localeCompare(b.date));
  const index = records.findIndex(record => record.id === decisionId);
  const editing = records[index];
  if (decisionId && !editing) throw new Error("This decision changed. Reopen Manage phases.");
  const latest = records.at(-1);
  const legacy = latest && records.every(record => record === latest && record.phaseType === "treatment"
    && !record.historicalDecision && !record.effectiveAt);
  const today = dateInputValue();
  const dates = behaviorDecisionDates(currentSessions(), currentClient().id, behaviorId);
  const choices = [...new Set([...dates, today, editing?.date, legacy ? latest.date : ""])]
    .filter(date => date && date <= today && (editing
      ? (!index || date > records[index - 1].date) && (!records[index + 1] || date < records[index + 1].date)
      : !latest || date > latest.date || (legacy && date === latest.date))).sort().reverse();
  const phase = behaviorPhaseAt(records, { x: today, recordedAt: new Date().toISOString() });
  const phaseName = value => value === "intervention" ? "Treatment" : value === "baseline" ? "Baseline" : value || "Unknown";
  mount.innerHTML = `
    <div class="program-report-info">
    <strong>Phase today · ${escapeHtml(phaseName(phase))}</strong>
    <p class="muted">${dates.length ? `Observations from ${dates[0]} to ${dates.at(-1)}` : "No recorded observations"}. Documented observation phases take priority.</p>
    ${records.length ? `<ul>${records.map(record => `<li>${escapeHtml(record.date)} · ${escapeHtml(phaseName(clinicalPhaseOf(record)))}
      ${record.baselineBefore ? " · Earlier unclassified observations count as Baseline" : ""}
      ${record.decidedAt ? " · Saved " + escapeHtml(record.decidedAt.slice(0, 10)) : ""}
      ${!editing && canEditClinical() && !record.effectiveAt && ["baseline", "intervention"].includes(clinicalPhaseOf(record))
        ? `<button type="button" class="secondary-button" data-correct-behavior-phase="${escapeHtml(behaviorId)}" data-decision-id="${escapeHtml(record.id)}">Correct decision</button>` : ""}</li>`).join("")}</ul>` : ""}
    ${editing ? `<strong>Correct ${phaseName(clinicalPhaseOf(editing))} effective ${escapeHtml(editing.date)}</strong>` : ""}
    ${choices.length ? `<div class="button-row">
      <label>Effective date<select data-behavior-phase-date>
        <option value="">Choose a date</option>
        ${choices.map(date => `<option value="${escapeHtml(date)}">${escapeHtml(date)}${date === today ? " (today)" : ""}</option>`).join("")}
      </select></label>
      <label>Clinical decision<select data-behavior-phase-choice>
        <option value="">Choose a phase</option>
        <option value="baseline">Baseline from this date</option>
        <option value="treatment">Treatment from this date · Leave earlier observations unchanged</option>
        ${(editing ? index === 0 : !latest || legacy) ? '<option value="classify">Treatment from this date · Classify earlier unknowns as Baseline</option>' : ""}
      </select></label>
      ${editing ? `<button type="button" class="secondary-button" data-cancel-behavior-phase="${escapeHtml(behaviorId)}">Cancel</button>`
        : `<label><input type="checkbox" data-phase-97155> Document this decision in the 97155 session for ${escapeHtml(currentPlanChangeDate())}</label>`}
      <button type="button" class="secondary-button" data-save-behavior-phase="${escapeHtml(behaviorId)}"
        data-decision-id="${escapeHtml(decisionId)}">${editing ? "Apply correction" : "Save phase"}</button>
    </div>` : '<p class="muted">A new phase must start after the latest decision.</p>'}
    <p role="status" class="form-message" data-behavior-phase-message></p>
    </div>`;
  if (editing) {
    mount.querySelector("[data-behavior-phase-date]").value = editing.date;
    mount.querySelector("[data-behavior-phase-choice]").value = clinicalPhaseOf(editing) === "baseline"
      ? "baseline" : editing.baselineBefore ? "classify" : "treatment";
  }
}

async function handleBehaviorPhaseControl(button, mount = button.closest(".plan-target").querySelector("[data-behavior-phase-editor]")) {
  if (!canEditClinical() || button.disabled) return;
  const behaviorId = button.dataset.manageBehaviorPhase || button.dataset.saveBehaviorPhase
    || button.dataset.correctBehaviorPhase || button.dataset.cancelBehaviorPhase;
  const decisionId = button.dataset.decisionId;
  const clientId = currentClient()?.id;
  const active = () => currentView() === "plan" && currentClient()?.id === clientId && mount.isConnected;
  button.disabled = true;
  try {
    if (button.dataset.manageBehaviorPhase) {
      if (!mount.hidden) {
        mount.hidden = true;
        mount.replaceChildren();
        button.setAttribute("aria-expanded", "false");
        return;
      }
      if (!await ensureClientSessionsLoaded(clientId)) throw new Error(state.sessionsLoadError || "Could not load behavior history.");
      planMessage.textContent = "";
      if (!active()) return;
      renderBehaviorPhaseEditor(mount, behaviorId);
      mount.hidden = false;
      button.setAttribute("aria-expanded", "true");
      return;
    }
    if (button.dataset.correctBehaviorPhase || button.dataset.cancelBehaviorPhase) {
      renderBehaviorPhaseEditor(mount, behaviorId, decisionId);
      return;
    }
    const date = mount.querySelector("[data-behavior-phase-date]").value;
    const choice = mount.querySelector("[data-behavior-phase-choice]").value;
    if (!choice || !date) throw new Error("Choose an effective date and a clinical decision.");
    const baselineBefore = choice === "classify";
    const legacy = graphTreatmentPhaseLine(graphTrendKey("behavior", behaviorId));
    if (!decisionId && legacy && !legacy.hidden && ((date === legacy.date && choice === "baseline") || (baselineBefore && date !== legacy.date))) {
      throw new Error("To classify earlier observations, confirm Treatment on the saved boundary date " + legacy.date + ".");
    }
    const action = choice === "baseline" ? "start-baseline" : "start-treatment";
    const behavior = clientBehaviors().find(item => item.id === behaviorId);
    const decision = baselineBefore ? "Earlier unclassified observations will count as Baseline." : "No retrospective baseline will be applied.";
    const prompt = decisionId ? "Correct the saved decision to" : "Save";
    const audit = decisionId ? "The original decision will remain in audit history." : "Saved decisions are retained.";
    if (!window.confirm(`${prompt} ${choice === "baseline" ? "Baseline" : "Treatment"} for ${behavior.name} from ${date}? ${decision} Documented phases take priority. ${audit}`)) return;
    const updated = await recordGraphPhaseDecision(clientId, {
      graphKey: graphTrendKey("behavior", behaviorId), date, baselineBefore, confirmed: true,
      ...(decisionId ? { action: "correct-decision", decisionId, phase: choice === "baseline" ? "baseline" : "treatment" }
        : { action, sessionContext: mount.querySelector("[data-phase-97155]").checked ? current97155SessionContext() : undefined }),
      timezoneOffset: new Date().getTimezoneOffset()
    });
    replaceClient(updated);
    if (decisionId && currentClient()?.id === clientId) {
      if (currentView() === "graphs") renderCharts();
      if (programGraphModalCanvas.dataset.behaviorChart === behaviorId) openBehaviorGraphModal(behaviorId);
    }
    if (!active()) return;
    renderBehaviorPhaseEditor(mount, behaviorId);
    mount.querySelector("[data-behavior-phase-message]").textContent = decisionId
      ? "Decision corrected. Session records and saved reports are unchanged." : "Phase saved. Session records are unchanged.";
    return true;
  } catch (error) {
    if (active()) (mount.querySelector("[data-behavior-phase-message]") || planMessage).textContent = error.message;
  } finally { button.disabled = false; }
}

function renderPlanBehaviorSection(behaviors) {
  const active = behaviors.filter(behavior => behavior.status !== "inactive");
  const retired = behaviors.filter(behavior => behavior.status === "inactive");
  const row = (behavior, isRetired) => `
    <div class="plan-target plan-behavior-row">
      <input type="text" value="${escapeHtml(behavior.name || "")}" data-behavior-name="${escapeHtml(behavior.id)}" aria-label="Behavior name" ${isRetired ? "readonly" : ""}>
      <span class="muted" ${isRetired ? 'title="Retired — historical data retained"' : ""}>${isRetired ? "Retired" : "Active"}</span>
      <div class="plan-behavior-actions" role="group" aria-label="Actions for ${escapeHtml(behavior.name || "")}">
        <button type="button" class="secondary-button" data-open-plan-behavior-graph="${escapeHtml(behavior.id)}">View graph</button>
        ${canEditClinical() ? `<button type="button" class="secondary-button" data-behavior-objectives="${escapeHtml(behavior.id)}">Objectives</button>
        <button type="button" class="secondary-button" aria-expanded="false" data-manage-behavior-phase="${escapeHtml(behavior.id)}">Manage phases</button>` : ""}
        <button type="button" class="secondary-button" data-set-plan-behavior-status="${escapeHtml(behavior.id)}" data-next-status="${isRetired ? "active" : "inactive"}">${isRetired ? "Reactivate" : "Retire behavior"}</button>
      </div>
      <div data-behavior-phase-editor style="grid-column: 1 / -1" hidden></div>
    </div>`;
  return `
    <section class="plan-program plan-behaviors">
      <div class="plan-domain-heading">
        <h3>Behavior reduction</h3>
        <span>${active.length} active / ${retired.length} retired</span>
      </div>
      <p class="muted">Active behaviors are available for new session collection. Retired behaviors retain their historical data and graphs.</p>
      <div class="button-row"><button type="button" class="secondary-button" data-add-plan-behavior>Add behavior</button></div>
      <div class="plan-target-list">${active.map(behavior => row(behavior, false)).join("") || '<p class="muted">No active behaviors.</p>'}</div>
      ${retired.length ? `<details data-retired-behaviors><summary>Retired behaviors (${retired.length})</summary><div class="plan-target-list">${retired.map(behavior => row(behavior, true)).join("")}</div></details>` : ""}
    </section>`;
}

function renderPlanParentTrainingSection() {
  const goals = currentParentTrainingGoals();
  return `
    <section class="plan-program">
      <div class="plan-domain-heading">
        <h3>Parent training</h3>
        <span>${goals.length} goal${goals.length === 1 ? "" : "s"}</span>
      </div>
      <p class="muted">Manage the caregiver-training goal bank here so 97156 sessions preload the current goals.</p>
      <div class="button-row">
        <button type="button" class="secondary-button" data-add-plan-parent-goal>Add parent goal</button>
      </div>
      <div class="plan-target-list">
        ${goals.length ? goals.map((goal, index) => {
          const review = parentGoalReview(goal);
          const denominator = Math.max(Number(goal.opportunities || 0), Number(goal.independent || 0) + Number(goal.prompted || 0), 1);
          const score = Math.round((Number(goal.independent || 0) / denominator) * 100);
          return `
            <div class="data-row parent-goal-row ${review.className || ""}">
              <label class="parent-goal-main">
                Parent goal
                <input type="text" value="${escapeHtml(goal.goalName || "")}" data-plan-parent-goal="${index}" placeholder="Entire caregiver-training goal">
              </label>
              <div class="parent-goal-controls">
                <label>
                  Target
                  <input type="text" value="${escapeHtml(goal.targetName || "")}" data-plan-parent-target="${index}" placeholder="Caregiver target">
                </label>
                <label>
                  Opportunities
                  <input type="number" value="${Number(goal.opportunities ?? 5)}" min="0" data-plan-parent-opportunities="${index}">
                </label>
                <label>
                  Independent
                  <input type="number" value="${Number(goal.independent ?? 0)}" min="0" data-plan-parent-independent="${index}">
                </label>
                <label>
                  Prompted
                  <input type="number" value="${Number(goal.prompted ?? 0)}" min="0" data-plan-parent-prompted="${index}">
                </label>
                <label>
                  Prompt level
                  <select data-plan-parent-prompt-level="${index}">
                    ${["independent", "gestural", "verbal", "modeling", "physical"].map((level) => `
                      <option value="${level}" ${String(goal.promptLevel || "verbal") === level ? "selected" : ""}>${capitalize(level)}</option>
                    `).join("")}
                  </select>
                </label>
                <div class="metric-pill" data-plan-parent-score="${index}">${score}%</div>
                <button type="button" class="icon-button" data-remove-plan-parent-goal="${index}" aria-label="Remove parent goal">x</button>
              </div>
              <div class="parent-goal-review">${review.message || ""}</div>
            </div>
          `;
        }).join("") : '<p class="muted">No parent training goals added yet.</p>'}
      </div>
    </section>
  `;
}

function targetMatchesPlanTab(target, tab) {
  const status = normalizePlanStatus(target?.status || "active");
  return status === tab;
}

function targetMatchesPlanReviewFilter(program, target) {
  if (!state.activePlanReviewFilter) return true;
  if (state.activePlanReviewFilter === "stagnant") return activeStagnantTarget(program, target);
  return masteryReviewForTarget(program.id, target.id).state === state.activePlanReviewFilter;
}

function filteredTargetsForPlanProgram(program, tab) {
  return (program.targets || []).filter((target) => {
    if (!targetMatchesPlanReviewFilter(program, target)) return false;
    if (state.activePlanReviewFilter) return true;
    return targetMatchesPlanTab(target, tab);
  }).sort((a, b) => {
    const shouldSortByMastery = tab === "mastered" || state.activePlanReviewFilter === "mastered";
    if (!shouldSortByMastery) return 0;
    const aDate = resolvePlanTargetMasteryDate(program, a);
    const bDate = resolvePlanTargetMasteryDate(program, b);
    if (aDate && bDate) return bDate.localeCompare(aDate) || String(a.name || "").localeCompare(String(b.name || ""));
    if (aDate) return -1;
    if (bDate) return 1;
    return String(a.name || "").localeCompare(String(b.name || ""));
  });
}

function programMatchesPlanTab(program, tab) {
  return normalizePlanStatus(program.status || "active") === tab;
}

function programHasPlanContentForTab(program, tab) {
  if (state.activePlanReviewFilter) return filteredTargetsForPlanProgram(program, tab).length > 0;
  return programMatchesPlanTab(program, tab);
}

function renderPlanDomainTabs(groupedPrograms) {
  if (state.activePlanReviewFilter) {
    planDomainTabs.innerHTML = "";
    return;
  }
  if (!groupedPrograms.length) {
    planDomainTabs.innerHTML = "";
    return;
  }
  if (!state.activePlanDomain || !groupedPrograms.some(([domain]) => domain === state.activePlanDomain)) {
    state.activePlanDomain = groupedPrograms[0][0];
  }
  planDomainTabs.innerHTML = groupedPrograms.map(([domain, domainPrograms]) => `
    <button type="button" class="domain-tab ${domain === state.activePlanDomain ? "active" : ""}" data-plan-domain-tab="${escapeHtml(domain)}">
      ${escapeHtml(domain)} (${domainPrograms.length})
    </button>
  `).join("");
  planDomainTabs.querySelectorAll("[data-plan-domain-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      state.activePlanDomain = button.dataset.planDomainTab;
      state.activePlanReviewFilter = "";
      renderPlanReview();
    });
  });
}

function renderHistoricalPhaseControls(program) {
  if (state.historicalPhaseProgramId !== program.id) return `<button type="button" class="secondary-button" data-program-clinical-action="review-history" data-program-id="${escapeHtml(program.id)}">Classify historical data</button>`;
  const dates = program.historicalDates || historicalProgramDates(program.id, currentSessions(), currentClient());
  if (!dates.length) return '<p class="muted">No eligible recorded observations exist for this program.</p>';
  return `<div class="historical-phase-controls">
    <p><strong>Historical phase not established</strong></p>
    <p>This program-level decision applies to every target. Observations will not be changed.</p>
    <button type="button" data-program-clinical-action="classify-historical" data-boundary-mode="first" data-program-id="${escapeHtml(program.id)}">Use first historical date as Baseline</button>
    <p class="muted">${dates.length === 1
      ? "All observations on the historical date will be Baseline. Treatment will begin after that historical date, and future observations will be Treatment."
      : "All observations on the earliest recorded date will be Baseline. Treatment will begin on the next recorded observation date."}</p>
    <label>Treatment start date<select data-history-date>${dates.map(date => `<option value="${date}">${escapeHtml(formatGraphDate(date))}</option>`).join("")}</select></label>
    <p class="muted">All observations on the selected date and afterward will be Treatment. This is a date boundary, including all same-day observations.</p>
    <label><input type="checkbox" data-history-baseline> Explicitly classify observations before this date as Baseline</label>
    <p class="muted">If unchecked, earlier observations remain unclassified.</p>
    <button type="button" data-program-clinical-action="classify-historical" data-boundary-mode="date" data-program-id="${escapeHtml(program.id)}">Choose Treatment start</button>
  </div>`;
}

function renderProgramPhaseControls(program) {
  const records = storedPhaseLinesForGraph(`skill:${program.id}`);
  const date = currentPlanChangeDate();
  // effectiveAt is the server's saved action time. A slightly slower client
  // clock must not hide an already-confirmed transition in the current-phase UI.
  const recordedAt = records.filter(record => record.date <= date && !record.deleted && !record.hidden)
    .reduce((latest, record) => record.effectiveAt > latest ? record.effectiveAt : latest, new Date().toISOString());
  const phase = programPhaseAt(records, {x:date, recordedAt});
  const label = phase === "intervention" ? "Treatment" : phase ? phase.charAt(0).toUpperCase() + phase.slice(1) : "Not established";
  if (program.historicalOnly) return `<div class="program-phase-controls" data-phase-program="${escapeHtml(program.id)}" data-historical-only="true">
    <p><strong>Current Phase: ${escapeHtml(label)}</strong></p>
    ${canEditClinical() && !records.some(record => clinicalPhaseOf(record)) ? renderHistoricalPhaseControls(program) : ""}
  </div>`;
  return `<div class="program-phase-controls" data-phase-program="${escapeHtml(program.id)}">
    <p><strong>Current Phase: ${escapeHtml(label)}</strong></p>
    ${canEditClinical() ? `${!records.some(record => clinicalPhaseOf(record)) ? renderHistoricalPhaseControls(program) : ""}${!phase ? `<button type="button" class="secondary-button" data-program-clinical-action="establish-baseline" data-program-id="${escapeHtml(program.id)}">Establish Baseline going forward</button>` : ""}
    ${phase === "baseline" ? `<button type="button" data-program-clinical-action="start-treatment" data-program-id="${escapeHtml(program.id)}">Start Treatment</button><p class="muted">Collect at least one baseline observation before beginning treatment.</p>` : ""}
    ${phase ? `<div class="inline-fields"><label>97155 ${phase === "baseline" ? "baseline probe" : "observation"} target
      <select data-probe-target>${(program.targets || []).map(target => `<option value="${escapeHtml(target.id)}">${escapeHtml(target.name)}</option>`).join("")}</select></label>
      <label>${program.dataCollectionType === "frequency" ? "Frequency (count)" : "Percent correct (0–100)"}<input data-probe-value type="number" min="0" ${program.dataCollectionType === "frequency" ? 'step="1"' : 'max="100" step="any"'}></label>
      <button type="button" class="secondary-button" data-program-clinical-action="save-observation" data-program-id="${escapeHtml(program.id)}">Save observation</button></div>
      <p class="muted">Saved immediately to this active 97155 session, independently of SOAP generation.</p>` : ""}` : ""}
  </div>`;
}

async function handleProgramClinicalAction(button) {
  if (!canEditClinical() || button.disabled) return;
  const action = button.dataset.programClinicalAction;
  const programId = button.dataset.programId;
  if (action === "review-history") {
    button.disabled = true;
    try {
      if (!button.closest("[data-phase-program]")?.dataset?.historicalOnly) await ensureClientSessionsLoaded(currentClient().id);
      state.historicalPhaseProgramId = programId;
      renderPlanReview();
    } catch (error) { planMessage.textContent = error.message; }
    finally { button.disabled = false; }
    return;
  }
  const section = button.closest("[data-phase-program]");
  const targetId = section?.querySelector("[data-probe-target]")?.value;
  const value = section?.querySelector("[data-probe-value]")?.value;
  const historical = action === "classify-historical" ? {
    boundaryMode:button.dataset.boundaryMode,
    startDate:section?.querySelector("[data-history-date]")?.value,
    baselineBefore:button.dataset.boundaryMode === "date" && Boolean(section?.querySelector("[data-history-baseline]")?.checked),
    confirmed:true
  } : {};
  if (action === "classify-historical" && !window.confirm(historical.boundaryMode === "first"
    ? "Use all observations on the earliest recorded date as Baseline and begin Treatment afterward? No observations will be changed."
    : `Establish Treatment from ${historical.startDate}? Earlier observations ${historical.baselineBefore ? "will be classified as Baseline" : "will remain unclassified"}. No observations will be changed.`)) return;
  if (action === "start-treatment" && !window.confirm("Begin treatment for this program? Future observations will be classified as Treatment until the phase is changed again.")) return;
  if (action === "establish-baseline" && !window.confirm("Establish Baseline for future observations? Existing historical observations will remain unchanged.")) return;
  button.disabled = true;
  try {
    if (!section?.dataset?.historicalOnly) await persistCurrentPlanDraftBefore97155Generation();
    const sessionContext = {...current97155SessionContext({create:true}),
      startTime:bcbaSessionForm.elements.startTime.value, endTime:bcbaSessionForm.elements.endTime.value,
      setting:bcbaSessionForm.elements.setting.value};
    const result = await recordProgramClinicalAction(currentClient().id, programId, {action,targetId,value,sessionContext,...historical});
    replaceClient(result.client);
    syncGraphPhaseLineState(result.client);
    if (result.session) {
      const index = state.sessions.findIndex(session => session.id === result.session.id);
      if (index >= 0) state.sessions[index] = result.session;
      else state.sessions.push(result.session);
    }
    renderPlanReview();
    planMessage.textContent = action === "save-observation" ? "Observation saved. The same 97155 session remains active." : "Program phase saved. The same 97155 session remains active.";
  } catch (error) { planMessage.textContent = error.message; }
  finally { button.disabled = false; }
}

function renderPlanProgram(program, tab = state.activePlanProgramTab) {
  const visibleTargets = filteredTargetsForPlanProgram(program, tab);
  const displayedProgramStatus = normalizePlanStatus(program.status || "active");
  return `
    <section class="plan-program">
      ${renderProgramPhaseControls(program)}
      <div class="plan-program-heading">
        <label>
          Program
          <input type="text" value="${escapeHtml(program.name)}" data-program-name="${program.id}" aria-label="Program name">
        </label>
        <label>
          Domain
          <select data-program-domain="${program.id}" aria-label="${program.name} domain">
            ${clientDomains().map((domain) => `
              <option value="${escapeHtml(domain)}" ${program.domain === domain ? "selected" : ""}>${escapeHtml(domain)}</option>
            `).join("")}
          </select>
        </label>
        <label>
          Goal status
          <select data-plan-program-status="${program.id}" aria-label="${program.name} goal status">
            ${["active", "paused", "mastered"].map((status) => `
              <option value="${status}" ${displayedProgramStatus === status ? "selected" : ""}>${status === "paused" ? "on hold" : status}</option>
            `).join("")}
          </select>
        </label>
        <label>
          Data collection
          <select data-program-collection-type="${program.id}" aria-label="${program.name} data collection type">
            <option value="percent_correct" ${normalizeSkillDataCollectionType(program.dataCollectionType) === "percent_correct" ? "selected" : ""}>Percent Correct</option>
            <option value="frequency" ${normalizeSkillDataCollectionType(program.dataCollectionType) === "frequency" ? "selected" : ""}>Frequency</option>
          </select>
        </label>
        <div class="plan-program-actions">
          <button type="button" class="secondary-button" data-open-plan-graph="${program.id}">View graph</button>
          <button type="button" class="secondary-button" data-add-target="${program.id}" ${state.pendingTargetAdds?.[program.id] ? "disabled" : ""}>Add target</button>
        </div>
      </div>
      <label>
        Objective
        <textarea rows="3" data-program-objective="${program.id}" aria-label="${program.name} objective">${escapeHtml(program.objective || "")}</textarea>
      </label>
      <div class="plan-target-list">
        ${visibleTargets.length ? visibleTargets.map((target) => {
          const targetStatus = normalizePlanStatus(target.status || "active");
          const masteryDate = targetStatus === "mastered" ? resolvePlanTargetMasteryDate(program, target) : "";
          return `
          <div class="plan-target ${masteryReviewClass(program, target)}" data-review-state="${escapeHtml(masteryReviewForTarget(program.id, target.id).state)}" data-target-anchor="${escapeHtml(program.id)}:${escapeHtml(target.id)}">
            <label>
              Target
              <input type="text" value="${escapeHtml(target.name)}" data-target-name="${program.id}:${target.id}" aria-label="Target name">
            </label>
            <label>
              Status
              <select data-plan-program="${program.id}" data-plan-target="${target.id}" aria-label="${target.name} status">
                ${["active", "paused", "mastered"].map((status) => `
                  <option value="${status}" ${normalizePlanStatus(target.status || "active") === status ? "selected" : ""}>${status === "paused" ? "on hold" : status}</option>
                `).join("")}
              </select>
            </label>
            <label>
              BCBA note
              <input type="text" value="${escapeHtml(target.note || "")}" data-target-note="${program.id}:${target.id}" placeholder="Optional">
            </label>
            ${targetStatus === "mastered" ? `<div class="muted">Mastered: ${escapeHtml(formatMasteryDate(masteryDate))}</div>` : ""}
            ${renderMasteryReviewHint(program, target)}
          </div>
        `;
        }).join("") : '<p class="muted">No targets in this status view.</p>'}
      </div>
    </section>
  `;
}

function renderMasteryReviewHint(program, target) {
  const review = masteryReviewForTarget(program.id, target.id);
  if (review.state === "none") return "";
  if (review.state === "mastered") {
    return `
      <div class="mastery-review-hint mastery-review-hint-mastered">
        <strong>Already mastered</strong>
        <span>${escapeHtml(target.name)} is already marked mastered in the treatment plan.</span>
      </div>
    `;
  }
  if (review.state === "ready") {
    return `
      <div class="mastery-review-hint mastery-review-hint-ready">
        <strong>Ready for mastery review</strong>
        <span>${escapeHtml(target.name)} met ${review.threshold}%+ for ${review.consecutiveSessions} consecutive sessions (${review.matchedDates.map(formatDate).join(", ")}).</span>
      </div>
    `;
  }
  if (review.state === "stagnant") {
    return `
      <div class="mastery-review-hint mastery-review-hint-stagnant">
        <strong>Stagnant target</strong>
        <span>${escapeHtml(target.name)} showed less than ${review.stagnantMinimumGain}% improvement across ${review.stagnantConsecutiveSessions} sessions (${review.previewScores.join("%, ")}%). Consider revising or placing on hold.</span>
      </div>
    `;
  }
  return `
    <div class="mastery-review-hint mastery-review-hint-close">
      <strong>Close to mastery</strong>
      <span>${escapeHtml(target.name)} is trending near the mastery rule (${review.previewScores.join("%, ")}% across recent sessions).</span>
    </div>
  `;
}

function masteryReviewClass(program, target) {
  const review = masteryReviewForTarget(program.id, target.id);
  return {
    mastered: "mastered-target",
    ready: "mastery-ready-target",
    stagnant: "stagnant-target",
    close: "mastery-close-target",
    none: ""
  }[review.state] || "";
}

async function handleAddProgram(event) {
  event.preventDefault();
  const name = addProgramForm.elements.programName.value.trim();
  if (!name) return;
  const programs = structuredClone(clientPrograms());
  programs.push({
    id: slugify(name, "program", programs.map((program) => program.id)),
    name,
    domain: addProgramForm.elements.programDomain.value || clientDomains()[0],
    status: "active",
    objective: "",
    dataCollectionType: "percent_correct",
    targets: []
  });
  addProgramForm.reset();
  await savePlan(programs, clientBehaviors(), {
    type: "program-added",
    domain: programs[programs.length - 1].domain,
    programId: programs[programs.length - 1].id,
    programName: name
  });
  syncGraphPhaseLineState(currentClient());
}

async function handleAddDomain() {
  const name = window.prompt("Domain name");
  if (!name?.trim()) return;
  const { programs, behaviors } = currentPlanDraft();
  const domains = [...clientDomains()];
  if (domains.some((domain) => domain.toLowerCase() === name.trim().toLowerCase())) {
    planMessage.textContent = "That domain already exists.";
    return;
  }
  domains.push(name.trim());
  await savePlan(programs, behaviors, {
    type: "domain-added",
    domain: name.trim()
  }, currentClient()?.note97155 || "", domains);
  state.activePlanDomain = name.trim();
  state.activeDomain = name.trim();
  planMessage.textContent = "Domain added.";
}

async function handleDeleteDomain() {
  const domain = state.activePlanDomain;
  if (!domain) {
    planMessage.textContent = "Select a domain before deleting it.";
    return;
  }
  const { programs, behaviors } = currentPlanDraft();
  const programsInDomain = programs.filter((program) => (program.domain || clientDomains()[0]) === domain);
  if (programsInDomain.length) {
    planMessage.textContent = `Move all ${programsInDomain.length} program${programsInDomain.length === 1 ? "" : "s"} out of ${domain} before deleting the domain.`;
    return;
  }
  if (!window.confirm(`Delete the ${domain} domain? This only removes the empty domain shell.`)) return;
  const remainingDomains = clientDomains().filter((item) => item !== domain);
  state.activePlanDomain = remainingDomains[0] || "";
  state.activeDomain = remainingDomains[0] || "";
  await savePlan(programs, behaviors, {
    type: "domain-removed",
    domain
  }, currentClient()?.note97155 || "", remainingDomains, clientRbtPerformanceAreas(), currentClient()?.note97151 || "");
  planMessage.textContent = "Domain removed.";
}

async function handlePlanClick(event) {
  const objectives = event.target.closest("[data-behavior-objectives]");
  if (objectives && canEditClinical()) {
    const clientId = currentClient()?.id;
    const id = objectives.dataset.behaviorObjectives;
    const behavior = clientBehaviors().find(item => item.id === id);
    if (!clientId || !behavior) return;
    const today = dateInputValue();
    objectives.disabled = true;
    const loaded = await ensureClientSessionsLoaded(clientId);
    objectives.disabled = false;
    if (currentClient()?.id !== clientId || currentView() !== "plan") return;
    const config = () => graphPhaseConfig(graphTrendKey("behavior", id));
    const history = () => currentClient()?.id === clientId && hasFullClientSessions(clientId) && !state.sessionsLoadedHasMore
      ? currentSessions() : null;
    const sessions = loaded && history();
    const candidateFor = measure => {
      const records = history();
      return records && objectiveBaselineCandidate(records, clientId, id, config(), today, measure);
    };
    return openObjectiveEditor(behavior, {
      hasImports: () => history()?.some(session => session.behaviors?.some(entry => entry.behaviorId === id
        && entry.historicalImportBatchId && entry.historicalImportMeasurementType === "percentage")),
      async correctImports(approval) {
        if (currentClient()?.id !== clientId || currentView() !== "plan") throw new Error("Reopen the original plan.");
        const result = await historicalMeasurementCorrection(clientId, id, approval);
        if (!approval) return result;
        const refreshed = currentClient()?.id === clientId && await ensureClientSessionsLoaded(clientId, { force: true });
        return { ...result, refreshed: Boolean(refreshed && history()) };
      },
      escapeHtml, cryptoId, today, candidateFor, canVerify: state.currentUser.role === "bcba",
      treatmentDate: () => treatmentStart(config(), today),
      renderPhases: sessions && (mount => renderBehaviorPhaseEditor(mount, id)),
      handlePhase: (button, mount) => {
        if (currentClient()?.id !== clientId || currentView() !== "plan") return;
        return handleBehaviorPhaseControl(button, mount);
      },
      evaluate(plan) {
        return objectiveSchedule({ ...behavior, reductionObjectives: plan }, history(), { id: clientId },
          graphPhaseConfig(graphTrendKey("behavior", id)), dateInputValue()).evaluations;
      },
      async save(edit) {
        if (state.planSavePromise) await state.planSavePromise;
        if (currentClient()?.id !== clientId) throw new Error("Reopen the original client’s plan.");
        const { programs, behaviors } = currentPlanDraft();
        const target = behaviors.find(item => item.id === id);
        if (!target) throw new Error("Reload the plan before saving.");
        target.objectiveEdit = edit;
        await trackPlanSave(savePlan(programs, behaviors, {
          type: "behavior-objectives-updated", behaviorId: id, behaviorName: target.name
        }));
        if (edit.rows.some(row => row.confirmed) && currentClient()?.id === clientId && currentView() === "plan") {
          document.querySelector(`[data-behavior-objectives="${CSS.escape(id)}"]`)?.click();
        }
      }
    });
  }
  const phaseButton = event.target.closest("[data-manage-behavior-phase], [data-save-behavior-phase], [data-correct-behavior-phase], [data-cancel-behavior-phase]");
  if (phaseButton) return handleBehaviorPhaseControl(phaseButton);
  const clinicalAction = event.target.closest("[data-program-clinical-action]");
  if (clinicalAction) { await handleProgramClinicalAction(clinicalAction); return; }
  const reviewJump = event.target.closest("[data-review-jump]");
  if (reviewJump) {
    jumpToReviewState(reviewJump.dataset.reviewJump);
    return;
  }
  const historicalGraph = event.target.closest("[data-open-historical-graph]");
  const graphButton = historicalGraph || event.target.closest("[data-open-plan-graph]");
  if (graphButton) {
    if (graphButton.disabled) return;
    const clientId = currentClient()?.id;
    if (!clientId) return;
    graphButton.disabled = true;
    planMessage.textContent = "Loading program graph…";
    try {
      const loaded = await ensureClientSessionsLoaded(clientId);
      if (currentView() !== "plan" || currentClient()?.id !== clientId) return;
      if (state.sessionsLoadError) throw new Error(state.sessionsLoadError);
      planMessage.textContent = "";
      if (!loaded) return;
      if (historicalGraph) openProgramGraphModal(graphButton.dataset.openHistoricalGraph, true);
      else openProgramGraphModal(graphButton.dataset.openPlanGraph);
    } catch (error) {
      if (currentClient()?.id === clientId) planMessage.textContent = error.message || "We couldn't load program graph data.";
    } finally { graphButton.disabled = false; }
    return;
  }
  const openBehaviorGraph = event.target.closest("[data-open-plan-behavior-graph]");
  if (openBehaviorGraph) {
    const clientId = currentClient()?.id;
    if (await ensureClientSessionsLoaded(clientId) && currentClient()?.id === clientId && currentView() === "plan") {
      openBehaviorGraphModal(openBehaviorGraph.dataset.openPlanBehaviorGraph);
    } else if (currentClient()?.id === clientId && state.sessionsLoadError) planMessage.textContent = state.sessionsLoadError;
    return;
  }
  const addBehavior = event.target.closest("[data-add-plan-behavior]");
  if (addBehavior) {
    const name = window.prompt("Behavior name");
    if (!name?.trim()) return;
    const { programs, behaviors } = currentPlanDraft();
    const retiredMatch = behaviors.find(behavior => behavior.status === "inactive"
      && behavior.name.trim().toLowerCase() === name.trim().toLowerCase());
    if (retiredMatch) {
      planMessage.textContent = `A retired behavior named "${retiredMatch.name}" already exists. Use Reactivate in Retired behaviors to resume that record. For a genuinely different behavior, use a distinct descriptive name.`;
      const retiredSection = planReview.querySelector("[data-retired-behaviors]");
      if (retiredSection) retiredSection.open = true;
      return;
    }
    const newBehavior = {
      id: slugify(name, "behavior", behaviors.map((behavior) => behavior.id)),
      name: name.trim(),
      status: "active"
    };
    behaviors.push(newBehavior);
    await savePlan(programs, behaviors, {
      type: "behavior-added",
      behaviorId: newBehavior.id,
      behaviorName: newBehavior.name,
      targetName: newBehavior.name
    });
    return;
  }
  const behaviorStatus = event.target.closest("[data-set-plan-behavior-status]");
  if (behaviorStatus) {
    const { programs, behaviors } = currentPlanDraft();
    const target = behaviors.find(behavior => behavior.id === behaviorStatus.dataset.setPlanBehaviorStatus);
    const nextStatus = behaviorStatus.dataset.nextStatus;
    if (!target || !["active", "inactive"].includes(nextStatus)) return;
    const previousStatus = target.status === "inactive" ? "inactive" : "active";
    if (previousStatus === nextStatus) return;
    if (nextStatus === "inactive" && !window.confirm(`Retire ${target.name}? This removes it from new data collection while preserving its historical observations, graphs, and reports. You can reactivate the same behavior later.`)) return;
    target.status = nextStatus;
    await trackPlanSave(savePlan(programs, behaviors, {
      type: "behavior-status-changed",
      behaviorId: target.id,
      behaviorName: target.name,
      targetName: target.name,
      fromStatus: previousStatus,
      toStatus: nextStatus
    }));
    planMessage.textContent = nextStatus === "inactive" ? "Behavior retired. Historical data retained." : "Behavior reactivated for new collection.";
    return;
  }
  const addParentGoal = event.target.closest("[data-add-plan-parent-goal]");
  if (addParentGoal) {
    const goals = currentPlanParentGoalsDraft();
    goals.push(normalizeParentGoal({
      goalName: "",
      targetName: "",
      opportunities: 5,
      independent: 0,
      prompted: 0,
      promptLevel: "verbal"
    }));
    await savePlanParentTrainingGoals(goals, "Parent training goal added.");
    return;
  }
  const removeParentGoal = event.target.closest("[data-remove-plan-parent-goal]");
  if (removeParentGoal) {
    const goals = currentPlanParentGoalsDraft();
    const index = Number(removeParentGoal.dataset.removePlanParentGoal);
    const target = goals[index];
    if (!target) return;
    if (!window.confirm(`Remove ${target.goalName || target.targetName || "this parent goal"}?`)) return;
    goals.splice(index, 1);
    await savePlanParentTrainingGoals(goals, "Parent training goal removed.");
    return;
  }
  const addTarget = event.target.closest("[data-add-target]");
  if (!addTarget || addTarget.disabled) return;
  const programId = addTarget.dataset.addTarget;
  state.pendingTargetAdds ||= {};
  if (state.pendingTargetAdds[programId]) return;
  const name = window.prompt("Target name");
  if (!name?.trim()) return;
  const clientId = currentClient()?.id;
  state.pendingTargetAdds[programId] = true;
  addTarget.disabled = true;
  try {
    if (state.planSavePromise) await state.planSavePromise;
    if (currentClient()?.id !== clientId) return;
    const { programs, behaviors } = currentPlanDraft();
    const program = programs.find(item => item.id === programId);
    if (!program) return;
    program.targets = program.targets || [];
    const newTarget = {
      id: slugify(name, "target", program.targets.map(target => target.id)),
      name: name.trim(), status: "active", dateAdded: dateInputValue(), maintenanceDate: "", note: ""
    };
    program.targets.push(newTarget);
    await trackPlanSave(savePlan(programs, behaviors, {
      type: "target-added", domain: program.domain, programId: program.id,
      programName: program.name, targetId: newTarget.id, targetName: newTarget.name, toStatus: "active"
    }));
    if (currentClient()?.id === clientId) {
      // A newly active target does not match hold/mastery or review-only filters.
      state.activePlanProgramTab = "active";
      state.activePlanReviewFilter = "";
      state.activePlanDomain = program.domain || clientDomains()[0];
      renderPlanReview();
      planMessage.textContent = `Target "${newTarget.name}" saved.`;
    }
  } catch (error) { planMessage.textContent = error.message; }
  finally {
    delete state.pendingTargetAdds[programId];
    addTarget.disabled = false;
    if (currentClient()?.id === clientId) renderPlanReview();
  }
}

function jumpToReviewState(stateValue) {
  const matches = clientPrograms().flatMap((program) => (
    (program.targets || []).filter(target => stateValue !== "stagnant" || activeStagnantTarget(program, target)).map((target) => ({
      domain: program.domain || clientDomains()[0],
      programId: program.id,
      targetId: target.id,
      state: masteryReviewForTarget(program.id, target.id).state,
      statusTab: normalizePlanStatus(target.status || "active")
    }))
  )).filter((item) => item.state === stateValue);

  if (!matches.length) {
    planMessage.textContent = `No ${stateValue} targets right now.`;
    return;
  }

  state.activePlanReviewFilter = state.activePlanReviewFilter === stateValue ? "" : stateValue;
  const filteredMatches = state.activePlanReviewFilter
    ? matches.filter((item) => item.state === state.activePlanReviewFilter)
    : matches;
  const match = filteredMatches.find((item) => item.domain === state.activePlanDomain) || filteredMatches[0];
  if (state.activePlanReviewFilter && match) {
    state.activePlanDomain = match.domain;
  }
  renderPlanReview();
  if (state.activePlanReviewFilter && match) {
    const target = planReview.querySelector(`[data-target-anchor="${match.programId}:${match.targetId}"]`);
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "center" });
      target.classList.add("plan-target-focus");
      window.setTimeout(() => target.classList.remove("plan-target-focus"), 1400);
    }
  }
}

function handleProgramGraphModalClick(event) {
  if (event.target.closest("[data-close-program-graph]")) {
    closeProgramGraphModal();
  }
}

function openProgramGraphModal(programId, historicalOnly = false, selection = { preset: "all", startDate: "", endDate: "" }) {
  const program = (historicalOnly ? historicalProgramsForPlan() : clientPrograms()).find((item) => item.id === programId);
  if (!program) return;
  const range = behaviorGraphRange(selection.preset, selection);
  const chart = buildProgramSkillChart(program, skillGraphSessions(range));
  const chartSettings = skillChartSettings(chart);
  const graphKey = graphTrendKey("skill", programId);
  const phaseConfig = graphPhaseConfig(graphKey, chart.series, masteryMarkersForProgram(program.id));
  delete programGraphModalCanvas.dataset.behaviorChart;
  if (programGraphModalAnalysis) programGraphModalAnalysis.innerHTML = "";
  programGraphModalCanvas.dataset.programChart = programId;
  programGraphModalTitle.textContent = program.name;
  programGraphModalSubtitle.textContent = `${program.domain || "General"} · ${graphDisplayRangeLabel(range)}${chart.series.length ? ` - ${chart.series.length} target graph${chart.series.length === 1 ? "" : "s"}` : ""}`;
  programGraphModalCanvas.classList.remove("hidden");
  programGraphModalCanvas.parentElement?.querySelectorAll("[data-behavior-measurement-panel]").forEach(node => node.remove());
  programGraphModal.classList.remove("hidden");
  programGraphModal.setAttribute("aria-hidden", "false");
  programGraphModal.querySelector(".skill-measurement-controls")?.remove();
  programGraphModalCanvas.insertAdjacentHTML("beforebegin", `<div class="skill-measurement-controls"><div data-plan-graph-range></div>${renderSkillMeasurementControl(chart)}</div>`);
  const redraw = () => openProgramGraphModal(programId, historicalOnly, selection);
  bindGraphRangePicker(programGraphModal.querySelector("[data-plan-graph-range]"), "plan-graph-range-preset", selection, range, (field, value) => {
    selection[field] = value;
    redraw();
  });
  bindSkillMeasurementControls(programGraphModal, redraw);
  requestAnimationFrame(() => {
    if (programGraphModalCanvas.dataset.programChart !== programId) return;
    drawLineChart(programGraphModalCanvas, chart.series, {
      ...chartSettings,
      phaseMarkers: phaseConfig.phaseMarkers,
      treatmentPhaseLine: phaseConfig.treatmentPhaseLine,
      graphType: "skill",
      showTrendLine: trendLineEnabled(graphKey)
    });
    if (programGraphModalLegend) {
      programGraphModalLegend.innerHTML = renderGraphLegendMarkup(chart.series, {
        showTrendLine: trendLineEnabled(graphKey), graphKey
      });
    }
    if (programGraphModalAnalysis) {
      if (chartSettings.mode !== "percent_correct") {
        programGraphModalAnalysis.innerHTML = '<p class="muted">Frequency observations are shown as raw counts.</p>';
        return;
      }
      programGraphModalAnalysis.innerHTML = renderGraphAnalysisMarkup(
        buildGraphAnalysis(chart.series, {
          graphType: "skill",
          phaseMarkers: phaseConfig.phaseMarkers,
          treatmentPhaseLine: phaseConfig.treatmentPhaseLine
        }),
        graphKey,
        { reportField: "progressSummary" }
      );
    }
  });
}

function buildBehaviorChart(behaviorId, sessions) {
  const behavior = clientBehaviors().find((item) => item.id === behaviorId);
  if (!behavior) return null;
  return { behavior, series: behaviorChartSeries(sessions, [behavior]) };
}

function latestSessionDate(sessions = []) {
  return (sessions || []).reduce((latest, session) => (
    !latest || session.date > latest ? session.date : latest
  ), "");
}

function shiftIsoDate(date, offsetDays) {
  if (!date) return "";
  const value = new Date(`${date}T00:00:00`);
  value.setUTCDate(value.getUTCDate() + offsetDays);
  return value.toISOString().slice(0, 10);
}

function currentAuthorizationRange() {
  const authorization = currentClient()?.profile?.authorization || {};
  return {
    startDate: authorization.startDate || "",
    endDate: authorization.endDate || ""
  };
}

function currentClientSessionSummary(clientId = currentClient()?.id) {
  return state.clientSessionSummaries?.[clientId] || {
    count: state.clientSessionCounts?.[clientId] || 0,
    firstDate: "",
    lastDate: ""
  };
}

function resolvedBehaviorGraphRangePreset() {
  if (state.behaviorGraphRangePreset !== "default") return state.behaviorGraphRangePreset;
  const authorization = currentAuthorizationRange();
  return authorization.startDate && authorization.endDate ? "authorization" : "last90";
}

function behaviorGraphRangeLabel(preset) {
  return {
    last30: "Last 30 days",
    last60: "Last 60 days",
    last90: "Last 90 days",
    last6months: "Last 6 months",
    last12months: "Last 12 months",
    authorization: "Authorization period",
    all: "All data",
    custom: "Custom date range"
  }[preset] || "Selected date range";
}

function behaviorGraphRange(preset = resolvedBehaviorGraphRangePreset(), custom = { startDate: state.behaviorGraphCustomStart, endDate: state.behaviorGraphCustomEnd }) {
  if (preset === "all") return { preset, startDate: "", endDate: "", label: "All data" };
  if (preset === "authorization") {
    const authorization = currentAuthorizationRange();
    return {
      preset,
      startDate: authorization.startDate || "",
      endDate: authorization.endDate || "",
      label: "Authorization period"
    };
  }
  if (preset === "custom") {
    return {
      preset,
      startDate: custom.startDate || "",
      endDate: custom.endDate || "",
      label: "Custom date range"
    };
  }
  const lastDate = latestSessionDate(currentSessions()) || currentClientSessionSummary().lastDate;
  if (!lastDate) return { preset, startDate: "", endDate: "", label: behaviorGraphRangeLabel(preset) };
  const days = {
    last30: 30,
    last60: 60,
    last90: 90,
    last6months: 183,
    last12months: 365
  }[preset] || 90;
  return {
    preset,
    startDate: shiftIsoDate(lastDate, -(days - 1)),
    endDate: lastDate,
    label: behaviorGraphRangeLabel(preset)
  };
}

function skillGraphRange() {
  return behaviorGraphRange(state.behaviorGraphRangePreset === "default" ? "all" : state.behaviorGraphRangePreset);
}

function graphDisplayRangeLabel(range) {
  const dates = [range.startDate, range.endDate].filter(Boolean);
  if (dates.length === 2) return `${range.label} · ${dates.join(" – ")}`;
  if (range.startDate) return `${range.label} · From ${range.startDate}`;
  if (range.endDate) return `${range.label} · Through ${range.endDate}`;
  return range.label;
}

function skillGraphSessions(range = skillGraphRange()) {
  if (!hasFullClientSessions(state.activeClientId)) return [];
  return filterSessionsByGraphRange(currentSessions().slice().reverse(), range);
}

function sessionsWithinRange(sessions, range) {
  return (sessions || []).filter((session) => (
    (!range.startDate || session.date >= range.startDate)
    && (!range.endDate || session.date <= range.endDate)
  ));
}

function anySeriesDataBeforeRange(series = [], startDate = "") {
  if (!startDate) return false;
  return (series || []).some((entry) => (
    (entry.points || []).some((point) => point.x < startDate)
    && (entry.points || []).some((point) => point.x >= startDate)
  ));
}

function visibleBehaviorIds() {
  return clientBehaviors()
    .filter((behavior) => state.hiddenBehaviorSeries[behavior.id] !== true)
    .map((behavior) => behavior.id);
}

function openBehaviorGraphModal(behaviorId) {
  const chart = buildBehaviorChart(behaviorId, currentSessions().slice().reverse());
  if (!chart) return;
  const graphKey = graphTrendKey("behavior", behaviorId);
  const phaseConfig = graphPhaseConfig(graphKey, chart.series);
  delete programGraphModalCanvas.dataset.programChart;
  programGraphModalCanvas.dataset.behaviorChart = behaviorId;
  if (programGraphModalAnalysis) programGraphModalAnalysis.innerHTML = "";
  programGraphModalTitle.textContent = chart.behavior.name;
  const measurement = behaviorMeasurementGate(chart.series).type;
  programGraphModalSubtitle.textContent = measurement ? `Behavior reduction - ${behaviorMeasurementLabel(measurement)}` : "Behavior reduction";
  programGraphModal.querySelector(".skill-measurement-controls")?.remove();
  programGraphModal.classList.remove("hidden");
  programGraphModal.setAttribute("aria-hidden", "false");
  requestAnimationFrame(() => {
    if (programGraphModalCanvas.dataset.behaviorChart !== behaviorId) return;
    drawBehaviorMeasurementChart(programGraphModalCanvas, chart.series, {
      objectiveBehavior: chart.behavior,
      yStep: 1,
      yLabel: "frequency",
      emptyMessage: "No behavior data for this behavior",
      phaseMarkers: phaseConfig.phaseMarkers,
      treatmentPhaseLine: phaseConfig.treatmentPhaseLine,
      graphType: "behavior",
      showTrendLine: trendLineEnabled(graphKey)
    });
    if (programGraphModalLegend) {
      programGraphModalLegend.innerHTML = renderBehaviorGraphLegendMarkup(chart.series, {
        showTrendLine: trendLineEnabled(graphKey), graphKey
      });
    }
    if (programGraphModalAnalysis) {
      programGraphModalAnalysis.innerHTML = renderGraphAnalysisMarkup(
        buildBehaviorMeasurementAnalysis(chart.series, {
          graphType: "behavior",
          phaseMarkers: phaseConfig.phaseMarkers,
          treatmentPhaseLine: phaseConfig.treatmentPhaseLine
        }),
        graphKey,
        { reportField: "progressSummary" }
      ) + renderCustomPhaseLineManager(graphKey, chart.series);
    }
  });
}

function closeProgramGraphModal() {
  delete programGraphModalCanvas.dataset.behaviorChart;
  delete programGraphModalCanvas.dataset.programChart;
  programGraphModal.classList.add("hidden");
  programGraphModal.setAttribute("aria-hidden", "true");
  if (programGraphModalLegend) programGraphModalLegend.innerHTML = "";
  if (programGraphModalAnalysis) programGraphModalAnalysis.innerHTML = "";
}

function planDraftChangeLogEntries(previousPrograms = [], nextPrograms = [], previousBehaviors = [], nextBehaviors = []) {
  const entries = [];
  nextPrograms.forEach((program) => {
    const previous = previousPrograms.find((item) => item.id === program.id);
    if (!previous) return;
    if (String(previous.name || "") !== String(program.name || "")) {
      entries.push({
        type: "program-modified",
        domain: program.domain,
        programId: program.id,
        programName: program.name,
        field: "name",
        fromValue: previous.name || "",
        toValue: program.name || ""
      });
    }
    if (String(previous.objective || "") !== String(program.objective || "")) {
      entries.push({
        type: "program-modified",
        domain: program.domain,
        programId: program.id,
        programName: program.name,
        field: "objective",
        fromValue: previous.objective || "",
        toValue: program.objective || ""
      });
    }
    (program.targets || []).forEach((target) => {
      const previousTarget = (previous.targets || []).find((item) => item.id === target.id);
      if (!previousTarget) return;
      if (String(previousTarget.name || "") !== String(target.name || "")) {
        entries.push({
          type: "target-modified",
          domain: program.domain,
          programId: program.id,
          programName: program.name,
          targetId: target.id,
          targetName: target.name,
          field: "name",
          fromValue: previousTarget.name || "",
          toValue: target.name || ""
        });
      }
      if (String(previousTarget.note || "") !== String(target.note || "")) {
        entries.push({
          type: "target-modified",
          domain: program.domain,
          programId: program.id,
          programName: program.name,
          targetId: target.id,
          targetName: target.name,
          field: "BCBA note",
          fromValue: previousTarget.note || "",
          toValue: target.note || ""
        });
      }
    });
  });
  nextBehaviors.forEach((behavior) => {
    const previous = previousBehaviors.find((item) => item.id === behavior.id);
    if (!previous) return;
    if (String(previous.name || "") !== String(behavior.name || "")) {
      entries.push({
        type: "behavior-modified",
        behaviorId: behavior.id,
        behaviorName: behavior.name,
        targetName: behavior.name,
        field: "name",
        fromValue: previous.name || "",
        toValue: behavior.name || ""
      });
    }
  });
  return entries;
}

async function trackPlanSave(promise) {
  state.planSavePromise = promise;
  try {
    return await promise;
  } finally {
    if (state.planSavePromise === promise) {
      state.planSavePromise = null;
    }
  }
}

async function handlePlanTextEdit(event) {
  const input = event.target;
  const { programs, behaviors } = currentPlanDraft();
  if (
    input.dataset.planParentGoal !== undefined
    || input.dataset.planParentTarget !== undefined
    || input.dataset.planParentOpportunities !== undefined
    || input.dataset.planParentIndependent !== undefined
    || input.dataset.planParentPrompted !== undefined
    || input.dataset.planParentPromptLevel !== undefined
  ) {
    await savePlanParentTrainingGoals(currentPlanParentGoalsDraft());
    return;
  }
  if (input.dataset.programName) {
    const program = programs.find((item) => item.id === input.dataset.programName);
    if (program && input.value.trim()) program.name = input.value.trim();
  }
  if (input.dataset.programObjective) {
    const program = programs.find((item) => item.id === input.dataset.programObjective);
    if (program) program.objective = input.value.trim();
  }
  if (input.dataset.programCollectionType) {
    const program = programs.find((item) => item.id === input.dataset.programCollectionType);
    if (program) program.dataCollectionType = normalizeSkillDataCollectionType(input.value);
  }
  if (input.dataset.targetName) {
    const [programId, targetId] = input.dataset.targetName.split(":");
    const target = programs.find((item) => item.id === programId)?.targets?.find((item) => item.id === targetId);
    if (target && input.value.trim()) target.name = input.value.trim();
  }
  if (input.dataset.targetNote) {
    const [programId, targetId] = input.dataset.targetNote.split(":");
    const target = programs.find((item) => item.id === programId)?.targets?.find((item) => item.id === targetId);
    if (target) target.note = input.value.trim();
  }
  if (input.dataset.behaviorName) {
    const behavior = behaviors.find((item) => item.id === input.dataset.behaviorName);
    if (behavior && input.value.trim()) {
      behavior.name = input.value.trim();
    }
  }
  await trackPlanSave(savePlan(programs, behaviors, planDraftChangeLogEntries(clientPrograms(), programs, clientBehaviors(), behaviors)));
}

async function handleProgramDomainChange(event) {
  const { programs, behaviors } = currentPlanDraft();
  const program = programs.find((item) => item.id === event.target.dataset.programDomain);
  if (!program) return;
  const previousProgram = clientPrograms().find((item) => item.id === program.id);
  program.domain = event.target.value;
  await savePlan(programs, behaviors, previousProgram?.domain !== program.domain ? {
    type: "program-modified",
    domain: program.domain,
    programId: program.id,
    programName: program.name,
    field: "domain",
    fromValue: previousProgram?.domain || "",
    toValue: program.domain
  } : null);
}

async function handlePlanStatusChange(event) {
  const behaviorControl = event.target.closest("[data-behavior-status]");
  if (behaviorControl) {
    const { programs, behaviors } = currentPlanDraft();
    const behavior = behaviors.find((item) => item.id === behaviorControl.dataset.behaviorStatus);
    if (!behavior) return;
    const previousStatus = clientBehaviors().find((item) => item.id === behavior.id)?.status || "active";
    behavior.status = behaviorControl.value;
    await trackPlanSave(savePlan(programs, behaviors, previousStatus !== behavior.status ? {
      type: "behavior-status-changed",
      behaviorId: behavior.id,
      behaviorName: behavior.name,
      targetName: behavior.name,
      fromStatus: previousStatus,
      toStatus: behavior.status
    } : null));
    return;
  }
  const programControl = event.target.closest("[data-plan-program-status]");
  if (programControl) {
    const { programs, behaviors } = currentPlanDraft();
    const program = programs.find((item) => item.id === programControl.dataset.planProgramStatus);
    if (!program) return;
    const previousProgram = clientPrograms().find((item) => item.id === program.id);
    const previousStatus = normalizePlanStatus(previousProgram?.status || "active");
    program.status = programControl.value;
    if (programControl.value === "mastered") {
      const transitionDate = currentPlanChangeDate();
      (program.targets || []).forEach((target) => {
        if (normalizePlanStatus(target.status || "active") !== "paused") {
          if (normalizePlanStatus(target.status) !== "mastered" && !explicitPlanMasteryDate(target)) {
            target.maintenanceDate = transitionDate;
          }
          target.status = "mastered";
        }
      });
      if (previousStatus !== "mastered" && !explicitPlanMasteryDate(program)) {
        program.masteredDate = transitionDate;
      }
    } else if (programControl.value === "paused") {
      (program.targets || []).forEach((target) => {
        if (normalizePlanStatus(target.status || "active") !== "mastered") {
          target.status = "paused";
        }
      });
    }
    try {
      await trackPlanSave(savePlan(programs, behaviors, previousStatus !== programControl.value ? {
        type: "program-status-changed",
        domain: program.domain,
        programId: program.id,
        programName: program.name,
        objective: program.objective || "",
        fromStatus: previousStatus,
        toStatus: programControl.value
      } : null));
    } catch (error) {
      formMessage.textContent = error.message;
      renderPlanReview();
    }
    return;
  }
  const control = event.target.closest("[data-plan-program][data-plan-target]");
  if (!control) return;
  const { programs, behaviors } = currentPlanDraft();
  const program = programs.find((item) => item.id === control.dataset.planProgram);
  const target = program?.targets?.find((item) => item.id === control.dataset.planTarget);
  if (!target) return;

  const previousProgram = clientPrograms().find((item) => item.id === control.dataset.planProgram);
  const previousTarget = previousProgram?.targets?.find((item) => item.id === control.dataset.planTarget);
  const previousStatus = normalizePlanStatus(previousTarget?.status || "active");
  target.status = control.value;
  if (control.value === "mastered" && previousStatus !== "mastered" && !explicitPlanMasteryDate(target)) {
    target.maintenanceDate = currentPlanChangeDate();
  }

  try {
    await trackPlanSave(savePlan(programs, behaviors, previousStatus !== control.value ? {
      type: "target-status-changed",
      domain: program.domain,
      programId: program.id,
      programName: program.name,
      objective: program.objective || "",
      targetId: target.id,
      targetName: target.name,
      fromStatus: previousStatus,
      toStatus: control.value
    } : null));
  } catch (error) {
    formMessage.textContent = error.message;
    renderPlanReview();
  }
}

async function savePlan(
  programs,
  behaviors,
  change = null,
  note97155 = currentClient()?.note97155 || "",
  domains = clientDomains(),
  rbtPerformanceAreas = clientRbtPerformanceAreas(),
  note97151 = currentClient()?.note97151 || "",
  note97155History = currentClient()?.note97155History || [],
  note97151History = currentClient()?.note97151History || []
) {
  // A note edit must never resubmit a treatment plan or another note's history.
  const client = currentClient();
  const record = [note97155History[0], note97151History[0]].find(item => item && "expectedUpdatedAt" in item);
  if (record) {
    const { expectedUpdatedAt, ...fields } = record;
    const updated = await updateClientPlan(client.id, { soapEdit: { record: fields, expectedUpdatedAt } });
    const key = "note" + record.serviceCode;
    const saved = updated?.[key + "History"]?.find(item => item.id === record.id);
    if (!saved || saved.note !== record.note || saved.noteStatus !== record.noteStatus || saved.updatedAt === expectedUpdatedAt) {
      throw new Error("The server did not confirm this note. Review before retrying.");
    }
    const target = state.clients.find(item => item.id === client.id);
    if (target) {
      target[key] = updated[key];
      target[key + "History"] = updated[key + "History"];
    }
    return;
  }
  const changes = Array.isArray(change) ? change.filter(Boolean) : (change ? [change] : []);
  const changeDate = currentPlanChangeDate();
  const changeContext = changes.length ? current97155SessionContext({ create: true, date: changeDate }) : null;
  const planChangeLog = changes.length
    ? [...(currentClient()?.planChangeLog || []), ...changes.map((entry) => ({
        id: cryptoId(),
        ...changeContext,
        date: changeDate,
        timestamp: new Date().toISOString(),
        ...entry
      }))]
    : currentClient()?.planChangeLog || [];
  const updated = await updateClientPlan(currentClient().id, {
    domains,
    programs,
    behaviors,
    planChangeLog,
    rbtPerformanceAreas
  });
  replaceClient(updated);
  const addedTarget = changes.findLast(entry => entry.type === "target-added");
  if (addedTarget && state.activeClientId === updated.id) {
    state.activePlanProgramTab = "active";
    state.activePlanReviewFilter = "";
    state.activePlanDomain = updated.programs?.find(program => program.id === addedTarget.programId)?.domain || domains[0];
  }
  invalidateTargetReviews(updated.id);
  resetRows();
  render();
  if (currentView() === "plan") await ensureTargetReviewsLoaded(updated.id, { force: true });
}

function currentPlanChangeDate() {
  const value = bcbaSessionForm?.elements?.date?.value;
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))
    ? value
    : dateInputValue();
}

function current97155SessionContext({ create = true, date = "" } = {}) {
  const client = currentClient();
  const sessionDate = /^\d{4}-\d{2}-\d{2}$/.test(String(date || "")) ? date : currentPlanChangeDate();
  const startTime = bcbaSessionForm?.elements?.startTime?.value || "";
  const history = client?.note97155History || [];
  const active = history.find(entry => (entry.sessionId || entry.id) === state.active97155SessionId);
  const change = (client?.planChangeLog || []).find(entry => entry.sessionId === state.active97155SessionId);
  if ((active && (soapEntryStatus({type:"97155",record:active}) !== "draft" || active.date !== sessionDate || (active.startTime || "") !== startTime))
      || (change && (change.sessionDate || change.date) !== sessionDate)) {
    state.active97155SessionId = "";
  }
  // Recover the latest matching draft after returning to this client or reloading.
  // A closed matching record must never cause an older draft to be reopened.
  if (!state.active97155SessionId) {
    const matching = [...history].filter(entry => entry.date === sessionDate && (entry.startTime || "") === startTime
      && entry.lastSavedBy === state.currentUser?.id)
      .sort((a,b) => String(b.updatedAt || b.createdAt || "").localeCompare(String(a.updatedAt || a.createdAt || "")))[0];
    if (matching && soapEntryStatus({type:"97155",record:matching}) === "draft") state.active97155SessionId = matching.sessionId || matching.id;
  }
  if (!state.active97155SessionId && create) state.active97155SessionId = cryptoId();
  return {clientId:client?.id || "",sessionId:state.active97155SessionId || "",sessionDate,serviceCode:"97155",context:"treatment-planning"};
}

function soapNoteEntryKey(serviceCode, entryId) {
  return `note-${serviceCode}-${entryId}`;
}

function parseSoapNoteEntryKey(key) {
  const match = String(key || "").match(/^note-(97151|97155)-(.+)$/);
  if (!match) return null;
  return { serviceCode: match[1], id: match[2] };
}

function noteHistoryEntriesFor(serviceCode) {
  return structuredClone(currentClient()?.[`note${serviceCode}History`] || []);
}

function latestNoteHistoryEntry(serviceCode) {
  return noteHistoryEntriesFor(serviceCode)[0] || null;
}

function selectedNoteHistoryEntry(serviceCode) {
  const parsed = parseSoapNoteEntryKey(state.selectedSoapEntryKey);
  if (!parsed || parsed.serviceCode !== serviceCode) return latestNoteHistoryEntry(serviceCode);
  return noteHistoryEntriesFor(serviceCode).find((entry) => entry.id === parsed.id) || latestNoteHistoryEntry(serviceCode);
}

function upsertNoteHistoryEntry(serviceCode, record) {
  const entries = noteHistoryEntriesFor(serviceCode);
  const latest = entries[0];
  const existing = entries.find(entry => entry.id === record.id);
  const matchesCurrentSession = latest
    && latest.date === record.date
    && latest.startTime === record.startTime
    && latest.endTime === record.endTime
    && latest.providerSignature === record.providerSignature
    && latest.providerCredential === record.providerCredential
    && latest.setting === record.setting;
  const normalized = {
    ...record,
    serviceCode,
    id: record.id || (matchesCurrentSession ? latest.id : cryptoId()),
    expectedUpdatedAt: record.expectedUpdatedAt ?? existing?.updatedAt ?? (!record.id && matchesCurrentSession ? latest.updatedAt : null),
    createdAt: existing?.createdAt || (matchesCurrentSession ? latest.createdAt : (record.createdAt || new Date().toISOString())),
    updatedAt: new Date().toISOString()
  };
  const remaining = entries.filter((entry) => entry.id !== normalized.id);
  return [normalized, ...remaining];
}

function confirmRegenerateNote(serviceCode, nextNote, selected = selectedNoteHistoryEntry(serviceCode)) {
  const status = soapEntryStatus({ type: serviceCode, record: selected });
  if (selected?.note && status === "draft" && String(selected.note).trim() !== String(nextNote).trim()) {
    return window.confirm("This note contains manual edits. Regenerating may overwrite them. Continue?");
  }
  return true;
}

function draftNoteHistoryMetadata(record = {}) {
  const now = new Date().toISOString();
  return {
    ...record,
    status: "draft",
    noteStatus: "draft",
    finalized: false,
    finalizedAt: "",
    finalizedBy: "",
    amendedAt: "",
    amendedBy: "",
    amendmentReason: "",
    lastSavedAt: now,
    lastSavedBy: state.currentUser?.id || ""
  };
}

function currentPlanDraft() {
  const programs = structuredClone(clientPrograms());
  const behaviors = structuredClone(clientBehaviors());

  planReview.querySelectorAll("[data-program-name]").forEach((input) => {
    const program = programs.find((item) => item.id === input.dataset.programName);
    if (program && input.value.trim()) program.name = input.value.trim();
  });
  planReview.querySelectorAll("[data-program-objective]").forEach((input) => {
    const program = programs.find((item) => item.id === input.dataset.programObjective);
    if (program) program.objective = input.value.trim();
  });
  planReview.querySelectorAll("[data-program-collection-type]").forEach((select) => {
    const program = programs.find((item) => item.id === select.dataset.programCollectionType);
    if (program) program.dataCollectionType = normalizeSkillDataCollectionType(select.value);
  });
  planReview.querySelectorAll("[data-target-name]").forEach((input) => {
    const [programId, targetId] = input.dataset.targetName.split(":");
    const target = programs.find((item) => item.id === programId)?.targets?.find((item) => item.id === targetId);
    if (target && input.value.trim()) target.name = input.value.trim();
  });
  planReview.querySelectorAll("[data-target-note]").forEach((input) => {
    const [programId, targetId] = input.dataset.targetNote.split(":");
    const target = programs.find((item) => item.id === programId)?.targets?.find((item) => item.id === targetId);
    if (target) target.note = input.value.trim();
  });
  planReview.querySelectorAll("[data-program-domain]").forEach((select) => {
    const program = programs.find((item) => item.id === select.dataset.programDomain);
    if (program) program.domain = select.value;
  });
  planReview.querySelectorAll("[data-plan-program-status]").forEach((select) => {
    const program = programs.find((item) => item.id === select.dataset.planProgramStatus);
    if (program) program.status = select.value;
  });
  planReview.querySelectorAll("[data-plan-program][data-plan-target]").forEach((select) => {
    const program = programs.find((item) => item.id === select.dataset.planProgram);
    const target = program?.targets?.find((item) => item.id === select.dataset.planTarget);
    if (target) target.status = select.value;
  });
  planReview.querySelectorAll("[data-behavior-name]").forEach((input) => {
    const behavior = behaviors.find((item) => item.id === input.dataset.behaviorName);
    if (behavior && input.value.trim()) behavior.name = input.value.trim();
  });
  planReview.querySelectorAll("[data-behavior-status]").forEach((select) => {
    const behavior = behaviors.find((item) => item.id === select.dataset.behaviorStatus);
    if (behavior) behavior.status = select.value;
  });

  return { programs, behaviors };
}

function currentPlanParentGoalsDraft() {
  const goals = structuredClone(currentParentTrainingGoals());
  planReview.querySelectorAll("[data-plan-parent-goal]").forEach((input) => {
    const goal = goals[Number(input.dataset.planParentGoal)];
    if (goal) goal.goalName = input.value.trim();
  });
  planReview.querySelectorAll("[data-plan-parent-target]").forEach((input) => {
    const goal = goals[Number(input.dataset.planParentTarget)];
    if (goal) goal.targetName = input.value.trim();
  });
  planReview.querySelectorAll("[data-plan-parent-opportunities]").forEach((input) => {
    const goal = goals[Number(input.dataset.planParentOpportunities)];
    if (goal) goal.opportunities = Number(input.value || 0);
  });
  planReview.querySelectorAll("[data-plan-parent-independent]").forEach((input) => {
    const goal = goals[Number(input.dataset.planParentIndependent)];
    if (goal) goal.independent = Number(input.value || 0);
  });
  planReview.querySelectorAll("[data-plan-parent-prompted]").forEach((input) => {
    const goal = goals[Number(input.dataset.planParentPrompted)];
    if (goal) goal.prompted = Number(input.value || 0);
  });
  planReview.querySelectorAll("[data-plan-parent-prompt-level]").forEach((select) => {
    const goal = goals[Number(select.dataset.planParentPromptLevel)];
    if (goal) goal.promptLevel = select.value;
  });
  return goals.map((goal) => normalizeParentGoal(goal)).filter((goal) => goal.goalName || goal.targetName);
}

async function savePlanParentTrainingGoals(goals, message = "Parent training goals saved.") {
  const client = currentClient();
  if (!client) return;
  const updated = await updateClientProfile(client.id, {
    ...currentClientProfilePayload(client),
    parentTrainingGoals: goals
  });
  replaceClient(updated);
  planMessage.textContent = message;
  render();
}

async function persistCurrentPlanDraftBefore97155Generation() {
  if (state.planSavePromise) {
    await state.planSavePromise;
  }
  const client = currentClient();
  if (!client || !planReview) return;
  const { programs, behaviors } = currentPlanDraft();
  const changes = planDraftChangeLogEntries(clientPrograms(), programs, clientBehaviors(), behaviors);
  if (changes.length) {
    await trackPlanSave(savePlan(
      programs,
      behaviors,
      changes,
      client.note97155 || "",
      clientDomains(),
      clientRbtPerformanceAreas(),
      client.note97151 || "",
      client.note97155History || [],
      client.note97151History || []
    ));
  }
}

async function refreshCurrentClientPlanBefore97155Generation() {
  const clientId = currentClient()?.id;
  if (!clientId) return;
  const data = await getData();
  const latestClient = (data.clients || []).find((client) => client.id === clientId);
  if (latestClient) {
    replaceClient(latestClient);
  }
}

async function handleGenerate97155Note() {
  note97155Status.textContent = "Refreshing treatment-plan changes...";
  try {
    await refreshCurrentClientPlanBefore97155Generation();
  } catch (error) {
    note97155Status.textContent = "Using locally loaded treatment-plan changes.";
  }
  await persistCurrentPlanDraftBefore97155Generation();
  const sessionContext = current97155SessionContext({ create: true });
  const sessionDetails = readBcbaSessionDetails();
  if (sessionDetails.rbtPresent && !sessionDetails.rbtUserId) {
    note97155Status.textContent = "Select the assigned RBT being supervised.";
    return;
  }
  if (sessionDetails.rbtPresent && sessionDetails.rbtFidelity.percent === null) {
    note97155Status.textContent = "Answer at least one RBT fidelity checklist item.";
    return;
  }
  const note = generate97155Note(sessionContext);
  const existingDraft = noteHistoryEntriesFor("97155").find(entry =>
    (entry.sessionId || entry.id) === sessionContext.sessionId && soapEntryStatus({type:"97155",record:entry}) === "draft");
  if (!confirmRegenerateNote("97155", note, existingDraft)) {
    note97155Status.textContent = "Regeneration canceled.";
    return;
  }
  const note97155History = upsertNoteHistoryEntry("97155", draftNoteHistoryMetadata({
    ...existingDraft,
    id: existingDraft?.id || sessionContext.sessionId,
    sessionId: sessionContext.sessionId || "",
    note,
    date: sessionDetails.date,
    providerSignature: existingDraft?.providerSignature || sessionDetails.providerSignature,
    providerCredential: existingDraft?.providerCredential || sessionDetails.providerCredential,
    startTime: sessionDetails.startTime,
    endTime: sessionDetails.endTime,
    setting: sessionDetails.setting,
    activityLabel: "Treatment planning / protocol modification"
  }));
  note97155Editor.value = note;
  await savePlan(
    clientPrograms(),
    clientBehaviors(),
    null,
    note,
    clientDomains(),
    clientRbtPerformanceAreas(),
    currentClient()?.note97151 || "",
    note97155History,
    currentClient()?.note97151History || []
  );
  if (sessionDetails.rbtPresent) {
    const result = await createRbtFidelityObservation(currentClient().id, {
      rbtUserId: sessionDetails.rbtUserId,
      observationDate: sessionDetails.date,
      responses: sessionDetails.rbtFidelity.responses,
      fidelityPercent: sessionDetails.rbtFidelity.percent,
      writtenFeedback: sessionDetails.rbtWrittenFeedback,
      relatedSessionId: sessionContext.sessionId
    });
    replaceClient(result.client);
    state.rbtFidelityDraft = {};
    rbtWrittenFeedback.value = "";
  }
  state.selectedSoapEntryKey = soapNoteEntryKey("97155", note97155History[0].id);
  note97155Status.textContent = "97155 note generated.";
  planMessage.textContent = "97155 note generated. Review or edit it below.";
  renderHistory();
  renderNote();
  renderSoapSummary();
}

function generate97151Note() {
  const client = currentClient();
  const values = new FormData(reportForm);
  const startDate = values.get("startDate");
  const endDate = values.get("endDate");
  const preparedBy = values.get("preparedBy") || values.get("assessmentConductedBy") || state.currentUser?.name || "BCBA";
  const credential = values.get("credential") || "BCBA";
  const assessmentDate = values.get("assessmentDate") || dateInputValue();
  const methods = [values.get("indirectAssessmentType"), values.get("standardizedAssessmentType")].filter(Boolean);
  const sessions = filteredReportSessions();
  const counts = currentReportSessionCounts();
  const targetCount = reportTargetCount(sessions);
  const activePrograms = clientPrograms().filter((program) => (program.status || "active") !== "mastered").length;
  const activeBehaviors = clientBehaviors().filter((behavior) => behavior.status !== "inactive").length;
  const snapshot = startDate && endDate ? reportClinicalContext() : null;
  const findings = startDate && endDate ? assessmentBehaviorFindings({
    behaviors: snapshot?.behaviors || clientBehaviors(), history: reportSessionRecords(currentSessions(), client.id),
    clientId: client.id, start: startDate, end: endDate, today: snapshot?.preparationDate || dateInputValue(),
    phaseConfig: id => snapshot ? snapshotPhaseConfig(snapshot, graphTrendKey("behavior", id))
      : graphPhaseConfig(graphTrendKey("behavior", id))
  }) : "";

  return [
    `S: ${preparedBy} prepared this 97151 behavior identification assessment draft for ${client?.name || "the client"} on ${formatDate(assessmentDate)}. The review period covered ${formatDate(startDate)} through ${formatDate(endDate)}.`,
    "",
    `O: ${methods.length ? `Assessment methods listed in the report include ${methods.join(" and ")}. ` : ""}The review covered ${counts.reviewed} session record${counts.reviewed === 1 ? "" : "s"} and ${targetCount} distinct skill acquisition target${targetCount === 1 ? "" : "s"}. Sessions completed: ${counts.completed}. Current treatment planning reflects ${activePrograms} active program${activePrograms === 1 ? "" : "s"} and ${activeBehaviors} active behavior${activeBehaviors === 1 ? "" : "s"}.${findings}`,
    "",
    "A: Review the available findings and document the clinical interpretation, including implications for goals, maintenance, and continued services.",
    "",
    "P: Finalize the updated funder report, revise the treatment plan as indicated, and continue monitoring acquisition, maintenance, and behavior data to guide clinical decision-making.",
    "",
    signatureBlock(preparedBy, credential, assessmentDate)
  ].join("\n");
}

async function handleGenerate97151Note() {
  const clientId = state.activeClientId;
  await ensureClientSessionsLoaded(clientId);
  if (clientId !== state.activeClientId) return;
  const issue = reportSessionIssue();
  if (issue) {
    note97151Status.textContent = planNote97151Status.textContent = issue;
    return;
  }
  const note = generate97151Note();
  if (!confirmRegenerateNote("97151", note)) {
    note97151Status.textContent = "Regeneration canceled.";
    return;
  }
  const values = new FormData(reportForm);
  const note97151History = upsertNoteHistoryEntry("97151", draftNoteHistoryMetadata({
    id: cryptoId(),
    note,
    date: values.get("assessmentDate") || dateInputValue(),
    providerSignature: values.get("preparedBy") || values.get("assessmentConductedBy") || state.currentUser?.name || "BCBA",
    providerCredential: values.get("credential") || "BCBA",
    activityLabel: "Behavior assessment / report update"
  }));
  note97151Editor.value = note;
  planNote97151Editor.value = note;
  await savePlan(
    clientPrograms(),
    clientBehaviors(),
    null,
    currentClient()?.note97155 || "",
    clientDomains(),
    clientRbtPerformanceAreas(),
    note,
    currentClient()?.note97155History || [],
    note97151History
  );
  state.selectedSoapEntryKey = soapNoteEntryKey("97151", note97151History[0].id);
  note97151Status.textContent = "97151 note generated.";
  planNote97151Status.textContent = "97151 note generated.";
  funderExportStatus.textContent = "97151 assessment note generated. Review or edit it below.";
  planMessage.textContent = "97151 assessment note generated. Review or edit it below.";
  renderHistory();
  renderNote();
  renderSoapSummary();
}

async function handleSave97151Note(event) {
  const note = event.currentTarget.value;
  const values = new FormData(reportForm);
  const selected = latestNoteHistoryEntry("97151");
  if (note === (selected?.note || "")) return;
  if (selected && ["finalized", "amended"].includes(soapEntryStatus({ type: "97151", record: selected }))) {
    note97151Status.textContent = "Finalized 97151 notes require the amendment workflow.";
    planNote97151Status.textContent = "Finalized 97151 notes require the amendment workflow.";
    return;
  }
  const note97151History = upsertNoteHistoryEntry("97151", draftNoteHistoryMetadata({
    ...selected,
    note,
    date: selected?.date || values.get("assessmentDate") || dateInputValue(),
    providerSignature: selected?.providerSignature || values.get("preparedBy") || values.get("assessmentConductedBy") || state.currentUser?.name || "BCBA",
    providerCredential: selected?.providerCredential || values.get("credential") || "BCBA",
    activityLabel: selected?.activityLabel || "Behavior assessment / report update"
  }));
  note97151Editor.value = note;
  planNote97151Editor.value = note;
  await savePlan(
    clientPrograms(),
    clientBehaviors(),
    null,
    currentClient()?.note97155 || "",
    clientDomains(),
    clientRbtPerformanceAreas(),
    note,
    currentClient()?.note97155History || [],
    note97151History
  );
  if (note.trim()) {
    state.selectedSoapEntryKey = soapNoteEntryKey("97151", note97151History[0].id);
  } else if (parseSoapNoteEntryKey(state.selectedSoapEntryKey)?.serviceCode === "97151") {
    state.selectedSoapEntryKey = "";
  }
  note97151Status.textContent = "97151 note saved.";
  planNote97151Status.textContent = "97151 note saved.";
  renderHistory();
  renderNote();
  renderSoapSummary();
}

function render97151Note() {
  const note = latestNoteHistoryEntry("97151")?.note ?? currentClient()?.note97151 ?? "";
  note97151Editor.value = note;
  planNote97151Editor.value = note;
  note97151Status.textContent = "";
  planNote97151Status.textContent = "";
}

async function handleSave97155Note() {
  const id = state.activeClientId;
  const edit = planNoteEdits.get(id);
  if (!edit || edit.saving) return;
  const selected = edit.record;
  if (edit.text === (selected?.note || "")) {
    planNoteEdits.delete(id);
    render97155Note();
    return;
  }
  edit.saving = true;
  note97155Editor.readOnly = true;
  note97155Status.textContent = "Saving…";
  try {
    await persist97155Edit(selected, edit.text);
    planNoteEdits.delete(id);
    if (state.activeClientId !== id) return;
    render97155Note();
    note97155Status.textContent = "97155 note saved.";
    renderHistory();
    renderNote();
    renderSoapSummary();
  } catch (error) {
    if (state.activeClientId === id) note97155Status.textContent = error.message;
  } finally {
    edit.saving = false;
    if (state.activeClientId === id) render97155Note();
  }
}

async function persist97155Edit(selected, text) {
  const sessionDetails = readBcbaSessionDetails();
  const note97155History = upsertNoteHistoryEntry("97155", draftNoteHistoryMetadata({
    ...selected,
    note: text,
    expectedUpdatedAt: selected?.updatedAt,
    date: selected?.date || sessionDetails.date,
    providerSignature: selected?.providerSignature ?? sessionDetails.providerSignature,
    providerCredential: selected?.providerCredential ?? sessionDetails.providerCredential,
    startTime: selected?.startTime ?? sessionDetails.startTime,
    endTime: selected?.endTime ?? sessionDetails.endTime,
    setting: selected?.setting ?? sessionDetails.setting,
    activityLabel: selected?.activityLabel || "Treatment planning / protocol modification"
  }));
  await savePlan(
    clientPrograms(),
    clientBehaviors(),
    null,
    text,
    clientDomains(),
    clientRbtPerformanceAreas(),
    currentClient()?.note97151 || "",
    note97155History,
    currentClient()?.note97151History || []
  );
}

function render97155Note() {
  if (note97155Status.dataset.client !== state.activeClientId) {
    note97155Status.dataset.client = state.activeClientId;
    note97155Status.textContent = "";
  }
  const edit = planNoteEdits.get(state.activeClientId);
  const record = edit ? edit.record : latestNoteHistoryEntry("97155");
  note97155Editor.value = edit?.text ?? record?.note ?? currentClient()?.note97155 ?? "";
  note97155Editor.readOnly = Boolean(edit?.saving || (record && soapEntryStatus({type:"97155", record}) !== "draft"));
}

function renderRbtFidelityRows() {
  const rbtPresent = bcbaSessionForm.elements.rbtPresent.value === "true";
  rbtFidelityRows.innerHTML = clientRbtPerformanceAreas().map((area) => `
    <div class="fidelity-row" role="row" data-rbt-area-row="${escapeHtml(area.id)}">
      <label class="performance-area-label" role="cell">
        Area
        <input type="text" value="${escapeHtml(area.label)}" data-rbt-area-name="${escapeHtml(area.id)}" aria-label="RBT performance area">
      </label>
      <label><input type="radio" name="rbtFidelity_${escapeHtml(area.id)}" value="yes" data-rbt-score data-rbt-area-id="${escapeHtml(area.id)}" ${state.rbtFidelityDraft[area.id] === "yes" ? "checked" : ""} ${rbtPresent ? "" : "disabled"}> Yes</label>
      <label><input type="radio" name="rbtFidelity_${escapeHtml(area.id)}" value="no" data-rbt-score data-rbt-area-id="${escapeHtml(area.id)}" ${state.rbtFidelityDraft[area.id] === "no" ? "checked" : ""} ${rbtPresent ? "" : "disabled"}> No</label>
      <button type="button" class="icon-button" data-remove-rbt-area="${escapeHtml(area.id)}" aria-label="Remove ${escapeHtml(area.label)}">x</button>
    </div>
  `).join("");
  toggleRbtFeedbackSection();
}

function generate97155Note(sessionContext = current97155SessionContext({ create: false })) {
  const client = currentClient();
  const sessionDetails = readBcbaSessionDetails();
  const changes = planChangesFor97155Session(client?.planChangeLog || [], {
    ...sessionContext,
    clientId: client?.id || sessionContext.clientId || "",
    sessionDate: sessionDetails.date,
    date: sessionDetails.date
  });
  const targetChangeSummary = format97155TargetChangeSummary(summarize97155TargetChanges(changes));
  const rbtFeedbackText = sessionDetails.rbtPresent
    ? ` RBT session fidelity was ${sessionDetails.rbtFidelity.percent}% (${sessionDetails.rbtFidelity.yesCount}/${sessionDetails.rbtFidelity.total} areas performed). ${sessionDetails.rbtFidelity.noItems.length ? `Areas needing support: ${sessionDetails.rbtFidelity.noItems.join(", ")}.` : "All scored areas were completed."} ${sessionDetails.rbtWrittenFeedback ? `Written RBT feedback: ${sessionDetails.rbtWrittenFeedback}` : "No written RBT feedback narrative was entered."}`
    : "";

  return [
    `S: ${sessionDetails.bcba || "BCBA"} completed a ${sessionDetails.focus} session for ${client?.name || "client"} under 97155 on ${formatDate(sessionDetails.date)} from ${sessionDetails.startTime || "start time"} to ${sessionDetails.endTime || "end time"} in the ${sessionDetails.setting || "setting"} setting. Caregiver ${sessionDetails.caregiverPresent ? "was" : "was not"} present. RBT ${sessionDetails.rbtPresent ? "was" : "was not"} present.`,
    "",
    `O: ${targetChangeSummary}${rbtFeedbackText}${sessionDetails.notes ? ` Additional supervision note: ${sessionDetails.notes}` : ""}`,
    "",
    "A: Review the documented session findings against current treatment goals and client performance.",
    "",
    "P: Continue monitoring acquisition, maintenance, and behavior data to guide future protocol modifications.",
    "",
    signatureBlock(sessionDetails.providerSignature, sessionDetails.providerCredential, sessionDetails.date)
  ].join("\n");
}

function readBcbaSessionDetails() {
  const values = new FormData(bcbaSessionForm);
  return {
    date: values.get("date"),
    bcba: values.get("bcba"),
    setting: values.get("setting"),
    startTime: values.get("startTime"),
    endTime: values.get("endTime"),
    caregiverPresent: values.get("caregiverPresent") === "true",
    rbtPresent: values.get("rbtPresent") === "true",
    rbtUserId: values.get("rbtUserId"),
    rbtFidelity: readRbtFidelity(),
    rbtWrittenFeedback: rbtWrittenFeedback.value.trim(),
    focus: values.get("focus"),
    notes: values.get("notes"),
    providerSignature: values.get("providerSignature"),
    providerCredential: values.get("providerCredential")
  };
}

function sessionActivityLabel(session) {
  if (!session) return "Clinical activity";
  if (session.serviceType === "parent-training") {
    return session.parentTraining?.trainingFocus || "Parent training";
  }
  const programNames = (session.programs || [])
    .map((program) => lookups().programName(program.programId))
    .filter(Boolean);
  if (programNames.length) {
    return programNames.length === 1
      ? programNames[0]
      : `${programNames[0]} + ${programNames.length - 1} more`;
  }
  return "Direct therapy";
}

function soapEntryActivityLabel(entry) {
  if (!entry) return "Clinical activity";
  if (entry.type === "97151") return "Behavior assessment / report update";
  if (entry.type === "97155") return "Treatment planning / protocol modification";
  return sessionActivityLabel(entry.session);
}

function soapEntryGroup(entry) {
  if (entry.type === "97151") return { key: "97151", label: "97151 Assessment" };
  if (entry.type === "97155") return { key: "97155", label: "97155 Treatment planning" };
  const code = sessionCodeLabel(entry.session);
  if (code === "97156") return { key: "97156", label: "97156 Parent training" };
  return { key: "97153", label: "97153 Direct therapy" };
}

function renderSoapHistoryTabs(groups) {
  if (!soapHistoryTabs) return;
  const availableKeys = groups.map((group) => group.key);
  if (!availableKeys.includes(state.activeSoapHistoryTab)) {
    state.activeSoapHistoryTab = availableKeys[0] || "97153";
  }
  soapHistoryTabs.innerHTML = groups.map((group) => `
    <button
      type="button"
      class="domain-tab ${group.key === state.activeSoapHistoryTab ? "active" : ""}"
      data-soap-history-tab="${escapeHtml(group.key)}"
    >
      ${escapeHtml(group.label)} (${group.entries.length})
    </button>
  `).join("");
  soapHistoryTabs.querySelectorAll("[data-soap-history-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      state.activeSoapHistoryTab = button.dataset.soapHistoryTab;
      state.soapHistoryVisibleLimit = 40;
      const selectedGroup = groups.find((group) => group.key === state.activeSoapHistoryTab);
      if (selectedGroup?.entries?.length) {
        state.selectedSoapEntryKey = selectedGroup.entries[0].key;
        if (selectedGroup.entries[0].session?.id) {
          state.selectedSessionId = selectedGroup.entries[0].session.id;
        }
      }
      renderHistory();
      renderNote();
      renderSoapSummary();
    });
  });
}

function toggleRbtFeedbackSection() {
  const rbtPresent = bcbaSessionForm.elements.rbtPresent.value === "true";
  rbtFeedbackSection.classList.toggle("inactive", !rbtPresent);
  rbtFeedbackHelp.textContent = rbtPresent
    ? "Complete the checklist below for the RBT's session performance."
    : "Set RBT present to Yes in the 97155 session entry when feedback is provided.";
  rbtFeedbackSection.querySelectorAll("[data-rbt-score], #rbt-written-feedback").forEach((field) => {
    field.disabled = !rbtPresent;
  });
  syncRbtSupervisionProviderOptions();
  updateRbtFidelityScore();
}

function readRbtFidelity() {
  return calculateRbtFidelity(clientRbtPerformanceAreas(), state.rbtFidelityDraft);
}

function handleRbtFidelityChange(event) {
  const control = event.target.closest("[data-rbt-score]");
  if (control) {
    state.rbtFidelityDraft = setRbtFidelityResponse(
      state.rbtFidelityDraft,
      control.dataset.rbtAreaId,
      control.value
    );
  }
  updateRbtFidelityScore();
}

function updateRbtFidelityScore() {
  const fidelity = readRbtFidelity();
  rbtFidelityScore.textContent = fidelity.percent === null ? "Unscored" : `${fidelity.percent}% fidelity`;
}

async function handleAddRbtPerformanceArea() {
  const name = window.prompt("Performance area");
  if (!name?.trim()) return;
  const areas = clientRbtPerformanceAreas();
  areas.push({
    id: slugify(name, "rbt-area", areas.map((area) => area.id)),
    label: name.trim()
  });
  await saveRbtPerformanceAreas(areas, "Performance area added.");
}

async function handleRbtPerformanceAreaEdit(event) {
  const input = event.target.closest("[data-rbt-area-name]");
  if (!input) return;
  const name = input.value.trim();
  if (!name) {
    renderRbtFidelityRows();
    return;
  }
  const areas = clientRbtPerformanceAreas();
  const area = areas.find((item) => item.id === input.dataset.rbtAreaName);
  if (!area || area.label === name) return;
  area.label = name;
  await saveRbtPerformanceAreas(areas, "Performance area updated.");
}

async function handleRbtPerformanceAreaClick(event) {
  const remove = event.target.closest("[data-remove-rbt-area]");
  if (!remove) return;
  const areas = clientRbtPerformanceAreas();
  if (areas.length <= 1) {
    planMessage.textContent = "At least one RBT performance area is required.";
    return;
  }
  const area = areas.find((item) => item.id === remove.dataset.removeRbtArea);
  if (!window.confirm(`Remove ${area?.label || "this performance area"}?`)) return;
  await saveRbtPerformanceAreas(
    areas.filter((item) => item.id !== remove.dataset.removeRbtArea),
    "Performance area removed."
  );
}

async function saveRbtPerformanceAreas(areas, message) {
  await savePlan(clientPrograms(), clientBehaviors(), null, currentClient()?.note97155 || "", clientDomains(), areas);
  planMessage.textContent = message;
}

function renderHistory() {
  const entries = soapHistoryEntries();
  const container = document.querySelector("#session-history");
  if (!entries.length) {
    if (soapHistoryTabs) soapHistoryTabs.innerHTML = "";
    container.innerHTML = '<p class="muted">No sessions saved yet.</p>';
    return;
  }
  const groups = entries.reduce((collection, entry) => {
    const group = soapEntryGroup(entry);
    let bucket = collection.find((item) => item.key === group.key);
    if (!bucket) {
      bucket = { ...group, entries: [] };
      collection.push(bucket);
    }
    bucket.entries.push(entry);
    return collection;
  }, []);
  if (!state.selectedSoapEntryKey) {
    const last = window.history.state?.soap;
    const restored = last?.client === state.activeClientId && entries.find(entry => entry.key === last.key);
    const defaultSessionEntry = restored || entries.find((entry) => entry.type === "session") || entries[0] || null;
    if (defaultSessionEntry) {
      state.selectedSoapEntryKey = defaultSessionEntry.key;
      if (defaultSessionEntry.session?.id) state.selectedSessionId = defaultSessionEntry.session.id;
    }
  }
  const selectedEntry = selectedSoapEntry();
  const selectedGroup = selectedEntry ? soapEntryGroup(selectedEntry).key : "";
  const availableKeys = groups.map((group) => group.key);
  if (selectedGroup && availableKeys.includes(selectedGroup)) {
    state.activeSoapHistoryTab = selectedGroup;
  } else if (!availableKeys.includes(state.activeSoapHistoryTab)) {
    const fallbackOrder = ["97153", "97156", "97155", "97151"];
    state.activeSoapHistoryTab = fallbackOrder.find((key) => availableKeys.includes(key)) || availableKeys[0] || "97153";
  }
  renderSoapHistoryTabs(groups);
  const visibleLimit = Math.max(1, Number(state.soapHistoryVisibleLimit || SOAP_SESSION_PAGE_SIZE));
  const visibleGroups = groups.filter((group) => group.key === state.activeSoapHistoryTab);
  container.innerHTML = visibleGroups.map((group) => `
    <section class="history-group">
      <h3 class="history-group-title">${escapeHtml(group.label)}</h3>
      <p class="muted">Showing ${Math.min(group.entries.length, visibleLimit)} of ${group.entries.length} note${group.entries.length === 1 ? "" : "s"}.</p>
      ${group.entries.slice(0, visibleLimit).map((entry) => {
        const active = selectedSoapEntry()?.key === entry.key ? "active" : "";
        const entryStatus = soapEntryStatus(entry);
        if (entry.type === "97151") {
          const preview = String(entry.note || "").trim().split(/\n+/)[0] || "Assessment note generated from intake, report, and treatment planning data.";
          return `
            <div class="history-item ${active}">
              <button type="button" class="history-select" data-soap-entry="${entry.key}">
                <span><strong>97151</strong> • <strong>${formatDate(entry.record?.date)}</strong></span>
                <div class="history-item-meta">
                  <span class="health-badge low">${escapeHtml(soapEntryActivityLabel(entry))}</span>
                  <span class="health-badge ${soapStatusClass(entryStatus)}">${escapeHtml(soapStatusLabelText(entryStatus))}</span>
                </div>
                <span>${escapeHtml(preview)}</span>
                <span>${escapeHtml(entry.record?.providerSignature || soapStatusLabelText(entryStatus))}</span>
              </button>
            </div>
          `;
        }
        if (entry.type === "97155") {
          const preview = String(entry.note || "").trim().split(/\n+/)[0] || "Treatment plan note generated from protocol modification work.";
          return `
            <div class="history-item ${active}">
              <button type="button" class="history-select" data-soap-entry="${entry.key}">
                <span><strong>97155</strong> • <strong>${formatDate(entry.record?.date)}</strong>${entry.record?.startTime && entry.record?.endTime ? ` ${entry.record.startTime}-${entry.record.endTime}` : ""}</span>
                <div class="history-item-meta">
                  <span class="health-badge medium">${escapeHtml(soapEntryActivityLabel(entry))}</span>
                  <span class="health-badge ${soapStatusClass(entryStatus)}">${escapeHtml(soapStatusLabelText(entryStatus))}</span>
                </div>
                <span>${escapeHtml(preview)}</span>
                <span>${escapeHtml(entry.record?.providerSignature || soapStatusLabelText(entryStatus))}</span>
              </button>
            </div>
          `;
        }
        const session = entry.session;
        const programSummary = session.serviceType === "parent-training"
          ? ((session.parentGoals || []).map((goal) => `${goal.targetName} ${goal.fidelity}%`).join(", ")
            || "No parent-training goal data recorded")
          : (targetEntries(session)
            .map(target => {
              const value = skillObservationValue(target, undefined, session);
              const label = value === null ? "Unmeasured" : skillGraphMeasurement(target) === "frequency" ? `Frequency ${value}` : `${value}%`;
              return `${escapeHtml(lookups().targetName(target.programId, target.targetId))} ${label}`;
            })
            .join(", ") || "No target data recorded");
        return `
          <div class="history-item ${active}">
            <button type="button" class="history-select" data-soap-entry="${entry.key}" data-session-id="${session.id}">
              <span><strong>${sessionCodeLabel(session)}</strong> • <strong>${formatDate(session.date)}</strong> ${session.startTime}-${session.endTime}</span>
              <div class="history-item-meta">
                <span class="health-badge low">${escapeHtml(soapEntryActivityLabel(entry))}</span>
                <span class="health-badge ${soapStatusClass(entryStatus)}">${escapeHtml(soapStatusLabelText(entryStatus))}</span>
              </div>
              <span>${programSummary}</span>
              <span>${escapeHtml(soapStatusLabelText(entryStatus))} note</span>
            </button>
            <button type="button" class="delete-button" data-delete-session="${session.id}" aria-label="Delete session from ${formatDate(session.date)}">Delete</button>
          </div>
        `;
      }).join("")}
      ${(group.entries.length > visibleLimit || state.sessionsLoadedHasMore) ? `<button type="button" class="secondary-button" data-soap-history-show-more ${state.sessionsLoading ? "disabled" : ""}>${state.sessionsLoading ? "Loading notes..." : "Show more notes"}</button>` : ""}
    </section>
  `).join("");

  container.querySelectorAll("[data-soap-entry]").forEach((button) => {
    button.addEventListener("click", () => {
      state.selectedSoapEntryKey = button.dataset.soapEntry;
      if (button.dataset.sessionId) state.selectedSessionId = button.dataset.sessionId;
      state.soapAmendmentModeKey = "";
      noteStatus.textContent = "";
      renderHistory();
      renderNote();
      renderSoapSummary();
    });
  });
  container.querySelectorAll("[data-delete-session]").forEach((button) => {
    button.addEventListener("click", () => handleDeleteSession(button.dataset.deleteSession));
  });
  container.querySelector("[data-soap-history-show-more]")?.addEventListener("click", async () => {
    const activeGroup = groups.find((group) => group.key === state.activeSoapHistoryTab);
    if (activeGroup && Number(state.soapHistoryVisibleLimit || SOAP_SESSION_PAGE_SIZE) < activeGroup.entries.length) {
      state.soapHistoryVisibleLimit = Number(state.soapHistoryVisibleLimit || SOAP_SESSION_PAGE_SIZE) + SOAP_SESSION_PAGE_SIZE;
      renderHistory();
      return;
    }
    await loadMoreSoapSessions();
  });
}

async function handleDeleteSession(sessionId) {
  const session = loadedSessions().find((item) => item.id === sessionId);
  const label = session ? `${formatDate(session.date)} ${session.startTime}-${session.endTime}` : "this session";
  if (!window.confirm(`Delete ${label}? This removes it from history, graphs, and notes.`)) return;

  try {
    await deleteSession(sessionId);
    if (state.selectedSessionId === sessionId) state.selectedSessionId = null;
    if (state.selectedSoapEntryKey === sessionId) state.selectedSoapEntryKey = "";
    await refreshDataAndCurrentViewSessions();
    render();
  } catch (error) {
    formMessage.textContent = error.message;
  }
}

async function handleGraphDataDeleteClick(event) {
  const skillDelete = event.target.closest("[data-delete-skill-point]");
  const behaviorDelete = event.target.closest("[data-delete-behavior-point]");
  const parentDelete = event.target.closest("[data-delete-parent-point]");
  if (!skillDelete && !behaviorDelete && !parentDelete) return;

  graphsMessage.textContent = "";
  try {
    if (skillDelete) {
      const label = skillDelete.dataset.pointLabel || "this target";
      const date = skillDelete.dataset.pointDate ? formatGraphDate(skillDelete.dataset.pointDate) : "this date";
      if (!window.confirm(`Delete ${label} data for ${date}? This will immediately update graphs, mastery review, and report summaries.`)) return;
      await deleteSessionTargetData(
        skillDelete.dataset.sessionId,
        skillDelete.dataset.programId,
        skillDelete.dataset.targetId
      );
      await refreshDataAndCurrentViewSessions();
      render();
      graphsMessage.textContent = `${label} data for ${date} deleted.`;
      return;
    }

    if (parentDelete) {
      const label = parentDelete.dataset.pointLabel || "this caregiver-training target";
      const date = parentDelete.dataset.pointDate ? formatGraphDate(parentDelete.dataset.pointDate) : "this date";
      if (!window.confirm(`Delete ${label} data for ${date}? This will immediately update caregiver-training graphs, fidelity averages, and parent-training report summaries.`)) return;
      await deleteSessionParentGoalData(
        parentDelete.dataset.sessionId,
        parentDelete.dataset.goalName,
        parentDelete.dataset.targetName,
        parentDelete.dataset.observationKey
      );
      await refreshDataAndCurrentViewSessions();
      render();
      graphsMessage.textContent = `${label} data for ${date} deleted.`;
      return;
    }

    const label = behaviorDelete.dataset.pointLabel || "this behavior";
    const date = behaviorDelete.dataset.pointDate ? formatGraphDate(behaviorDelete.dataset.pointDate) : "this date";
    if (!window.confirm(`Delete ${label} data for ${date}? This will immediately update graphs and summaries.`)) return;
    await deleteSessionBehaviorData(
      behaviorDelete.dataset.sessionId,
      behaviorDelete.dataset.behaviorId
    );
    await refreshDataAndCurrentViewSessions();
    render();
    graphsMessage.textContent = `${label} data for ${date} deleted.`;
  } catch (error) {
    graphsMessage.textContent = error.message;
  }
}

function handleGraphDataManagerToggle(event) {
  const details = event.target.closest(".graph-data-manager");
  if (!details?.open) return;
  const managerId = details.dataset.graphDataManagerId;
  if (!managerId) return;
  const list = details.querySelector("[data-graph-data-list]");
  if (!list || list.dataset.hydrated === "true") return;
  const rows = state.graphDataManagerRows[managerId] || [];
  list.innerHTML = renderGraphDataManagerRowsMarkup(rows);
  list.dataset.hydrated = "true";
}

function renderGraphDataManagerRowsMarkup(rows) {
  if (!rows.length) {
    return '<p class="muted">No data points available in this date range.</p>';
  }
  return `
    <div class="graph-data-list">
      ${rows.map((row) => `
        <div class="graph-data-row">
          <div>
            <strong>${escapeHtml(row.label)}</strong>
            <span>${escapeHtml(formatGraphDate(row.date))} - ${escapeHtml(row.valueLabel)}</span>
          </div>
          <button
            type="button"
            class="delete-button"
            ${row.deleteDataset}
          >Delete</button>
        </div>
      `).join("")}
    </div>
  `;
}

function handleGraphAnalysisControlChange(event) {
  const toggle = event.target.closest("[data-graph-trend-toggle]");
  if (!toggle) return;
  const graphKey = toggle.dataset.graphTrendToggle;
  state.graphTrendVisibility[graphKey] = toggle.checked;
  const graphContainer = toggle.closest(".chart-panel") || toggle.closest(".modal-shell");
  const canvas = graphContainer?.querySelector("canvas");
  const renderState = canvas?.__clinicalGraphRenderState;
  if (!redrawLineChartTrend(canvas, toggle.checked) || !renderState) return;

  const legendMarkup = renderGraphLegendMarkup(renderState.series, {
    showTrendLine: toggle.checked, graphKey
  });
  if (graphContainer === programGraphModal) {
    programGraphModalLegend.innerHTML = legendMarkup;
    programGraphModalLegend.querySelector("[data-graph-trend-toggle]")?.focus();
    return;
  }
  const legend = graphContainer.querySelector(".graph-legend");
  if (legend) legend.outerHTML = legendMarkup;
  graphContainer.querySelector("[data-graph-trend-toggle]")?.focus();
}

function handleGraphAnalysisClick(event) {
  const insert = event.target.closest("[data-insert-graph-analysis]");
  if (!insert) return;
  const graphKey = insert.dataset.insertGraphAnalysis;
  const chartAnalysis = event.target.closest("[data-graph-analysis]");
  const label = insert.dataset.seriesLabel || "";
  const reportField = insert.dataset.reportField || chartAnalysis?.dataset.reportField || "progressSummary";
  const targetField = reportForm?.elements?.[reportField];
  if (!graphKey || !chartAnalysis || !targetField) return;
  const analysisPayload = chartAnalysis.dataset.graphAnalysisPayload
    ? JSON.parse(decodeURIComponent(chartAnalysis.dataset.graphAnalysisPayload))
    : null;
  if (!analysisPayload) return;
  const existing = String(targetField.value || "").trim();
  const addition = graphInterpretationText(analysisPayload, graphKey, label);
  targetField.value = existing ? `${existing}\n\n${addition}` : addition;
  funderExportStatus.textContent = reportField === "parentTrainingSummary"
    ? "Graph interpretation inserted into the parent training summary."
    : "Graph interpretation inserted into the progress summary.";
}

async function persistGraphPhaseLineUiChange({ successMessage = "", failureMessage = "Could not save phase line changes", control = null } = {}) {
  const controlElement = control?.closest?.("button, input") || control;
  if (controlElement && "disabled" in controlElement) controlElement.disabled = true;
  try {
    await persistGraphPhaseLinesForCurrentClient();
    if (successMessage && graphsMessage) {
      graphsMessage.textContent = successMessage;
      if (funderExportStatus) funderExportStatus.textContent = successMessage;
    }
    // A close or graph switch detaches the original control during an in-flight save.
    const behaviorId = programGraphModalCanvas?.dataset.behaviorChart;
    if (behaviorId && control && programGraphModalAnalysis?.contains(control)) {
      openBehaviorGraphModal(behaviorId);
    }
    rerenderGraphSurfaces();
    return true;
  } catch (error) {
    syncGraphPhaseLineState(currentClient());
    const message = `${failureMessage}: ${error.message}`;
    if (graphsMessage) graphsMessage.textContent = message;
    if (funderExportStatus) funderExportStatus.textContent = message;
    return false;
  } finally {
    if (controlElement?.isConnected && "disabled" in controlElement) {
      controlElement.disabled = false;
    }
  }
}

async function handleGraphPhaseLineClick(event) {
  const editTreatment = event.target.closest("[data-edit-treatment-phase-line]");
  if (editTreatment) {
    const graphKey = editTreatment.dataset.editTreatmentPhaseLine;
    const panel = event.currentTarget;
    const mount = panel?.querySelector?.(`[data-phase-line-panel="${CSS.escape(graphKey)}"]`);
    if (!mount) return;
    const chartPanel = mount.closest(".chart-panel");
    const series = phaseLineSeriesFromPanel(chartPanel);
    mount.outerHTML = renderCustomPhaseLineManager(graphKey, series, { editingTreatment: true });
    return;
  }

  const edit = event.target.closest("[data-edit-phase-line][data-phase-line-id]");
  if (edit) {
    const graphKey = edit.dataset.editPhaseLine;
    const phaseLineId = edit.dataset.phaseLineId;
    const lines = customPhaseLinesForGraph(graphKey);
    const line = lines.find((item) => item.id === phaseLineId);
    const mount = edit.closest("[data-phase-line-panel]");
    if (!line || !mount) return;
    const chartPanel = mount.closest(".chart-panel");
    const series = phaseLineSeriesFromPanel(chartPanel);
    mount.outerHTML = renderCustomPhaseLineManager(graphKey, series, { editingId: line.id });
    return;
  }

  const cancel = event.target.closest("[data-cancel-phase-line]");
  if (cancel) {
    const graphKey = cancel.dataset.cancelPhaseLine;
    const panel = event.currentTarget;
    const mount = panel?.querySelector?.(`[data-phase-line-panel="${CSS.escape(graphKey)}"]`);
    const chartPanel = mount?.closest(".chart-panel");
    if (!mount || !chartPanel) return;
    mount.outerHTML = renderCustomPhaseLineManager(graphKey, phaseLineSeriesFromPanel(chartPanel));
    return;
  }

  const cancelTreatment = event.target.closest("[data-cancel-treatment-phase-line]");
  if (cancelTreatment) {
    const graphKey = cancelTreatment.dataset.cancelTreatmentPhaseLine;
    const panel = event.currentTarget;
    const mount = panel?.querySelector?.(`[data-phase-line-panel="${CSS.escape(graphKey)}"]`);
    const chartPanel = mount?.closest(".chart-panel");
    if (!mount || !chartPanel) return;
    mount.outerHTML = renderCustomPhaseLineManager(graphKey, phaseLineSeriesFromPanel(chartPanel));
    return;
  }

  const hideTreatment = event.target.closest("[data-hide-treatment-phase-line]");
  if (hideTreatment) {
    const graphKey = hideTreatment.dataset.hideTreatmentPhaseLine;
    const currentLine = graphTreatmentPhaseLine(graphKey, phaseLineSeriesFromPanel(hideTreatment.closest(".chart-panel")));
    if (!currentLine) return;
    if (!window.confirm(`Hide the "${currentLine.label || "Treatment"}" phase line for this graph?`)) return;
    setTreatmentPhaseOverrideForGraph(graphKey, buildTreatmentPhaseLineRecord(graphKey, {
      date: currentLine.date,
      label: currentLine.label || "Treatment",
      lineStyle: currentLine.lineStyle === "dashed" ? "dashed" : "solid",
      note: currentLine.note || "",
      source: "user",
      hidden: true,
      deleted: false
    }));
    markReportDraftDirty();
    await persistGraphPhaseLineUiChange({
      successMessage: "Treatment phase line hidden for this graph.",
      failureMessage: "Could not save treatment phase line changes",
      control: hideTreatment
    });
    return;
  }

  const resetTreatment = event.target.closest("[data-reset-treatment-phase-line]");
  if (resetTreatment) {
    const graphKey = resetTreatment.dataset.resetTreatmentPhaseLine;
    if (!window.confirm("Clear the treatment phase configuration? Observations will no longer be classified as Baseline or Treatment.")) return;
    setTreatmentPhaseOverrideForGraph(graphKey, null);
    markReportDraftDirty();
    await persistGraphPhaseLineUiChange({
      successMessage: "Treatment phase configuration cleared.",
      failureMessage: "Could not save treatment phase line changes",
      control: resetTreatment
    });
    return;
  }

  const deleteTreatment = event.target.closest("[data-delete-treatment-phase-line]");
  if (deleteTreatment) {
    const graphKey = deleteTreatment.dataset.deleteTreatmentPhaseLine;
    const currentLine = graphTreatmentPhaseLine(graphKey, phaseLineSeriesFromPanel(deleteTreatment.closest(".chart-panel")))
      || treatmentPhaseRecordForGraph(graphKey);
    if (!currentLine) return;
    if (!window.confirm(`Delete the "${currentLine.label || "Treatment"}" treatment phase line for this graph?`)) return;
    setTreatmentPhaseOverrideForGraph(graphKey, buildTreatmentPhaseLineRecord(graphKey, {
      date: currentLine.date,
      label: currentLine.label || "Treatment",
      lineStyle: currentLine.lineStyle === "dashed" ? "dashed" : "solid",
      note: currentLine.note || "",
      source: "user",
      hidden: false,
      deleted: true
    }));
    markReportDraftDirty();
    await persistGraphPhaseLineUiChange({
      successMessage: "Treatment phase line deleted; default rule restored when enough graph data are available.",
      failureMessage: "Could not save treatment phase line changes",
      control: deleteTreatment
    });
    return;
  }

  const remove = event.target.closest("[data-delete-phase-line]");
  if (!remove) return;
  const graphKey = remove.dataset.deletePhaseLine;
  const phaseLineId = remove.dataset.phaseLineId;
  const line = customPhaseLinesForGraph(graphKey).find((item) => item.id === phaseLineId);
  if (!line) return;
  const phaseLineName = line.label ? `"${line.label}"` : "unlabeled";
  if (graphKey.startsWith("behavior:") && (!canEditClinical() || line.editable === false || clinicalPhaseOf(line))) return;
  const kind = graphKey.startsWith("behavior:") ? "event marker" : "phase line";
  if (!window.confirm(`Delete the ${phaseLineName} ${kind} from this graph?`)) return;
  setCustomPhaseLinesForGraph(graphKey, customPhaseLinesForGraph(graphKey).filter((item) => item.id !== phaseLineId));
  markReportDraftDirty();
  await persistGraphPhaseLineUiChange({
    successMessage: line.label ? `Removed ${kind} "${line.label}".` : "Removed unlabeled phase line.",
    failureMessage: "Could not save phase line changes",
    control: remove
  });
}

async function handleGraphPhaseLineSubmit(event) {
  const form = event.target.closest("[data-phase-line-form]");
  if (!form) return;
  event.preventDefault();
  const graphKey = form.dataset.phaseLineForm;
  const formKind = form.dataset.phaseLineKind || "environmental";
  const values = new FormData(form);
  const date = String(values.get("phaseLineDate") || "").trim();
  const label = String(values.get("phaseLineLabel") || "").trim();
  const lineStyle = String(values.get("phaseLineStyle") || "dashed").trim() === "solid" ? "solid" : "dashed";
  const note = String(values.get("phaseLineNote") || "").trim();
  const existingId = String(values.get("phaseLineId") || "").trim();
  const startDate = form.dataset.startDate || "";
  const endDate = form.dataset.endDate || "";
  const eventMarker = graphKey.startsWith("behavior:") && graphKey !== "behavior:overview";
  if (graphKey.startsWith("behavior:") && !canEditClinical()) return;
  if (eventMarker && existingId) {
    const saved = customPhaseLinesForGraph(graphKey).find(line => line.id === existingId);
    if (!saved || saved.editable === false || clinicalPhaseOf(saved)) return;
  }
  if (eventMarker && (!label || label.length > 80 || label.toLowerCase() === "target mastered")) {
    graphsMessage.textContent = "Enter an event label of up to 80 characters. Target mastered is reserved for mastery annotations.";
    return;
  }
  if (graphKey.startsWith("behavior:") && (formKind === "treatment" || clinicalPhaseOf({ label }))) {
    graphsMessage.textContent = "Use Treatment Plan to set clinical phases. Choose a different label for an environmental annotation.";
    return;
  }
  if (!date || (formKind === "treatment" && !label)) {
    graphsMessage.textContent = formKind === "treatment"
      ? "Treatment phase line date and label are required."
      : "Phase line date is required.";
    return;
  }
  if ((startDate && date < startDate) || (endDate && date > endDate)) {
    graphsMessage.textContent = `Phase line date must be between ${formatGraphDate(startDate)} and ${formatGraphDate(endDate)} for this graph.`;
    return;
  }
  if (formKind === "treatment") {
    const submitButton = form.querySelector('button[type="submit"]');
    const seriesDates = [...new Set(phaseLineSeriesFromPanel(form.closest(".chart-panel")).flatMap((item) => (item.points || []).map((point) => point.x)).filter(Boolean))].sort();
    if (seriesDates.length >= 2 && date <= seriesDates[0]) {
      graphsMessage.textContent = `Treatment phase line must occur after the first baseline date (${formatGraphDate(seriesDates[0])}).`;
      return;
    }
    setTreatmentPhaseOverrideForGraph(graphKey, {
      ...buildTreatmentPhaseLineRecord(graphKey, {
        id: existingId || `${graphKey}:treatment`,
        date,
        label,
        lineStyle,
        note,
        source: "user",
        hidden: false,
        deleted: false
      })
    });
    markReportDraftDirty();
    await persistGraphPhaseLineUiChange({
      successMessage: `Updated treatment phase line "${label}".`,
      failureMessage: "Could not save treatment phase line changes",
      control: submitButton
    });
    return;
  }

  const nextLines = [
    ...customPhaseLinesForGraph(graphKey).filter((line) => line.id !== existingId),
    {
      id: existingId || cryptoId(),
      ...graphPhaseLineMeta(graphKey),
      date,
      label,
      lineStyle,
      note,
      phaseType: "environmental",
      source: "user",
      editable: true,
      hidden: false,
      deleted: false,
      createdAt: customPhaseLinesForGraph(graphKey).find((line) => line.id === existingId)?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }
  ];
  setCustomPhaseLinesForGraph(graphKey, nextLines);
  if (eventMarker && values.get("link97155")) {
    state.graphPhaseSaves.get(currentClient().id).activity = {
      markerId: nextLines.at(-1).id, sessionContext: current97155SessionContext()
    };
  }
  markReportDraftDirty();
  await persistGraphPhaseLineUiChange({
    successMessage: eventMarker ? `${existingId ? "Updated" : "Added"} event marker "${label}".` : existingId
      ? (label ? `Updated phase line "${label}".` : "Updated unlabeled phase line.")
      : (label ? `Added phase line "${label}".` : "Added unlabeled phase line."),
    failureMessage: "Could not save phase line changes",
    control: form.querySelector('button[type="submit"]')
  });
}

function phaseLineSeriesFromPanel(chartPanel) {
  const graphKey = chartPanel?.querySelector?.("[data-phase-line-panel]")?.dataset.phaseLinePanel || "";
  if (!graphKey) return [];
  const sessions = currentView() === "report"
    ? filteredReportSessions().slice().reverse()
    : currentSessions().slice().reverse();
  if (graphKey.startsWith("skill:")) {
    const program = clientPrograms().find((item) => item.id === graphKey.slice("skill:".length));
    return program ? buildProgramSkillChart(program, currentView() === "graphs" ? skillGraphSessions() : sessions).series : [];
  }
  if (graphKey === "behavior:overview") {
    return behaviorChartSeries(sessions);
  }
  if (graphKey.startsWith("behavior:")) {
    return buildBehaviorChart(graphKey.slice("behavior:".length), sessions)?.series || [];
  }
  if (graphKey.startsWith("parent:")) {
    const goalKey = graphKey.slice("parent:".length);
    return buildParentTrainingChartModels(sessions).find((chart) => chart.goalKey === goalKey)?.series || [];
  }
  return [];
}

function rerenderGraphSurfaces() {
  if (currentView() === "graphs") renderCharts();
  if (reportPreview?.innerHTML) renderFunderReportPreview();
}

function handleGenerateFunderReport(event) {
  event.preventDefault();
  renderReportSummary();
  const issue = reportSessionIssue();
  if (issue) {
    funderExportStatus.textContent = issue;
    renderFunderReportPreview();
    return;
  }
  const client = currentClient();
  const values = new FormData(reportForm);
  renderFunderReportPreview();
  createAuditEvent({
    action: "funder-report-generated",
    clientId: client?.id,
    details: {
      startDate: values.get("startDate"),
      endDate: values.get("endDate")
    }
  }).then(() => refreshAuditLog(false)).catch(() => {});
  funderExportStatus.textContent = "Report generated. Use Print report to save as PDF, or download a text/HTML copy.";
}

async function handleDownloadFunderReport(format) {
  const reportDocument = reportPreview.querySelector(".report-document");
  if (!reportDocument) {
    funderExportStatus.textContent = "Generate the funder report before downloading.";
    return;
  }
  await prepareFunderReportForExport();
  const base = funderReportFileBase();
  if (format === "html") {
    const html = await funderReportHtml(reportDocument);
    downloadFile(`${base}.html`, html, "text/html");
  } else {
    downloadFile(`${base}.txt`, reportDocument.innerText, "text/plain");
  }
  funderExportStatus.textContent = `Funder report ${format === "html" ? "HTML" : "text"} downloaded.`;
  createAuditEvent({
    action: "funder-report-exported",
    clientId: currentClient()?.id,
    details: {
      format,
      startDate: reportForm.elements.startDate.value,
      endDate: reportForm.elements.endDate.value
    }
  }).then(() => refreshAuditLog(false)).catch(() => {});
}

async function handlePrintFunderReport() {
  const reportDocument = reportPreview.querySelector(".report-document");
  if (!reportDocument) {
    funderExportStatus.textContent = "Generate the funder report before printing.";
    return;
  }
  await prepareFunderReportForExport();
  window.print();
}

async function prepareFunderReportForExport() {
  const reportDocument = reportPreview.querySelector(".report-document");
  if (!reportDocument) return;
  drawFunderReportCharts(filteredReportSessions().slice().reverse(), { force: true });
  await loadDeferredReportAttachmentImages(reportDocument, { forceAll: true });
}

function handleReportPreviewToggle(event) {
  const preview = event.target.closest?.("[data-report-attachment-preview]");
  if (!preview?.open) return;
  void loadDeferredReportAttachmentImages(preview);
}

async function loadDeferredReportAttachmentImages(root = reportPreview, { forceAll = false } = {}) {
  const images = [...root.querySelectorAll("img[data-report-attachment-src]")].filter((image) => {
    if (forceAll) return true;
    return !image.closest("details") || image.closest("details").open;
  });
  images.forEach((image) => {
    image.src = image.dataset.reportAttachmentSrc;
    image.removeAttribute("data-report-attachment-src");
  });
  await Promise.allSettled(images.map(waitForImageReady));
}

function waitForImageReady(image) {
  if (!image.src || image.complete) return Promise.resolve();
  return new Promise((resolve) => {
    image.addEventListener("load", resolve, { once: true });
    image.addEventListener("error", resolve, { once: true });
  });
}

function funderReportFileBase() {
  const client = currentClient();
  const startDate = reportForm.elements.startDate.value || "start";
  const endDate = reportForm.elements.endDate.value || "end";
  return `${safeFilename(client?.name || "client")}-funder-report-${startDate}-to-${endDate}`;
}

async function funderReportHtml(reportDocument) {
  const clone = reportDocument.cloneNode(true);
  replaceReportCanvases(reportDocument, clone);
  await inlineReportImages(clone);
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>${escapeHtml(funderReportFileBase())}</title>
    <style>
      body { font-family: Arial, sans-serif; color: #17212b; margin: 32px; line-height: 1.45; }
      h1, h2, h3, h4, p { margin-top: 0; }
      h2 { font-size: 24px; margin-bottom: 4px; }
      h3 { border-top: 1px solid #cfd7df; padding-top: 14px; margin-top: 22px; }
      table { border-collapse: collapse; width: 100%; margin: 10px 0 18px; }
      th, td { border: 1px solid #9aa6b2; padding: 7px; text-align: left; vertical-align: top; }
      th { background: #eef2f5; }
      img { max-width: 100%; height: auto; }
      .eyebrow { text-transform: uppercase; letter-spacing: .08em; font-size: 11px; color: #5f6b76; }
      .report-stat-grid, .report-detail-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin: 14px 0; }
      .report-detail-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
      .report-stat-grid div, .report-detail-grid div, .program-report-info { border: 1px solid #d6dde3; padding: 8px; }
      .report-stat-grid strong, .report-detail-grid strong { display: block; }
      .chart-panel { page-break-inside: avoid; break-inside: avoid; margin-bottom: 18px; }
      .report-signature { margin-top: 28px; }
      @page { margin: 0.65in; }
      @media print {
        body { margin: 0; }
        section, .chart-panel, table, .program-report-info { break-inside: avoid; page-break-inside: avoid; }
      }
    </style>
  </head>
  <body>
    ${clone.outerHTML}
  </body>
</html>`;
}

function replaceReportCanvases(source, clone) {
  const sourceCanvases = [...source.querySelectorAll("canvas")];
  [...clone.querySelectorAll("canvas")].forEach((canvas, index) => {
    const sourceCanvas = sourceCanvases[index];
    if (!sourceCanvas) return;
    const image = document.createElement("img");
    image.alt = canvas.closest(".chart-panel")?.querySelector("h3, h4")?.textContent || "Report chart";
    try {
      image.src = sourceCanvas.toDataURL("image/png");
    } catch (error) {
      image.alt = "Chart image could not be embedded.";
    }
    image.width = sourceCanvas.width;
    image.height = sourceCanvas.height;
    canvas.replaceWith(image);
  });
}

async function inlineReportImages(container) {
  const images = [...container.querySelectorAll("img")].filter((image) => image.src.startsWith("blob:") || (image.closest(".report-upload-preview") && image.src && !image.src.startsWith("data:")));
  await Promise.all(images.map(async (image) => {
    try {
      const blob = await fetch(image.src).then((response) => {
        if (!response.ok) throw new Error("Image unavailable");
        return response.blob();
      });
      image.src = await blobToDataUrl(blob);
    } catch (error) {
      image.removeAttribute("src");
      image.alt = `${image.alt || "Uploaded image"} could not be embedded.`;
    }
  }));
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function reportSessionIssue() {
  const { startDate, endDate } = reportForm.elements;
  if (!validReportDate(startDate.value) || !validReportDate(endDate.value) || startDate.value > endDate.value) {
    return "Select a valid reporting period.";
  }
  if (state.sessionsLoadError) return "Session records could not be loaded.";
  if (state.sessionsLoading || !hasFullClientSessions(state.activeClientId)) return "Loading session records…";
  return "";
}

function currentReportSessionCounts(startDate = reportForm.elements.startDate.value, endDate = reportForm.elements.endDate.value) {
  return reportSessionCounts(currentSessions(), currentClient(), startDate, endDate);
}

function filteredReportSessions(startDate = reportForm.elements.startDate.value, endDate = reportForm.elements.endDate.value) {
  return reportSessionRecords(currentSessions(), state.activeClientId, startDate, endDate);
}

function reportTargetCount(sessions, context = null, addressed = null) {
  const programs = context?.programs || clientPrograms();
  const dates = skillIntroductionDates(programs, context?.planChangeLog || currentClient()?.planChangeLog);
  const measured = addressed?.targets || new Set();
  for (const session of sessions) {
    if (session.cancelled || session.canceled || session.cancelledAt || session.canceledAt ||
      [session.status, session.sessionStatus, session.noteStatus].some(status => /^cancell?ed$/i.test(String(status).trim()))) continue;
    // Older sessions may store a program score without an individual target.
    if (addressed) for (const entry of session.programs || []) {
      if (entry.programId && !entry.targets?.length && !isActualTargetEntry(entry)
        && skillObservationValue(entry, undefined, session) !== null) addressed.programs.add(entry.programId);
    }
    for (const target of readSessionTargetEntries(session, { includeRepeated: true, programs })) {
      if (!target.programId || !isActualTargetEntry(target)) continue;
      const key = JSON.stringify([target.programId, target.targetId]);
      if (session.date < dates.get(key) || skillObservationValue(target, undefined, session) === null) continue;
      measured.add(key);
      addressed?.programs.add(target.programId);
    }
  }
  return measured.size;
}

function renderMasteredTargetsSummary(startDate, endDate) {
  const masteredTargets = masteredTargetsForRange(startDate, endDate);
  if (!masteredTargets.length) {
    return "<p>No targets were marked mastered during this reporting period.</p>";
  }
  return `
    <p>The following targets were mastered during this reporting period:</p>
    <ul class="mastered-target-list">
      ${masteredTargets.map((target) => `
        <li>
          <strong>${escapeHtml(target.targetName)}</strong>
          <span>${escapeHtml(target.programName)}${target.domain ? `, ${escapeHtml(target.domain)}` : ""} - mastered ${formatDate(target.date)}</span>
        </li>
      `).join("")}
    </ul>
  `;
}

function masteredTargetsForRange(startDate, endDate) {
  return (currentClient()?.planChangeLog || [])
    .filter((change) => (
      change.type === "target-status-changed"
      && change.toStatus === "mastered"
      && (!startDate || change.date >= startDate)
      && (!endDate || change.date <= endDate)
    ))
    .sort((a, b) => a.date.localeCompare(b.date) || a.targetName.localeCompare(b.targetName));
}

function renderParentTrainingReportSummary(startDate, endDate, options = {}) {
  const model = parentTrainingReportModel(startDate, endDate);
  const summaryText = String(options.summaryText || model.summaryText || "").trim();
  const recommendationText = String(options.recommendationText || model.recommendationText || "").trim();

  return `
    <div class="report-detail-grid">
      <div><strong>Parent-training records reviewed</strong><span>${model.sessionCount}</span></div>
      <div title="${escapeHtml(completedSessionDisclosure)}"><strong>Sessions completed</strong><span>${model.completed}</span></div>
      <div><strong>Average caregiver fidelity</strong><span>${model.averageFidelity !== null ? `${model.averageFidelity}%` : "No data"}</span></div>
      <div><strong>Caregivers listed</strong><span>${escapeHtml(model.caregivers.join(", ") || "Not specified")}</span></div>
      <div><strong>Parent training focus</strong><span>${escapeHtml(model.focusAreas.join(", ") || "Not specified")}</span></div>
    </div>
    <section class="report-parent-training-summary">
      <h4>Progress summary</h4>
      ${renderParentTrainingProgressSummary(summaryText)}
    </section>
    ${model.activeGoals.length ? `
      <section class="report-parent-training-summary">
        <h4>Active parent-training goals</h4>
        <ul class="mastered-target-list">
          ${model.activeGoals.map((goal) => `
            <li>
              <strong>${escapeHtml(parentTrainingGoalLabel(goal))}</strong>
            </li>
          `).join("")}
        </ul>
      </section>
    ` : ""}
    ${model.masteredGoals.length ? `
      <section class="report-parent-training-summary">
        <h4>Mastered parent-training goals</h4>
        <ul class="mastered-target-list">
          ${model.masteredGoals.map((goal) => `
            <li>
              <strong>${escapeHtml(parentTrainingGoalLabel(goal))}</strong>
            </li>
          `).join("")}
        </ul>
      </section>
    ` : ""}
    <section class="report-parent-training-summary">
      <h4>Recommendations / next steps</h4>
      ${reportParagraph(recommendationText)}
    </section>
  `;
}

function renderParentTrainingProgressSummary(value) {
  const lines = String(value || "")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length) return "<p></p>";

  const sections = [];
  let paragraphBuffer = [];
  let listHeading = "";
  let listItems = [];
  let tableLines = [];

  const flushParagraph = () => {
    if (!paragraphBuffer.length) return;
    sections.push(`<p>${escapeHtml(paragraphBuffer.join(" "))}</p>`);
    paragraphBuffer = [];
  };
  const flushList = () => {
    if (!listHeading && !listItems.length) return;
    if (listHeading) sections.push(`<p><strong>${escapeHtml(listHeading)}</strong></p>`);
    if (listItems.length) {
      sections.push(`
        <ul class="mastered-target-list">
          ${listItems.map((item) => `<li><strong>${escapeHtml(item)}</strong></li>`).join("")}
        </ul>
      `);
    }
    listHeading = "";
    listItems = [];
  };
  const flushTable = () => {
    if (!tableLines.length) return;
    const parsedRows = tableLines
      .map((line) => line.split("|").map((cell) => cell.trim()).filter((cell, index, cells) => !(index === 0 && !cell && cells.length > 1) && !(index === cells.length - 1 && !cell)))
      .filter((cells) => cells.length);
    tableLines = [];
    if (parsedRows.length < 2) {
      paragraphBuffer.push(...parsedRows.map((cells) => cells.join(" ")));
      return;
    }
    const [headerRow, ...bodyRows] = parsedRows;
    const dataRows = bodyRows.filter((cells) => !cells.every((cell) => /^:?-{3,}:?$/.test(cell)));
    if (!dataRows.length) return;
    sections.push(`
      <div class="report-table-wrap">
        <table class="fade-plan-table report-breakdown-table">
          <thead>
            <tr>${headerRow.map((cell) => `<th>${escapeHtml(cell)}</th>`).join("")}</tr>
          </thead>
          <tbody>
            ${dataRows.map((cells) => `<tr>${cells.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("")}
          </tbody>
        </table>
      </div>
    `);
  };

  lines.forEach((line) => {
    if (/^\|.+\|$/.test(line)) {
      flushParagraph();
      flushList();
      tableLines.push(line);
      return;
    }
    if (tableLines.length) flushTable();
    if (line.startsWith("- ")) {
      flushParagraph();
      listItems.push(line.slice(2).trim());
      return;
    }
    if (line.endsWith(":")) {
      flushParagraph();
      flushList();
      listHeading = line;
      return;
    }
    if (listItems.length) flushList();
    paragraphBuffer.push(line);
  });

  flushParagraph();
  flushList();
  flushTable();
  return sections.join("");
}

function parentTrainingSessionsForRange(startDate, endDate) {
  return filteredReportSessions(startDate, endDate)
    .filter(isParentTrainingRecord)
    .sort((a, b) => a.date.localeCompare(b.date));
}

function reportChartSpecs() {
  return [
    { selector: "#report-behavior-charts", kind: "behavior-details", label: "Behavior detail graphs" },
    { selector: "#report-skill-charts", kind: "skills", label: "Skill acquisition graphs" },
    { selector: "#report-parent-training-charts", kind: "parent-training", label: "Parent training graphs" }
  ];
}

function drawFunderReportCharts(sessions, { force = false } = {}) {
  const context = reportClinicalContext();
  const renderImmediately = force || document.querySelector("#report-graph-picker")?.open;
  state.reportChartObserver?.disconnect?.();
  state.reportChartObserver = null;
  reportChartSpecs().forEach((spec) => {
    const container = reportPreview.querySelector(spec.selector);
    if (!container) return;
    if (force && container.dataset.reportChartRendered === "true") return;
    container.dataset.reportChartKind = spec.kind;
    container.dataset.reportChartRendered = "false";
    if (renderImmediately) {
      renderReportChartSection(container, sessions, spec.kind, context);
      return;
    }
    container.innerHTML = `<article class="chart-panel report-chart-placeholder"><p class="muted">Loading ${escapeHtml(spec.label.toLowerCase())} when visible...</p></article>`;
  });
  if (renderImmediately) return;
  if (!("IntersectionObserver" in window)) {
    reportChartSpecs().forEach((spec) => {
      const container = reportPreview.querySelector(spec.selector);
      if (container) renderReportChartSection(container, sessions, spec.kind, context);
    });
    return;
  }
  state.reportChartObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      const container = entry.target;
      state.reportChartObserver?.unobserve(container);
      renderReportChartSection(container, sessions, container.dataset.reportChartKind, context);
    });
  }, { rootMargin: "240px 0px", threshold: 0.01 });
  reportChartSpecs().forEach((spec) => {
    const container = reportPreview.querySelector(spec.selector);
    if (container) state.reportChartObserver.observe(container);
  });
}

function renderReportChartSection(container, sessions, kind, context = null) {
  if (!container || container.dataset.reportChartRendered === "true") return;
  container.dataset.reportChartRendered = "true";
  const period = [reportForm.elements.startDate.value, reportForm.elements.endDate.value];
  const behavior = kind.startsWith("behavior-");
  const history = behavior ? reportSessionRecords(currentSessions(), state.activeClientId).reverse() : [];
  const entireHistory = behavior && document.querySelector("#report-behavior-range").value === "history";
  if (behavior) {
    // Fold a saved overview exclusion into the corresponding individual controls.
    for (const key of [...state.reportExcludedGraphs]) {
      let parts;
      try { parts = JSON.parse(key); } catch { continue; }
      if (!Array.isArray(parts) || parts[0] !== period[0] || parts[1] !== period[1] || parts[2] !== "overview") continue;
      if (parts[3] === "behavior") state.reportExcludedGraphs.add(JSON.stringify([...period,...parts.slice(3)]));
      else if (parts[3] === "combined") {
        for (const series of behaviorChartSeries(sessions, context?.behaviors)) {
          if (series.points.some(p => p.measurementType === parts[4])) {
            state.reportExcludedGraphs.add(JSON.stringify([...period,"behavior",series.meta.behaviorId,parts[4]]));
          }
        }
      }
      state.reportExcludedGraphs.delete(key);
    }
    if (entireHistory) sessions = history;
  }
  if (kind === "skills") {
    drawSkillChartSet(sessions, container, "report-program-chart", true, context);
  } else if (kind === "behavior-details") {
    const allBehaviorSeries = behaviorChartSeries(history, context?.behaviors);
    // Preserve overview annotations visually without assigning a combined
    // treatment boundary to every individual behavior.
    const overview = context ? snapshotPhaseConfig(context, "behavior:overview") : graphPhaseConfig("behavior:overview");
    const overviewMarkers = [...overview.phaseMarkers, overview.treatmentPhaseLine]
      .filter(line => line?.date && !line.hidden && !line.deleted)
      .map(line => ({ id: line.id, date: line.date, lineStyle: line.lineStyle, note: line.note,
        label: "Overview · " + (line.label || "Phase change"), phaseType: "environmentalChange" }));
    drawBehaviorChartSet(sessions, container, "report-behavior-chart", {
      range: {
        startDate: entireHistory ? "" : period[0],
        endDate: entireHistory ? "" : period[1],
        label: entireHistory ? "Entire treatment history" : "Authorization period"
      },
      allSeries: allBehaviorSeries,
      reportFrequencyLevels: true,
      overviewMarkers,
      behaviorPhaseEnd: period[1],
      context,
      visibleBehaviorIds: (context?.behaviors || clientBehaviors()).map((behavior) => behavior.id)
    });
  } else if (kind === "parent-training") {
    drawParentTrainingChartSet(sessions, container, "report-parent-training-chart", {
      readOnly: true, context,
      reportField: "parentTrainingSummary",
      emptyMessage: "No parent-training observations are available to graph during this reporting period."
    });
  }
  const choices = applyReportGraphInclusion(container, kind, period, state.reportExcludedGraphs, renderReportGraphAnalysisMarkup, entireHistory ? "Entire treatment history" : "Authorization period");
  if (kind === "behavior-details") {
    const levels = renderReportBehaviorLevels(container, history, period[1]);
    const mount = container.parentElement.querySelector("[data-report-behavior-objectives]");
    const model = behaviorObjectiveReport({
      behaviors: context?.behaviors || clientBehaviors(), history, levels, clientId: state.activeClientId,
      start: period[0], end: period[1], today: context?.preparationDate || dateInputValue(),
      phaseConfig: id => context ? snapshotPhaseConfig(context, graphTrendKey("behavior", id))
        : graphPhaseConfig(graphTrendKey("behavior", id))
    });
    mount.innerHTML = renderBehaviorObjectives(model, escapeHtml);
  }
  const list = reportForm.querySelector(`[data-graph-choices="${kind}"]`);
  if (list) {
    list.innerHTML = [...choices].map(([key, label]) => `
      <label><input type="checkbox" data-report-graph-choice="${escapeHtml(key)}"
        ${state.reportExcludedGraphs.has(key) ? "" : "checked"} ${canEditClinical() ? "" : "disabled"}> ${escapeHtml(label)}</label>
    `).join("");
    list.parentElement.hidden = !choices.size;
  }
}

function renderReportBehaviorLevels(container, history, end) {
  const plots = new Map();
  const configs = new Map();
  for (const canvas of container.querySelectorAll("canvas")) {
    const rendered = canvas.__clinicalGraphRenderState;
    const item = rendered?.series[0];
    if (item?.points[0]?.measurementType !== "frequency") continue;
    const id = item.meta.behaviorId;
    plots.set(id, { canvas, name: item.name });
    configs.set(id, rendered.options);
  }
  if (!plots.size) return new Map();
  const levels = behaviorLevels(history, end, configs);
  for (const [id, rows] of levels) {
    const { canvas, name } = plots.get(id);
    const panel = canvas.closest(".chart-panel");
    // Excluding other units can regenerate a frequency-only graph analysis.
    panel.querySelector("[data-behavior-analysis] .report-graph-analysis")?.remove();
    const anchor = canvas.__graphInspection?.surface || canvas;
    anchor.insertAdjacentHTML("afterend", `
      <div class="behavior-levels report-table-wrap">
        <table class="fade-plan-table report-breakdown-table" aria-label="${escapeHtml(name)} frequency levels">
          <thead><tr><th scope="col">Metric</th><th scope="col">Average instances per session</th></tr></thead>
          <tbody>${rows.map(row => `
            <tr>
              <td>${row.label}<br><small>${row.start ? row.start + " to " + row.end : "Through " + end} · ${row.count} session${row.count === 1 ? "" : "s"}</small></td>
              <td>${row.average ?? "Insufficient data"}</td>
            </tr>`).join("")}</tbody>
        </table>
        <p>${escapeHtml(behaviorNarrative(name, rows))}</p>
      </div>`);
  }
  return levels;
}

function renderCharts() {
  state.graphAnalysisRenderToken += 1;
  state.graphDataManagerRows = {};
  if (state.graphAnalysisTaskId) {
    window.clearTimeout(state.graphAnalysisTaskId);
    state.graphAnalysisTaskId = 0;
  }
  if (state.sessionsLoading) {
    graphDomainTabs.innerHTML = "";
    graphRangeControls.innerHTML = "";
    renderGraphScopeTabs();
    skillCharts.innerHTML = '<article class="chart-panel"><p class="muted">Loading graph data...</p></article>';
    behaviorCharts.innerHTML = "";
    parentTrainingCharts.innerHTML = "";
    if (behaviorGraphControls) behaviorGraphControls.innerHTML = '<p class="muted">Loading graph data...</p>';
    if (graphsMessage) graphsMessage.textContent = "Loading graph data...";
    return;
  }

  const scope = graphScopeVisibility(state.activeGraphTab);
  const range = scope.showSkillCharts ? skillGraphRange() : behaviorGraphRange();
  renderGraphRangeControls(range);
  renderGraphScopeTabs();
  if (graphsMessage) {
    graphsMessage.textContent = state.sessionsLoadError || "";
  }
  behaviorChartPanel?.classList.toggle("hidden", !scope.showBehaviorGraphs);
  behaviorCharts.classList.toggle("hidden", !scope.showBehaviorGraphs);
  parentTrainingCharts.classList.toggle("hidden", !scope.showParentTrainingCharts);
  graphDomainTabs.classList.toggle("hidden", !scope.showSkillCharts);
  try {
    if (scope.showSkillCharts) {
      renderSkillCharts(range);
      behaviorCharts.innerHTML = "";
      parentTrainingCharts.innerHTML = "";
      return;
    }

    graphDomainTabs.innerHTML = "";
    const allSessions = currentSessions().slice().reverse();
    const sessions = filterSessionsByGraphRange(allSessions, range);
    if (scope.showParentTrainingCharts) {
      skillCharts.innerHTML = "";
      behaviorCharts.innerHTML = "";
      drawParentTrainingChartSet(sessions, parentTrainingCharts, "parent-training-chart", {
        layoutMode: "graphs",
        readOnly: false,
        reportField: "parentTrainingSummary",
        emptyMessage: "No caregiver training graph data available."
      });
      return;
    }

    skillCharts.innerHTML = "";
    parentTrainingCharts.innerHTML = "";
    renderBehaviorGraphControls();
    const allBehaviorSeries = behaviorChartSeries(allSessions);
    const visibleIds = visibleBehaviorIds();
    const behaviorSeries = filterSeriesPointsByDateRange(allBehaviorSeries, range, {
      includeSeriesIds: visibleIds
    });
    const behaviorOverviewGraphKey = graphTrendKey("behavior", "overview");
    const behaviorOverviewPhaseConfig = graphPhaseConfig(behaviorOverviewGraphKey, behaviorSeries);
    const behaviorPhases = new Map(allBehaviorSeries.map(item => [item.meta.behaviorId,
      behaviorPhaseRecords(graphPhaseConfig(graphTrendKey("behavior", item.meta.behaviorId)))]));
    drawBehaviorMeasurementChart(document.querySelector("#behavior-chart"), behaviorSeries, {
      layoutMode: "graphs",
      yStep: 1,
      yLabel: "frequency",
      emptyMessage: "Save a session to graph behavior observations",
      behaviorPhases,
      eventRange: range,
      phaseMarkers: behaviorOverviewPhaseConfig.phaseMarkers,
      treatmentPhaseLine: behaviorOverviewPhaseConfig.treatmentPhaseLine,
      graphType: "behavior",
      showTrendLine: trendLineEnabled(behaviorOverviewGraphKey),
      showPointMarkers: state.behaviorGraphShowPoints,
      suppressAutoTreatmentBoundary: anySeriesDataBeforeRange(allBehaviorSeries, range.startDate)
    });
    const behaviorOverviewScrollWrap = document.querySelector("#behavior-chart")?.parentElement;
    behaviorOverviewScrollWrap?.classList.remove("is-scrollable");
    const behaviorChartContainer = document.querySelector("#behavior-chart")?.closest(".chart-panel");
    const overviewGate = behaviorMeasurementGate(behaviorSeries);
    renderGraphLegend(behaviorChartContainer, overviewGate.series, {
      showTrendLine: !overviewGate.blocked && trendLineEnabled(behaviorOverviewGraphKey),
      graphKey: overviewGate.blocked ? null : behaviorOverviewGraphKey
    });
    if (behaviorChartContainer) {
      behaviorChartContainer.querySelector(".graph-analysis-panel")?.remove();
      behaviorChartContainer.querySelector(".graph-phase-line-panel")?.remove();
      behaviorChartContainer.insertAdjacentHTML("beforeend", '<div class="graph-analysis-panel"><p class="muted">Loading graph analysis...</p></div>');
      behaviorChartContainer.insertAdjacentHTML("beforeend", renderCustomPhaseLineManager(
        behaviorOverviewGraphKey,
        behaviorSeries
      ));
      const analysisMount = behaviorChartContainer.querySelector('.graph-analysis-panel');
      if (analysisMount) {
        void queueGraphAnalysis(() => {
          const behaviorOverviewAnalysis = buildBehaviorMeasurementAnalysis(
            state.behaviorGraphAnalyzeAllData
              ? allBehaviorSeries.filter((series) => visibleBehaviorIds().includes(series.meta?.behaviorId))
              : behaviorSeries,
            {
              graphType: "behavior",
              behaviorPhases,
              phaseMarkers: behaviorOverviewPhaseConfig.phaseMarkers,
              treatmentPhaseLine: behaviorOverviewPhaseConfig.treatmentPhaseLine,
              rangeLabel: state.behaviorGraphAnalyzeAllData ? "All data" : range.label
            }
          );
          analysisMount.outerHTML = renderGraphAnalysisMarkup(
            behaviorOverviewAnalysis,
            behaviorOverviewGraphKey,
            {
              reportField: "progressSummary",
              rangeLabel: state.behaviorGraphAnalyzeAllData ? "All data" : range.label,
              startDate: state.behaviorGraphAnalyzeAllData ? "" : range.startDate
            }
          );
        });
      }
    }
    drawBehaviorChartSet(sessions, behaviorCharts, "behavior-single-chart", {
      layoutMode: "graphs",
      range,
      allSeries: allBehaviorSeries,
      visibleBehaviorIds: visibleBehaviorIds()
    });
  } catch (error) {
    console.error("Graphs view render failed", error);
    const fallback = '<article class="chart-panel"><p class="muted">We could not render these graphs yet. Try a smaller date range or reload the page.</p></article>';
    if (scope.showSkillCharts) skillCharts.innerHTML = fallback;
    if (scope.showBehaviorGraphs) behaviorCharts.innerHTML = fallback;
    if (scope.showParentTrainingCharts) parentTrainingCharts.innerHTML = fallback;
    if (graphsMessage) graphsMessage.textContent = "Graph rendering hit an error. Try a smaller date range or reload the page.";
  }
}

function renderGraphRangeControls(range) {
  const fields = { preset: "behaviorGraphRangePreset", startDate: "behaviorGraphCustomStart", endDate: "behaviorGraphCustomEnd" };
  const selection = { preset: state.behaviorGraphRangePreset, startDate: state.behaviorGraphCustomStart, endDate: state.behaviorGraphCustomEnd };
  bindGraphRangePicker(graphRangeControls, "behavior-graph-range-preset", selection, range, (field, value) => {
    state[fields[field]] = value;
    renderCharts();
  });
}

function bindGraphRangePicker(container, presetId, selection, range, onChange) {
  const currentPreset = selection.preset;
  const options = [
    ...(container === graphRangeControls ? [["default", "Default"]] : []),
    ["last30", "Last 30 days"],
    ["last60", "Last 60 days"],
    ["last90", "Last 90 days"],
    ["last6months", "Last 6 months"],
    ["last12months", "Last 12 months"],
    ["authorization", "Authorization period"],
    ["all", "All data"],
    ["custom", "Custom date range"]
  ];
  container.innerHTML = `
    <section class="graph-controls" aria-label="Graph date range">
      <div class="graph-controls-row">
        <label>
          Date range
          <select id="${presetId}" data-range-field="preset">
            ${options.map(([value, label]) => `<option value="${escapeHtml(value)}" ${value === currentPreset ? "selected" : ""}>${escapeHtml(label)}</option>`).join("")}
          </select>
        </label>
        ${currentPreset === "custom" ? `
          <label>
            Start date
            <input type="date" data-range-field="startDate" value="${escapeHtml(selection.startDate || "")}">
          </label>
          <label>
            End date
            <input type="date" data-range-field="endDate" value="${escapeHtml(selection.endDate || "")}">
          </label>
        ` : ""}
        <span class="graph-range-note">${escapeHtml(graphDisplayRangeLabel(range))}</span>
      </div>
    </section>
  `;
  for (const control of container.querySelectorAll("[data-range-field]")) {
    control.addEventListener("change", () => onChange(control.dataset.rangeField, control.value));
  }
}

function renderBehaviorGraphControls() {
  if (!behaviorGraphControls) return;
  const toggleMarkup = clientBehaviors().map((behavior) => `
    <label class="graph-toggle-pill">
      <input type="checkbox" data-behavior-visibility="${escapeHtml(behavior.id)}" ${state.hiddenBehaviorSeries[behavior.id] ? "" : "checked"}>
      <span>${escapeHtml(behavior.name)}</span>
    </label>
  `).join("");
  behaviorGraphControls.innerHTML = `
    <section class="graph-controls" aria-label="Behavior graph controls">
      <div class="graph-controls-row">
        <label class="graph-toggle-pill">
          <input type="checkbox" id="behavior-graph-show-points" ${state.behaviorGraphShowPoints ? "checked" : ""}>
          <span>Show data points</span>
        </label>
        <label class="graph-toggle-pill">
          <input type="checkbox" id="behavior-graph-analyze-all" ${state.behaviorGraphAnalyzeAllData ? "checked" : ""}>
          <span>Analyze all data</span>
        </label>
      </div>
      <div class="graph-controls-row">
        <div>
          <strong>Visible behaviors</strong>
          <div class="graph-toggle-list">${toggleMarkup || '<span class="muted">No behaviors configured.</span>'}</div>
        </div>
      </div>
    </section>
  `;
  behaviorGraphControls.querySelector("#behavior-graph-show-points")?.addEventListener("change", (event) => {
    state.behaviorGraphShowPoints = event.target.checked;
    renderCharts();
  });
  behaviorGraphControls.querySelector("#behavior-graph-analyze-all")?.addEventListener("change", (event) => {
    state.behaviorGraphAnalyzeAllData = event.target.checked;
    renderCharts();
  });
  behaviorGraphControls.querySelectorAll("[data-behavior-visibility]").forEach((checkbox) => {
    checkbox.addEventListener("change", (event) => {
      state.hiddenBehaviorSeries[event.target.dataset.behaviorVisibility] = !event.target.checked;
      renderCharts();
    });
  });
}

function renderGraphScopeTabs() {
  if (!graphScopeTabs) return;
  graphScopeTabs.innerHTML = ["skills", "behaviors", "parent"].map((tab) => `
    <button type="button" class="domain-tab ${tab === state.activeGraphTab ? "active" : ""}" data-graph-scope-tab="${tab}">
      ${tab === "skills" ? "Skills" : tab === "behaviors" ? "Behaviors" : "Caregiver Training"}
    </button>
  `).join("");
  graphScopeTabs.querySelectorAll("[data-graph-scope-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      if (state.activeGraphTab === button.dataset.graphScopeTab) return;
      state.activeGraphTab = button.dataset.graphScopeTab;
      renderCharts();
    });
  });
}

function filterSessionsByGraphRange(sessions, range) {
  if (!Array.isArray(sessions) || !sessions.length) return [];
  if (!range?.startDate && !range?.endDate) return sessions;
  return sessions.filter((session) => (
    (!range.startDate || session.date >= range.startDate)
    && (!range.endDate || session.date <= range.endDate)
  ));
}

function queueGraphAnalysis(task, token = state.graphAnalysisRenderToken) {
  return new Promise((resolve) => {
    const run = () => {
      if (token !== state.graphAnalysisRenderToken) {
        resolve(false);
        return;
      }
      try {
        task();
      } catch (error) {
        console.error("Graph analysis render failed", error);
      }
      resolve(true);
    };
    if (typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(() => {
        state.graphAnalysisTaskId = window.setTimeout(run, 0);
      });
      return;
    }
    state.graphAnalysisTaskId = window.setTimeout(run, 0);
  });
}

async function queueGraphAnalysisBatch(tasks, token = state.graphAnalysisRenderToken) {
  for (const task of tasks) {
    const shouldContinue = await queueGraphAnalysis(task, token);
    if (!shouldContinue) return;
  }
}

function renderSkillCharts(range, groups = buildSkillChartsByDomain(skillGraphSessions(range))) {
  const renderToken = state.graphAnalysisRenderToken;
  renderGraphDomainTabs(groups, () => {
    state.graphAnalysisRenderToken += 1;
    state.graphDataManagerRows = {};
    renderSkillCharts(range, groups);
  });

  if (!groups.length) {
    skillCharts.innerHTML = `
      <article class="chart-panel">
        <h3>Skill acquisition</h3>
        <canvas data-empty-skill width="760" height="320"></canvas>
      </article>
    `;
    drawLineChart(skillCharts.querySelector("canvas"), [], {
      layoutMode: "graphs",
      maxY: 100,
      yStep: 10,
      yLabel: "Percent correct",
      emptyMessage: "No skill observations in this date range"
    });
    return;
  }

  const visibleGroups = groups.filter((group) => !state.activeGraphDomain || group.domain === state.activeGraphDomain);
  skillCharts.innerHTML = visibleGroups.map((group) => `
    <section class="graph-domain-group">
      <div class="plan-domain-heading">
        <h3>${escapeHtml(group.domain)}</h3>
        <span>${group.charts.length} program${group.charts.length === 1 ? "" : "s"}</span>
      </div>
      <div class="chart-zone">
        ${group.charts.map(({program}) => `<article class="chart-panel" data-skill-panel="${escapeHtml(program.id)}"></article>`).join("")}
      </div>
    </section>
  `).join("");

  const analysisTasks = [];
  for (const input of visibleGroups.flatMap(group => group.charts)) {
    const panel = skillCharts.querySelector(`[data-skill-panel="${CSS.escape(input.program.id)}"]`);
    renderSkillProgramPanel(panel, input, analysisTasks);
  }
  void queueGraphAnalysisBatch(analysisTasks, renderToken);
}

function renderSkillProgramPanel(panel, input, analysisTasks) {
  const chart = skillChartFromInputs(input);
  const graphKey = graphTrendKey("skill", chart.program.id);
  panel.innerHTML = `
    <h3>${escapeHtml(chart.program.name)}</h3>
    ${renderSkillMeasurementControl(chart)}
    <canvas data-program-chart="${escapeHtml(chart.program.id)}" width="760" height="320"></canvas>
    ${renderGraphLegendMarkup(chart.series, { showTrendLine: trendLineEnabled(graphKey), graphKey })}
    <div data-program-analysis="${escapeHtml(chart.program.id)}"></div>
    ${renderSkillDataManagerMarkup(chart)}
  `;
  bindSkillMeasurementControls(panel, () => {
    const tasks = [];
    renderSkillProgramPanel(panel, input, tasks);
    void queueGraphAnalysisBatch(tasks, state.graphAnalysisRenderToken);
  });
  const phaseConfig = graphPhaseConfig(graphKey, chart.series, masteryMarkersForProgram(chart.program.id));
  const chartSettings = skillChartSettings(chart);
  drawLineChart(panel.querySelector("canvas"), chart.series, {
    layoutMode: "graphs",
    ...chartSettings,
    phaseMarkers: phaseConfig.phaseMarkers,
    treatmentPhaseLine: phaseConfig.treatmentPhaseLine,
    graphType: "skill",
    showTrendLine: trendLineEnabled(graphKey)
  });
  const analysisMount = panel.querySelector("[data-program-analysis]");
  if (analysisMount) {
    if (chartSettings.mode !== "percent_correct") {
      analysisMount.innerHTML = '<p class="muted">Frequency observations are shown as raw counts.</p>';
      return;
    }
    analysisMount.innerHTML = '<p class="muted">Loading graph analysis...</p>';
    analysisTasks.push(() => {
      if (!analysisMount.isConnected) return;
      const analysis = buildGraphAnalysis(chart.series, {
        graphType: "skill",
        phaseMarkers: phaseConfig.phaseMarkers,
        treatmentPhaseLine: phaseConfig.treatmentPhaseLine
      });
      analysisMount.innerHTML = `
        ${renderGraphAnalysisMarkup(analysis, graphKey, {
          reportField: "progressSummary"
        })}
        ${renderCustomPhaseLineManager(graphKey, chart.series)}
      `;
    });
  }
}

function buildSkillChartsByDomain(sessions) {
  const programs = clientPrograms();
  const inputs = skillChartInputs(programs, sessions);
  return groupedProgramsByDomain(programs)
    .map(([domain, domainPrograms]) => ({
      domain,
      charts: domainPrograms.map(program => inputs.get(program.id)).filter(input => input.observations.length)
    }))
    .filter(group => group.charts.length);
}

function skillChartInputs(programs, sessions, context = null) {
  const dates = skillIntroductionDates(programs, context?.planChangeLog || currentClient()?.planChangeLog);
  const inputs = new Map();
  for (const program of programs) {
    const targets = context ? program.targets || [] : configuredTargetsForProgram(program);
    inputs.set(program.id, { program, targets, targetIds: new Set(targets.map(target => target.id)), observations: [] });
  }
  for (const session of sessions) {
    const observationContext = { date: session.date, clinicalDataOnly: session.clinicalDataOnly, source: session.source,
      historicalImport: Boolean(session.historicalImport) };
    const entries = session.clinicalDataOnly
      ? (session.programs || []).flatMap(group => (group.targets || []).map(entry => ({ ...entry, programId: group.programId })))
      : targetEntries(session, context?.programs);
    for (const entry of entries) {
      const input = inputs.get(entry.programId);
      if (!input || !input.targetIds.has(entry.targetId) || !isActualTargetEntry(entry)) continue;
      input.observations.push({
        ...entry, introducedOn: dates.size ? dates.get(JSON.stringify([entry.programId, entry.targetId])) : undefined,
        observationContext, provider: graphObservationProvider(session, entry), x: session.date,
        sessionId: session.id, note: session.notes || ""
      });
    }
  }
  return inputs;
}

function skillChartFromInputs({program, targets, observations}) {
  return buildSkillMeasurementChart(program, targets, observations,
    state.skillGraphMeasurements[`${state.activeClientId}:${program.id}`]);
}

function buildProgramSkillChart(program, sessions, context = null) {
  return skillChartFromInputs(skillChartInputs([program], sessions, context).get(program.id));
}

function skillChartSettings(chart) {
  return skillMeasurementSettings(chart);
}

function renderSkillMeasurementControl(chart) {
  const exclusions = Object.entries(chart.exclusions);
  const count = exclusions.reduce((sum, [, value]) => sum + value, 0);
  const notice = count ? `<p class="muted" role="status">${count} observation(s) excluded from graph and analysis. ${exclusions.map(([reason, value]) => `${reason} (${value})`).join(", ")}.</p>` : "";
  if (chart.measurementTypes.length < 2) return notice;
  return `<label class="skill-measurement-picker">Measurement
    <select data-skill-measurement="${escapeHtml(chart.program.id)}">
      <option value="percent_correct" ${chart.measurementType === "percent_correct" ? "selected" : ""}>Percentage</option>
      <option value="frequency" ${chart.measurementType === "frequency" ? "selected" : ""}>Frequency</option>
    </select>
  </label>${notice}`;
}

function bindSkillMeasurementControls(container, redraw) {
  container.querySelectorAll("[data-skill-measurement]").forEach(select => {
    select.onchange = () => {
      const programId = select.dataset.skillMeasurement;
      if (!["percent_correct", "frequency"].includes(select.value)) return;
      state.skillGraphMeasurements[`${state.activeClientId}:${programId}`] = select.value;
      redraw();
      container.querySelector(`[data-skill-measurement="${CSS.escape(programId)}"]`)?.focus();
    };
  });
}

function masteryMarkersForProgram(programId) {
  // Preserve target association and clinical date; mastery display follows same-day target observations.
  return (currentClient()?.planChangeLog || [])
    .filter(change => change.type === "target-status-changed" && change.programId === programId && change.toStatus === "mastered" && change.date)
    .map(change => ({id:change.id,date:change.date,...(change.timestamp ? {timestamp:change.timestamp} : {}),
      label:"Target mastered",targetName:change.targetName || "",detail:change.targetName || "",targetIds:change.targetId ? [change.targetId] : [],
      phaseType:"targetMastered",lineStyle:"dashed",position:"after-date"}))
    .sort((a,b) => a.date.localeCompare(b.date) || String(a.timestamp || "").localeCompare(String(b.timestamp || "")));
}

function renderGraphLegendMarkup(series, options = {}) {
  const items = buildLegendItems(series || []);
  const showTrendLine = Boolean(options.showTrendLine);
  if (!items.length && !showTrendLine && !options.graphKey) return "";
  return `
    <div class="graph-legend" aria-label="Graph target legend">
      ${options.graphKey ? `<label class="moving-average-toggle"><input type="checkbox" data-graph-trend-toggle="${escapeHtml(options.graphKey)}" ${showTrendLine ? "checked" : ""}><span>Show moving average</span></label>` : ""}
      ${items.map((item) => `
        <span class="graph-legend-item">
          <span class="graph-legend-swatch" style="background:${escapeHtml(item.color)};"></span>
          <span>${escapeHtml(item.label)}</span>
        </span>
      `).join("")}
      ${showTrendLine ? `
        <span class="graph-legend-item graph-legend-item-trend">
          <span class="graph-legend-line graph-legend-line-trend" aria-hidden="true"></span>
          <span>5-session moving average</span>
        </span>
      ` : ""}
    </div>
  `;
}

function renderGraphLegend(container, series, options = {}) {
  if (!container) return;
  const existing = container.querySelector(".graph-legend");
  const markup = renderGraphLegendMarkup(series, options);
  if (existing) existing.remove();
  if (markup) container.insertAdjacentHTML("beforeend", markup);
}

function graphTrendKey(prefix, id) {
  return `${prefix}:${id}`;
}

function trendLineEnabled(graphKey) {
  return Boolean(state.graphTrendVisibility[graphKey]);
}

function renderGraphAnalysisMarkup(analysis, graphKey, options = {}) {
  if (analysis?.measurementNotice && !analysis.analyses?.length) return `<p class="muted graph-analysis-panel" role="status">${escapeHtml(analysis.measurementNotice)}</p>`;
  if (!analysis?.analyses?.length) return "";
  const reportField = options.reportField || "progressSummary";
  const insertLabel = reportField === "parentTrainingSummary"
    ? "Insert into parent training summary"
    : reportField === "progressSummary"
      ? "Insert interpretation into report"
      : "Insert interpretation";
  const showTrendLine = trendLineEnabled(graphKey);
  const payload = escapeHtml(encodeURIComponent(JSON.stringify(analysis)));
  return `
    <section class="graph-analysis-panel" data-graph-analysis="${escapeHtml(graphKey)}" data-graph-analysis-payload="${payload}" data-report-field="${escapeHtml(reportField)}">
      <div class="graph-analysis-toolbar">
        <strong>Graph Analysis</strong>
      </div>
      <p class="graph-analysis-note">Analysis based on ${escapeHtml(options.rangeLabel || analysis.rangeLabel || "selected date range")}.</p>
      ${analysis.measurementLabel ? `<p class="graph-analysis-note">Measurement: ${escapeHtml(analysis.measurementLabel)}</p>` : ""}
      ${analysis.measurementNotice ? `<p class="graph-analysis-note">${escapeHtml(analysis.measurementNotice)}</p>` : ""}
      ${!analysis.phaseBoundary ? `<p class="graph-analysis-note">${analysis.graphType === "skill" ? "Only explicit clinical phases classify observations; mastery is an annotation." : "Observations without a documented phase are shown as Unknown."}</p>` : ""}
      ${analysis.phaseBoundary?.configuredDate && analysis.phaseBoundary.configuredDate < options.startDate ? '<p class="graph-analysis-note">Treatment phase began before selected range.</p>' : ""}
      ${showTrendLine && analysis.trendLineMessage ? `<p class="graph-analysis-note">${escapeHtml(analysis.trendLineMessage)}</p>` : ""}
      ${analysis.analyses.map((entry) => `
        <article class="graph-analysis-series">
          <div class="graph-analysis-series-heading">
            <h4>${escapeHtml(entry.label)}</h4>
            <button type="button" class="secondary-button" data-insert-graph-analysis="${escapeHtml(graphKey)}" data-series-label="${escapeHtml(entry.label)}" data-report-field="${escapeHtml(reportField)}">${insertLabel}</button>
          </div>
          <p class="graph-analysis-interpretation">${escapeHtml(entry.interpretation)}</p>
          <div class="graph-analysis-grid">
            ${renderGraphMetricCell("Baseline level", formatAnalysisMetric(entry.baselineLevel, analysis.graphType))}
            ${renderGraphMetricCell("Treatment level", formatAnalysisMetric(entry.treatmentLevel ?? entry.treatmentAverage, analysis.graphType))}
            ${renderGraphMetricCell("Current level", formatAnalysisMetric(entry.currentLevel, analysis.graphType))}
            ${renderGraphMetricCell("Trend", entry.trendDisplay || entry.trendDirection)}
            ${renderGraphMetricCell("Change from baseline", entry.relativePercentChange && !String(entry.relativePercentChange).includes("unavailable")
              ? `${formatAnalysisMetric(entry.changeFromBaseline ?? entry.difference, analysis.graphType)} (${entry.relativePercentChange})`
              : formatAnalysisMetric(entry.changeFromBaseline ?? entry.difference, analysis.graphType))}
          </div>
          <details class="graph-analysis-details">
            <summary>Advanced analysis</summary>
            <div class="graph-analysis-grid graph-analysis-grid-advanced">
              ${renderGraphMetricCell("Baseline average", formatAnalysisMetric(entry.baselineAverage, analysis.graphType))}
              ${renderGraphMetricCell("Variability", entry.variability)}
              ${renderGraphMetricCell("Stability", entry.stability)}
              ${renderGraphMetricCell("Recent performance (last 5)", entry.recentPerformance || "Insufficient data")}
              ${analysis.graphType === "skill"
                ? renderGraphMetricCell("Mastery status", entry.masteryStatus || "in progress")
                : renderGraphMetricCell("Overlap", entry.overlap || "Unavailable")}
              ${analysis.graphType === "skill"
                ? renderGraphMetricCell("Sessions to mastery", entry.sessionsToMastery ?? "Not mastered")
                : renderGraphMetricCell("Immediacy of effect", entry.immediacy || "Unavailable")}
            </div>
            ${entry.trendConfidence ? `<p class="graph-analysis-note">${escapeHtml(entry.trendConfidence)}</p>` : ""}
          </details>
        </article>
      `).join("")}
    </section>
  `;
}

function renderReportGraphAnalysisMarkup(analysis, options = {}) {
  if (analysis?.measurementNotice && !analysis.analyses?.length) return `<p class="muted" role="status">${escapeHtml(analysis.measurementNotice)}</p>`;
  if (!analysis?.analyses?.length) return "";
  return `
    <section class="report-graph-analysis" aria-label="Graph Analysis">
      ${analysis.measurementLabel ? `<p>Measurement: ${escapeHtml(analysis.measurementLabel)}</p>` : ""}
      ${analysis.measurementNotice ? `<p class="muted">${escapeHtml(analysis.measurementNotice)}</p>` : ""}
      <p class="graph-analysis-note">Analysis based on ${escapeHtml(options.rangeLabel || analysis.rangeLabel || "selected date range")}.</p>
      ${!analysis.phaseBoundary ? `<p class="graph-analysis-note">${analysis.graphType === "skill" ? "Only explicit clinical phases classify observations; mastery is an annotation." : "Observations without a documented phase are shown as Unknown."}</p>` : ""}
      ${analysis.graphType === "behavior" && analysis.phaseBoundary?.configuredDate && analysis.phaseBoundary.configuredDate < options.startDate ? '<p class="graph-analysis-note">Treatment phase began before selected range.</p>' : ""}
      ${analysis.analyses.map((entry) => `
        <p class="report-graph-analysis-line">
          <strong>${escapeHtml(entry.label)}:</strong>
          <span>${escapeHtml(buildCompactGraphAnalysisSentence(entry, analysis.graphType))}</span>
        </p>
      `).join("")}
    </section>
  `;
}

function renderGraphMetricCell(label, value) {
  return `
    <div class="graph-analysis-metric">
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(String(value ?? "Unavailable"))}</strong>
    </div>
  `;
}

function formatAnalysisMetric(value, graphType) {
  if (value === null || value === undefined || value === "") return "Unavailable";
  if (typeof value === "number") {
    return graphType === "behavior" ? `${value}` : `${value}%`;
  }
  return value;
}

function graphInterpretationText(analysis, graphKey, seriesLabel = "") {
  const matching = seriesLabel
    ? analysis.analyses.filter((entry) => entry.label === seriesLabel)
    : analysis.analyses;
  const interpretation = matching.map((entry) => entry.interpretation).join(" ");
  if (trendLineEnabled(graphKey) && analysis.trendLineEligible) {
    return `${interpretation} A 5-session moving average trend line was enabled for visual review.`;
  }
  return interpretation;
}

function renderSkillDataManagerMarkup(chart) {
  const rows = chart.series.flatMap((series) => series.points.map((point) => ({
    label: series.name,
    date: point.x,
    valueLabel: normalizeSkillDataCollectionType(point.dataCollectionType) === "frequency"
      ? `${point.y} frequency`
      : `${point.y}% correct`,
    deleteDataset: [
      'data-delete-skill-point="true"',
      `data-session-id="${escapeHtml(point.sessionId)}"`,
      `data-program-id="${escapeHtml(point.programId)}"`,
      `data-target-id="${escapeHtml(point.targetId)}"`,
      `data-point-label="${escapeHtml(series.name)}"`,
      `data-point-date="${escapeHtml(point.x)}"`
    ].join(" ")
  }))).sort((a, b) => b.date.localeCompare(a.date));
  if (!rows.length) return "";
  const managerId = `skill:${chart.program.id}`;
  state.graphDataManagerRows[managerId] = rows;
  return `
    <details class="graph-data-manager" data-graph-data-manager-id="${escapeHtml(managerId)}">
      <summary>Manage data points (${rows.length})</summary>
      <div data-graph-data-list="true">
        <p class="muted">Expand to load data points for this graph.</p>
      </div>
    </details>
  `;
}

function renderBehaviorDataManagerMarkup(chart) {
  // The existing delete action addresses a behavior within a session.
  const bySession = new Map();
  for (const series of chart.series) {
    for (const point of series.points) {
      const value = `${point.y ?? "Unavailable"} — ${behaviorMeasurementLabel(point.measurementType)}`;
      const row = bySession.get(point.sessionId);
      if (row) {
        row.valueLabel += `, ${value}`;
        continue;
      }
      bySession.set(point.sessionId, {
        label: series.name, date: point.x, valueLabel: value,
        deleteDataset: [
          'data-delete-behavior-point="true"',
          `data-session-id="${escapeHtml(point.sessionId)}"`,
          `data-behavior-id="${escapeHtml(point.behaviorId)}"`,
          `data-point-label="${escapeHtml(series.name)}"`,
          `data-point-date="${escapeHtml(point.x)}"`
        ].join(" ")
      });
    }
  }
  const rows = [...bySession.values()].sort((a, b) => b.date.localeCompare(a.date));
  if (!rows.length) return "";
  const managerId = `behavior:${chart.series[0]?.meta?.behaviorId || chart.series[0]?.name || "behavior"}`;
  state.graphDataManagerRows[managerId] = rows;
  return `
    <details class="graph-data-manager" data-graph-data-manager-id="${escapeHtml(managerId)}">
      <summary>Manage data points (${rows.length})</summary>
      <div data-graph-data-list="true">
        <p class="muted">Expand to load data points for this graph.</p>
      </div>
    </details>
  `;
}

function renderParentTrainingDataManagerMarkup(chart) {
  const rows = chart.series.flatMap((series) => series.points.map((point) => ({
    label: `${chart.goalName}: ${series.name}`,
    date: point.x,
    valueLabel: `${point.y}% fidelity`,
    deleteDataset: [
      'data-delete-parent-point="true"',
      point.parentObservationKey ? `data-observation-key="${escapeHtml(point.parentObservationKey)}"` : 'disabled title="This observation has no unique reference."',
      `data-session-id="${escapeHtml(point.sessionId)}"`,
      `data-goal-name="${escapeHtml(point.goalName || chart.goalName)}"`,
      `data-target-name="${escapeHtml(point.targetName || series.name)}"`,
      `data-point-label="${escapeHtml(`${chart.goalName}: ${series.name}`)}"`,
      `data-point-date="${escapeHtml(point.x)}"`
    ].join(" ")
  }))).sort((a, b) => b.date.localeCompare(a.date));
  if (!rows.length) return "";
  const managerId = `parent:${chart.goalName}`;
  state.graphDataManagerRows[managerId] = rows;
  return `
    <details class="graph-data-manager" data-graph-data-manager-id="${escapeHtml(managerId)}">
      <summary>Manage data points (${rows.length})</summary>
      <div data-graph-data-list="true">
        <p class="muted">Expand to load data points for this graph.</p>
      </div>
    </details>
  `;
}

function renderGraphDomainTabs(groups, redraw) {
  if (!graphDomainTabs) return;
  if (!groups.length) {
    graphDomainTabs.innerHTML = "";
    state.activeGraphDomain = "";
    return;
  }
  const domains = groups.map((group) => group.domain);
  if (!state.activeGraphDomain || !domains.includes(state.activeGraphDomain)) {
    state.activeGraphDomain = domains[0];
  }
  graphDomainTabs.innerHTML = domains.map((domain) => {
    const group = groups.find((item) => item.domain === domain);
    return `
      <button type="button" class="domain-tab ${domain === state.activeGraphDomain ? "active" : ""}" data-graph-domain-tab="${escapeHtml(domain)}">
        ${escapeHtml(domain)}${group?.charts?.length ? ` (${group.charts.length})` : ""}
      </button>
    `;
  }).join("");
  graphDomainTabs.querySelectorAll("[data-graph-domain-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      if (state.activeGraphDomain === button.dataset.graphDomainTab) return;
      state.activeGraphDomain = button.dataset.graphDomainTab;
      redraw();
    });
  });
}

function drawSkillChartSet(sessions, container, chartAttribute, includeProgramInfo = false, context = null) {
  const inputs = skillChartInputs(context?.programs || clientPrograms(), sessions, context);
  const charts = Array.from(inputs.values(), skillChartFromInputs)
    .filter(chart => chart.series.length || Object.keys(chart.exclusions).length);

  if (!charts.length) {
    container.innerHTML = `
      <article class="chart-panel">
        <h3>Skill acquisition</h3>
        <canvas data-empty-skill width="760" height="320"></canvas>
      </article>
    `;
    drawLineChart(container.querySelector("canvas"), [], {
      maxY: 100,
      yStep: 10,
      yLabel: "Percent correct",
      emptyMessage: "No skill observations in this date range"
    });
    return;
  }

  function panelContents(chart) {
    return `
      <h3>${chart.program.name}</h3>
      ${includeProgramInfo ? renderReportProgramInfo(chart.program) : ""}
      ${renderSkillMeasurementControl(chart)}
      <canvas data-${chartAttribute}="${chart.program.id}" width="760" height="320"></canvas>
      ${renderGraphLegendMarkup(chart.series, { showTrendLine: trendLineEnabled(graphTrendKey("skill", chart.program.id)) })}
      ${includeProgramInfo ? `<div data-report-program-analysis="${chart.program.id}"></div>` : ""}
    `;
  }

  container.innerHTML = charts.map(chart => `<article class="chart-panel">${panelContents(chart)}</article>`).join("");
  charts.forEach((chart, index) => {
    const panel = container.children[index];
    const input = inputs.get(chart.program.id);
    function redraw() {
      const updated = skillChartFromInputs(input);
      panel.innerHTML = panelContents(updated);
      bindSkillMeasurementControls(panel, redraw);
      drawChart(panel, updated);
    }
    bindSkillMeasurementControls(panel, redraw);
    drawChart(panel, chart);
  });

  function drawChart(panel, chart) {
    const graphKey = graphTrendKey("skill", chart.program.id);
    const phaseConfig = context ? snapshotPhaseConfig(context, graphKey) : graphPhaseConfig(graphKey, chart.series, masteryMarkersForProgram(chart.program.id));
    const chartSettings = skillChartSettings(chart);
    drawLineChart(panel.querySelector("canvas"), chart.series, {
      showReportValues: includeProgramInfo,
      ...chartSettings,
      phaseMarkers: phaseConfig.phaseMarkers,
      treatmentPhaseLine: phaseConfig.treatmentPhaseLine,
      graphType: "skill",
      showTrendLine: trendLineEnabled(graphKey)
    });
    if (includeProgramInfo) {
      const analysisMount = panel.querySelector("[data-report-program-analysis]");
      if (analysisMount) {
        if (chartSettings.mode !== "percent_correct") {
          analysisMount.innerHTML = '<p class="muted">Frequency observations are shown as raw counts.</p>';
          return;
        }
        const analysis = buildGraphAnalysis(chart.series, {
          graphType: "skill",
          phaseMarkers: phaseConfig.phaseMarkers,
          treatmentPhaseLine: phaseConfig.treatmentPhaseLine
        });
        analysisMount.innerHTML = `
          ${renderReportGraphAnalysisMarkup(analysis)}
          ${renderCustomPhaseLineManager(graphKey, chart.series, { readOnly: true, phaseConfig: context ? phaseConfig : null })}
        `;
      }
    }
  }
}

function behaviorChartSeries(sessions, behaviors = clientBehaviors()) {
  return behaviors.map((behavior) => ({
    name: behavior.name,
    meta: {
      behaviorId: behavior.id,
      status: behavior.status || "active"
    },
    points: sessions.flatMap(session => (session.behaviors || [])
      .filter(entry => entry.behaviorId === behavior.id)
      .flatMap(entry => behaviorObservationValues(entry, session).map(measurement => ({
        ...measurement,
        ...(!measurement.measurementType && { observationId: entry.observationId || entry.historicalImportRowId || entry.id }),
        phase: entry.phase,
        phaseDocumented: entry.phaseDocumented,
        x: session.date,
        provider: graphObservationProvider(session, entry),
        recordedAt: entry.recordedAt,
        phaseRecordId: entry.phaseRecordId,
        sessionId: session.id,
        behaviorId: behavior.id,
        note: entry.note || session.notes || ""
      })))).sort((a, b) => a.x.localeCompare(b.x))
  })).filter((series) => series.points.length);
}

function renderBehaviorGraphLegendMarkup(series, options = {}) {
  const gate = behaviorMeasurementGate(series);
  return renderGraphLegendMarkup(gate.series, { ...options, graphKey: gate.blocked ? null : options.graphKey, showTrendLine: !gate.blocked && options.showTrendLine });
}

function drawBehaviorChartSet(sessions, container, chartAttribute, options = {}) {
  const context = options.context;
  const isReportChart = String(chartAttribute || "").startsWith("report-");
  const renderToken = state.graphAnalysisRenderToken;
  const range = options.range || behaviorGraphRange();
  const allSeries = options.allSeries || behaviorChartSeries(currentSessions().slice().reverse());
  const visibleIds = options.visibleBehaviorIds || visibleBehaviorIds();
  const behaviors = context?.behaviors || clientBehaviors();
  const objectivesById = new Map(behaviors.map(behavior => [behavior.id, behavior]));
  const charts = filterSeriesPointsByDateRange(behaviorChartSeries(sessions, behaviors), range, {
    includeSeriesIds: visibleIds
  }).map((series) => ({
    behaviorId: series.meta?.behaviorId || series.name,
    behavior: series.name,
    series: [series]
  }));

  if (!charts.length) {
    container.innerHTML = "";
    return;
  }

  container.innerHTML = charts.map((chart, index) => `
    <article class="chart-panel">
      <h3>${escapeHtml(chart.behavior)}</h3>
      <div class="graph-canvas-scroll">
        <canvas data-${chartAttribute}="${index}" width="760" height="320"></canvas>
      </div>
      ${renderBehaviorGraphLegendMarkup(chart.series, { showTrendLine: trendLineEnabled(graphTrendKey("behavior", chart.behaviorId)), graphKey: isReportChart ? null : graphTrendKey("behavior", chart.behaviorId) })}
      <div data-behavior-analysis="${escapeHtml(String(chart.behaviorId))}"></div>
      ${isReportChart ? "" : renderBehaviorDataManagerMarkup(chart)}
    </article>
  `).join("");

  const analysisTasks = [];
  charts.forEach((chart, index) => {
    const graphKey = graphTrendKey("behavior", chart.behaviorId);
    const phaseConfig = context ? snapshotPhaseConfig(context, graphKey) : graphPhaseConfig(graphKey, chart.series);
    const gate = drawBehaviorMeasurementChart(container.querySelector(`[data-${chartAttribute}="${index}"]`), chart.series, {
      objectiveBehavior: objectivesById.get(chart.behaviorId),
      behaviorPhaseEnd: options.behaviorPhaseEnd,
      showReportValues: isReportChart,
      overviewMarkers: options.overviewMarkers,
      eventRange: range,
      layoutMode: options.layoutMode,
      yStep: 1,
      yLabel: "frequency",
      emptyMessage: "No behavior data for this behavior",
      phaseMarkers: phaseConfig.phaseMarkers,
      treatmentPhaseLine: phaseConfig.treatmentPhaseLine,
      graphType: "behavior",
      showTrendLine: trendLineEnabled(graphKey),
      showPointMarkers: isReportChart ? true : state.behaviorGraphShowPoints,
      suppressAutoTreatmentBoundary: anySeriesDataBeforeRange(
        allSeries.filter((series) => series.meta?.behaviorId === chart.behaviorId),
        range.startDate
      )
    });
    const analysisMount = container.querySelector(`[data-behavior-analysis="${escapeHtml(String(chart.behaviorId))}"]`);
    if (analysisMount && options.reportFrequencyLevels && gate.type === "frequency") {
      // Frequency levels are rendered after the graph picker resolves exclusions.
      analysisMount.innerHTML = gate.notice ? `<p class="muted" role="status">${escapeHtml(gate.notice)}</p>` : "";
      return;
    }
    if (analysisMount) {
      analysisMount.innerHTML = '<p class="muted">Loading graph analysis...</p>';
      analysisTasks.push(() => {
        const analysisSeries = state.behaviorGraphAnalyzeAllData && !isReportChart
          ? allSeries.filter((series) => series.meta?.behaviorId === chart.behaviorId)
          : chart.series;
        const analysis = buildBehaviorMeasurementAnalysis(analysisSeries, {
          graphType: "behavior",
          behaviorPhaseEnd: options.behaviorPhaseEnd,
          phaseMarkers: phaseConfig.phaseMarkers,
          treatmentPhaseLine: phaseConfig.treatmentPhaseLine,
          rangeLabel: state.behaviorGraphAnalyzeAllData && !isReportChart ? "All data" : range.label
        });
        analysisMount.innerHTML = isReportChart
          ? `
              ${renderReportGraphAnalysisMarkup(analysis, { rangeLabel: range.label, startDate: range.startDate })}
              ${renderCustomPhaseLineManager(graphKey, chart.series, { readOnly: true, phaseConfig: context ? phaseConfig : null })}
            `
          : `
              ${renderGraphAnalysisMarkup(analysis, graphKey, {
                reportField: "progressSummary",
                rangeLabel: state.behaviorGraphAnalyzeAllData ? "All data" : range.label,
                startDate: state.behaviorGraphAnalyzeAllData ? "" : range.startDate
              })}
              ${renderCustomPhaseLineManager(graphKey, chart.series)}
            `;
      });
    }
  });
  if (!isReportChart) {
    void queueGraphAnalysisBatch(analysisTasks, renderToken);
  } else {
    analysisTasks.forEach((task) => task());
  }
}

function drawParentTrainingChartSet(sessions, container, chartAttribute, options = {}) {
  const charts = buildParentTrainingChartModels(sessions);
  const renderToken = state.graphAnalysisRenderToken;
  const isReadOnly = Boolean(options.readOnly);
  const reportField = options.reportField || "parentTrainingSummary";
  const emptyMessage = options.emptyMessage || "No caregiver training graph data available.";

  if (!charts.length) {
    container.innerHTML = `<p>${escapeHtml(emptyMessage)}</p>`;
    return;
  }

  container.innerHTML = charts.map((chart, index) => `
    <article class="chart-panel">
      <h3>${escapeHtml(chart.goalName)}</h3>
      <canvas data-${chartAttribute}="${index}" width="760" height="320"></canvas>
      ${renderGraphLegendMarkup(chart.series, { showTrendLine: trendLineEnabled(graphTrendKey("parent", chart.goalKey)), graphKey: isReadOnly ? null : graphTrendKey("parent", chart.goalKey) })}
      <div data-parent-training-analysis="${index}"></div>
      ${isReadOnly ? "" : renderParentTrainingDataManagerMarkup(chart)}
    </article>
  `).join("");

  const analysisTasks = [];
  charts.forEach((chart, index) => {
    const graphKey = graphTrendKey("parent", chart.goalKey);
    const config = options.context ? snapshotPhaseConfig(options.context, graphKey) : graphPhaseConfig(graphKey, chart.series);
    const phaseConfig = { ...config, phaseMarkers: config.phaseMarkers.filter(record =>
      !record.parentGoalName || record.parentGoalName === chart.goalName) };
    drawLineChart(container.querySelector(`[data-${chartAttribute}="${index}"]`), chart.series, {
      showReportValues: isReadOnly,
      layoutMode: options.layoutMode,
      maxY: 100,
      yStep: 10,
      yLabel: "caregiver fidelity %",
      emptyMessage: "No parent training data for this goal",
      graphType: "skill",
      phaseMarkers: phaseConfig.phaseMarkers,
      treatmentPhaseLine: phaseConfig.treatmentPhaseLine,
      showTrendLine: trendLineEnabled(graphKey)
    });
    const analysisMount = container.querySelector(`[data-parent-training-analysis="${index}"]`);
    if (analysisMount) {
      analysisMount.innerHTML = '<p class="muted">Loading graph analysis...</p>';
      analysisTasks.push(() => {
        const analysis = buildGraphAnalysis(chart.series, {
          graphType: "skill",
          phaseMarkers: phaseConfig.phaseMarkers,
          treatmentPhaseLine: phaseConfig.treatmentPhaseLine
        });
        analysisMount.innerHTML = isReadOnly
          ? `
              ${renderReportGraphAnalysisMarkup(analysis)}
              ${renderCustomPhaseLineManager(graphKey, chart.series, { readOnly: true, phaseConfig: options.context ? phaseConfig : null })}
            `
          : `
              ${renderGraphAnalysisMarkup(analysis, graphKey, { reportField })}
              ${renderCustomPhaseLineManager(graphKey, chart.series)}
            `;
      });
    }
  });
  if (!isReadOnly) {
    void queueGraphAnalysisBatch(analysisTasks, renderToken);
  } else {
    analysisTasks.forEach((task) => task());
  }
}

function renderReportProgramInfo(program) {
  const activeTargets = (program.targets || []).filter((target) => target.status === "active").map((target) => target.name);
  const maintenanceTargets = (program.targets || []).filter((target) => ["maintenance", "mastered"].includes(target.status)).map((target) => target.name);
  return `
    <div class="program-report-info">
      <p><strong>Domain:</strong> ${escapeHtml(program.domain || "General")}</p>
      <p><strong>Objective:</strong> ${escapeHtml(program.objective || "Objective not entered in treatment plan.")}</p>
      <p><strong>Active targets:</strong> ${escapeHtml(activeTargets.join(", ") || "None")}</p>
      <p><strong>Mastered / maintenance targets:</strong> ${escapeHtml(maintenanceTargets.join(", ") || "None")}</p>
    </div>
  `;
}

function soapEntryRecord(entry) {
  return entry?.type === "session" ? entry.session : entry?.record || {};
}

function soapEntryNote(entry) {
  if (!entry) return "";
  if (entry.type === "session") {
    return entry.session?.soapNote || generateSoapNote(entry.session, lookups(), currentClient());
  }
  return entry.note || entry.record?.note || "";
}

function soapEntryStatus(entry) {
  const record = soapEntryRecord(entry);
  const status = String(record.noteStatus || record.status || "").trim().toLowerCase();
  if (status === "amended") return "amended";
  if (status === "finalized" || record.finalized) return "finalized";
  if ((entry?.type === "97151" || entry?.type === "97155") && String(record.id || "").startsWith("legacy-")) {
    return "finalized";
  }
  return "draft";
}

function soapStatusLabelText(status) {
  return status === "amended" ? "Amended" : status === "finalized" ? "Finalized" : "Draft";
}

function soapStatusClass(status) {
  if (status === "amended") return "high";
  if (status === "finalized") return "low";
  return "medium";
}

function rememberSoapEdit() {
  const entry = selectedSoapEntry();
  if (!entry) return;
  const key = soapEditKey(entry);
  soapEdits.set(key, {
    updatedAt: soapEdits.get(key)?.updatedAt ?? entry.record?.updatedAt,
    amendment: state.soapAmendmentModeKey === entry.key,
    values: soapFields.map(field => field.value)
  });
  noteStatus.textContent = "Unsaved changes.";
}

async function runSoapAction(action) {
  if (soapSaving) return;
  soapSaving = true;
  try {
    const pending = action();
    setSoapControlsDisabled(true);
    for (const button of [saveSoapDraftButton, finalizeButton, amendSoapNoteButton]) button.disabled = true;
    await pending;
  } catch (error) {
    noteStatus.textContent = error.message;
  } finally {
    soapSaving = false;
    renderNote();
  }
}

function parseSoapSections(note) {
  const result = { subjective: "", objective: "", assessment: "", plan: "" };
  const labels = { S: "subjective", O: "objective", A: "assessment", P: "plan" };
  const text = String(note || "");
  const canonical = text.match(/^S: ([\s\S]*?)\n\nO: ([\s\S]*?)\n\nA: ([\s\S]*?)\n\nP: ([\s\S]*)$/);
  if (canonical) return {subjective:canonical[1], objective:canonical[2], assessment:canonical[3], plan:canonical[4]};
  const matches = [...text.matchAll(/(?:^|\n)([SOAP]):\s*/g)];
  if (!matches.length) {
    result.subjective = text;
    return result;
  }
  matches.forEach((match, index) => {
    const key = labels[match[1]];
    const start = Number(match.index || 0) + match[0].length;
    const end = index + 1 < matches.length ? Number(matches[index + 1].index || text.length) : text.length;
    result[key] = text.slice(start, end).trim();
  });
  return result;
}

function composeSoapNoteFromSectionFields() {
  return [
    `S: ${soapSubjective?.value || ""}`,
    "",
    `O: ${soapObjective?.value || ""}`,
    "",
    `A: ${soapAssessment?.value || ""}`,
    "",
    `P: ${soapPlan?.value || ""}`
  ].join("\n");
}

function setSoapSectionFields(note) {
  const sections = parseSoapSections(note);
  if (soapSubjective) soapSubjective.value = sections.subjective;
  if (soapObjective) soapObjective.value = sections.objective;
  if (soapAssessment) soapAssessment.value = sections.assessment;
  if (soapPlan) soapPlan.value = sections.plan;
  if (soapEditor) soapEditor.value = note;
}

function handleSoapTextInput(event) {
  if (event.target === soapEditor) {
    setSoapSectionFields(soapEditor.value);
    return;
  }
  if (soapEditor) soapEditor.value = composeSoapNoteFromSectionFields();
}

function booleanSelectValue(value) {
  if (value === true) return "true";
  if (value === false) return "false";
  return "";
}

function setSoapMetadataFields(entry) {
  const record = soapEntryRecord(entry);
  if (soapServiceDate) soapServiceDate.value = String(record.date || "").slice(0, 10);
  if (soapSignatureDate) soapSignatureDate.value = String(record.signatureDate || record.finalizedAt || "").slice(0, 10);
  if (soapStartTime) soapStartTime.value = String(record.startTime || "");
  if (soapEndTime) soapEndTime.value = String(record.endTime || "");
  if (soapSetting) soapSetting.value = String(record.setting || "");
  if (soapCaregiverPresent) soapCaregiverPresent.value = booleanSelectValue(record.caregiverPresent);
  if (soapRbtPresent) soapRbtPresent.value = booleanSelectValue(record.rbtPresent);
  if (soapProviderSignature) soapProviderSignature.value = String(record.providerSignature || "");
  if (soapProviderCredential) soapProviderCredential.value = String(record.providerCredential || "");
  if (soapAmendmentReason) soapAmendmentReason.value = "";
}

function setSoapControlsDisabled(disabled, amendmentReasonDisabled = true) {
  [
    soapServiceDate,
    soapSignatureDate,
    soapStartTime,
    soapEndTime,
    soapSetting,
    soapCaregiverPresent,
    soapRbtPresent,
    soapProviderSignature,
    soapProviderCredential,
    soapSubjective,
    soapObjective,
    soapAssessment,
    soapPlan,
    soapEditor
  ].forEach((field) => {
    if (field) field.disabled = disabled;
  });
  if (soapAmendmentReason) soapAmendmentReason.disabled = amendmentReasonDisabled;
}

function soapMetadataSummary(entry) {
  const record = soapEntryRecord(entry);
  const status = soapEntryStatus(entry);
  const parts = [];
  if (status === "draft" && record.lastSavedAt) parts.push(`Last saved ${formatDateTime(record.lastSavedAt)}`);
  if (status === "finalized" && record.finalizedAt) parts.push(`Finalized ${formatDateTime(record.finalizedAt)}`);
  if (status === "amended" && record.amendedAt) parts.push(`Amended ${formatDateTime(record.amendedAt)}`);
  if (record.signatureDate) parts.push(`Signature date ${formatDate(record.signatureDate)}`);
  return parts.join(" • ");
}

function readSoapEditorPayload(action = "save-draft") {
  return {
    action,
    soapNote: soapEditor?.value || "",
    date: soapServiceDate?.value || "",
    startTime: soapStartTime?.value || "",
    endTime: soapEndTime?.value || "",
    setting: soapSetting?.value || "",
    caregiverPresent: soapCaregiverPresent?.value === "true",
    rbtPresent: soapRbtPresent?.value === "true",
    providerSignature: soapProviderSignature?.value || "",
    providerCredential: soapProviderCredential?.value || "",
    signatureDate: soapSignatureDate?.value || "",
    amendmentReason: soapAmendmentReason?.value || ""
  };
}

function soapValidationErrors(payload) {
  const errors = [];
  if (payload.date) {
    const today = dateInputValue();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(payload.date)) {
      errors.push("Enter a valid service date.");
    } else if (payload.date > today) {
      errors.push("Service date cannot be in the future.");
    }
  }
  if (payload.startTime && !/^\d{2}:\d{2}$/.test(payload.startTime)) errors.push("Enter a valid start time.");
  if (payload.endTime && !/^\d{2}:\d{2}$/.test(payload.endTime)) errors.push("Enter a valid end time.");
  if (payload.startTime && payload.endTime && payload.endTime <= payload.startTime) {
    errors.push("End time must be after start time.");
  }
  if (payload.action === "amend" && !String(payload.amendmentReason || "").trim()) {
    errors.push("Amendment reason is required.");
  }
  return errors;
}

function authorizationDateWarning(date) {
  const authorization = currentClient()?.profile?.authorization || {};
  if (!date || !authorization.startDate || !authorization.endDate) return "";
  if (date < authorization.startDate || date > authorization.endDate) {
    return `Service date is outside the authorization period (${formatDate(authorization.startDate)}-${formatDate(authorization.endDate)}).`;
  }
  return "";
}

function soapDateChangeMessage(entry, payload) {
  const record = soapEntryRecord(entry);
  const previousDate = String(record.date || "").slice(0, 10);
  if (!payload.date || !previousDate || payload.date === previousDate) return "";
  if (entry.type === "97155") return "Changing this 97155 service date may affect linked target-change lookup. Continue?";
  if (entry.type === "session") return "Changing this SOAP service date will update the linked session date. Continue?";
  return "Changing this SOAP service date will update this saved note record. Continue?";
}

function ensureSoapPayloadConfirmed(entry, payload) {
  const warning = authorizationDateWarning(payload.date);
  if (warning && !window.confirm(`${warning} Continue?`)) return false;
  const dateChangeMessage = soapDateChangeMessage(entry, payload);
  if (dateChangeMessage && !window.confirm(dateChangeMessage)) return false;
  return true;
}

function noteHistoryRecordFromPayload(entry, payload, status) {
  const now = new Date().toISOString();
  const existing = entry?.record || {};
  const finalized = status === "finalized" || status === "amended";
  const base = {
    ...existing,
    id: existing.id || cryptoId(),
    createdAt: existing.createdAt || now,
    sessionId: String(existing.sessionId || ""),
    serviceCode: entry?.type === "97151" ? "97151" : entry?.type === "97155" ? "97155" : existing.serviceCode || "",
    note: payload.soapNote,
    date: payload.date || existing.date || dateInputValue(),
    startTime: payload.startTime,
    endTime: payload.endTime,
    setting: payload.setting,
    caregiverPresent: payload.caregiverPresent,
    rbtPresent: payload.rbtPresent,
    providerSignature: payload.providerSignature,
    providerCredential: payload.providerCredential,
    signatureDate: payload.signatureDate,
    status,
    noteStatus: status,
    finalized,
    updatedAt: now
  };
  if (status === "draft") {
    base.lastSavedAt = now;
    base.lastSavedBy = state.currentUser?.id || "";
  }
  if (status === "amended") base.amendmentReason = payload.amendmentReason.trim();
  return base;
}

async function saveNoteHistoryRecord(entry, record, message) {
  const editKey = entry.key && soapEditKey(entry);
  if (editKey) record.expectedUpdatedAt = soapEdits.get(editKey)?.updatedAt ?? entry.record.updatedAt;
  const serviceCode = entry?.type === "97151" ? "97151" : "97155";
  const note97151History = serviceCode === "97151"
    ? upsertNoteHistoryEntry("97151", record)
    : currentClient()?.note97151History || [];
  const note97155History = serviceCode === "97155"
    ? upsertNoteHistoryEntry("97155", record)
    : currentClient()?.note97155History || [];
  await savePlan(
    clientPrograms(),
    clientBehaviors(),
    null,
    serviceCode === "97155" ? record.note : currentClient()?.note97155 || "",
    clientDomains(),
    clientRbtPerformanceAreas(),
    serviceCode === "97151" ? record.note : currentClient()?.note97151 || "",
    note97155History,
    note97151History
  );
  if (editKey) {
    soapEdits.delete(editKey);
    if (editKey !== soapEditKey(selectedSoapEntry())) return;
    if (serviceCode === "97155") render97155Note();
    else render97151Note();
  }
  if (serviceCode === "97155" && ["finalized","amended"].includes(soapEntryStatus({type:serviceCode,record}))
      && state.active97155SessionId === (record.sessionId || record.id)) state.active97155SessionId = "";
  state.selectedSoapEntryKey = soapNoteEntryKey(serviceCode, record.id);
  state.soapAmendmentModeKey = "";
  noteStatus.textContent = message;
  renderHistory();
  renderNote();
  renderSoapSummary();
}

function renderNote() {
  const entry = selectedSoapEntry();
  const session = entry?.type === "session" ? entry.session : null;
  if (!entry) {
    selectedSoapNoteTitle.textContent = "Selected note";
    setSoapSectionFields("");
    setSoapMetadataFields(null);
    soapEditor.placeholder = "Save or select a session to generate a SOAP note.";
    setSoapControlsDisabled(true, true);
    if (soapStatusLabel) {
      soapStatusLabel.textContent = "No note";
      soapStatusLabel.className = "health-badge medium";
    }
    if (soapNoteMeta) soapNoteMeta.textContent = "";
    if (saveSoapDraftButton) saveSoapDraftButton.disabled = true;
    finalizeButton.disabled = true;
    if (amendSoapNoteButton) amendSoapNoteButton.disabled = true;
    printSoapNoteButton.disabled = true;
    downloadSoapTextButton.disabled = true;
    downloadSoapHtmlButton.disabled = true;
    return;
  }
  if (currentView() === "soap") {
    window.history.replaceState({ ...window.history.state, soap: {client: state.activeClientId, key: entry.key} }, "");
  }
  const key = soapEditKey(entry);
  if (noteStatus.dataset.entry !== key) {
    noteStatus.dataset.entry = key;
    noteStatus.textContent = "";
  }
  const edit = soapEdits.get(key);
  if (edit?.amendment) state.soapAmendmentModeKey = entry.key;
  const status = soapEntryStatus(entry);
  const inAmendmentMode = state.soapAmendmentModeKey === entry.key;
  const locked = (status === "finalized" || status === "amended") && !inAmendmentMode;
  if (entry.type === "97151") {
    selectedSoapNoteTitle.textContent = "97151 assessment note";
  } else if (entry.type === "97155") {
    selectedSoapNoteTitle.textContent = "97155 treatment plan note";
  } else {
    selectedSoapNoteTitle.textContent = `${sessionCodeLabel(session)} ${soapEntryActivityLabel(entry)}`;
  }
  if (edit) {
    soapFields.forEach((field, i) => { field.value = edit.values[i]; });
    if (!noteStatus.textContent) noteStatus.textContent = "Unsaved changes.";
  } else {
    setSoapSectionFields(soapEntryNote(entry));
    setSoapMetadataFields(entry);
  }
  setSoapControlsDisabled(locked || soapSaving, soapSaving || !inAmendmentMode);
  if (soapStatusLabel) {
    soapStatusLabel.textContent = soapStatusLabelText(status);
    soapStatusLabel.className = `health-badge ${soapStatusClass(status)}`;
  }
  if (soapNoteMeta) soapNoteMeta.textContent = soapMetadataSummary(entry);
  if (saveSoapDraftButton) saveSoapDraftButton.disabled = soapSaving || locked || status !== "draft";
  finalizeButton.disabled = soapSaving || locked || status !== "draft";
  if (amendSoapNoteButton) {
    amendSoapNoteButton.disabled = soapSaving || status === "draft";
    amendSoapNoteButton.textContent = inAmendmentMode ? "Save amendment" : "Amend note";
  }
  printSoapNoteButton.disabled = false;
  downloadSoapTextButton.disabled = false;
  downloadSoapHtmlButton.disabled = false;
  if (!noteStatus.textContent) {
    noteStatus.textContent = locked
      ? "This note is locked. Use Amend note to make a correction."
      : inAmendmentMode
        ? "Amendment mode enabled. Enter a reason before saving."
        : "Draft note is editable.";
  }
}

function handlePrintSoapNote() {
  const entry = selectedSoapEntry();
  if (!entry) return;
  const session = entry.type === "session" ? entry.session : null;
  const noteWindow = window.open("", "_blank");
  if (!noteWindow) {
    noteStatus.textContent = "Popup blocked. Allow popups to print the note.";
    return;
  }
  noteWindow.document.write(`
    <!doctype html>
    <html>
      <head>
        <title>${escapeHtml(soapNoteFileBase(entry))}</title>
        <style>
          body { font-family: Arial, sans-serif; color: #17212b; margin: 32px; line-height: 1.5; }
          h1 { font-size: 22px; margin: 0 0 8px; }
          p { margin: 0 0 16px; color: #59656f; }
          pre { white-space: pre-wrap; font: inherit; }
          @page { margin: 0.65in; }
        </style>
      </head>
      <body>
        <h1>${escapeHtml(selectedSoapNoteTitle.textContent)}</h1>
        <p>${escapeHtml(currentClient()?.name || "Client")}${soapServiceDate?.value ? ` - ${formatDate(soapServiceDate.value)}` : session ? ` - ${formatDate(session.date)}` : ""} • ${escapeHtml(soapStatusLabel?.textContent || "")}</p>
        <pre>${escapeHtml(soapEditor.value)}</pre>
      </body>
    </html>
  `);
  noteWindow.document.close();
  noteWindow.focus();
  noteWindow.print();
}

function handleDownloadSoapNote(format) {
  const entry = selectedSoapEntry();
  if (!entry) return;
  const base = soapNoteFileBase(entry);
  if (format === "html") {
    downloadFile(`${base}.html`, soapNoteHtml(entry), "text/html");
    return;
  }
  downloadFile(`${base}.txt`, soapEditor.value, "text/plain");
}

function soapNoteFileBase(entry) {
  if (entry?.type === "97151") {
    return `${safeFilename(currentClient()?.name || "Client")}-97151-assessment-note-${entry.record?.date || "note"}`;
  }
  if (entry?.type === "97155") {
    return `${safeFilename(currentClient()?.name || "Client")}-97155-treatment-plan-note-${entry.record?.date || "note"}`;
  }
  const session = entry?.session || entry;
  return `${safeFilename(lookups().clientName(session.clientId))}-${session.serviceType || "97153"}-${session.date}`;
}

function soapNoteHtml(entry) {
  const session = entry?.type === "session" ? entry.session : null;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>${escapeHtml(soapNoteFileBase(entry))}</title>
    <style>
      body { font-family: Arial, sans-serif; color: #17212b; margin: 32px; line-height: 1.5; }
      h1 { font-size: 22px; margin: 0 0 8px; }
      p { margin: 0 0 16px; color: #59656f; }
      pre { white-space: pre-wrap; font: inherit; }
    </style>
  </head>
  <body>
    <h1>${escapeHtml(selectedSoapNoteTitle.textContent)}</h1>
    <p>${escapeHtml(currentClient()?.name || "Client")}${soapServiceDate?.value ? ` - ${formatDate(soapServiceDate.value)}` : session ? ` - ${formatDate(session.date)}` : ""} • ${escapeHtml(soapStatusLabel?.textContent || "")}</p>
    <pre>${escapeHtml(soapEditor.value)}</pre>
  </body>
</html>`;
}

async function handleSaveSoapDraft() {
  const entry = selectedSoapEntry();
  const editKey = soapEditKey(entry);
  if (!entry || soapEntryStatus(entry) !== "draft") return;
  noteStatus.textContent = "";
  const payload = readSoapEditorPayload("save-draft");
  const errors = soapValidationErrors(payload);
  if (errors.length) {
    noteStatus.textContent = errors.join(" ");
    return;
  }
  if (!ensureSoapPayloadConfirmed(entry, payload)) return;
  try {
    if (entry.type === "session") {
      await updateNote(entry.session.id, payload);
      soapEdits.delete(editKey);
      await refreshDataAndCurrentViewSessions();
      renderHistory();
      renderNote();
      renderSoapSummary();
      noteStatus.textContent = `Draft saved ${formatDateTime(new Date().toISOString())}.`;
      return;
    }
    await saveNoteHistoryRecord(entry, noteHistoryRecordFromPayload(entry, payload, "draft"), `Draft saved ${formatDateTime(new Date().toISOString())}.`);
  } catch (error) {
    noteStatus.textContent = error.message;
  }
}

async function handleFinalize() {
  const entry = selectedSoapEntry();
  const editKey = soapEditKey(entry);
  if (!entry || soapEntryStatus(entry) !== "draft") return;
  noteStatus.textContent = "";
  const payload = readSoapEditorPayload("finalize");
  if (!payload.signatureDate) payload.signatureDate = dateInputValue();
  const errors = soapValidationErrors(payload);
  if (errors.length) {
    noteStatus.textContent = errors.join(" ");
    return;
  }
  if (!ensureSoapPayloadConfirmed(entry, payload)) return;
  if (!window.confirm("Finalizing this SOAP note will lock the original clinical record. Continue?")) return;
  try {
    if (entry.type === "session") {
      await updateNote(entry.session.id, payload);
      soapEdits.delete(editKey);
      await refreshDataAndCurrentViewSessions();
      renderHistory();
      renderNote();
      renderSoapSummary();
      noteStatus.textContent = "SOAP note finalized.";
      return;
    }
    await saveNoteHistoryRecord(entry, noteHistoryRecordFromPayload(entry, payload, "finalized"), "SOAP note finalized.");
  } catch (error) {
    noteStatus.textContent = error.message;
  }
}

async function handleAmendSoapNote() {
  const entry = selectedSoapEntry();
  const editKey = soapEditKey(entry);
  if (!entry) return;
  const status = soapEntryStatus(entry);
  if (status === "draft") return;
  if (state.soapAmendmentModeKey !== entry.key) {
    state.soapAmendmentModeKey = entry.key;
    noteStatus.textContent = "Amendment mode enabled. Enter a reason before saving.";
    renderNote();
    return;
  }
  noteStatus.textContent = "";
  const payload = readSoapEditorPayload("amend");
  if (!payload.signatureDate) payload.signatureDate = dateInputValue();
  const errors = soapValidationErrors(payload);
  if (errors.length) {
    noteStatus.textContent = errors.join(" ");
    return;
  }
  if (!ensureSoapPayloadConfirmed(entry, payload)) return;
  try {
    if (entry.type === "session") {
      await updateNote(entry.session.id, payload);
      state.soapAmendmentModeKey = "";
      soapEdits.delete(editKey);
      await refreshDataAndCurrentViewSessions();
      renderHistory();
      renderNote();
      renderSoapSummary();
      noteStatus.textContent = "SOAP note amended.";
      return;
    }
    await saveNoteHistoryRecord(entry, noteHistoryRecordFromPayload(entry, payload, "amended"), "SOAP note amended.");
  } catch (error) {
    noteStatus.textContent = error.message;
  }
}

function currentClient() {
  return state.clients.find((client) => client.id === state.activeClientId)
    || workflowClients()[0]
    || state.clients[0];
}

function currentClientProfilePayload(client = currentClient()) {
  return {
    name: client?.name || "",
    agency: client?.agency || state.currentUser?.agency || agencyOptions[0],
    dob: client?.dob || "",
    defaultSetting: client?.defaultSetting || "",
    status: client?.status || "active",
    caregivers: client?.profile?.caregivers || "",
    school: client?.profile?.school || "",
    diagnosis: client?.profile?.diagnosis || "",
    communication: client?.profile?.communication || "",
    profileNotes: client?.profile?.notes || "",
    masteryThresholdPercent: client?.profile?.masteryCriteria?.thresholdPercent || 90,
    masteryConsecutiveSessions: client?.profile?.masteryCriteria?.consecutiveSessions || 2,
    stagnantConsecutiveSessions: client?.profile?.masteryCriteria?.stagnantConsecutiveSessions || 3,
    stagnantMinimumGain: client?.profile?.masteryCriteria?.stagnantMinimumGain || 5,
    // Intake and parent-training saves leave the server's authorization untouched.
    assessmentType: client?.profile?.assessment?.type || "",
    assessmentDate: client?.profile?.assessment?.date || "",
    assessmentConductedBy: client?.profile?.assessment?.conductedBy || "",
    assessmentFileName: client?.profile?.assessment?.fileName || "",
    assessmentNotes: client?.profile?.assessment?.notes || "",
    funderReport: structuredClone(client?.profile?.funderReport || {}),
    graphPhaseLines: structuredClone(client?.profile?.graphPhaseLines || {}),
    intakeInterview: structuredClone(client?.profile?.intakeInterview || {}),
    parentTrainingGoals: structuredClone(client?.profile?.parentTrainingGoals || []),
    documents: structuredClone(client?.profile?.documents || [])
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

function clientWorkflowBoard() {
  const client = currentClient();
  const storedBoard = client?.workflowBoard;
  const board = structuredClone(Array.isArray(storedBoard) && storedBoard.length ? storedBoard : defaultClinicalWorkflowBoard());
  return deriveWorkflowBoardFromClient(client, board);
}

function deriveWorkflowBoardFromClient(client, board) {
  if (!client) return board;
  const noteByCard = new Map(board.map((card) => [card.id, card.notes || ""]));
  const cycle = currentAuthorizationCycle(client);
  const sessions = currentSessions().filter((session) => dateFallsInCycle(session.date, cycle));
  const parentSessions = sessions.filter((session) => session.serviceType === "parent-training");
  const directSessions = sessions.filter((session) => (session.serviceType || "97153") === "97153");
  const documents = (client.profile?.documents || []).filter((document) => dateFallsInCycle(document.date || document.createdAt, cycle));
  const behaviors = clientBehaviors();
  const programs = clientPrograms();
  const assessment = client.profile?.assessment || {};
  const cyclePlanChanges = (client.planChangeLog || []).filter((change) => dateFallsInCycle(change.date || change.createdAt, cycle));
  const hasAssessmentRecord = Boolean(
    dateFallsInCycle(assessment.date, cycle) && String(assessment.date || "").trim()
    || String(assessment.conductedBy || "").trim()
    || (dateFallsInCycle(assessment.date, cycle) && String(assessment.fileName || "").trim())
    || (dateFallsInCycle(assessment.date, cycle) && String(assessment.notes || "").trim())
  );
  const hasNote97151 = Boolean(String(client.note97151 || "").trim()) && dateFallsInCycle(assessment.date, cycle);
  const hasNote97155 = Boolean(String(client.note97155 || "").trim()) && Boolean(cyclePlanChanges.length || parentSessions.length);
  const hasAssessmentDocument = documents.some((document) => ["standardized-assessment", "fba-assessment"].includes(document.type));
  const hasBehaviorPlanDocument = documents.some((document) => document.type === "behavior-support-plan");
  const hasFunderReportDocument = documents.some((document) => document.type === "funder-report");
  const hasSignedBehaviorPlan = documents.some((document) => document.type === "behavior-support-plan" && workflowText(document).match(/\bsign(ed|ature)?\b/i));
  const hasAuthorizationDocument = documents.some((document) => document.type === "authorization");
  const hasAssessmentEvidence = hasAssessmentRecord || hasAssessmentDocument || hasNote97151;
  const hasBehaviorPlanDraft = hasBehaviorPlanDocument || hasFunderReportDocument || hasNote97155;
  const hasCaregiverReview = parentSessions.length > 0 || workflowText(client.note97155 || "").match(/\bcaregiver\b/i);
  const hasReassessment = hasNote97151 && (hasFunderReportDocument || hasAssessmentDocument);
  const significantDirectWork = directSessions.length >= 4;
  const ongoingIntegrityChecks = directSessions.length >= 8 || Boolean(cyclePlanChanges.length);
  const evidenceMap = {
    "initial-assessment": {
      done: [hasAssessmentEvidence],
      evidence: workflowEvidenceList([
        hasAssessmentRecord && `Assessment entered (${formatDate(assessment.date) || "date pending"})`,
        hasAssessmentDocument && "Assessment file uploaded",
        hasNote97151 && "97151 note generated"
      ])
    },
    "week-1-2": {
      done: [
        directSessions.length > 0,
        hasAssessmentEvidence,
        programs.length > 0,
        behaviors.length > 0
      ],
      evidence: workflowEvidenceList([
        directSessions.length > 0 && `${directSessions.length} direct session${directSessions.length === 1 ? "" : "s"} logged`,
        hasAssessmentEvidence && "Assessment materials documented",
        programs.length > 0 && `${programs.length} program${programs.length === 1 ? "" : "s"} on plan`,
        behaviors.length > 0 && `${behaviors.length} behavior${behaviors.length === 1 ? "" : "s"} tracked`
      ])
    },
    "week-3-4": {
      done: [
        directSessions.length >= 2,
        hasAssessmentEvidence,
        hasBehaviorPlanDraft
      ],
      evidence: workflowEvidenceList([
        directSessions.length >= 2 && "Implementation sessions underway",
        hasAssessmentEvidence && "Curriculum / assessment materials present",
        hasBehaviorPlanDraft && "Behavior plan drafting evidence present"
      ])
    },
    "week-5-6": {
      done: [
        significantDirectWork,
        parentSessions.length > 0,
        hasBehaviorPlanDraft
      ],
      evidence: workflowEvidenceList([
        significantDirectWork && "Session task list activity established",
        parentSessions.length > 0 && `${parentSessions.length} caregiver training session${parentSessions.length === 1 ? "" : "s"} logged`,
        hasBehaviorPlanDraft && "Behavior plan draft present"
      ])
    },
    "week-7": {
      done: [
        significantDirectWork,
        hasCaregiverReview
      ],
      evidence: workflowEvidenceList([
        significantDirectWork && "Ongoing clinical work documented",
        hasCaregiverReview && "Caregiver review evidence found"
      ])
    },
    "week-8-9": {
      done: [
        significantDirectWork,
        hasBehaviorPlanDocument,
        hasSignedBehaviorPlan
      ],
      evidence: workflowEvidenceList([
        significantDirectWork && "Session task list activity established",
        hasBehaviorPlanDocument && "Behavior support plan uploaded",
        hasSignedBehaviorPlan && "Signed behavior plan detected"
      ])
    },
    "week-10-17": {
      done: [ongoingIntegrityChecks],
      evidence: workflowEvidenceList([
        ongoingIntegrityChecks && "Integrity / ongoing implementation evidence found",
        hasNote97155 && "97155 treatment-plan note saved this cycle"
      ])
    },
    "week-18-20": {
      done: [
        ongoingIntegrityChecks,
        hasAuthorizationDocument || hasAssessmentDocument || hasFunderReportDocument
      ],
      evidence: workflowEvidenceList([
        ongoingIntegrityChecks && "Ongoing work still active",
        (hasAuthorizationDocument || hasAssessmentDocument || hasFunderReportDocument) && "Reassessment prep files are present"
      ])
    },
    "week-20-22": {
      done: [hasReassessment],
      evidence: workflowEvidenceList([
        hasNote97151 && "97151 reassessment note generated this cycle",
        (hasFunderReportDocument || hasAssessmentDocument) && "Reassessment support document uploaded"
      ])
    }
  };

  return board.map((card) => {
    const derived = evidenceMap[card.id] || { done: [], evidence: [] };
    const checklist = (card.checklist || []).map((item, index) => ({
      ...item,
      done: Boolean(derived.done[index])
    }));
    const completed = checklist.filter((item) => item.done).length;
    const total = checklist.length;
    const status = total && completed === total
      ? "done"
      : completed > 0
        ? "in-progress"
        : "todo";
    return {
      ...card,
      notes: noteByCard.get(card.id) || "",
      status,
      checklist,
      evidence: derived.evidence
    };
  });
}

function workflowEvidenceList(items) {
  return items.filter(Boolean);
}

function workflowText(value) {
  return String(value || "").trim();
}

function currentAuthorizationCycle(client) {
  const authStart = parseDateOnly(client?.profile?.authorization?.startDate);
  const authEnd = parseDateOnly(client?.profile?.authorization?.endDate);
  const fallbackStart = parseDateOnly(client?.createdAt) || new Date();
  const start = authStart || fallbackStart;
  const end = authEnd || addMonths(start, 6);
  return { start, end };
}

function workflowCycleLabel(client) {
  const cycle = currentAuthorizationCycle(client);
  return `${formatDate(dateInputValue(cycle.start))} - ${formatDate(dateInputValue(cycle.end))}`;
}

function parseDateOnly(value) {
  if (!value) return null;
  const text = String(value).trim();
  if (!text) return null;
  const isoDate = text.includes("T") ? text.slice(0, 10) : text;
  const parsed = new Date(`${isoDate}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function addMonths(date, months) {
  const copy = new Date(date.getTime());
  copy.setMonth(copy.getMonth() + months);
  return copy;
}

function dateFallsInCycle(value, cycle) {
  const date = parseDateOnly(value);
  if (!date || !cycle?.start || !cycle?.end) return false;
  return date >= cycle.start && date <= cycle.end;
}

function dateInputValue(date = new Date()) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "";
  // Clinical date-only fields follow the clinician's local calendar, not UTC.
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function replaceClient(updated) {
  const index = state.clients.findIndex((item) => item.id === updated.id);
  if (index >= 0) state.clients[index] = updated;
  if (updated?.id === state.activeClientId) {
    syncGraphPhaseLineState(updated);
  }
}

function clientPrograms() {
  return currentClient()?.programs || state.programs || [];
}

function clientBehaviors() {
  return currentClient()?.behaviors || state.behaviors || [];
}

function clientRbtPerformanceAreas() {
  const areas = currentClient()?.rbtPerformanceAreas;
  if (!Array.isArray(areas) || !areas.length) return structuredClone(defaultRbtPerformanceAreas);
  return structuredClone(areas);
}

function clientDomains() {
  const programDomains = clientPrograms().map((program) => program.domain).filter(Boolean);
  const configuredDomains = [...new Set([...(currentClient()?.domains || []), ...programDomains])];
  return configuredDomains.length ? configuredDomains : [...domainOptions];
}

function groupedProgramsByDomain(programs) {
  return clientDomains().map((domain) => [
    domain,
    programs.filter((program) => (program.domain || clientDomains()[0]) === domain)
  ]);
}

function populateDomainSelect(select, selected = clientDomains()[0]) {
  select.innerHTML = clientDomains().map((domain) => (
    `<option value="${escapeHtml(domain)}" ${domain === selected ? "selected" : ""}>${escapeHtml(domain)}</option>`
  )).join("");
}

function currentSessions() {
  const client = currentClient();
  if (!client) return [];
  if (state.sessionsLoadedScope === "all") {
    return loadedSessions().filter((session) => session.clientId === client.id);
  }
  if (state.sessionsLoadedScope === "client" && state.sessionsLoadedClientId === client.id) {
    return loadedSessions();
  }
  if (state.sessionsLoadedScope === "clientRange" && state.sessionsLoadedClientId === client.id) {
    return loadedSessions();
  }
  if (state.sessionsLoadedScope === "clientPage" && state.sessionsLoadedClientId === client.id) {
    return loadedSessions();
  }
  return [];
}

function selectedSession() {
  const sessions = currentSessions();
  return sessions.find((session) => session.id === state.selectedSessionId) || sessions[0];
}

function soapHistoryEntries() {
  const entries = currentSessions().filter(session => !session.clinicalDataOnly).map((session) => ({
    key: session.id,
    type: "session",
    session
  }));
  const note97155History = noteHistoryEntriesFor("97155");
  const note97151History = noteHistoryEntriesFor("97151");
  if (String(currentClient()?.note97155 || "").trim() && !note97155History.length) {
    note97155History.push({
      id: "legacy-97155",
      serviceCode: "97155",
      note: currentClient().note97155,
      date: currentClient()?.planUpdatedAt?.slice(0, 10) || currentClient()?.updatedAt?.slice(0, 10) || currentClient()?.createdAt?.slice(0, 10) || "",
      providerSignature: "",
      providerCredential: "",
      activityLabel: "Treatment planning / protocol modification",
      status: "finalized",
      noteStatus: "finalized",
      finalized: true,
      createdAt: currentClient()?.planUpdatedAt || currentClient()?.updatedAt || currentClient()?.createdAt || "",
      updatedAt: currentClient()?.planUpdatedAt || currentClient()?.updatedAt || currentClient()?.createdAt || ""
    });
  }
  if (String(currentClient()?.note97151 || "").trim() && !note97151History.length) {
    note97151History.push({
      id: "legacy-97151",
      serviceCode: "97151",
      note: currentClient().note97151,
      date: currentClient()?.profile?.assessment?.date || currentClient()?.updatedAt?.slice(0, 10) || currentClient()?.createdAt?.slice(0, 10) || "",
      providerSignature: "",
      providerCredential: "",
      activityLabel: "Behavior assessment / report update",
      status: "finalized",
      noteStatus: "finalized",
      finalized: true,
      createdAt: currentClient()?.updatedAt || currentClient()?.createdAt || "",
      updatedAt: currentClient()?.updatedAt || currentClient()?.createdAt || ""
    });
  }
  entries.unshift(...note97155History
    .slice()
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))
      || String(b.updatedAt || b.createdAt || "").localeCompare(String(a.updatedAt || a.createdAt || ""))
      || String(b.createdAt || "").localeCompare(String(a.createdAt || "")))
    .map((record) => ({
      key: soapNoteEntryKey("97155", record.id),
      type: "97155",
      note: record.note,
      record
    })));
  note97151History
    .slice()
    .sort((a, b) => String(b.updatedAt || b.createdAt || "").localeCompare(String(a.updatedAt || a.createdAt || "")))
    .forEach((record) => {
    entries.unshift({
      key: soapNoteEntryKey("97151", record.id),
      type: "97151",
      note: record.note,
      record
    });
  });
  return entries;
}

function selectedSoapEntry() {
  const entries = soapHistoryEntries();
  return entries.find((entry) => entry.key === state.selectedSoapEntryKey) || entries[0] || null;
}

function sessionCodeLabel(session) {
  return session?.serviceType === "parent-training" ? "97156" : (session?.serviceType || "97153");
}

function lookups() {
  return {
    clientName: (id) => state.clients.find((item) => item.id === id)?.name || "Client",
    programName: (id) => clientPrograms().find((item) => item.id === id)?.name || state.programs.find((item) => item.id === id)?.name || "Program",
    targetName: (programId, targetId) => {
      const program = clientPrograms().find((item) => item.id === programId) || state.programs.find((item) => item.id === programId);
      if (targetId === programId) return "Legacy program-level data";
      return program?.targets?.find((item) => item.id === targetId)?.name || "Target";
    },
    behaviorName: (id) => clientBehaviors().find((item) => item.id === id)?.name || state.behaviors.find((item) => item.id === id)?.name || "Behavior"
  };
}

function syncTargetOptions(row, selected = "") {
  const programId = row.querySelector('[data-field="programId"]').value;
  const program = clientPrograms().find((item) => item.id === programId);
  const selectedIds = selectedTargetIds(programList, row);
  const options = availableTargetsForSession(program?.targets || [], selectedIds, selected);
  populateSelect(row.querySelector('[data-field="targetId"]'), options, selected);
  updateRowDomain(row);
  updateProgramDisplay(row);
}

function syncBehaviorOptions(row, selected = "") {
  const selectedIds = selectedBehaviorIds(behaviorList, row);
  const options = availableBehaviorsForSession(clientBehaviors().filter((behavior) => behavior.status !== "inactive"), selectedIds, selected);
  populateSelect(row.querySelector('[data-field="behaviorId"]'), options, selected);
}

function updateRowDomain(row) {
  const programId = row.querySelector('[data-field="programId"]').value;
  const program = clientPrograms().find((item) => item.id === programId);
  row.dataset.domain = program?.domain || "General";
}

function updateProgramDisplay(row) {
  const programId = row.querySelector('[data-field="programId"]').value;
  const program = clientPrograms().find((item) => item.id === programId);
  const display = row.querySelector("[data-program-display]");
  if (display) display.textContent = program?.name || "Program";
  const objective = String(program?.objective || program?.description || program?.instructions || "").trim();
  const objectiveDetails = row.querySelector("[data-program-objective-details]");
  const objectiveText = row.querySelector("[data-program-objective-text]");
  if (objectiveText) objectiveText.textContent = objective;
  if (objectiveDetails) {
    objectiveDetails.hidden = !objective;
    if (!objective) objectiveDetails.open = false;
  }
}

function renderDomainTabs() {
  renderTargetStatusTabs();
  const domains = sessionAvailableDomains(state.activeSessionTargetTab);

  if (!domains.length) {
    domainTabs.innerHTML = "";
    applySessionTargetFilter();
    return;
  }

  if (!state.activeDomain || !domains.includes(state.activeDomain)) {
    state.activeDomain = domains[0];
  }

  domainTabs.innerHTML = domains.map((domain) => `
    <button type="button" class="domain-tab ${domain === state.activeDomain ? "active" : ""}" data-domain-tab="${escapeHtml(domain)}">
      ${escapeHtml(domain)}
    </button>
  `).join("");

  domainTabs.querySelectorAll("[data-domain-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      state.activeDomain = button.dataset.domainTab;
      renderDomainTabs();
    });
  });

  ensureDomainSessionRowsLoaded();
  applySessionTargetFilter();
}

function renderTargetStatusTabs() {
  if (!targetStatusTabs) return;
  const counts = {
    active: sessionAssignableTargets("active").length,
    maintenance: sessionAssignableTargets("maintenance").length
  };
  targetStatusTabs.innerHTML = ["active", "maintenance"].map((tab) => `
    <button type="button" class="domain-tab ${tab === state.activeSessionTargetTab ? "active" : ""}" data-target-status-tab="${tab}">
      ${tab === "active" ? "Active targets" : "Maintenance"}${counts[tab] ? ` (${counts[tab]})` : ""}
    </button>
  `).join("");
  targetStatusTabs.querySelectorAll("[data-target-status-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      state.activeSessionTargetTab = button.dataset.targetStatusTab;
      renderDomainTabs();
    });
  });
  document.querySelector("#add-program")?.classList.toggle("hidden", state.activeSessionTargetTab !== "active");
  document.querySelector("#add-maintenance-target")?.classList.toggle("hidden", state.activeSessionTargetTab !== "maintenance");
}

function sortSessionProgramRows() {
  const names = new Map(clientPrograms().map(program => [program.id, program.name || ""]));
  const rows = [...programList.querySelectorAll(".program-row")];
  rows.sort((a, b) => String(names.get(a.querySelector('[data-field="programId"]').value) || "")
    .localeCompare(String(names.get(b.querySelector('[data-field="programId"]').value) || ""), undefined, { sensitivity: "base" }));
  rows.forEach(row => programList.append(row));
}

function applySessionTargetFilter() {
  sortSessionProgramRows();
  [...programList.querySelectorAll(".program-row")].forEach((row) => {
    const rowMode = row.querySelector('[data-field="entryMode"]')?.value || "active";
    const domainMatches = !state.activeDomain || (row.dataset.domain || "General") === state.activeDomain;
    row.classList.toggle("hidden", rowMode !== state.activeSessionTargetTab || !domainMatches);
  });
}

function targetEntries(session, programs) {
  return readSessionTargetEntries(session, { programs });
}

function readSessionTargetEntries(session, { includeRepeated = false, programs } = {}) {
  const structuredTargets = (session.programs || []).flatMap((program) => {
    if (Array.isArray(program.targets)) {
      return program.targets.map((target) => ({ ...target, programId: program.programId }));
    }
    return [{ ...program, targetId: program.targetId || program.programId }];
  });
  const actualTargets = structuredTargets.filter(isActualTargetEntry);
  if (!actualTargets.length) return recoverSkillEntries(session.soapNote, programs || clientPrograms());
  if (includeRepeated || session.clinicalDataOnly || session.source === "historical_import" || actualTargets.length < 2) return actualTargets;
  const byTarget = new Map();
  for (const entry of actualTargets) {
    const key = JSON.stringify([entry.programId, entry.targetId, skillGraphMeasurement(entry)]);
    const prior = byTarget.get(key);
    if (!prior || skillObservationValue(prior, undefined, session) === null) byTarget.set(key, entry);
  }
  return [...byTarget.values()];
}

function configuredTargetsForProgram(program) {
  return program.targets || [];
}

function isActualTargetEntry(target) {
  return target.targetId && target.targetId !== target.programId;
}

function downloadFile(fileName, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function safeFilename(value) {
  return String(value || "export").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "export";
}

function refreshTargetAvailability() {
  [...programList.querySelectorAll(".program-row")].forEach((row) => {
    syncTargetOptions(row, row.querySelector('[data-field="targetId"]').value);
  });
}

function selectedTargetIds(container = programList, excludeRow = null) {
  return new Set([...container.querySelectorAll('.program-row')]
    .filter((row) => row !== excludeRow)
    .map((row) => row.querySelector('[data-field="targetId"]').value)
    .filter(Boolean));
}

function selectedTargetKeys(container = programList) {
  return new Set([...container.querySelectorAll(".program-row")]
    .map((row) => targetKey(
      row.querySelector('[data-field="programId"]').value,
      row.querySelector('[data-field="targetId"]').value
    ))
    .filter(Boolean));
}

function duplicateTargetNames(targets) {
  const duplicateIds = new Set(duplicateTargetIdsFromPrograms(groupTargetsByProgram(targets)));
  return targets
    .filter((target) => duplicateIds.has(target.targetId))
    .map((target) => lookups().targetName(target.programId, target.targetId))
    .filter((name, index, list) => list.indexOf(name) === index);
}

function targetKey(programId, targetId) {
  return programId && targetId ? `${programId}:${targetId}` : "";
}

function refreshBehaviorAvailability() {
  [...behaviorList.querySelectorAll(".behavior-row")].forEach((row) => {
    syncBehaviorOptions(row, row.querySelector('[data-field="behaviorId"]').value);
  });
}

function selectedBehaviorIds(container = behaviorList, excludeRow = null) {
  return new Set([...container.querySelectorAll('.behavior-row')]
    .filter((row) => row !== excludeRow)
    .map((row) => row.querySelector('[data-field="behaviorId"]').value)
    .filter(Boolean));
}

function selectedBehaviorKeys(container = behaviorList) {
  return new Set([...container.querySelectorAll(".behavior-row")]
    .map((row) => row.querySelector('[data-field="behaviorId"]').value)
    .filter(Boolean));
}

function duplicateBehaviorNames(behaviors) {
  const duplicateIds = new Set(duplicateBehaviorIds(behaviors));
  return behaviors
    .filter((behavior) => duplicateIds.has(behavior.behaviorId))
    .map((behavior) => lookups().behaviorName(behavior.behaviorId))
    .filter((name, index, list) => list.indexOf(name) === index);
}

function slugify(value, fallback, existingIds) {
  const base = value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || fallback;
  let candidate = base;
  let index = 2;
  while (existingIds.includes(candidate)) {
    candidate = `${base}-${index}`;
    index += 1;
  }
  return candidate;
}

function cryptoId() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function signatureBlock(signature, credential, date) {
  const signedBy = signature?.trim() || "Provider signature";
  const credentialText = credential?.trim() ? `, ${credential.trim()}` : "";
  return `Provider signature: ${signedBy}${credentialText}\nDate signed: ${formatDate(date || dateInputValue())}`;
}

function assessmentDocumentCanRenderInline(document, ref) {
  const contentType = String(document?.contentType || document?.mimeType || ref?.contentType || "").trim().toLowerCase();
  if (contentType && contentType !== "application/octet-stream") return contentType.startsWith("image/");
  const fileName = String(ref?.originalFileName || document?.fileName || "").trim().toLowerCase();
  return [".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".svg", ".heic", ".heif"].some((extension) => fileName.endsWith(extension));
}

function reportFilePreview(files, label) {
  const items = Array.isArray(files) ? files : [];
  if (!items.length) return `<p class="muted">No ${escapeHtml(label.toLowerCase())} uploaded.</p>`;
  return `
    <div class="report-upload-preview-list">
      ${items.map((ref) => {
        const document = currentClientDocumentById(ref.fileId);
        const fileName = escapeHtml(ref.originalFileName || label);
        if (!document?.url) {
          return `<p class="muted"><strong>${escapeHtml(label)}:</strong> ${fileName} (stored file reference missing)</p>`;
        }
        if (assessmentDocumentCanRenderInline(document, ref)) {
          return `
            <figure class="report-upload-preview" data-report-attachment-preview>
              <figcaption><strong>${escapeHtml(label)}:</strong> ${fileName}</figcaption>
              <p><a href="${escapeHtml(document.url)}" target="_blank" rel="noopener">Open/download ${fileName}</a></p>
              <div class="report-upload-preview-frame">
                <img src="${escapeHtml(document.url)}" data-report-attachment-src="${escapeHtml(document.url)}" alt="${fileName}" decoding="async">
              </div>
            </figure>
          `;
        }
        return `
          <p>
            <strong>${escapeHtml(label)} uploaded:</strong>
            <a href="${escapeHtml(document.url)}" target="_blank" rel="noopener">${fileName}</a>
          </p>
        `;
      }).join("")}
    </div>
  `;
}

function safeReportFilePreview(fieldName, label) {
  try {
    return reportFilePreview(reportAssessmentRefs(fieldName), label);
  } catch (error) {
    console.error("Report assessment attachment preview failed", {
      fieldName,
      message: error?.message || String(error)
    });
    return `<p class="muted"><strong>${escapeHtml(label)}:</strong> One uploaded assessment document could not be loaded.</p>`;
  }
}

function defaultBackgroundInformation() {
  return `The client is a [age]-year-old [male/female] diagnosed with Autism Spectrum Disorder. The client resides with [caregivers/family members] and currently attends [school/setting, if applicable].
Developmental history indicates delays in [expressive language, receptive language, social skills, adaptive functioning]. The client currently communicates using [single words/phrases/AAC/PECS], with [limited/emerging] ability to engage in reciprocal communication.
Socially, the client demonstrates [limited/emerging] interest in peers and has difficulty with [turn-taking, joint attention, sustaining interactions]. The client benefits from [structured routines, visual supports, reinforcement systems].
The client has a history of maladaptive behaviors, including [list behaviors], which interfere with learning and daily functioning. The client is currently receiving ABA services to address communication, behavior reduction, and skill acquisition across settings.`;
}

function interviewBackground(interview) {
  return `Caregiver interview indicates that the client resides with ${interview.householdMembers || "[caregivers/family members]"} and is primarily supported by ${interview.primaryCaregivers || "[primary caregivers]"}. Diagnostic history includes ${interview.autismDiagnosis || "[an autism diagnosis / developmental concerns]"}${interview.diagnosisSourceDate ? `, with diagnosis details reported as ${interview.diagnosisSourceDate}` : ""}. Additional evaluations include ${interview.priorEvaluations || "[psychological, speech, developmental, or educational evaluations]"}. Early development was described as ${interview.milestones || "[meeting or not meeting early milestones as expected]"}${interview.earlyDevelopmentNotes ? `, with notable developmental history including ${interview.earlyDevelopmentNotes}` : ""}. The client currently communicates using ${interview.communicationMethod || "[single words, phrases, AAC, gestures, or caregiver report of current communication style]"} and demonstrates strengths including ${interview.strengths || "[emerging skills, interests, and motivators]"}.`;
}

function defaultMedicalConcerns() {
  return `At this time, the client is reported to be in [good/overall stable] health. There are [no significant / the following] medical concerns impacting treatment: [insert if applicable].
The client is currently [not taking / taking] medication(s): [list medications if applicable], which [do/do not] impact behavior or learning.
Caregivers report [no concerns / concerns] related to sleep, feeding, or toileting. Any noted concerns include: [brief description].
Due to the diagnosis of Autism Spectrum Disorder, the client may exhibit sensory sensitivities (e.g., noise, textures, transitions), which can affect participation and behavior.
The client is able to participate in ABA services, and ongoing monitoring of medical and developmental status is recommended.`;
}

function interviewMedicalConcerns(interview) {
  return `Medical history provided by caregivers includes ${interview.medicalHistory || "[no major medical concerns reported / relevant medical history to be added]"}. Caregivers reported ${interview.seizuresAllergiesMedications || "[no seizures, allergies, or medication concerns reported]"}${interview.sleepQuality ? `. Sleep was described as ${interview.sleepQuality}` : ""}${interview.feedingConcerns ? `. Feeding concerns include ${interview.feedingConcerns}` : ""}${interview.painTolerance ? `. Caregivers described pain tolerance as ${interview.painTolerance}` : ""}. Ongoing monitoring of medical and developmental status is recommended as treatment continues.`;
}

function defaultReasonForReferral() {
  return `The client was referred for Applied Behavior Analysis (ABA) services due to concerns regarding delays in communication, social interaction, and adaptive functioning associated with Autism Spectrum Disorder.
Primary concerns include [limited functional communication, difficulty following instructions, reduced social engagement]. The client demonstrates challenges in [expressive/receptive language, responding to questions, engaging in conversation].
Additionally, the client engages in maladaptive behaviors, including [list behaviors], which occur in response to [demands, transitions, denied access, etc.].
These deficits significantly impact the client’s ability to function independently and participate in daily activities across home, school, and community settings. ABA services were recommended to increase functional skills and reduce behaviors that interfere with learning.`;
}

function interviewReasonForReferral(interview) {
  return `The client was referred for Applied Behavior Analysis (ABA) services due to ${interview.autismDiagnosis || interview.reasonForReferral || "[caregiver and provider concerns related to autism and developmental needs]"}. Caregiver priorities include ${interview.topPriorityBehavior || interview.concerningBehaviors || "[behavior reduction and skill development concerns]"} as well as broader concerns related to ${interview.schoolChallenges || interview.peerInteraction || "[communication, social interaction, adaptive functioning, and school participation]"}. Additional services currently in place include ${interview.currentServices || "[speech, occupational therapy, educational supports, or other related services]"}${interview.serviceFrequency ? `, with services occurring ${interview.serviceFrequency}` : ""}. ABA was recommended to address behavior, communication, adaptive skills, and parent priorities across settings.`;
}

function defaultImpactOfBehaviors() {
  return `The client’s maladaptive behaviors interfere with their ability to access learning opportunities and develop age-appropriate skills.
Behaviors such as [task refusal, tantrums, elopement, etc.] limit the client’s ability to participate in structured activities, complete tasks, and follow adult-directed instruction. As a result, the client requires increased prompting and support to engage in daily routines.
These behaviors also present safety concerns, particularly in [school/community] settings, where the client may [leave designated areas, fail to respond to directives, engage in unsafe actions].
Communication deficits further contribute to maladaptive behaviors, as the client may rely on problem behavior to express needs or escape demands.
Socially, these behaviors reduce opportunities for peer interaction and participation in group activities, impacting the development of appropriate social skills.
Overall, these behaviors significantly limit the client’s independence and ability to function across environments, supporting the need for continued intervention.`;
}

function interviewImpactOfBehaviors(interview) {
  return `Caregiver interview indicates that behaviors of concern include ${interview.concerningBehaviors || "[task refusal, tantrums, elopement, aggression, or other maladaptive behaviors]"}${interview.behaviorDescription ? `, described as ${interview.behaviorDescription}` : ""}. Caregivers reported that these behaviors typically occur ${interview.behaviorWhen || "[during challenging routines or demands]"} and are often triggered by ${interview.behaviorTriggers || "[demands, denied access, transitions, or other antecedents]"}. Following the behavior, ${interview.behaviorAfter || "[relevant consequences or responses occur]"}, and caregivers currently respond by ${interview.behaviorResponse || "[using their current response strategies]"}. These concerns interfere with participation across home, school, and community environments and contribute to the need for continued intervention.`;
}

function defaultFamilyStrengths() {
  return `The client demonstrates several strengths that support progress in treatment. The client exhibits [positive affect, responsiveness to reinforcement, interest in preferred activities], which facilitate engagement during sessions.
The client has emerging skills in [communication, imitation, following instructions], providing a foundation for continued development. The client responds well to [visual supports, structured routines, reinforcement systems].
The family is actively involved in the client’s care and demonstrates a willingness to participate in treatment and implement recommended strategies. Caregivers are [consistent, communicative, receptive to feedback], which supports generalization of skills across settings.
The family provides a supportive environment that promotes learning and collaboration with service providers. These strengths are expected to contribute to continued progress and positive treatment outcomes.`;
}

function interviewFamilyStrengths(interview) {
  return `Client strengths reported during interview include ${interview.strengths || "[positive affect, responsiveness to reinforcement, interests, and emerging skills]"}. Preferred interests and likely reinforcers include ${interview.preferredInterests || "[preferred activities, toys, videos, songs, or sensory interests]"}. Family strengths include the involvement of ${interview.primaryCaregivers || interview.caregiversPresent || "[engaged caregivers]"} and their willingness to report on routines, challenges, and priorities. Current caregiver priorities include ${interview.topPriorityBehavior || interview.schoolChallenges || "[behavior, communication, adaptive, or social goals]"}, which will help guide treatment planning and generalization.`;
}

function defaultInitialObservations() {
  return `The client was observed in a [clinic/home/school] setting during the initial assessment. The client presented as [alert, calm, active] and transitioned to the assessment environment with [minimal/moderate] prompting.
During the observation, the client engaged with [preferred items/activities] and demonstrated [increased/decreased] engagement during structured tasks. Participation decreased during [non-preferred tasks/transitions].
Communication was observed to consist of [single words/phrases/AAC use], with [limited/emerging] spontaneous language. The client required prompting to respond to questions and follow instructions.
Behaviorally, the client engaged in [task refusal, avoidance, elopement, etc.], particularly when demands were placed. These behaviors were managed with [redirection, reinforcement, visual supports].
The client demonstrated improved engagement when provided with structure and reinforcement. Overall, observations are consistent with deficits in communication, social interaction, and behavioral regulation, supporting the need for ABA services.`;
}

function interviewInitialObservations(interview) {
  return `During the initial interview and review of current functioning, caregivers described communication as ${interview.communicationMethod || "[single words, phrases, AAC use, gestures, or limited functional communication]"}. Social functioning was described through peer interaction such as ${interview.peerInteraction || "[limited or emerging interaction with peers]"}, and school-related concerns include ${interview.teacherConcerns || interview.schoolChallenges || "[academic, behavioral, or classroom readiness concerns]"}. Current educational placement was reported as ${interview.schoolAttendance || interview.schoolSetting || "[school, daycare, home, or other setting]"}. VB-MAPP screening discussion suggested skill levels consistent with caregiver report across early manding, listener responding, imitation, play, and social domains, with notable details including ${interview.level1Manding || interview.level2Manding || interview.level3Manding || "[language and learning profile details to be further assessed]"}.`;
}

function defaultInstructionalGoalsInfo() {
  return "The following skills will be taught utilizing the listed instructional methods in order to replace the client's problem behavior, increase social skills and independence, and achieve the quality of life outcomes that are the focus of this plan. These goals are derived from the ultimate outcomes desired through intervention and functional behavioral and curricular assessments, and include instruction in skills relevant to functional communication, tolerance and coping, social interaction, and daily living. The short term objectives will be addressed first during intervention, with additional targets being added as the client masters those listed. In order to develop the skills identified, the behavioral intervention professionals and caregiver will task analyze complex skills, develop routine-specific instructional plans, and use appropriate chaining, shaping, and prompting methods. Teaching plans will include the specific skills or skill sequences to be taught, environmental arrangements to promote skill use (e.g., token boards, timers, visual schedules), and other specific instructional procedures.";
}

function defaultGeneralizationMaintenance() {
  return "As the client makes progress on the goals identified in this plan, specific strategies will be used to promote generalization across people, settings, and circumstances and improve the durability of the behavioral outcomes. Specifically, the target contexts will include the home, outside areas of home, and the community when applicable. To enhance generalization, behavioral intervention goals and strategies will be integrated into the client's home life with family and the behavior analyst will collaborate with doctors, speech therapists, and teachers if requested. Specific strategies to promote generalization include teaching within the natural routines and environment, engaging caregivers in instructional and behavioral processes, relying on natural cues and reinforcers over time by fading prompts and cues, thinning contrived reinforcers, and expanding exemplars and contexts for implementation.";
}

function defaultBarriersToTreatmentSummary() {
  return "Implementation of this intervention plan could be affected by the following: lack of outings with family due to resources or time, and lack of socialization opportunities with peers. To overcome these barriers, we will provide times when we can assist parents in community outings, plan for outings that include opportunities to play with similar-aged peers, provide written materials with supportive strategies for behavior management in and out of the home, and provide parents with additional data sheets with planned targets that can be implemented when we are not present. Examples include changes to medications, changes to the home environment and dynamic, changes to family structure and routine, access to community resources, access to reinforcement, competing demands for caregivers and household, multiple caregivers, large family dynamic, language barriers, medical issues, and inconsistent schedules. Barriers do not include unavailable staff, caregiver resistance to training, cancellations, or similar administrative issues.";
}

function defaultRecommendations() {
  return "To implement this behavior intervention plan with integrity, the hours summarized in the table below are recommended. The BCBA will be responsible for providing initial training on the plan, coordinating with other service providers, designing instructional procedures, monitoring the outcomes, providing oversight for the behavior assistant, and assisting in ongoing planning and problem-solving. BCBAs will provide oversight for BCaBAs if assigned. The behavior assistant will facilitate day-to-day implementation of the plan, collecting data and working closely with caregivers and professionals. This plan will include shifting responsibility for monitoring to the caregivers over time.";
}

function defaultMedicalNecessity() {
  return "Clinical Summary Justifying Hours Requested:\nFocused ABA Treatment. Focused ABA generally ranges from 10-25 hours per week of direct treatment plus direct and indirect supervision and caregiver training. However, certain programs for severe destructive behavior may require more than 30 hours per week of direct therapy, for example day treatment or inpatient programming for severe self-injurious behavior. This BCBA is requesting 30 RBT hours a week (2,880 total units), BCBA direct protocol modification 6 hours per week (576 total units), and 1 BCBA family/caregiver training hour per week (96 total units) to help the client increase their quality of life and decrease maladaptive behaviors.";
}

function defaultDischargeCriteria() {
  return "The anticipated date to transition to a lower level of care is ____________. Services will be systematically faded when maladaptive behaviors (50% to 95%) and increases in independent skill performance (60% to greater than or equal to 90-95%) maintained for a minimum of three consecutive months at each level.";
}

function renderDischargeCriteria(values, context = null) {
  const objectiveItems = [
    ["Maladaptive Behaviors", parseNumberedObjectives(values.get("dischargeMaladaptiveBehaviors"))],
    ["Communication", parseNumberedObjectives(values.get("dischargeCommunication"))],
    ["Socialization", parseNumberedObjectives(values.get("dischargeSocialization"))],
    ["Adaptive", parseNumberedObjectives(values.get("dischargeAdaptive"))],
    ["Executive functioning", parseNumberedObjectives(values.get("dischargeExecutive"))]
  ].filter(([, objectives]) => objectives.length);

  return `
    ${reportParagraph(values.get("dischargeCriteria") || (context ? context.defaults.dischargeCriteria : defaultDischargeCriteria()))}
    <p>Long-term objectives or goals for discharge:</p>
    ${objectiveItems.length ? `
      <div class="discharge-objective-groups">
        ${objectiveItems.map(([label, objectives]) => `
          <section class="discharge-objective-group">
            <h4>${escapeHtml(label)}</h4>
            <ol class="discharge-objective-list">
              ${objectives.map((objective) => `
                <li>${escapeHtml(objective)}</li>
              `).join("")}
            </ol>
          </section>
        `).join("")}
      </div>
    ` : "<p>No discharge objectives were entered.</p>"}
  `;
}

function readFadePlanRows() {
  return [...fadePlanRows.querySelectorAll(".fade-plan-row")].map((row) => readDataRow(row)).filter((row) => (
    row.phase || row.actionStep || row.criteria || row.timeFrame || row.bcbaReduction || row.rbtReduction
  ));
}

function renderFadePlanTable() {
  const rows = readFadePlanRows();
  if (!rows.length) return "<p>No fade out plan phases were entered.</p>";
  return `
    <div class="report-table-wrap">
      <table class="fade-plan-table">
        <thead>
          <tr>
            <th>Phase</th>
            <th>Action Step</th>
            <th>Criteria</th>
            <th>Time Frame</th>
            <th>BCBA reduction</th>
            <th>RBT reduction</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map((row) => `
            <tr>
              <td>${escapeHtml(row.phase)}</td>
              <td>${escapeHtml(row.actionStep)}</td>
              <td>${escapeHtml(row.criteria)}</td>
              <td>${escapeHtml(row.timeFrame)}</td>
              <td>${escapeHtml(row.bcbaReduction)}</td>
              <td>${escapeHtml(row.rbtReduction)}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function defaultFadePlanRows() {
  return [
    {
      phase: "1",
      actionStep: "Diminished rates of target behavior, increased skill acquisition and replacement skills",
      criteria: "Target problem behaviors reduced by 50%. Acquisition behaviors displayed independently at 60%.",
      timeFrame: "50% reductions sustained for 3 consecutive months. 50% independently displayed for 3 consecutive months.",
      bcbaReduction: "Fade from 6 to 5 hrs/wk",
      rbtReduction: "Fade from 30 to 25 hr/wk"
    },
    {
      phase: "2",
      actionStep: "Maintain Phase 1 and increase rate of replacement behaviors increase by 50% average",
      criteria: "Target problem behaviors reduced by 75%. Acquisition behaviors displayed independently at 75%.",
      timeFrame: "75% reductions sustained for 3 consecutive months. 75% independently displayed for 3 consecutive months.",
      bcbaReduction: "Reduce to 4 hrs/wk",
      rbtReduction: "Reduce to 20 hr/wk"
    },
    {
      phase: "3",
      actionStep: "Phase 2 sustained and further increased in rate of replacement behaviors",
      criteria: "Target problem behaviors reduced by 80%. Replacement skills and skill acquisition behaviors displayed independently at 80%.",
      timeFrame: "80% reductions sustained for 3 consecutive months. 80% independently displayed for 3 consecutive months.",
      bcbaReduction: "Reduce to 3 hr/wk, every other week",
      rbtReduction: "Reduce to 15 hr/wk"
    },
    {
      phase: "4",
      actionStep: "Criteria for target behaviors and replacement skills reached",
      criteria: "Target problem behaviors reduced by 95%. Acquisition behaviors displayed independently at 95%.",
      timeFrame: "95% reductions sustained for 3 consecutive months. 95% independently displayed for 3 consecutive months.",
      bcbaReduction: "Reduce to 2 hr/wk, every other week, then 1 hr/mo",
      rbtReduction: "Reduce to 10 hr/wk"
    },
    {
      phase: "5",
      actionStep: "Maintain current performance",
      criteria: "Maintain reductions and independence across environments",
      timeFrame: "1 month maintenance",
      bcbaReduction: "Reduce to 1 hr/week, then monthly",
      rbtReduction: "Reduce to 5 hrs/week"
    },
    {
      phase: "6",
      actionStep: "Maintain current performance",
      criteria: "Maintain current performance",
      timeFrame: "1 month",
      bcbaReduction: "Services discontinued",
      rbtReduction: "Services discontinued"
    }
  ];
}

function readServiceHourRows() {
  return [...serviceHourRows.querySelectorAll(".service-hours-row")].map((row) => readDataRow(row)).filter((row) => (
    row.serviceCode || row.provider || row.hours || row.setting
  ));
}

function renderServiceHoursTable() {
  const rows = readServiceHourRows();
  if (!rows.length) return "<p>No service-hour recommendations were entered.</p>";
  return `
    <div class="report-table-wrap">
      <table class="fade-plan-table service-hours-table">
        <thead>
          <tr>
            <th>Service / Code</th>
            <th>Provider</th>
            <th>Recommended hours</th>
            <th>Setting</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map((row) => `
            <tr>
              <td>${escapeHtml(row.serviceCode)}</td>
              <td>${escapeHtml(row.provider)}</td>
              <td>${escapeHtml(row.hours)}</td>
              <td>${escapeHtml(row.setting)}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function defaultServiceHourRows() {
  return [
    {
      serviceCode: "97153",
      provider: "Behavior assistant / RBT",
      hours: "30 hours per week (120 units per week)",
      setting: "Home, clinic, community"
    },
    {
      serviceCode: "97155",
      provider: "BCBA / Lead Analyst",
      hours: "6 hours per week (22 units per week)",
      setting: "Home, clinic, community"
    },
    {
      serviceCode: "97156",
      provider: "BCBA / Lead Analyst",
      hours: "1 hour per week (4 units per week)",
      setting: "Caregiver training setting"
    },
    {
      serviceCode: "97151",
      provider: "BCBA / Lead Analyst",
      hours: "4.5 hours total (18 units total)",
      setting: "Assessment and reassessment"
    }
  ];
}

function reportParagraph(value) {
  return String(value || "")
    .split(/\n+/)
    .filter((line) => line.trim())
    .map((line) => `<p>${escapeHtml(line.trim())}</p>`)
    .join("") || "<p></p>";
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatDate(value) {
  return new Date(`${value}T00:00:00`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric"
  });
}
