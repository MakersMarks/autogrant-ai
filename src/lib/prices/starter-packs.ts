import { businessForIndustry } from "@/lib/grants/preview-fit";

/**
 * One starter pack per trade, in code.
 *
 * A pack is a list of the items a trade needs to open. It is not a price list:
 * each line shows a price only when a real store page has been read and saved
 * in the shared `product_prices` table. A line with no saved price says "No
 * price found yet" instead of showing an estimate.
 *
 * Pack keys equal the business keys in `PREVIEW_BUSINESSES`, so a pick in the
 * directory always finds its own pack. A row in `starter_pack_items` for the
 * same industry still wins, so a hand-checked pack can replace a code list
 * without a code change.
 */
export type StarterPackLine = {
  /** The saved price key, e.g. "styling-chair". */
  key: string;
  label: string;
  quantity: number;
};

export type StarterPack = {
  key: string;
  label: string;
  lines: StarterPackLine[];
};

/** The pack for a trade the visitor did not name. Never another trade's pack. */
export const GENERAL_PACK_KEY = "any";

export const STARTER_PACKS: StarterPack[] = [
  {
    key: "salon",
    label: "Salon, barber or spa",
    lines: [
      { key: "styling-chair", label: "Styling chair", quantity: 1 },
      { key: "shampoo-unit", label: "Shampoo unit", quantity: 1 },
      { key: "styling-station", label: "Styling station", quantity: 1 },
      { key: "hair-clipper", label: "Hair clipper", quantity: 1 },
      { key: "cutting-cape", label: "Cutting cape", quantity: 2 },
      { key: "salon-towels", label: "Salon towels (50 per pack)", quantity: 2 },
      { key: "shelving-unit", label: "Shelving unit", quantity: 1 },
    ],
  },
  {
    key: "bakery",
    label: "Bakery or cafe",
    lines: [
      { key: "commercial-stand-mixer", label: "Commercial stand mixer", quantity: 1 },
      { key: "deck-oven", label: "Deck oven", quantity: 1 },
      { key: "proofing-cabinet", label: "Proofing cabinet", quantity: 1 },
      { key: "bakery-display-case", label: "Refrigerated display case", quantity: 1 },
      { key: "espresso-machine", label: "Espresso machine", quantity: 1 },
      { key: "baking-sheet-pan", label: "Baking sheet pan", quantity: 6 },
    ],
  },
  {
    key: "restaurant",
    label: "Restaurant or food truck",
    lines: [
      { key: "commercial-range", label: "Commercial range", quantity: 1 },
      { key: "upright-refrigerator", label: "Upright refrigerator", quantity: 1 },
      { key: "chest-freezer", label: "Chest freezer", quantity: 1 },
      { key: "prep-table", label: "Stainless prep table", quantity: 1 },
      { key: "deep-fryer", label: "Deep fryer", quantity: 1 },
      { key: "point-of-sale-terminal", label: "Point-of-sale terminal", quantity: 1 },
    ],
  },
  {
    key: "auto",
    label: "Auto repair or detailing",
    lines: [
      { key: "two-post-car-lift", label: "Two-post car lift", quantity: 1 },
      { key: "tire-changer", label: "Tire changer", quantity: 1 },
      { key: "wheel-balancer", label: "Wheel balancer", quantity: 1 },
      { key: "oil-drain-caddy", label: "Oil drain caddy", quantity: 1 },
      { key: "diagnostic-scan-tool", label: "Diagnostic scan tool", quantity: 1 },
      { key: "shop-air-compressor", label: "Shop air compressor", quantity: 1 },
    ],
  },
  {
    key: "childcare",
    label: "Daycare or preschool",
    lines: [
      { key: "crib", label: "Crib", quantity: 4 },
      { key: "child-size-table", label: "Child-size table", quantity: 4 },
      { key: "toddler-chair", label: "Toddler chair", quantity: 16 },
      { key: "diaper-changing-station", label: "Diaper changing station", quantity: 1 },
      { key: "nap-cot", label: "Nap cot", quantity: 8 },
      { key: "play-kitchen", label: "Play kitchen", quantity: 1 },
    ],
  },
  {
    key: "landscaping",
    label: "Landscaping or lawn care",
    lines: [
      { key: "zero-turn-mower", label: "Zero-turn mower", quantity: 1 },
      { key: "string-trimmer", label: "String trimmer", quantity: 2 },
      { key: "leaf-blower", label: "Leaf blower", quantity: 2 },
      { key: "hedge-trimmer", label: "Hedge trimmer", quantity: 1 },
      { key: "chainsaw", label: "Chainsaw", quantity: 1 },
      { key: "utility-trailer", label: "Utility trailer", quantity: 1 },
    ],
  },
  {
    key: "retail",
    label: "Retail shop",
    lines: [
      { key: "point-of-sale-terminal", label: "Point-of-sale terminal", quantity: 1 },
      { key: "display-shelving", label: "Display shelving", quantity: 4 },
      { key: "barcode-scanner", label: "Barcode scanner", quantity: 1 },
      { key: "cash-drawer", label: "Cash drawer", quantity: 1 },
      { key: "security-camera-kit", label: "Security camera kit", quantity: 1 },
      { key: "mannequin", label: "Mannequin", quantity: 2 },
    ],
  },
  {
    key: "construction",
    label: "Construction or trades",
    lines: [
      { key: "miter-saw", label: "Miter saw", quantity: 1 },
      { key: "jobsite-table-saw", label: "Jobsite table saw", quantity: 1 },
      { key: "cordless-drill-kit", label: "Cordless drill kit", quantity: 2 },
      { key: "rotary-hammer", label: "Rotary hammer", quantity: 1 },
      { key: "laser-level", label: "Laser level", quantity: 1 },
      { key: "jobsite-generator", label: "Jobsite generator", quantity: 1 },
    ],
  },
  {
    key: "cleaning",
    label: "Cleaning or janitorial",
    lines: [
      { key: "commercial-vacuum", label: "Commercial vacuum", quantity: 1 },
      { key: "floor-scrubber", label: "Floor scrubber", quantity: 1 },
      { key: "pressure-washer", label: "Pressure washer", quantity: 1 },
      { key: "carpet-extractor", label: "Carpet extractor", quantity: 1 },
      { key: "cleaning-cart", label: "Cleaning cart", quantity: 1 },
      { key: "microfibre-cloth-pack", label: "Microfibre cloth pack", quantity: 4 },
    ],
  },
  {
    key: "professional",
    label: "Consulting or professional services",
    lines: [
      { key: "laptop", label: "Laptop", quantity: 1 },
      { key: "external-monitor", label: "External monitor", quantity: 2 },
      { key: "office-desk", label: "Office desk", quantity: 2 },
      { key: "ergonomic-chair", label: "Ergonomic chair", quantity: 2 },
      { key: "all-in-one-printer", label: "All-in-one printer", quantity: 1 },
      { key: "business-signage", label: "Business signage", quantity: 1 },
    ],
  },
  {
    key: "healthcare",
    label: "Clinic, dental or health practice",
    lines: [
      { key: "exam-table", label: "Exam table", quantity: 1 },
      { key: "dental-exam-chair", label: "Dental exam chair", quantity: 1 },
      { key: "autoclave", label: "Autoclave", quantity: 1 },
      { key: "digital-x-ray-sensor", label: "Digital X-ray sensor", quantity: 1 },
      { key: "medical-cart", label: "Medical cart", quantity: 1 },
      { key: "sterilization-cabinet", label: "Sterilization cabinet", quantity: 1 },
    ],
  },
  {
    key: "fitness",
    label: "Gym, studio or fitness",
    lines: [
      { key: "rubber-floor-tile", label: "Rubber floor tile", quantity: 1 },
      { key: "adjustable-dumbbell-set", label: "Adjustable dumbbell set", quantity: 2 },
      { key: "squat-rack", label: "Squat rack", quantity: 2 },
      { key: "treadmill", label: "Treadmill", quantity: 1 },
      { key: "exercise-bike", label: "Exercise bike", quantity: 1 },
      { key: "studio-sound-system", label: "Studio sound system", quantity: 1 },
    ],
  },
  {
    key: "ecommerce",
    label: "Online shop or e-commerce",
    lines: [
      { key: "label-printer", label: "Label printer", quantity: 1 },
      { key: "barcode-scanner", label: "Barcode scanner", quantity: 1 },
      { key: "shipping-scale", label: "Shipping scale", quantity: 1 },
      { key: "packing-station-table", label: "Packing station table", quantity: 1 },
      { key: "shipping-box-bundle", label: "Shipping box bundle", quantity: 4 },
      { key: "poly-mailer-pack", label: "Poly mailer pack (100)", quantity: 2 },
    ],
  },
  {
    key: "creative",
    label: "Artist, photographer or creative",
    lines: [
      { key: "mirrorless-camera-body", label: "Mirrorless camera body", quantity: 1 },
      { key: "prime-lens", label: "Prime lens", quantity: 1 },
      { key: "studio-strobe-light-kit", label: "Studio strobe light kit", quantity: 1 },
      { key: "light-stand", label: "Light stand", quantity: 2 },
      { key: "photo-printer", label: "Photo printer", quantity: 1 },
      { key: "seamless-paper-backdrop", label: "Seamless paper backdrop", quantity: 2 },
    ],
  },
  {
    key: "tech",
    label: "Software or tech company",
    lines: [
      { key: "laptop", label: "Laptop", quantity: 1 },
      { key: "external-monitor", label: "External monitor", quantity: 2 },
      { key: "standing-desk", label: "Standing desk", quantity: 1 },
      { key: "ergonomic-chair", label: "Ergonomic chair", quantity: 1 },
      { key: "cloud-server-plan", label: "Cloud server plan (one year)", quantity: 1 },
      { key: "business-signage", label: "Business signage", quantity: 1 },
    ],
  },
  {
    key: "transportation",
    label: "Trucking, delivery or transport",
    lines: [
      { key: "cargo-van", label: "Cargo van", quantity: 1 },
      { key: "cargo-van-shelving", label: "Cargo van shelving", quantity: 1 },
      { key: "dash-camera", label: "Dash camera", quantity: 1 },
      { key: "gps-fleet-tracker", label: "GPS fleet tracker", quantity: 1 },
      { key: "hand-truck", label: "Hand truck", quantity: 2 },
      { key: "tire-chains", label: "Tire chains", quantity: 2 },
    ],
  },
  {
    key: "manufacturing",
    label: "Manufacturer or maker",
    lines: [
      { key: "cnc-router", label: "CNC router", quantity: 1 },
      { key: "metal-lathe", label: "Metal lathe", quantity: 1 },
      { key: "welder", label: "Welder", quantity: 1 },
      { key: "band-saw", label: "Band saw", quantity: 1 },
      { key: "dust-collector", label: "Dust collector", quantity: 1 },
      { key: "pallet-jack", label: "Pallet jack", quantity: 1 },
    ],
  },
  {
    key: "farm",
    label: "Farm, ranch or agriculture",
    lines: [
      { key: "walk-behind-tractor", label: "Walk-behind tractor", quantity: 1 },
      { key: "seed-drill", label: "Seed drill", quantity: 1 },
      { key: "livestock-trailer", label: "Livestock trailer", quantity: 1 },
      { key: "high-tunnel-greenhouse", label: "High-tunnel greenhouse", quantity: 1 },
      { key: "irrigation-pump", label: "Irrigation pump", quantity: 1 },
      { key: "hay-rake", label: "Hay rake", quantity: 1 },
    ],
  },
  {
    key: "realestate",
    label: "Real estate or property",
    lines: [
      { key: "lockbox", label: "Lockbox", quantity: 4 },
      { key: "mirrorless-camera-body", label: "Camera for listings", quantity: 1 },
      { key: "laser-measure", label: "Laser measure", quantity: 1 },
      { key: "sign-rider-set", label: "Sign rider set", quantity: 4 },
      { key: "drone", label: "Drone", quantity: 1 },
      { key: "business-signage", label: "Business signage", quantity: 1 },
    ],
  },
  {
    key: "pets",
    label: "Pet care or grooming",
    lines: [
      { key: "dog-grooming-tub", label: "Dog grooming tub", quantity: 1 },
      { key: "grooming-table", label: "Grooming table", quantity: 1 },
      { key: "cage-dryer", label: "Cage dryer", quantity: 1 },
      { key: "pet-clipper-kit", label: "Pet clipper kit", quantity: 2 },
      { key: "kennel-run-panel", label: "Kennel run panel", quantity: 4 },
      { key: "grooming-arm", label: "Grooming arm", quantity: 1 },
    ],
  },
  {
    key: "events",
    label: "Event planning or catering",
    lines: [
      { key: "banquet-table", label: "Banquet table", quantity: 4 },
      { key: "folding-chair", label: "Folding chair", quantity: 24 },
      { key: "chafing-dish-set", label: "Chafing dish set", quantity: 2 },
      { key: "pop-up-canopy-tent", label: "Pop-up canopy tent", quantity: 2 },
      { key: "portable-sound-system", label: "Portable sound system", quantity: 1 },
      { key: "table-linen-set", label: "Table linen set", quantity: 4 },
    ],
  },
  {
    key: GENERAL_PACK_KEY,
    label: "Another small business",
    lines: [
      { key: "laptop", label: "Laptop", quantity: 1 },
      { key: "all-in-one-printer", label: "All-in-one printer", quantity: 1 },
      { key: "point-of-sale-terminal", label: "Point-of-sale terminal", quantity: 1 },
      { key: "display-shelving", label: "Display shelving", quantity: 2 },
      { key: "security-camera-kit", label: "Security camera kit", quantity: 1 },
      { key: "business-signage", label: "Business signage", quantity: 1 },
    ],
  },
];

