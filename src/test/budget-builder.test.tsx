import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  readProductPriceMock,
  searchProductPagesMock,
  findEquipmentPriceMock,
  getStarterPackMock,
  getStarterPackIndustriesMock,
} = vi.hoisted(() => ({
  readProductPriceMock: vi.fn(),
  searchProductPagesMock: vi.fn(),
  findEquipmentPriceMock: vi.fn(),
  getStarterPackMock: vi.fn(),
  getStarterPackIndustriesMock: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({
  useServerFn:
    (serverFn: (...args: unknown[]) => unknown) =>
    (...args: unknown[]) =>
      serverFn(...args),
}));
vi.mock("@/lib/ai/ai.functions", () => ({
  readProductPrice: readProductPriceMock,
  searchProductPages: searchProductPagesMock,
}));

vi.mock("@/lib/prices/price.functions", () => ({
  findEquipmentPrice: findEquipmentPriceMock,
  getStarterPack: getStarterPackMock,
  getStarterPackIndustries: getStarterPackIndustriesMock,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));

import { BudgetBuilder } from "@/components/autogrant/BudgetBuilder";
import type { BudgetCalculation, BudgetInput } from "@/lib/budget";

describe("BudgetBuilder", () => {
  beforeEach(() => {
    readProductPriceMock.mockReset();
    searchProductPagesMock.mockReset();
    findEquipmentPriceMock.mockReset();
    getStarterPackMock.mockReset();
    getStarterPackIndustriesMock.mockReset();
    getStarterPackIndustriesMock.mockResolvedValue({ industries: ["salon"] });
  });

  it("opens Copilot with the current line details and fills a chosen chat line", async () => {
    const onAskMissingDetails = vi.fn();
    const view = render(
      <BudgetBuilder
        awardCeiling={10000}
        costSharingPercentage={null}
        onAskMissingDetails={onAskMissingDetails}
      />,
    );

    fireEvent.change(screen.getByLabelText("Vendor"), { target: { value: "Office Depot" } });
    fireEvent.change(screen.getByLabelText("Unit cost ($)"), { target: { value: "109.99" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Ask Copilot about this line" })[0]!);

    expect(onAskMissingDetails).toHaveBeenCalledWith(
      "equipment item 1",
      expect.objectContaining({ vendor: "Office Depot", unitCost: "109.99" }),
    );

    view.rerender(
      <BudgetBuilder
        awardCeiling={10000}
        costSharingPercentage={null}
        onAskMissingDetails={onAskMissingDetails}
        incomingEquipment={{
          id: 1,
          vendor: "bestbuy.com",
          quantity: 1,
          unitCost: 549.99,
          priceLink: "https://www.bestbuy.com/site/laptop/6446604.p",
          priceSource:
            'bestbuy.com, "Laptop", https://www.bestbuy.com/site/laptop/6446604.p, Read Dec 15, 2026',
        }}
      />,
    );

    expect(await screen.findByDisplayValue("bestbuy.com")).toBeInTheDocument();
    expect(screen.getByDisplayValue("549.99")).toBeInTheDocument();
    expect(screen.getByDisplayValue(/6446604\.p/)).toBeInTheDocument();
    expect(screen.getByText(/Basis: bestbuy\.com/)).toBeInTheDocument();
  });

  it("reads a saved shared price first and adds the line with its link and date", async () => {
    findEquipmentPriceMock.mockResolvedValue({
      status: "saved",
      price: {
        productName: "Lunet Salon Styling Chair",
        storeName: "minervabeauty.com",
        productUrl: "https://www.minervabeauty.com/product/lunet-salon-styling-chair",
        priceCents: 46900,
        priceText: "$469",
        currency: "USD",
        variant: "",
        checkedOn: "2026-12-09",
        readLabel: "Read Dec 9, 2026",
        old: false,
      },
    });
    render(<BudgetBuilder awardCeiling={10000} costSharingPercentage={null} />);

    fireEvent.change(screen.getByLabelText("Find a price"), {
      target: { value: "salon styling chair" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Find price" }));

    expect(await screen.findByText(/Lunet Salon Styling Chair/)).toBeInTheDocument();
    expect(screen.getByText(/Read Dec 9, 2026/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Use \$469 and add the line/ }));

    expect(screen.getByDisplayValue("469")).toBeInTheDocument();
    expect(screen.getByDisplayValue(/lunet-salon-styling-chair/)).toBeInTheDocument();
    expect(findEquipmentPriceMock).toHaveBeenCalledWith({
      data: { query: "salon styling chair", industry: "any" },
    });
  });

  it("shows several real store options and uses the founder's industry for the lookup", async () => {
    const first = {
      productName: "Commercial deck oven",
      storeName: "bakeryequipment.com",
      productUrl: "https://www.bakeryequipment.com/product/deck-oven",
      priceCents: 250000,
      priceText: "$2,500",
      currency: "USD",
      variant: "",
      checkedOn: "2026-12-09",
      readLabel: "Read Dec 9, 2026",
      old: false,
    };
    const second = {
      ...first,
      productName: "Double deck oven",
      storeName: "restaurantequipment.com",
      productUrl: "https://www.restaurantequipment.com/product/double-deck-oven",
      priceCents: 280000,
      priceText: "$2,800",
    };
    findEquipmentPriceMock.mockResolvedValue({
      status: "found",
      price: first,
      options: [first, second],
      used: 1,
    });
    render(<BudgetBuilder awardCeiling={10000} costSharingPercentage={null} industry="bakery" />);

    fireEvent.change(screen.getByLabelText("Find a price"), {
      target: { value: "deck oven" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Find price" }));

    expect(await screen.findByText(/Pick one of 2 real store prices/)).toBeInTheDocument();
    expect(screen.getByText(/\$2,500 · Commercial deck oven/)).toBeInTheDocument();
    expect(screen.getByText(/\$2,800 · Double deck oven/)).toBeInTheDocument();
    expect(findEquipmentPriceMock).toHaveBeenCalledWith({
      data: { query: "deck oven", industry: "bakery" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Use \$2,800 and add the line/ }));
    expect(screen.getByDisplayValue("2800")).toBeInTheDocument();
    expect(screen.getByDisplayValue(/double-deck-oven/)).toBeInTheDocument();
  });

  it("says no price was found instead of showing a guess", async () => {
    findEquipmentPriceMock.mockResolvedValue({ status: "not_found", used: 1 });
    render(<BudgetBuilder awardCeiling={10000} costSharingPercentage={null} />);

    fireEvent.change(screen.getByLabelText("Find a price"), {
      target: { value: "hood dryer" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Find price" }));

    expect(await screen.findByText(/No price found yet/)).toBeInTheDocument();
  });

  it("names several items once, shows real options, and adds only the price the applicant picks", async () => {
    findEquipmentPriceMock.mockImplementation(async ({ data }: { data: { query: string } }) => {
      if (data.query === "styling chair") {
        const first = {
          productName: "Lunet Salon Styling Chair",
          storeName: "minervabeauty.com",
          productUrl: "https://www.minervabeauty.com/product/lunet-salon-styling-chair",
          priceCents: 46900,
          priceText: "$469",
          currency: "USD",
          variant: "",
          checkedOn: "2026-12-09",
          readLabel: "Read Dec 9, 2026",
          old: false,
        };
        const second = {
          ...first,
          productName: "Comfort Styling Chair",
          storeName: "salonsupply.com",
          productUrl: "https://salonsupply.com/product/comfort-styling-chair",
          priceCents: 52500,
          priceText: "$525",
        };
        return { status: "found", price: first, options: [first, second], used: 1 };
      }
      return {
        status: "saved",
        price: {
          productName: data.query,
          storeName: "minervabeauty.com",
          productUrl: `https://www.minervabeauty.com/product/${data.query.replace(/\s+/gu, "-")}`,
          priceCents: 46900,
          priceText: "$469",
          currency: "USD",
          variant: "",
          checkedOn: "2026-12-09",
          readLabel: "Read Dec 9, 2026",
          old: false,
        },
      };
    });
    render(<BudgetBuilder awardCeiling={10000} costSharingPercentage={null} />);

    fireEvent.change(screen.getByLabelText("Items you need"), {
      target: { value: "styling chair\nhood dryer" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Find real prices for these items" }));

    expect(await screen.findByText(/Found real prices for 2 items/)).toBeInTheDocument();
    expect(screen.getByText(/Pick one of 2 real store prices/)).toBeInTheDocument();
    expect(screen.queryByDisplayValue("469")).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue("525")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Use \$525 and add the line/ }));
    expect(await screen.findByDisplayValue("525")).toBeInTheDocument();
    expect(screen.getByText(/Added \$525/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Use \$469 and add the line/ }));
    expect(await screen.findByDisplayValue("469")).toBeInTheDocument();
    expect(findEquipmentPriceMock).toHaveBeenCalledTimes(2);
  });

  it("adds the Salon starter pack with one real price per item", async () => {
    getStarterPackMock.mockResolvedValue({
      industry: "salon",
      packLabel: "Salon",
      items: [
        {
          label: "Styling chair",
          quantity: 1,
          price: {
            productName: "Lunet Salon Styling Chair",
            storeName: "minervabeauty.com",
            productUrl: "https://www.minervabeauty.com/product/lunet-salon-styling-chair",
            priceCents: 46900,
            priceText: "$469",
            currency: "USD",
            variant: "",
            checkedOn: "2026-12-09",
            readLabel: "Read Dec 9, 2026",
            old: false,
          },
        },
        {
          label: "Salon towels (50 per pack)",
          quantity: 2,
          price: {
            productName: "Scrummi Original Waffle Towels",
            storeName: "minervabeauty.com",
            productUrl: "https://www.minervabeauty.com/product/scrummi-towels",
            priceCents: 2900,
            priceText: "$29",
            currency: "USD",
            variant: "Pack of 50",
            checkedOn: "2026-12-09",
            readLabel: "Read Dec 9, 2026",
            old: false,
          },
        },
        { label: "Hood dryer", quantity: 1, price: null },
      ],
    });
    render(<BudgetBuilder awardCeiling={10000} costSharingPercentage={null} />);

    fireEvent.click(screen.getByRole("button", { name: "Add starter pack" }));

    expect(await screen.findByText(/Added 2 salon items/)).toBeInTheDocument();
    expect(screen.getByText(/Treat them as suggested starter-pack items/)).toBeInTheDocument();
    expect(screen.getByText(/No price yet for: Hood dryer/)).toBeInTheDocument();
    expect(screen.getByDisplayValue("469")).toBeInTheDocument();
    expect(screen.getByDisplayValue("29")).toBeInTheDocument();
  });

  it("finds store pages by name and reads the price of the one you pick", async () => {
    searchProductPagesMock.mockResolvedValue({
      configured: true,
      results: [
        {
          title: "Lunet Salon Styling Chair",
          url: "https://www.minervabeauty.com/product/lunet-salon-styling-chair/",
          description: "Salon styling chair.",
          host: "minervabeauty.com",
        },
      ],
    });
    readProductPriceMock.mockResolvedValue({
      url: "https://www.minervabeauty.com/product/lunet-salon-styling-chair/",
      store: "minervabeauty.com",
      title: "Lunet Salon Styling Chair",
      prices: ["$469"],
      blocked: false,
    });
    render(<BudgetBuilder awardCeiling={10000} costSharingPercentage={null} />);

    fireEvent.change(screen.getByLabelText("Product search"), {
      target: { value: "salon styling chair" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Search stores" }));

    expect(await screen.findByText("Lunet Salon Styling Chair")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Read price" }));

    expect(
      await screen.findByRole("button", { name: "Use $469 and add the line" }),
    ).toBeInTheDocument();
    expect(searchProductPagesMock).toHaveBeenCalledWith({
      data: { query: "salon styling chair" },
    });
  });

  it("offers the pasted link instead of a key name when search is off", async () => {
    searchProductPagesMock.mockResolvedValue({ configured: false, results: [] });
    render(<BudgetBuilder awardCeiling={10000} costSharingPercentage={null} />);

    fireEvent.change(screen.getByLabelText("Product search"), {
      target: { value: "salon styling chair" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Search stores" }));

    expect(await screen.findByText(/Price search is not available just now/)).toBeInTheDocument();
    expect(screen.queryByText(/BRAVE_SEARCH_API_KEY/)).not.toBeInTheDocument();
  });

  it("reads each pasted store link and adds a line from the price the page publishes", async () => {
    readProductPriceMock.mockImplementation(async ({ data }: { data: { url: string } }) => {
      if (data.url.includes("amazon"))
        throw new Error(
          "amazon.com blocks automated reads. Open the page, then type the price and the store name on the line.",
        );
      return {
        url: data.url,
        store: "minervabeauty.com",
        title: "Lunet Salon Styling Chair",
        prices: ["$469", "$534"],
        blocked: false,
      };
    });
    render(<BudgetBuilder awardCeiling={10000} costSharingPercentage={null} />);

    fireEvent.change(screen.getByLabelText("Store product links"), {
      target: {
        value: "https://www.minervabeauty.com/product/chair\nhttps://www.amazon.com/s?k=dryer",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "Read prices from links" }));

    expect(await screen.findByText("Lunet Salon Styling Chair")).toBeInTheDocument();
    expect(screen.getByText(/amazon\.com blocks automated reads/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Use $469 and add the line" }));

    expect((screen.getByLabelText("Vendor") as HTMLInputElement).value).toBe("minervabeauty.com");
    expect((screen.getByLabelText("Quantity") as HTMLInputElement).value).toBe("1");
    expect((screen.getByLabelText("Unit cost ($)") as HTMLInputElement).value).toBe("469");
    // The basis is kept so the justification can cite the page and the read date.
    expect(screen.getByText(/Basis: minervabeauty\.com/)).toBeInTheDocument();
    // Freight and tax are not guessed from the page.
    expect((screen.getByLabelText("Freight ($)") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Tax ($)") as HTMLInputElement).value).toBe("");
  });

  it("keeps each line item's purpose and milestone when validating the budget", async () => {
    const onChange = vi.fn<(input: BudgetInput, calculation: BudgetCalculation | null) => void>();
    render(<BudgetBuilder awardCeiling={10000} costSharingPercentage={null} onChange={onChange} />);

    fireEvent.change(screen.getByLabelText("Vendor"), {
      target: { value: "Dell Technologies" },
    });
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Unit cost ($)"), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText("Freight ($)"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText("Tax ($)"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText(/Quote or documented basis/), {
      target: { value: "Dell quote Q-104, dated December 10, 2026." },
    });
    const purposes = screen.getAllByLabelText("What will this cost support?");
    const milestones = screen.getAllByLabelText("Goal or milestone");
    fireEvent.change(purposes[0]!, {
      target: { value: "Build and test the prototype on a development workstation." },
    });
    fireEvent.change(milestones[0]!, {
      target: { value: "Months 1–6: build and test." },
    });

    fireEvent.change(screen.getByLabelText("Category"), {
      target: { value: "Contract development" },
    });
    fireEvent.change(screen.getByLabelText("Quote or estimate basis"), {
      target: { value: "100 hours at $9 per hour under a fixed-scope contract." },
    });
    fireEvent.change(screen.getByLabelText("Amount ($)"), { target: { value: "900" } });
    fireEvent.change(purposes[1]!, {
      target: { value: "Complete the applicant portal and document export." },
    });
    fireEvent.change(milestones[1]!, {
      target: { value: "Month 3: working prototype." },
    });

    await waitFor(() => {
      const last = onChange.mock.calls.at(-1);
      expect(last?.[1]).toMatchObject({
        valid: true,
        equipmentTotal: 100,
        institutionalTotal: 900,
        totalProjectCost: 1000,
      });
    });
    const lastInput = onChange.mock.calls.at(-1)?.[0];
    expect(lastInput?.equipment[0]?.purpose).toContain("development workstation");
    expect(lastInput?.equipment[0]?.milestone).toContain("Months 1–6");
    expect(lastInput?.institutional[0]?.purpose).toContain("applicant portal");
    expect(lastInput?.institutional[0]?.milestone).toContain("Month 3");
    expect(screen.queryByText(/project purpose is required/i)).not.toBeInTheDocument();
  });

  it("shows the funder's cap and fits the budget to it on request", async () => {
    render(<BudgetBuilder awardCeiling={3750} costSharingPercentage={null} />);

    fireEvent.change(screen.getByLabelText("Vendor"), { target: { value: "Salon Supply" } });
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Unit cost ($)"), { target: { value: "1000" } });
    fireEvent.change(screen.getByLabelText("Freight ($)"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText("Tax ($)"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText(/Quote or documented basis/), {
      target: { value: "Salon Supply quote Q-204." },
    });
    const purposes = screen.getAllByLabelText("What will this cost support?");
    const milestones = screen.getAllByLabelText("Goal or milestone");
    fireEvent.change(purposes[0]!, { target: { value: "Open three more chairs." } });
    fireEvent.change(milestones[0]!, { target: { value: "Month 2: chairs in use." } });
    fireEvent.change(screen.getByLabelText("Category"), {
      target: { value: "Contract development" },
    });
    fireEvent.change(screen.getByLabelText("Quote or estimate basis"), {
      target: { value: "Fixed-scope contract." },
    });
    fireEvent.change(screen.getByLabelText("Amount ($)"), { target: { value: "900" } });
    fireEvent.change(purposes[1]!, { target: { value: "Open the booking page." } });
    fireEvent.change(milestones[1]!, { target: { value: "Month 3: booking live." } });

    // $10,000 of equipment plus $900 asks for more than the $3,750 cap.
    expect(await screen.findByText(/This budget asks for more than the cap/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Fit my budget to $3,750.00" }));

    await waitFor(() => {
      expect((screen.getByLabelText("Unit cost ($)") as HTMLInputElement).value).toBe("1000");
    });
    expect((screen.getByLabelText("Quantity") as HTMLInputElement).value).toBe("3");
    expect((screen.getByLabelText("Amount ($)") as HTMLInputElement).value).toBe("0");
    expect(screen.getByText(/This budget fits the cap/i)).toBeInTheDocument();
    expect(screen.getAllByText("$3,000.00").length).toBeGreaterThan(0);
  });

  it("starts from the founder's last budget and keeps this grant's cap", () => {
    render(
      <BudgetBuilder
        awardCeiling={3750}
        initialInput={{
          track: "small_business",
          equipment: [
            {
              vendor: "Salon Supply",
              quantity: 2,
              unitCost: 1000,
              freight: 0,
              tax: 0,
              purpose: "Open two more chairs.",
              milestone: "Month 2",
            },
          ],
          institutional: [],
          awardCeiling: 10000,
          costSharingPercentage: null,
        }}
        initialFromOtherGrant
      />,
    );

    expect((screen.getByLabelText("Vendor") as HTMLInputElement).value).toBe("Salon Supply");
    expect((screen.getByLabelText("Quantity") as HTMLInputElement).value).toBe("2");
    expect((screen.getByLabelText("Unit cost ($)") as HTMLInputElement).value).toBe("1000");
    expect(
      (screen.getAllByLabelText("What will this cost support?")[0] as HTMLTextAreaElement).value,
    ).toBe("Open two more chairs.");
    // The new grant's cap wins over the one saved with the old budget.
    expect((screen.getByLabelText("Award ceiling") as HTMLInputElement).value).toBe("3750");
    expect(screen.getByText(/You started from your last budget/)).toBeInTheDocument();
  });

  it("allows removing the only equipment and institutional rows", () => {
    render(<BudgetBuilder awardCeiling={10000} costSharingPercentage={null} />);

    fireEvent.click(screen.getByRole("button", { name: "Remove equipment item 1" }));
    expect(screen.queryByLabelText("Vendor")).not.toBeInTheDocument();
    expect(screen.getByText(/No equipment costs/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Remove institutional item 1" }));
    expect(screen.queryByLabelText("Category")).not.toBeInTheDocument();
    expect(screen.getByText(/No other project costs/i)).toBeInTheDocument();
  });

  it("offers maximize and keep choices when the request is below the ceiling", async () => {
    const onChange = vi.fn<(input: BudgetInput, calculation: BudgetCalculation | null) => void>();
    render(
      <BudgetBuilder
        awardCeiling={15000}
        costSharingPercentage={null}
        onChange={onChange}
        initialInput={{
          track: "small_business",
          equipment: [
            {
              vendor: "Salon Supply",
              quantity: 1,
              unitCost: 10000,
              freight: 0,
              tax: 0,
              purpose: "Buy chairs and stations for the salon.",
              milestone: "Open the new chairs.",
              basis: "Salon Supply quote Q-204.",
            },
          ],
          institutional: [],
          awardCeiling: 15000,
          costSharingPercentage: null,
        }}
      />,
    );

    // Remove the untouched institutional row so the totals can calculate.
    fireEvent.click(screen.getByRole("button", { name: "Remove institutional item 1" }));
    expect(
      await screen.findByRole("button", { name: "Maximize Grant ($15,000)" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Keep Exact Wishlist ($10,000)" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Keep Exact Wishlist ($10,000)" }));
    await waitFor(() => {
      expect(onChange.mock.calls.at(-1)?.[0]?.requestStrategy).toBe("keep");
    });
    expect(screen.getByText(/You kept your exact wishlist/)).toBeInTheDocument();
    expect(
      (screen.getByLabelText("Plain-English budget justification") as HTMLTextAreaElement).value,
    ).toContain("The request is intentionally $5,000.00 below the ceiling");

    fireEvent.click(screen.getByRole("button", { name: "Maximize Grant ($15,000)" }));
    await waitFor(() => {
      const last = onChange.mock.calls.at(-1);
      expect(last?.[0]?.institutional).toHaveLength(3);
      expect(last?.[0]?.requestStrategy).toBe("maximize");
      expect(last?.[1]).toMatchObject({
        valid: false,
        grantRequest: 15000,
        totalProjectCost: 15000,
      });
    });
    expect(
      screen.getAllByLabelText("Category").map((el) => (el as HTMLInputElement).value),
    ).toEqual([
      "Opening inventory and supplies",
      "Local launch marketing",
      "Licenses, permits, and insurance",
    ]);
    expect(
      screen.getAllByLabelText("Amount ($)").map((el) => (el as HTMLInputElement).value),
    ).toEqual(["2500", "1500", "1000"]);
    expect(screen.getAllByText(/Estimate — planning line, not complete/)).toHaveLength(3);
    expect(
      screen.getAllByLabelText("Quote or estimate basis").map((el) => (el as HTMLInputElement).value),
    ).toEqual([
      "Estimate: 50% share of the $5,000.00 remaining project cost.",
      "Estimate: 30% share of the $5,000.00 remaining project cost.",
      "Estimate: 20% share of the $5,000.00 remaining project cost.",
    ]);
    // A planning line cannot be confirmed while it still carries the automatic split.
    expect(
      screen.getByLabelText("Confirm replacement quote or basis for cost 1"),
    ).toBeDisabled();
    for (let index = 0; index < 3; index += 1) {
      fireEvent.change(screen.getAllByLabelText("Quote or estimate basis")[index]!, {
        target: { value: `Vendor quote M-${index + 1}, dated December 18, 2026.` },
      });
    }
    for (let index = 0; index < 3; index += 1) {
      fireEvent.click(
        screen.getByLabelText(`Confirm replacement quote or basis for cost ${index + 1}`),
      );
    }
    await waitFor(() => {
      const last = onChange.mock.calls.at(-1);
      expect(last?.[1]).toMatchObject({
        valid: true,
        grantRequest: 15000,
        totalProjectCost: 15000,
      });
    });
    expect(screen.getAllByText(/Estimate — confirmed by you/)).toHaveLength(3);
  });
});
