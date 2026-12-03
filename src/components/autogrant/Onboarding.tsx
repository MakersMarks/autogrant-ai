import { useId, useState } from "react";
import { OFFICIAL_SECTORS, sectorName } from "@/lib/grants";
import { parseLocation, recomposeLocation, stateCodeFromLocation } from "@/lib/grants-gov/rules";
import { useDeviceLocation } from "@/lib/location/use-device-location";

export type ProfileInput = {
  project_name?: string;
  entity_type: string;
  sector_code: string;
  industry?: string;
  funding_goal: string;
  demographics: string[];
  lifecycle_stage: string;
  location: string;
  funding_purpose: string;
  voice_sample?: string;
};

/** One answer choice: the stored value, the label, and plain-language help. */
export type Choice = {
  value: string;
  label: string;
  help: string;
};

export const US_STATE_OPTIONS = [
  ["AL", "Alabama"],
  ["AK", "Alaska"],
  ["AZ", "Arizona"],
  ["AR", "Arkansas"],
  ["CA", "California"],
  ["CO", "Colorado"],
  ["CT", "Connecticut"],
  ["DE", "Delaware"],
  ["FL", "Florida"],
  ["GA", "Georgia"],
  ["HI", "Hawaii"],
  ["ID", "Idaho"],
  ["IL", "Illinois"],
  ["IN", "Indiana"],
  ["IA", "Iowa"],
  ["KS", "Kansas"],
  ["KY", "Kentucky"],
  ["LA", "Louisiana"],
  ["ME", "Maine"],
  ["MD", "Maryland"],
  ["MA", "Massachusetts"],
  ["MI", "Michigan"],
  ["MN", "Minnesota"],
  ["MS", "Mississippi"],
  ["MO", "Missouri"],
  ["MT", "Montana"],
  ["NE", "Nebraska"],
  ["NV", "Nevada"],
  ["NH", "New Hampshire"],
  ["NJ", "New Jersey"],
  ["NM", "New Mexico"],
  ["NY", "New York"],
  ["NC", "North Carolina"],
  ["ND", "North Dakota"],
  ["OH", "Ohio"],
  ["OK", "Oklahoma"],
  ["OR", "Oregon"],
  ["PA", "Pennsylvania"],
  ["RI", "Rhode Island"],
  ["SC", "South Carolina"],
  ["SD", "South Dakota"],
  ["TN", "Tennessee"],
  ["TX", "Texas"],
  ["UT", "Utah"],
  ["VT", "Vermont"],
  ["VA", "Virginia"],
  ["WA", "Washington"],
  ["WV", "West Virginia"],
  ["WI", "Wisconsin"],
  ["WY", "Wyoming"],
  ["DC", "District of Columbia"],
  ["PR", "Puerto Rico"],
  ["GU", "Guam"],
  ["AS", "American Samoa"],
  ["MP", "Northern Mariana Islands"],
  ["VI", "U.S. Virgin Islands"],
] as const;

export const DEMOGRAPHIC_CHOICES: readonly Choice[] = [
  {
    value: "Woman-Owned",
    label: "Woman-Owned",
    help: "At least 51% of the business is owned by one or more women. Selecting it here is self-reported; some funders later ask for certification.",
  },
  {
    value: "Black/African Diaspora",
    label: "Black/African Diaspora",
    help: "The business is majority-owned by a person of Black or African descent.",
  },
  {
    value: "Hispanic/Latino",
    label: "Hispanic/Latino",
    help: "The business is majority-owned by a person of Hispanic, Latino or Spanish origin.",
  },
  {
    value: "Native American",
    label: "Native American",
    help: "Owned by a Native American, Alaska Native, Native Hawaiian or Pacific Islander person, or by a tribal enterprise.",
  },
  {
    value: "Veteran / Disabled Veteran",
    label: "Veteran / Disabled Veteran",
    help: "Owned by a veteran, including a service-disabled veteran.",
  },
  {
    value: "First-Gen American",
    label: "First-Gen American",
    help: "You are the first in your family born in the U.S., or you immigrated here yourself.",
  },
];

