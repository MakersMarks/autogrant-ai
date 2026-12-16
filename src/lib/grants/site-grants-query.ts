/**
 * SQL-side prefilter for `site_grants`.
 *
 * The feed and the Smart Match count used to pull every row and score it in
 * JavaScript, which works for a few hundred rows and collapses at directory
 * scale. Narrowing in Postgres first — the applicant's state, programs still
 * open, and a usable page — keeps the payload small enough to score in memory
 * while returning the same programs the in-memory filter would have kept.
 *
 * The row is selected whole. Naming columns was a trap: the optional
 * requires_repayment / is_dilutive / status / demographic-tag columns are
 * exactly the ones the safety rules read, and omitting them made every loan row
 * look clean. `*` also survives an older table that lacks those columns.
 */

export const PAGE_SIZE = 200;

export const SITE_GRANT_COLUMNS = "*";

export type SiteGrantFilter = {
  /** Two-letter state code the applicant operates in. */
  state?: string;
  /** "YYYY-MM-DD"; rows closing before this are dropped. */
  today?: string;
  limit?: number;
  offset?: number;
  /** Applicant legal shape; research-only listings are people it cannot be. */
  entity?: "for_profit" | "nonprofit";
  /** The applicant's own topic words, used for a separate topical page. */
  topics?: readonly string[];
  /** NAICS codes the applicant's sector is written under. */
  naicsCodes?: readonly string[];
};

export type SiteGrantQueryPlan = {
  columns: string;
  /** PostgREST predicates applied in order; `or` carries one comma-joined group. */
  predicates: Array<
    | { op: "eq"; column: string; value: string | number | boolean }
    | { op: "contains"; column: string; value: string[] }
    | { op: "or"; value: string }
    | { op: "gte"; column: string; value: string }
    | { op: "order"; column: string; ascending: boolean; nullsFirst?: boolean }
    | { op: "range"; from: number; to: number }
  >;
  limit: number;
  offset: number;
};

export function stateCode(value: string | undefined): string {
  const code = (value ?? "").trim().toUpperCase();
  return /^[A-Z]{2}$/u.test(code) ? code : "";
}

/** A state program or a national one: an empty eligible_states means everywhere. */
export function stateOrFilter(state: string | undefined): string | null {
  const code = stateCode(state);
  // A row with a NULL state list is a national program too, not a miss.
  return code ? `eligible_states.cs.{${code}},eligible_states.eq.{},eligible_states.is.null` : null;
}

/**
 * Federal listings carry their applicant types. A program open only to
 * nonprofits is not an option for a for-profit founder, and the daily extract is
 * full of research grants that would otherwise fill the first pages.
 */
export function entityOrFilter(entity: SiteGrantFilter["entity"]): string | null {
  return entity ? `eligible_entity_types.cs.{${entity}},eligible_entity_types.is.null` : null;
}

/** Which stored applicant type a profile's legal shape maps to. */
export function siteGrantEntityType(
  entityType: string | null | undefined,
): "for_profit" | "nonprofit" | null {
  if (!entityType || !entityType.trim()) return null;
  return /non-?profit|501|charit|foundation/i.test(entityType) ? "nonprofit" : "for_profit";
}

/**
 * The topical door into the same table. Ordered by close date alone, a software
 * program sat past the 2,000-row cap behind disability-services NOFOs; asking
 * for the applicant's own topic words first is what puts it back in front of
 * them without dropping the chronological page.
 *
 * PostgREST `or` takes a comma-joined predicate list, and `ilike` with `*` is
 * its case-insensitive contains. Terms are stripped to plain words: a space,
 * comma or quote inside one would split the filter and change its meaning.
 */
export function topicOrFilter(
  topics: readonly string[] | undefined,
  naicsCodes: readonly string[] | undefined,
): string | null {
  const terms = [
    ...new Set(
      [...(topics ?? []), ...(naicsCodes ?? [])]
        .map((value) => value.trim().toLowerCase())
        // Spaces are kept: NAICS industry phrases ("car wash", "nail salon") are
        // what these programs call themselves, and a comma or quote would split
        // the PostgREST filter.
        .map((value) =>
          value
            .replace(/[^a-z0-9-]+/g, " ")
            .replace(/\s+/g, " ")
            .trim(),
        )
        .filter((value) => /^[a-z0-9][a-z0-9 -]{2,29}$/u.test(value)),
    ),
  ].slice(0, 8);
  if (terms.length === 0) return null;
  const clauses: string[] = [];
  for (const term of terms) {
    clauses.push(`title.ilike.*${term}*`, `summary_text.ilike.*${term}*`);
  }
  return clauses.join(",");
}

/** Rolling and undated programs stay; dated ones must not have already closed. */
export function openNowOrFilter(today: string): string | null {
  return /^\d{4}-\d{2}-\d{2}$/u.test(today)
    ? `is_rolling.eq.true,close_date.gte.${today},close_date.is.null`
    : null;
}

/**
 * A program applies when it lists the applicant's state or lists no state at
 * all (national), so the state filter has to keep empty arrays rather than
 * requiring membership.
 */
