// src/routes/index.tsx
import { loadSelectedGrant, saveSelectedGrant } from "@/lib/selected-grant";
import { scopeQuizStorage } from "@/lib/quiz/storage";
import {
  clearPendingGrant,
  clearStartDraftFromUrl,
  currentReturnPath,
  grantIdFromStartDraftSearch,
  loadPendingGrant,
  savePendingGrant,
  startDraftStage,
} from "@/lib/start-draft-handoff";
import React, { useCallback, useState, useEffect, useMemo, useRef } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ApplicationTracker } from "../components/ApplicationTracker";
import { AuthModal } from "../components/AuthModal";
import { LandingPage } from "@/components/marketing/LandingPage";
import { PublicGrantsPreview } from "@/components/marketing/PublicGrantsPreview";
import { deleteVaultFile } from "@/lib/vault-delete.functions";
import {
  authCallbackMessage,
  clearAuthCallbackFromUrl,
  parseAuthCallback,
} from "@/lib/auth/callback";
import { withTimeout } from "@/lib/async-timeout";
import { VaultDeleteDialog } from "@/components/autogrant/VaultDeleteDialog";
import { DeleteAccountPanel } from "@/components/autogrant/DeleteAccountPanel";
import { PhoneRemindersPanel } from "@/components/autogrant/PhoneRemindersPanel";
import { vaultDeleteNotes } from "@/lib/vault-delete-message";
import {
  coreDocSlots,
  CUSTOM_DOC_SLOTS,
  Grant,
  resolveVaultCategory,
  resolveVaultSlotKey,
  sectorName,
  validateVaultFile,
  VAULT_CATEGORIES,
  VAULT_FILE_ACCEPT,
  VAULT_USER_CATEGORIES,
  vaultCategoryForSlotKey,
  vaultCategoryLabel,
  vaultDocumentOrigin,
  vaultFileTypeLabel,
  vaultOriginLabel,
  type UnifiedGrant,
  duplicateVaultDocument,
  duplicateVaultMessage,
  type VaultCategoryTag,
} from "../lib/grants";
import {
  DocumentIntakeDialog,
  type DocumentIntakeRequest,
} from "@/components/autogrant/DocumentIntakeDialog";
import type { VaultUploadResult } from "@/lib/vault-intake";
import { syncVaultFacts } from "@/lib/vault-intake.functions";
import { SAM_REGISTRATION_UI_VISIBLE } from "@/lib/grants/sam-registration";

type PendingVaultIntake = DocumentIntakeRequest & {
  id: string;
  resolve: (result: VaultUploadResult) => void;
};
import { LiveGrantsFeed } from "@/components/autogrant/LiveGrantsFeed";
import { linkedApplicationTitles } from "@/lib/application-links";
import { recentlyAppliedGrants } from "@/lib/grants/applied";
import { vaultReuseSummary } from "@/lib/grants/vault-reuse";
import { applicationToProposal } from "../lib/autopilot";
import { clearApplicationPlan } from "../lib/application-plan";
import { hydrateApplicationPlans } from "../lib/application-plan-store";
import { DEFAULT_WORKSPACE_VIEW, viewLabel, type WorkspaceView } from "@/lib/workspace-views";
import {
  buildApplicationPath,
  summarySavedForGrant,
  type ApplicationStepKey,
} from "@/lib/application-path";
import { AUTOPILOT_REQUIREMENTS, AUTOPILOT_REQUIREMENTS_SENTENCE } from "@/lib/autopilot-readiness";
import { WorkspaceRail } from "@/components/autogrant/WorkspaceRail";
import { StartHere } from "@/components/autogrant/StartHere";
import { ApplicationPath } from "@/components/autogrant/ApplicationPath";
import { ContinueStrip } from "@/components/autogrant/ContinueStrip";
import { NextStepMode } from "@/components/autogrant/NextStepMode";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { useServerFn } from "@tanstack/react-start";
import type { Session } from "@supabase/supabase-js";
import {
  calibrateVoice,
  loadGrantNoticeText,
  loadGrantRequirements,
  repairWorkspaceDuplicates,
  saveApplicationNarrative,
  saveIntake,
  updateApplicationStatus,
} from "@/lib/ai/ai.functions";
import { saveOnboardingProfile, stripUnsavedProfileDefaults } from "@/lib/onboarding-save";
import { IntakeStudio } from "@/components/autogrant/IntakeStudio";
import { DocumentViewer } from "@/components/autogrant/DocumentViewer";
import type { Intake } from "@/lib/ai/proposal-policy";
import {
  businessAnswersFromMetadata,
  businessFactLines,
  type BusinessAnswer,
} from "@/lib/business-interview";
import {
  EMPTY_ELIGIBILITY_FACTS,
  eligibilityFactsFromProfile,
  profileSupportsEligibilityFacts,
  type EligibilityFacts,
} from "@/lib/grants/eligibility-facts";
import { Button } from "@/components/ui/button";
import { supabase } from "../integrations/supabase/client";
import { VaultDocument, ProposalDraft } from "../lib/types";
import {
  businessStageFromLifecycle,
  isStageOptionValue,
  stageOptionForStage,
  type BusinessStage,
  type StageOption,
} from "../lib/business-stage";
import { normalizeLegalEntityType } from "../lib/legal-entity";
import { ProposalStudio, type ProposalStudioView } from "@/components/autogrant/ProposalStudio";
import { DeadlineStrip } from "@/components/autogrant/DeadlineStrip";
import { useDeadlineOverview } from "@/hooks/useDeadlineOverview";
import { grantFromPool, grantFromSaved, grantFromSavedProposal } from "@/lib/grants/draft-grant";
import { directoryPrograms } from "@/lib/grants/directory";
import { useOpeningPrograms } from "@/hooks/useOpeningPrograms";
import { programOpenings } from "@/lib/grants/openings";
import { needToKnow, type NeedNotice } from "@/lib/grants/notices";
import { NotificationBell } from "@/components/autogrant/NotificationBell";
import { GrantNoticeDialog, type NoticeTarget } from "@/components/autogrant/GrantNoticeDialog";
import { draftVerdict } from "@/lib/grants/draft-fit";
import { trackEvent } from "@/lib/analytics/tracker";
import { ownerAccess } from "@/lib/analytics/analytics.functions";
import {
  BudgetBuilder,
  type BudgetLineDetails,
  type IncomingBudgetEquipment,
} from "@/components/autogrant/BudgetBuilder";
import { EmptyState } from "@/components/autogrant/EmptyState";
import { Compass, LogOut, Sparkles, Upload } from "lucide-react";
import { composeLocation, parseLocation, type LiveGrant } from "@/lib/grants-gov/rules";
import { getIndustryDocumentRequirements } from "@/lib/compliance/industry-documents";
import {
  AWARD_EVIDENCE_LABEL,
  RECORDED_AWARDED_LABEL,
  RECORDED_AWARDED_NOTE,
  recordedAwardedTotal,
} from "@/lib/funding";
import { AwardDepositForm, type AwardDepositInput } from "@/components/autogrant/AwardDepositForm";
import { evaluateAutopilotGate } from "@/lib/grants-gov/scoring";
import { CopilotDrawer } from "@/components/autogrant/CopilotDrawer";
import {
  Onboarding,
  mergeOnboardingDraft,
  type ProfileInput,
} from "@/components/autogrant/Onboarding";
import { US_STATE_OPTIONS } from "@/lib/intake-choices";
import { SupportConsole } from "@/components/autogrant/SupportConsole";
import { supportAccessReadiness } from "@/lib/support-access.functions";
import {
  normalizeSupportEmail,
  parseSupportStatusRequest,
  SUPPORT_ACCESS_SCOPE,
  SUPPORT_EMAIL_METADATA_KEY,
  SUPPORT_LAST_ACCESS_METADATA_KEY,
  SUPPORT_STATUS_REQUEST_METADATA_KEY,
  type SupportStatusRequest,
} from "@/lib/support-access";
import type { CopilotAction } from "@/lib/ai/ai.functions";
import { WORKSPACE_VIEWS } from "@/lib/workspace-views";
import { SITE_DESCRIPTION, SITE_IMAGE, SITE_IMAGE_ALT, SITE_NAME, SITE_URL } from "@/lib/seo";

export interface LinkedBusinessBankAccount {
  connected: boolean;
  institutionName: string;
  accountType: "checking" | "savings";
  mask: string;
  routingLast4: string;
  lastSyncedAt: string | null;
}

export interface BankDepositRecord {
  id: string;
  amount: number;
  sourceLabel: string;
  postedAt: string;
  matchedApplicationId?: string;
  /** What the founder's own award text showed, never a funder confirmation. */
  evidenceResult?: "matches" | "differs" | "not-found" | "no-text";
  /** The pasted award text, cut short so the metadata row stays small. */
  evidenceExcerpt?: string;
  receipt?: string;
}

const DEFAULT_BANK_ACCOUNT: LinkedBusinessBankAccount = {
  connected: false,
  institutionName: "",
  accountType: "checking",
  mask: "",
  routingLast4: "",
  lastSyncedAt: null,
};

/** Fields the founder still has to fill before matching and drafting can start. */
function missingProfileFields(intake: Intake | null): string[] {
  if (!intake) return ["Sign in and complete your profile"];
  const place = parseLocation(intake.location ?? "");
  return [
    ...(!intake.project_name?.trim() ? ["Project name"] : []),
    ...(!intake.industry?.trim() ? ["Industry"] : []),
    ...(!intake.lifecycle_stage?.trim() ? ["Business stage"] : []),
    ...(!place.city ? ["City"] : []),
    ...(!place.stateCode ? ["State"] : []),
    ...(!intake.funding_purpose?.trim() ? ["Funding purpose"] : []),
    ...(!intake.funding_goal?.trim() ? ["Funding goal"] : []),
  ];
}

export const Route = createFileRoute("/")({
  staticData: { sitemap: true },
  // The server renders the signed-out marketing page, so search engines and
  // link previews get a real H1, copy and structured data. The session lives in
  // the browser; after hydration a signed-in visitor gets the workspace. Keep
  // the first render on the marketing tree, which is what the server returns.

  head: () => ({
    meta: [
      { title: "Small Business Grants and Proposal Help | AutoGrant AI" },
      { name: "description", content: SITE_DESCRIPTION },
      { property: "og:title", content: "Small Business Grants and Proposal Help | AutoGrant AI" },
      { property: "og:description", content: SITE_DESCRIPTION },
      { property: "og:type", content: "website" },
      { property: "og:url", content: SITE_URL },
      { property: "og:site_name", content: SITE_NAME },
      { property: "og:image", content: SITE_IMAGE },
      { property: "og:image:alt", content: SITE_IMAGE_ALT },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "Small Business Grants and Proposal Help | AutoGrant AI" },
      { name: "twitter:description", content: SITE_DESCRIPTION },
      { name: "twitter:image", content: SITE_IMAGE },
    ],
    links: [{ rel: "canonical", href: "/" }],
  }),
  component: RootGate,
});

