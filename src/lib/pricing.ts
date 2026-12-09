/**
 * What AutoGrant AI costs. This file is the one place to set the number.
 *
 * During the open beta the product is free. The owner has not set a paid price
 * yet, so `monthlyPriceUsd` is null and every page says "price to be announced"
 * instead of showing a made-up figure. To publish a price, set the number here;
 * no other file needs to change.
 */
export const PRICING = {
  /** Set the monthly price in US dollars, for example 29, when the owner sets one. */
  monthlyPriceUsd: null as number | null,
  /** Set the yearly price in US dollars if there is one. */
  yearlyPriceUsd: null as number | null,
  betaIsFree: true,
  betaLabel: "Open beta",
  afterBetaNote:
    "After the beta, the paid plan and its price will be posted here before anything is charged. No card is asked for today.",
} as const;

export const PRICE_PLACEHOLDER = "Price to be announced";

export function monthlyPriceLabel(): string {
  return PRICING.monthlyPriceUsd === null
    ? PRICE_PLACEHOLDER
    : `$${PRICING.monthlyPriceUsd.toLocaleString("en-US")} a month`;
}

export function yearlyPriceLabel(): string | null {
  return PRICING.yearlyPriceUsd === null
    ? null
    : `$${PRICING.yearlyPriceUsd.toLocaleString("en-US")} a year`;
}

/** The one-line price answer used in the header, footer and try panel. */
export function priceSummary(): string {
  return PRICING.betaIsFree
    ? `Free during the open beta. After the beta: ${monthlyPriceLabel().toLowerCase()}.`
    : monthlyPriceLabel();
}
