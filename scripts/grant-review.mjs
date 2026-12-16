// A network failure is evidence about a link, never evidence of a closure.
function valid(day) {
  return (
    typeof day === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(Date.parse(day)) &&
    new Date(day).toISOString().slice(0, 10) === day
  );
}
export function lifecycle(row, today) {
  if (!valid(today)) throw new Error("Expected a calendar date");
  if (row.status === "archived") return "archived";
  if (row.status === "closed") return row.openRecursAnnually ? "recurring" : "unverified";
  const { openDate: start, closeDate: end } = row;
  if ((start && !valid(start)) || (end && !valid(end)) || (start && end && start > end))
    return "unverified";
  if (end && end < today) return row.openRecursAnnually ? "recurring" : "unverified";
  if (row.reviewReason) return "unverified";
  if (start && start > today) return "upcoming";
  if (row.directoryOnly || row.status === "unknown" || row.forecastOpening) return "unverified";
  if (row.isRolling) return "rolling";
  return end || row.status === "open" ? "open" : "unverified";
}

export async function inspect(
  row,
  today,
  fetchPage,
  judge,
  delay = () => new Promise((done) => setTimeout(done, 1200)),
) {
  const attempts = [];
  const read = async (url) => {
    try {
      if (!url || new URL(url).protocol !== "https:") throw Error("Missing HTTPS source");
      const page = await fetchPage(url);
      const item = {
        url,
        status: page.status,
        finalUrl: page.finalUrl,
        ...judge(row, page.body, page.status),
      };
      attempts.push(item);
      return item;
    } catch (e) {
      const item = { url, status: 0, verdict: "unreachable", error: String(e.message ?? e) };
      attempts.push(item);
      return item;
    }
  };
  let main = await read(row.sourceUrl);
  if ([0, 408, 500, 502, 503, 504].includes(main.status) && row.sourceUrl?.startsWith("https://")) {
    await delay();
    main = await read(row.sourceUrl);
  }
  if (
    main.verdict !== "ok" &&
    row.directApplyUrl &&
    row.directApplyUrl !== row.sourceUrl &&
    row.directApplyUrl !== main.finalUrl
  )
    await read(row.directApplyUrl);
  const state = lifecycle(row, today);
  const reasons = [];
  if (main.verdict !== "ok") reasons.push(main.verdict);
  if (row.reviewReason) reasons.push(row.reviewReason);
  if (
    !valid(row.checkedOn) ||
    row.checkedOn > today ||
    Date.parse(today) - Date.parse(row.checkedOn) >= 31 * 86400000
  )
    reasons.push("Review source and eligibility dates");
  if (state === "unverified" && !row.directoryOnly) reasons.push("Confirm application window");
  if (state === "recurring") reasons.push("Confirm next cycle before reopening");
  if (state === "upcoming" && Date.parse(row.openDate) - Date.parse(today) <= 60 * 86400000)
    reasons.push("Verify approaching opening");
  return {
    ...main,
    id: row.id,
    title: row.title,
    sourceUrl: row.sourceUrl,
    state,
    reasons,
    attempts,
  };
}