export const GEOGRAPHY_CHOICES: readonly Choice[] = [
  {
    value: "Rural County (<50k pop)",
    label: "Rural area or small town",
    help: "A county with fewer than 50,000 people — open country or a small town, not a city. If you are not sure, pick this only when your town is clearly small.",
  },
  {
    value: "SBA HUBZone",
    label: "SBA HUBZone",
    help: "A historically underutilized business zone. The SBA's HUBZone map shows whether your business address is inside one.",
  },
  {
    value: "Federal Opportunity Zone",
    label: "Federal Opportunity Zone",
    help: "A low-income census tract that federal tax rules encourage investors to fund. Your address either is or is not in one.",
  },
  {
    value: "Appalachian/Delta Region",
    label: "Appalachian or Delta region",
    help: "Counties in the Appalachian or Mississippi Delta regions, which many funders target specifically.",
  },
  {
    value: "State of Headquarters",
    label: "Headquartered in my state",
    help: "Your business is registered and based in the state you entered above, so you can apply as an in-state business.",
  },
];

export const ENTITY_CHOICES: readonly Choice[] = [
  {
    value: "Not registered yet",
    label: "Not registered yet",
    help: "You are testing the idea or selling informally, without an LLC, corporation or nonprofit.",
  },
  {
    value: "LLC / Corp registered",
    label: "LLC / Corp registered",
    help: "The business is a registered LLC or corporation with the state.",
  },
  {
    value: "Sole Proprietor / Creator",
    label: "Sole Proprietor / Creator",
    help: "You work for yourself and report the income on your personal taxes, with no separate company.",
  },
  {
    value: "501(c)(3) Nonprofit",
    label: "501(c)(3) Nonprofit",
    help: "A tax-exempt charity the IRS has recognized under section 501(c)(3).",
  },
  {
    value: "Fiscal Sponsorship",
    label: "Fiscal Sponsorship",
    help: "Another nonprofit receives and manages grants on your project's behalf.",
  },
  {
    value: "Faith-Based Church",
    label: "Faith-Based Church",
    help: "A church or religious organization, which some funders treat as its own category.",
  },
];

export const STAGE_CHOICES: readonly Choice[] = [
  {
    value: "Idea / Pre-Launch",
    label: "Idea / Pre-Launch",
    help: "Nothing is built or sold yet; you are still testing the idea.",
  },
  {
    value: "New Startup / Creator (Under 1 Year)",
    label: "New Startup / Creator (Under 1 Year)",
    help: "You have started selling or operating within the last 12 months.",
  },
  {
    value: "Established Business (1+ Years)",
    label: "Established Business (1+ Years)",
    help: "The business has been operating for a year or more.",
  },
];

export const CAPITAL_CHOICES: readonly Choice[] = [
  {
    value: "Equipment & Machinery",
    label: "Equipment & Machinery",
    help: "Buying or repairing tools, machines, vehicles or other durable equipment.",
  },
  {
    value: "Working Capital & Payroll",
    label: "Working Capital & Payroll",
    help: "Day-to-day costs: wages, rent, inventory, utilities and bills.",
  },
  {
    value: "Real Estate / Rent",
    label: "Real Estate / Rent",
    help: "Buying, building out or leasing space.",
  },
  {
    value: "R&D / Prototype",
    label: "R&D / Prototype",
    help: "Testing, designing or building a new product or service.",
  },
  {
    value: "Community Program",
    label: "Community Program",
    help: "A program or service delivered to a community rather than a product.",
  },
];

export const UNIQUE_CHOICES: readonly Choice[] = [
  {
    value: "Neurodivergent/Disabled Founder",
    label: "Neurodivergent/Disabled Founder",
    help: "The founder is neurodivergent or has a disability. Some programs set aside funding for this.",
  },
  {
    value: "University Tech Spinout",
    label: "University Tech Spinout",
    help: "The technology was developed at a university and licensed to your company.",
  },
  {
    value: "Patent Pending",
    label: "Patent Pending",
    help: "You have filed a patent application that has not been granted yet.",
  },
  {
    value: "Former Incarcerated Entrepreneur",
    label: "Former Incarcerated Entrepreneur",
    help: "The founder has a past incarceration. Some programs specifically fund returning entrepreneurs.",
  },
];

const SECTOR_HELP: Record<string, string> = {
  BC: "General business funding: operations, equipment, hiring and expansion.",
  ST: "Science and technology research, including the federal SBIR/STTR programs.",
  AG: "Farming, food production, processing and agricultural innovation.",
  HL: "Health, medical and biomedical research and services.",
  CD: "Community facilities, regional development and public-benefit projects.",
};

