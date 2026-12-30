"use client";

import { emptyContent, legacyEventContent, restoreResourceContent, type EventContent } from "../lib/event-content";

import type { ApplicationQuestionTemplate } from "@/features/events/types";
import type { EventApplicationSettingsRow } from "@/lib/supabase/models";

import { asAgenda, agendaEnvelope, agendaProjection, withAgendaSessionIds, dateSessions, emptyEventDate, emptyLocation, type EventDateLocationDraft } from "../lib/event-date-location";

import { eventHasEnded } from "../lib/event-facts";
import type { EventPriceChange } from "../lib/event-price-change";
import { suggestedEventSlug, tierPricesInput } from "../lib/event-configuration";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/components/ui/toast";
import {
  checkEventPriceChangeAction,
  type EventPricesInput,
  deleteAdminEventAction,
  recoverAdminEventMutationAction,
  recoverAdminEventDraftAction,
  savePastEventResourcesAction,
  type SaveAdminEventInput,
  type SaveAdminEventResult,
  discardUnusedEventImageAction,
  saveAdminEventAction,
  saveAdminEventDraftAction,
} from "@/features/admin/actions";
import { EVENT_IMAGE_ERRORS } from "@/lib/event-image";
import type {
  CheckInSessionRow,
  EventApplicationQuestionRow,
  EventRow,
  EventUpdate,
  MentorRow,
  SponsorRow,
} from "@/lib/supabase/models";
import type {
  CheckInSessionDraft,
} from "@/features/admin/types";
import {
  defaultFormState,
  checkInDraftsFromRows,
  createFormSnapshot,
  EMPTY_CHECK_IN_SESSION,
  formStateFromEvent,
  getInitialFormState,
  toApplicationQuestionInputs,
  toCheckInSessionInputs,
  questionsFromRows,
  validateEventForm,
  withSavedCheckInSessionIds,
  withSavedQuestionIds,
  type EventFormState,
  type EventFormIssue,
  type MentorDraft,
  type SponsorDraft,
} from "../components/event-form/event-form-schema";
import { datetimeLocalToTimestamptz, timestamptzToDatetimeLocal } from "@/lib/date";
import { useApplicationQuestions } from "./use-application-questions";
import { parseWorkingDocument, type EventWorkingDocument } from "../lib/event-working-document";
import type { Json } from "@/lib/supabase/database.types";
import { useUnsavedChangesGuard } from "./use-unsaved-changes-guard";

interface UseEventFormOptions {
  /** Validate uncommitted control text before using the model’s last value. */
  validateControls?: (draft: boolean) => boolean;
  initialContent?: EventContent;
  initialApplicationSettings?: EventApplicationSettingsRow | null;
  initialDateLocation?: { document: EventDateLocationDraft; revision: number } | null;
  eventId?: string;
  initialDraft?: { id: string; revision: number; document: EventWorkingDocument } | null;
  initialEvent?: EventRow | null;
  initialCheckInSessions?: CheckInSessionRow[];
  initialApplicationQuestions?: EventApplicationQuestionRow[];
  initialMentors?: MentorRow[];
  initialSponsors?: SponsorRow[];
  onSuccess?: (id: string) => void;
}


function sameWorkingDocument(left: EventWorkingDocument, right: EventWorkingDocument) {
  const stable = (value: unknown) => JSON.stringify(value, (_key, item) => item && typeof item === "object" && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item);
  return stable(left) === stable(right);
}

/** The prices a save applies; `null` while legacy prices are left as they are. */
function pricesOf(state: EventFormState): EventPricesInput | null {
  if (state.pricing_mode === "legacy") return null;
  return { regular_price: state.pricing_mode === "free" ? 0 : Number(state.pricing_amount), member_price: 0, tier_prices: tierPricesInput(state) };
}

const LEGACY_DRAFT_KEY = "event_create_form_draft";