/** The general pack, used only when no named trade fits. */
export function generalPack(): StarterPack {
  return STARTER_PACKS.find((pack) => pack.key === GENERAL_PACK_KEY) ?? STARTER_PACKS[0]!;
}

/** The pack for a trade key. An unknown key never borrows another trade's pack. */
export function starterPackFor(key: string): StarterPack {
  const trimmed = key.trim().toLowerCase();
  return STARTER_PACKS.find((pack) => pack.key === trimmed) ?? generalPack();
}

export type ResolvedPack = {
  pack: StarterPack;
  /** True when a named trade fit, either from the pick or from the typed words. */
  matched: boolean;
};

/**
 * The pack for a visitor's pick, and for the words typed in "Other".
 *
 * A typed trade is read the same way the match list reads it, so "mobile dog
 * grooming" gets the pet care pack. Words no trade matches get the general
 * small-business pack, never a salon pack.
 */
export function resolveStarterPack(input: {
  business?: string | undefined;
  words?: string | undefined;
  industry?: string | undefined;
}): ResolvedPack {
  const business = (input.business ?? "").trim().toLowerCase();
  const words = (input.words ?? "").trim().slice(0, 80);

  if (business === "other") {
    if (!words) return { pack: generalPack(), matched: false };
    const trade = businessForIndustry(words);
    if (trade.key !== GENERAL_PACK_KEY) {
      return { pack: starterPackFor(trade.key), matched: true };
    }
    return { pack: generalPack(), matched: false };
  }

  const key = business || (input.industry ?? "").trim().toLowerCase();
  const found = STARTER_PACKS.find((pack) => pack.key === key);
  if (found) return { pack: found, matched: true };
  // Profile fields hold plain trade names like "auto repair", not pack keys.
  // Read them the same way as the directory so the pack and its label match.
  const trade = businessForIndustry(key);
  if (trade.key !== GENERAL_PACK_KEY) {
    return { pack: starterPackFor(trade.key), matched: true };
  }
  return { pack: generalPack(), matched: false };
}
