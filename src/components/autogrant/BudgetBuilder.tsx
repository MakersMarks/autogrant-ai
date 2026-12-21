import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { readProductPrice, searchProductPages } from "@/lib/ai/ai.functions";
import { parseProductLinks, type ProductPageReading } from "@/lib/grants/product-page";
import type { ProductSearchResult } from "@/lib/grants/product-search";
import {
  findEquipmentPrice,
  getStarterPack,
  getStarterPackIndustries,
  type FoundPrice,
} from "@/lib/prices/price.functions";
import { resolveStarterPack, starterPackFor } from "@/lib/prices/starter-packs";
import type { VaultDocument } from "@/lib/vault";
import { IndirectCostHelper } from "./IndirectCostHelper";
import {
  unallowableCostFindings,
  unallowableSummary,
  type UnallowableFinding,
} from "@/lib/budget/unallowable";
import {
  buildBudgetJustification,
  calculateBudget,
  fitBudgetToCeiling,
  isAutoPlanningBasis,
  maximizeBudgetToCeiling,
  type BudgetInput,
  type BudgetCalculation,
  federalBudgetCategoryNames,
  type FederalBudgetCosts,
  type EquipmentBudgetItem,
  type InstitutionalBudgetItem,
} from "@/lib/budget";
import { saveBudgetRecord } from "@/lib/budget-record";

type EquipmentDraft = {
  vendor: string;
  quantity: string;
  unitCost: string;
  freight: string;
  tax: string;
  purpose: string;
  milestone: string;
  priceLink: string;
  priceSource: string;
  basis: string;
  suggested: boolean;
  planningEstimate: boolean;
  estimateConfirmed: boolean;
};
type InstitutionalDraft = {
  category: string;
  basis: string;
  amount: string;
  purpose: string;
  milestone: string;
  suggested: boolean;
  planningEstimate: boolean;
  estimateConfirmed: boolean;
};

export type BudgetEquipmentDetails = {
  vendor: string;
  quantity: string;
  unitCost: string;
  freight: string;
  tax: string;
  purpose: string;
  milestone: string;
  priceLink: string;
};

export type BudgetInstitutionalDetails = {
  category: string;
  basis: string;
  amount: string;
  purpose: string;
  milestone: string;
};

export type BudgetLineDetails = BudgetEquipmentDetails | BudgetInstitutionalDetails;

export type IncomingBudgetEquipment = {
  id: number;
  vendor: string;
  quantity: number;
  unitCost: number;
  purpose?: string | undefined;
  milestone?: string | undefined;
  priceLink: string;
  priceSource: string;
};

type BudgetBuilderProps = {
  awardCeiling?: number | null;
  /** The one amount a fixed-award program pays, so the budget must tie out. */
  exactAward?: number | null;
  costSharingPercentage?: number | null;
  /** A budget built earlier, either for this grant or the founder's last one. */
  initialInput?: BudgetInput | null;
  /** The budget came from another grant, so its lines need a second look. */
  initialFromOtherGrant?: boolean;
  savedBudgetDocs?: VaultDocument[];
  onOpenVaultDoc?: (doc: VaultDocument) => void;
  onChange?: (input: BudgetInput, calculation: BudgetCalculation | null) => void;
  onAskMissingDetails?: ((context?: string, details?: BudgetLineDetails) => void) | undefined;
  /** A priced equipment line chosen in chat, added once to the worksheet. */
  incomingEquipment?: IncomingBudgetEquipment | null | undefined;
  /** The founder's industry, used to match starter packs and price searches. */
  industry?: string | null | undefined;
  /** A saved tracker row, so the budget is saved to the account and not only this browser. */
  applicationId?: string | undefined;
  /** The tracker row details, used if the budget must create the draft row. */
  grantRecord?: { id: string; title: string; funder: string; amount: string } | undefined;
  /** Tells the studio which tracker row now holds the saved budget. */
  onApplicationId?: ((applicationId: string) => void) | undefined;
  /** The page already shows the Budget heading and intro. */
  hideIntro?: boolean | undefined;
  /** Costs this grant's own notice says the money cannot pay for. */
  funderExclusions?: readonly string[] | undefined;
};

const newEquipment = (): EquipmentDraft => ({
  vendor: "",
  quantity: "",
  unitCost: "",
  freight: "",
  tax: "",
  purpose: "",
  milestone: "",
  priceLink: "",
  priceSource: "",
  basis: "",
  suggested: false,
  planningEstimate: false,
  estimateConfirmed: false,
});
const newInstitutional = (): InstitutionalDraft => ({
  category: "",
  basis: "",
  amount: "",
  purpose: "",
  milestone: "",
  suggested: false,
  planningEstimate: false,
  estimateConfirmed: false,
});
const draftNumber = (value: number) => (Number.isFinite(value) ? String(value) : "");
/** Turn a saved budget back into the rows the form shows. */
const draftsFromBudget = (input: BudgetInput) => ({
  equipment: input.equipment.map((item): EquipmentDraft => ({
    vendor: item.vendor,
    quantity: draftNumber(item.quantity),
    unitCost: draftNumber(item.unitCost),
    freight: draftNumber(item.freight),
    tax: draftNumber(item.tax),
    purpose: item.purpose ?? "",
    milestone: item.milestone ?? "",
    priceLink: "",
    priceSource: item.priceSource ?? "",
    basis: item.basis ?? "",
    suggested: Boolean(item.suggested),
    planningEstimate: Boolean(item.planningEstimate),
    estimateConfirmed: Boolean(item.estimateConfirmed),
  })),
  institutional: input.institutional.map((item): InstitutionalDraft => ({
    category: item.category,
    basis: item.basis,
    amount: draftNumber(item.amount),
    purpose: item.purpose ?? "",
    milestone: item.milestone ?? "",
    suggested: Boolean(item.suggested),
    planningEstimate: Boolean(item.planningEstimate),
    estimateConfirmed: Boolean(item.estimateConfirmed),
  })),
});
const numberValue = (value: string) => (value.trim() === "" ? Number.NaN : Number(value));
const validNumber = (value: string) =>
  value.trim() !== "" && Number.isFinite(Number(value)) && Number(value) >= 0;
