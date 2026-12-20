import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SearchX, SlidersHorizontal, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  isBusinessRelevantFederalListing,
  isNonCompetitiveFederalNotice,
} from "@/lib/grants/federal-relevance";
import {
  fetchSiteGrantRows,
  siteGrantEntityType,
  siteGrantsQuery,
  todayIso,
} from "@/lib/grants/site-grants-query";
import {
  searchLiveGrants,
  searchSbirSolicitations,
  getGrantDetail,
  summarizeGrant,
  auditGrantFit,
  getMultiPoolRegistry,
} from "@/lib/grants-gov/grants.functions";
import {
  ELIGIBILITY_OPTIONS,
  entityMode,
  eligibilityCodesFor,
  scoutKeywords,
  scoutCategories,
  formatMoney,
  isOtherCityOnly,
  isOtherStateOnly,
  parseLocation,
  stateFromLocation,
  stateCodeFromLocation,
  isLastChance,
  grantAwardScaleSignals,
  matchesAmount,
  type LiveGrant,
} from "@/lib/grants-gov/rules";
import { OFFICIAL_SECTORS, vaultSlotLabel, type UnifiedGrant } from "@/lib/grants";
import { documentAdvice, documentsAwayNote } from "@/lib/grants/document-advice";
import { einLabel, grantNeeds, type GrantNeeds } from "@/lib/grants/grant-needs";
import { grantAmountLabel } from "@/lib/grants/catalog-display";
import { grantMatchesLocation } from "@/lib/grants/geography";
import { isDraftableGrant } from "@/lib/grants/draftable";
import { directoryPrograms } from "@/lib/grants/directory";
import { mergeGrantSources } from "@/lib/grants/merge-sources";
import {
  isActionableGrant,
  isNonDilutiveGrant,
  isNonDilutiveListing,
  isProgramDirectoryGrant,
} from "@/lib/grants/feed-policy";
import { filterProgramDirectories, partitionDirectoriesByFit } from "@/lib/grants/directory-filter";
import { matchesPoolFilters, poolDaysLeft } from "@/lib/grants/feed-filters";
import { visibleSamTextLines } from "@/lib/grants/sam-registration";
import { mapSiteGrantsForFeed, type SiteGrantRow } from "@/lib/grants/site-grant-mapping";
import { hasIndustryTopics, industryTopicTerms } from "@/lib/grants/topic-search";
import { stateFundingPortals } from "@/lib/grants/sources/state-portals";
import { sbirToUnifiedGrant, shouldSearchSbirSolicitations } from "@/lib/grants-gov/sbir";
import {
  scoreGrantOpportunity,
  scoringInputFromLiveGrant,
  scoringInputFromUnifiedGrant,
  MAX_FIT_SCORE,
  type GrantScoringEvidence,
  type GrantScoringProfile,
  type GrantScore,
} from "@/lib/grants-gov/scoring";
import { createGrantIssueUrl } from "@/lib/grant-feedback";
import { describeFetchTime } from "@/lib/grants/freshness";
import {
  applicantFactsFromQuiz,
  applicantRequirementWarnings,
  detectApplicantRequirements,
} from "@/lib/grants-gov/applicant-requirements";
import { loadQuizAnswers } from "@/lib/quiz/storage";
import { rankByTopicalRelevance } from "@/lib/grants-gov/relevance";
import { summarizeMatchEvidence } from "@/lib/grants/match-evidence";
import {
  buildProvenanceMap,
  CURATED_PROVENANCE_NOTE,
  liveProvenanceNote,
  type GrantProvenanceSource,
} from "@/lib/grants/provenance";
import {
  hiddenGrantIds,
  hideGrant,
  loadHiddenGrants,
  restoreGrant,
  saveHiddenGrants,
  setHiddenGrantFeedback,
  type HiddenGrant,
  type HiddenReason,
} from "@/lib/grants/hidden";
import {
  FIT_FEEDBACK_CHOICES,
  fitFeedbackLabel,
  isGrantDemotedByFeedback,
  type FitFeedbackReason,
  type FitFeedbackSignal,
} from "@/lib/grants/fit-feedback";
import { getGrantFitSignals } from "@/lib/grants/fit-feedback.functions";
import type { AppliedGrant } from "@/lib/grants/applied";
import { trackLovableEvent } from "@/lib/lovable-error-reporting";
import { SamRegistrationCheck } from "@/components/autogrant/SamRegistrationCheck";
import { SAM_REGISTRATION_UI_VISIBLE } from "@/lib/grants/sam-registration";
import { FunderResearchLinks } from "@/components/autogrant/FunderResearchLinks";
import { useSavedGrants } from "@/hooks/useSavedGrants";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { EmptyState } from "./EmptyState";
import { ApplicationRequirementsPreview } from "./ApplicationRequirementsPreview";
import {
  classifyOpportunity,
  costShareObligation,
  goNoGoDecision,
  step2ListingFromGrant,
} from "@/lib/grants/step2-verdict";

type Detail = Awaited<ReturnType<typeof getGrantDetail>>;
type SiteGrantsClient = {
  from(table: "site_grants"): {
    select(columns: "*"): PromiseLike<{
      data: SiteGrantRow[] | null;
      error: { message: string } | null;
    }>;
  };
};
const siteGrantsClient = supabase as unknown as SiteGrantsClient;

const DEADLINES = [
  { value: "any", label: "Any deadline" },
  { value: "last", label: "Last Chance (2–7 days)" },
  { value: "30", label: "Closing within 30 days" },
  { value: "90", label: "Closing within 90 days" },
];

const NO_APPLIED_GRANTS: readonly AppliedGrant[] = [];

/**
 * A topical page is a supplement, not a second full directory: enough rows to
 * put the applicant's sector in the feed, small enough to stay one cheap query.
 */
const TOPIC_ROW_BUDGET = 400;