export function useEventForm({
  initialContent,
  eventId: initialEventId,
  initialDateLocation,
  initialDraft,
  initialEvent = null,
  initialCheckInSessions = [],
  initialApplicationQuestions = [],
  initialApplicationSettings,
  initialMentors = [],
  initialSponsors = [],
  onSuccess,
  validateControls,
}: UseEventFormOptions) {
  const router = useRouter();
  const [eventId, setEventId] = useState(initialEventId);
  const [publication, setPublication] = useState({ status: initialEvent?.status ?? "draft", publish_at: initialEvent?.publish_at ?? null });
  const [urlLocked, setUrlLocked] = useState(!!initialEvent?.first_published_at || initialEvent?.status === "active");
  const expectedPublication = useRef(initialEvent ? { status: initialEvent.status, publish_at: initialEvent.publish_at } : null);
  const [publicationSuccess, setPublicationSuccess] = useState<null | { id: string; name: string; status: string; publish_at: string | null; registration_opens_at: string | null; registration_closes_at: string | null; completed_at: number; updated?: boolean }>(null);
  const savedRevision = useRef(initialEvent?.revision ?? 0);
  const [resetKey, setResetKey] = useState(0);
  const [unresolvedSave, setUnresolvedSave] = useState(false);
  const [savedEnd, setSavedEnd] = useState(initialEvent?.ends_at || initialEvent?.starts_at || null);
  const [clock, setClock] = useState(() => Date.now());
  const [publishAttempted, setPublishAttempted] = useState(false);
  const [validationAttempt, setValidationAttempt] = useState(0);
  const startingFormState = useMemo(
    () => {
      const state = initialDraft?.document.formState;
      const restoreAgenda = (value: EventDateLocationDraft) => {
        const restored = asAgenda(value);
        const attended = new Set(initialDateLocation?.document.dates.flatMap(day => day.items ?? []).filter(item => item.attended).map(item => item.session_id));
        return { ...restored, dates: restored.dates.map(day => ({ ...day, items: day.items?.map(item => ({ ...item, attended: !!item.session_id && attended.has(item.session_id) })) })) };
      };
      const recoverDateLocation = (source: EventFormState): EventDateLocationDraft => {
        if (initialDateLocation) return asAgenda(initialDateLocation.document);
        const sessions = initialDraft?.document.checkInEvents.length
          ? initialDraft.document.checkInEvents
          : checkInDraftsFromRows(initialCheckInSessions);
        return {
          automatic: true,
          audience: "everyone",
          location: { ...emptyLocation(), type: initialEvent?.location_type ?? "in_person", building: source.location_building, room: source.location_room, address: initialEvent?.location_address ?? "", map_url: source.location_address_url },
          dates: sessions.length ? sessions.map(row => ({ ...emptyEventDate(), session_id: row.id ?? null, date: row.start_time.split("T")[0], start: row.start_time.split("T")[1] ?? "", end: row.end_time.split("T")[1] ?? "", label: row.name })) : [{ ...emptyEventDate(), date: source.starts_at.split("T")[0], start: source.starts_at.split("T")[1] ?? "", end: source.ends_at.split("T")[1] ?? "", label: source.name }],
        };
      };
      if (!state) {
        if (!initialEvent) return { ...getInitialFormState(), content: initialContent ?? emptyContent() };
        const source = { ...formStateFromEvent(initialEvent), decisions_release_at: timestamptzToDatetimeLocal(initialApplicationSettings?.decisions_release_at), confirmation_deadline: timestamptzToDatetimeLocal(initialApplicationSettings?.confirmation_deadline) };
        return { ...source, content: initialContent ?? emptyContent(), date_location_revision: initialDateLocation?.revision ?? 0, date_location: asAgenda(recoverDateLocation(source)) };
      }
      const teamSource = state.teams_configuration_initialized === false && initialEvent ? formStateFromEvent(initialEvent) : { ...defaultFormState, ...state };
      const content = restoreResourceContent(state.content ?? legacyEventContent(initialDraft?.document.mentors ?? [], initialDraft?.document.sponsors ?? [], initialContent), initialContent);
      const restored = { ...defaultFormState, ...state, content, schedule_configuration_initialized: true, agenda_enabled: state.schedule_configuration_initialized === false && initialEvent ? initialEvent.agenda_enabled ?? true : state.agenda_enabled ?? defaultFormState.agenda_enabled, teams_configuration_initialized: true, teams_enabled: teamSource.teams_enabled, min_team_size: teamSource.min_team_size, max_team_size: teamSource.max_team_size, team_deadline: teamSource.team_deadline, date_location: state.date_location ? restoreAgenda(state.date_location) : asAgenda(recoverDateLocation(state)), date_location_revision: state.date_location ? state.date_location_revision : initialDateLocation?.revision ?? state.date_location_revision };
      // Old working documents never captured these settings. Recover them
      // from the source event instead of resetting a saved featured choice,
      // external destination or URL during an unrelated edit.
      if (state.configuration_initialized === false && initialEvent) {
        const source = formStateFromEvent(initialEvent);
        return { ...restored, configuration_initialized: true,
          marketing_mode: source.marketing_mode, marketing_url: source.marketing_url,
          page_slug: source.page_slug, slug_edited: source.slug_edited,
          is_featured: source.is_featured, pricing_mode: source.pricing_mode,
          pricing_amount: source.pricing_amount, tier_prices: source.tier_prices };
      }
      return restored;
    },
    [initialEvent, initialDraft, initialDateLocation, initialCheckInSessions, initialApplicationSettings, initialContent]
  );
  const startingCheckIns = useMemo(
    () =>
      initialDraft?.document.checkInEvents ?? (initialCheckInSessions.length
        ? checkInDraftsFromRows(initialCheckInSessions)
        : [{ ...EMPTY_CHECK_IN_SESSION }]),
    [initialCheckInSessions, initialDraft]
  );
  const startingQuestions = useMemo<ApplicationQuestionTemplate[]>(
    () => (initialApplicationSettings?.questions_locked_at ? questionsFromRows(initialApplicationQuestions) : initialDraft?.document.applicationTemplate ?? questionsFromRows(initialApplicationQuestions)).map(question => ({ ...question, clientKey: question.clientKey ?? question.id ?? crypto.randomUUID() })),
    [initialApplicationQuestions, initialDraft, initialApplicationSettings]
  );
  const [formState, setFormState] =
    useState<EventFormState>(startingFormState);
  const [checkInEvents, setCheckInEvents] =
    useState<CheckInSessionDraft[]>(startingCheckIns);
  const [mentors, setMentors] = useState<MentorDraft[]>(
    initialDraft?.document.mentors ?? initialMentors.map((mentor) => ({
      id: mentor.id,
      full_name: mentor.full_name,
      position: mentor.position ?? "",
      linkedin_url: mentor.linkedin_url ?? "",
      description: mentor.description ?? "",
      profile_image_path: mentor.profile_image_path ?? "",
    }))
  );
  const [sponsors, setSponsors] = useState<SponsorDraft[]>(
    initialDraft?.document.sponsors ?? initialSponsors.map((sponsor) => ({
      id: sponsor.id,
      name: sponsor.name,
      brand_logo_path: sponsor.brand_logo_path ?? "",
    }))
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showConfigurationErrors, setShowConfigurationErrors] = useState(false);
  const [rejectedPageSlug, setRejectedPageSlug] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(
    eventId && !initialEvent ? "Event not found." : null
  );
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const deleteOperation = useRef(crypto.randomUUID());
  const [isDeleting, setIsDeleting] = useState(false);
  const [draftId, setDraftId] = useState(() => initialDraft?.id ?? initialEvent?.id ?? eventId ?? crypto.randomUUID());
  const draftRevision = useRef(initialDraft?.revision ?? initialEvent?.working_revision ?? 0);
  const hasSavedDraft = useRef(!!initialDraft);
  const lastSavedDraftState = useRef<EventFormState | null>(null);
  const [showDraftSaved, setShowDraftSaved] = useState(false);
  const [pendingHeaderFile, setPendingHeaderFile] = useState<File | null>(null);
  const persistedHeaderUrl = useRef(initialEvent?.header_image_url ?? null);
  const submitLock = useRef(false);
  const [pendingImageFile, setPendingImageFile] = useState<File | null>(null);
  // The cover image this form believes is stored, sent as the precondition for
  // each save so a stale tab cannot revert someone else's replacement.
  const persistedImageUrl = useRef<string | null>(
    initialEvent?.image_url ?? null
  );
  const bypassUnsavedChangesWarning = useRef(false);
  const [cleanSnapshot, setCleanSnapshot] = useState(() =>
    createFormSnapshot(
      startingFormState,
      startingCheckIns,
      mentors,
      sponsors,
      startingQuestions
    )
  );
  const savedDocument = useRef<{ state: EventFormState; checkIns: CheckInSessionDraft[]; mentors: MentorDraft[]; sponsors: SponsorDraft[]; template: ApplicationQuestionTemplate[] }>({ state: startingFormState, checkIns: startingCheckIns, mentors, sponsors, template: startingQuestions });
  // A canceled event is read-only like an ended one: only links and resources
  // change (docs/event-states.md, "Canceled events").
  const canceled = Boolean(initialEvent?.canceled_at);
  const past = eventHasEnded({ status: publication.status, ends_at: savedEnd }, clock) || canceled;
  useEffect(() => {
    if (!savedEnd || past || publication.status !== "active") return;
    const timer = window.setTimeout(() => setClock(Date.now()), Math.min(2147483647, Math.max(1, Date.parse(savedEnd) - Date.now() + 1)));
    return () => clearTimeout(timer);
  }, [savedEnd, past, publication.status, clock]);
  const pendingSave = useRef<{ input: SaveAdminEventInput; state: EventFormState; checkIns: CheckInSessionDraft[]; template: typeof startingQuestions; mentors: MentorDraft[]; sponsors: SponsorDraft[]; resources: boolean } | null>(null);
  const resetSuccessMessage = () => setSuccessMessage(null);
  const questions = useApplicationQuestions(
    resetSuccessMessage,
    startingQuestions
  );
  // The questions as last saved: once applications are open, what a question
  // may change to depends on what it is now (a limit can only go up).
  const [savedQuestions, setSavedQuestions] = useState(startingQuestions);
  const recoveredLegacyDraft = useRef(false);
  const [legacyDraftRecovered, setLegacyDraftRecovered] = useState(false);
  const setApplicationTemplate = questions.setApplicationTemplate;
  useEffect(() => {
    if (eventId || initialEvent || initialDraft) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        const saved = localStorage.getItem(LEGACY_DRAFT_KEY);
        if (!saved) return;
        const legacy = JSON.parse(saved);
        const state = { ...getInitialFormState(), ...legacy.formState };
        if (legacy.formState?.pricing_mode === undefined) {
          state.pricing_mode = "legacy";
          state.configuration_initialized = false;
        }
        if (legacy.formState?.page_slug === undefined) state.page_slug = suggestedEventSlug(state.name);
        // Browser object URLs cannot survive a restart; the original file must
        // be selected again. Preserve the rest of the recovered document.
        const missingUpload = [state.image_url, state.header_image_url].some(url => typeof url === "string" && url.startsWith("blob:"));
        if (state.image_url?.startsWith("blob:")) state.image_url = "";
        if (state.header_image_url?.startsWith("blob:")) state.header_image_url = "";
        const document = parseWorkingDocument({ version: 1, formState: state, checkInEvents: legacy.checkInEvents ?? [{ ...EMPTY_CHECK_IN_SESSION }], mentors: legacy.mentors ?? [], sponsors: legacy.sponsors ?? [], applicationTemplate: legacy.applicationTemplate ?? [] });
        setFormState({ ...document.formState, content: document.formState.content ?? legacyEventContent(document.mentors, document.sponsors), date_location: document.formState.date_location ?? getInitialFormState().date_location });
        setCheckInEvents(document.checkInEvents);
        setMentors(document.mentors);
        setSponsors(document.sponsors);
        setApplicationTemplate(document.applicationTemplate);
        recoveredLegacyDraft.current = true;
        setLegacyDraftRecovered(true);
        if (missingUpload) setError("Your previous draft was recovered. Select its images again before saving.");
      } catch {
        setError("Your previous local draft could not be restored. Its browser copy has been kept.");
      }
    });
    return () => { cancelled = true; };
  }, [eventId, initialEvent, initialDraft, setApplicationTemplate]);
  const clearRecoveredLegacyDraft = () => {
    if (!recoveredLegacyDraft.current) return;
    try { localStorage.removeItem(LEGACY_DRAFT_KEY); recoveredLegacyDraft.current = false; } catch { /* A durable save must still succeed when browser storage is unavailable. */ }
  };
  const hasUnsavedChanges =
    createFormSnapshot(
      formState,
      checkInEvents,
      mentors,
      sponsors,
      questions.applicationTemplate,
      pendingImageFile,
      pendingHeaderFile
    ) !== cleanSnapshot;
  const navigation = useUnsavedChangesGuard(hasUnsavedChanges, bypassUnsavedChangesWarning);

  const handleFieldChange = <K extends keyof EventFormState>(
    field: K,
    value: EventFormState[K]
  ) => {
    if (past && field !== "content") return;
    if (past && field === "content" && value && typeof value === "object" && "links" in value) {
      value = { ...value, sections: savedDocument.current.state.content?.sections ?? [] } as EventFormState[K];
    }
    resetSuccessMessage();
    questions.setQuestionErrors({});
    if (field === "page_slug" || (field === "name" && !formState.slug_edited)) setRejectedPageSlug(null);
    setFormState((current) => ({
      ...current,
      [field]: value,
      ...(field === "date_location" && value && typeof value === "object" && "dates" in value ? {
        ...agendaEnvelope(value as EventDateLocationDraft),
        date_location: agendaProjection(value as EventDateLocationDraft),
      } : {}),
      ...(field === "name" && !current.slug_edited && !urlLocked ? { page_slug: suggestedEventSlug(String(value)) } : {}),
      ...(field === "page_slug" ? { slug_edited: true } : {}),
      ...(field === "status" && value !== "draft" ? { publish_at: "" } : {}),
    }));
  };

  const handleDiscardChanges = () => {
    if (submitLock.current || pendingSave.current) return;
    const saved = savedDocument.current;
    setFormState(saved.state);
    setCheckInEvents(saved.checkIns);
    setMentors(saved.mentors);
    setSponsors(saved.sponsors);
    questions.setApplicationTemplate(saved.template);
    questions.setQuestionErrors({});
    setPendingImageFile(null);
    setPendingHeaderFile(null);
    setError(null);
    setPublishAttempted(false);
    setRejectedPageSlug(null);
    setShowConfigurationErrors(false);
    setCleanSnapshot(createFormSnapshot(saved.state, saved.checkIns, saved.mentors, saved.sponsors, saved.template));
    setResetKey(value => value + 1);
    toast.dismiss(publicationToastId);
  };

  const uploadImage = async (file: File, kind: "icon" | "header" = "icon") => {
    const body = new FormData();
    body.append("file", file);
    body.append("eventName", formState.name || "Untitled event");
    body.append("kind", kind);
    const response = await fetch("/api/upload-event-image", {
      method: "POST",
      body,
    });

    // Not every failure is JSON: the platform rejects oversized bodies before
    // the handler runs, and a non-admin gets an HTML redirect.
    const data = await response
      .json()
      .catch(() => null as { error?: string; url?: string } | null);

    if (!response.ok) {
      throw new Error(
        data?.error ||
          (response.status === 413
            ? EVENT_IMAGE_ERRORS.size
            : "Failed to upload image.")
      );
    }

    if (!data?.url) throw new Error("Failed to upload image.");
    return data.url;
  };

  const pendingDraft = useRef<{ id: string; revision: number; operationId: string; state: EventFormState; document: EventWorkingDocument } | null>(null);
  const draftErrorToastId = useId();
  const retryDraftSave = useRef<() => void>(() => {});
  useEffect(() => () => toast.dismiss(draftErrorToastId), [draftErrorToastId]);

  const showPageSlugConflict = (message: string, slug: string) => {
    if (message !== "This page URL is already in use." || formState.marketing_mode !== "hosted") return false;
    setRejectedPageSlug(slug);
    setValidationAttempt(value => value + 1);
    return true;
  };

  /** Writes the builder's working document. The UI never offers this as a
   * save: it only gives a new event its durable identity right before the
   * builder applies the same edits (see handlePublication), so a lost response
   * can be retried without creating a second event.
   */
  const saveWorkingDocument = async (): Promise<boolean> => {
    if (submitLock.current) return false;
    if (validateControls && !validateControls(true)) {
      setError("Finish or clear invalid field text before saving a draft.");
      setValidationAttempt(value => value + 1);
      return false;
    }
    submitLock.current = true;
    toast.dismiss(draftErrorToastId);
    setIsSubmitting(true);
    setError(null);
    const uploads: string[] = [];
    try {
      const previous = pendingDraft.current;
      if (previous) {
        const recovered = await recoverAdminEventDraftAction(previous.id, previous.operationId).catch(() => null);
        if (recovered && sameWorkingDocument(
          previous.document.formState.slug_edited ? recovered.document :
            { ...recovered.document, formState: { ...recovered.document.formState, page_slug: previous.document.formState.page_slug } },
          previous.document,
        )) {
          draftRevision.current = recovered.revision;
          savedRevision.current = recovered.eventRevision ?? savedRevision.current;
        }
        pendingDraft.current = null;
      }
      const saved = { ...formState };
      if (pendingImageFile && !pendingDraft.current) { saved.image_url = await uploadImage(pendingImageFile); uploads.push(saved.image_url); }
      if (pendingHeaderFile && !pendingDraft.current) { saved.header_image_url = await uploadImage(pendingHeaderFile, "header"); saved.header_colour = ""; uploads.push(saved.header_image_url); }
      const attempt = { id: draftId, revision: draftRevision.current, operationId: crypto.randomUUID(), state: saved, document: { version: 1 as const, formState: saved, checkInEvents, mentors, sponsors, applicationTemplate: questions.applicationTemplate } };
      pendingDraft.current = attempt;
      const result = await saveAdminEventDraftAction({ id: attempt.id, eventId: eventId ?? null, revision: attempt.revision, document: attempt.document, eventRevision: savedRevision.current, operationId: attempt.operationId });
      if ("error" in result) {
        pendingDraft.current = null;
        throw new Error(result.error);
      }
      pendingDraft.current = null;
      attempt.state = { ...attempt.state, page_slug: result.pageSlug ?? attempt.state.page_slug };
      attempt.document.formState = attempt.state;
      lastSavedDraftState.current = attempt.state;
      draftRevision.current = result.revision;
      savedRevision.current = result.eventRevision ?? savedRevision.current;
      const permanentId = result.eventId ?? eventId ?? result.id;
      setEventId(permanentId);
      persistedImageUrl.current = attempt.state.image_url || null;
      persistedHeaderUrl.current = attempt.state.header_image_url || null;
      expectedPublication.current = { status: "draft", publish_at: null };
      clearRecoveredLegacyDraft();
      hasSavedDraft.current = true;
      setFormState(attempt.state); setPendingImageFile(null); setPendingHeaderFile(null);
      setCleanSnapshot(createFormSnapshot(attempt.state, attempt.document.checkInEvents, attempt.document.mentors, attempt.document.sponsors, attempt.document.applicationTemplate));
      setSuccessMessage("Draft saved");
      setRejectedPageSlug(null);
      if (!eventId) window.history.replaceState(window.history.state, "", `/admin/events/${permanentId}/edit`);
      return true;
    } catch (error) {
      if (!pendingDraft.current) await Promise.allSettled(uploads.map(url => discardUnusedEventImageAction(url)));
      const message = error instanceof Error ? error.message : "Failed to save draft.";
      if (showPageSlugConflict(message, formState.page_slug)) return false;
      setError(message);
      toast.error("Couldn’t save your draft", {
        id: draftErrorToastId,
        duration: Infinity,
        description: `${message} Your changes are still here.`,
        action: { label: "Try again", onClick: () => retryDraftSave.current() },
      });
      return false;
    } finally { submitLock.current = false; setIsSubmitting(false); }
  };
  // Retry the latest values, including edits made after the failed request.
  useEffect(() => { retryDraftSave.current = () => { void saveWorkingDocument(); }; });

  const publicationToastId = useId();
  useEffect(() => () => toast.dismiss(publicationToastId), [publicationToastId]);
  const retryPublication = useRef<(intent: "publish" | "schedule" | "cancel" | "save" | "revert") => void>(() => {});
  const saveEvent = async (state: EventFormState, intent: "publish" | "schedule" | "cancel" | "save" | "revert", uploadedWithDraft = false, announceDraft = false): Promise<boolean> => {
    if (submitLock.current) return false;
    toast.dismiss(publicationToastId);
    setShowConfigurationErrors(true);
    resetSuccessMessage();
    setError(null);
    const validation = validateEventForm(
      state,
      checkInEvents,
      questions.applicationTemplate,
      mentors,
      sponsors
    );
    questions.setQuestionErrors(validation.questionErrors);
    if (validation.error && !past && !pendingSave.current) {
      setFormState((current) => ({
        ...current,
        mentors_enabled:
          current.mentors_enabled || validation.invalidSections.mentors,
        sponsors_enabled:
          current.sponsors_enabled || validation.invalidSections.sponsors,
        requires_application:
          current.requires_application ||
          validation.invalidSections.applications,
      }));
      setError(validation.error);
      setValidationAttempt(value => value + 1);
      return false;
    }
    submitLock.current = true;
    setIsSubmitting(true);

    let imageUrl = state.image_url;
    // Tracked separately so a failure after the upload can take the orphaned
    // object back out instead of leaking one per attempt.
    let uploadedImageUrl: string | null = null;
    let headerUrl = state.header_image_url;
    let uploadedHeaderUrl: string | null = null;
    try {
      if (pendingImageFile && !uploadedWithDraft && !pendingSave.current) {
        imageUrl = await uploadImage(pendingImageFile);
        uploadedImageUrl = imageUrl;
      }
      if (pendingHeaderFile && !uploadedWithDraft && !pendingSave.current) { headerUrl = await uploadImage(pendingHeaderFile, "header"); uploadedHeaderUrl = headerUrl; }
      const payload: EventUpdate = {
        name: state.name,
        short_description: state.short_description || null,
        description: state.description,
        description_rich: state.description_rich as unknown as Json,
        header_image_url: headerUrl || null,
        header_colour: headerUrl ? null : state.header_colour || null,
        event_colour: state.event_colour,
        status: state.status,
        publish_at: state.status === "draft"
          ? datetimeLocalToTimestamptz(state.publish_at)
          : null,
        event_type: state.event_type,
        mentors_enabled: state.mentors_enabled,
        sponsors_enabled: state.sponsors_enabled,
        agenda_enabled: state.agenda_enabled,
        teams_enabled: state.teams_enabled,
        min_team_size: state.min_team_size === "" ? null : Number(state.min_team_size),
        max_team_size: state.max_team_size === "" ? null : Number(state.max_team_size),
        team_deadline: datetimeLocalToTimestamptz(state.team_deadline),
        requires_application: state.requires_application,
        configured_marketing_mode: state.marketing_mode,
        configured_marketing_url: state.marketing_url || null,
        configured_slug_edited: state.slug_edited,
        configured_slug: state.slug_edited ? state.page_slug || null : state.page_slug || suggestedEventSlug(state.name),
        is_featured: state.is_featured,
        ...(state.pricing_mode === "legacy" ? {} : {
          configured_pricing_mode: state.pricing_mode,
          configured_price: pricesOf(state)!.regular_price,
          tier_prices: pricesOf(state)!.tier_prices,
        }),
        // Configured amounts are normalized atomically by the database;
        // omitting legacy amounts preserves unrelated existing-event saves.
        ...(!eventId ? {
          regular_price: state.pricing_mode === "legacy" ? Number(state.regular_price) : state.pricing_mode === "free" ? 0 : Number(state.pricing_amount),
          member_price: state.pricing_mode === "legacy" ? Number(state.member_price) : 0,
        } : {}),
        max_capacity: Number(state.max_capacity),
        created_at: state.created_at || new Date().toISOString(),
        location_building: state.location_building || undefined,
        location_room: state.location_room || undefined,
        location_address_url: state.location_address_url || undefined,
        starts_at: datetimeLocalToTimestamptz(state.starts_at),
        ends_at: datetimeLocalToTimestamptz(state.ends_at),
        image_url: imageUrl || null,
        registration_opens_at: datetimeLocalToTimestamptz(
          state.registration_opens_at
        ),
        registration_closes_at: datetimeLocalToTimestamptz(
          state.registration_closes_at
        ),
      };
      const checkInSessions = state.date_location ? dateSessions(state.date_location) : toCheckInSessionInputs(checkInEvents);
      const applicationQuestions = toApplicationQuestionInputs(questions.applicationTemplate, { applicationsOpen: Boolean(initialApplicationSettings?.questions_locked_at) });
      const input: SaveAdminEventInput = {
        operationId: crypto.randomUUID(),
        expectedRevision: savedRevision.current,
        eventId: eventId ?? (hasSavedDraft.current ? draftId : undefined),
        expectedPublication: expectedPublication.current,
        content: state.content ?? undefined,
        draftId: hasSavedDraft.current ? draftId : undefined,
        draftRevision: draftRevision.current,
        expectedHeaderImageUrl: persistedHeaderUrl.current,
        expectedImageUrl: persistedImageUrl.current,
        event: payload,
        dateLocation: state.date_location,
        dateLocationRevision: state.date_location_revision,
        checkInSessions,
        mentorIds: mentors.map((mentor) => mentor.id!),
        sponsorIds: sponsors.map((sponsor) => sponsor.id!),
        applicationTiming: { decisions_release_at: datetimeLocalToTimestamptz(state.decisions_release_at), confirmation_deadline: datetimeLocalToTimestamptz(state.confirmation_deadline) },
        applicationQuestions,
      };
      const attempt = pendingSave.current ?? { input, state: { ...state, image_url: imageUrl, header_image_url: headerUrl }, checkIns: checkInEvents, template: questions.applicationTemplate, mentors, sponsors, resources: past };
      pendingSave.current = attempt;
      setUnresolvedSave(true);
      let result: SaveAdminEventResult;
      try {
        result = attempt.resources
          ? await savePastEventResourcesAction({ eventId: attempt.input.eventId!, revision: attempt.input.expectedRevision!, operationId: attempt.input.operationId!, content: attempt.state.content! })
          : await saveAdminEventAction(attempt.input);
      } catch (failure) {
        const recovered = await recoverAdminEventMutationAction(attempt.input.operationId!).catch(() => null);
        if (!recovered) throw failure;
        result = recovered;
      }
      if ("error" in result) { pendingSave.current = null; setUnresolvedSave(false); throw new Error(result.error); }
      pendingSave.current = null;
      setUnresolvedSave(false);
      savedRevision.current = result.revision ?? savedRevision.current;
      const editedSinceAttempt = createFormSnapshot(state, checkInEvents, mentors, sponsors, questions.applicationTemplate) !== createFormSnapshot(attempt.state, attempt.checkIns, attempt.mentors, attempt.sponsors, attempt.template) && !uploadedImageUrl && !uploadedHeaderUrl;
      state = attempt.state;
      imageUrl = state.image_url;
      headerUrl = state.header_image_url;

      const savedCheckIns = withSavedCheckInSessionIds(
        attempt.checkIns,
        attempt.resources ? attempt.checkIns.map(row => row.id!) : result.checkInSessionIds
      );
      if (!editedSinceAttempt) setCheckInEvents(savedCheckIns);
      const savedTemplate = withSavedQuestionIds(
        attempt.template,
        attempt.resources ? attempt.template.map(row => row.id!) : result.questionIds
      );
      if (!editedSinceAttempt) questions.setApplicationTemplate(savedTemplate);
      else questions.setApplicationTemplate(current => current.map(question => {
        const saved = savedTemplate.find(row => question.clientKey && row.clientKey === question.clientKey || question.id && row.id === question.id);
        return saved ? { ...question, id: saved.id } : question;
      }));
      hasSavedDraft.current = false;
      clearRecoveredLegacyDraft();
      // Publication clears the working document, but its revision and permanent
      // event identity survive for a later return to draft.
      setDraftId(result.id);
      const savedFormState = { ...state, page_slug: result.pageSlug ?? state.page_slug, content: result.content ?? state.content, image_url: imageUrl, header_image_url: headerUrl,
        date_location_revision: result.dateLocationRevision ?? state.date_location_revision,
        date_location: state.date_location && !attempt.resources ? withAgendaSessionIds(state.date_location, result.checkInSessionIds) : state.date_location };
      persistedHeaderUrl.current = headerUrl || null;
      if (!editedSinceAttempt) setPendingHeaderFile(null);
      persistedImageUrl.current = imageUrl || null;
      if (!editedSinceAttempt) setPendingImageFile(null);
      const savedPublication = result.publication ?? { id: result.id, name: savedFormState.name, status: savedFormState.status, publish_at: datetimeLocalToTimestamptz(savedFormState.publish_at), registration_opens_at: datetimeLocalToTimestamptz(savedFormState.registration_opens_at), registration_closes_at: datetimeLocalToTimestamptz(savedFormState.registration_closes_at) };
      expectedPublication.current = { status: savedPublication.status as EventFormState["status"], publish_at: savedPublication.publish_at };
      setPublication(expectedPublication.current);
      if (savedPublication.status === "active") setUrlLocked(true);
      setEventId(result.id);
      const actualState = { ...savedFormState, status: savedPublication.status as EventFormState["status"], publish_at: timestamptzToDatetimeLocal(savedPublication.publish_at) };
      setSavedEnd(datetimeLocalToTimestamptz(actualState.ends_at || actualState.starts_at));
      savedDocument.current = { state: actualState, checkIns: savedCheckIns, mentors: attempt.mentors, sponsors: attempt.sponsors, template: savedTemplate };
      setSavedQuestions(savedTemplate);
      if (editedSinceAttempt) {
        setFormState(current => ({ ...current, date_location: current.date_location ? { ...current.date_location, dates: current.date_location.dates.map(row => ({ ...row, session_id: actualState.date_location?.dates.find(saved => saved.key === row.key)?.session_id ?? row.session_id, items: row.items?.map(item => ({ ...item, session_id: actualState.date_location?.dates.flatMap(day => day.items ?? []).find(saved => saved.key === item.key)?.session_id ?? item.session_id })) })) } : null, date_location_revision: actualState.date_location_revision, content: current.content ? { ...current.content, revision: actualState.content?.revision ?? current.content.revision } : current.content }));
      } else setFormState(actualState);
      setCleanSnapshot(createFormSnapshot(actualState, savedCheckIns, attempt.mentors, attempt.sponsors, savedTemplate));
      const savedAsDraft = savedPublication.status === "draft" && !savedPublication.publish_at;
      setSuccessMessage(intent === "revert" ? "Event reverted to draft." : intent === "cancel" ? "Schedule cancelled. Draft saved." : intent === "save" && savedAsDraft ? "Draft saved" : "Changes saved");
      if (savedAsDraft && (intent === "revert" || (intent === "save" && announceDraft))) setShowDraftSaved(true);
      setRejectedPageSlug(null);
      if (!eventId) window.history.replaceState(window.history.state, "", `/admin/events/${result.id}/edit`);
      if (intent === "publish" || intent === "schedule" || (intent === "save" && savedPublication.status === "active")) setPublicationSuccess({ ...savedPublication, updated: intent === "save", completed_at: Date.now() });
      if (onSuccess) onSuccess(result.id);
      return true;
    } catch (saveError) {
      // The upload landed but nothing references it, so clean it up. Best
      // effort: the save error is what the admin needs to see.
      if (uploadedHeaderUrl && !pendingSave.current) { await discardUnusedEventImageAction(uploadedHeaderUrl).catch(() => {}); }
      if (uploadedImageUrl && !pendingSave.current) {
        try {
          await discardUnusedEventImageAction(uploadedImageUrl);
        } catch {
          // Leaves an orphaned object; not worth masking the save error.
        }
      }
      const message = saveError instanceof Error ? saveError.message : "Failed to save event.";
      if (showPageSlugConflict(message, state.page_slug)) return false;
      setError(message);
      if (intent) toast.error(past ? "Couldn’t update resources" : publication.status === "active" ? "Couldn’t update event" : intent === "save" && !publication.publish_at ? "Couldn’t save your draft" : "Couldn’t save publication changes", { id: publicationToastId, duration: Infinity, description: `${message} Your edits are still here. If the response was lost, reload to check the saved state or retry.`, action: { label: "Try again", onClick: () => retryPublication.current(intent) } });
      return false;
    } finally {
      submitLock.current = false;
      setIsSubmitting(false);
    }
  };

  const [pendingPriceChange, setPendingPriceChange] = useState<EventPriceChange | null>(null);
  const priceChangeAnswer = useRef<((confirmed: boolean) => void) | null>(null);
  const priceChangeOpener = useRef<HTMLElement | null>(null);
  const answerPriceChange = (confirmed: boolean) => {
    setPendingPriceChange(null);
    priceChangeAnswer.current?.(confirmed);
    priceChangeAnswer.current = null;
  };
  /** Asks before a save changes the price of an event people already joined.
   * Every save goes through here (handlePublication); the server compares with
   * the stored prices, so an edit that ends where it began doesn't ask.
   */
  const confirmPriceChange = async (state: EventFormState): Promise<boolean> => {
    const prices = pricesOf(state);
    // A resent save was already confirmed; a new or ended event has no price to change.
    if (!prices || !eventId || past || pendingSave.current) return true;
    if (!hasSavedDraft.current && JSON.stringify(prices) === JSON.stringify(pricesOf(savedDocument.current.state))) return true;
    if (submitLock.current) return false;
    submitLock.current = true;
    setIsSubmitting(true);
    setError(null);
    toast.dismiss(publicationToastId);
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    priceChangeOpener.current = active && active !== document.body && !active.closest("[role=menu]")
      ? active : document.querySelector<HTMLElement>("#event-builder-header [data-publish-trigger]");
    try {
      const change = await checkEventPriceChangeAction(eventId, prices);
      if (!change) return true;
      return await new Promise<boolean>(resolve => {
        priceChangeAnswer.current = resolve;
        setPendingPriceChange(change);
      });
    } catch {
      const message = "Couldn’t check who the new price affects, so nothing was saved. Try again.";
      setError(message);
      toast.error("Couldn’t save the new price", { id: publicationToastId, duration: Infinity, description: message });
      return false;
    } finally {
      submitLock.current = false;
      setIsSubmitting(false);
    }
  };

  const validation = validateEventForm(formState, checkInEvents, questions.applicationTemplate, mentors, sponsors);
  const serverIssues: EventFormIssue[] = rejectedPageSlug !== null && rejectedPageSlug === formState.page_slug && formState.marketing_mode === "hosted"
    ? [{ section: "basics", target: "event-page-slug", message: "This page URL is already in use.", required: false }]
    : [];
  const handlePublication = async (intent: "publish" | "schedule" | "cancel" | "save" | "revert", publishAt = formState.publish_at, announceDraft = false) => {
    if (intent === "revert" && (past || publication.status !== "active")) return false;
    setPublishAttempted(true);
    const state = { ...formState, status: intent === "revert" ? "draft" as const : intent === "publish" ? "active" as const : publication.status, publish_at: intent === "publish" || intent === "cancel" || intent === "revert" ? "" : intent === "schedule" ? publishAt : formState.publish_at };
    const controlsValid = validateControls?.(false) ?? true;
    const nextValidation = validateEventForm(state, checkInEvents, questions.applicationTemplate, mentors, sponsors);
    if ((nextValidation.error || !controlsValid) && !past && !pendingSave.current) {
      setShowConfigurationErrors(true);
      setValidationAttempt(value => value + 1);
      setError(nextValidation.error ?? (intent === "save" && state.status === "draft" && !state.publish_at ? "Fix the invalid fields before saving." : "Fix the invalid fields before publishing."));
      return false;
    }
    if (!await confirmPriceChange(state)) return false;
    setFormState(state);
    // A durable working-document identity makes a new event's first save
    // retry reuse the same materialization after response loss. The apply
    // below clears that document.
    let uploadedWithDraft = false;
    // The identity step marks the form clean; if the apply then fails, the
    // edits are still unsaved, so Save stays available and leaving still asks.
    const unsavedSnapshot = cleanSnapshot;
    if (!eventId && !hasSavedDraft.current) {
      if (!await saveWorkingDocument()) return false;
      uploadedWithDraft = true;
      if (lastSavedDraftState.current) {
        state.image_url = lastSavedDraftState.current.image_url;
        state.header_image_url = lastSavedDraftState.current.header_image_url;
      }
      setFormState(state);
    }
    const saved = await saveEvent(state, intent, uploadedWithDraft, announceDraft);
    if (!saved && uploadedWithDraft) { setCleanSnapshot(unsavedSnapshot); setSuccessMessage(null); }
    return saved;
  };
  /** Saves a draft by applying its edits to the event, through the same
   * validated transaction as Update. Unfinished edits are never stored apart
   * from the event: they are applied or discarded.
   */
  const handleSaveDraft = (announce = true) => handlePublication("save", formState.publish_at, announce);
  useEffect(() => { retryPublication.current = intent => { void handlePublication(intent); }; });
  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await handlePublication(publication.status === "active" || publication.publish_at ? "save" : "publish");
  };

  const handleDeleteEvent = async () => {
    if (!eventId || submitLock.current) return;
    submitLock.current = true;
    setIsDeleting(true);
    setError(null);
    try {
      const refusal = await deleteAdminEventAction(eventId, deleteOperation.current);
      if (refusal) {
        // A definite refusal: nothing was deleted, and the modal shows why.
        setError(refusal.error);
        setIsDeleting(false);
        return;
      }
      setShowDeleteModal(false);
      bypassUnsavedChangesWarning.current = true;
      toast.success("Event deleted");
      router.push("/admin/events");
    } catch (deleteError) {
      setError(
        deleteError instanceof Error
          ? deleteError.message
          : "Failed to delete event."
      );
      toast.error("Couldn’t confirm deletion", { duration: Infinity, description: "Check Manage Events for the saved state, or try deleting again. Payment protections still apply." });
      setIsDeleting(false);
    } finally { submitLock.current = false; }
  };

  return {
    priceChange: { pending: pendingPriceChange, opener: priceChangeOpener, answer: answerPriceChange },
    urlLocked,
    formState,
    eventId,
    past,
    canceled,
    savedEnd,
    resetKey,
    unresolvedSave,
    handleDiscardChanges,
    publication,
    publicationSuccess,
    setPublicationSuccess,
    publishAttempted,
    validationAttempt,
    validation,
    serverIssues,
    handlePublication,
    showConfigurationErrors,
    legacyDraftRecovered,
    hasUnsavedChanges,
    navigation,
    handleSaveDraft,
    showDraftSaved,
    setShowDraftSaved,
    setPendingHeaderFile,
    checkInEvents,
    mentors,
    sponsors,
    isSubmitting,
    error,
    setError,
    successMessage,
    showDeleteModal,
    setShowDeleteModal,
    isDeleting,
    setPendingImageFile,
    handleFieldChange,
    handleSubmit,
    handleDeleteEvent,
    savedQuestions,
    ...questions,
  };
}
