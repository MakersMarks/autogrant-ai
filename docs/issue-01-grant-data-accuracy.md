# Issue 1: Grant Data Accuracy and Verification

## Goal

Every public grant count and listing uses real, relevant, available records.
Unknown records never count as confirmed open grants.

## Acceptance criteria

1. Every public preview row carries one status: `open`, `closed`, `upcoming`, or `unknown`.
   `open` also requires `opportunity_verified: true`.
2. A verified open row has all of these facts:
   - a current closing date, recurring date, or rolling intake;
   - a positive award amount;
   - a stated eligibility line, not a generic "check the funder page" line;
   - an official `http` or `https` link;
   - a checked date.
3. A row with an explicit `unknown` status, a review reason, a missing fact, or a missing
   confirmed status is `unknown` and is not counted as open.
4. Past deadlines are `closed`. Future opening dates are `upcoming`.
5. Public live-table rows use the same status rule. An unknown live row is dropped even when
   it has a future closing date.
6. Public hub pages, the `/grants` open-program total, the state map, guest matching, the
   landing-page trade preview, owner directory facts, and the weekly brief count only
   verified open rows.
7. The state map counts only verified open opportunities: state-fenced rows plus the capped
   national list.
8. Public counts are computed from the directory data. The old hard-coded "154 programs"
   and "29 states" claim is removed.
9. The Trust page shows checked records and verified open records separately.

## Automated coverage

- `src/test/opportunity-status.test.ts`: status classification and missing-fact rules.
- `src/test/grant-directory.test.ts`: directory status split and coverage counts.
- `src/test/live-public-directory.test.ts`: unknown live rows and missing links are dropped.
- `src/test/public-hubs.test.ts`: state map and state pages count only verified open rows.
- `src/test/state-grant-map.test.tsx`: map labels verified counts, updates the selected-state
  panel, and uses clean SVG path data.
- `src/test/plain-language.test.ts`: changed public copy stays plain.
- `src/test/weekly-brief.test.ts`: brief counts match directory coverage and contain no stale
  hard-coded numbers.
- `src/test/plain-language.test.ts`: changed public copy stays plain.

## Snapshot check

On December 22, 2026, the checked directory file has 128 records. Of these, 56 are verified
open and 19 states have at least one verified state-fenced open program. These values come
from `directoryCoverage()` and move with the date.