const SECTOR_CHOICES: readonly Choice[] = OFFICIAL_SECTORS.map((sector) => ({
  value: sector.code,
  label: sector.name,
  help: SECTOR_HELP[sector.code] ?? "",
}));

export function mergeDemographicTags(
  existing: string[],
  removals: readonly string[],
  additions: string[],
) {
  const removalSet = new Set(removals);
  const preserved = existing.filter((tag) => !removalSet.has(tag));
  return Array.from(new Set([...preserved, ...additions]));
}

/**
 * One selectable answer. The explanation sits outside the button so the
 * button's name stays the label itself, and screen readers still announce the
 * help through aria-describedby.
 */
function ChoiceRow({
  choice,
  active,
  onSelect,
}: {
  choice: Choice;
  active: boolean;
  onSelect: () => void;
}) {
  const helpId = useId();
  return (
    <div
      className={`rounded-xl border transition ${
        active ? "border-primary bg-primary/10" : "border-border bg-background"
      }`}
    >
      <button
        type="button"
        aria-pressed={active}
        aria-describedby={helpId}
        onClick={onSelect}
        className={`w-full p-4 text-left font-semibold transition ${active ? "text-primary" : ""}`}
      >
        {choice.label}
        {active ? <span aria-hidden="true"> ✓</span> : null}
      </button>
      <p id={helpId} className="-mt-1 px-4 pb-3 text-xs leading-relaxed text-muted-foreground">
        {choice.help}
      </p>
    </div>
  );
}