export function LiveGrantsFeed({
  signedIn,
  drafting,
  onDraft,
  onTopMatch,
  enabled = true,
  profile,
  evidence = [],
  hiddenScope,
  appliedGrants = NO_APPLIED_GRANTS,
  showAdvancedCompliance = true,
}: {
  signedIn: boolean;
  drafting: boolean;
  /** Called with the first ranked directory match, so another view can offer it. */
  onTopMatch?: (grant: UnifiedGrant) => void;
  enabled?: boolean;
  onDraft: (g: LiveGrant | UnifiedGrant) => void;
  profile?:
    | (Omit<GrantScoringProfile, "sectorCode"> & {
        sector: string;
        problemStatement?: string;
        solutionArchitecture?: string;
      })
    | undefined;
  evidence?: readonly GrantScoringEvidence[];
  /** Signed-in user id, so hidden decisions do not leak between accounts. */
  hiddenScope?: string | undefined;
  /** Applications the applicant already sent recently; hidden without a click. */
  appliedGrants?: readonly AppliedGrant[] | undefined;
  showAdvancedCompliance?: boolean;
}) {
  const userState = stateFromLocation(profile?.location ?? "");
  const userCity = parseLocation(profile?.location ?? "").city;
  const registryStateCode = stateCodeFromLocation(profile?.location ?? "");
  const statePortal = stateFundingPortals.find((portal) => portal.stateCode === registryStateCode);
  const [keyword, setKeyword] = useState("");
  /** A search with no word cannot run, so the field shakes once. */
  const [searchShake, setSearchShake] = useState(false);
  const keywordRef = useRef("");
  const mode = entityMode(profile?.entityType ?? "");
  const hasProfile = profile !== undefined;
  const profileIndustry = profile?.industry ?? "";
  const profilePurpose = profile?.fundingPurpose ?? "";
  // Citizenship and age come from the quiz; the profile has no column for them.
  const applicantFacts = useMemo(() => applicantFactsFromQuiz(loadQuizAnswers()), [profile]);
  const profileEntityType = profile?.entityType ?? "";
  const profileProblem = profile?.problemStatement ?? "";
  const profileSolution = profile?.solutionArchitecture ?? "";
  const scout = useMemo(
    () =>
      hasProfile
        ? scoutKeywords({
            projectName: profile?.projectName,
            industry: profileIndustry,
            fundingPurpose: profilePurpose,
            entityType: profileEntityType,
            problemStatement: profileProblem,
            solutionArchitecture: profileSolution,
            businessStory: profile?.businessStory,
            fundingGoal: profile?.fundingGoal,
            demographics: profile?.demographics,
          })
        : [],
    [
      hasProfile,
      profile?.projectName,
      profileIndustry,
      profilePurpose,
      profileEntityType,
      profileProblem,
      profileSolution,
      profile?.businessStory,
      profile?.fundingGoal,
      profile?.demographics,
    ],
  );
  const [category, setCategory] = useState(
    profile ? scoutCategories(profile.sector, profile.industry) : "BC",
  );
  const [eligibility, setEligibility] = useState(eligibilityCodesFor(mode));
  const [fit, setFit] = useState<Awaited<ReturnType<typeof auditGrantFit>> | null>(null);
  const [noticeAudits, setNoticeAudits] = useState<
    Record<string, NonNullable<Awaited<ReturnType<typeof auditGrantFit>>>>
  >({});
  const noticeAuditAttempted = useRef(new Set<string>());
  const noticeAuditQueue = useRef<UnifiedGrant[]>([]);
  const noticeAuditRunning = useRef(false);
  const noticeAuditMounted = useRef(true);
  const [noticeAuditTick, setNoticeAuditTick] = useState(0);
  const [auditing, setAuditing] = useState(false);
  const [fitErr, setFitErr] = useState("");
  const [localOnly, setLocalOnly] = useState(true);
  const [seeded, setSeeded] = useState(false);
  useEffect(() => {
    if (seeded || !profile || (!profile.sector && !profile.industry)) return;
    setSeeded(true);
    setCategory(scoutCategories(profile.sector, profile.industry));
    setEligibility(eligibilityCodesFor(entityMode(profile.entityType)));
  }, [profile, seeded]);
  const [deadline, setDeadline] = useState("any");
  const [minAmt, setMinAmt] = useState("");
  const [maxAmt, setMaxAmt] = useState("");
  const [awardScaleOnly, setAwardScaleOnly] = useState(false);
  const [tierFilter, setTierFilter] = useState<
    "All" | "Federal" | "State" | "Local" | "Corporate" | "Foundation"
  >("All");
  const includeFederal = tierFilter === "All" || tierFilter === "Federal";
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [grants, setGrants] = useState<LiveGrant[]>([]);
  const [loading, setLoading] = useState(false);
  const [fetchedAt, setFetchedAt] = useState<Date | null>(null);
  const [provenance, setProvenance] = useState<Map<string, GrantProvenanceSource>>(new Map());
  const scopeKey = hiddenScope ?? "device";
  const [hiddenState, setHiddenState] = useState(() => ({
    scope: scopeKey,
    entries: loadHiddenGrants({ scope: hiddenScope }),
  }));
  const hidden = useMemo(
    () => (hiddenState.scope === scopeKey ? hiddenState.entries : []),
    [hiddenState, scopeKey],
  );
  const { saved, savedIds, toggle: toggleSaved, storageBlocked } = useSavedGrants(hiddenScope);
  const [savedOnly, setSavedOnly] = useState(false);
  const [showAllHidden, setShowAllHidden] = useState(false);
  const [freshnessNow, setFreshnessNow] = useState(() => new Date());
  const [error, setError] = useState("");
  const [open, setOpen] = useState<LiveGrant | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailErr, setDetailErr] = useState("");
  const [summary, setSummary] = useState("");
  const [summarizing, setSummarizing] = useState(false);
  const [poolGrants, setPoolGrants] = useState<UnifiedGrant[]>([]);
  const [siteGrants, setSiteGrants] = useState<UnifiedGrant[]>([]);
  const [sbirGrants, setSbirGrants] = useState<UnifiedGrant[]>([]);
  const [sbirError, setSbirError] = useState("");
  const [poolError, setPoolError] = useState("");
  const [fitSignals, setFitSignals] = useState<Record<string, FitFeedbackSignal>>({});
  const [fitFeedbackTarget, setFitFeedbackTarget] = useState<{
    id: string;
    title: string;
  } | null>(null);
  const fitFeedbackSector = profile ? scoutCategories(profile.sector, profileIndustry) : "";

  const matchingPoolGrants = useMemo(() => {
    // Directory rows and registry programs are only listed when AutoGrant can
    // carry them from listing to a packaged application.
    // The checked directory is read here too. The feed used to show only the
    // database copy, so a programme added to the file stayed invisible to a
    // signed-in founder until a separate sync ran. Rows already in the database
    // win on id, and the file fills the rest.
    const curated = [...siteGrants, ...poolGrants, ...directoryPrograms].filter(isDraftableGrant);
    // Database rows come first, so they win on id. A row deleted from the
    // database stays out because its id is in removed-grants.json.
    return mergeGrantSources([curated, sbirGrants]).filter(isNonDilutiveGrant);
  }, [siteGrants, poolGrants, sbirGrants]);

  useEffect(() => {
    let active = true;
    const entity = siteGrantEntityType(profile?.entityType);
    const topics = industryTopicTerms(
      profile?.industry,
      profile?.sector,
      profile?.problemStatement,
      profile?.businessStory,
    );
    // Narrow in Postgres first: the applicant's state plus national programs,
    // and only programs that have not already closed. Scoring still happens in
    // memory, but over a page instead of the whole directory.
    const baseFilter = {
      state: registryStateCode,
      today: todayIso(),
      ...(entity ? { entity } : {}),
    };
    const load = (filter: typeof baseFilter, maxRows?: number) =>
      fetchSiteGrantRows<SiteGrantRow>(
        (plan) => siteGrantsQuery<SiteGrantRow>(siteGrantsClient, plan),
        filter,
        maxRows,
      );

    void (async () => {
      // Two doors into the same directory. The chronological page stops at the
      // row budget, and a software program closing later than 2,000 others used
      // to fall outside it. A second, topic-scoped page asks the table for the
      // applicant's own sector first, so those rows are in the feed regardless
      // of where their deadline lands.
      const topicalFilter = hasIndustryTopics(topics)
        ? { ...baseFilter, topics: topics.topics, naicsCodes: topics.naicsCodes }
        : null;
      const [topical, chronological] = await Promise.all([
        topicalFilter
          ? load(topicalFilter, TOPIC_ROW_BUDGET).catch(() => null)
          : Promise.resolve(null),
        load(baseFilter),
      ]);
      if (!active) return;

      const seen = new Set<string>();
      const rows: SiteGrantRow[] = [];
      for (const row of [...(topical?.rows ?? []), ...chronological.rows]) {
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        rows.push(row);
      }

      const profileText = [
        profile?.industry,
        profile?.businessStory,
        profile?.sector,
        profile?.problemStatement,
        profile?.solutionArchitecture,
        profile?.projectName,
        profile?.fundingPurpose,
      ]
        .filter(Boolean)
        .join(" ");
      setSiteGrants(
        mapSiteGrantsForFeed(rows)
          // A federal notice has to be a competition and name the founder's own
          // work. A walrus study or a single-source notice is not a match.
          .filter(
            (grant) =>
              grant.grantTier !== "Federal" ||
              isBusinessRelevantFederalListing(grant.title, grant.summaryText, profileText),
          )
          .filter((grant) => grantMatchesLocation(grant, profile?.location ?? ""))
          .filter((grant) => !isOtherCityOnly(grant.title, profile?.location ?? "")),
      );
      if (chronological.truncated)
        setPoolError(
          (prev) =>
            prev ||
            "Showing the first 2,000 state and national programs. Narrow the filters to see the rest.",
        );
    })().catch((cause: unknown) => {
      if (!active) return;
      setSiteGrants([]);
      setPoolError(
        (prev) =>
          prev ||
          (cause instanceof Error ? cause.message : "Could not load the program directory."),
      );
    });

    return () => {
      active = false;
    };
  }, [
    registryStateCode,
    profile?.location,
    profile?.industry,
    profile?.businessStory,
    profile?.sector,
    profile?.problemStatement,
    profile?.solutionArchitecture,
    profile?.projectName,
    profile?.fundingPurpose,
  ]);

  useEffect(() => {
    let active = true;
    void getMultiPoolRegistry({
      data: {
        state: registryStateCode,
        location: profile?.location ?? "",
        lifecycleStage: profile?.lifecycleStage ?? "",
      },
    })
      .then((result) => {
        if (!active) return;
        setPoolGrants([
          ...(result.pools["State"] ?? []),
          ...(result.pools["Local"] ?? []),
          ...(result.pools["Corporate"] ?? []),
          ...(result.pools["Foundation"] ?? []),
        ]);
        setPoolError("");
      })
      .catch((e) => {
        if (!active) return;
        setPoolGrants([]);
        setPoolError(e instanceof Error ? e.message : "Could not load the program directory.");
      });
    return () => {
      active = false;
    };
  }, [signedIn, registryStateCode, profile?.location, profile?.lifecycleStage]);

  const run = useCallback(
    async (keywords?: string[]) => {
      if (!signedIn) return;
      setLoading(true);
      setError("");
      setSbirGrants([]);
      setSbirError("");
      try {
        const searchKeywords =
          keywords ?? (keywordRef.current.trim() ? [keywordRef.current.trim()] : scout);
        const shouldSearchSbir = shouldSearchSbirSolicitations(
          profile?.sector ?? "",
          profileIndustry,
          searchKeywords,
        );
        const [r, sbirResult] = await Promise.all([
          searchLiveGrants({
            data: {
              keywords: searchKeywords,
              category,
              eligibility,
              entityType: profileEntityType,
              lifecycleStage: profile?.lifecycleStage ?? "",
              location: profile?.location ?? "",
              includeFederal,
            },
          }),
          shouldSearchSbir
            ? searchSbirSolicitations({
                data: {
                  keyword: searchKeywords[0] ?? "",
                  openOnly: true,
                  includeFederal,
                },
              })
                .then(({ solicitations }) => ({
                  grants: solicitations
                    .map((solicitation) => sbirToUnifiedGrant(solicitation))
                    .filter((grant): grant is UnifiedGrant => grant !== null)
                    .filter(isNonDilutiveGrant),
                  error: "",
                }))
                .catch((cause) => ({
                  grants: [],
                  error: cause instanceof Error ? cause.message : "SBIR.gov search failed.",
                }))
            : Promise.resolve({ grants: [], error: "" }),
        ]);
        const liveProfileText = [
          profile?.industry,
          profile?.businessStory,
          profile?.sector,
          profile?.problemStatement,
          profile?.solutionArchitecture,
          profile?.projectName,
          profile?.fundingPurpose,
        ]
          .filter(Boolean)
          .join(" ");
        setGrants(
          r.grants
            .filter((grant) => !isNonCompetitiveFederalNotice(grant.title, grant.description))
            .filter((grant) =>
              isNonDilutiveListing(
                grant.title,
                grant.description,
                grant.eligibilityNotes,
                (grant.eligibility ?? []).join(" "),
              ),
            )
            .filter((grant) =>
              isBusinessRelevantFederalListing(grant.title, grant.description, liveProfileText),
            ),
        );
        setSbirGrants(sbirResult.grants);
        setSbirError(sbirResult.error);
        setProvenance(buildProvenanceMap(r.grants, sbirResult.grants));
        setFetchedAt(new Date());
      } catch (e) {
        setError(e instanceof Error ? e.message : "Search failed.");
      } finally {
        setLoading(false);
      }
    },
    [
      signedIn,
      scout,
      category,
      eligibility,
      profileEntityType,
      profile?.sector,
      profile?.lifecycleStage,
      profile?.location,
      profile?.industry,
      profile?.businessStory,
      profile?.problemStatement,
      profile?.solutionArchitecture,
      profile?.projectName,
      profile?.fundingPurpose,
      profileIndustry,
      includeFederal,
    ],
  );
  useEffect(() => {
    void run();
  }, [run]);

  // Repeated "Not a fit" reasons from other founders lower the rank of a poor
  // fit for the same sector. The feed still works if this read is unavailable.
  useEffect(() => {
    if (!signedIn) return;
    let active = true;
    void getGrantFitSignals()
      .then((result) => {
        if (!active || !result?.ok) return;
        setFitSignals(Object.fromEntries(result.signals.map((signal) => [signal.grantId, signal])));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [signedIn]);

  useEffect(() => {
    if (!fetchedAt) return;
    setFreshnessNow(new Date());
    const timer = window.setInterval(() => setFreshnessNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, [fetchedAt]);

  useEffect(() => {
    if (hiddenState.scope !== scopeKey) return;
    saveHiddenGrants(hiddenState.entries, { scope: hiddenScope });
  }, [hiddenState, scopeKey, hiddenScope]);

  useEffect(() => {
    if (hiddenState.scope === scopeKey) return;
    setHiddenState({ scope: scopeKey, entries: loadHiddenGrants({ scope: hiddenScope }) });
  }, [hiddenState.scope, scopeKey, hiddenScope]);

  // Removing the last saved item in the tracker cannot leave the feed stuck on
  // an empty saved-only view with no way back.
  useEffect(() => {
    if (savedOnly && saved.length === 0) setSavedOnly(false);
  }, [savedOnly, saved.length]);

  const scoreById = useMemo(() => {
    if (!profile) return new Map<string, GrantScore>();
    const scoringProfile = {
      ...profile,
      sectorCode: profile.sector,
      ...(profile.problemStatement === undefined
        ? {}
        : { problemStatement: profile.problemStatement }),
      ...(profile.solutionArchitecture === undefined
        ? {}
        : { solutionArchitecture: profile.solutionArchitecture }),
    };
    return new Map(
      [...grants, ...matchingPoolGrants].map((grant) => {
        const opportunity =
          "agency" in grant
            ? scoringInputFromLiveGrant(grant)
            : scoringInputFromUnifiedGrant(grant);
        return [
          grant.id,
          scoreGrantOpportunity({ opportunity, profile: scoringProfile, evidence }),
        ] as const;
      }),
    );
  }, [grants, matchingPoolGrants, profile, evidence]);

  useEffect(() => {
    noticeAuditMounted.current = true;
    return () => {
      noticeAuditMounted.current = false;
    };
  }, []);

  const appliedById = useMemo(
    () => new Map(appliedGrants.map((grant) => [grant.id, grant] as const)),
    [appliedGrants],
  );
  const suppressedIds = useMemo(
    () => new Set([...hiddenGrantIds(hidden), ...appliedById.keys()]),
    [hidden, appliedById],
  );
  const manualHidden = useMemo(
    () => hidden.filter((entry) => !appliedById.has(entry.id)),
    [hidden, appliedById],
  );

  const shown = useMemo(
    () =>
      grants
        .filter((g) => {
          if (suppressedIds.has(g.id)) return false;
          if (savedOnly && !savedIds.has(g.id)) return false;
          if (!scoreById.get(g.id)?.eligible) return false;
          if (tierFilter !== "All" && tierFilter !== "Federal") return false;
          if (deadline === "last" && !isLastChance(g.daysLeft)) return false;
          if (
            (deadline === "30" || deadline === "90") &&
            (g.daysLeft === null || g.daysLeft > Number(deadline))
          ) {
            return false;
          }
          if (awardScaleOnly && grantAwardScaleSignals(g).length === 0) return false;
          if (
            localOnly &&
            g.geographicRestriction !== "national" &&
            (isOtherStateOnly(g.title, userState) || isOtherCityOnly(g.title, profile?.location))
          ) {
            return false;
          }
          return matchesAmount(g, Number(minAmt) || 0, Number(maxAmt) || 0);
        })
        .sort((a, b) => (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999)),
    [
      grants,
      deadline,
      awardScaleOnly,
      minAmt,
      maxAmt,
      localOnly,
      userState,
      profile?.location,
      scoreById,
      suppressedIds,
      savedIds,
      savedOnly,
      tierFilter,
    ],
  );

  const todayDate = todayIso();
  const eligiblePoolGrants = matchingPoolGrants.filter((grant) => {
    const score = scoreById.get(grant.id);
    if (suppressedIds.has(grant.id)) return false;
    if (savedOnly && !savedIds.has(grant.id)) return false;
    if (!isActionableGrant(grant, score?.eligible === true)) return false;
    // Every visible control acts on every source, not only on federal results.
    // Keyword, sector, eligibility, award and deadline used to leave pool cards
    // untouched, so a filter could show the same list after a change.
    if (
      !matchesPoolFilters(grant, {
        keyword,
        category,
        eligibility,
        minAmt: Number(minAmt) || 0,
        maxAmt: Number(maxAmt) || 0,
        deadline,
        awardScaleOnly,
        todayIso: todayDate,
      })
    ) {
      return false;
    }
    if (tierFilter === "All") return true;
    const tier =
      grant.grantTier ??
      (grant.poolTier === "state_territory"
        ? "State"
        : grant.poolTier === "corporate_diversity"
          ? "Corporate"
          : "Foundation");
    return tier === tierFilter;
  });

  // Eligibility says who may apply; relevance says whether the money is for
  // this work. Ranking by fit alone put coral-reef and drug-research NOFOs
  // beside software programs at the same score.
  const allEligibleGrants = rankByTopicalRelevance([...shown, ...eligiblePoolGrants], {
    // The saved industry ranks first. The founder's own story breaks ties inside
    // the same bucket, so it helps find grants without outranking the trade.
    profileText: profileIndustry.trim() || profilePurpose,
    ...(profile?.businessStory?.trim() ? { storyText: profile.businessStory.trim() } : {}),
    target: (grant) => {
      const extra = grant as {
        categories?: readonly string[] | null;
        naicsCodes?: readonly string[] | null;
        description?: string | null;
      };
      return {
        title: grant.title,
        categories: extra.categories ?? null,
        naicsCodes: extra.naicsCodes ?? null,
        description: extra.description ?? null,
      };
    },
    fitScore: (grant) => scoreById.get(grant.id)?.fitScore,
    daysLeft: (grant) => ("daysLeft" in grant ? grant.daysLeft : undefined),
    demoted: (grant) => {
      const signal = fitSignals[grant.id];
      return signal ? isGrantDemotedByFeedback(signal, fitFeedbackSector) : false;
    },
  }).filter((grant) => {
    // A grant the founder is not eligible for stays off the feed. A grant that
    // needs one or two missing documents is a caution, so it stays visible and
    // names those documents on the card.
    const noticeAudit = noticeAudits[grant.id];
    const decision = goNoGoDecision({
      listing: step2ListingFromGrant(grant),
      score: scoreById.get(grant.id),
      ...(noticeAudit?.playbookEvaluation
        ? { playbookEvaluation: noticeAudit.playbookEvaluation }
        : {}),
    });
    return decision.verdict !== "NO_GO";
  });

  // Every shown active card gets its own notice playbook check in the background,
  // so the card verdict uses the grant's own rules and not just the listing text.
  // Only the visible card list is queued; opening any other card runs the same
  // audit on demand. The queue lives in refs so a state update from one result
  // does not cancel the other workers.
  useEffect(() => {
    if (!signedIn || !profile) return;
    for (const grant of allEligibleGrants.slice(0, 12)) {
      if (noticeAuditAttempted.current.has(grant.id)) continue;
      noticeAuditAttempted.current.add(grant.id);
      noticeAuditQueue.current.push(grant as UnifiedGrant);
    }
    if (noticeAuditRunning.current || noticeAuditQueue.current.length === 0) return;
    noticeAuditRunning.current = true;
    const worker = async () => {
      while (noticeAuditQueue.current.length > 0) {
        const grant = noticeAuditQueue.current.shift();
        if (!grant) return;
        try {
          const result = await auditGrantFit({ data: { id: grant.id, title: grant.title } });
          if (noticeAuditMounted.current && result) {
            setNoticeAudits((previous) => ({ ...previous, [grant.id]: result }));
          }
        } catch {
          // A grant whose notice cannot be checked keeps its listing-only card.
        }
      }
    };
    void Promise.all([worker(), worker(), worker()]).finally(() => {
      noticeAuditRunning.current = false;
      if (noticeAuditMounted.current) setNoticeAuditTick((tick) => tick + 1);
    });
  }, [signedIn, profile, allEligibleGrants, noticeAuditTick]);

  // Report the match this feed lists first, so the Proposal Studio can offer it
  // in one click instead of sending the applicant back to hunt for it. A ref
  // keeps the effect from firing on every new array identity.
  const topMatchId = allEligibleGrants[0]?.id ?? "";
  const topMatchRef = useRef(allEligibleGrants);
  topMatchRef.current = allEligibleGrants;
  useEffect(() => {
    // Directory rows are what the studio drafts from; a federal Grants.gov result
    // has its own conversion path on the way in.
    const first = topMatchRef.current.find((grant) => !("agency" in grant));
    if (first) onTopMatch?.(first as UnifiedGrant);
  }, [topMatchId, onTopMatch]);

  const programDirectories = filterProgramDirectories(
    matchingPoolGrants
      .filter(isProgramDirectoryGrant)
      .filter((grant) => !savedOnly || savedIds.has(grant.id))
      .filter((grant) =>
        matchesPoolFilters(grant, {
          category,
          eligibility,
          minAmt: Number(minAmt) || 0,
          maxAmt: Number(maxAmt) || 0,
          deadline,
          awardScaleOnly,
          todayIso: todayDate,
        }),
      ),
    { query: keyword, tier: tierFilter },
  );
  // The scorer already knows why a program cannot qualify (no prior federal
  // award, a demographic restriction, a closed or wrong-state program). Those
  // programs stay out of the feed; a non-match is not shown at all.
  const { fitting: fittingDirectories } = partitionDirectoriesByFit(programDirectories, (id) =>
    scoreById.get(id),
  );
  // Step 2 keeps three lists apart: active cash grants, watchlist programs that
  // are closed or open later, and resource directories that are not grants.
  const directoryWatchlist = fittingDirectories.filter(
    (grant) => classifyOpportunity(step2ListingFromGrant(grant)) === "watchlist",
  );
  const resourceDirectories = fittingDirectories.filter(
    (grant) => classifyOpportunity(step2ListingFromGrant(grant)) === "directory",
  );
  const poolWatchlist = matchingPoolGrants.filter((grant) => {
    if (isProgramDirectoryGrant(grant)) return false;
    if (suppressedIds.has(grant.id)) return false;
    if (savedOnly && !savedIds.has(grant.id)) return false;
    if (classifyOpportunity(step2ListingFromGrant(grant)) !== "watchlist") return false;
    if (
      !matchesPoolFilters(grant, {
        keyword,
        category,
        eligibility,
        minAmt: Number(minAmt) || 0,
        maxAmt: Number(maxAmt) || 0,
        deadline,
        awardScaleOnly,
        todayIso: todayDate,
      })
    ) {
      return false;
    }
    if (tierFilter !== "All") {
      const tier =
        grant.grantTier ??
        (grant.poolTier === "state_territory"
          ? "State"
          : grant.poolTier === "corporate_diversity"
            ? "Corporate"
            : "Foundation");
      if (tier !== tierFilter) return false;
    }
    const otherReasons = (scoreById.get(grant.id)?.hardDisqualifiers ?? []).filter(
      (reason) => !/closed or inactive|currently closed|directory (?:listing )?only|directory-only/iu.test(reason),
    );
    return otherReasons.length === 0;
  });
  const seenWatchlist = new Set<string>();
  const watchlistGrants = [...directoryWatchlist, ...poolWatchlist].filter((grant) => {
    if (seenWatchlist.has(grant.id)) return false;
    seenWatchlist.add(grant.id);
    return true;
  });
  const nonActiveCount = watchlistGrants.length + resourceDirectories.length;
  const lastChanceCount =
    grants.filter((g) => isLastChance(g.daysLeft) && !suppressedIds.has(g.id)).length +
    matchingPoolGrants.filter(
      (grant) =>
        !suppressedIds.has(grant.id) &&
        (!savedOnly || savedIds.has(grant.id)) &&
        isActionableGrant(grant, scoreById.get(grant.id)?.eligible === true) &&
        isLastChance(poolDaysLeft(grant, todayDate)),
    ).length;

  const openReader = async (g: LiveGrant) => {
    trackLovableEvent("grant_details_opened", {
      source: "grants_gov",
      grantName: g.title,
      grantId: g.id,
    });
    setOpen(g);
    setDetail(null);
    setDetailErr("");
    setSummary("");
    setFit(null);
    setFitErr("");
    try {
      setDetail(await getGrantDetail({ data: { id: g.id } }));
    } catch (e) {
      setDetailErr(e instanceof Error ? e.message : "Could not load grant.");
    }
  };
  const runSummary = async () => {
    if (!open || summarizing) return;
    setSummarizing(true);
    setSummary("");
    try {
      const result = await summarizeGrant({
        data: { id: open.id, title: open.title, closeDate: open.closeDate },
      });
      setSummary(result.summary);
    } catch (e) {
      setSummary(e instanceof Error ? e.message : "Summary failed.");
    } finally {
      setSummarizing(false);
    }
  };

  const runAudit = async () => {
    if (!open || auditing) return;
    setAuditing(true);
    setFit(null);
    setFitErr("");
    try {
      const result = await auditGrantFit({ data: { id: open.id, title: open.title } });
      setFit(result);
      if (result) {
        setNoticeAudits((previous) => ({ ...previous, [open.id]: result }));
      }
    } catch (e) {
      setFitErr(e instanceof Error ? e.message : "Fit check failed.");
    } finally {
      setAuditing(false);
    }
  };

  const hideMatch = (grant: { id: string; title: string }, reason: HiddenReason) => {
    setHiddenState((current) =>
      current.scope === scopeKey
        ? { scope: current.scope, entries: hideGrant(current.entries, grant, reason) }
        : current,
    );
    trackLovableEvent("grant_match_hidden", {
      reason,
      grantId: grant.id,
      grantName: grant.title,
    });
    if (reason === "not_a_fit") setFitFeedbackTarget(grant);
  };
  const answerFitFeedback = (feedback: FitFeedbackReason) => {
    const target = fitFeedbackTarget;
    if (!target) return;
    setHiddenState((current) =>
      current.scope === scopeKey
        ? {
            scope: current.scope,
            entries: setHiddenGrantFeedback(current.entries, target.id, feedback),
          }
        : current,
    );
    trackLovableEvent("grant_not_a_fit", {
      grantId: target.id,
      grantName: target.title,
      reason: feedback,
      sector: fitFeedbackSector,
      ...(userState ? { state: userState } : {}),
    });
    setFitFeedbackTarget(null);
  };
  const restoreMatch = (id: string) => {
    setHiddenState((current) =>
      current.scope === scopeKey
        ? { scope: current.scope, entries: restoreGrant(current.entries, id) }
        : current,
    );
    if (fitFeedbackTarget?.id === id) setFitFeedbackTarget(null);
    trackLovableEvent("grant_match_restored");
  };

  const saveableFromGrant = (grant: LiveGrant | UnifiedGrant) => {
    if ("agency" in grant) {
      return {
        id: grant.id,
        title: grant.title,
        funder: grant.agency,
        deadline: grant.closeDate,
        amount:
          (grant.awardCeiling ?? 0) > 0 ? `Up to ${formatMoney(grant.awardCeiling ?? 0)}` : "",
        url: grant.url,
        source: "Federal — Grants.gov",
        summaryText: [grant.description, grant.eligibilityNotes, ...(grant.eligibility ?? [])]
          .filter(Boolean)
          .join(" "),
      };
    }
    return {
      id: grant.id,
      title: grant.title,
      funder: grant.funderName,
      deadline: grant.closeDate || grant.deadline,
      amount: grantAmountLabel(grant),
      url: grant.portalUrl || grant.directApplyUrl || grant.officialApplicationUrl,
      source: `${grant.grantTier ?? "Program"} — ${grant.funderName}`,
      summaryText: grant.summaryText,
      requiresRepayment: grant.requiresRepayment,
      isDilutive: grant.isDilutive,
    };
  };

  // Says why the single next step is unavailable, next to the control itself.
  const profileGateHint = !enabled ? (
    <span className="self-center text-[11px] text-amber-300">
      Complete your profile to start a proposal.
    </span>
  ) : null;

  const toggleSave = (grant: LiveGrant | UnifiedGrant) => {
    const willSave = !savedIds.has(grant.id);
    toggleSaved(saveableFromGrant(grant));
    trackLovableEvent("grant_saved_toggled", { saved: willSave });
  };

  const field = "bg-[#062e2f] border border-teal-800 rounded-lg px-2.5 py-1.5 text-xs text-white";
  const sectorLabel = (value: string) =>
    value
      .split("|")
      .filter(Boolean)
      .map(
        (code) =>
          OFFICIAL_SECTORS.find((sector) => sector.code === code)?.name.replace(/^\w+ - /u, "") ??
          code,
      )
      .join(" + ");
  const freshness = fetchedAt ? describeFetchTime(fetchedAt, freshnessNow) : null;
  const openScore = open ? scoreById.get(open.id) : undefined;
  const openProvenance = open ? provenance.get(open.id) : undefined;
  const openMatchEvidence = summarizeMatchEvidence(openScore?.qualificationProof);
  const openListing = open ? step2ListingFromGrant(open) : null;
  const openCostShareInput = openListing
    ? {
        ...openListing,
        costSharingRequired:
          detail?.costSharing === true || openListing.costSharingRequired === true
            ? true
            : detail?.costSharing === false
              ? false
              : openListing.costSharingRequired,
      }
    : null;
  const openCostShare = openCostShareInput ? costShareObligation(openCostShareInput) : null;
  const openNoticeAudit = open
    ? fit?.playbookEvaluation
      ? fit
      : noticeAudits[open.id]
    : undefined;
  const openDecision =
    openScore && openCostShareInput
      ? goNoGoDecision({
          listing: openCostShareInput,
          score: openScore,
          ...(openNoticeAudit?.playbookEvaluation
            ? { playbookEvaluation: openNoticeAudit.playbookEvaluation }
            : {}),
        })
      : null;

  const quickSearch = (value: string) => {
    const next = keyword.trim().toLowerCase() === value.toLowerCase() ? "" : value;
    keywordRef.current = next;
    setKeyword(next);
    void run(next ? [next] : scout);
  };
  const isTechProfile =
    /software|saas|technology|tech|data|app|it services/i.test(profileIndustry) ||
    (profile?.sector ?? "").includes("ST");
  const quickFilters: { label: string; active: boolean; onClick: () => void }[] = [
    ...(isTechProfile
      ? [
          {
            label: "Tech",
            active: category.split("|").includes("ST"),
            onClick: () =>
              setCategory((current) => {
                const parts = current.split("|").filter(Boolean);
                return parts.includes("ST")
                  ? parts.filter((part) => part !== "ST").join("|")
                  : [...parts, "ST"].join("|");
              }),
          },
        ]
      : []),
    {
      label: "Equipment",
      active: keyword.trim().toLowerCase() === "equipment",
      onClick: () => quickSearch("equipment"),
    },
    {
      label: "Under $25k",
      active: maxAmt === "25000",
      onClick: () => setMaxAmt((current) => (current === "25000" ? "" : "25000")),
    },
    ...(userState
      ? [
          {
            label: `${userState} only`,
            active: localOnly,
            onClick: () => setLocalOnly((value) => !value),
          },
        ]
      : []),
  ];
  const clearFilters = () => {
    keywordRef.current = "";
    setKeyword("");
    setCategory(profile ? scoutCategories(profile.sector, profile.industry) : "BC");
    setEligibility(eligibilityCodesFor(mode));
    setDeadline("any");
    setMinAmt("");
    setMaxAmt("");
    setAwardScaleOnly(false);
    setTierFilter("All");
    setSavedOnly(false);
    setLocalOnly(true);
    void run(scout);
  };
  const filterControls = (
    <>
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <select
          aria-label="Source"
          className={field}
          value={tierFilter}
          onChange={(e) => setTierFilter(e.target.value as typeof tierFilter)}
        >
          {(["All", "Federal", "State", "Local", "Corporate", "Foundation"] as const).map(
            (tier) => (
              <option key={tier} value={tier}>
                {tier === "All" ? "All sources" : tier}
              </option>
            ),
          )}
        </select>
        <select
          aria-label="Sector"
          className={field}
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="">All sectors</option>
          {category.includes("|") ? (
            <option value={category}>{sectorLabel(category)}</option>
          ) : null}
          {OFFICIAL_SECTORS.map((s) => (
            <option key={s.code} value={s.code}>
              {s.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Eligibility"
          className={field}
          value={eligibility}
          onChange={(e) => setEligibility(e.target.value)}
        >
          {ELIGIBILITY_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <select
          aria-label="Deadline"
          className={field}
          value={deadline}
          onChange={(e) => setDeadline(e.target.value)}
        >
          {DEADLINES.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
              {o.value === "last" ? ` (${lastChanceCount})` : ""}
            </option>
          ))}
        </select>
        <input
          aria-label="Minimum award"
          className={field}
          inputMode="numeric"
          placeholder="Minimum award"
          value={minAmt}
          onChange={(e) => setMinAmt(e.target.value.replace(/\D/g, ""))}
        />
        <input
          aria-label="Maximum award"
          className={field}
          inputMode="numeric"
          placeholder="Maximum award"
          value={maxAmt}
          onChange={(e) => setMaxAmt(e.target.value.replace(/\D/g, ""))}
        />
        {userState && (
          <label className="flex items-center gap-2 text-xs text-teal-100/80">
            <input
              type="checkbox"
              checked={localOnly}
              onChange={(e) => setLocalOnly(e.target.checked)}
            />
            Focus on grants available in {userState}
          </label>
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {quickFilters.map((chip) => (
          <button
            key={chip.label}
            type="button"
            aria-pressed={chip.active}
            onClick={chip.onClick}
            className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${
              chip.active
                ? "border-amber-300 bg-amber-300 text-[#062e2f]"
                : "border-teal-800 bg-[#062e2f] text-teal-100/80 hover:border-teal-600"
            }`}
          >
            {chip.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={clearFilters}
        className="mt-2 text-[11px] font-semibold text-teal-200 underline underline-offset-2"
      >
        Clear all filters
      </button>
      {SAM_REGISTRATION_UI_VISIBLE && signedIn && showAdvancedCompliance && (
        <div className="mt-3">
          <SamRegistrationCheck />
        </div>
      )}
    </>
  );
  return (
    <div className="bg-[#0b3d3a] border border-teal-800 rounded-xl p-5 shadow-lg space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-bold text-white">Matched Grants</h2>
        <p className="text-xs text-teal-200/70">
          Matched for {profile?.projectName || "your business"}
          {userCity ? ` · ${userCity}` : ""}
          {userState ? `, ${userState}` : ""}
        </p>
        <a
          href="/discover-profile"
          className="inline-flex text-xs font-semibold text-teal-200 underline underline-offset-2"
        >
          Improve matches with the smart match quiz
        </a>
        <p className="text-[11px] text-teal-200/70">
          Federal grants come from Grants.gov. Small business research grants come from SBIR.gov
          when your profile matches. State, local, corporate and foundation programs are checked by
          hand. Check their facts on the funder&apos;s page.
        </p>
        <p className="text-[11px] text-teal-200/90">
          Grants and prizes only. No loans, equity or royalty deals. Loans must be repaid. Equity
          and royalties give up part of your business or sales.
        </p>
      </div>

      <div className="space-y-1 rounded-lg border border-teal-700/60 bg-teal-950/40 px-3 py-2">
        <p className="text-[11px] font-semibold text-teal-100">
          AutoGrant is free to use. No fees from us. Listed grants are not loans or equity deals.
          Leave a review if the site helped you.
        </p>
      </div>

      {storageBlocked ? (
        <p role="status" className="text-[11px] text-amber-300">
          This browser blocks saved lists. Your saved list changes last for this visit only. They
          will be gone after a reload.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-800 bg-[#062e2f] px-3 py-2">
        <p className="text-[11px] text-teal-100/80">
          {saved.length > 0 ? (
            <>
              <strong>{saved.length}</strong> saved opportunit{saved.length === 1 ? "y" : "ies"} ·
              deadlines show on your tracker calendar. Saved lists stay in this browser. AutoGrant
              does not send email alerts.
            </>
          ) : (
            <>
              Save a match to keep it on one shortlist and put its deadline on your application
              tracker calendar.
            </>
          )}
        </p>
        {saved.length > 0 && (
          <button
            type="button"
            aria-pressed={savedOnly}
            onClick={() => setSavedOnly((value) => !value)}
            className={`rounded-full border px-3 py-1 text-[11px] font-semibold ${
              savedOnly
                ? "border-teal-600 bg-teal-600 text-white"
                : "border-teal-800 bg-[#0b3d3a] text-teal-100/80 hover:border-teal-600"
            }`}
          >
            {savedOnly ? "Showing saved only" : "Show saved only"}
          </button>
        )}
      </div>

      {(hidden.length > 0 || appliedById.size > 0) && (
        <details className="rounded-lg border border-teal-800 bg-[#062e2f] p-3">
          <summary className="cursor-pointer text-xs font-semibold text-teal-100">
            Hidden from matches ({suppressedIds.size})
          </summary>
          <p className="mt-2 text-[11px] text-teal-200/70">
            Hiding never changes your tracker. You can restore a hidden grant here. Applications
            from your tracker come back on their own. The list below explains when.
          </p>
          {manualHidden.length > 0 && (
            <ul className="mt-2 space-y-2">
              {(showAllHidden ? manualHidden : manualHidden.slice(0, 10)).map((entry) => (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-2 text-xs text-teal-100/80"
                >
                  <span className="min-w-0 flex-1 truncate" title={entry.title}>
                    {entry.title}
                  </span>
                  <span className="text-[10px] text-teal-200/60">
                    {entry.reason === "already_applied"
                      ? "Applied elsewhere"
                      : entry.feedback
                        ? `Not a fit · ${fitFeedbackLabel(entry.feedback)}`
                        : "Not a fit"}
                    {" · "}
                    {entry.at.slice(0, 10)}
                  </span>
                  <button
                    type="button"
                    aria-label={`Restore ${entry.title}`}
                    onClick={() => restoreMatch(entry.id)}
                    className="text-[11px] font-semibold text-teal-200 underline underline-offset-2"
                  >
                    Restore
                  </button>
                </li>
              ))}
            </ul>
          )}
          {manualHidden.length > 10 && (
            <button
              type="button"
              onClick={() => setShowAllHidden((value) => !value)}
              className="mt-2 text-[11px] font-semibold text-teal-100/80 underline underline-offset-2"
            >
              {showAllHidden ? "Show fewer" : `Show all ${manualHidden.length}`}
            </button>
          )}
          {appliedById.size > 0 && (
            <div className="mt-3 border-t border-teal-800 pt-2">
              <p className="text-[11px] font-semibold text-teal-100/80">
                Already applied (from your tracker)
              </p>
              <ul className="mt-1 space-y-1 text-xs text-teal-200/70">
                {[...appliedById.values()].slice(0, 10).map((grant) => (
                  <li
                    key={grant.id}
                    className="flex items-baseline justify-between gap-2"
                    title={grant.title}
                  >
                    <span className="truncate">{grant.title}</span>
                    <span className="shrink-0 text-[10px] text-teal-200/60">
                      {grant.at.slice(0, 10)}
                    </span>
                  </li>
                ))}
              </ul>
              {appliedById.size > 10 && (
                <p className="mt-1 text-[10px] text-teal-200/60">
                  +{appliedById.size - 10} more in your tracker
                </p>
              )}
              <p className="mt-1 text-[10px] text-teal-200/60">
                Sent, in-review and awarded grants stay hidden for 12 months. A not-selected result
                comes back so you can reapply. You can change a sent grant&apos;s status in the
                tracker to bring it back sooner.
              </p>
            </div>
          )}
        </details>
      )}

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!keywordRef.current.trim() && signedIn && enabled) {
            setSearchShake(true);
            window.setTimeout(() => setSearchShake(false), 450);
            return;
          }
          void run();
        }}
      >
        <div className={`relative flex-1 ${searchShake ? "ag-shake" : ""}`}>
          <input
            aria-label="Search grants"
            aria-invalid={searchShake || undefined}
            className={`${field} w-full pr-9`}
            placeholder="Search grants"
            value={keyword}
            onChange={(e) => {
              keywordRef.current = e.target.value;
              setKeyword(e.target.value);
            }}
          />
          {keyword && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                keywordRef.current = "";
                setKeyword("");
                void run(scout);
              }}
              className="ag-dissolve absolute right-1.5 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full text-teal-200/70 transition hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          )}
        </div>
        <Button type="submit" disabled={loading || !signedIn || !enabled} className="text-xs">
          Search
        </Button>
      </form>

      <div className="sm:hidden">
        <button
          type="button"
          onClick={() => setFiltersOpen(true)}
          className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-teal-800 bg-[#062e2f] px-3 py-2 text-xs font-semibold text-teal-100"
        >
          <SlidersHorizontal className="h-4 w-4" aria-hidden />
          Filters
        </button>
      </div>
      <div className="hidden sm:block">
        <details className="rounded-lg border border-teal-800 bg-[#062e2f] p-3">
          <summary className="cursor-pointer text-xs font-semibold text-teal-100">
            More filters
          </summary>
          {filterControls}
        </details>
      </div>
      <Drawer open={filtersOpen} onOpenChange={setFiltersOpen}>
        <DrawerContent className="max-h-[88dvh]">
          <DrawerHeader className="text-left">
            <DrawerTitle>Filters</DrawerTitle>
            <DrawerDescription className="text-xs text-muted-foreground">
              Narrow the feed without leaving the list.
            </DrawerDescription>
          </DrawerHeader>
          <div className="overflow-y-auto px-4 pb-8">{filterControls}</div>
        </DrawerContent>
      </Drawer>

      {!keyword.trim() && scout.length > 0 && (
        <details className="rounded-lg border border-teal-800 bg-[#062e2f] px-3 py-2">
          <summary className="cursor-pointer text-[11px] font-medium text-teal-200/70">
            Search signals from your profile ({scout.length})
          </summary>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {scout.map((k) => (
              <span
                key={k}
                className="rounded border border-teal-800 bg-[#0b3d3a] px-1.5 py-0.5 text-[10px] text-teal-100/80"
              >
                {k}
              </span>
            ))}
            <p className="w-full text-[11px] text-teal-200/60">
              Showing grants open to{" "}
              {mode === "nonprofit" ? "nonprofits" : "for-profit / small businesses"}.
            </p>
          </div>
        </details>
      )}
      {poolError && (
        <p role="alert" className="text-xs text-red-400">
          Program directory: {poolError}
        </p>
      )}
      {sbirError && (
        <p role="alert" className="text-xs text-red-400">
          {sbirError}{" "}
          <a
            className="underline"
            href="https://www.sbir.gov/topics?status=Open"
            target="_blank"
            rel="noreferrer"
          >
            Open the official SBIR.gov Topics search
          </a>
        </p>
      )}
      {statePortal && (
        <p className="text-xs text-teal-100/80">
          Official {statePortal.stateName} business agency link. This is not a list of open grants:{" "}
          <a
            className="text-blue-300 underline"
            href={statePortal.url}
            target="_blank"
            rel="noreferrer"
          >
            {statePortal.agency}
          </a>
        </p>
      )}
      {userState &&
        !eligiblePoolGrants.some(
          (grant) =>
            grant.grantTier === "State" ||
            grant.grantTier === "Local" ||
            grant.poolTier === "state_territory",
        ) && (
          <p className="text-[11px] text-teal-200/70">
            No open state or local grants match this profile for {userState} right now. The
            directories below link to other sites. They are not confirmed open awards.
          </p>
        )}
      {error && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-xs text-red-400">
          {error}
          {/* A failed search left the page on a bare message with no way to
              retry, so the only recovery was reloading the browser tab. */}
          <button type="button" onClick={() => void run()} className="underline">
            Try again
          </button>
        </p>
      )}
      {loading ? (
        <div aria-busy="true" className="space-y-3">
          <p className="sr-only" role="status">
            Loading live grant sources…
          </p>
          {[0, 1, 2].map((row) => (
            <div key={row} className="space-y-3 rounded-xl border border-teal-800 bg-[#062e2f] p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="w-full space-y-2">
                  <Skeleton className="h-3 w-24 bg-teal-800/70" />
                  <Skeleton className="h-4 w-3/4 bg-teal-800/70" />
                  <Skeleton className="h-3 w-40 bg-teal-800/70" />
                </div>
                <Skeleton className="h-6 w-24 shrink-0 bg-teal-800/70" />
              </div>
              <div className="flex gap-2">
                <Skeleton className="h-5 w-28 bg-teal-800/70" />
                <Skeleton className="h-5 w-20 bg-teal-800/70" />
                <Skeleton className="h-5 w-16 bg-teal-800/70" />
              </div>
              <Skeleton className="h-3 w-full bg-teal-800/70" />
              <Skeleton className="h-3 w-2/3 bg-teal-800/70" />
            </div>
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-3 max-h-[560px] overflow-y-auto pr-1">
          {!error &&
            suppressedIds.size > 0 &&
            allEligibleGrants.length === 0 &&
            nonActiveCount === 0 && (
              <p className="text-xs text-teal-200/70">
                {manualHidden.length > 0
                  ? "Every current match is hidden. Restore one above to see it again."
                  : "All current matches are already in your tracker. Applied grants stay hidden for 12 months."}
              </p>
            )}
          {!error && savedOnly && allEligibleGrants.length === 0 && (
            <p className="text-xs text-teal-200/70">
              None of your saved opportunities match the current filters. Clear a filter, or choose
              “Showing saved only” above to see every match again.
            </p>
          )}
          {!loading &&
            !error &&
            !savedOnly &&
            suppressedIds.size === 0 &&
            allEligibleGrants.length === 0 &&
            nonActiveCount === 0 && (
              <EmptyState
                tone="dark"
                icon={SearchX}
                title="No grants match these filters"
                description="Clear a filter, widen the award range or try another word. Every grant here is free money. The funder still decides who gets it."
                action={
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="rounded-lg bg-amber-300 px-4 py-2 text-xs font-bold text-slate-900"
                  >
                    Clear all filters
                  </button>
                }
              />
            )}
          {signedIn && watchlistGrants.length > 0 && (
            <section className="order-last space-y-2 rounded-lg border border-amber-800 bg-[#062e2f] p-3">
              <div>
                <h3 className="text-sm font-bold text-amber-200">
                  Watchlist and future cycles ({watchlistGrants.length})
                </h3>
                <p className="text-xs text-amber-100/80">
                  These programs are closed or not open yet. Save one, and check the funder&apos;s
                  page for the next opening. Do not start a draft yet.
                </p>
              </div>
              <div className="max-h-72 space-y-2 overflow-y-auto">
                {watchlistGrants.map((grant) => {
                  const portalUrl =
                    grant.grantTier === "Federal"
                      ? grant.portalUrl || grant.directApplyUrl || grant.officialApplicationUrl
                      : grant.sourceUrl ||
                        grant.portalUrl ||
                        grant.directApplyUrl ||
                        grant.officialApplicationUrl;
                  const listing = step2ListingFromGrant(grant);
                  const costShare = costShareObligation(listing);
                  const opensLater = Boolean(listing.openDate);
                  const saved = savedIds.has(grant.id);
                  return (
                    <article
                      key={grant.id}
                      aria-label={`Watchlist: ${grant.title}`}
                      className="space-y-1.5 rounded border border-amber-900/70 p-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-teal-100">{grant.title}</p>
                        <div className="flex flex-wrap gap-1.5 text-[10px]">
                          <span className="rounded border border-amber-800 bg-amber-950 px-1.5 py-0.5 text-amber-200">
                            {opensLater ? `Opens ${listing.openDate}` : "Not open now"}
                          </span>
                          <span className="rounded border border-teal-800 bg-[#0b3d3a] px-1.5 py-0.5 text-teal-100/80">
                            {grantAmountLabel(grant)}
                          </span>
                        </div>
                      </div>
                      <p className="text-[11px] text-teal-200/70">
                        {grant.funderName}
                        {grant.summaryText ? ` · ${grant.summaryText}` : ""}
                      </p>
                      {costShare.required && (
                        <p className="text-[11px] font-semibold text-amber-300">{costShare.label}</p>
                      )}
                      <div className="flex flex-wrap gap-3 text-xs">
                        {portalUrl && (
                          <a
                            href={portalUrl}
                            target="_blank"
                            rel="noreferrer"
                            onClick={() =>
                              trackLovableEvent("grant_portal_opened", {
                                grantName: grant.title,
                                grantId: grant.id,
                              })
                            }
                            className="text-teal-200 underline underline-offset-2"
                          >
                            Official program page
                          </a>
                        )}
                        <button
                          type="button"
                          aria-pressed={saved}
                          onClick={() => toggleSave(grant)}
                          className="text-teal-200 underline underline-offset-2"
                        >
                          {saved ? "✓ On watchlist" : opensLater ? "Notify me when open" : "Add to watchlist"}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}
          {signedIn && resourceDirectories.length > 0 && (
            <section className="order-last space-y-2 rounded-lg border border-teal-800 bg-[#062e2f] p-3">
              <div>
                <h3 className="text-sm font-bold text-teal-100">
                  Resource directories ({resourceDirectories.length})
                </h3>
                <p className="text-xs text-teal-200/70">
                  These pages list programs or offer technical help. They are not direct cash
                  grants. Open the funder&apos;s page to check each program.
                </p>
              </div>
              <div className="max-h-72 space-y-2 overflow-y-auto">
                {resourceDirectories.map((grant) => {
                  const portalUrl =
                    grant.portalUrl || grant.directApplyUrl || grant.officialApplicationUrl;
                  const statusLabel =
                    grant.status === "archived"
                      ? "Archived"
                      : grant.status === "closed"
                        ? "Closed"
                        : "Check current cycle";
                  const statusTone =
                    grant.status === "archived"
                      ? "border-teal-800 bg-[#0b3d3a] text-teal-200/70"
                      : grant.status === "closed"
                        ? "border-red-800 bg-red-950 text-red-300"
                        : "border-amber-800 bg-amber-950 text-amber-300";
                  const states =
                    grant.geographicScope.level === "state_specific"
                      ? (grant.geographicScope.allowedStates ?? [])
                      : [];
                  const prerequisites = visibleSamTextLines(grant.prerequisites);
                  return (
                    <article
                      key={grant.id}
                      aria-label={`Program directory: ${grant.title}`}
                      className="space-y-1.5 rounded border border-teal-800 p-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-teal-100">{grant.title}</p>
                        <div className="flex flex-wrap gap-1.5 text-[10px]">
                          <span className="rounded border border-teal-800 bg-[#0b3d3a] px-1.5 py-0.5 text-teal-100/80">
                            {grantAmountLabel(grant)}
                          </span>
                          <span className={`rounded border px-1.5 py-0.5 ${statusTone}`}>
                            {statusLabel}
                          </span>
                          {states.length > 0 && (
                            <span className="rounded border border-teal-800 bg-[#0b3d3a] px-1.5 py-0.5 text-teal-100/80">
                              {states.length > 3
                                ? `${states.slice(0, 3).join(", ")} +${states.length - 3}`
                                : states.join(", ")}{" "}
                              only
                            </span>
                          )}
                        </div>
                      </div>
                      <p className="text-[11px] text-teal-200/70">
                        {grant.funderName}
                        {grant.summaryText ? ` · ${grant.summaryText}` : ""}
                      </p>
                      {prerequisites.length > 0 && (
                        <details className="text-[11px] text-teal-200/70">
                          <summary className="cursor-pointer font-medium text-teal-100/80">
                            What this funder requires
                          </summary>
                          <ul className="mt-1 list-disc space-y-0.5 pl-4">
                            {prerequisites.slice(0, 6).map((item) => (
                              <li key={item}>{item}</li>
                            ))}
                          </ul>
                          <p className="mt-1 text-teal-200/60">Deadline: {grant.deadline}</p>
                          <p className="mt-1 text-teal-200/60">
                            Check the funder&apos;s page for the next cycle.
                          </p>
                        </details>
                      )}
                      <div className="flex gap-3 text-xs">
                        {portalUrl && (
                          <a
                            href={portalUrl}
                            target="_blank"
                            rel="noreferrer"
                            onClick={() =>
                              trackLovableEvent("grant_portal_opened", {
                                grantName: grant.title,
                                grantId: grant.id,
                              })
                            }
                            className="text-teal-200 underline underline-offset-2"
                          >
                            Official program page
                          </a>
                        )}
                        <a
                          href={createGrantIssueUrl({
                            id: grant.id,
                            title: grant.title,
                            ...(portalUrl ? { sourceUrl: portalUrl } : {}),
                          })}
                          target="_blank"
                          rel="noreferrer"
                          onClick={() => trackLovableEvent("grant_listing_report_opened")}
                          className="text-teal-200/70 underline underline-offset-2"
                        >
                          Report issue
                        </a>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}
          {allEligibleGrants.length > 0 && (
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-bold text-teal-100">
                Active open grants ({allEligibleGrants.length})
              </h3>
              <p className="text-[11px] text-teal-200/70">Open now. Check the fit before you write.</p>
            </div>
          )}
          {allEligibleGrants.map((grant) => {
            const isLiveGrant = "agency" in grant;
            const score = scoreById.get(grant.id);
            const matchEvidence = summarizeMatchEvidence(score?.qualificationProof);
            const requirementLines: string[] = [grant.title];
            if ("eligibility" in grant && Array.isArray(grant.eligibility))
              requirementLines.push(...grant.eligibility);
            if ("prerequisites" in grant && Array.isArray(grant.prerequisites))
              requirementLines.push(...grant.prerequisites);
            if ("eligibilityNotes" in grant && typeof grant.eligibilityNotes === "string")
              requirementLines.push(grant.eligibilityNotes);
            const requirementWarnings = applicantRequirementWarnings(
              detectApplicantRequirements(requirementLines.join(" ")),
              applicantFacts,
            );
            // The stage a program is written for, in the record's own terms.
            const minimumMonths = isLiveGrant ? 0 : (grant.minMonthsInBusiness ?? 0);
            const stageTags = isLiveGrant ? [] : (grant.stageTags ?? []);
            const stageNote =
              minimumMonths > 0
                ? `For businesses open at least ${minimumMonths} months.`
                : stageTags.includes("pre_launch")
                  ? "For idea and pre-launch founders."
                  : stageTags.includes("startup")
                    ? "For businesses in their first year."
                    : stageTags.includes("established")
                      ? "For businesses open a year or more."
                      : "";
            const tier = isLiveGrant
              ? "Federal"
              : (grant.grantTier ??
                (grant.poolTier === "state_territory"
                  ? "State"
                  : grant.poolTier === "corporate_diversity"
                    ? "Corporate"
                    : grant.poolTier === "foundation"
                      ? "Foundation"
                      : "Local"));
            const source = isLiveGrant
              ? /sbir|sttr/i.test(`${grant.title} ${grant.agency}`)
                ? "Federal — SBIR/STTR"
                : "Federal — Grants.gov"
              : `${tier} — ${grant.funderName}`;
            const awardLabel =
              "agency" in grant
                ? grant.awardCeiling && grant.awardCeiling > 0
                  ? `Up to ${formatMoney(grant.awardCeiling)}`
                  : "Award not listed"
                : grantAmountLabel(grant);
            const closing = isLiveGrant
              ? grant.closeDate || "Not listed"
              : grant.deadline.trim() && !/^rolling$/i.test(grant.deadline.trim())
                ? grant.deadline
                : grant.isRolling
                  ? "Rolling"
                  : "Check current cycle";
            const eligibilityText = isLiveGrant
              ? grant.eligibility.join("; ") || "See official listing"
              : grant.eligibleEntityTypes.map((entity) => entity.replaceAll("_", " ")).join(", ");
            const isClosed = !isLiveGrant && grant.status === "closed";
            const isDirectory = !isLiveGrant && grant.directoryOnly;
            const visiblePrerequisites = visibleSamTextLines(grant.prerequisites);
            // Each checked record states its own EIN rule, base facts and files.
            const needs: GrantNeeds | null = isLiveGrant
              ? null
              : grantNeeds({
                  title: grant.title,
                  summaryText: grant.summaryText,
                  prerequisites: grant.prerequisites,
                  requiredDocuments: grant.requiredDocuments,
                  minMonthsInBusiness: grant.minMonthsInBusiness,
                  maxEmployees: grant.maxEmployees,
                  minEmployees: grant.minEmployees,
                  costSharingRequired: grant.costSharingRequired,
                  demographicSetAsides: grant.demographicSetAsides,
                  directoryOnly: grant.directoryOnly,
                  geographicScope: grant.geographicScope,
                  screen:
                    grant.poolTier === "federal" ? { federal: true, requiresUei: true } : null,
                });
            const uploadNeeds = needs?.documents.filter((item) => item.kind === "upload") ?? [];
            const listing = step2ListingFromGrant(grant);
            const noticeAudit = noticeAudits[grant.id];
            const decision = goNoGoDecision({
              listing,
              score,
              ...(noticeAudit?.playbookEvaluation
                ? { playbookEvaluation: noticeAudit.playbookEvaluation }
                : {}),
            });
            const recordSource = provenance.get(grant.id) ?? null;
            const directApplyHref = isLiveGrant
              ? grant.url
              : grant.portalUrl || grant.directApplyUrl || grant.officialApplicationUrl;
            const cardDaysLeft = isLiveGrant ? grant.daysLeft : poolDaysLeft(grant, todayDate);
            const stateOnly = !isLiveGrant && grant.geographicScope?.level === "state_specific";
            const stateNames =
              stateOnly && grant.geographicScope?.level === "state_specific"
                ? (grant.geographicScope.allowedStates ?? [])
                : [];

            return (
              <article
                key={grant.id}
                className="space-y-3 rounded-xl border border-teal-800 bg-[#062e2f] p-4 transition hover:border-teal-700"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap gap-1.5">
                      <span className="rounded border border-blue-800 bg-blue-950 px-1.5 py-0.5 text-[10px] text-blue-300">
                        {source}
                      </span>
                      {isDirectory && (
                        <span className="rounded border border-teal-800 bg-[#0b3d3a] px-1.5 py-0.5 text-[10px] text-teal-100/80">
                          Directory
                        </span>
                      )}
                      {isClosed && !isDirectory && (
                        <span className="rounded border border-red-800 bg-red-950 px-1.5 py-0.5 text-[10px] text-red-300">
                          Closed / inactive
                        </span>
                      )}
                    </div>
                    <h3 className="mt-2 text-sm font-semibold leading-snug text-teal-50">
                      {grant.title}
                    </h3>
                    <p className="mt-1 text-xs text-teal-200/70">
                      {isLiveGrant ? `${grant.agency} · ${grant.number}` : grant.funderName}
                    </p>
                  </div>
                  <span className="shrink-0 whitespace-nowrap rounded-md bg-teal-950/60 px-2 py-1 text-xs font-semibold text-teal-200">
                    {awardLabel}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[10px]">
                  <span className="rounded border border-teal-800 bg-[#0b3d3a] px-1.5 py-0.5 text-teal-100/80">
                    Deadline · {closing}
                  </span>
                  {cardDaysLeft !== null &&
                    cardDaysLeft !== undefined &&
                    cardDaysLeft >= 0 &&
                    cardDaysLeft <= 14 && (
                      <span className="rounded border border-red-800 bg-red-950 px-1.5 py-0.5 text-red-300">
                        {cardDaysLeft === 0
                          ? "Closes today"
                          : `Closing in ${cardDaysLeft} day${cardDaysLeft === 1 ? "" : "s"}`}
                      </span>
                    )}
                  <span className="rounded border border-teal-800 bg-[#0b3d3a] px-1.5 py-0.5 text-teal-100/80">
                    No repayment
                  </span>
                  {needs && (
                    <span
                      className={`rounded border px-1.5 py-0.5 ${
                        needs.ein.status === "required"
                          ? "border-amber-700 bg-amber-950 text-amber-200"
                          : "border-teal-800 bg-[#0b3d3a] text-teal-100/80"
                      }`}
                    >
                      {einLabel(needs.ein.status)}
                    </span>
                  )}
                  {stateOnly && (
                    <span className="rounded border border-teal-800 bg-[#0b3d3a] px-1.5 py-0.5 text-teal-100/80">
                      {stateNames.length > 0
                        ? `${stateNames.slice(0, 2).join(", ")}${stateNames.length > 2 ? " +" + (stateNames.length - 2) : ""} only`
                        : "Local / state only"}
                    </span>
                  )}
                  {decision && (
                    <span
                      className={`rounded border px-1.5 py-0.5 ${
                        decision.verdict === "GO"
                          ? "border-teal-500 bg-teal-900 text-teal-100"
                          : decision.verdict === "NO_GO"
                            ? "border-red-700 bg-red-950 text-red-200"
                            : "border-amber-700 bg-amber-950 text-amber-200"
                      }`}
                    >
                      {decision.label}
                    </span>
                  )}
                  {score && score.fitWarnings.length > 0 && (
                    <span className="rounded border border-amber-700 bg-amber-950 px-1.5 py-0.5 text-amber-300">
                      Confirm {score.fitWarnings.length}
                    </span>
                  )}
                  {score && (
                    <span className="rounded border border-teal-800 bg-[#0b3d3a] px-1.5 py-0.5 text-teal-100/80">
                      {score.vaultReadiness.missing.length
                        ? `${score.vaultReadiness.missing.length} Vault item${score.vaultReadiness.missing.length === 1 ? "" : "s"} missing`
                        : "Vault ready"}
                    </span>
                  )}
                  {recordSource && freshness && (
                    <span
                      title={`Fetched from ${recordSource} at ${freshness.timestamp}`}
                      className="rounded border border-teal-800 bg-[#0b3d3a] px-1.5 py-0.5 text-teal-100/80"
                    >
                      {recordSource} · {freshness.label}
                    </span>
                  )}
                  {isLiveGrant && isLastChance(grant.daysLeft) && (
                    <span className="rounded border border-red-800 bg-red-950 px-1.5 py-0.5 text-red-300">
                      Last Chance
                    </span>
                  )}
                </div>
                {requirementWarnings.length ? (
                  <p className="text-[11px] leading-snug text-amber-300">
                    <span className="font-semibold">Applicant requirement:</span>{" "}
                    {requirementWarnings.join(" ")}
                  </p>
                ) : null}
                {stageNote ? <p className="text-[11px] text-teal-200/80">{stageNote}</p> : null}
                {decision && (
                  <div className="space-y-1 text-[11px]">
                    <p
                      className={
                        decision.verdict === "CAUTION"
                          ? "font-semibold text-amber-300"
                          : "text-teal-200/80"
                      }
                    >
                      {decision.summary}
                    </p>
                    {decision.verdict === "NO_GO" &&
                      decision.blockers.slice(1, 3).map((blocker) => (
                        <p key={blocker} className="text-amber-300/90">
                          {blocker}
                        </p>
                      ))}
                    {decision.costShare.required && (
                      <p className="rounded-lg border border-amber-700 bg-amber-950/60 px-2 py-1.5 font-semibold text-amber-200">
                        {decision.costShare.label} {decision.costShare.detail}
                      </p>
                    )}
                    {decision.cautions
                      .filter((caution) => caution !== decision.costShare.label)
                      .slice(0, 3)
                      .map((caution) => (
                        <p key={caution} className="text-amber-300/90">
                          {caution}
                        </p>
                      ))}
                    <p className="text-teal-200/80">
                      <span className="font-semibold">Estimated effort:</span>{" "}
                      {decision.effort.label}
                    </p>
                  </div>
                )}
                {(matchEvidence.evidence[0] || matchEvidence.caveats[0]) && (
                  <div className="space-y-0.5 text-[11px]">
                    <p
                      className={
                        matchEvidence.evidence[0]
                          ? "line-clamp-2 text-teal-200/90"
                          : "line-clamp-2 text-amber-300/80"
                      }
                    >
                      <span className="font-semibold">
                        {matchEvidence.evidence[0] ? "Match evidence:" : "Verify before applying:"}
                      </span>{" "}
                      <span className="text-teal-100/80">
                        {matchEvidence.evidence[0] ?? matchEvidence.caveats[0]}
                      </span>
                    </p>
                    {matchEvidence.evidence[0] && matchEvidence.caveats[0] && (
                      <p className="line-clamp-2 text-amber-300/80">
                        <span className="font-semibold">Verify:</span>{" "}
                        <span className="text-teal-100/80">{matchEvidence.caveats[0]}</span>
                      </p>
                    )}
                  </div>
                )}
                {score?.vaultReadiness.missing.length ? (
                  <details className="rounded-lg border border-teal-800 bg-teal-950/40 p-2 text-[11px] text-teal-100/80">
                    <summary className="cursor-pointer font-semibold text-amber-300">
                      {documentsAwayNote(score.vaultReadiness.missing) ??
                        `${score.vaultReadiness.missing.length} documents to add — how to get them`}
                    </summary>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4">
                      {score.vaultReadiness.missing.map((key) => (
                        <li key={key}>
                          <span className="font-semibold text-teal-50">{vaultSlotLabel(key)}:</span>{" "}
                          {documentAdvice(key) ?? "Add it to your Vault when you have it."}
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  {isLiveGrant ? (
                    <Button
                      variant="outline"
                      onClick={() => openReader(grant)}
                      className="text-xs h-8"
                    >
                      View Grants.gov Details
                    </Button>
                  ) : null}
                  <Button variant="outline" asChild className="text-xs h-8">
                    <a
                      href={directApplyHref}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => trackLovableEvent("grant_portal_opened")}
                    >
                      {isDirectory ? "Open Program Directory" : "Apply on Official Portal"}
                    </a>
                  </Button>
                  <Button
                    disabled={drafting || !enabled}
                    onClick={() => {
                      trackLovableEvent("grant_proposal_started", {
                        grantName: grant.title,
                        grantId: grant.id,
                      });
                      onDraft(grant);
                    }}
                    className="text-xs h-8"
                  >
                    {drafting ? "Opening…" : "Start proposal"}
                  </Button>
                  {profileGateHint}
                  <button
                    type="button"
                    aria-pressed={savedIds.has(grant.id)}
                    aria-label={
                      savedIds.has(grant.id)
                        ? `Remove ${grant.title} from saved opportunities`
                        : `Save ${grant.title} for deadline tracking`
                    }
                    onClick={() => toggleSave(grant)}
                    className={`h-8 rounded-lg border px-2.5 text-xs ${
                      savedIds.has(grant.id)
                        ? "border-teal-700 bg-teal-950 text-teal-100"
                        : "border-teal-800 text-teal-100/80 hover:border-teal-600"
                    }`}
                  >
                    {savedIds.has(grant.id) ? "✓ Saved" : "Save"}
                  </button>
                  <button
                    type="button"
                    aria-label={`Hide ${grant.title} — applied elsewhere`}
                    title="Hide from matches. This does not create a tracker record."
                    onClick={() => hideMatch(grant, "already_applied")}
                    className="h-8 px-2 text-xs text-teal-200/70 underline-offset-2 hover:text-teal-100 hover:underline"
                  >
                    Applied elsewhere
                  </button>
                  <button
                    type="button"
                    aria-label={`Hide ${grant.title} — not a fit`}
                    onClick={() => hideMatch(grant, "not_a_fit")}
                    className="h-8 px-2 text-xs text-teal-200/70 underline-offset-2 hover:text-teal-100 hover:underline"
                  >
                    Not a fit
                  </button>
                </div>
                {decision?.bucket === "active" && (
                  <ApplicationRequirementsPreview
                    grantId={grant.id}
                    title={grant.title}
                    officialUrl={isLiveGrant ? grant.url : directApplyHref}
                    grantsGovId={
                      isLiveGrant && /^\d{3,}$/u.test(grant.id) ? grant.id : undefined
                    }
                    deadline={isLiveGrant ? grant.closeDate : (grant.deadline ?? grant.closeDate)}
                    tone="dark"
                  />
                )}
                <details className="border-t border-teal-800 pt-2">
                  <summary className="cursor-pointer text-xs font-medium text-teal-200/70">
                    Eligibility, competition & source details
                  </summary>
                  <div className="mt-2 space-y-2 text-xs text-teal-200/70">
                    {!isLiveGrant && grant.summaryText && <p>{grant.summaryText}</p>}
                    {needs && (
                      <div>
                        <strong className="text-teal-100/80">What this grant needs:</strong>
                        <p className="mt-1">
                          {needs.ein.status === "required"
                            ? "It asks for an EIN."
                            : needs.ein.status === "not_required"
                              ? "It does not ask for an EIN."
                              : "The listing does not say if you need an EIN."}
                        </p>
                        {needs.info.length > 0 && (
                          <p className="mt-1">
                            <span className="text-teal-100/80">Info you give:</span>{" "}
                            {needs.info.map((item) => item.label).join(" · ")}
                          </p>
                        )}
                        {uploadNeeds.length > 0 && (
                          <p className="mt-1">
                            <span className="text-teal-100/80">Files you upload:</span>{" "}
                            {uploadNeeds.map((item) => item.name).join(" · ")}
                          </p>
                        )}
                      </div>
                    )}
                    {!isLiveGrant && visiblePrerequisites.length > 0 && (
                      <div>
                        <strong className="text-teal-100/80">What they require:</strong>
                        <ul className="mt-1 list-disc space-y-0.5 pl-4">
                          {visiblePrerequisites.slice(0, 6).map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <p>
                      <strong className="text-teal-100/80">Eligible applicants:</strong>{" "}
                      {eligibilityText || "See official listing"}
                    </p>
                    <p>
                      <strong className="text-teal-100/80">Source and freshness:</strong>{" "}
                      {recordSource
                        ? liveProvenanceNote(recordSource, freshness?.timestamp)
                        : CURATED_PROVENANCE_NOTE}
                    </p>
                    {isLiveGrant && grant.matchedKeyword && (
                      <p>
                        <strong className="text-teal-100/80">Matched search:</strong>{" "}
                        {grant.matchedKeyword}
                      </p>
                    )}
                    {score && (
                      <p>
                        <strong className="text-teal-100/80">Competition, not odds:</strong>{" "}
                        {score.whyLowCompetition.join(" ")}
                      </p>
                    )}
                    {score?.vaultReadiness.missing.length ? (
                      <p>
                        Vault readiness {score.vaultReadiness.readyDocuments}/
                        {score.vaultReadiness.totalDocuments}; missing{" "}
                        {score.vaultReadiness.missing.map(vaultSlotLabel).join(", ")}.
                      </p>
                    ) : null}
                    {SAM_REGISTRATION_UI_VISIBLE && score?.requiresSamWarning && (
                      <p>
                        This grant needs an active SAM.gov and UEI registration. Start at least 10
                        business days early. IRS checks or ID checks can take longer.
                      </p>
                    )}
                    {score && <ScoreBreakdown score={score} />}
                    <FunderResearchLinks
                      funderName={isLiveGrant ? grant.agency : grant.funderName}
                      funderType={isLiveGrant ? "government" : grant.funderType}
                      officialUrl={isLiveGrant ? undefined : directApplyHref}
                    />
                    <div className="flex flex-wrap gap-3 pt-1">
                      {!isLiveGrant && grant.publicWinnerHistoryUrl && (
                        <a
                          href={grant.publicWinnerHistoryUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-teal-200 underline underline-offset-2"
                        >
                          Past winners
                        </a>
                      )}
                      <a
                        href={createGrantIssueUrl({
                          id: grant.id,
                          title: grant.title,
                          ...(directApplyHref ? { sourceUrl: directApplyHref } : {}),
                        })}
                        target="_blank"
                        rel="noreferrer"
                        onClick={() => trackLovableEvent("grant_listing_report_opened")}
                        className="text-teal-200/60 underline underline-offset-2"
                      >
                        Report listing issue
                      </a>
                    </div>
                  </div>
                </details>
              </article>
            );
          })}
        </div>
      )}

      <Drawer open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DrawerContent className="max-h-[88dvh]">
          {open && (
            <>
              <DrawerHeader className="text-left">
                <DrawerTitle className="pr-6">{open.title}</DrawerTitle>
                <DrawerDescription className="text-xs text-muted-foreground">
                  Read the official notice before you apply.
                </DrawerDescription>
              </DrawerHeader>
              <div className="space-y-4 overflow-y-auto px-4 pb-8 text-sm">
                <p className="text-muted-foreground">
                  {open.agency} · {open.number}
                </p>
                {openProvenance && freshness && (
                  <p className="text-xs text-muted-foreground">
                    {openProvenance} listing · {freshness.label} · Check deadlines and required
                    forms on the official notice.
                  </p>
                )}
                <div className="rounded-lg border border-blue-900 bg-blue-950/30 p-3 space-y-1">
                  <p className="text-xs font-semibold">Read the official notice before applying</p>
                  <a
                    className="text-xs underline break-all"
                    href={detail?.moreInfoUrl || open.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {detail?.moreInfoUrl
                      ? "Open full announcement from the agency"
                      : "Open official Grants.gov opportunity"}
                  </a>
                  <p className="text-[11px] text-muted-foreground">
                    The information below comes from the Grants.gov listing. It may not include the
                    full notice or the application forms.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <b>Closes:</b> {open.closeDate} ({open.daysLeft ?? "?"} days)
                  </div>
                  <div>
                    <b>Award range:</b> {formatMoney(open.awardFloor)} –{" "}
                    {formatMoney(open.awardCeiling)}
                  </div>
                  <div>
                    <b>Number of awards:</b> {open.numberOfAwards ?? "Not listed"}
                  </div>
                  <div>
                    <b>Cost sharing:</b>{" "}
                    {detail
                      ? detail.costSharing === null
                        ? "Not stated"
                        : detail.costSharing
                          ? "Required"
                          : "Not required"
                      : "…"}
                  </div>
                  <div className="col-span-2">
                    <b>Required attachments:</b> Not listed here. Check forms and file formats in
                    the official notice.
                  </div>
                </div>
                {openCostShare && openDecision && (
                  <div className="space-y-1 rounded-lg border border-amber-800 bg-amber-950/30 p-3 text-xs">
                    <p
                      className={`font-semibold text-sm ${
                        openDecision.verdict === "GO"
                          ? "text-teal-300"
                          : openDecision.verdict === "NO_GO"
                            ? "text-red-300"
                            : "text-amber-300"
                      }`}
                    >
                      {openDecision.label}
                    </p>
                    <p className="text-teal-100/80">{openDecision.summary}</p>
                    <p
                      className={
                        openCostShare.required
                          ? "font-semibold text-amber-200"
                          : "text-teal-200/80"
                      }
                    >
                      {openCostShare.label}
                      {openCostShare.detail ? ` ${openCostShare.detail}` : ""}
                    </p>
                    {openDecision.cautions
                      .filter((caution) => caution !== openCostShare.label)
                      .slice(0, 3)
                      .map((caution) => (
                        <p key={caution} className="text-amber-200/90">
                          {caution}
                        </p>
                      ))}
                    <p className="text-teal-200/80">
                      <span className="font-semibold">Estimated effort:</span>{" "}
                      {openDecision.effort.label}
                    </p>
                  </div>
                )}
                {openScore && (
                  <section className="rounded-lg border border-teal-800 bg-teal-950/30 p-3 text-xs space-y-2">
                    <p>
                      <strong>Grant Type:</strong> Federal
                    </p>
                    <p>
                      <strong>Competition:</strong>{" "}
                      {openScore.lowCompetitionScore === null
                        ? "Not estimable. This listing publishes no applicant or application counts."
                        : `Reported score ${openScore.lowCompetitionScore}/100 · ${openScore.lowCompetitionTier}`}
                    </p>
                    <p>
                      <strong>Match evidence:</strong>{" "}
                      {openMatchEvidence.evidence.slice(0, 3).join(" ") ||
                        "No positive criterion matched; see the caveats below."}
                    </p>
                    {openMatchEvidence.caveats.length > 0 && (
                      <p>
                        <strong>Verify before applying:</strong>{" "}
                        {openMatchEvidence.caveats.slice(0, 3).join(" ")}
                      </p>
                    )}
                    <p>
                      <strong>Evidence readiness:</strong> {openScore.vaultReadiness.readyDocuments}{" "}
                      of {openScore.vaultReadiness.totalDocuments} Vault documents ready
                      {openScore.vaultReadiness.missing.length
                        ? `; still missing ${openScore.vaultReadiness.missing.map(vaultSlotLabel).join(", ")}.`
                        : "."}
                    </p>
                  </section>
                )}
                <ApplicationRequirementsPreview
                  grantId={open.id}
                  title={open.title}
                  grantsGovId={/^\d{3,}$/u.test(open.id) ? open.id : undefined}
                  officialUrl={detail?.moreInfoUrl || open.url}
                  deadline={open.closeDate ?? undefined}
                />
                <div className="flex flex-wrap gap-2">
                  <Button
                    disabled={
                      drafting ||
                      !enabled ||
                      (openDecision ? !openDecision.canStartDraft : false)
                    }
                    onClick={() => onDraft(open)}
                  >
                    {drafting ? "Opening…" : "Start proposal"}
                  </Button>
                  {profileGateHint}
                  <Button variant="outline" onClick={runAudit} disabled={auditing}>
                    {auditing ? "Checking fit…" : "Go / No-Go check"}
                  </Button>
                  <Button variant="outline" onClick={runSummary} disabled={summarizing}>
                    {summarizing ? "Summarizing…" : "Summarize with AI"}
                  </Button>
                  <Button variant="outline" asChild>
                    <a href={open.url} target="_blank" rel="noreferrer">
                      Open on Grants.gov
                    </a>
                  </Button>
                </div>
                {fitErr && <p className="text-xs text-red-400">{fitErr}</p>}
                {fit && (
                  <div
                    className={`rounded-lg border p-3 text-xs space-y-1 ${
                      fit.verdict === "GO"
                        ? "border-teal-600"
                        : fit.verdict === "NO_GO"
                          ? "border-red-700"
                          : "border-amber-500"
                    }`}
                  >
                    <p
                      className={`font-bold text-sm ${
                        fit.verdict === "GO"
                          ? "text-teal-500"
                          : fit.verdict === "NO_GO"
                            ? "text-red-400"
                            : "text-amber-500"
                      }`}
                    >
                      {fit.label}
                    </p>
                    <p>{fit.summary}</p>
                    {fit.costSharing && (
                      <p className="font-semibold text-amber-500">
                        {fit.costShareLabel}
                        {fit.costShareDetail ? ` ${fit.costShareDetail}` : ""}
                      </p>
                    )}
                    {fit.reasons.length > 0 && (
                      <ul className="list-disc space-y-0.5 pl-4">
                        {fit.reasons.map((reason) => (
                          <li key={reason}>{reason}</li>
                        ))}
                      </ul>
                    )}
                    <p>
                      <span className="font-semibold">Estimated effort:</span> {fit.effortLabel}
                    </p>
                    <p className="text-[11px] text-muted-foreground">{fit.alignmentLabel}</p>
                  </div>
                )}
                {summary && (
                  <div className="rounded-lg border p-3 space-y-2">
                    <h4 className="font-semibold">AI summary — based on the listing only</h4>
                    <p className="whitespace-pre-wrap text-xs leading-relaxed">{summary}</p>
                  </div>
                )}
                {detailErr && <p className="text-xs text-red-400">{detailErr}</p>}
                {!detail && !detailErr && (
                  <p className="text-xs text-muted-foreground">
                    Loading Grants.gov listing details…
                  </p>
                )}
                {detail && (
                  <>
                    <section>
                      <h4 className="font-semibold mb-1">Who can apply</h4>
                      <p className="text-xs">{detail.eligibility.join("; ") || "Not listed"}</p>
                      {detail.eligibilityNotes && (
                        <p className="text-xs mt-1 whitespace-pre-wrap">
                          {detail.eligibilityNotes}
                        </p>
                      )}
                    </section>
                    <section>
                      <h4 className="font-semibold mb-1">Grants.gov listing synopsis</h4>
                      <p className="text-xs whitespace-pre-wrap leading-relaxed">
                        {detail.description || "No description provided in the listing."}
                      </p>
                    </section>
                    <section>
                      <h4 className="font-semibold mb-1">What you're judged on</h4>
                      <p className="text-xs leading-relaxed">
                        The Grants.gov listing may not list the funder&apos;s review criteria. Use
                        the preview above to read the public notice. AutoGrant will not guess a
                        criterion that the notice does not state.
                      </p>
                      <a
                        className="mt-1 inline-block text-xs text-primary underline"
                        href={detail.moreInfoUrl || open.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Read the official notice
                      </a>
                    </section>
                    <p className="text-[11px] text-muted-foreground">
                      The Grants.gov listing may leave out required forms and file formats. It may
                      also leave out scoring criteria and other rules. Check all of these in the
                      official notice.
                    </p>
                  </>
                )}
              </div>
            </>
          )}
        </DrawerContent>
      </Drawer>
      {fitFeedbackTarget && (
        <section
          role="region"
          aria-label="Why this grant was not a fit"
          className="fixed bottom-3 left-3 right-3 z-40 mx-auto max-w-lg space-y-2 rounded-xl border border-amber-700/70 bg-[#062e2f] p-3 shadow-xl sm:left-auto sm:right-4 sm:w-[26rem]"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-amber-200">
                Why is “{fitFeedbackTarget.title}” not a fit?
              </p>
              <p className="text-[11px] text-teal-200/70">
                Pick one reason. The grant stays hidden. Your answer helps your matches and other
                founders.
              </p>
            </div>
            <button
              type="button"
              aria-label="Close fit feedback"
              onClick={() => setFitFeedbackTarget(null)}
              className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-teal-200/70 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {FIT_FEEDBACK_CHOICES.map((choice) => (
              <button
                key={choice.code}
                type="button"
                onClick={() => answerFitFeedback(choice.code)}
                className="rounded-full border border-teal-700 bg-[#0b3d3a] px-2.5 py-1.5 text-[11px] font-semibold text-teal-50 hover:border-amber-300"
              >
                {choice.label}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function ScoreBreakdown({ score }: { score: GrantScore | undefined }) {
  if (!score) return null;
  const measured = score.competitionComponents.filter((component) => component.kind === "measured");
  const context = score.competitionComponents.filter((component) => component.kind === "context");
  const componentRow = (component: GrantScore["competitionComponents"][number]) => (
    <li key={component.id}>
      <span className="font-medium">
        {component.label}: {component.kind === "measured" ? `${component.score}/100` : "context"} (
        {component.source})
      </span>
      {" — "}
      {component.explanation}
      {component.sourceUrl && (
        <>
          {" "}
          ·{" "}
          <a className="underline" href={component.sourceUrl} target="_blank" rel="noreferrer">
            source
          </a>
        </>
      )}
    </li>
  );
  const dimensions = [
    ["Operating stage & tenure", score.fitBreakdown.operatingStage, 15],
    ["Award size & match burden", score.fitBreakdown.awardAndMatchBurden, 15],
    ["Demographic & geographic priority", score.fitBreakdown.demographicAndGeographicPriority, 10],
    ["Income-eligibility match", score.fitBreakdown.eligibilityMatch, 5],
    ["Vault document readiness", score.fitBreakdown.vaultReadiness, 10],
  ] as const;

  return (
    <details className="rounded border border-teal-800 bg-[#0b3d3a]/70 p-2 text-[11px] text-teal-100/80">
      <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-semibold text-teal-200">
          Profile alignment {score.fitScore}/{MAX_FIT_SCORE} — not odds of winning
        </span>
        <span>
          Competition:{" "}
          {score.lowCompetitionScore === null
            ? "Not estimable — needs reported applicant and application counts"
            : `${score.lowCompetitionScore}/100 · ${score.lowCompetitionTier}`}
        </span>
        <span>
          Share of applications funded:{" "}
          {score.historicalAwardRatePct === null
            ? "Not estimable"
            : `${score.historicalAwardRatePct}%`}
        </span>
      </summary>
      <div className="mt-2 space-y-2 border-t border-teal-800 pt-2">
        <div className="grid gap-1 sm:grid-cols-2">
          {dimensions.map(([label, value, maximum]) => (
            <span key={label}>
              {label}: {value}/{maximum}
            </span>
          ))}
        </div>
        <p>
          Who can apply is checked on its own. This score needs both applicant and award counts from
          the funder. The facts below are context only. They are not your odds of winning.
        </p>
        {score.competitionDataStatus === "partial" && (
          <p>
            The funder reports only one count. This score needs both an award rate and how many
            people applied.
          </p>
        )}
        {score.lowCompetitionScore !== null && (
          <p>When both counts are reported, award rate is weighted 60% and applicant volume 40%.</p>
        )}
        {score.fitWarnings.length > 0 && (
          <ul className="list-disc space-y-0.5 pl-4 text-amber-300">
            {score.fitWarnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        )}
        {score.eligibilityReasons.length > 0 && (
          <div className="space-y-1">
            <p className="font-semibold">Who can apply (not odds)</p>
            <ul className="list-disc space-y-0.5 pl-4">
              {score.eligibilityReasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </div>
        )}
        {measured.length > 0 ? (
          <div className="space-y-1">
            <p className="font-semibold">Measured competition</p>
            <ul className="space-y-1">{measured.map(componentRow)}</ul>
          </div>
        ) : (
          <p>The funder reports no award or applicant counts. We cannot score competition here.</p>
        )}
        {context.length > 0 && (
          <div className="space-y-1">
            <p className="font-semibold">Who can apply, deadline and program facts (not odds)</p>
            <ul className="space-y-1">{context.map(componentRow)}</ul>
          </div>
        )}
      </div>
    </details>
  );
}
