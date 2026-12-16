import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StarkMarkdown } from "@/components/autogrant/StarkMarkdown";

describe("Stark chat markdown", () => {
  it("renders bold, code and links instead of raw markers", () => {
    render(
      <StarkMarkdown
        text={"**Deadline:** `2027-01-29` — [guidelines](https://example.com/apply)"}
      />,
    );

    expect(screen.getByText("Deadline:").tagName).toBe("STRONG");
    expect(screen.getByText("2027-01-29").tagName).toBe("CODE");
    expect(screen.getByRole("link", { name: "guidelines" })).toHaveAttribute(
      "href",
      "https://example.com/apply",
    );
    expect(screen.queryByText(/\*\*/)).toBeNull();
  });

  it("renders bullet and numbered lists as lists", () => {
    render(<StarkMarkdown text={"- first\n- second\n\n1. one\n2. two"} />);

    expect(screen.getAllByRole("list")).toHaveLength(2);
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
  });

  it("turns a bare URL into a real link and leaves trailing punctuation outside it", () => {
    render(
      <StarkMarkdown
        text={"Open the IRS W-9 page: https://www.irs.gov/forms-pubs/about-form-w-9."}
      />,
    );

    const link = screen.getByRole("link", {
      name: "https://www.irs.gov/forms-pubs/about-form-w-9",
    });
    expect(link).toHaveAttribute("href", "https://www.irs.gov/forms-pubs/about-form-w-9");
    expect(link.closest("p")).toHaveTextContent(
      "Open the IRS W-9 page: https://www.irs.gov/forms-pubs/about-form-w-9.",
    );
  });
});
