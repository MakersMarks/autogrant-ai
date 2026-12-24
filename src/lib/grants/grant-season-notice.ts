/**
 * A short, honest notice about the grant calendar for the current month.
 * Grant cycles follow the calendar: many annual programs close in December,
 * and new rounds often open in January and February. Rolling programs stay
 * open all year. The message changes on the first of each month.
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

const NOTICES: ReadonlyArray<Omit<GrantSeasonNotice, "month" | "label">> = [
  {
    // January
    title: "January brings a fresh round of grant openings.",
    body: "Many grant programs open new rounds in January and February. New cycles often arrive with the new year. Check each deadline, because some close quickly.",
    tip: "Check your state and local programs too. They often open early in the year.",
  },
  {
    // February
    title: "February is an active month for new grant rounds.",
    body: "Many annual grant rounds are open now. Many January rounds are still open. Some close in the first months of the year.",
    tip: "Use this month to finish your answers and gather your documents.",
  },
  {
    // March
    title: "March brings spring grant deadlines.",
    body: "Many programs that opened early in the year start to close now. State and local funds often open in spring. Check the dates before you write.",
    tip: "Look at spring deadlines first, then check programs that stay open all year.",
  },
  {
    // April
    title: "April keeps the spring grant cycle moving.",
    body: "Spring rounds are open, and some close this month. Many local funds open as the weather warms. New summer and fall rounds get posted now.",
    tip: "Apply to the programs that fit you best before the spring rush ends.",
  },
  {
    // May
    title: "May is a good month to catch spring deadlines.",
    body: "Some spring rounds close in May. Many funders post new summer and fall rounds now. Rolling programs stay open all year.",
    tip: "Check the funder page for the exact date and time before you apply.",
  },
  {
    // June
    title: "June is quieter for new grant openings.",
    body: "Fewer new rounds open at mid-year. Many funders decide on spring grants now. New rounds often start in July, when some budget years begin.",
    tip: "Use the slower month to update your plan, budget and documents.",
  },
  {
    // July
    title: "July opens the second half of the grant year.",
    body: "Some funders start a new budget year in July. New rounds open for fall programs and local projects. Mid-year deadlines are still open.",
    tip: "Check city, county and state programs, which often run on this calendar.",
  },
  {
    // August
    title: "August gets you ready for the fall grant season.",
    body: "Fall rounds are opening and closing soon. Many programs close in early fall. Applications take time, so start your answers now.",
    tip: "Pick two or three programs that fit, and work on them one at a time.",
  },
  {
    // September
    title: "September is a busy month for grant deadlines.",
    body: "Many annual programs close in the fall. Some new rounds open too. Federal, state and local funders often post fall notices now.",
    tip: "Check each deadline, and start early so you can answer every question.",
  },
  {
    // October
    title: "October is a strong month for fall grant rounds.",
    body: "Many fall programs are still open. Some close this month, and others close in November or December. New federal notices often appear in the fall.",
    tip: "Send your application before the deadline, not on the last day.",
  },
  {
    // November
    title: "November brings the last big grant deadlines.",
    body: "Many programs close before the holidays. Fewer new rounds open late in the year. December is usually one of the quietest months.",
    tip: "Finish your fall applications, and check rolling programs for the winter.",
  },
  {
    // December
    title: "December is a quiet month for new grants.",
    body: "Many annual programs close at the end of the year. Fewer new rounds open in December. More grants open in January and February, with the rest of the year ahead.",
    tip: "Start with rolling programs that stay open all year. Get your documents ready.",
  },
];

/** Returns the notice for the month of the given date or ISO date string. */
export function grantSeasonNotice(date: Date | string = new Date()): GrantSeasonNotice {
  let month: number;
  if (typeof date === "string") {
    const match = date.match(/^\d{4}-(\d{2})/u);
    const parsed = match ? Number(match[1]) - 1 : new Date(date).getMonth();
    month = Number.isInteger(parsed) && parsed >= 0 && parsed <= 11 ? parsed : new Date().getMonth();
  } else if (Number.isNaN(date.getTime())) {
    month = new Date().getMonth();
  } else {
    month = date.getMonth();
  }
  const notice = NOTICES[month]!;
  return { month, label: MONTH_LABELS[month]!, ...notice };
}
