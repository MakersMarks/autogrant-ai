/**
 * The business types a visitor can pick without an account.
 *
 * Each type carries the words used to narrow the real grant list and the
 * industry key of its price pack, when one exists. A type with no pack yet
 * shows no pack and points to the studio's item lookup; nothing is invented.
 */
export type TryBusiness = {
  key: string;
  label: string;
  words: string[];
  /** The `industry` value in starter_pack_items, or "" when no pack exists. */
  packIndustry: string;
};

export const TRY_BUSINESSES: TryBusiness[] = [
  {
    key: "salon",
    label: "Salon, barber or spa",
    words: ["salon", "beauty", "barber", "cosmetolog", "stylist", "spa"],
    packIndustry: "salon",
  },
  {
    key: "bakery",
    label: "Bakery or cafe",
    words: ["bakery", "baker", "cafe", "coffee", "pastry", "food"],
    packIndustry: "",
  },
  {
    key: "restaurant",
    label: "Restaurant or food truck",
    words: ["restaurant", "food truck", "catering", "kitchen", "food service"],
    packIndustry: "",
  },
  {
    key: "auto",
    label: "Auto repair or detailing",
    words: ["auto", "automotive", "repair shop", "mechanic", "car wash", "detailing"],
    packIndustry: "",
  },
  {
    key: "childcare",
    label: "Daycare or preschool",
    words: ["child care", "childcare", "daycare", "preschool", "early childhood"],
    packIndustry: "",
  },
  {
    key: "landscaping",
    label: "Landscaping or lawn care",
    words: ["landscap", "lawn", "garden", "nursery", "tree service"],
    packIndustry: "",
  },
  {
    key: "retail",
    label: "Retail shop",
    words: ["retail", "storefront", "shop", "boutique", "merchant"],
    packIndustry: "",
  },
  {
    key: "construction",
    label: "Construction or trades",
    words: ["construction", "contractor", "trades", "plumbing", "electrical", "hvac"],
    packIndustry: "",
  },
  { key: "any", label: "Another small business", words: [], packIndustry: "" },
];

export type BusinessMatchable = {
  title: string;
  summary_text?: string | null;
  funder_name?: string | null;
  funder?: string | null;
  keywords?: readonly string[] | null;
};

/**
 * Narrow a real grant list to one business type. Fewer than three matches means
 * the preview is too thin to help, so the full list comes back with
 * `narrowed: false` and the panel says why.
 */
export function pickGrantsForBusiness<T extends BusinessMatchable>(
  rows: readonly T[],
  words: readonly string[],
): { rows: T[]; narrowed: boolean } {
  if (!words.length) return { rows: [...rows], narrowed: false };
  const matches = rows.filter((row) => {
    const text =
      `${row.title} ${row.summary_text ?? ""} ${row.funder_name ?? ""} ${row.funder ?? ""} ${(row.keywords ?? []).join(" ")}`.toLowerCase();
    return words.some((word) => text.includes(word.toLowerCase()));
  });
  return matches.length >= 3
    ? { rows: matches, narrowed: true }
    : { rows: [...rows], narrowed: false };
}

export function businessTypeFor(key: string): TryBusiness {
  return TRY_BUSINESSES.find((type) => type.key === key) ?? TRY_BUSINESSES[0]!;
}