export function buildSiteGrantPlan(filter: SiteGrantFilter = {}): SiteGrantQueryPlan {
  const limit = Math.min(Math.max(filter.limit ?? PAGE_SIZE, 1), 1000);
  const offset = Math.max(filter.offset ?? 0, 0);
  const predicates: SiteGrantQueryPlan["predicates"] = [];

  // Old bulk imports marked every absent deadline as rolling. Exclude those
  // rows BEFORE pagination so they cannot crowd out verified opportunities.
  predicates.push({
    op: "or",
    value:
      "source_system.is.null,source_system.neq.grants.gov-bulk,and(status.eq.open,directory_only.eq.false,or(close_date.not.is.null,is_rolling.eq.true))",
  });

  const entityFilter = entityOrFilter(filter.entity);
  if (entityFilter) predicates.push({ op: "or", value: entityFilter });

  const stateFilter = stateOrFilter(filter.state);
  if (stateFilter) predicates.push({ op: "or", value: stateFilter });

  // Rolling programs have no close date; an open date in the past is fine.
  const openFilter = filter.today ? openNowOrFilter(filter.today) : null;
  if (openFilter) predicates.push({ op: "or", value: openFilter });

  // Topic and NAICS terms narrow before the row cap, so the applicant's own
  // sector is never the thing that falls outside the page.
  const topicFilter = topicOrFilter(filter.topics, filter.naicsCodes);
  if (topicFilter) predicates.push({ op: "or", value: topicFilter });

  // Rolling programs have no close date. Sorting NULLs first keeps them in the
  // page at all; with a cap, NULLs-last would hide every one of them behind the
  // dated federal rows. The id tie-break keeps offset paging stable when several
  // programs share a close date.
  predicates.push({ op: "order", column: "close_date", ascending: true, nullsFirst: true });
  predicates.push({ op: "order", column: "id", ascending: true });
  predicates.push({ op: "range", from: offset, to: offset + limit - 1 });

  return { columns: SITE_GRANT_COLUMNS, predicates, limit, offset };
}

type Filterable = {
  select(columns: string, options?: { count?: "exact" }): Filterable;
  eq(column: string, value: string | number | boolean): Filterable;
  contains(column: string, value: string[]): Filterable;
  or(filter: string): Filterable;
  gte(column: string, value: string): Filterable;
  order(column: string, options?: { ascending?: boolean; nullsFirst?: boolean }): Filterable;
  range(from: number, to: number): Filterable;
};

/** Apply a plan to a Supabase query builder, in the order the plan declares. */
export function applySiteGrantPlan(query: Filterable, plan: SiteGrantQueryPlan): Filterable {
  let next = query.select(plan.columns);
  for (const predicate of plan.predicates) {
    switch (predicate.op) {
      case "eq":
        next = next.eq(predicate.column, predicate.value);
        break;
      case "contains":
        next = next.contains(predicate.column, predicate.value);
        break;
      case "or":
        next = next.or(predicate.value);
        break;
      case "gte":
        next = next.gte(predicate.column, predicate.value);
        break;
      case "order":
        next = next.order(predicate.column, {
          ascending: predicate.ascending,
          ...(predicate.nullsFirst === undefined ? {} : { nullsFirst: predicate.nullsFirst }),
        });
        break;
      case "range":
        next = next.range(predicate.from, predicate.to);
        break;
    }
  }
  return next;
}

export function todayIso(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Build the page query for a Supabase client without naming its builder type:
 * the client's generated types describe the table, and the plan owns the shape.
 */
export function siteGrantsQuery<T>(
  client: { from(table: string): unknown },
  plan: SiteGrantQueryPlan,
): PromiseLike<{ data: T[] | null; error: { message: string } | null }> {
  const table = client.from("site_grants") as unknown as Filterable;
  return applySiteGrantPlan(table, plan) as unknown as PromiseLike<{
    data: T[] | null;
    error: { message: string } | null;
  }>;
}

export type SiteGrantPage<T> = { rows: T[]; hasMore: boolean };

/**
 * Fetch pages until the caller's budget is reached. A hard cap keeps a runaway
 * directory from turning one page view into hundreds of requests; the caller
 * must tell the user when the cap was hit rather than imply it saw everything.
 */
export async function fetchSiteGrantRows<T>(
  build: (
    plan: SiteGrantQueryPlan,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  filter: SiteGrantFilter,
  maxRows = 2000,
): Promise<{ rows: T[]; truncated: boolean }> {
  const rows: T[] = [];
  let offset = filter.offset ?? 0;
  // A topical page runs many `ilike` scans. On a large table that can fail on
  // the server. Drop the topic words once and keep the chronological page,
  // which still returns open programs, instead of losing the whole feed.
  let topical = (filter.topics?.length ?? 0) > 0 || (filter.naicsCodes?.length ?? 0) > 0;
  while (rows.length < maxRows) {
    const limit = Math.min(PAGE_SIZE, maxRows - rows.length);
    let plan = buildSiteGrantPlan({
      ...filter,
      ...(topical ? {} : { topics: [], naicsCodes: [] }),
      limit,
      offset,
    });
    let result = await build(plan);
    if (result.error && topical) {
      topical = false;
      plan = buildSiteGrantPlan({ ...filter, topics: [], naicsCodes: [], limit, offset });
      result = await build(plan);
    }
    const { data, error } = result;
    if (error) throw new Error(error.message);
    const page = data ?? [];
    rows.push(...page);
    if (page.length < plan.limit) return { rows, truncated: false };
    offset += page.length;
  }
  return { rows, truncated: true };
}