export function Onboarding({
  initial,
  onComplete,
}: {
  initial: ProfileInput;
  onComplete: (p: ProfileInput) => Promise<void>;
}) {
  const [step, setStep] = useState(1);
  const [p, setP] = useState<ProfileInput>({
    ...initial,
    industry: initial.industry ?? "",
    lifecycle_stage: initial.lifecycle_stage ?? "",
    location: initial.location ?? "",
    funding_purpose: initial.funding_purpose ?? "",
    voice_sample: initial.voice_sample ?? "",
  });
  const initialPlace = parseLocation(initial.location);
  const [city, setCity] = useState(initialPlace.city);
  const [stateCode, setStateCode] = useState(
    initialPlace.stateCode || stateCodeFromLocation(initial.location),
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [qualifierCard, setQualifierCard] = useState(0);
  const [uniqueSelections, setUniqueSelections] = useState<string[]>([]);

  const updateLocation = (nextCity: string, nextStateCode: string, nextCounty?: string) => {
    setCity(nextCity);
    setStateCode(nextStateCode);
    setP((current) => {
      return {
        ...current,
        location: recomposeLocation(current.location, {
          city: nextCity,
          stateCode: nextStateCode,
          ...(nextCounty !== undefined ? { county: nextCounty } : {}),
        }),
      };
    });
  };

  // Runs once, automatically, when the wizard opened without a location. A
  // saved city/state is never replaced by the device's location.
  const {
    locating,
    note: locationNote,
    locate: fillLocationFromDevice,
  } = useDeviceLocation({
    city,
    stateCode,
    hasLocation: Boolean(initialPlace.city || initialPlace.stateCode),
    onPlace: (filled) => updateLocation(filled.city, filled.stateCode, filled.county),
  });

  const toggleDemographicTag = (option: string) => {
    const alias =
      option === "Woman-Owned"
        ? "Women-Owned"
        : option === "Veteran / Disabled Veteran"
          ? "Veteran-Owned"
          : "";
    const active =
      p.demographics.includes(option) || (alias ? p.demographics.includes(alias) : false);
    const demographics = mergeDemographicTags(
      p.demographics,
      [option, ...(alias ? [alias] : [])],
      active ? [] : [option],
    );
    setP({ ...p, demographics });
  };

  const toggleGeographyTag = (option: string) => {
    const active =
      p.demographics.includes(option) ||
      (option === "SBA HUBZone" && p.demographics.includes("HubZone / Low-Income Area"));
    const legacyHubZone = option === "SBA HUBZone" ? "HubZone / Low-Income Area" : "";
    const demographics = mergeDemographicTags(
      p.demographics,
      [option, ...(legacyHubZone ? [legacyHubZone] : [])],
      active ? [] : [option],
    );
    setP({ ...p, demographics });
  };

  const toggleUniqueTag = (option: string) => {
    setUniqueSelections((current) =>
      current.includes(option) ? current.filter((tag) => tag !== option) : [...current, option],
    );
  };

  const choiceList = (
    title: string,
    subtitle: string,
    choices: readonly Choice[],
    field: "entity_type" | "sector_code",
  ) => (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-display font-bold">{title}</h2>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{subtitle}</p>
      </div>
      <div className="space-y-2">
        {choices.map((choice) => (
          <ChoiceRow
            key={choice.value}
            choice={choice}
            active={p[field] === choice.value}
            onSelect={() => setP({ ...p, [field]: choice.value })}
          />
        ))}
      </div>
    </div>
  );

  const qualifierCards = [
    {
      title: "Demographics & Heritage",
      subtitle: "Optional. These unlock programs that fund specific founders.",
      content: (
        <div className="space-y-2">
          {DEMOGRAPHIC_CHOICES.map((choice) => {
            const alias =
              choice.value === "Woman-Owned"
                ? "Women-Owned"
                : choice.value === "Veteran / Disabled Veteran"
                  ? "Veteran-Owned"
                  : "";
            const active =
              p.demographics.includes(choice.value) ||
              (alias ? p.demographics.includes(alias) : false);
            return (
              <ChoiceRow
                key={choice.value}
                choice={choice}
                active={active}
                onSelect={() => toggleDemographicTag(choice.value)}
              />
            );
          })}
        </div>
      ),
    },
    {
      title: "Location & Geography",
      subtitle:
        "Your city and state decide which state, county and city programs you match, and they anchor the local need and cover page in every draft.",
      content: (
        <div className="space-y-4">
          <div className="space-y-3 rounded-xl border border-border bg-background p-4">
            <div>
              <h3 className="text-sm font-semibold">Where is your business?</h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Type the city and state where you operate, or let your device fill them in.
              </p>
            </div>
            <button
              type="button"
              onClick={fillLocationFromDevice}
              disabled={locating}
              className="w-full rounded-xl border border-primary px-4 py-2 text-sm font-semibold text-primary transition hover:bg-primary/10 disabled:opacity-50"
            >
              {locating ? "Finding your location…" : "Use my current location"}
            </button>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              This fills in automatically when your browser allows it; the button retries if it does
              not. Coordinates are sent once to this app and the U.S. Census Bureau geocoder and are
              not stored.
            </p>
            {locationNote && (
              <p role="status" className="text-xs leading-relaxed text-foreground">
                {locationNote}
              </p>
            )}
            <label className="block space-y-1 text-xs text-muted-foreground">
              City <span className="text-destructive">*</span>
              <input
                aria-label="City"
                value={city}
                maxLength={100}
                onChange={(e) => updateLocation(e.target.value, stateCode)}
                placeholder="e.g. Davenport"
                className="w-full p-3 rounded-xl border border-border bg-background text-foreground"
              />
            </label>
            <label className="block space-y-1 text-xs text-muted-foreground">
              State <span className="text-destructive">*</span>
              <select
                aria-label="US State"
                value={stateCode}
                onChange={(e) => {
                  const nextState = e.target.value;
                  // A city from the previous state must not travel with the new
                  // one: changing TN to IA would otherwise save "Nashville, Iowa".
                  if (nextState !== stateCode) updateLocation("", nextState);
                }}
                className="w-full p-3 rounded-xl border border-border bg-background text-foreground"
              >
                <option value="">Select a state</option>
                {US_STATE_OPTIONS.map(([code, name]) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div>
            <h3 className="text-sm font-semibold">Extra location-based eligibility</h3>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Optional. Pick any that apply — each one has a short explanation.
            </p>
          </div>
          <div className="space-y-2">
            {GEOGRAPHY_CHOICES.map((choice) => {
              const active =
                p.demographics.includes(choice.value) ||
                (choice.value === "SBA HUBZone" &&
                  p.demographics.includes("HubZone / Low-Income Area"));
              return (
                <ChoiceRow
                  key={choice.value}
                  choice={choice}
                  active={active}
                  onSelect={() => toggleGeographyTag(choice.value)}
                />
              );
            })}
          </div>
        </div>
      ),
    },
    {
      title: "Entity & Structure",
      subtitle: "Confirm the legal shape of the business. Change it here if step 1 was not right.",
      content: (
        <div className="space-y-2">
          {ENTITY_CHOICES.map((choice) => (
            <ChoiceRow
              key={choice.value}
              choice={choice}
              active={p.entity_type === choice.value}
              onSelect={() => setP({ ...p, entity_type: choice.value })}
            />
          ))}
        </div>
      ),
    },
    {
      title: "Business Stage",
      subtitle: "How far along the business is decides which programs consider you ready.",
      content: (
        <div className="space-y-2">
          {STAGE_CHOICES.map((choice) => (
            <ChoiceRow
              key={choice.value}
              choice={choice}
              active={p.lifecycle_stage === choice.value}
              onSelect={() => setP({ ...p, lifecycle_stage: choice.value })}
            />
          ))}
        </div>
      ),
    },
    {
      title: "Primary Capital Need",
      subtitle: "What the money would pay for. Pick the largest share of the budget.",
      content: (
        <div className="space-y-2">
          {CAPITAL_CHOICES.map((choice) => (
            <ChoiceRow
              key={choice.value}
              choice={choice}
              active={p.funding_purpose === choice.value}
              onSelect={() => setP({ ...p, funding_purpose: choice.value })}
            />
          ))}
        </div>
      ),
    },
    {
      title: "Unique Identifiers",
      subtitle: "Optional details that unlock a few specialized programs.",
      content: (
        <div className="space-y-3">
          <label className="block space-y-1 text-xs text-muted-foreground">
            Industry
            <input
              aria-label="Industry / niche"
              value={p.industry}
              maxLength={200}
              onChange={(e) => setP({ ...p, industry: e.target.value })}
              placeholder="e.g. food business, creative studio, clean energy"
              className="w-full p-3 rounded-xl border border-border bg-background text-foreground"
            />
            <span className="block text-[11px] leading-relaxed">
              A few words are enough — it is used to find industry-specific programs.
            </span>
          </label>
          <div className="space-y-2">
            {UNIQUE_CHOICES.map((choice) => (
              <ChoiceRow
                key={choice.value}
                choice={choice}
                active={uniqueSelections.includes(choice.value)}
                onSelect={() => toggleUniqueTag(choice.value)}
              />
            ))}
          </div>
          <label className="block space-y-1 text-xs text-muted-foreground">
            Founder Voice Sample (2–3 sentences)
            <textarea
              aria-label="Founder Voice Sample"
              value={p.voice_sample ?? ""}
              maxLength={8000}
              onChange={(e) => setP({ ...p, voice_sample: e.target.value })}
              placeholder="Write a few sentences in your everyday voice. AI drafts can use this as a style reference."
              className="w-full min-h-24 p-3 rounded-xl border border-border bg-background text-foreground"
            />
            <span className="block text-[11px] leading-relaxed">
              Write the way you would explain the business to a neighbor. Drafts copy this tone.
            </span>
          </label>
          <p className="text-xs leading-relaxed text-muted-foreground border-t border-border pt-3">
            Not saved: the current profile schema has no safe dedicated field for these identifiers.
            Existing profile values are never replaced to approximate this category.
          </p>
        </div>
      ),
    },
  ];

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-background">
      <div className="bg-card border border-border p-8 rounded-2xl max-w-lg w-full space-y-6 shadow-2xl">
        <div className="flex justify-between text-xs text-muted-foreground border-b border-border pb-3">
          <span className="font-bold text-primary uppercase tracking-wider">Step {step} of 5</span>
          <span>Setup Wizard</span>
        </div>
        {step === 1 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-xl font-display font-bold">Who is applying?</h2>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                This appears on every application you generate.
              </p>
            </div>
            <label className="block space-y-1 text-xs text-muted-foreground">
              Project / business name
              <input
                aria-label="Project / business name"
                value={p.project_name ?? ""}
                onChange={(e) => setP({ ...p, project_name: e.target.value })}
                placeholder="e.g., Mom's Catering Kitchen"
                className="w-full rounded-xl border border-border bg-background p-3 text-foreground"
              />
              <span className="block text-[11px] leading-relaxed">
                Leave it blank if the business does not have a name yet.
              </span>
            </label>
            {choiceList(
              "What is your business entity type?",
              "The legal shape of the business. Pick the closest match; you can change it later.",
              ENTITY_CHOICES,
              "entity_type",
            )}
          </div>
        )}
        {step === 2 &&
          choiceList(
            "Which sector fits best?",
            "The sector decides which federal and state programs the app searches. Pick the closest fit, not a perfect one.",
            SECTOR_CHOICES,
            "sector_code",
          )}
        {step === 3 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-xl font-display font-bold">How much funding do you need?</h2>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                A rough total is fine. It is used to match award sizes, not to promise an amount.
              </p>
            </div>
            <label className="block space-y-1 text-xs text-muted-foreground">
              Funding goal amount
              <input
                aria-label="Funding goal amount"
                type="number"
                min="1"
                value={p.funding_goal.replace(/[^\d]/g, "")}
                onChange={(e) => setP({ ...p, funding_goal: e.target.value })}
                placeholder="e.g., 250000"
                className="w-full p-3 rounded-xl border border-border bg-background text-foreground"
              />
              <span className="block text-[11px] leading-relaxed">
                Dollars, no commas needed. You can change it at any time.
              </span>
            </label>
          </div>
        )}
        {step === 4 && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-display font-bold">
                {qualifierCards[qualifierCard]!.title}
              </h2>
              <span className="text-xs text-muted-foreground">Card {qualifierCard + 1} of 6</span>
            </div>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {qualifierCards[qualifierCard]!.subtitle}
            </p>
            <div
              role="group"
              aria-label={`Qualifier card ${qualifierCard + 1} of 6: ${qualifierCards[qualifierCard]!.title}`}
              className="max-h-[420px] overflow-y-auto pr-1"
            >
              {qualifierCards[qualifierCard]!.content}
            </div>
            <div className="flex gap-2" aria-label="Qualifier card navigation">
              <button
                type="button"
                disabled={qualifierCard === 0}
                onClick={() => setQualifierCard((i) => i - 1)}
                className="px-4 py-2 rounded-lg border border-border disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={qualifierCard === 5}
                onClick={() => setQualifierCard((i) => i + 1)}
                className="flex-1 px-4 py-2 rounded-lg border border-primary text-primary disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
        {step === 5 && (
          <div className="space-y-3">
            <h2 className="text-xl font-display font-bold">Profile Setup Complete</h2>
            <div className="p-4 rounded-xl bg-background border border-border text-xs space-y-2">
              <p>
                <strong>Project:</strong> {p.project_name || "Not specified"}
              </p>
              <p>
                <strong>Entity type:</strong> {p.entity_type}
              </p>
              <p>
                <strong>Sector:</strong> {sectorName(p.sector_code)}
              </p>
              <p>
                <strong>Goal:</strong> {p.funding_goal}
              </p>
              <p>
                <strong>Demographics:</strong> {p.demographics.join(", ") || "None"}
              </p>
              <p>
                <strong>Lifecycle:</strong> {p.lifecycle_stage || "Not specified"}
              </p>
              <p>
                <strong>City:</strong> {city || "Not specified"}
              </p>
              <p>
                <strong>State:</strong>{" "}
                {US_STATE_OPTIONS.find(([code]) => code === stateCode)?.[1] || "Not specified"}
              </p>
              <p>
                <strong>Capital Need:</strong> {p.funding_purpose || "Not specified"}
              </p>
            </div>
            {saveError && (
              <p role="alert" className="text-sm text-destructive">
                {saveError}
              </p>
            )}
          </div>
        )}
        <div className="flex gap-3 pt-2">
          {step > 1 && (
            <button
              onClick={() => setStep(step - 1)}
              className="px-5 py-3 bg-secondary text-secondary-foreground font-bold rounded-xl text-xs uppercase"
            >
              Back
            </button>
          )}
          <button
            disabled={saving}
            onClick={async () => {
              if (step < 5) return setStep(step + 1);
              if (!city.trim() || !stateCode) {
                setSaveError(
                  "Add your city and state so grant matching and drafted documents can use your location.",
                );
                return;
              }
              setSaving(true);
              setSaveError("");
              try {
                await onComplete(p);
              } catch (error) {
                setSaveError(
                  error instanceof Error
                    ? error.message
                    : "Could not save your profile. Please try again.",
                );
              } finally {
                setSaving(false);
              }
            }}
            className="flex-1 py-3 bg-primary text-primary-foreground font-bold rounded-xl text-xs uppercase disabled:opacity-50"
          >
            {step === 5 ? (saving ? "Saving…" : "Launch Web Platform") : "Continue"}
          </button>
        </div>
      </div>
    </div>
  );
}