// Marketing is the first thing a signed-out visitor sees. Signed-in users go
// straight to the workspace. /?signin=1 opens the sign-in dialog over the
// marketing page so the CTAs on /landing and /about have somewhere to land.
function RootGate() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [showAuth, setShowAuth] = useState(false);
  // A visitor can open the directory without an account; only matching, saving
  // and drafting are behind sign-in.
  // Start closed on the server and on the first client render so hydration
  // matches. The effect below opens it for /?try=1 after hydration.
  const [showPreview, setShowPreview] = useState(false);
  const [authError, setAuthError] = useState("");

  useEffect(() => {
    let active = true;

    // Supabase normally consumes its own OAuth return, but its errors are easy
    // to drop: the provider sends the browser back to the site URL with an
    // `error` parameter and no session, which used to look like the sign-in
    // button simply doing nothing. Finish the callback explicitly instead.
    const callback = parseAuthCallback(window.location.search, window.location.hash);
    if (callback.kind === "error") {
      setAuthError(authCallbackMessage(callback.code, callback.description));
      setShowAuth(true);
      clearAuthCallbackFromUrl();
    } else if (callback.kind === "session") {
      void supabase.auth
        .setSession({
          access_token: callback.accessToken,
          refresh_token: callback.refreshToken,
        })
        .then(({ error }) => {
          clearAuthCallbackFromUrl();
          if (error && active) {
            setAuthError(authCallbackMessage("", error.message));
            setShowAuth(true);
          }
        })
        .catch(() => clearAuthCallbackFromUrl());
    } else if (callback.kind === "code") {
      void supabase.auth
        .exchangeCodeForSession(callback.code)
        .then(({ error }) => {
          clearAuthCallbackFromUrl();
          if (error && active) {
            setAuthError(authCallbackMessage("", error.message));
            setShowAuth(true);
          }
        })
        .catch(() => clearAuthCallbackFromUrl());
    }

    const entryParams = new URLSearchParams(window.location.search);
    if (entryParams.get("signin") === "1") {
      setShowAuth(true);
    }
    // A quiz card's "Start Draft" needs an account. Save the grant before the
    // visitor leaves for a provider, and ask for sign-in now. The workspace
    // opens that grant's studio once the session and profile are ready.
    const entryGrantId = grantIdFromStartDraftSearch(window.location.search);
    if (entryGrantId) savePendingGrant(entryGrantId);
    if (entryGrantId || loadPendingGrant()) {
      setShowAuth(true);
    }
    supabase.auth.getSession().then(({ data: { session: current } }) => {
      setSession(current);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, current) => {
      setSession(current);
      if (current) {
        setShowAuth(false);
        setAuthError("");
      }
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  // A server render has no window, so the link /?try=1 (the quiz result
  // and Find grants) must also open the directory after hydration.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (new URLSearchParams(window.location.search).get("try") === "1") setShowPreview(true);
  }, []);

  useEffect(() => {
    if (session) document.title = "AutoGrant AI — Proposal Workspace";
  }, [session]);

  // Quiz answers are browser storage, so they follow the account, not the tab.
  useEffect(() => {
    scopeQuizStorage(session?.user.id ?? null);
  }, [session]);

  if (session === undefined) {
    // Server render and first client render are the marketing page so signed-out
    // visitors get real HTML; the session check then swaps in the workspace for
    // users who are signed in.
    return (
      <>
        <LandingPage onExplore={() => setShowPreview(true)} />
        {showPreview && (
          <PublicGrantsPreview
            onClose={() => setShowPreview(false)}
            onSignIn={() => {
              setShowPreview(false);
              setAuthError("");
              setShowAuth(true);
            }}
          />
        )}
      </>
    );
  }

  if (session) return <IndexComponent />;

  return (
    <>
      <LandingPage onExplore={() => setShowPreview(true)} />
      {showPreview && (
        <PublicGrantsPreview
          onClose={() => setShowPreview(false)}
          onSignIn={() => {
            setShowPreview(false);
            setAuthError("");
            setShowAuth(true);
          }}
        />
      )}
      {showAuth && (
        <AuthModal
          initialError={authError}
          nextPath={currentReturnPath()}
          onClose={() => {
            setShowAuth(false);
            setAuthError("");
          }}
        />
      )}
    </>
  );
}

function IndexComponent() {
  const [userSession, setUserSession] = useState<Session | null>(null);
  const [showAuth, setShowAuth] = useState(false);
  const [showRecovery, setShowRecovery] = useState(false);
  const [selectedSector, setSelectedSector] = useState<string>("BC");
  const [entityType, setEntityType] = useState<StageOption>("Established Operating Business");
  const [businessStage, setBusinessStage] = useState<BusinessStage>(() => {
    if (typeof window === "undefined") return "established";
    const stored = window.localStorage.getItem("autogrant.businessStage");
    return stored === "pre_launch" || stored === "early_business" ? stored : "established";
  });
  const [intake, setIntake] = useState<Intake | null>(null);
  /** The saved profile has been read. Until then the intake form must not save. */
  const [profileLoaded, setProfileLoaded] = useState(false);
  /** The name of a pending Start Draft grant, shown while the profile is incomplete. */
  const [pendingGrantTitle, setPendingGrantTitle] = useState("");
  const [showQuestionnaire, setShowQuestionnaire] = useState(false);
  // A first-run wizard must not be a trap. "Finish later" closes it, and this
  // flag stops a background profile reload from reopening it in the same visit.
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);
  const [businessStory, setBusinessStory] = useState("");
  const [businessAnswers, setBusinessAnswers] = useState<BusinessAnswer[]>([]);
  // Identity facts a Vault document wrote to the profile. Drafts, the grant
  // feed and the eligibility screen must see them without a page reload.
  const [profileEin, setProfileEin] = useState("");
  const [profileUei, setProfileUei] = useState("");
  const [eligibilityFacts, setEligibilityFacts] =
    useState<EligibilityFacts>(EMPTY_ELIGIBILITY_FACTS);
  const [eligibilityFactsSupported, setEligibilityFactsSupported] = useState(false);
  const verdictProfile = useMemo(
    () => ({
      ...(intake ?? {}),
      ...(eligibilityFacts.employeeCount != null
        ? { employee_count: eligibilityFacts.employeeCount }
        : {}),
      ...(eligibilityFacts.monthsInBusiness != null
        ? { months_in_business: eligibilityFacts.monthsInBusiness }
        : {}),
      ...(eligibilityFacts.annualRevenue != null
        ? { annual_revenue: eligibilityFacts.annualRevenue }
        : {}),
      ...(eligibilityFacts.incomeBand != null ? { income_band: eligibilityFacts.incomeBand } : {}),
      ...(profileEin ? { ein: profileEin } : {}),
      ...(profileUei ? { uei: profileUei } : {}),
    }),
    [intake, eligibilityFacts, profileEin, profileUei],
  );
  const [drafting, setDrafting] = useState(false);
  const [voiceProfile, setVoiceProfile] = useState("");
  const [viewing, setViewing] = useState<VaultDocument | null>(null);
  const [selectedGrant, setSelectedGrant] = useState<Grant | null>(null);
  // The selected grant can stay loaded after the editor closes so the path and
  // the Studio page can resume it without making the applicant choose again.
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioInitialView, setStudioInitialView] = useState<ProposalStudioView | undefined>();
  // The feed's first-ranked directory match, so the studio's empty state can start it.
  const [topMatch, setTopMatch] = useState<UnifiedGrant | null>(null);
  // The grant or application a header notification points at.
  const [noticeTarget, setNoticeTarget] = useState<NoticeTarget | null>(null);
  // One restore per account: the saved grant loads once and does not fight a
  // later choice made during this visit.
  const restoredGrantFor = useRef<string | null>(null);
  const vaultFactsSyncedFor = useRef<string | null>(null);
  const grantUserId = userSession?.user.id;

  useEffect(() => {
    if (!grantUserId || restoredGrantFor.current === grantUserId) return;
    restoredGrantFor.current = grantUserId;
    setStudioOpen(false);
    setStudioInitialView(undefined);
    const restored = loadSelectedGrant<Grant>(grantUserId);
    if (restored) setSelectedGrant(restored);
    else setSelectedGrant(null);
  }, [grantUserId]);

  useEffect(() => {
    if (grantUserId) return;
    setSelectedGrant(null);
    setStudioOpen(false);
    setStudioInitialView(undefined);
  }, [grantUserId]);

  // "Start Draft with AutoGrant" on a quiz card arrives as ?grant=<id>&draft=1,
  // or as a pending grant saved before sign-in. The program loads from the
  // checked directory once the profile is known. The same profile and
  // eligibility checks as the normal button apply here too. Keep the pending
  // grant and the query until the grant opens or is refused.
  const deepDraftGrant = useRef<string | null>(null);
  useEffect(() => {
    if (!grantUserId || !profileLoaded || typeof window === "undefined") return;
    const fromUrl = grantIdFromStartDraftSearch(window.location.search);
    if (fromUrl) savePendingGrant(fromUrl);
    const pending = fromUrl ? { grantId: fromUrl } : loadPendingGrant();
    const grantId = pending?.grantId ?? null;
    if (!grantId) {
      deepDraftGrant.current = null;
      return;
    }
    const stage = startDraftStage({
      hasGrant: true,
      onboardingOpen: showQuestionnaire && !onboardingDismissed,
      missingProfileFields: missingProfileFields(intake).length,
      eligibilityBlocked: false,
    });
    // A new account finishes onboarding first. The effect runs again when the
    // wizard closes or saves, then opens the grant or sends the Applicant to
    // the Profile page with the pending grant still intact.
    if (stage === "onboarding") return;
    const program = directoryPrograms.find((row) => row.id === grantId);
    if (!program) {
      if (deepDraftGrant.current === grantId) return;
      deepDraftGrant.current = grantId;
      clearPendingGrant();
      clearStartDraftFromUrl();
      setPendingGrantTitle("");
      setCockpitView("Grants");
      setStatusMessage("That grant is no longer in the directory.");
      return;
    }
    const grant = grantFromPool(program, intake?.sector_code ?? "");
    setPendingGrantTitle(grant.title);
    if (stage === "profile") {
      // Do not clear the query or the stored grant. Saving the profile runs
      // this effect again and opens the same grant.
      setCockpitView("Profile");
      setStatusMessage(
        `Finish your profile to open ${grant.title}. Still needed: ${missingProfileFields(intake).join(", ")}.`,
      );
      return;
    }
    if (deepDraftGrant.current === grantId) return;
    deepDraftGrant.current = grantId;
    const verdict = draftVerdict(
      grant,
      verdictProfile,
      userSession?.user.user_metadata?.["grant_eligibility"],
      intake?.industry ?? "",
    );
    if (verdict.status === "blocked") {
      clearPendingGrant();
      clearStartDraftFromUrl();
      setPendingGrantTitle("");
      setCockpitView("Grants");
      setStatusMessage(`${grant.title}: ${verdict.reason}`);
      trackEvent("draft_blocked", {
        properties: {
          grantName: grant.title,
          grantId: grant.id,
          reason: verdict.reason,
          reason_code: verdict.code ?? "other",
        },
      });
      return;
    }
    clearPendingGrant();
    clearStartDraftFromUrl();
    setPendingGrantTitle("");
    setSelectedGrant(grant);
    setStudioInitialView("documents");
    setStudioOpen(true);
  }, [
    grantUserId,
    profileLoaded,
    intake,
    verdictProfile,
    userSession,
    showQuestionnaire,
    onboardingDismissed,
  ]);

  useEffect(() => {
    if (!grantUserId) return;
    saveSelectedGrant(grantUserId, selectedGrant);
  }, [grantUserId, selectedGrant]);
  const [uploadCategory, setUploadCategory] = useState<VaultCategoryTag>("legal_tax");
  const [uploadSlotKey, setUploadSlotKey] = useState("");
  const persistIntake = useServerFn(saveIntake);
  const syncVaultProfileFacts = useServerFn(syncVaultFacts);
  const loadSavedGrantRead = useServerFn(loadGrantRequirements);
  const loadSavedNoticeText = useServerFn(loadGrantNoticeText);
  const calibrateProfileVoice = useServerFn(calibrateVoice);
  const persistApplicationStatus = useServerFn(updateApplicationStatus);
  const persistApplicationNarrative = useServerFn(saveApplicationNarrative);
  const [copilotQuestion, setCopilotQuestion] = useState<
    { id: number; text: string } | undefined
  >();
  const [incomingBudgetLine, setIncomingBudgetLine] = useState<IncomingBudgetEquipment | null>(
    null,
  );
  const activeProject = intake?.project_name || "No project specified";
  const [fundingGoal, setFundingGoal] = useState<number>(0);
  const [editingGoal, setEditingGoal] = useState(false);
  const [goalDraft, setGoalDraft] = useState("");

  const [bankAccount, setBankAccount] = useState<LinkedBusinessBankAccount>(DEFAULT_BANK_ACCOUNT);
  const [bankDeposits, setBankDeposits] = useState<BankDepositRecord[]>([]);
  const [syncingBank, setSyncingBank] = useState(false);

  const saveGoal = async () => {
    if (!editingGoal) return;
    setEditingGoal(false);
    const n = Number(goalDraft) || 0;
    if (!n || n === fundingGoal || !userSession) return;
    const prev = fundingGoal;
    setFundingGoal(n);
    const { error } = await supabase
      .from("profiles")
      .update({ funding_goal: String(n), updated_at: new Date().toISOString() })
      .eq("id", userSession.user.id);
    if (error) {
      setFundingGoal(prev);
      setStatusMessage("Could not save funding goal.");
      return;
    }
    setIntake((cur) => (cur ? { ...cur, funding_goal: String(n) } : cur));
    setStatusMessage("Funding goal saved.");
  };
  const [vaultDocs, setVaultDocs] = useState<VaultDocument[]>([]);
  const [vaultSearch, setVaultSearch] = useState("");
  const [vaultCategoryFilter, setVaultCategoryFilter] = useState("all");
  const [vaultTypeFilter, setVaultTypeFilter] = useState("all");
  const [vaultOriginFilter, setVaultOriginFilter] = useState("all");
  const [pendingIntake, setPendingIntake] = useState<PendingVaultIntake | null>(null);
  const [proposals, setProposals] = useState<ProposalDraft[]>([]);
  const latestProposal = useMemo(
    () => [...proposals].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null,
    [proposals],
  );
  // Opening days for the founder's state, so the tracker calendar can show
  // them. Upcoming opening days stay off the feed and the notification list.
  const deadlineState = useMemo(
    () => parseLocation(intake?.location).stateCode,
    [intake?.location],
  );
  const openingPrograms = useOpeningPrograms(
    Boolean(userSession),
    intake?.industry ?? "",
    intake?.location ?? "",
    deadlineState ?? "",
  );
  // Reopen a saved draft in the studio, with its tracker row and text loaded.
  const openSavedProposal = (proposal: ProposalDraft, view: ProposalStudioView = "documents") => {
    const grant = grantFromSavedProposal(
      proposal,
      openingPrograms,
      intake?.sector_code || selectedSector || "BC",
    );
    setSelectedGrant(grant);
    setStudioInitialView(view);
    setStudioOpen(true);
  };
  const openingItems = useMemo(
    () => programOpenings(openingPrograms, { state: deadlineState }),
    [deadlineState, openingPrograms],
  );
  const deadlineOverview = useDeadlineOverview(proposals, userSession?.user?.id, openingItems);
  const notices = useMemo(
    () =>
      needToKnow({
        proposals,
        items: deadlineOverview.items,
        saved: deadlineOverview.saved,
        now: deadlineOverview.today,
      }),
    [proposals, deadlineOverview.items, deadlineOverview.saved, deadlineOverview.today],
  );
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [cockpitView, setCockpitView] = useState<WorkspaceView>(DEFAULT_WORKSPACE_VIEW);
  /** Open the grant or application behind a notification line. */
  const openNotice = (notice: NeedNotice) => {
    if (notice.kind === "application") {
      setNoticeTarget({ kind: "application", notice });
      return;
    }
    const saved = notice.grantId
      ? deadlineOverview.saved.find((row) => row.id === notice.grantId)
      : undefined;
    if (saved) {
      setNoticeTarget({
        kind: "grant",
        notice,
        grant: grantFromSaved(saved, intake?.sector_code ?? "BC"),
      });
      return;
    }
    const program = notice.grantId
      ? directoryPrograms.find((row) => row.id === notice.grantId)
      : undefined;
    if (program) {
      setNoticeTarget({
        kind: "grant",
        notice,
        grant: grantFromPool(program, intake?.sector_code ?? "BC"),
      });
      return;
    }
    setNoticeTarget({
      kind: "grant",
      notice,
      grant: {
        id: notice.grantId ?? notice.id,
        title: notice.title,
        funder: "",
        amount: "Not listed",
        fit: "",
        tier: "[Opportunity]",
        categoryCode: intake?.sector_code ?? "BC",
        eligibilityReason:
          "Confirm who can apply and the current funding round on the funder's official page.",
        deadline: notice.date ?? "Check current cycle",
        ...(notice.date ? { closeDate: notice.date } : {}),
        ...(notice.url ? { officialUrl: notice.url } : {}),
      },
    });
  };
  // The owner link is decided on the server from the verified session, so the
  // address is never listed in the browser bundle and no other account sees it.
  const [ownerOnly, setOwnerOnly] = useState(false);
  const checkOwnerAccess = useServerFn(ownerAccess);
  useEffect(() => {
    if (!userSession) {
      setOwnerOnly(false);
      return;
    }
    let active = true;
    checkOwnerAccess({ data: {} })
      .then((result) => {
        if (active) setOwnerOnly(result?.owner === true);
      })
      .catch(() => {
        if (active) setOwnerOnly(false);
      });
    return () => {
      active = false;
    };
  }, [checkOwnerAccess, userSession]);
  function changeWorkspaceView(value: unknown) {
    const entry = WORKSPACE_VIEWS.find((item) => item.key === value);
    if (!entry) throw new Error("Unknown workspace page.");
    setStatusMessage("");
    setCockpitView(entry.key);
  }
  const openQuestionnaire = () => {
    const userId = userSession?.user?.id;
    if (userId) {
      window.localStorage.removeItem(`autogrant.onboardingDismissed:${userId}`);
    }
    setOnboardingDismissed(false);
    setShowQuestionnaire(true);
  };
  const openPathStep = (step: ApplicationStepKey) => {
    if (step === "profile") {
      if (!userSession) {
        setStatusMessage("Sign in to save your business profile. It takes about five minutes.");
        setShowAuth(true);
        return;
      }
      changeWorkspaceView("Profile");
      openQuestionnaire();
      return;
    }
    if (step === "grant") {
      changeWorkspaceView("Grants");
      return;
    }
    if (step === "track") {
      changeWorkspaceView("Tracker");
      return;
    }
    changeWorkspaceView("Studio");
    if (!selectedGrant) {
      if (latestProposal) {
        openSavedProposal(
          latestProposal,
          step === "build" ? "requirements" : step === "summary" ? "summary" : "audit",
        );
      } else {
        setStatusMessage("Choose a grant first, then open this step in the proposal studio.");
      }
      return;
    }
    setStudioInitialView(
      step === "build" ? "requirements" : step === "summary" ? "summary" : "audit",
    );
    setStudioOpen(true);
  };
  const [settingsName, setSettingsName] = useState("");
  const [settingsEmail, setSettingsEmail] = useState("");
  const [settingsPhone, setSettingsPhone] = useState("");
  const [settingsProjectName, setSettingsProjectName] = useState("");
  const [settingsStreet, setSettingsStreet] = useState("");
  const [settingsCity, setSettingsCity] = useState("");
  // Parsed from the saved address, not displayed: the county must survive edits
  // to the visible city/state/street/ZIP fields.
  const [settingsCounty, setSettingsCounty] = useState("");
  const [settingsStateCode, setSettingsStateCode] = useState("");
  const [settingsPostalCode, setSettingsPostalCode] = useState("");
  const [settingsFundingGoal, setSettingsFundingGoal] = useState("");
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [supportEmail, setSupportEmail] = useState("");
  const [supportEmailDraft, setSupportEmailDraft] = useState("");
  const [supportSaving, setSupportSaving] = useState(false);
  const [supportStatus, setSupportStatus] = useState<{
    kind: "error" | "ok";
    text: string;
  } | null>(null);
  const [supportReady, setSupportReady] = useState<boolean | null>(null);
  const [supportUnavailableReason, setSupportUnavailableReason] = useState("");
  const [supportStatusRequest, setSupportStatusRequest] = useState<SupportStatusRequest | null>(
    null,
  );
  const [supportLastAccessAt, setSupportLastAccessAt] = useState("");
  const [supportLastAccessBy, setSupportLastAccessBy] = useState("");
  const [settlingSupportRequest, setSettlingSupportRequest] = useState(false);
  const [showSupportConsole, setShowSupportConsole] = useState(false);
  const [starkOpen, setStarkOpen] = useState(false);
  const checkSupportReadiness = useServerFn(supportAccessReadiness);
  const deleteVaultFileFn = useServerFn(deleteVaultFile);
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordStatus, setPasswordStatus] = useState<{
    kind: "error" | "ok";
    text: string;
  } | null>(null);
  const [autopilot, setAutopilot] = useState(false);
  const [showAutopilotGate, setShowAutopilotGate] = useState(false);
  const [gateProjectName, setGateProjectName] = useState("");
  const [savingGateProject, setSavingGateProject] = useState(false);
  const [deletingVaultId, setDeletingVaultId] = useState<string | null>(null);
  const [pendingVaultDelete, setPendingVaultDelete] = useState<VaultDocument | null>(null);
  const intakePlace = useMemo(() => parseLocation(intake?.location), [intake?.location]);
  const profileMissingFields = intake
    ? missingProfileFields(intake)
    : ["Sign in and complete your profile"];
  const coreVaultSlots = useMemo(
    () => coreDocSlots(intake?.entity_type ?? "", intake?.lifecycle_stage ?? ""),
    [intake?.entity_type, intake?.lifecycle_stage],
  );
  const vaultSlotOptions = useMemo(() => {
    const industrySlots = getIndustryDocumentRequirements(
      intake?.industry ?? "",
      intake?.entity_type ?? "",
    ).map((requirement) => ({ key: requirement.key, name: requirement.name, required: true }));
    return [
      ...new Map(
        [...coreVaultSlots, ...CUSTOM_DOC_SLOTS, ...industrySlots]
          .filter((slot) => SAM_REGISTRATION_UI_VISIBLE || slot.key !== "sam_registration_record")
          .map((slot) => [slot.key, slot]),
      ).values(),
    ];
  }, [coreVaultSlots, intake?.entity_type, intake?.industry]);
  const uploadDerivedCategory = uploadSlotKey ? vaultCategoryForSlotKey(uploadSlotKey) : null;
  const vaultTypeFilterOptions = useMemo(() => {
    const byKey = new Map<string, string>();
    for (const doc of vaultDocs) {
      const key = doc.slotKey ?? "";
      if (key && !byKey.has(key)) byKey.set(key, vaultFileTypeLabel(key));
    }
    return [...byKey.entries()]
      .map(([key, label]) => ({ key, label }))
      .sort((left, right) => left.label.localeCompare(right.label));
  }, [vaultDocs]);
  const vaultFilteredDocs = useMemo(() => {
    const search = vaultSearch.trim().toLowerCase();
    const words = search ? search.split(/\s+/u) : [];
    return vaultDocs.filter((doc) => {
      const slotKey = doc.slotKey ?? "";
      const origin = vaultDocumentOrigin(slotKey);
      const category = resolveVaultCategory(slotKey, doc.categoryTag);
      if (vaultOriginFilter !== "all" && origin !== vaultOriginFilter) return false;
      if (vaultCategoryFilter !== "all" && (category ?? "none") !== vaultCategoryFilter)
        return false;
      if (vaultTypeFilter !== "all" && slotKey !== vaultTypeFilter) return false;
      if (!words.length) return true;
      const linked = linkedApplicationTitles(doc.grantId, proposals).join(" ");
      const text = [
        doc.name,
        vaultFileTypeLabel(slotKey),
        vaultCategoryLabel(category),
        vaultOriginLabel(origin),
        linked,
      ]
        .join(" ")
        .toLowerCase();
      return words.every((word) => text.includes(word));
    });
  }, [vaultDocs, vaultSearch, vaultCategoryFilter, vaultTypeFilter, vaultOriginFilter, proposals]);
  const vaultReuse = vaultReuseSummary(
    vaultDocs.map((doc) => ({ slot_key: doc.slotKey ?? "" })),
    coreVaultSlots,
  );
  const coreVaultReadyCount = vaultReuse.readyRequired;
  const intakeComplete = profileMissingFields.length === 0;
  const autopilotGate = evaluateAutopilotGate({
    projectName: intake?.project_name ?? "",
    evidence: vaultDocs.map((doc) => ({ slotKey: doc.slotKey ?? "" })),
  });

  const persistBankState = useCallback(
    async (nextAccount: LinkedBusinessBankAccount, nextDeposits: BankDepositRecord[]) => {
      if (typeof window !== "undefined") {
        window.localStorage.setItem("autogrant.bankAccount", JSON.stringify(nextAccount));
        window.localStorage.setItem("autogrant.bankDeposits", JSON.stringify(nextDeposits));
      }
      if (userSession) {
        await supabase.auth
          .updateUser({
            data: {
              business_bank_account: nextAccount,
              business_bank_deposits: nextDeposits,
            },
          })
          .catch(() => undefined);
      }
    },
    [userSession],
  );

  const linkBusinessBankAccount = useCallback(
    async (details: Omit<LinkedBusinessBankAccount, "connected" | "lastSyncedAt">) => {
      const updated: LinkedBusinessBankAccount = {
        ...details,
        connected: Boolean(details.institutionName.trim() && details.mask.trim()),
        lastSyncedAt: new Date().toISOString(),
      };
      setBankAccount(updated);
      await persistBankState(updated, bankDeposits);
      setStatusMessage(
        updated.connected
          ? `Saved bank details for ${updated.institutionName} (${updated.accountType} ••••${updated.mask}). You entered these by hand. No bank connection was made.`
          : "Saved bank details. No bank connection was made.",
      );
    },
    [bankDeposits, persistBankState],
  );

  const recordBankDeposit = useCallback(
    async (input: AwardDepositInput & { matchedApplicationId?: string }) => {
      if (!Number.isFinite(input.amount) || input.amount <= 0) return;
      const newRecord: BankDepositRecord = {
        id: crypto.randomUUID(),
        amount: input.amount,
        sourceLabel: input.sourceLabel.trim() || "Grant Deposit",
        postedAt: new Date().toISOString(),
        evidenceResult: input.evidenceResult,
        ...(input.evidenceText ? { evidenceExcerpt: input.evidenceText.slice(0, 500) } : {}),
        ...(input.receipt ? { receipt: input.receipt } : {}),
        ...(input.matchedApplicationId ? { matchedApplicationId: input.matchedApplicationId } : {}),
      };
      const updatedDeposits = [newRecord, ...bankDeposits];
      // Recording a deposit says nothing about when the bank details were
      // saved, so leave lastSyncedAt alone; the panel renders it as "saved <time>".
      setBankDeposits(updatedDeposits);
      await persistBankState(bankAccount, updatedDeposits);
      setStatusMessage(
        `Recorded the $${input.amount.toLocaleString()} deposit (${newRecord.sourceLabel}). Your recorded awards are up to date.`,
      );
    },
    [bankAccount, bankDeposits, persistBankState],
  );

  const bankContextSummary = useMemo(() => {
    const parts: string[] = [];
    if (bankAccount.institutionName || bankAccount.mask) {
      parts.push(
        `Bank: ${bankAccount.institutionName || "Unspecified"} (${bankAccount.accountType}, ending in ${bankAccount.mask || "N/A"}, routing last 4: ${bankAccount.routingLast4 || "N/A"}, details: ${bankAccount.connected ? "saved manually, no live bank connection" : "not saved"})`,
      );
    }
    if (bankDeposits.length > 0) {
      parts.push(
        `Recorded deposits: ${bankDeposits
          .map(
            (d) =>
              `$${d.amount.toLocaleString()} from "${d.sourceLabel}" (${new Date(d.postedAt).toLocaleDateString()})`,
          )
          .join("; ")}`,
      );
    }
    return parts.join(" | ");
  }, [bankAccount, bankDeposits]);

  const askCopilotAboutBudgetLine = (context = "budget line item", details?: BudgetLineDetails) => {
    const fields = details
      ? Object.entries(details)
          .filter(([, value]) => value.trim().length > 0)
          .map(([key, value]) => `${key}: ${value.trim()}`)
          .join("; ")
      : "";
    const detailText = fields ? ` Current line fields: ${fields}.` : "";
    setCopilotQuestion((current) => ({
      id: (current?.id ?? 0) + 1,
      text: `Help me with ${context} on my Budget page.${detailText} Ask me for missing details one at a time. If I do not know the price, look up real store prices and show me a few priced options. Do not guess any amount, freight, tax, purpose, or milestone.`,
    }));
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUserSession(session);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      setUserSession(session);
      // A recovery link signs the user in with a session that exists only to
      // replace the password, so ask for the new one instead of dropping them
      // into the workspace with a password they still don't know.
      if (event === "PASSWORD_RECOVERY") {
        setShowRecovery(true);
        setShowAuth(true);
        return;
      }
      // Only a completed sign-in closes the modal. Token refreshes and profile
      // updates also carry a session, and closing on those would tear down an
      // in-progress recovery form.
      if (event === "SIGNED_IN" && session) setShowAuth(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  const reloadWorkspace = useCallback(
    async function reloadWorkspace() {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) {
        setStatusMessage(`Could not check your sign-in while reloading: ${authError.message}`);
        return;
      }
      try {
        await repairWorkspaceDuplicates();
      } catch {
        // Workspace loading continues even if cleanup is unavailable.
      }
      const [profileResult, documentsResult, applicationsResult] = await Promise.all([
        supabase.from("profiles").select("*").maybeSingle(),
        supabase.from("vault_documents").select("*").order("created_at", { ascending: false }),
        supabase.from("applications").select("*").order("created_at", { ascending: false }),
      ]);
      const loadErrors = [
        profileResult.error,
        documentsResult.error,
        applicationsResult.error,
      ].filter(Boolean);
      if (loadErrors.length) {
        setStatusMessage(
          `Could not load all of your workspace: ${loadErrors.map((error) => error?.message).join("; ")}`,
        );
        return;
      }
      const profile = profileResult.data;
      const documents = documentsResult.data;
      const applications = applicationsResult.data;

      const metaBank = authData.user?.user_metadata?.["business_bank_account"] as
        LinkedBusinessBankAccount | undefined;
      const metaDeposits = authData.user?.user_metadata?.["business_bank_deposits"] as
        BankDepositRecord[] | undefined;
      if (metaBank) {
        setBankAccount({ ...DEFAULT_BANK_ACCOUNT, ...metaBank });
      } else if (typeof window !== "undefined") {
        const rawBank = window.localStorage.getItem("autogrant.bankAccount");
        if (rawBank) {
          try {
            setBankAccount({ ...DEFAULT_BANK_ACCOUNT, ...JSON.parse(rawBank) });
          } catch {
            setBankAccount(DEFAULT_BANK_ACCOUNT);
          }
        }
      }
      if (Array.isArray(metaDeposits)) {
        setBankDeposits(metaDeposits);
      } else if (typeof window !== "undefined") {
        const rawDeposits = window.localStorage.getItem("autogrant.bankDeposits");
        if (rawDeposits) {
          try {
            const parsed = JSON.parse(rawDeposits);
            if (Array.isArray(parsed)) setBankDeposits(parsed);
          } catch {
            setBankDeposits([]);
          }
        }
      }

      if (profile) {
        // A row the signup trigger created still carries the column defaults. On a
        // first login those are placeholders, not answers, so they are cleared
        // before they can appear as the applicant's legal entity or funding goal.
        // "Finish later" writes a browser draft. Fill blank profile fields from it
        // so the wizard answers are not lost, and never overwrite a saved answer.
        const loadedProfile = mergeOnboardingDraft(
          stripUnsavedProfileDefaults(profile),
          authData.user?.id,
        );
        // Older builds could save a stage-selector label in entity_type. Never
        // feed that back into the legal-entity field; show the honest unset
        // value so the next intake save repairs the record.
        const legalEntityType = normalizeLegalEntityType(loadedProfile.entity_type);
        setIntake({
          project_name: loadedProfile.project_name,
          industry: loadedProfile.industry,
          lifecycle_stage: loadedProfile.lifecycle_stage,
          sector_code: loadedProfile.sector_code,
          entity_type: legalEntityType,
          funding_goal: loadedProfile.funding_goal,
          demographics: loadedProfile.demographics,
          location: loadedProfile.location,
          funding_purpose: loadedProfile.funding_purpose,
          voice_sample: loadedProfile.voice_sample ?? "",
        });
        setBusinessStory(loadedProfile.voice_sample ?? "");
        setBusinessAnswers(
          businessAnswersFromMetadata(authData.user?.user_metadata?.["business_answers"]),
        );
        setShowQuestionnaire(loadedProfile.onboarded !== true);
        setSelectedSector(loadedProfile.sector_code);
        const persistedStage =
          authData.user?.user_metadata?.["business_stage"] ??
          window.localStorage.getItem("autogrant.businessStage");
        const persistedBusinessStage =
          persistedStage === "pre_launch" ||
          persistedStage === "early_business" ||
          persistedStage === "established"
            ? persistedStage
            : null;
        // A legal entity is not a lifecycle. Only a legacy exact stage label in
        // entity_type is used as a last-resort stage signal, never a legal
        // entity such as "Sole Proprietor / Creator".
        const legacyEntityStage = isStageOptionValue(loadedProfile.entity_type)
          ? businessStageFromLifecycle(loadedProfile.entity_type)
          : null;
        const resolvedStage =
          businessStageFromLifecycle(loadedProfile.lifecycle_stage) ??
          persistedBusinessStage ??
          legacyEntityStage ??
          "established";
        setBusinessStage(resolvedStage);
        setEntityType(stageOptionForStage(resolvedStage));
        window.localStorage.setItem("autogrant.businessStage", resolvedStage);
        setFundingGoal(
          Number(String(loadedProfile.funding_goal ?? "").replace(/[^0-9.]/g, "")) || 0,
        );
        setAutopilot(!!loadedProfile.autopilot);
        setVoiceProfile(loadedProfile.voice_profile ?? "");
        setSettingsEmail(loadedProfile.email ?? "");
        setSettingsProjectName(loadedProfile.project_name ?? "");
        {
          const parsed = parseLocation(loadedProfile.location ?? "");
          setSettingsStreet(parsed.street);
          setSettingsCity(parsed.city);
          setSettingsCounty(parsed.county);
          setSettingsStateCode(parsed.stateCode);
          setSettingsPostalCode(parsed.postalCode);
        }
        setSettingsFundingGoal(String(loadedProfile.funding_goal ?? ""));
        setEligibilityFacts(eligibilityFactsFromProfile(profile));
        setEligibilityFactsSupported(profileSupportsEligibilityFacts(profile));
        const profileRow = profile as { ein?: unknown; uei?: unknown };
        setProfileEin(typeof profileRow.ein === "string" ? profileRow.ein.trim() : "");
        setProfileUei(typeof profileRow.uei === "string" ? profileRow.uei.trim() : "");
      } else {
        setShowQuestionnaire(true);
        setProfileEin("");
        setProfileUei("");
        setSettingsProjectName("");
        setSettingsStreet("");
        setSettingsCity("");
        setSettingsCounty("");
        setSettingsStateCode("");
        setSettingsPostalCode("");
        setSettingsFundingGoal("");
        setIntake({
          project_name: "",
          industry: "",
          lifecycle_stage: "",
          // Empty, not the schema default: a brand-new row must not look answered.
          sector_code: "",
          entity_type: "Not registered yet",
          funding_goal: "",
          demographics: [],
          location: "",
          funding_purpose: "",
          voice_sample: "",
        });
        setBusinessStory("");
        setBusinessAnswers([]);
        setEligibilityFacts(EMPTY_ELIGIBILITY_FACTS);
        setEligibilityFactsSupported(false);
      }
      setSettingsName(authData.user?.user_metadata?.["name"] ?? "");
      setSettingsPhone(authData.user?.user_metadata?.["phone"] ?? "");
      setNotificationsEnabled(authData.user?.user_metadata?.["notification_opt_in"] === true);
      const savedSupportEmail = authData.user?.user_metadata?.[SUPPORT_EMAIL_METADATA_KEY];
      const normalizedSupportEmail =
        typeof savedSupportEmail === "string" ? normalizeSupportEmail(savedSupportEmail) : "";
      setSupportEmail(normalizedSupportEmail);
      setSupportEmailDraft(normalizedSupportEmail);
      setSupportStatusRequest(
        parseSupportStatusRequest(
          authData.user?.user_metadata?.[SUPPORT_STATUS_REQUEST_METADATA_KEY],
        ),
      );
      const lastAccess = authData.user?.user_metadata?.[SUPPORT_LAST_ACCESS_METADATA_KEY];
      setSupportLastAccessAt(typeof lastAccess === "string" ? lastAccess : "");
      const lastAccessBy = authData.user?.user_metadata?.["support_last_access_by"];
      setSupportLastAccessBy(typeof lastAccessBy === "string" ? lastAccessBy : "");
      setVaultDocs(
        (documents ?? []).map((d) => {
          const categoryTag = resolveVaultCategory(d.slot_key, d.category_tag);
          return {
            id: d.id,
            name: d.file_name,
            size: d.size_bytes,
            type: d.mime_type,
            uploadedAt: d.created_at,
            storagePath: d.storage_path,
            slotKey: resolveVaultSlotKey(d.slot_key, d.file_name),
            ...(categoryTag ? { categoryTag } : {}),
            ...(d.grant_id ? { grantId: d.grant_id } : {}),
          };
        }),
      );
      // Deadlines and task lists follow the account: copy the saved plan into the
      // browser cache before the tracker reads it, and upload any older plan that
      // only ever existed in this browser.
      hydrateApplicationPlans(applications ?? []);
      setProposals((applications ?? []).map(applicationToProposal));
      setProfileLoaded(true);

      // Older Vault uploads may predate a parser fix. Read them once per account
      // in this browser and fill empty profile columns from real document text.
      const loadedUserId = authData.user?.id;
      if (loadedUserId && (documents?.length ?? 0) > 0) {
        const syncKey = `autogrant.vaultFactsSync.v1:${loadedUserId}`;
        let alreadySynced = false;
        try {
          alreadySynced = window.localStorage.getItem(syncKey) === "1";
        } catch {
          alreadySynced = false;
        }
        if (!alreadySynced && vaultFactsSyncedFor.current !== loadedUserId) {
          vaultFactsSyncedFor.current = loadedUserId;
          void syncVaultProfileFacts()
            .then((result) => {
              try {
                window.localStorage.setItem(syncKey, "1");
              } catch {
                // A blocked browser store only means the scan checks again later.
              }
              if (result.applied.length > 0) void reloadWorkspace();
            })
            .catch(() => {
              vaultFactsSyncedFor.current = null;
            });
        }
      }
    },
    [syncVaultProfileFacts],
  );

  const syncBankDeposits = useCallback(async () => {
    setSyncingBank(true);
    try {
      // Refreshing only re-reads what is already saved: it must not restamp
      // lastSyncedAt (the panel renders it as "saved <time>") and must not
      // persist the pre-reload values back over what reloadWorkspace just read.
      await reloadWorkspace();
      setStatusMessage("Workspace refreshed from your saved data. No bank connection is active.");
    } finally {
      setSyncingBank(false);
    }
  }, [reloadWorkspace]);

  const activeUserId = userSession?.user?.id;
  useEffect(() => {
    setIntake(null);
    // A dismissed wizard stays dismissed for this account, or every page load
    // would reopen a full-screen overlay the applicant already closed.
    setOnboardingDismissed(
      activeUserId
        ? window.localStorage.getItem(`autogrant.onboardingDismissed:${activeUserId}`) === "1"
        : false,
    );
    setVaultDocs([]);
    setProposals([]);
    if (activeUserId) void reloadWorkspace();
  }, [activeUserId, reloadWorkspace]);

  useEffect(() => {
    if (!activeUserId) {
      setSupportReady(null);
      setSupportUnavailableReason("");
      return;
    }
    let cancelled = false;
    void checkSupportReadiness()
      .then((result) => {
        if (cancelled) return;
        setSupportReady(result.ready);
        setSupportUnavailableReason(result.ready ? "" : (result.reason ?? ""));
      })
      .catch(() => {
        if (cancelled) return;
        setSupportReady(false);
        setSupportUnavailableReason("The support service could not be reached.");
      });
    return () => {
      cancelled = true;
    };
  }, [activeUserId, checkSupportReadiness]);

  const uploadVaultFile = (
    file: File,
    options: {
      categoryTag?: VaultDocument["categoryTag"];
      slotKey?: string;
      grantId?: string;
      source?: DocumentIntakeRequest["source"];
    } = {},
  ): Promise<VaultUploadResult> => {
    const validationError = validateVaultFile(file);
    if (validationError) {
      setStatusMessage(validationError);
      return Promise.resolve({ ok: false, error: validationError });
    }
    const duplicate = duplicateVaultDocument(vaultDocs, file);
    if (duplicate) {
      const message = duplicateVaultMessage(file.name);
      setStatusMessage(message);
      return Promise.resolve({ ok: false, error: message });
    }

    // The Vault's selected type belongs to the Vault form only. Spark,
    // autopilot, and other sources must be classified from the file itself so a
    // previously selected type cannot force an unrelated attachment into a slot.
    const vaultSource = (options.source ?? "vault") === "vault";
    const requestedSlotKey = options.slotKey ?? (vaultSource ? uploadSlotKey : "");
    const requestedSlot = requestedSlotKey
      ? vaultSlotOptions.find((slot) => slot.key === requestedSlotKey)
      : undefined;
    const derivedCategory = requestedSlotKey ? vaultCategoryForSlotKey(requestedSlotKey) : null;
    const categoryTag =
      options.categoryTag ?? derivedCategory ?? (vaultSource ? uploadCategory : undefined);

    return new Promise<VaultUploadResult>((resolve) => {
      setPendingIntake({
        id: crypto.randomUUID(),
        file,
        source: options.source ?? "vault",
        ...(requestedSlotKey
          ? {
              preferredSlotKey: requestedSlotKey,
              preferredSlotName: requestedSlot?.name ?? requestedSlotKey,
              lockSlot: true,
            }
          : {}),
        ...(categoryTag ? { preferredCategoryTag: categoryTag } : {}),
        ...(options.grantId ? { grantId: options.grantId } : {}),
        resolve,
      });
    });
  };

  const finishVaultIntake = (result: VaultUploadResult) => {
    const request = pendingIntake;
    setPendingIntake(null);
    request?.resolve(result);
    const doc = result.doc;
    if (result.ok && doc) {
      setVaultDocs((prev) => [doc, ...prev.filter((item) => item.id !== doc.id)]);
      setUploadSlotKey("");
      const added = result.appliedFacts ?? [];
      setStatusMessage(
        `Saved ${doc.name} to your Vault${
          result.analysis ? ` as ${result.analysis.documentType}` : ""
        }.${added.length ? ` Added to your profile: ${added.join(", ")}.` : ""}`,
      );
      if (added.length > 0) void reloadWorkspace();
    } else if (result.error) {
      setStatusMessage(result.error);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    // Review one file at a time so each gets its own description, relevance
    // decision and destination confirmation. A cancelled review stops the
    // queue instead of opening the next file unexpectedly.
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    for (const file of files) {
      const result = await uploadVaultFile(file, { source: "vault" });
      if (!result.ok && (result.reason === "cancelled" || result.reason === "save_timeout")) break;
    }
  };

  const writeAutopilotPreference = async (enabled: boolean): Promise<boolean> => {
    // Only turning it off can happen signed out (turning it on asks for sign-in),
    // so this keeps the control in step without pretending anything was saved.
    if (!userSession) {
      setAutopilot(enabled);
      return true;
    }
    const { error } = await supabase
      .from("profiles")
      .update({ autopilot: enabled })
      .eq("id", userSession.user.id);
    if (error) {
      setStatusMessage(`Could not save Autopilot: ${error.message}`);
      return false;
    }
    setAutopilot(enabled);
    return true;
  };

  const autopilotGateRef = useRef<HTMLDivElement | null>(null);
  useDialogFocus(autopilotGateRef, showAutopilotGate, () => setShowAutopilotGate(false));

  const enableAutopilot = async () => {
    // Turning it on saves the preference to the profile the readiness gate reads,
    // so a signed-out visitor is asked to sign in rather than shown a dialog whose
    // every action is disabled.
    if (!userSession) {
      setStatusMessage("Sign in to turn Autopilot on. Your choice is saved to your profile.");
      setShowAuth(true);
      return;
    }
    if (!autopilotGate.allowed) {
      setGateProjectName(intake?.project_name ?? "");
      setShowAutopilotGate(true);
      return;
    }
    if (!(await writeAutopilotPreference(true))) return;
    setStatusMessage(
      "Autopilot is on. You still review each application and submit it in the funder's portal.",
    );
  };

  const disableAutopilot = async () => {
    if (!(await writeAutopilotPreference(false))) return;
    setStatusMessage("Manual mode: each next step stays your choice.");
  };

  const saveGateProjectName = async () => {
    const projectName = gateProjectName.trim();
    if (!projectName || !userSession) {
      setStatusMessage("Enter a Project Name and sign in before saving.");
      return;
    }
    setSavingGateProject(true);
    const { error } = await supabase
      .from("profiles")
      .update({ project_name: projectName, updated_at: new Date().toISOString() })
      .eq("id", userSession.user.id);
    setSavingGateProject(false);
    if (error) {
      setStatusMessage(`Project Name could not be saved: ${error.message}`);
      return;
    }
    setIntake((current) => (current ? { ...current, project_name: projectName } : current));
    setStatusMessage("Project Name saved.");
  };

  const saveSettings = async () => {
    if (!userSession) {
      setShowAuth(true);
      return;
    }
    if (!settingsCity.trim() || !settingsStateCode.trim()) {
      setStatusMessage("Add your city and state. Grant matching and drafts use your location.");
      return;
    }
    if (settingsPostalCode.trim() && !/^\d{5}(?:-\d{4})?$/u.test(settingsPostalCode.trim())) {
      setStatusMessage("Enter a 5-digit ZIP code or a ZIP+4 such as 52801-1234.");
      return;
    }
    setSettingsSaving(true);
    const goal = settingsFundingGoal.replace(/[^0-9.]/g, "");
    const location = composeLocation({
      street: settingsStreet,
      city: settingsCity,
      county: settingsCounty,
      stateCode: settingsStateCode,
      postalCode: settingsPostalCode,
    });
    const { error: profileError } = await supabase
      .from("profiles")
      .update({
        project_name: settingsProjectName.trim(),
        location,
        funding_goal: goal,
        updated_at: new Date().toISOString(),
      })
      .eq("id", userSession.user.id);
    if (profileError) {
      setSettingsSaving(false);
      setStatusMessage(`Business settings could not be saved: ${profileError.message}`);
      return;
    }
    setIntake((current) =>
      current
        ? {
            ...current,
            project_name: settingsProjectName.trim(),
            location,
            funding_goal: goal,
          }
        : current,
    );
    setFundingGoal(Number(goal) || 0);
    const { error: emailError } = await supabase
      .from("profiles")
      .update({ email: settingsEmail.trim() || null, updated_at: new Date().toISOString() })
      .eq("id", userSession.user.id);
    if (emailError) {
      setSettingsSaving(false);
      setStatusMessage(`Notification email could not be saved: ${emailError.message}`);
      return;
    }
    const { data, error: metadataError } = await supabase.auth.updateUser({
      data: {
        name: settingsName.trim(),
        phone: settingsPhone.trim(),
        notification_opt_in: notificationsEnabled,
        business_bank_account: bankAccount,
        business_bank_deposits: bankDeposits,
      },
    });
    setSettingsSaving(false);
    if (metadataError) {
      setStatusMessage(
        `Notification email saved. Name and preferences were not saved: ${metadataError.message}`,
      );
      return;
    }
    if (data.user)
      setUserSession((current) => (current ? { ...current, user: data.user } : current));
    setStatusMessage(
      "Settings saved. We recorded your email choice. AutoGrant does not send email alerts yet.",
    );
  };

  const saveSupportAccess = async (nextEmail: string) => {
    if (!userSession) {
      setSupportStatus({ kind: "error", text: "Sign in to manage support access." });
      return;
    }
    const normalized = normalizeSupportEmail(nextEmail);
    if (normalized && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(normalized)) {
      setSupportStatus({
        kind: "error",
        text: "Enter the support person's full sign-in email address.",
      });
      return;
    }
    setSupportSaving(true);
    setSupportStatus(null);
    try {
      const metadataUpdate: Record<string, unknown> = {
        [SUPPORT_EMAIL_METADATA_KEY]: normalized || null,
      };
      // A pending request belongs to the grant that created it. Revoking or
      // replacing the grant must not leave that request actionable.
      if (!normalized || normalized !== supportEmail) {
        metadataUpdate[SUPPORT_STATUS_REQUEST_METADATA_KEY] = null;
      }
      const { data, error } = await supabase.auth.updateUser({ data: metadataUpdate });
      if (error) {
        setSupportStatus({
          kind: "error",
          text: `Support access could not be saved: ${error.message}`,
        });
        return;
      }
      if (data.user) {
        setUserSession((current) => (current ? { ...current, user: data.user } : current));
      }
      setSupportEmail(normalized);
      setSupportEmailDraft(normalized);
      if (!normalized || normalized !== supportEmail) setSupportStatusRequest(null);
      setSupportStatus({
        kind: "ok",
        text: normalized
          ? `Support access saved for ${normalized}. They must sign in with that exact email.`
          : "Support access is off. No one can open your account through the support view.",
      });
    } catch (cause) {
      setSupportStatus({
        kind: "error",
        text:
          cause instanceof Error
            ? `Support access could not be checked: ${cause.message}`
            : "Support access could not be checked.",
      });
    } finally {
      setSupportSaving(false);
    }
  };

  const settleSupportStatusRequest = async (approve: boolean) => {
    if (!supportStatusRequest || !userSession) return;
    setSettlingSupportRequest(true);
    try {
      if (approve) {
        await persistApplicationStatus({
          data: {
            applicationId: supportStatusRequest.applicationId,
            status: supportStatusRequest.nextStatus,
          },
        });
      }
      const { error } = await supabase.auth.updateUser({
        data: { [SUPPORT_STATUS_REQUEST_METADATA_KEY]: null },
      });
      if (error) throw new Error(`The request could not be cleared: ${error.message}`);
      setSupportStatusRequest(null);
      setStatusMessage(
        approve
          ? `Support request approved for "${supportStatusRequest.applicationName}".`
          : "Support status request dismissed.",
      );
      void reloadWorkspace();
    } catch (cause) {
      setStatusMessage(
        cause instanceof Error ? cause.message : "The support request could not be settled.",
      );
    } finally {
      setSettlingSupportRequest(false);
    }
  };

  const savePassword = async () => {
    if (!userSession) {
      setShowAuth(true);
      return;
    }
    if (newPassword.length < 6) {
      setPasswordStatus({ kind: "error", text: "Password must be at least 6 characters." });
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordStatus({ kind: "error", text: "New passwords do not match." });
      return;
    }
    setPasswordStatus(null);
    setSavingPassword(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) {
        setPasswordStatus({
          kind: "error",
          text: `Password could not be updated: ${error.message}`,
        });
        return;
      }
      setNewPassword("");
      setConfirmNewPassword("");
      setPasswordStatus({
        kind: "ok",
        text: "Password updated. Use the new password when you sign in again.",
      });
    } catch {
      setPasswordStatus({
        kind: "error",
        text: "Couldn't reach the sign-in service. Check your connection and try again.",
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const deleteDocument = async (doc: VaultDocument) => {
    setDeletingVaultId(doc.id);
    try {
      const result = await withTimeout(
        deleteVaultFileFn({ data: { documentId: doc.id } }),
        20_000,
        "The delete request timed out. Refresh the page to check if the file was removed.",
      );
      const remaining = vaultDocs.filter((item) => item.id !== doc.id);
      setVaultDocs(remaining);
      if (viewing?.id === doc.id) setViewing(null);
      if (result.autopilotLocked) setAutopilot(false);
      const notes = vaultDeleteNotes(result);
      setStatusMessage(`Deleted ${doc.name} from your Vault.${notes ? ` ${notes}` : ""}`);
    } catch (error) {
      setStatusMessage(
        `Could not delete ${doc.name}: ${error instanceof Error ? error.message : "Unknown error."}`,
      );
    } finally {
      setDeletingVaultId(null);
      setPendingVaultDelete(null);
    }
  };

  const handleDraftProposal = async (grant: Grant, initialView?: ProposalStudioView) => {
    if (!userSession) {
      setShowAuth(true);
      return;
    }
    if (!intakeComplete) {
      trackEvent("draft_blocked", { properties: { reason_code: "profile_incomplete" } });
      setStatusMessage("Fill in these key profile fields before you open the proposal studio.");
      return;
    }
    // Every published rule is checked before the studio opens: the trade the
    // program serves, the state or city it is limited to, owner set-asides,
    // entity type, age, employees and a federal UEI. A rule the record does not
    // state is never guessed. Read the saved answers fresh so a just-saved
    // eligibility screen takes effect at once.
    let savedEligibility = userSession.user.user_metadata?.["grant_eligibility"];
    try {
      const session = await supabase.auth.getSession();
      savedEligibility =
        session.data.session?.user?.user_metadata?.["grant_eligibility"] ?? savedEligibility;
    } catch {
      // Keep the answers already loaded with the session.
    }
    const verdict = draftVerdict(grant, verdictProfile, savedEligibility, intake?.industry ?? "");
    if (verdict.status === "blocked") {
      setStatusMessage(`${grant.title}: ${verdict.reason}`);
      trackEvent("draft_blocked", {
        properties: {
          grantName: grant.title,
          grantId: grant.id,
          reason: verdict.reason,
          reason_code: verdict.code ?? "other",
        },
      });
      return;
    }
    setDrafting(true);
    try {
      await persistIntake({
        data: {
          ...intake!,
          sector_code: selectedSector,
          entity_type: normalizeLegalEntityType(intake!.entity_type),
        },
      });
      setSelectedGrant(grant);
      setStudioInitialView(initialView);
      setStudioOpen(true);
      setStatusMessage(`Proposal studio opened for ${grant.title}.`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : "Could not open the proposal studio.");
    } finally {
      setDrafting(false);
    }
  };

  const totalAwarded = useMemo(() => recordedAwardedTotal(bankDeposits), [bankDeposits]);
  const activeProposal = selectedGrant
    ? proposals.find((proposal) => proposal.grantId === selectedGrant.id)
    : latestProposal;
  const activeGrantId = selectedGrant?.id ?? activeProposal?.grantId ?? null;
  const hasSummary = summarySavedForGrant(vaultDocs, activeGrantId);
  const hasSubmitted = activeProposal
    ? ["submitted", "under_review", "awarded", "not_selected"].includes(activeProposal.status)
    : false;
  const hasOutcome = activeProposal
    ? activeProposal.status === "awarded" || activeProposal.status === "not_selected"
    : false;
  const applicationPath = buildApplicationPath({
    hasProfile: intakeComplete,
    hasGrant: Boolean(selectedGrant) || proposals.length > 0,
    hasApplication: Boolean(activeProposal?.generatedContent.trim()),
    hasSummary,
    hasSubmitted,
    hasOutcome,
  });
  // Name the grant the later steps build, so the path explains itself when the
  // Matched Grants list has nothing else to show.
  const activeGrantTitle = selectedGrant?.title ?? latestProposal?.grantTitle;
  // Keep the intake form's initial object stable across unrelated parent
  // renders; otherwise its sync effect can discard unsaved edits.
  const intakeStudioInitial = useMemo(
    () =>
      intake
        ? {
            ...intake,
            sector_code: selectedSector,
            entity_type: normalizeLegalEntityType(intake.entity_type),
          }
        : null,
    [intake, selectedSector],
  );
  const remainingNeeded = Math.max(fundingGoal - totalAwarded, 0);
  const fundingProgress =
    fundingGoal > 0 ? Math.min(Math.round((totalAwarded / fundingGoal) * 100), 100) : 0;
  const setupDialogOpen =
    showQuestionnaire && Boolean(userSession) && !showAuth && !onboardingDismissed;

  useEffect(() => {
    if (!setupDialogOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [setupDialogOpen]);

  const openFeedGrant = (g: LiveGrant | UnifiedGrant, view?: ProposalStudioView) => {
    if ("agency" in g) {
      const federal = g as LiveGrant;
      void handleDraftProposal(
        {
          id: federal.id,
          title: federal.title,
          funder: federal.agency,
          amount: federal.awardCeiling
            ? `Up to $${federal.awardCeiling.toLocaleString("en-US")}`
            : "Not listed",
          fit: "",
          tier: "[Federal]",
          categoryCode: selectedSector,
          eligibilityReason:
            `Grants.gov ${federal.number}. Eligible: ${federal.eligibility.join("; ") || "see listing"}. Closes ${federal.closeDate}.`.slice(
              0,
              500,
            ),
          deadline: federal.closeDate,
          closeDate: federal.closeDate,
          officialUrl: federal.url,
          guidelinesUrl: federal.url,
          screen: { title: federal.title, federal: true, requiresUei: true },
        },
        view,
      );
    } else {
      void handleDraftProposal(grantFromPool(g as UnifiedGrant, selectedSector), view);
    }
  };

  return (
    <div className="operator-workspace min-h-screen bg-paper p-3 font-sans text-slate-900 space-y-3 sm:p-6 sm:space-y-5">
      {showAuth && (
        <AuthModal
          recovery={showRecovery}
          nextPath={currentReturnPath()}
          onClose={() => {
            setShowAuth(false);
            setShowRecovery(false);
          }}
        />
      )}
      {showAutopilotGate && (
        <div
          ref={autopilotGateRef}
          tabIndex={-1}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="autopilot-gate-title"
        >
          <section className="w-full max-w-lg space-y-4 rounded-lg border border-teal-800 bg-[#0b3d3a] p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="autopilot-gate-title" className="text-lg font-bold">
                  Autopilot readiness
                </h2>
                <p className="mt-1 text-xs text-teal-200/70">
                  Autopilot needs {AUTOPILOT_REQUIREMENTS_SENTENCE}. Add the missing items below,
                  then turn it on.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close Autopilot readiness"
                onClick={() => setShowAutopilotGate(false)}
                className="rounded border border-teal-800 px-2 py-1 text-sm"
              >
                Close
              </button>
            </div>
            <ul className="space-y-1 text-xs">
              {Object.values(AUTOPILOT_REQUIREMENTS).map((item) => {
                const missing = autopilotGate.missing.includes(item);
                return (
                  <li key={item} className={missing ? "text-amber-300" : "text-teal-200"}>
                    {missing ? "○" : "✓"} {item}
                    {missing ? " — needed" : " — ready"}
                  </li>
                );
              })}
            </ul>
            {autopilotGate.missing.includes("Project Name") && (
              <div className="space-y-2 border-t border-teal-800 pt-3">
                <label htmlFor="gate-project-name" className="block text-xs text-teal-100/80">
                  Project Name
                </label>
                <div className="flex gap-2">
                  <input
                    id="gate-project-name"
                    value={gateProjectName}
                    onChange={(event) => setGateProjectName(event.target.value)}
                    className="min-w-0 flex-1 rounded border border-teal-800 bg-[#062e2f] px-3 py-2 text-sm"
                  />
                  <Button
                    onClick={() => void saveGateProjectName()}
                    disabled={savingGateProject || !gateProjectName.trim()}
                  >
                    {savingGateProject ? "Saving…" : "Save"}
                  </Button>
                </div>
              </div>
            )}
            {autopilotGate.missing.includes("Photo ID") && (
              <label className="flex cursor-pointer items-center justify-center rounded border border-dashed border-teal-700 px-3 py-3 text-xs hover:border-teal-500">
                Upload Photo ID
                <input
                  type="file"
                  className="sr-only"
                  accept={VAULT_FILE_ACCEPT}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file)
                      void uploadVaultFile(file, {
                        categoryTag: "legal_tax",
                        slotKey: "photo_id",
                        source: "autopilot",
                      });
                    event.target.value = "";
                  }}
                />
              </label>
            )}
            {autopilotGate.missing.includes("Vault document") && (
              <label className="flex cursor-pointer items-center justify-center rounded border border-dashed border-teal-700 px-3 py-3 text-xs hover:border-teal-500">
                Upload a Vault document
                <input
                  type="file"
                  className="sr-only"
                  accept={VAULT_FILE_ACCEPT}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void uploadVaultFile(file, { source: "autopilot" });
                    event.target.value = "";
                  }}
                />
              </label>
            )}
            <div className="flex justify-end gap-2 border-t border-teal-800 pt-3">
              <Button variant="outline" onClick={() => setShowAutopilotGate(false)}>
                Cancel
              </Button>
              <Button
                disabled={!autopilotGate.allowed}
                onClick={() => {
                  setShowAutopilotGate(false);
                  void enableAutopilot();
                }}
              >
                {autopilotGate.allowed ? "Enable Autopilot" : "Complete required items"}
              </Button>
            </div>
            <p className="text-[11px] text-teal-200/70">
              Autopilot does not submit to any funder portal. You review each draft and submit it
              yourself.
            </p>
          </section>
        </div>
      )}

      {setupDialogOpen && userSession && (
        <div className="fixed inset-0 z-[60] h-[100dvh] overflow-hidden">
          <Onboarding
            initial={{
              project_name: intake?.project_name ?? "",
              entity_type: intake?.entity_type || "Not registered yet",
              sector_code: selectedSector,
              industry: intake?.industry ?? "",
              funding_goal: fundingGoal ? String(fundingGoal) : "",
              demographics: intake?.demographics ?? [],
              lifecycle_stage: intake?.lifecycle_stage ?? "",
              location: intake?.location ?? "",
              funding_purpose: intake?.funding_purpose ?? "",
              voice_sample: intake?.voice_sample ?? businessStory,
              business_answers: businessAnswers,
            }}
            userId={userSession.user.id}
            onComplete={async (profile: ProfileInput) => {
              const saved = await saveOnboardingProfile({
                client: supabase,
                userId: userSession.user.id,
                profile,
                ...(intake?.project_name ? { fallbackProjectName: intake.project_name } : {}),
                calibrate: (sample) => calibrateProfileVoice({ data: { sample } }),
              });
              const data = saved.row;
              trackEvent("profile_saved", {
                properties: { entityType: data.entity_type ?? "", state: data.location ?? "" },
              });
              setIntake({
                project_name: data.project_name ?? "",
                industry: data.industry ?? "",
                lifecycle_stage: data.lifecycle_stage ?? "",
                sector_code: data.sector_code ?? "BC",
                entity_type: normalizeLegalEntityType(data.entity_type),
                funding_goal: data.funding_goal ?? "",
                demographics: data.demographics ?? [],
                location: data.location ?? "",
                funding_purpose: data.funding_purpose ?? "",
                voice_sample: data.voice_sample ?? "",
              });
              const metadataResult = await supabase.auth.updateUser({
                data: {
                  ...userSession.user.user_metadata,
                  business_answers: profile.business_answers ?? [],
                },
              });
              if (metadataResult.error)
                throw new Error(
                  `Profile saved. The follow-up answers could not be saved: ${metadataResult.error.message}`,
                );
              setBusinessAnswers(profile.business_answers ?? []);
              setBusinessStory(data.voice_sample ?? "");
              const savedPlace = parseLocation(data.location ?? "");
              setSettingsStreet(savedPlace.street);
              setSettingsCity(savedPlace.city);
              setSettingsCounty(savedPlace.county);
              setSettingsStateCode(savedPlace.stateCode);
              setSettingsPostalCode(savedPlace.postalCode);
              setSelectedSector(data.sector_code ?? "BC");
              const savedStage = businessStageFromLifecycle(data.lifecycle_stage) ?? "established";
              setBusinessStage(savedStage);
              setEntityType(stageOptionForStage(savedStage));
              window.localStorage.setItem("autogrant.businessStage", savedStage);
              setFundingGoal(Number(String(data.funding_goal ?? "").replace(/[^0-9.]/g, "")) || 0);
              setEligibilityFacts(eligibilityFactsFromProfile(data));
              setEligibilityFactsSupported(profileSupportsEligibilityFacts(data));
              const savedProfileRow = data as unknown as { ein?: unknown; uei?: unknown };
              setProfileEin(
                typeof savedProfileRow.ein === "string" ? savedProfileRow.ein.trim() : "",
              );
              setProfileUei(
                typeof savedProfileRow.uei === "string" ? savedProfileRow.uei.trim() : "",
              );
              setShowQuestionnaire(false);
              setOnboardingDismissed(false);
              window.localStorage.removeItem(
                `autogrant.onboardingDismissed:${userSession.user.id}`,
              );
              setStatusMessage(
                profile.voice_sample?.trim() && !saved.calibrated
                  ? "Intake saved. Your voice sample is stored but not analyzed yet. Drafts still copy the sample."
                  : "Profile questionnaire saved.",
              );
            }}
            onExit={() => {
              setShowQuestionnaire(false);
              setOnboardingDismissed(true);
              window.localStorage.setItem(
                `autogrant.onboardingDismissed:${userSession.user.id}`,
                "1",
              );
            }}
          />
        </div>
      )}

      {/* Header & Workspace Bar */}
      <header className="ag-hero-glow flex items-center justify-between gap-3 rounded-2xl border border-brass/30 bg-forest px-3 py-3 text-paper shadow-[0_18px_40px_-30px_rgba(10,46,35,0.8)] sm:px-5 sm:py-4">
        <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brass font-headline text-xs font-bold text-forest shadow-sm sm:h-11 sm:w-11 sm:rounded-xl sm:text-sm">
            AG
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <h1 className="whitespace-nowrap font-headline text-lg font-bold tracking-tight text-paper sm:text-xl">
                AutoGrant AI
              </h1>
              <span className="hidden rounded-full bg-brass-soft px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-brass-ink ring-1 ring-brass/50 sm:inline">
                Applicant Workspace
              </span>
            </div>
            <p className="truncate text-[11px] text-paper/70 sm:mt-0.5 sm:text-xs">
              {businessStage === "pre_launch"
                ? "Pre-Launch · early idea, prototype, seed, local innovation, and setup"
                : businessStage === "early_business"
                  ? "Early Business · operating for 1 year or less"
                  : "Established Business · operating for more than 1 year"}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <NotificationBell
            notices={notices}
            onOpenTracker={() => setCockpitView("Tracker")}
            onOpenNotice={openNotice}
          />
          <button
            type="button"
            aria-label="Ask Stark"
            aria-expanded={starkOpen}
            onClick={() => setStarkOpen(true)}
            className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-2.5 text-xs font-semibold text-paper transition hover:border-brass hover:bg-brass-soft hover:text-forest sm:px-3"
          >
            <Sparkles className="h-3.5 w-3.5 text-brass-pale" aria-hidden />
            <span className="hidden sm:inline">Ask Stark</span>
          </button>
          <select
            value={entityType}
            onChange={(e) => {
              const next = e.target.value as StageOption;
              const stage = businessStageFromLifecycle(next) ?? "established";
              setEntityType(next);
              setBusinessStage(stage);
              window.localStorage.setItem("autogrant.businessStage", stage);
              if (userSession) {
                void supabase.auth
                  .updateUser({ data: { business_stage: stage } })
                  .catch(() => undefined);
              }
            }}
            aria-label="Business stage"
            className="hidden rounded-full border border-white/20 bg-white/10 py-1.5 pl-3 pr-8 text-xs font-semibold text-paper focus:outline-none focus:ring-2 focus:ring-brass/40 [&>option]:text-forest md:block"
          >
            <option value="Idea / Pre-Launch Founder">Pre-Launch</option>
            <option value="Early Business">Early Business (1 year or less)</option>
            <option value="Established Operating Business">
              Established Business (more than 1 year)
            </option>
          </select>

          <button
            onClick={() => {
              if (userSession) {
                void supabase.auth.signOut().then(() => {
                  setStatusMessage("Signed out.");
                });
              } else {
                setShowAuth(true);
              }
            }}
            aria-label={userSession ? "Sign out" : "Sign in"}
            className="inline-flex min-h-10 max-w-[16rem] items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-2.5 text-xs font-semibold text-paper/85 transition hover:border-brass hover:bg-brass-soft hover:text-forest sm:px-3"
          >
            <LogOut className="h-3.5 w-3.5 sm:hidden" aria-hidden />
            <span className="hidden truncate xl:inline">
              {userSession ? `Sign out · ${userSession.user.email}` : "Sign in"}
            </span>
            <span className="hidden sm:inline xl:hidden">
              {userSession ? "Sign out" : "Sign in"}
            </span>
          </button>
        </div>
      </header>

      <main className="grid grid-cols-1 items-start gap-4 md:grid-cols-[220px_minmax(0,1fr)] md:gap-5">
        <WorkspaceRail
          current={cockpitView}
          deadlineCount={deadlineOverview.outlook.overdue + deadlineOverview.outlook.thisWeek}
          onSelect={changeWorkspaceView}
          owner={ownerOnly}
        />

        <div className="min-w-0 space-y-3 sm:space-y-4">
          <ApplicationPath
            steps={applicationPath}
            onOpen={openPathStep}
            {...(activeGrantTitle ? { activeGrantTitle } : {})}
          />
          {statusMessage && (
            <p
              role={/error|could not|failed/i.test(statusMessage) ? "alert" : "status"}
              className={`text-xs p-3 rounded-xl border ${/error|could not|failed/i.test(statusMessage) ? "border-clay/40 bg-clay-soft text-clay" : "border-sage/30 bg-sage-soft text-forest"}`}
            >
              {statusMessage}
            </p>
          )}

          <section className={cockpitView === "Dashboard" ? "space-y-4" : "hidden"}>
            <div className="flex flex-wrap items-end justify-between gap-2 pb-1">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-brass-ink">
                  Dashboard
                </p>
                <h2 className="mt-1 font-headline text-2xl font-bold tracking-tight text-forest">
                  {viewLabel("Dashboard")}
                </h2>
              </div>
              <p className="text-xs text-slate-600">Your funding at a glance.</p>
            </div>
            {intakeComplete ? null : (
              <StartHere
                signedIn={!!userSession}
                onStart={() => {
                  if (!userSession) {
                    setStatusMessage(
                      "Sign in to save your business profile. It takes about five minutes.",
                    );
                    setShowAuth(true);
                    return;
                  }
                  openQuestionnaire();
                }}
                onBrowse={() => setCockpitView("Grants")}
              />
            )}
            <div className={intakeComplete ? "space-y-4" : "hidden"}>
              {latestProposal ? (
                <ContinueStrip
                  title={latestProposal.grantTitle}
                  status={latestProposal.status}
                  onOpen={() => setCockpitView("Tracker")}
                />
              ) : null}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3">
                <div className="space-y-1 rounded-2xl border border-brass/30 bg-forest p-4 text-paper shadow-[0_12px_30px_-24px_rgba(10,46,35,0.55)]">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-brass-pale">
                    Active funding project
                  </p>
                  <p className="truncate text-sm font-bold text-paper">{activeProject}</p>
                </div>
                <div className="space-y-1 rounded-2xl border border-brass/35 bg-brass-soft/60 p-4">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-brass-ink">
                    {RECORDED_AWARDED_LABEL}
                  </p>
                  <p className="text-xl font-bold tracking-tight tabular-nums text-forest">
                    ${totalAwarded.toLocaleString()}
                  </p>
                </div>
                <div className="space-y-1 rounded-2xl border border-forest/10 bg-white p-4 shadow-[0_12px_30px_-28px_rgba(10,46,35,0.35)]">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                    Remaining needed
                  </p>
                  <p className="text-xl font-bold tracking-tight tabular-nums text-forest">
                    ${remainingNeeded.toLocaleString()}
                  </p>
                </div>
                <div className="space-y-1 rounded-2xl border border-sage/25 bg-sage-soft/50 p-4">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-sage">
                    Funding goal
                  </p>
                  {editingGoal ? (
                    <form
                      className="flex gap-1"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void saveGoal();
                      }}
                    >
                      <input
                        autoFocus
                        aria-label="Funding goal"
                        inputMode="numeric"
                        className="w-full rounded border border-forest/20 bg-white px-2 py-1 text-sm font-mono text-forest"
                        value={goalDraft}
                        onChange={(e) => setGoalDraft(e.target.value.replace(/\D/g, ""))}
                        onBlur={() => void saveGoal()}
                      />
                    </form>
                  ) : (
                    <button
                      type="button"
                      title="Click to edit"
                      onClick={() => {
                        setGoalDraft(String(fundingGoal || ""));
                        setEditingGoal(true);
                      }}
                      className="text-xl font-bold tracking-tight tabular-nums text-forest hover:underline decoration-dotted"
                    >
                      ${fundingGoal.toLocaleString()}{" "}
                      <span className="text-[10px] font-sans text-sage">edit</span>
                    </button>
                  )}
                </div>
                <div className="space-y-1 rounded-2xl border border-forest/10 bg-white p-4 shadow-[0_12px_30px_-28px_rgba(10,46,35,0.35)]">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                    Goal progress ({fundingProgress}%)
                  </p>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-forest/10">
                    <div
                      className="h-full rounded-full bg-forest transition-all duration-500"
                      style={{ width: `${fundingProgress}%` }}
                    />
                  </div>
                </div>
                <p className="col-span-full text-[11px] leading-relaxed text-slate-500">
                  {RECORDED_AWARDED_NOTE}
                </p>
              </div>

              <div className="grid gap-4 xl:grid-cols-2">
                <DeadlineStrip
                  overview={deadlineOverview}
                  onOpenTracker={() => setCockpitView("Tracker")}
                />

                <section className="space-y-3 rounded-2xl border border-forest/10 bg-white p-5 shadow-[0_12px_30px_-24px_rgba(10,46,35,0.45)]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-headline text-base font-bold text-forest">
                        Business bank details (entered by hand)
                      </h3>
                      <p className="text-xs leading-relaxed text-slate-500">
                        {bankAccount.connected
                          ? `${bankAccount.institutionName} (${bankAccount.accountType} ••••${bankAccount.mask}). You entered these details for reference${bankAccount.lastSyncedAt ? `, saved ${new Date(bankAccount.lastSyncedAt).toLocaleString()}` : ""}. No bank connection is active.`
                          : "No bank details saved. Enter them in Settings or record a grant deposit below. AutoGrant does not connect to your bank."}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={syncingBank}
                      onClick={() => void syncBankDeposits()}
                      className="rounded-lg bg-forest px-3 py-1.5 text-xs font-bold text-paper transition hover:bg-forest-hover disabled:opacity-50"
                    >
                      {syncingBank ? "Refreshing…" : "Refresh workspace"}
                    </button>
                  </div>
                  {bankDeposits.length > 0 && (
                    <ul className="space-y-1 border-t border-forest/10 pt-2 text-xs text-slate-600">
                      {bankDeposits.map((deposit) => (
                        <li key={deposit.id} className="flex justify-between gap-2">
                          <span>
                            {deposit.sourceLabel} ({new Date(deposit.postedAt).toLocaleDateString()}
                            )
                            <span className="block text-[10px] text-teal-200/60">
                              {AWARD_EVIDENCE_LABEL[deposit.evidenceResult ?? "no-text"]}
                              {deposit.receipt ? ` · receipt ${deposit.receipt}` : ""}
                            </span>
                          </span>
                          <span className="font-semibold tabular-nums text-sage">
                            +${deposit.amount.toLocaleString()}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>

              {!intakeComplete && (
                <section
                  role="alert"
                  className="border border-amber-700 bg-amber-950/40 rounded-xl p-4 text-xs text-amber-200"
                >
                  Fill in these profile fields before drafting: {profileMissingFields.join(", ")}.
                  <button
                    type="button"
                    onClick={() => setCockpitView("Profile")}
                    className="ml-2 underline"
                  >
                    Open profile
                  </button>
                </section>
              )}
              <section className="space-y-4 rounded-2xl border border-forest/10 bg-white p-5 shadow-[0_12px_30px_-24px_rgba(10,46,35,0.45)]">
                <div>
                  <h3 className="font-headline text-base font-bold text-forest">Grant readiness</h3>
                  <p className="text-xs text-slate-600">
                    The profile and files saved in your workspace right now.
                  </p>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <ReadinessItem
                    label={intakeComplete ? "Profile complete" : "Profile incomplete"}
                    ready={intakeComplete}
                  />
                  <ReadinessItem
                    label={`Core Vault files ${coreVaultReadyCount} of ${vaultReuse.requiredTotal} ready`}
                    ready={coreVaultReadyCount === vaultReuse.requiredTotal}
                  />
                  <ReadinessItem
                    label="Vendor quotes"
                    ready={vaultDocs.some((doc) => doc.categoryTag === "vendor_quote")}
                  />
                  <ReadinessItem label="Active proposal" ready={!!selectedGrant} />
                </div>
                {intake &&
                  getIndustryDocumentRequirements(intake.industry, intake.entity_type).length >
                    0 && (
                    <div className="space-y-2 border-t border-forest/10 pt-3 text-xs">
                      <p className="text-slate-600">Documents for your industry</p>
                      {getIndustryDocumentRequirements(intake.industry, intake.entity_type).map(
                        (requirement) => (
                          <ReadinessItem
                            key={requirement.key}
                            label={requirement.name}
                            ready={vaultDocs.some((doc) => doc.slotKey === requirement.key)}
                          />
                        ),
                      )}
                    </div>
                  )}
                <button
                  type="button"
                  onClick={() => setCockpitView("Grants")}
                  className="rounded-lg bg-forest px-4 py-2 text-xs font-bold text-paper transition hover:bg-forest-hover"
                >
                  Find grants
                </button>
              </section>
            </div>
          </section>

          <section className={cockpitView === "Profile" ? "space-y-4" : "hidden"}>
            <div>
              <h2 className="text-lg font-bold">{viewLabel("Profile")}</h2>
              <p className="text-xs text-teal-200/70">
                Update your business details. They guide grant matching and AI drafts.
              </p>
            </div>
            {!intakeComplete && (
              <section
                role="alert"
                className="border border-amber-700 bg-amber-950/40 rounded-xl p-4 text-xs text-amber-200"
              >
                {pendingGrantTitle && (
                  <p className="font-semibold">Finish your profile to open {pendingGrantTitle}.</p>
                )}
                Fill in these profile fields before drafting: {profileMissingFields.join(", ")}.
              </section>
            )}
            {profileLoaded && intake && intakeStudioInitial && (
              <IntakeStudio
                initial={intakeStudioInitial}
                ready={profileLoaded}
                facts={eligibilityFacts}
                factsSupported={eligibilityFactsSupported}
                onFactsSaved={setEligibilityFacts}
                onSaved={(value) => {
                  setIntake(value);
                  setBusinessStory(value.voice_sample ?? "");
                  const savedPlace = parseLocation(value.location);
                  setSettingsStreet(savedPlace.street);
                  setSettingsCity(savedPlace.city);
                  setSettingsCounty(savedPlace.county);
                  setSettingsStateCode(savedPlace.stateCode);
                  setSettingsPostalCode(savedPlace.postalCode);
                  setFundingGoal(Number(value.funding_goal.replace(/[^0-9.]/g, "")) || 0);
                  const missing = missingProfileFields(value);
                  setStatusMessage(
                    missing.length > 0
                      ? `Saved your answers. Still needed before drafting: ${missing.join(", ")}.`
                      : "Profile saved.",
                  );
                }}
                onError={setStatusMessage}
              />
            )}
          </section>

          <section className={cockpitView === "Grants" ? "space-y-4 min-w-0" : "hidden"}>
            <div>
              <h2 className="text-lg font-bold">{viewLabel("Grants")}</h2>
              <p className="text-xs text-teal-200/70">
                Live federal listings. Also checked state, local, corporate, and foundation grants.
              </p>
            </div>
            <div className="bg-[#0b3d3a] border border-teal-800 rounded-xl p-4 space-y-3">
              <div>
                <h2 className="text-base font-bold">Selected grant</h2>
                <p className="text-xs text-teal-200/70">
                  {selectedGrant
                    ? selectedGrant.title
                    : "Choose a grant below to start a proposal."}
                </p>
              </div>
              <p className="text-[11px] text-slate-500">
                AI drafting sends your saved profile and any Vault files you attach to our AI
                provider. Never upload government ID numbers, bank numbers, or passwords. Also keep
                out private lab test (assay) data you cannot share.
              </p>
            </div>
            <LiveGrantsFeed
              key={intake?.sector_code ?? "none"}
              profile={
                intake
                  ? {
                      sector: intake.sector_code,
                      projectName: intake.project_name,
                      industry: intake.industry,
                      businessStory,
                      lifecycleStage: intake.lifecycle_stage,
                      location: intake.location,
                      entityType: intake.entity_type,
                      fundingPurpose: intake.funding_purpose,
                      fundingGoal: intake.funding_goal,
                      demographics: intake.demographics,
                      ...eligibilityFacts,
                      problemStatement: [
                        businessStory,
                        ...businessAnswers.map((answer) => answer.answer),
                        intake.funding_purpose,
                        bankContextSummary,
                      ]
                        .filter(Boolean)
                        .join(" | "),
                    }
                  : undefined
              }
              evidence={[
                ...vaultDocs.map((doc) => ({
                  slotKey: doc.slotKey ?? "",
                  ...(doc.categoryTag ? { categoryTag: doc.categoryTag } : {}),
                  ...(doc.grantId ? { grantId: doc.grantId } : {}),
                })),
                ...(profileEin ? [{ slotKey: "ein" }] : []),
              ]}
              signedIn={!!userSession}
              hiddenScope={userSession?.user?.id}
              appliedGrants={recentlyAppliedGrants(proposals)}
              enabled={intakeComplete}
              drafting={drafting}
              wonGrantBefore={
                totalAwarded > 0 || proposals.some((proposal) => proposal.status === "awarded")
              }
              onTopMatch={setTopMatch}
              onDraft={(g) => openFeedGrant(g)}
              onSummary={(g) => openFeedGrant(g, "overview")}
            />
          </section>

          <section className={cockpitView === "Budget" ? "space-y-4" : "hidden"}>
            <div>
              <h2 className="text-lg font-bold">{viewLabel("Budget")}</h2>
              <p className="text-xs text-teal-200/70">
                Build and check a budget for equipment or daily costs. Then attach it to your
                proposal.
              </p>
              <p className="mt-1 text-xs text-slate-500">
                This planner is not an application. The sheet adds up your costs, grant request and
                match. It never guesses a missing amount.
              </p>
            </div>
            <div className="rounded-xl border border-teal-800 bg-[#0b3d3a] p-4">
              <BudgetBuilder
                hideIntro
                industry={intake?.industry ?? null}
                savedBudgetDocs={vaultDocs.filter((doc) =>
                  /budget/i.test(`${doc.name} ${doc.slotKey ?? ""}`),
                )}
                onOpenVaultDoc={(doc) => setViewing(doc)}
                onAskMissingDetails={askCopilotAboutBudgetLine}
                incomingEquipment={incomingBudgetLine}
              />
            </div>
          </section>

          <section className={cockpitView === "Vault" ? "space-y-4" : "hidden"}>
            <section className="bg-[#0b3d3a] border border-teal-800 rounded-xl p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-base font-bold">{viewLabel("Vault")}</h2>
                  <p className="mt-1 text-xs text-teal-200/70">
                    Upload and label your supporting files. AutoGrant reads each file and checks if
                    it fits your business or grant. It saves the file only after you confirm.
                  </p>
                </div>
                <span className="shrink-0 whitespace-nowrap text-[10px] font-mono text-blue-300">
                  {vaultDocs.length} saved
                </span>
              </div>
              <div className="rounded-lg border border-teal-800 bg-[#062e2f] p-3">
                <p className="text-xs font-semibold">
                  {vaultReuse.readyRequired} of {vaultReuse.requiredTotal} required core documents
                  ready
                </p>
                <p className="mt-1 text-[11px] text-teal-200/70">
                  {vaultReuse.missing.length > 0
                    ? `Still missing: ${vaultReuse.missing.join(", ")}. Matching and Vault-readiness scores use these files. Drafting also needs a project name, a photo ID, and at least one file.`
                    : "All required core files are in place. Drafts reuse these files, so you do not upload them again for each grant."}
                </p>
              </div>
              <div className="grid gap-2 rounded-lg border border-teal-800 bg-[#062e2f] p-3 sm:grid-cols-2">
                <label className="block text-xs text-teal-200/70">
                  Search Vault
                  <input
                    type="search"
                    aria-label="Search Vault"
                    value={vaultSearch}
                    onChange={(event) => setVaultSearch(event.target.value)}
                    placeholder="Search file names and labels"
                    className="mt-1 block w-full rounded border border-teal-800 bg-[#0b3d3a] px-2 py-2 text-xs text-white placeholder:text-slate-500"
                  />
                </label>
                <label className="block text-xs text-teal-200/70">
                  Category
                  <select
                    aria-label="Filter by category"
                    value={vaultCategoryFilter}
                    onChange={(event) => setVaultCategoryFilter(event.target.value)}
                    className="mt-1 block w-full rounded border border-teal-800 bg-[#0b3d3a] px-2 py-2 text-xs text-white"
                  >
                    <option value="all">All categories</option>
                    <option value="none">No category</option>
                    {VAULT_CATEGORIES.map((category) => (
                      <option key={category} value={category}>
                        {vaultCategoryLabel(category)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs text-teal-200/70">
                  File type
                  <select
                    aria-label="Filter by file type"
                    value={vaultTypeFilter}
                    onChange={(event) => setVaultTypeFilter(event.target.value)}
                    className="mt-1 block w-full rounded border border-teal-800 bg-[#0b3d3a] px-2 py-2 text-xs text-white"
                  >
                    <option value="all">All file types</option>
                    {vaultTypeFilterOptions.map((option) => (
                      <option key={option.key} value={option.key}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs text-teal-200/70">
                  Source
                  <select
                    aria-label="Filter by source"
                    value={vaultOriginFilter}
                    onChange={(event) => setVaultOriginFilter(event.target.value)}
                    className="mt-1 block w-full rounded border border-teal-800 bg-[#0b3d3a] px-2 py-2 text-xs text-white"
                  >
                    <option value="all">All files</option>
                    <option value="upload">My uploads</option>
                    <option value="generated">AutoGrant files</option>
                    <option value="grant_reference">Grant references</option>
                  </select>
                </label>
                <p className="text-[10px] text-teal-200/60 sm:col-span-2">
                  {vaultFilteredDocs.length} of {vaultDocs.length} files shown.
                </p>
              </div>
              <label className="block text-xs text-teal-200/70">
                File type
                <select
                  aria-label="Vault file type"
                  value={uploadSlotKey}
                  onChange={(event) => {
                    const next = event.target.value;
                    setUploadSlotKey(next);
                    const derived = next ? vaultCategoryForSlotKey(next) : null;
                    if (derived) setUploadCategory(derived);
                  }}
                  className="mt-1 block w-full bg-[#062e2f] border border-teal-800 rounded px-2 py-2 text-xs text-white"
                >
                  <option value="">Auto-detect from file name</option>
                  {vaultSlotOptions.map((slot) => {
                    const derived = vaultCategoryForSlotKey(slot.key);
                    return (
                      <option key={slot.key} value={slot.key}>
                        {slot.name}
                        {derived ? ` · ${vaultCategoryLabel(derived)}` : ""}
                      </option>
                    );
                  })}
                </select>
                <span className="mt-1 block text-[10px] text-slate-500">
                  Pick a type so this file can help grant matching and Vault readiness.
                </span>
              </label>
              <label className="block text-xs text-teal-200/70">
                File category
                <select
                  value={uploadDerivedCategory ?? uploadCategory}
                  disabled={!!uploadDerivedCategory}
                  onChange={(event) => setUploadCategory(event.target.value as VaultCategoryTag)}
                  className="mt-1 block w-full bg-[#062e2f] border border-teal-800 rounded px-2 py-2 text-xs text-white disabled:opacity-60"
                >
                  {VAULT_USER_CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {vaultCategoryLabel(category)}
                    </option>
                  ))}
                </select>
                {uploadDerivedCategory && (
                  <span className="mt-1 block text-[10px] text-slate-500">
                    The type sets the group.
                  </span>
                )}
              </label>
              <label className="block text-xs text-teal-200/70">
                Upload file
                <input
                  type="file"
                  multiple
                  aria-label="Upload evidence"
                  accept={VAULT_FILE_ACCEPT}
                  onChange={handleFileUpload}
                  className="mt-1 block w-full text-xs text-teal-100/80 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-blue-600 file:text-white"
                />
              </label>
              {vaultDocs.length === 0 && (
                <EmptyState
                  tone="dark"
                  icon={Upload}
                  title="Your Vault is empty"
                  description="Upload a photo ID or business license. You can also add a tax letter, vendor quote, or financial report. Pick a file type above so matching and drafting can use it."
                  className="border-teal-700 bg-[#062e2f] p-4"
                />
              )}
              {vaultDocs.length > 0 && vaultFilteredDocs.length === 0 && (
                <p className="rounded border border-teal-800 bg-[#062e2f] p-3 text-xs text-teal-200/70">
                  No files match these filters.
                </p>
              )}
              <div className="grid gap-2 sm:grid-cols-2">
                {vaultFilteredDocs.map((doc) => {
                  const slotKey = doc.slotKey ?? "";
                  const category = resolveVaultCategory(slotKey, doc.categoryTag);
                  const origin = vaultDocumentOrigin(slotKey);
                  const linkedTitles = linkedApplicationTitles(doc.grantId, proposals);
                  return (
                    <div
                      key={doc.id}
                      className="flex min-w-0 items-center gap-2 rounded border border-teal-800 bg-[#062e2f] p-2"
                    >
                      <button
                        type="button"
                        className="min-w-0 flex-1 text-left text-xs text-teal-100 hover:text-teal-200"
                        onClick={() => setViewing(doc)}
                      >
                        <span className="block truncate">{doc.name}</span>
                        <span className="mt-0.5 flex flex-wrap gap-x-1 text-[10px] text-teal-200/60">
                          <span>{vaultFileTypeLabel(slotKey)}</span>
                          <span>·</span>
                          <span>{vaultCategoryLabel(category)}</span>
                          {origin !== "upload" && (
                            <>
                              <span>·</span>
                              <span className="text-amber-300">{vaultOriginLabel(origin)}</span>
                            </>
                          )}
                        </span>
                        {linkedTitles.length > 0 && (
                          <span
                            className="block truncate text-[10px] text-slate-500"
                            title={linkedTitles.join(" · ")}
                          >
                            Linked to {linkedTitles[0]}
                            {linkedTitles.length > 1 ? ` +${linkedTitles.length - 1} more` : ""}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${doc.name}`}
                        disabled={deletingVaultId === doc.id}
                        onClick={() => setPendingVaultDelete(doc)}
                        className="shrink-0 rounded border border-red-900 px-2 py-1 text-[10px] text-red-300 hover:bg-red-950 disabled:opacity-50"
                      >
                        {deletingVaultId === doc.id ? "Deleting…" : "Delete"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          </section>

          <section className={cockpitView === "Studio" ? "space-y-4" : "hidden"}>
            <div>
              <h2 className="text-lg font-bold">{viewLabel("Studio")}</h2>
              <p className="text-xs text-slate-500">
                Write, check, export, and share your proposal files.
              </p>
            </div>
            {selectedGrant && !studioOpen && (
              <div className="rounded-lg border border-teal-200 bg-teal-50/40 p-6 text-center">
                <p className="text-sm font-semibold text-slate-900">
                  Continue {selectedGrant.title}
                </p>
                <p className="mt-1 text-xs text-slate-500">{selectedGrant.funder}</p>
                <Button className="mt-4" onClick={() => setStudioOpen(true)}>
                  Open proposal studio
                </Button>
              </div>
            )}
            {!selectedGrant && (
              <EmptyState
                icon={Compass}
                title={
                  latestProposal
                    ? "Continue your saved application"
                    : !intakeComplete
                      ? "Complete your profile first"
                      : "Choose a qualifying grant first"
                }
                description={
                  latestProposal
                    ? `You started ${latestProposal.grantTitle}. Continue it in the studio, or choose another grant to start a new proposal.`
                    : !intakeComplete
                      ? "Complete the required profile fields first. Then pick a grant to start a proposal."
                      : "A new proposal opens with the documents, budget, and audit for that grant. Find what you started under the Tracker."
                }
                action={
                  <>
                    {latestProposal ? (
                      <Button onClick={() => openSavedProposal(latestProposal)}>
                        Open in Proposal Studio
                      </Button>
                    ) : !intakeComplete ? (
                      <Button onClick={() => setCockpitView("Profile")}>Open my profile</Button>
                    ) : topMatch ? (
                      <Button
                        onClick={() =>
                          void handleDraftProposal(grantFromPool(topMatch, selectedSector))
                        }
                      >
                        Start a proposal for {topMatch.title.slice(0, 48)}
                        {topMatch.title.length > 48 ? "…" : ""}
                      </Button>
                    ) : (
                      <Button onClick={() => setCockpitView("Grants")}>Find grants</Button>
                    )}
                    {topMatch && intakeComplete && (
                      <button
                        type="button"
                        onClick={() => setCockpitView("Grants")}
                        className="text-xs font-semibold text-teal-700 underline-offset-2 hover:underline"
                      >
                        {latestProposal ? "Choose another grant" : "See all matches"}
                      </button>
                    )}
                  </>
                }
              />
            )}
          </section>

          <section className={cockpitView === "Tracker" ? "space-y-4 min-w-0" : "hidden"}>
            <div>
              <h2 className="text-lg font-bold">{viewLabel("Tracker")}</h2>
              <p className="text-xs text-teal-200/70">
                Track drafts and record what you submit. AutoGrant does not submit to funder
                portals.
              </p>
            </div>
            <ApplicationTracker
              openingPrograms={openingPrograms}
              proposals={proposals}
              onOpenStudio={(proposal) => openSavedProposal(proposal)}
              savedScope={userSession?.user.id}
              state={settingsStateCode}
              readGrantDetails={async (grantId) => {
                const [saved, notice] = await Promise.all([
                  loadSavedGrantRead({ data: { grantId } }),
                  loadSavedNoticeText({ data: { grantId } }),
                ]);
                return {
                  criteria: (saved?.rubricCriteria ?? []).map((item) => ({
                    criterion: item.criterion,
                    weightPercent: item.weightPercent,
                  })),
                  summary: saved?.summaryText ?? null,
                  text: notice?.text ?? null,
                };
              }}
              onStatusChange={async (id, status, details) => {
                try {
                  await persistApplicationStatus({
                    data: { applicationId: id, status, ...details },
                  });
                } catch (error) {
                  const message =
                    error instanceof Error
                      ? error.message
                      : "Application status could not be saved.";
                  setStatusMessage(message);
                  throw new Error(message);
                }
                setStatusMessage(
                  status === "submitted"
                    ? "External submission confirmation saved."
                    : status === "submission_ready"
                      ? "Review sign-off saved. You still submit through the official portal."
                      : status === "under_review"
                        ? "Application marked as under review."
                        : status === "awarded"
                          ? "Award outcome recorded."
                          : status === "not_selected"
                            ? "Not-selected outcome recorded."
                            : "Application moved back to draft.",
                );
                await reloadWorkspace();
              }}
              onEditProposal={async (id, narrative) => {
                try {
                  await persistApplicationNarrative({ data: { applicationId: id, narrative } });
                } catch (error) {
                  const message =
                    error instanceof Error ? error.message : "The edited draft could not be saved.";
                  setStatusMessage(message);
                  throw new Error(message);
                }
                setStatusMessage("Edited draft saved to your application record.");
                await reloadWorkspace();
              }}
              onFindGrants={() => setCockpitView("Grants")}
              onDeleteProposal={async (id) => {
                if (!userSession) {
                  setShowAuth(true);
                  throw new Error("Sign in before deleting an application.");
                }
                const { error } = await supabase
                  .from("applications")
                  .delete()
                  .eq("id", id)
                  .eq("user_id", userSession.user.id);
                if (error) {
                  const message = `Could not delete application: ${error.message}`;
                  setStatusMessage(message);
                  throw new Error(message);
                }
                clearApplicationPlan(id);
                setStatusMessage("Application removed from tracker.");
                await reloadWorkspace();
              }}
            />
          </section>

          <section className={cockpitView === "Settings" ? "space-y-4" : "hidden"}>
            <div>
              <h2 className="text-lg font-bold">{viewLabel("Settings")}</h2>
              <p className="text-xs text-teal-200/70">
                Change your business details and location. Set reminders, access and sign-in here.
              </p>
            </div>
            <NextStepMode
              autopilot={autopilot}
              signedIn={!!userSession}
              onEnable={() => void enableAutopilot()}
              onDisable={() => void disableAutopilot()}
            />
            <form
              className="max-w-2xl space-y-4 rounded-lg border border-teal-800 bg-[#0b3d3a] p-4"
              onSubmit={(event) => {
                event.preventDefault();
                void saveSettings();
              }}
            >
              <label className="block space-y-1 text-xs">
                <span>Name</span>
                <input
                  value={settingsName}
                  onChange={(event) => setSettingsName(event.target.value)}
                  maxLength={120}
                  className="w-full rounded border border-teal-800 bg-[#062e2f] px-3 py-2 text-sm"
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span>Phone number</span>
                <input
                  type="tel"
                  value={settingsPhone}
                  onChange={(event) => setSettingsPhone(event.target.value)}
                  maxLength={40}
                  placeholder="(555) 555-5555"
                  className="w-full rounded border border-teal-800 bg-[#062e2f] px-3 py-2 text-sm"
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span>Project / venture name</span>
                <input
                  value={settingsProjectName}
                  onChange={(event) => setSettingsProjectName(event.target.value)}
                  maxLength={160}
                  className="w-full rounded border border-teal-800 bg-[#062e2f] px-3 py-2 text-sm"
                />
              </label>
              <fieldset className="space-y-3 rounded-lg border border-teal-800 bg-[#062e2f]/60 p-3">
                <legend className="px-1 text-xs font-semibold text-teal-100">
                  Your business location
                </legend>
                <p className="text-xs text-teal-200/70">
                  Your city and state set your state, county, and city grant options. They also fill
                  local need in your drafts and your cover page. Street, county, and ZIP are
                  optional. County and ZIP improve local grant matching.
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block space-y-1 text-xs">
                    <span>
                      City <span className="text-rose-300">*</span>
                    </span>
                    <input
                      aria-label="City"
                      value={settingsCity}
                      onChange={(event) => setSettingsCity(event.target.value)}
                      maxLength={100}
                      placeholder="e.g. Davenport"
                      className="w-full rounded border border-teal-800 bg-[#062e2f] px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="block space-y-1 text-xs">
                    <span>
                      State <span className="text-rose-300">*</span>
                    </span>
                    <select
                      aria-label="State"
                      value={settingsStateCode}
                      onChange={(event) => {
                        // A county belongs to one state; clear it visibly instead of
                        // saving an address that cannot exist.
                        if (event.target.value !== settingsStateCode) setSettingsCounty("");
                        setSettingsStateCode(event.target.value);
                      }}
                      className="w-full rounded border border-teal-800 bg-[#062e2f] px-3 py-2 text-sm"
                    >
                      <option value="">Select a state</option>
                      {US_STATE_OPTIONS.map(([code, name]) => (
                        <option key={code} value={code}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1 text-xs sm:col-span-2">
                    <span>Street address (optional)</span>
                    <input
                      aria-label="Street address"
                      value={settingsStreet}
                      onChange={(event) => setSettingsStreet(event.target.value)}
                      maxLength={160}
                      placeholder="e.g. 123 Main St, Suite 4"
                      className="w-full rounded border border-teal-800 bg-[#062e2f] px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="block space-y-1 text-xs">
                    <span>County (optional)</span>
                    <input
                      aria-label="County"
                      value={settingsCounty}
                      onChange={(event) => setSettingsCounty(event.target.value)}
                      maxLength={100}
                      placeholder="e.g. Scott County"
                      className="w-full rounded border border-teal-800 bg-[#062e2f] px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="block space-y-1 text-xs">
                    <span>ZIP code (optional)</span>
                    <input
                      aria-label="ZIP code"
                      value={settingsPostalCode}
                      onChange={(event) => setSettingsPostalCode(event.target.value)}
                      maxLength={10}
                      inputMode="numeric"
                      placeholder="52801"
                      className="w-full rounded border border-teal-800 bg-[#062e2f] px-3 py-2 text-sm"
                    />
                  </label>
                  <p className="self-end text-[11px] text-teal-200/70">
                    Saved as one profile location:{" "}
                    {composeLocation({
                      street: settingsStreet,
                      city: settingsCity,
                      county: settingsCounty,
                      stateCode: settingsStateCode,
                      postalCode: settingsPostalCode,
                    }) || "not set yet"}
                  </p>
                </div>
              </fieldset>
              <label className="block space-y-1 text-xs">
                <span>Funding goal</span>
                <input
                  type="number"
                  min="0"
                  value={settingsFundingGoal.replace(/[^\d]/g, "")}
                  onChange={(event) => setSettingsFundingGoal(event.target.value)}
                  className="w-full rounded border border-teal-800 bg-[#062e2f] px-3 py-2 text-sm"
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span>Notification email</span>
                <input
                  type="email"
                  value={settingsEmail}
                  onChange={(event) => setSettingsEmail(event.target.value)}
                  maxLength={254}
                  className="w-full rounded border border-teal-800 bg-[#062e2f] px-3 py-2 text-sm"
                />
              </label>
              <details className="border-t border-teal-800 pt-4">
                <summary className="cursor-pointer text-xs font-bold text-teal-100">
                  Bank details for payout records (optional)
                </summary>
                <div className="mt-3 space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block space-y-1 text-xs">
                      <span>Bank name</span>
                      <input
                        value={bankAccount.institutionName}
                        onChange={(event) =>
                          setBankAccount((cur) => ({
                            ...cur,
                            institutionName: event.target.value,
                            connected: Boolean(event.target.value.trim() && cur.mask.trim()),
                          }))
                        }
                        placeholder="e.g., Chase Business Checking"
                        className="w-full rounded border border-teal-800 bg-[#062e2f] px-3 py-2 text-sm"
                      />
                    </label>
                    <label className="block space-y-1 text-xs">
                      <span>Account type</span>
                      <select
                        value={bankAccount.accountType}
                        onChange={(event) =>
                          setBankAccount((cur) => ({
                            ...cur,
                            accountType: event.target.value as "checking" | "savings",
                          }))
                        }
                        className="w-full rounded border border-teal-800 bg-[#062e2f] px-3 py-2 text-sm"
                      >
                        <option value="checking">Business Checking</option>
                        <option value="savings">Business Savings</option>
                      </select>
                    </label>
                    <label className="block space-y-1 text-xs">
                      <span>Account last 4 digits</span>
                      <input
                        value={bankAccount.mask}
                        maxLength={4}
                        inputMode="numeric"
                        onChange={(event) => {
                          const mask = event.target.value.replace(/\D/g, "").slice(0, 4);
                          setBankAccount((cur) => ({
                            ...cur,
                            mask,
                            connected: Boolean(cur.institutionName.trim() && mask),
                          }));
                        }}
                        placeholder="1234"
                        className="w-full rounded border border-teal-800 bg-[#062e2f] px-3 py-2 text-sm font-mono"
                      />
                    </label>
                    <label className="block space-y-1 text-xs">
                      <span>Routing last 4 digits (optional)</span>
                      <input
                        value={bankAccount.routingLast4}
                        maxLength={4}
                        inputMode="numeric"
                        onChange={(event) =>
                          setBankAccount((cur) => ({
                            ...cur,
                            routingLast4: event.target.value.replace(/\D/g, "").slice(0, 4),
                          }))
                        }
                        placeholder="0000"
                        className="w-full rounded border border-teal-800 bg-[#062e2f] px-3 py-2 text-sm font-mono"
                      />
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void linkBusinessBankAccount(bankAccount)}
                      className="px-3 py-1.5 rounded bg-teal-950 hover:bg-teal-900 border border-teal-700 text-xs font-semibold"
                    >
                      Save bank details
                    </button>
                  </div>
                  <AwardDepositForm onRecord={(input) => void recordBankDeposit(input)} />
                </div>
              </details>
              <label className="flex items-start gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={notificationsEnabled}
                  onChange={(event) => setNotificationsEnabled(event.target.checked)}
                />
                <span>
                  Opt in to future AutoGrant emails. AutoGrant does not send these emails yet.
                </span>
              </label>
              <Button type="submit" disabled={settingsSaving || !userSession}>
                {settingsSaving ? "Saving…" : "Save settings"}
              </Button>
              {!userSession && <p className="text-xs text-amber-600">Sign in to save settings.</p>}
            </form>

            <details className="max-w-2xl rounded-lg border border-teal-800 bg-[#0b3d3a]">
              <summary className="cursor-pointer p-4 text-sm font-bold">
                Tech support access
              </summary>
              <section className="space-y-4 p-4 pt-0">
                <p className="text-xs text-teal-200/70">{SUPPORT_ACCESS_SCOPE}</p>
                <form
                  className="space-y-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void saveSupportAccess(supportEmailDraft);
                  }}
                >
                  <label className="block space-y-1 text-xs">
                    <span>Support person&apos;s sign-in email</span>
                    <input
                      type="email"
                      aria-label="Support person email"
                      value={supportEmailDraft}
                      onChange={(event) => setSupportEmailDraft(event.target.value)}
                      maxLength={254}
                      placeholder="support@yourcompany.com"
                      className="w-full rounded border border-teal-800 bg-[#062e2f] px-3 py-2 text-sm"
                    />
                  </label>
                  <p className="text-[11px] text-teal-200/70">
                    They must use this exact email on their own AutoGrant account. If they do not
                    have an account yet, ask them to make one first. Access does not give them your
                    password or let them see your Vault files.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="submit"
                      disabled={supportSaving || !userSession}
                      className="rounded bg-blue-600 px-3 py-2 text-xs font-bold text-white hover:bg-blue-500 disabled:opacity-50"
                    >
                      {supportSaving ? "Saving…" : supportEmail ? "Update access" : "Grant access"}
                    </button>
                    {supportEmail && (
                      <button
                        type="button"
                        disabled={supportSaving}
                        onClick={() => void saveSupportAccess("")}
                        className="rounded border border-teal-700 px-3 py-2 text-xs font-semibold text-teal-100 hover:bg-teal-950 disabled:opacity-50"
                      >
                        Revoke access
                      </button>
                    )}
                  </div>
                </form>
                <p className="rounded border border-teal-800 bg-[#062e2f]/60 px-3 py-2 text-xs text-teal-100/80">
                  {supportEmail ? (
                    <>
                      <span
                        className={`font-semibold ${supportReady === false ? "text-amber-300" : "text-teal-200"}`}
                      >
                        {supportReady === false
                          ? "Grant saved (support service unavailable)"
                          : "Grant saved"}
                      </span>{" "}
                      for <span className="font-mono">{supportEmail}</span>
                    </>
                  ) : (
                    "No one currently has support access to this account."
                  )}
                </p>
                {supportEmail && supportReady === false && (
                  <p
                    role="alert"
                    className="rounded border border-amber-800 bg-amber-950/30 px-3 py-2 text-xs text-amber-200"
                  >
                    The support service is not available here yet.{" "}
                    {supportUnavailableReason || "Ask an administrator to configure it."}
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {supportLastAccessAt ? (
                    <p className="text-[11px] text-teal-200/70">
                      Last support access: {new Date(supportLastAccessAt).toLocaleString()}
                      {supportLastAccessBy ? ` by ${supportLastAccessBy}` : ""}.
                    </p>
                  ) : (
                    <span />
                  )}
                  <button
                    type="button"
                    onClick={() => void reloadWorkspace()}
                    className="rounded border border-teal-800 px-2 py-1 text-[10px] font-semibold text-teal-100/80 hover:bg-teal-950"
                  >
                    Refresh support requests
                  </button>
                </div>
                {supportStatusRequest && (
                  <div className="space-y-2 rounded border border-amber-800 bg-amber-950/20 p-3">
                    <p className="text-xs text-amber-100">
                      Support requested a status change for{" "}
                      <span className="font-semibold">{supportStatusRequest.applicationName}</span>{" "}
                      to{" "}
                      <span className="capitalize">
                        {supportStatusRequest.nextStatus.replace(/_/g, " ")}
                      </span>
                      . Nothing changes until you approve it.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={settlingSupportRequest}
                        onClick={() => void settleSupportStatusRequest(true)}
                        className="rounded bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-500 disabled:opacity-50"
                      >
                        {settlingSupportRequest ? "Saving…" : "Approve status change"}
                      </button>
                      <button
                        type="button"
                        disabled={settlingSupportRequest}
                        onClick={() => void settleSupportStatusRequest(false)}
                        className="rounded border border-teal-700 px-3 py-1.5 text-xs font-semibold text-teal-100 hover:bg-teal-950 disabled:opacity-50"
                      >
                        Dismiss
                      </button>
                    </div>
                    <p className="text-[10px] text-amber-200/70">
                      The request was sent by {supportStatusRequest.requestedBy} on{" "}
                      {new Date(supportStatusRequest.requestedAt).toLocaleString()}. The normal
                      status rules still apply when you approve.
                    </p>
                  </div>
                )}
                {supportStatus && (
                  <p
                    role={supportStatus.kind === "error" ? "alert" : "status"}
                    className={`rounded border px-3 py-2 text-xs ${supportStatus.kind === "error" ? "border-red-800 text-red-300" : "border-teal-800 text-teal-200"}`}
                  >
                    {supportStatus.text}
                  </p>
                )}
                {/* The support console is the owner's tool. A client never sees
                    it in their own settings. */}
                {ownerOnly && (
                  <div className="border-t border-teal-800 pt-4">
                    <h4 className="text-sm font-bold">Helping a client?</h4>
                    <p className="mt-1 text-xs text-teal-200/70">
                      Open parts of a client&apos;s account with their permission. Vault files stay
                      private. You need the client&apos;s sign-in email and an active access grant
                      from them.
                    </p>
                    <button
                      type="button"
                      disabled={!userSession}
                      onClick={() => setShowSupportConsole(true)}
                      className="mt-3 rounded border border-teal-300 bg-teal-50 px-3 py-2 text-xs font-bold text-teal-900 hover:bg-teal-100 disabled:opacity-50"
                    >
                      Open support view
                    </button>
                  </div>
                )}
              </section>
            </details>

            <details className="max-w-2xl rounded-lg border border-teal-800 bg-[#0b3d3a]">
              <summary className="cursor-pointer p-4 text-sm font-bold">Password</summary>
              <form
                className="space-y-4 p-4 pt-0"
                onSubmit={(event) => {
                  event.preventDefault();
                  void savePassword();
                }}
              >
                <p className="text-xs text-teal-200/70">
                  Set a new password for {userSession?.user.email ?? "your account"}. You stay
                  signed in on this device.
                </p>
                <label className="block space-y-1 text-xs">
                  <span>New password</span>
                  <input
                    type="password"
                    minLength={6}
                    required
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                    className="w-full rounded border border-teal-800 bg-[#062e2f] px-3 py-2 text-sm"
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  <span>Confirm new password</span>
                  <input
                    type="password"
                    minLength={6}
                    required
                    autoComplete="new-password"
                    value={confirmNewPassword}
                    onChange={(event) => setConfirmNewPassword(event.target.value)}
                    className="w-full rounded border border-teal-800 bg-[#062e2f] px-3 py-2 text-sm"
                  />
                </label>
                <Button type="submit" disabled={savingPassword || !userSession}>
                  {savingPassword ? "Updating…" : "Update password"}
                </Button>
                {passwordStatus && (
                  <p
                    role={passwordStatus.kind === "error" ? "alert" : "status"}
                    className={`rounded border px-3 py-2 text-xs ${passwordStatus.kind === "error" ? "border-red-800 text-red-400" : "border-teal-800 text-teal-300"}`}
                  >
                    {passwordStatus.text}
                  </p>
                )}
                {!userSession && (
                  <p className="text-xs text-amber-600">Sign in to change your password.</p>
                )}
              </form>
            </details>

            <PhoneRemindersPanel items={deadlineOverview.items} />

            <DeleteAccountPanel email={userSession?.user.email ?? undefined} />
          </section>

          {pendingVaultDelete && (
            <VaultDeleteDialog
              fileName={pendingVaultDelete.name}
              deleting={deletingVaultId === pendingVaultDelete.id}
              onCancel={() => setPendingVaultDelete(null)}
              onConfirm={() => void deleteDocument(pendingVaultDelete)}
            />
          )}
          <DocumentViewer
            doc={viewing}
            slotOptions={vaultSlotOptions}
            onClose={() => setViewing(null)}
            onSaved={(id, update) => {
              const apply = (doc: VaultDocument) => {
                if (doc.id !== id) return doc;
                const { categoryTag, ...rest } = update;
                const next = { ...doc, ...rest };
                if (categoryTag === null) delete next.categoryTag;
                else if (categoryTag !== undefined) next.categoryTag = categoryTag;
                return next;
              };
              setVaultDocs((current) => current.map(apply));
              setViewing((current) => (current ? apply(current) : current));
            }}
          />
        </div>
      </main>
      {showSupportConsole && <SupportConsole onClose={() => setShowSupportConsole(false)} />}
      {pendingIntake && (
        <DocumentIntakeDialog
          key={pendingIntake.id}
          request={pendingIntake}
          onClose={finishVaultIntake}
        />
      )}
      {studioOpen && selectedGrant && (
        <ProposalStudio
          grant={selectedGrant}
          {...(activeProposal?.generatedContent.trim()
            ? {
                savedDraft: {
                  applicationId: activeProposal.id,
                  narrative: activeProposal.generatedContent,
                },
              }
            : {})}
          {...(grantUserId ? { ownerId: grantUserId } : {})}
          {...(activeProposal ? { applicationStatus: activeProposal.status } : {})}
          {...(activeProposal?.confirmation
            ? { applicationConfirmation: activeProposal.confirmation }
            : {})}
          {...(studioInitialView ? { initialView: studioInitialView } : {})}
          voiceCalibrated={!!voiceProfile}
          businessFactsText={businessFactLines(businessAnswers).join("\n")}
          availableEvidenceIds={[
            ...vaultDocs.flatMap((doc) =>
              [doc.slotKey, doc.categoryTag].filter((value): value is string => !!value),
            ),
            ...(profileEin ? ["ein"] : []),
          ]}
          vaultAttachments={vaultDocs.flatMap((doc) =>
            doc.storagePath ? [{ fileName: doc.name, storagePath: doc.storagePath }] : [],
          )}
          applicant={{
            ...(settingsName.trim() ? { name: settingsName.trim() } : {}),
            ...(intake?.project_name ? { projectName: intake.project_name } : {}),
            ...(settingsEmail.trim() ? { email: settingsEmail.trim() } : {}),
            ...(settingsPhone.trim() ? { phone: settingsPhone.trim() } : {}),
            ...(intake?.entity_type ? { entityType: intake.entity_type } : {}),
            ...(intake?.industry ? { industry: intake.industry } : {}),
            ...(intake?.sector_code ? { sector: sectorName(intake.sector_code) } : {}),
            ...(intake?.lifecycle_stage ? { lifecycleStage: intake.lifecycle_stage } : {}),
            ...(intake?.location ? { location: intake.location } : {}),
            ...(settingsCounty ? { county: settingsCounty } : {}),
            ...(settingsStateCode ? { state: settingsStateCode } : {}),
            ...(intake?.funding_goal ? { fundingGoal: intake.funding_goal } : {}),
            ...(intake?.funding_purpose ? { fundingPurpose: intake.funding_purpose } : {}),
            ...(intake?.demographics?.length ? { demographics: intake.demographics } : {}),
          }}
          onClose={() => setStudioOpen(false)}
          onSaved={() => void reloadWorkspace()}
          onAskMissingDetails={askCopilotAboutBudgetLine}
        />
      )}
      {noticeTarget ? (
        <GrantNoticeDialog
          target={noticeTarget}
          onClose={() => setNoticeTarget(null)}
          onStartProposal={(grant) => {
            setNoticeTarget(null);
            void handleDraftProposal(grant);
          }}
          onOpenGrants={() => {
            setNoticeTarget(null);
            setCockpitView("Grants");
          }}
          onOpenTracker={() => {
            setNoticeTarget(null);
            setCockpitView("Tracker");
          }}
        />
      ) : null}
      <CopilotDrawer
        isAuthenticated={!!userSession}
        onSignIn={() => setShowAuth(true)}
        activePage={viewLabel(cockpitView)}
        activeGrant={selectedGrant ?? undefined}
        initialQuestion={copilotQuestion}
        onUploadFile={(file) => uploadVaultFile(file, { source: "spark" })}
        open={starkOpen}
        onOpenChange={setStarkOpen}
        hideTrigger
        onReplyComplete={() => void reloadWorkspace()}
        onActionComplete={(action: Exclude<CopilotAction, { type: "none" }>) => {
          if (action.type === "add_budget_equipment_item") {
            setCockpitView("Budget");
            setIncomingBudgetLine((current) => ({
              id: (current?.id ?? 0) + 1,
              vendor: action.vendor,
              quantity: action.quantity,
              unitCost: action.unitCost,
              priceLink: action.priceLink,
              priceSource: action.priceSource,
              ...(action.purpose ? { purpose: action.purpose } : {}),
              ...(action.milestone ? { milestone: action.milestone } : {}),
            }));
            setStatusMessage(`Added ${action.itemName} to your Budget worksheet.`);
            return;
          }
          if (action.type === "search_grants" || action.type === "analyze_guidelines")
            setCockpitView("Grants");
          if (action.type === "start_grant_playbook") {
            setCockpitView("Tracker");
            setStatusMessage("Stark added the grant to your tracker and opened its playbook.");
            void handleDraftProposal({
              id: action.grantId,
              title: action.title,
              funder: action.funder,
              amount: action.amount,
              fit: "",
              tier: "",
              categoryCode: selectedSector,
              eligibilityReason: "",
              deadline: "",
              ...(action.guidelinesUrl ? { guidelinesUrl: action.guidelinesUrl } : {}),
              ...(action.portalUrl
                ? { portalUrl: action.portalUrl, officialUrl: action.portalUrl }
                : {}),
            });
            void reloadWorkspace();
            return;
          }
          if (
            action.type === "save_application" ||
            action.type === "update_application_status" ||
            action.type === "remove_application"
          )
            setCockpitView("Tracker");
          if (action.type === "add_budget_line_item" || action.type === "update_vault_document")
            setCockpitView("Vault");
          if (
            (action.type === "delete_vault_file" || action.type === "update_vault_document") &&
            viewing?.id === action.documentId
          )
            setViewing(null);
          setStatusMessage("Stark finished the action and saved it.");
          void reloadWorkspace();
        }}
      />
    </div>
  );
}

function ReadinessItem({ label, ready }: { label: string; ready: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2 text-xs">
      <span className="text-slate-700">{label}</span>
      <span className={ready ? "text-sage" : "text-clay"}>{ready ? "✓" : "!"}</span>
    </div>
  );
}
