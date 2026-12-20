import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildSafetySummary } from "@/convex/residentSafetyLogic.ts";
import SafetyHeader from "./safety-header.tsx";

const seeAll = { canSeeCareInfo: true, canSeeCodeStatus: true, canSeeFallRisk: true, canSeeEvacuation: true };

function renderHeader(summary: Parameters<typeof SafetyHeader>[0]["summary"], room: string | null = "104") {
  return render(<SafetyHeader name="Ann Test" room={room} photo={<span />} summary={summary} />);
}

describe("SafetyHeader missing values", () => {
  it("shows an amber Not recorded chip for every empty fact, never a blank", () => {
    renderHeader(buildSafetySummary(seeAll));
    for (const field of ["codeStatus", "diet", "fallRisk", "mobility", "evacuation"]) {
      const chip = within(screen.getByTestId(`fact-${field}`)).getByTestId(`missing-${field}`);
      expect(chip).toHaveTextContent("Not recorded");
      expect(chip.className).toContain("bg-amber-50");
    }
    expect(within(screen.getByTestId("fact-allergies")).getByTestId("missing-allergies")).toHaveTextContent("Allergies not recorded");
  });

  it("keeps code status, allergies and fall risk on the phone strip, even when missing", () => {
    renderHeader(buildSafetySummary(seeAll));
    const strip = screen.getByTestId("safety-strip");
    expect(within(strip).getByTestId("missing-codeStatus")).toBeInTheDocument();
    expect(within(strip).getByTestId("missing-allergies")).toBeInTheDocument();
    expect(within(strip).getByTestId("missing-fallRisk")).toBeInTheDocument();
    expect(within(strip).queryByTestId("missing-diet")).toBeNull();
  });

  it("says No room recorded instead of leaving the room blank", () => {
    renderHeader(buildSafetySummary(seeAll), null);
    expect(screen.getByText("No room recorded")).toBeInTheDocument();
  });

  it("labels hidden facts as not shown for the role, not as missing", () => {
    renderHeader(buildSafetySummary({ canSeeCareInfo: false, canSeeCodeStatus: true, canSeeFallRisk: false, canSeeEvacuation: true, advanceDirective: "dnr" }));
    expect(within(screen.getByTestId("fact-allergies")).getByTestId("restricted-allergies")).toHaveTextContent("Not shown for your role");
    expect(within(screen.getByTestId("fact-codeStatus")).getByText("DNR")).toBeInTheDocument();
  });

  it("shows NKDA in neutral and real allergies in the red style", () => {
    const { unmount } = renderHeader(buildSafetySummary({ ...seeAll, allergies: "NKDA" }));
    expect(within(screen.getByTestId("fact-allergies")).getByText("NKDA").closest("span")?.className).toContain("bg-slate-100");
    unmount();
    renderHeader(buildSafetySummary({ ...seeAll, allergies: "Penicillin, Latex" }));
    const chip = within(screen.getByTestId("fact-allergies")).getByText("Penicillin, Latex");
    expect(chip.className).toContain("bg-red-700");
  });

  it("reveals diet, mobility and evacuation on phones with the toggle", async () => {
    renderHeader(buildSafetySummary({ ...seeAll, diet: "Pureed" }));
    const toggle = screen.getByRole("button", { name: /diet, mobility & evacuation/i });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getAllByText("Pureed").length).toBeGreaterThan(1);
  });
});
