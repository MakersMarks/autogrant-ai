import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StateGrantMap } from "@/components/marketing/StateGrantMap";
import type { StateMapDatum } from "@/lib/grants/public-hubs";

const states: StateMapDatum[] = [
  {
    slug: "iowa",
    code: "IA",
    name: "Iowa",
    statePrograms: 2,
    nationalPrograms: 3,
    hasPage: true,
  },
  {
    slug: "alabama",
    code: "AL",
    name: "Alabama",
    statePrograms: 0,
    nationalPrograms: 3,
    hasPage: false,
  },
];

describe("StateGrantMap", () => {
  it("labels counts as verified and updates the selected-state panel", () => {
    render(<StateGrantMap states={states} />);
    expect(
      screen.getByRole("link", { name: "Iowa: 2 verified state grants. Open state grant page." }),
    ).toBeInTheDocument();
    const alabama = screen.getByRole("button", {
      name: "Alabama: 0 verified state grants",
    });
    fireEvent.click(alabama);
    expect(screen.getByText("Alabama")).toBeInTheDocument();
    expect(screen.getByText("verified grants for this state")).toBeInTheDocument();
    expect(screen.getByText(/This state has no verified state grant yet/)).toBeInTheDocument();
  });

  it("ships clean SVG path data with no embedded style text", () => {
    const { container } = render(<StateGrantMap states={states} />);
    const badPaths = [...container.querySelectorAll("svg path")].filter((path) => {
      const data = path.getAttribute("d") ?? "";
      return data.includes("style=") || data.includes("stroke-dasharray");
    });
    expect(badPaths).toHaveLength(0);
  });
});
