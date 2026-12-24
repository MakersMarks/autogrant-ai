/**
 * A short monthly reminder shown beside the grant list. Each program has its
 * own calendar, so the notice never claims which months are busy or quiet. It
 * says only what the directory itself does: dates come from the funder's own
 * page, and the card shows the amount, rules and who may apply. The message
 * changes on the first of each month.
 */

export type GrantSeasonNotice = {
  /** Month number, 0 for January through 11 for December. */
  month: number;
  /** Full month name shown on the page. */
  label: string;
  title: string;
  body: string;
  tip: string;
};

const MONTH_LABELS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

const MONTH_TIPS = [
  "Use the match quiz to see programs for your trade and state.",
  "Check the eligibility line on each card before you apply.",
  "Rolling programs stay open until the funder closes them.",
  "List the files each notice asks for before you start.",
  "Update your saved profile once, then reuse it on each draft.",
  "Read the funder's scoring rules before you write an answer.",
  "Search by owner group, trade or state to narrow the list.",
  "Confirm the deadline time on the funder's page, not just the day.",
  "Keep a copy of your application and receipt when you file.",
  "Check the amount on the funder page before you plan a budget.",
  "Match funds are only listed when the notice states them.",
  "Rolling programs stay open all year. Check the funder page first.",
] as const;

function noticeForMonth(month: number): Omit<GrantSeasonNotice, "month" | "label"> {
  const label = MONTH_LABELS[month]!;
  return {
    title: `${label} grant check: confirm each deadline.`,
    body: `${label} deadlines in this directory come from each funder's own page. Open a program page to confirm the date, amount and rules before you apply.`,
    tip: MONTH_TIPS[month]!,
  };
}

const NOTICES = MONTH_LABELS.map((_, month) => noticeForMonth(month));

/** Returns the notice for the month of the given date or ISO date string. */
export function grantSeasonNotice(date: Date | string = new Date()): GrantSeasonNotice {
  let month: number;
  if (typeof date === "string") {
    const match = date.match(/^\d{4}-(\d{2})/u);
    const parsed = match ? Number(match[1]) - 1 : new Date(date).getMonth();
    month =
      Number.isInteger(parsed) && parsed >= 0 && parsed <= 11 ? parsed : new Date().getMonth();
  } else if (Number.isNaN(date.getTime())) {
    month = new Date().getMonth();
  } else {
    month = date.getMonth();
  }
  const notice = NOTICES[month]!;
  return { month, label: MONTH_LABELS[month]!, ...notice };
}