const formatMoney = (value: number) =>
  `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const formatAward = (value: number) => formatMoney(value).replace(/\.00$/u, "");
const hasInstitutionalContent = (item: InstitutionalDraft) =>
  [item.category, item.basis, item.amount, item.purpose, item.milestone].some(
    (value) => value.trim() !== "",
  );

export function BudgetBuilder({
  awardCeiling,
  exactAward = null,
  costSharingPercentage,
  initialInput = null,
  initialFromOtherGrant = false,
  savedBudgetDocs = [],
  onOpenVaultDoc,
  onChange,
  onAskMissingDetails,
  incomingEquipment = null,
  industry = null,
  applicationId,
  grantRecord,
  onApplicationId,
  hideIntro = false,
  funderExclusions = [],
}: BudgetBuilderProps) {
  const addedIncomingLine = useRef<number | null>(null);
  const initialDrafts = initialInput ? draftsFromBudget(initialInput) : null;
  const [track, setTrack] = useState<"small_business" | "federal">(
    initialInput?.track ?? "small_business",
  );
  const [federalCosts, setFederalCosts] = useState<FederalBudgetCosts>(
    () =>
      initialInput?.federalCosts ??
      (Object.fromEntries(
        federalBudgetCategoryNames.map((name) => [name, Number.NaN]),
      ) as FederalBudgetCosts),
  );
  const [equipment, setEquipment] = useState<EquipmentDraft[]>(() =>
    initialDrafts && initialDrafts.equipment.length > 0
      ? initialDrafts.equipment
      : [newEquipment()],
  );
  const [institutional, setInstitutional] = useState<InstitutionalDraft[]>(() =>
    initialDrafts && initialDrafts.institutional.length > 0
      ? initialDrafts.institutional
      : [newInstitutional()],
  );
  const ceilingInput = awardCeiling ?? initialInput?.awardCeiling ?? null;
  const [ceiling, setCeiling] = useState(ceilingInput == null ? "" : String(ceilingInput));
  const [noCeiling, setNoCeiling] = useState(ceilingInput == null);
  const [matchPercentage, setMatchPercentage] = useState(
    costSharingPercentage == null ? "" : String(costSharingPercentage),
  );
  const [noMatch, setNoMatch] = useState(costSharingPercentage === null);
  const [requestStrategy, setRequestStrategy] = useState<"keep" | "maximize" | undefined>(
    initialInput?.requestStrategy,
  );
  const [recordNote, setRecordNote] = useState("");
  const grantRecordId = grantRecord?.id;
  const grantRecordTitle = grantRecord?.title;
  const grantRecordFunder = grantRecord?.funder;
  const grantRecordAmount = grantRecord?.amount;
  const shouldPersistBudget = Boolean(applicationId || grantRecordId);
  const onApplicationIdRef = useRef(onApplicationId);
  onApplicationIdRef.current = onApplicationId;

  const termsComplete =
    (noCeiling || validNumber(ceiling)) && (noMatch || validNumber(matchPercentage));
  const input = useMemo(
    () => ({
      track,
      federalCosts,
      equipment: equipment.map((item): EquipmentBudgetItem => ({
        vendor: item.vendor,
        quantity: numberValue(item.quantity),
        unitCost: numberValue(item.unitCost),
        freight: numberValue(item.freight),
        tax: numberValue(item.tax),
        purpose: item.purpose,
        milestone: item.milestone,
        ...(item.priceSource.trim() ? { priceSource: item.priceSource.trim() } : {}),
        ...(item.basis.trim() ? { basis: item.basis.trim() } : {}),
        ...(item.suggested ? { suggested: true } : {}),
        ...(item.planningEstimate ? { planningEstimate: true } : {}),
        ...(item.estimateConfirmed ? { estimateConfirmed: true } : {}),
      })),
      institutional: institutional.map((item): InstitutionalBudgetItem => ({
        category: item.category,
        basis: item.basis,
        amount: numberValue(item.amount),
        purpose: item.purpose,
        milestone: item.milestone,
        ...(item.suggested ? { suggested: true } : {}),
        ...(item.planningEstimate ? { planningEstimate: true } : {}),
        ...(item.estimateConfirmed ? { estimateConfirmed: true } : {}),
      })),
      awardCeiling: noCeiling ? null : numberValue(ceiling),
      costSharingPercentage: noMatch ? null : numberValue(matchPercentage),
      ...(exactAward === null ? {} : { exactAward }),
      ...(requestStrategy ? { requestStrategy } : {}),
    }),
    [
      track,
      federalCosts,
      equipment,
      institutional,
      noCeiling,
      ceiling,
      noMatch,
      matchPercentage,
      exactAward,
      requestStrategy,
    ],
  );
  const costsComplete =
    track === "federal"
      ? Object.values(federalCosts).every(Number.isFinite)
      : equipment.every((item) =>
          [item.quantity, item.unitCost, item.freight, item.tax].every(
            (value) => value.trim() !== "",
          ),
        ) && institutional.every((item) => item.amount.trim() !== "");
  const calculation = useMemo(
    () => (termsComplete && costsComplete ? calculateBudget(input) : null),
    [input, termsComplete, costsComplete],
  );
  const justification = calculation?.valid ? buildBudgetJustification(input, calculation) : "";
  const ceilingValue = noCeiling ? null : numberValue(ceiling);
  const capExceeded =
    ceilingValue !== null &&
    Number.isFinite(ceilingValue) &&
    calculation !== null &&
    calculation.grantRequest > ceilingValue + 0.004;
  const fixedAward =
    exactAward !== null && Number.isFinite(exactAward) && exactAward > 0 ? exactAward : null;
  const targetAward =
    fixedAward ??
    (ceilingValue !== null && Number.isFinite(ceilingValue) && ceilingValue > 0
      ? ceilingValue
      : null);
  const sharePercent = input.costSharingPercentage ?? 0;
  const awardGap =
    track === "small_business" &&
    targetAward !== null &&
    calculation !== null &&
    !capExceeded &&
    Number.isFinite(sharePercent) &&
    sharePercent < 100 &&
    calculation.totalProjectCost > 0
      ? Math.max(
          0,
          Math.round((targetAward - calculation.grantRequest + Number.EPSILON) * 100) / 100,
        )
      : 0;
  /**
   * A funder rejects a budget above its maximum, so trim the lines to the cap.
   * Prices stay real: an equipment line loses units, never its unit cost.
   */
  const fitBudget = () => {
    if (ceilingValue === null || !Number.isFinite(ceilingValue) || !costsComplete) return;
    const result = fitBudgetToCeiling(input, ceilingValue);
    setEquipment((items) =>
      result.fitted.equipment.map((item, index) => ({
        ...(items[index] ?? newEquipment()),
        quantity: String(item.quantity),
        unitCost: String(item.unitCost),
        freight: String(item.freight),
        tax: String(item.tax),
      })),
    );
    setInstitutional((items) =>
      result.fitted.institutional.map((item, index) => ({
        ...(items[index] ?? newInstitutional()),
        amount: String(item.amount),
      })),
    );
    if (result.fitted.federalCosts) setFederalCosts(result.fitted.federalCosts);
    toast.success(
      `Budget fitted to ${formatMoney(ceilingValue)}. ${result.changes.length === 0 ? "Every line stayed." : "Check the lines that changed."}`,
    );
  };
  const maximizeAward = () => {
    if (targetAward === null) return;
    const base = {
      ...input,
      institutional: input.institutional.filter((item) => Number.isFinite(item.amount)),
    };
    const result = maximizeBudgetToCeiling(base, targetAward);
    if (!result.added.length) {
      toast.message("There is no room to add costs for this award.");
      return;
    }
    setInstitutional((items) => [
      ...items.filter(hasInstitutionalContent),
      ...result.added.map((item) => ({
        category: item.category,
        basis: item.basis,
        amount: draftNumber(item.amount),
        purpose: item.purpose ?? "",
        milestone: item.milestone ?? "",
        suggested: true,
        planningEstimate: true,
        estimateConfirmed: false,
      })),
    ]);
    setRequestStrategy("maximize");
    toast.success(
      `Added ${result.added.length} lines for the remaining ${formatMoney(result.amountAdded)}. Use Find a real price for each item, or replace each estimate with your own quote.`,
    );
  };
  const keepWishlist = () => {
    setRequestStrategy("keep");
    toast.success("Kept your exact wishlist. The budget narrative will explain the lean request.");
  };
  useEffect(() => {
    onChange?.(input, calculation);
  }, [input, calculation, onChange]);

  // Save the budget to the tracker row as well as the browser cache, so it
  // follows the account to another device. A blank grant id is fine when the
  // studio already opened a saved tracker row.
  useEffect(() => {
    if (!shouldPersistBudget) return;
    const timer = window.setTimeout(() => {
      const grant = grantRecordId
        ? {
            id: grantRecordId,
            title: grantRecordTitle ?? "",
            funder: grantRecordFunder ?? "",
            amount: grantRecordAmount ?? "",
          }
        : undefined;
      void saveBudgetRecord({
        grantId: grantRecordId ?? "",
        input,
        ...(applicationId ? { applicationId } : {}),
        ...(grant ? { grant } : {}),
      })
        .then((result) => {
          if (result.applicationId) onApplicationIdRef.current?.(result.applicationId);
          setRecordNote(
            result.saved ? "Budget saved to your tracker." : "Budget saved in this browser only.",
          );
        })
        .catch(() => {
          setRecordNote("Saved in this browser. The tracker copy could not be saved yet.");
        });
    }, 800);
    return () => window.clearTimeout(timer);
  }, [
    input,
    applicationId,
    shouldPersistBudget,
    grantRecordId,
    grantRecordTitle,
    grantRecordFunder,
    grantRecordAmount,
  ]);

  useEffect(() => {
    if (!incomingEquipment || addedIncomingLine.current === incomingEquipment.id) return;
    addedIncomingLine.current = incomingEquipment.id;
    const line: EquipmentDraft = {
      ...newEquipment(),
      vendor: incomingEquipment.vendor,
      quantity: String(incomingEquipment.quantity),
      unitCost: String(incomingEquipment.unitCost),
      purpose: incomingEquipment.purpose ?? "",
      milestone: incomingEquipment.milestone ?? "",
      priceLink: incomingEquipment.priceLink,
      priceSource: incomingEquipment.priceSource,
    };
    setEquipment((items) => {
      const kept = items.filter((item) =>
        [
          item.vendor,
          item.quantity,
          item.unitCost,
          item.freight,
          item.tax,
          item.purpose,
          item.milestone,
        ].some((value) => value.trim()),
      );
      return [...kept, line];
    });
    toast.success("Added the chosen store price to your budget.");
  }, [incomingEquipment]);

  const updateEquipment = (index: number, patch: Partial<EquipmentDraft>) => {
    setEquipment((items) =>
      items.map((item, row) => (row === index ? { ...item, ...patch } : item)),
    );
  };
  const updateInstitutional = (index: number, patch: Partial<InstitutionalDraft>) => {
    setInstitutional((items) =>
      items.map((item, row) => (row === index ? { ...item, ...patch } : item)),
    );
  };
  const readPrice = useServerFn(readProductPrice);
  const searchStorePages = useServerFn(searchProductPages);
  const findSavedPrice = useServerFn(findEquipmentPrice);
  const readStarterPack = useServerFn(getStarterPack);
  const readPackIndustries = useServerFn(getStarterPackIndustries);
  /** The shared price table flow: find, save, reuse. */
  const [findQuery, setFindQuery] = useState("");
  const [findBusy, setFindBusy] = useState(false);
  const [findNote, setFindNote] = useState("");
  const [foundPrices, setFoundPrices] = useState<FoundPrice[]>([]);
  /** The founder's own wish list: one item per line, each priced from a real page. */
  const [wantedItems, setWantedItems] = useState("");
  const [wantedBusy, setWantedBusy] = useState(false);
  const [wantedNote, setWantedNote] = useState("");
  const [wantedGroups, setWantedGroups] = useState<
    { item: string; options: FoundPrice[]; selected?: FoundPrice; error?: string }[]
  >([]);
  const [packBusy, setPackBusy] = useState(false);
  const [packNote, setPackNote] = useState("");
  const industryPackKey = resolveStarterPack({ industry: industry ?? undefined }).pack.key;
  const [packIndustry, setPackIndustry] = useState(industryPackKey);
  const [packTouched, setPackTouched] = useState(false);
  const [packIndustries, setPackIndustries] = useState<string[]>(["any"]);
  useEffect(() => {
    if (!packTouched) setPackIndustry(industryPackKey);
  }, [industryPackKey, packTouched]);
  const [priceBusy, setPriceBusy] = useState<number | null>(null);
  const [priceResults, setPriceResults] = useState<Record<number, ProductPageReading>>({});
  /** Links pasted for the wish list, and what each page answered. */
  const [storeLinks, setStoreLinks] = useState("");
  const [linksBusy, setLinksBusy] = useState(false);
  const [linkResults, setLinkResults] = useState<
    { url: string; reading?: ProductPageReading; error?: string }[]
  >([]);
  /** Store search: results are links to open, never prices. */
  const [searchQuery, setSearchQuery] = useState("");
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchResults, setSearchResults] = useState<ProductSearchResult[]>([]);
  const [searchNote, setSearchNote] = useState("");
  const [readingUrl, setReadingUrl] = useState<string | null>(null);
  /** Read the linked product page and show its prices for the founder to pick. */
  const checkPrice = async (index: number) => {
    const url = equipment[index]?.priceLink.trim() ?? "";
    if (!url) {
      toast.error("Paste the product page link first.");
      return;
    }
    setPriceBusy(index);
    try {
      const reading = await readPrice({ data: { url } });
      setPriceResults((current) => ({ ...current, [index]: reading }));
      toast.success(
        `Read ${reading.prices.length} price${reading.prices.length === 1 ? "" : "s"} from ${reading.store}. Pick the one to use.`,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "That product page could not be read.");
    } finally {
      setPriceBusy(null);
    }
  };
  /** Read every pasted store link, one page at a time, and report each result. */
  const readStoreLinks = async () => {
    const urls = parseProductLinks(storeLinks);
    if (!urls.length) {
      toast.error("Paste at least one product link that starts with https://");
      return;
    }
    setLinksBusy(true);
    const results: { url: string; reading?: ProductPageReading; error?: string }[] = [];
    for (const url of urls) {
      try {
        results.push({ url, reading: await readPrice({ data: { url } }) });
      } catch (error) {
        results.push({
          url,
          error: error instanceof Error ? error.message : "That page could not be read.",
        });
      }
    }
    setLinkResults(results);
    setLinksBusy(false);
    const read = results.filter((item) => item.reading).length;
    toast.success(
      `${read} of ${urls.length} page${urls.length === 1 ? "" : "s"} read. Pick a price for each item you will buy.`,
    );
  };
  const searchStores = async () => {
    const query = searchQuery.trim();
    if (!query) return;
    setSearchBusy(true);
    setSearchNote("");
    setSearchResults([]);
    try {
      const result = await searchStorePages({ data: { query } });
      setSearchResults(result.results);
      if (!result.configured)
        setSearchNote("Price search is not available just now. Paste a product link instead.");
      else if (!result.results.length)
        setSearchNote("No store page came back. Try a shorter item name, or paste a link.");
    } catch (error) {
      setSearchNote(error instanceof Error ? error.message : "The store search could not run.");
    } finally {
      setSearchBusy(false);
    }
  };
  /** Read one result the founder picked from the search. */
  const readSearchResult = async (url: string) => {
    setReadingUrl(url);
    try {
      const reading = await readPrice({ data: { url } });
      setLinkResults((items) => [...items.filter((item) => item.url !== url), { url, reading }]);
    } catch (error) {
      setLinkResults((items) => [
        ...items.filter((item) => item.url !== url),
        {
          url,
          error: error instanceof Error ? error.message : "That page could not be read.",
        },
      ]);
    } finally {
      setReadingUrl(null);
    }
  };
  /** Add a shared-price row as a budget line. Freight, tax and purpose stay blank. */
  const addFoundLine = (
    price: FoundPrice,
    quantity = 1,
    notify = true,
    options: { suggested?: boolean } = {},
  ) => {
    const suggested = Boolean(options.suggested);
    const line: EquipmentDraft = {
      ...newEquipment(),
      vendor: price.storeName,
      quantity: String(quantity),
      unitCost: String(price.priceCents / 100),
      priceLink: price.productUrl,
      priceSource: `${suggested ? "Suggested starter-pack item; " : ""}${price.storeName}, “${price.productName.slice(0, 120)}”, ${price.productUrl}, ${price.readLabel}${price.old ? " (old — confirm)" : ""}${price.variant ? `, ${price.variant}` : ""}`,
      suggested,
    };
    setEquipment((items) => [...items, line]);
    setFoundPrices((items) => items.filter((item) => item.productUrl !== price.productUrl));
    if (notify) toast.success(`Added ${price.productName.slice(0, 40)} at ${price.priceText}.`);
  };

  const findPriceNow = async () => {
    const query = findQuery.trim();
    if (query.length < 3) return;
    setFindBusy(true);
    setFindNote("");
    setFoundPrices([]);
    try {
      const result = await findSavedPrice({ data: { query, industry: packIndustry } });
      if (result.status === "saved" || result.status === "found") {
        const options = result.options?.length
          ? result.options
          : result.price
            ? [result.price]
            : [];
        setFoundPrices(options);
        setFindNote(
          result.status === "saved"
            ? `Price saved from another search. ${options[0]?.old ? "It is old. Confirm it on the store page." : "Read from the store page."}`
            : options.length > 1
              ? `Found ${options.length} real store prices and saved them to the shared table. Pick the one that fits your project.`
              : "Found on a store page and saved to the shared table.",
        );
      } else if (result.status === "no_key") {
        setFindNote("AutoGrant cannot look this up just now. Paste the store link below.");
      } else if (result.status === "key_refused") {
        setFindNote("The search key was refused. Paste the store link below.");
      } else if (result.status === "budget") {
        setFindNote(
          `The free searches for this month are used (${result.used} of ${result.cap}). Paste a store link, or read a saved price.`,
        );
      } else if (result.status === "not_found") {
        setFindNote("No price found yet. Tell us the exact model, or paste the store link below.");
      } else {
        setFindNote("The search did not answer. Paste the store link below.");
      }
    } catch (error) {
      setFindNote(
        error instanceof Error ? error.message : "The price lookup could not run just now.",
      );
    } finally {
      setFindBusy(false);
    }
  };

  /**
   * Name several items once. Each line goes through the same shared price table
   * as a single search: a real store page, a real price, and the read date. It
   * never produces an estimate or a market guess.
   */
  const findWantedItems = async () => {
    const items = [
      ...new Set(
        wantedItems
          .split(/\r?\n|,/u)
          .map((item) => item.replace(/\s+/gu, " ").trim())
          .filter((item) => item.length >= 3),
      ),
    ].slice(0, 5);
    if (!items.length) {
      toast.error("Name at least one item, one per line.");
      return;
    }
    setWantedBusy(true);
    setWantedNote("");
    setWantedGroups([]);
    const groups: { item: string; options: FoundPrice[]; error?: string }[] = [];
    let blocker = "";
    for (const item of items) {
      try {
        const result = await findSavedPrice({ data: { query: item, industry: packIndustry } });
        if (result.status === "saved" || result.status === "found") {
          const options = result.options?.length
            ? result.options
            : result.price
              ? [result.price]
              : [];
          if (options.length) {
            groups.push({ item, options });
          } else {
            groups.push({
              item,
              options: [],
              error: "No real price found. Paste a store link for this item.",
            });
          }
        } else {
          let error = "No real price found. Paste a store link for this item.";
          if (result.status === "no_key") {
            blocker = "Paste a store link for each item.";
            error = blocker;
          } else if (result.status === "budget") {
            blocker = `The free searches for this month are used (${result.used} of ${result.cap}). Paste a store link for the missing items.`;
            error = blocker;
          } else if (result.status === "key_refused") {
            blocker = "The search key was refused. Paste a store link for each item.";
            error = blocker;
          }
          groups.push({ item, options: [], error });
        }
      } catch {
        groups.push({
          item,
          options: [],
          error: "The price lookup did not answer. Paste a store link for this item.",
        });
      }
    }
    setWantedBusy(false);
    setWantedGroups(groups);
    const withOptions = groups.filter((group) => group.options.length > 0);
    const missing = groups
      .filter((group) => group.options.length === 0)
      .map((group) => group.item);
    if (withOptions.length) {
      setWantedNote(
        `Found real prices for ${withOptions.length} item${withOptions.length === 1 ? "" : "s"}. Pick one option for each item before it is added.${missing.length ? ` No real price found for: ${missing.join(", ")}. Paste a store link for each.` : ""}`,
      );
    } else {
      setWantedNote(
        blocker ||
          `No real price found for: ${missing.join(", ")}. Paste a store link for each item. AutoGrant will read the price from the page.`,
      );
    }
  };

  /** Add the option the Applicant picked for one bulk-lookup item. */
  const chooseWantedOption = (item: string, price: FoundPrice) => {
    addFoundLine(price, 1, false);
    setWantedGroups((groups) =>
      groups.map((group) =>
        group.item === item ? { ...group, selected: price, options: [] } : group,
      ),
    );
    toast.success(`Added ${price.productName.slice(0, 40)} at ${price.priceText}.`);
  };

  useEffect(() => {
    let active = true;
    readPackIndustries()
      .then((result) => {
        if (active && result.industries.length) setPackIndustries(result.industries);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [readPackIndustries]);

  const loadStarterPack = async () => {
    setPackBusy(true);
    setPackNote("");
    try {
      const pack = await readStarterPack({ data: { industry: packIndustry } });
      const withPrice = pack.items.filter((item) => item.price);
      const missing = pack.items.filter((item) => !item.price).map((item) => item.label);
      for (const item of withPrice) addFoundLine(item.price!, item.quantity, true, { suggested: true });
      setPackNote(
        withPrice.length
          ? `Added ${withPrice.length} ${pack.packLabel.toLowerCase()} items with real prices and links. Treat them as suggested starter-pack items; check each one fits this project.${missing.length ? ` No price yet for: ${missing.join(", ")}.` : ""}`
          : `The ${pack.packLabel} pack has no prices yet. Add the items from store links.`,
      );
    } catch (error) {
      setPackNote(
        error instanceof Error ? error.message : "The starter pack could not be read just now.",
      );
    } finally {
      setPackBusy(false);
    }
  };

  /** Add a line from a page the founder linked: store, price and basis only. */
  const addProductLine = (reading: ProductPageReading, price: string) => {
    const readOn = new Date().toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
    const line: EquipmentDraft = {
      ...newEquipment(),
      vendor: reading.store,
      quantity: "1",
      unitCost: price.replace(/[$,]/gu, ""),
      priceLink: reading.url,
      priceSource: `${reading.store}${reading.title ? `, “${reading.title.slice(0, 120)}”` : ""}, ${reading.url}, price read ${readOn}`,
    };
    setEquipment((items) => {
      // An untouched starter row is replaced by the first real item.
      const kept = items.filter((item) =>
        [
          item.vendor,
          item.quantity,
          item.unitCost,
          item.freight,
          item.tax,
          item.purpose,
          item.milestone,
        ].some((value) => value.trim()),
      );
      return [...kept, line];
    });
    setLinkResults((items) => items.filter((item) => item.reading !== reading));
    toast.success(
      "Line added with the store, price and source. Add freight, tax, purpose and milestone.",
    );
  };
  /** Use a price the page printed, and keep the store, link and read date as the basis. */
  const applyPrice = (index: number, price: string) => {
    const reading = priceResults[index];
    if (!reading) return;
    const readOn = new Date().toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
    updateEquipment(index, {
      unitCost: price.replace(/[$,]/gu, ""),
      ...(equipment[index]?.vendor.trim() ? {} : { vendor: reading.store }),
      priceSource: `${reading.store}${reading.title ? `, “${reading.title.slice(0, 120)}”` : ""}, ${reading.url}, price read ${readOn}`,
    });
    setPriceResults((current) => {
      const next = { ...current };
      delete next[index];
      return next;
    });
    toast.success("Unit cost and source set from the page you linked.");
  };
  const copyJustification = async () => {
    try {
      await navigator.clipboard.writeText(justification);
      toast.success("Budget justification copied");
    } catch {
      toast.error("Could not copy the text.");
    }
  };
  const unreplacedPlanning = [...equipment, ...institutional].filter(
    (item) => item.planningEstimate,
  ).length;

  return (
    <div className="space-y-5 text-teal-50">
      {!hideIntro && (
        <div>
          <h4 className="text-base font-bold">Budget</h4>
          <p className="text-sm text-teal-100/80 mt-1">
            Enter costs from quotes or estimates. Enter award terms from the grant notice. This
            sheet adds up the project total, the grant request and the match you need. It will not
            guess a missing amount.
          </p>
        </div>
      )}
      {recordNote && <p className="text-xs text-teal-200">{recordNote}</p>}

      {unreplacedPlanning > 0 && (
        <p
          role="alert"
          className="rounded-xl border border-amber-500 bg-amber-950 p-3 text-xs text-amber-100"
        >
          {unreplacedPlanning} planning estimate{unreplacedPlanning === 1 ? "" : "s"} left.
          Replace each one with your own quote or a written estimate. Confirm each one before you
          finish the budget.
        </p>
      )}

      {savedBudgetDocs.length > 0 && (
        <section className="bg-teal-950 border border-teal-800 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h5 className="font-semibold text-sm">Saved budget files in Vault</h5>
            <span className="text-[11px] font-mono text-teal-200">
              {savedBudgetDocs.length} saved
            </span>
          </div>
          <p className="text-xs text-teal-100/80">
            Budget lines from chat and saved budget justifications stay in your Vault. That way they
            are still here next time.
          </p>
          <div className="space-y-1.5">
            {savedBudgetDocs.map((doc) => (
              <div
                key={doc.id}
                className="flex items-center justify-between gap-2 rounded border border-teal-800 bg-[#062e2f] px-3 py-2 text-xs"
              >
                <span className="truncate text-teal-100">{doc.name}</span>
                {onOpenVaultDoc && (
                  <button
                    type="button"
                    onClick={() => onOpenVaultDoc(doc)}
                    className="shrink-0 text-teal-200 hover:underline font-medium"
                  >
                    View
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="bg-teal-950 border border-teal-800 rounded-xl p-4 space-y-4">
        <h5 className="font-semibold text-sm">Budget track</h5>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            aria-pressed={track === "small_business"}
            onClick={() => setTrack("small_business")}
            className={`px-3 py-2 rounded-lg border text-xs font-semibold ${track === "small_business" ? "border-primary bg-primary/10 text-primary" : "border-border"}`}
          >
            Small Business — Cost lines with quotes
          </button>
          <button
            type="button"
            aria-pressed={track === "federal"}
            onClick={() => setTrack("federal")}
            className={`px-3 py-2 rounded-lg border text-xs font-semibold ${track === "federal" ? "border-primary bg-primary/10 text-primary" : "border-border"}`}
          >
            Federal — SF-424A planning sheet
          </button>
        </div>
        {track === "federal" && (
          <p className="text-sm text-amber-200">
            This is a planning aid only. It does not create or submit the official SF-424A. Check
            each amount against the agency notice. Also check the current federal form.
          </p>
        )}
      </section>

      <section className="bg-teal-950 border border-teal-800 rounded-xl p-4 space-y-4">
        <h5 className="font-semibold text-sm">Grant terms</h5>
        <p className="text-sm text-teal-100/80">
          Copy the award limit and match rate from the grant notice. If the notice does not state
          one, check the box to say so.
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          <label className="space-y-1 text-xs">
            <span className="block font-medium">Most the funder will pay ($)</span>
            <input
              aria-label="Award ceiling"
              type="number"
              min="0"
              step="0.01"
              value={noCeiling ? "" : ceiling}
              disabled={noCeiling}
              onChange={(e) => setCeiling(e.target.value)}
              className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm disabled:opacity-50"
            />
            <span className="flex items-center gap-2 text-sm text-teal-100/80">
              <input
                aria-label="No award ceiling stated"
                type="checkbox"
                checked={noCeiling}
                onChange={(e) => setNoCeiling(e.target.checked)}
              />
              No award limit stated in the notice
            </span>
          </label>
          <label className="space-y-1 text-xs">
            <span className="block font-medium">Match you must put in (% of total cost)</span>
            <input
              aria-label="Cost-sharing percentage"
              type="number"
              min="0"
              max="100"
              step="0.01"
              value={noMatch ? "" : matchPercentage}
              disabled={noMatch}
              onChange={(e) => setMatchPercentage(e.target.value)}
              className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm disabled:opacity-50"
            />
            <span className="flex items-center gap-2 text-sm text-teal-100/80">
              <input
                aria-label="No cost-sharing percentage stated"
                type="checkbox"
                checked={noMatch}
                onChange={(e) => setNoMatch(e.target.checked)}
              />
              No match rate stated in the notice
            </span>
          </label>
        </div>
        {exactAward !== null && (
          <p className="text-xs text-teal-100/80">
            This program pays exactly {formatMoney(exactAward)}. Your grant request must equal that
            amount. It cannot be less.
          </p>
        )}
        {!termsComplete && (
          <p className="text-sm font-medium text-amber-200">
            Enter each term or confirm it is not stated before calculating.
          </p>
        )}
      </section>

      {track === "small_business" ? (
        <>
          <section className="bg-teal-950 border border-teal-800 rounded-xl p-4 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h5 className="font-semibold text-sm">Equipment</h5>
                <p className="text-sm text-teal-100/80">
                  Use a vendor quote for quantity, unit price, freight and tax. Say why you need the
                  item and which goal it supports.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEquipment((items) => [...items, newEquipment()]);
                  onAskMissingDetails?.("equipment");
                }}
                className="px-3 py-2 border border-border rounded-lg text-xs font-semibold"
              >
                Add equipment cost
              </button>
            </div>
            <div className="rounded-lg border border-teal-700/60 bg-[#0b3d3a]/60 p-3 space-y-2">
              <p className="text-sm font-semibold">Name what you need. We find the real prices.</p>
              <p className="text-xs text-teal-100/80">
                Put one item per line. AutoGrant finds a store page and reads its price. It adds the
                line with the link and the date it read. It never guesses a market price.
              </p>
              <textarea
                aria-label="Items you need"
                rows={3}
                maxLength={600}
                value={wantedItems}
                onChange={(event) => setWantedItems(event.target.value)}
                placeholder={"e.g. commercial vacuum\n2 work tables\nbooking software"}
                className="w-full rounded-lg border border-border bg-card px-3 py-2 text-xs"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={wantedBusy || wantedItems.trim().length < 3}
                  onClick={() => void findWantedItems()}
                  className="rounded-lg border border-teal-600 px-3 py-2 text-xs font-semibold text-teal-50 disabled:opacity-40"
                >
                  {wantedBusy ? "Finding real prices…" : "Find real prices for these items"}
                </button>
              </div>
              {wantedNote && <p className="text-xs text-amber-300">{wantedNote}</p>}
              {wantedGroups.length > 0 && (
                <div className="space-y-2">
                  {wantedGroups.map((group) => (
                    <div
                      key={group.item}
                      className="rounded border border-teal-700 bg-[#062e2f] p-2 text-xs"
                    >
                      <p className="font-semibold text-teal-100">{group.item}</p>
                      {group.selected ? (
                        <p className="text-teal-100/80">
                          Added {group.selected.priceText} · {group.selected.productName} · {group.selected.storeName}
                        </p>
                      ) : group.options.length > 0 ? (
                        <>
                          <p className="text-teal-100/80">
                            Pick one of {group.options.length} real store price
                            {group.options.length === 1 ? "" : "s"}:
                          </p>
                          <div className="mt-1 space-y-1">
                            {group.options.map((option) => (
                              <div key={`${option.productUrl}-${option.priceCents}`}>
                                <button
                                  type="button"
                                  onClick={() => chooseWantedOption(group.item, option)}
                                  className="rounded border border-teal-700 px-2 py-1 text-[11px] text-teal-100"
                                >
                                  Use {option.priceText} and add the line
                                </button>
                                <span className="ml-2 text-teal-100/80">
                                  {option.storeName} · {option.productName} · {option.readLabel}
                                  {option.old ? " · old — confirm" : ""}
                                </span>
                              </div>
                            ))}
                          </div>
                        </>
                      ) : (
                        <p className="text-amber-300">
                          {group.error ?? "No real price found. Paste a store link for this item."}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-lg border border-teal-700/60 bg-[#0b3d3a]/60 p-3 space-y-2">
              <p className="text-sm font-semibold">Find a real price (saved for every user)</p>
              <p className="text-xs text-teal-100/80">
                AutoGrant looks for the store page and reads the price it shows. It saves the price
                with the link and the date. It does not search the same product twice. If it finds
                no price, it says so. Then it asks for the model or a store link.
              </p>
              <div className="flex flex-wrap items-end gap-2">
                <label className="min-w-[13rem] flex-1 space-y-1 text-xs">
                  <span className="block font-medium">Item</span>
                  <input
                    aria-label="Find a price"
                    value={findQuery}
                    onChange={(event) => setFindQuery(event.target.value)}
                    maxLength={120}
                    placeholder="e.g. commercial vacuum"
                    className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm"
                  />
                </label>
                <button
                  type="button"
                  disabled={findBusy || findQuery.trim().length < 3}
                  onClick={() => void findPriceNow()}
                  className="rounded-lg border border-teal-600 px-3 py-2 text-xs font-semibold text-teal-50 disabled:opacity-40"
                >
                  {findBusy ? "Looking…" : "Find price"}
                </button>
                <label className="space-y-1 text-xs">
                  <span className="block font-medium">Pack</span>
                  <select
                    aria-label="Starter pack industry"
                    value={packIndustry}
                    onChange={(event) => {
                      setPackTouched(true);
                      setPackIndustry(event.target.value);
                    }}
                    className="rounded-lg border border-border bg-card px-2 py-2 text-sm"
                  >
                    {[...new Set(["any", packIndustry, ...packIndustries])].map((value) => (
                      <option key={value} value={value}>
                        {starterPackFor(value).label}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  disabled={packBusy}
                  onClick={() => void loadStarterPack()}
                  className="rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40"
                >
                  {packBusy ? "Loading pack…" : "Add starter pack"}
                </button>
              </div>
              {findNote && <p className="text-xs text-amber-300">{findNote}</p>}
              {packNote && <p className="text-xs text-teal-100/80">{packNote}</p>}
              {foundPrices.length > 0 && (
                <div className="space-y-2">
                  {foundPrices.length > 1 && (
                    <p className="text-xs text-teal-100/80">
                      Pick one of {foundPrices.length} real store prices. Each option keeps its store
                      name, link and read date.
                    </p>
                  )}
                  {foundPrices.map((foundPrice) => (
                    <div
                      key={foundPrice.productUrl}
                      className="rounded border border-teal-700 bg-[#062e2f] p-2 text-xs"
                    >
                      <p className="font-semibold text-teal-100">
                        {foundPrice.priceText} · {foundPrice.productName}
                      </p>
                      <p className="text-teal-100/80">
                        {foundPrice.storeName}
                        {foundPrice.variant ? ` · ${foundPrice.variant}` : ""} ·{" "}
                        {foundPrice.readLabel}
                        {foundPrice.old ? " · old — confirm" : ""}
                      </p>
                      <a
                        href={foundPrice.productUrl}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="text-teal-200 underline"
                      >
                        Store page
                      </a>
                      <div className="mt-1">
                        <button
                          type="button"
                          onClick={() => addFoundLine(foundPrice)}
                          className="rounded border border-teal-700 px-2 py-1 text-[11px] text-teal-100"
                        >
                          Use {foundPrice.priceText} and add the line
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-lg border border-primary/40 bg-[#0b3d3a]/60 p-3 space-y-2">
              <p className="text-sm font-semibold">Read prices from store links</p>
              <p className="text-xs text-teal-100/80">
                Paste one product link per line. AutoGrant reads the price on the page. It adds a
                line with the store, the price and the source. You still enter freight, tax, purpose
                and milestone.
              </p>
              <div className="flex flex-wrap items-end gap-2">
                <label className="min-w-[14rem] flex-1 space-y-1 text-xs">
                  <span className="block font-medium">Find a product page</span>
                  <input
                    aria-label="Product search"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    maxLength={120}
                    placeholder="e.g. commercial vacuum"
                    className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm"
                  />
                </label>
                <button
                  type="button"
                  disabled={searchBusy || searchQuery.trim().length < 3}
                  onClick={() => void searchStores()}
                  className="rounded-lg border border-border px-3 py-2 text-xs font-semibold disabled:opacity-40"
                >
                  {searchBusy ? "Searching…" : "Search stores"}
                </button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Search returns store pages, not prices. Pick one. AutoGrant then reads the price on
                the page.
              </p>
              {searchNote && <p className="text-xs text-amber-300">{searchNote}</p>}
              {searchResults.map((result) => (
                <div
                  key={result.url}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-teal-800 bg-[#062e2f] p-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-teal-50">{result.title}</p>
                    <p className="truncate text-[11px] text-muted-foreground">{result.host}</p>
                  </div>
                  <button
                    type="button"
                    disabled={readingUrl === result.url}
                    onClick={() => void readSearchResult(result.url)}
                    className="shrink-0 rounded border border-teal-700 px-2 py-1 text-[11px] text-teal-100 disabled:opacity-50"
                  >
                    {readingUrl === result.url ? "Reading…" : "Read price"}
                  </button>
                </div>
              ))}
              <textarea
                aria-label="Store product links"
                rows={3}
                maxLength={4000}
                value={storeLinks}
                onChange={(event) => setStoreLinks(event.target.value)}
                placeholder={
                  "https://www.example-store.com/product/…\nhttps://www.example-supply.com/item/…"
                }
                className="w-full rounded-lg border border-border bg-card px-3 py-2 text-xs"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={linksBusy || !storeLinks.trim()}
                  onClick={() => void readStoreLinks()}
                  className="rounded-lg border border-border px-3 py-2 text-xs font-semibold disabled:opacity-40"
                >
                  {linksBusy ? "Reading links…" : "Read prices from links"}
                </button>
              </div>
              {linkResults.map((result) => {
                const reading = result.reading;
                return (
                  <div
                    key={result.url}
                    className="space-y-1 rounded border border-teal-800 bg-[#062e2f] p-2 text-xs"
                  >
                    <p className="truncate text-teal-200/70">{result.url}</p>
                    {reading ? (
                      <>
                        <p className="font-semibold text-teal-50">
                          {reading.title || reading.store}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {reading.store} · pick the price you will use:
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {reading.prices.map((price) => (
                            <button
                              key={price}
                              type="button"
                              onClick={() => addProductLine(reading, price)}
                              className="rounded border border-teal-700 px-2 py-1 text-[11px] text-teal-100"
                            >
                              Use {price} and add the line
                            </button>
                          ))}
                        </div>
                      </>
                    ) : (
                      <p className="text-amber-700">{result.error}</p>
                    )}
                  </div>
                );
              })}
            </div>
            {equipment.map((item, index) => (
              <div key={index} className="border-t border-teal-700 pt-3 space-y-2">
                <div className="grid gap-3 md:grid-cols-4 items-end">
                  <TextField
                    label="Vendor"
                    value={item.vendor}
                    onChange={(vendor) => updateEquipment(index, { vendor })}
                  />
                  <NumberField
                    label="Quantity"
                    value={item.quantity}
                    onChange={(quantity) => updateEquipment(index, { quantity })}
                  />
                  <NumberField
                    label="Unit cost ($)"
                    value={item.unitCost}
                    onChange={(unitCost) => updateEquipment(index, { unitCost })}
                  />
                  <NumberField
                    label="Freight ($)"
                    value={item.freight}
                    onChange={(freight) => updateEquipment(index, { freight })}
                  />
                  <NumberField
                    label="Tax ($)"
                    value={item.tax}
                    onChange={(tax) => updateEquipment(index, { tax })}
                  />
                  <TextField
                    label="What will this cost support?"
                    value={item.purpose}
                    onChange={(purpose) => updateEquipment(index, { purpose })}
                  />
                  <TextField
                    label="Goal or milestone"
                    value={item.milestone}
                    onChange={(milestone) => updateEquipment(index, { milestone })}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onAskMissingDetails?.(`equipment item ${index + 1}`, {
                        vendor: item.vendor,
                        quantity: item.quantity,
                        unitCost: item.unitCost,
                        freight: item.freight,
                        tax: item.tax,
                        purpose: item.purpose,
                        milestone: item.milestone,
                        priceLink: item.priceLink,
                      })
                    }
                    className="py-2 text-xs text-primary underline"
                  >
                    Ask Copilot about this line
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove equipment item ${index + 1}`}
                    onClick={() => setEquipment((items) => items.filter((_, row) => row !== index))}
                    className="py-2 text-xs text-muted-foreground"
                  >
                    Remove
                  </button>
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <label className="min-w-[16rem] flex-1 space-y-1 text-xs">
                    <span className="block font-medium">Product link (optional)</span>
                    <input
                      aria-label={`Product link for equipment item ${index + 1}`}
                      type="url"
                      value={item.priceLink}
                      onChange={(event) =>
                        updateEquipment(index, { priceLink: event.target.value })
                      }
                      maxLength={2048}
                      placeholder="https://store.example/product"
                      className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={priceBusy === index || !item.priceLink.trim()}
                    onClick={() => void checkPrice(index)}
                    className="rounded-lg border border-border px-3 py-2 text-xs font-semibold disabled:opacity-40"
                  >
                    {priceBusy === index ? "Reading…" : "Read price from link"}
                  </button>
                  {item.priceSource && (
                    <p className="basis-full text-[11px] text-teal-200">
                      Basis: {item.priceSource}
                    </p>
                  )}
                  {priceResults[index] && (
                    <div className="flex basis-full flex-wrap items-center gap-2">
                      <span className="text-[11px] text-muted-foreground">
                        {priceResults[index]?.title || priceResults[index]?.store} · pick the price
                        you will use:
                      </span>
                      {(priceResults[index]?.prices ?? []).map((price) => (
                        <button
                          key={price}
                          type="button"
                          onClick={() => applyPrice(index, price)}
                          className="rounded border border-teal-700 px-2 py-1 text-[11px] text-teal-100"
                        >
                          {price}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {item.suggested && (
                  <p className="text-[11px] text-teal-200">
                    Suggested starter-pack item. Check that this item and price fit this project
                    before you use it.
                  </p>
                )}
                {!item.priceSource.trim() && (
                  <label className="block space-y-1 text-xs">
                    <span className="block font-medium">Quote or documented basis</span>
                    <input
                      type="text"
                      value={item.basis}
                      onChange={(event) => updateEquipment(index, { basis: event.target.value })}
                      maxLength={500}
                      placeholder="e.g. Vendor quote Q-104, dated Dec 10; or a documented cost estimate"
                      className="w-full rounded-lg border border-teal-700 bg-[#062e2f] px-3 py-2 text-base text-white placeholder:text-slate-500"
                    />
                    <span className="block text-[11px] text-teal-200/80">
                      Use your own quote or a documented estimate. A store page read above fills the
                      basis automatically.
                    </span>
                  </label>
                )}
                {item.planningEstimate && (
                  <p className="text-[11px] font-semibold text-amber-300">
                    Estimate — planning line, not complete.
                  </p>
                )}
              </div>
            ))}
            {equipment.length === 0 && (
              <p className="text-sm text-teal-200/70">
                No equipment costs. Add a line only if you need equipment for the project.
              </p>
            )}
          </section>
          <section className="bg-teal-950 border border-teal-800 rounded-xl p-4 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h5 className="font-semibold text-sm">Other project costs</h5>
                <p className="text-sm text-teal-100/80">
                  Use this for costs that are not equipment. Name the category and show the quote or
                  math behind the amount. Say what it pays for and which goal it supports.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setInstitutional((items) => [...items, newInstitutional()]);
                  onAskMissingDetails?.("other project cost");
                }}
                className="px-3 py-2 border border-border rounded-lg text-xs font-semibold"
              >
                Add another cost
              </button>
            </div>
            {institutional.map((item, index) => {
              const autoBasis = isAutoPlanningBasis(item.basis);
              const canConfirm = Boolean(item.basis.trim()) && !autoBasis;
              const confirmed = item.estimateConfirmed && !item.planningEstimate;
              return (
                <div key={index} className="space-y-2 border-t border-teal-700 pt-3">
                  <div className="grid gap-3 md:grid-cols-3 items-end">
                    <TextField
                      label="Category"
                      value={item.category}
                      onChange={(category) => updateInstitutional(index, { category })}
                    />
                    <TextField
                      label="Quote or estimate basis"
                      value={item.basis}
                      onChange={(basis) => updateInstitutional(index, { basis })}
                    />
                    <NumberField
                      label="Amount ($)"
                      value={item.amount}
                      onChange={(amount) => updateInstitutional(index, { amount })}
                    />
                    <TextField
                      label="What will this cost support?"
                      value={item.purpose}
                      onChange={(purpose) => updateInstitutional(index, { purpose })}
                    />
                    <TextField
                      label="Goal or milestone"
                      value={item.milestone}
                      onChange={(milestone) => updateInstitutional(index, { milestone })}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        onAskMissingDetails?.(`other project cost ${index + 1}`, {
                          category: item.category,
                          basis: item.basis,
                          amount: item.amount,
                          purpose: item.purpose,
                          milestone: item.milestone,
                        })
                      }
                      className="py-2 text-xs text-primary underline"
                    >
                      Ask Copilot about this line
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove institutional item ${index + 1}`}
                      onClick={() =>
                        setInstitutional((items) => items.filter((_, row) => row !== index))
                      }
                      className="py-2 text-xs text-muted-foreground"
                    >
                      Remove
                    </button>
                  </div>
                  {(item.planningEstimate || item.estimateConfirmed || item.suggested) && (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {item.planningEstimate ? (
                        <span className="rounded bg-amber-300 px-2 py-0.5 font-bold text-slate-900">
                          Estimate — planning line, not complete
                        </span>
                      ) : null}
                      {item.estimateConfirmed ? (
                        <span className="rounded border border-teal-500 px-2 py-0.5 font-semibold text-teal-100">
                          Estimate — confirmed by you
                        </span>
                      ) : null}
                      {item.suggested && !item.planningEstimate && !item.estimateConfirmed ? (
                        <span className="rounded border border-teal-700 px-2 py-0.5 text-teal-100">
                          Suggested cost
                        </span>
                      ) : null}
                      {(item.planningEstimate || item.estimateConfirmed) && (
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            aria-label={`Confirm replacement quote or basis for cost ${index + 1}`}
                            checked={confirmed}
                            disabled={!confirmed && !canConfirm}
                            onChange={(event) => {
                              if (event.target.checked)
                                updateInstitutional(index, {
                                  planningEstimate: false,
                                  estimateConfirmed: true,
                                });
                              else
                                updateInstitutional(index, {
                                  planningEstimate: true,
                                  estimateConfirmed: false,
                                });
                            }}
                          />
                          I replaced this with my own quote or documented estimate
                        </label>
                      )}
                    </div>
                  )}
                  {item.planningEstimate && (
                    <p className="text-[11px] text-amber-300">
                      {autoBasis
                        ? "Replace the automatic split above with your own quote or documented estimate. Then check the box."
                        : "Check the box to confirm this is your own quote or documented estimate."}
                    </p>
                  )}
                </div>
              );
            })}
            {institutional.length === 0 && (
              <p className="text-sm text-teal-200/70">
                No other project costs. Add a line for each cost that is not equipment.
              </p>
            )}
          </section>
        </>
      ) : (
        <section className="bg-teal-950 border border-teal-800 rounded-xl p-4 space-y-3">
          <h5 className="font-semibold text-sm">Federal cost categories</h5>
          <p className="text-sm text-teal-100/80">
            Enter the amount you ask for in each category from the federal notice. Use 0 for
            categories with no cost. Check that the notice allows each cost.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {federalBudgetCategoryNames.map((category) => (
              <NumberField
                key={category}
                label={`${category} ($)`}
                value={
                  Number.isFinite(federalCosts[category]) ? String(federalCosts[category]) : ""
                }
                onChange={(value) =>
                  setFederalCosts((costs) => ({ ...costs, [category]: numberValue(value) }))
                }
              />
            ))}
          </div>
          <IndirectCostHelper
            onUse={(amount) => setFederalCosts((costs) => ({ ...costs, "Indirect costs": amount }))}
          />
        </section>
      )}

      {termsComplete && !costsComplete && (
        <p className="text-sm font-medium text-amber-200">
          Enter each amount, or 0 if there is no cost, before you calculate. Use a quote or estimate
          as your source.
        </p>
      )}
      {(() => {
        const lines = [
          ...equipment
            .map((line) => ({
              label: `${line.vendor} ${line.purpose}`.trim(),
              amount: (Number(line.quantity) || 0) * (Number(line.unitCost) || 0),
            }))
            .filter((line) => line.label),
          ...institutional
            .map((line) => ({
              label: `${line.category} ${line.basis}`.trim(),
              amount: Number(line.amount) || 0,
            }))
            .filter((line) => line.label),
        ];
        const findings = unallowableCostFindings(lines, funderExclusions);
        if (!findings.length && !funderExclusions.length) return null;
        return (
          <section
            role="alert"
            className="bg-amber-950 border border-amber-600 rounded-xl p-4 space-y-2 text-amber-100"
          >
            <h5 className="font-semibold text-sm">Costs to check before you submit</h5>
            {funderExclusions.length > 0 && (
              <p className="text-xs">
                This grant&apos;s notice says the money may not pay for:{" "}
                {funderExclusions.join(", ")}.
              </p>
            )}
            {findings.length > 0 && (
              <>
                <p className="text-xs">{unallowableSummary(findings)}</p>
                <ul className="space-y-1">
                  {findings.map((finding: UnallowableFinding) => (
                    <li key={`${finding.rule}:${finding.label}`} className="text-xs">
                      <span className="font-semibold">{finding.rule}:</span> {finding.label} —{" "}
                      {finding.detail}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        );
      })()}
      {initialFromOtherGrant && (
        <p className="rounded-xl border border-teal-200 bg-teal-50 p-3 text-xs text-teal-800">
          You started from your last budget. The lines and prices are yours. Check each one for this
          funder. If the cap below is smaller, fit the lines to it.
        </p>
      )}
      {!termsComplete || !costsComplete || !calculation ? null : ceilingValue === null ||
        !Number.isFinite(ceilingValue) ? null : (
        <section
          className={`rounded-xl border p-4 space-y-2 ${capExceeded ? "border-red-200 bg-red-50" : "border-teal-200 bg-teal-50"}`}
        >
          <h5 className={`font-semibold text-sm ${capExceeded ? "text-red-800" : "text-teal-900"}`}>
            {capExceeded ? "This budget asks for more than the cap" : "This budget fits the cap"}
          </h5>
          <p className={`text-xs ${capExceeded ? "text-red-700" : "text-teal-800"}`}>
            The funder&apos;s maximum is <strong>{formatMoney(ceilingValue)}</strong>. Your request
            is <strong>{formatMoney(calculation.grantRequest)}</strong>.{" "}
            {capExceeded
              ? `That is ${formatMoney(calculation.grantRequest - ceilingValue)} over the cap. A reviewer can reject a budget above the limit.`
              : "That is inside the cap."}
          </p>
          {capExceeded && (
            <button
              type="button"
              onClick={fitBudget}
              className="rounded-lg bg-amber-300 px-3 py-2 text-xs font-bold text-slate-900 hover:bg-amber-200"
            >
              Fit my budget to {formatMoney(ceilingValue)}
            </button>
          )}
        </section>
      )}

      {targetAward !== null && awardGap > 0.004 && (
        <section className="rounded-xl border border-teal-700 bg-teal-950 p-4 space-y-3">
          <div className="space-y-1">
            <h5 className="font-semibold text-sm">
              {fixedAward !== null
                ? "Use the exact award"
                : "You are not asking for the full award"}
            </h5>
            <p className="text-xs text-teal-100/80">
              {fixedAward !== null
                ? `This program pays exactly ${formatMoney(fixedAward)}. Add cost lines so your request equals it.`
                : `Your request is ${formatMoney(calculation?.grantRequest ?? 0)} of ${formatMoney(targetAward)}. You can add launch costs or keep your lean budget.`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={maximizeAward}
              className="rounded-lg bg-amber-300 px-3 py-2 text-xs font-bold text-slate-900 hover:bg-amber-200"
            >
              {`Maximize Grant (${formatAward(targetAward)})`}
            </button>
            {fixedAward === null && (
              <button
                type="button"
                aria-pressed={requestStrategy === "keep"}
                onClick={keepWishlist}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold ${requestStrategy === "keep" ? "border-primary bg-primary/10 text-primary" : "border-teal-600 text-teal-50"}`}
              >
                {`Keep Exact Wishlist (${formatAward(calculation?.grantRequest ?? 0)})`}
              </button>
            )}
          </div>
          <p className="text-xs text-teal-100/80">
            Added lines are planning estimates. Replace each basis with your own quote or estimate.
          </p>
          {requestStrategy === "keep" && fixedAward === null && (
            <p className="text-xs text-teal-100/80">
              You kept your exact wishlist. The budget narrative will explain the lean request.
            </p>
          )}
        </section>
      )}

      {!termsComplete || !costsComplete ? null : calculation && !calculation.valid ? (
        <section
          role="alert"
          className="bg-red-950 border border-red-700 rounded-xl p-4 space-y-1 text-red-100"
        >
          <h5 className="font-semibold text-sm">Review the budget</h5>
          {calculation.errors.map((error) => (
            <p key={error} className="text-xs text-destructive">
              {error}
            </p>
          ))}
        </section>
      ) : (
        calculation && (
          <section className="bg-teal-950 border border-teal-700 rounded-xl p-4 space-y-3">
            <h5 className="font-semibold text-sm">Budget totals</h5>
            <div className="grid gap-2 sm:grid-cols-2 text-sm">
              {track === "federal" ? (
                <p>
                  Federal category total:{" "}
                  <strong>{formatMoney(calculation.totalProjectCost)}</strong>
                </p>
              ) : (
                <>
                  <p>
                    Equipment: <strong>{formatMoney(calculation.equipmentTotal)}</strong>
                  </p>
                  <p>
                    Institutional: <strong>{formatMoney(calculation.institutionalTotal)}</strong>
                  </p>
                </>
              )}
              <p>
                Total project cost: <strong>{formatMoney(calculation.totalProjectCost)}</strong>
              </p>
              <p>
                Grant request: <strong>{formatMoney(calculation.grantRequest)}</strong>
              </p>
              <p>
                Required match: <strong>{formatMoney(calculation.requiredMatch)}</strong>
              </p>
            </div>
            <label className="block text-xs font-semibold" htmlFor="budget-justification">
              Plain-English budget justification
            </label>
            <textarea
              id="budget-justification"
              readOnly
              value={justification}
              className="w-full min-h-28 rounded-lg border border-teal-700 bg-[#062e2f] p-3 text-sm leading-relaxed text-white"
            />
            <button
              type="button"
              onClick={copyJustification}
              className="px-3 py-2 border border-teal-600 rounded-lg text-sm font-semibold text-white hover:bg-teal-900"
            >
              Copy justification
            </button>
          </section>
        )
      )}
    </div>
  );
}

function TextField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="space-y-1 text-xs">
      <span className="block font-medium">{label}</span>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-lg border border-teal-700 bg-[#062e2f] px-3 py-2 text-base text-white placeholder:text-slate-500"
      />
    </label>
  );
}

function NumberField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="space-y-1 text-xs">
      <span className="block font-medium">{label}</span>
      <input
        type="number"
        min="0"
        step="0.01"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-lg border border-teal-700 bg-[#062e2f] px-3 py-2 text-base text-white placeholder:text-slate-500"
      />
    </label>
  );
}
