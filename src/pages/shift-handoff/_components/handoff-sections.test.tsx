import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { HandoffReport } from "@/convex/handoff.ts";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { buildSafetySummary } from "@/convex/residentSafetyLogic.ts";

// Cards call Convex mutations; the tests only check what they render
vi.mock("convex/react", () => ({ useMutation: () => vi.fn(), useAction: () => vi.fn() }));
vi.mock("@/hooks/use-permissions.ts", () => ({ usePermissions: () => ({ loaded: true, can: () => false }) }));

const { ChangesSection, OverdueSection } = await import("./change-sections.tsx");
const { SignOffCard } = await import("./handoff-cards.tsx");
const { default: StableResidents } = await import("./stable-residents.tsx");

const lead = "lead1" as Id<"leads">;
const target = { date: "2026-10-26", shift: "day" as const, locationId: "loc" as Id<"locations"> };
const seeAll = { canSeeCareInfo: true, canSeeCodeStatus: true, canSeeFallRisk: true, canSeeEvacuation: false };

function report(over: Partial<HandoffReport> = {}): HandoffReport {
  return {
    locationId: target.locationId, shiftStart: "2026-10-26T06:00:00.000Z", shiftEnd: "2026-10-26T14:00:00.000Z", inProgress: false,
    incidents: [], vitals: [], prnDoses: [], refusedMeds: [], missedCare: [], workOrders: [], appointments: [], clinicalWatch: [],
    changes: [], overdueReviews: [], residents: [], notes: { text: "", by: null, updatedAt: null }, acks: [], acknowledgedByMe: false,
    truncated: false, ...over,
  };
}

const wrap = (ui: React.ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>);

describe("handoff empty states", () => {
  it("shows one slim line when nothing changed", () => {
    wrap(<ChangesSection report={report()} residents={new Map()} target={target} />);
    expect(screen.getByTestId("no-changes")).toHaveTextContent("No changes since last shift");
    expect(screen.queryByTestId("changes-list")).toBeNull();
  });

  it("shows one slim line when no reassessments are overdue", () => {
    wrap(<OverdueSection report={report()} />);
    expect(screen.getByTestId("no-overdue")).toHaveTextContent("No overdue reassessments");
  });

  it("says nobody has signed yet and offers the sign button", () => {
    wrap(<SignOffCard report={report()} target={target} />);
    expect(screen.getByTestId("no-signatures")).toHaveTextContent("Nobody has signed yet.");
    expect(screen.getByRole("button", { name: /I've read this handoff/ })).toBeInTheDocument();
  });
});

describe("handoff content", () => {
  it("links each change to the resident and shows the critical safety chips", () => {
    const residents = new Map([[lead, { leadId: lead, residentName: "Jane Doe", unitNumber: "12", changed: true, notes: [], safety: buildSafetySummary(seeAll) }]]);
    wrap(
      <ChangesSection
        report={report({
          changes: [{
            key: lead, leadId: lead, residentName: "Jane Doe", unitNumber: "12", tone: "critical",
            items: [{ key: "i1", leadId: lead, residentName: "Jane Doe", unitNumber: "12", kind: "fall", text: "Fall in bathroom", at: null, by: null, tone: "critical", tab: "incidents" }],
          }],
        })}
        residents={residents}
        target={target}
      />,
    );
    const list = screen.getByTestId("changes-list");
    expect(within(list).getByRole("link", { name: "Jane Doe" })).toHaveAttribute("href", `/residents/${lead}?tab=incidents`);
    expect(within(list).getByText("Fall in bathroom")).toBeInTheDocument();
    // Missing facts read "Not recorded" with the fact's name, never blank
    expect(within(list).getByTestId("missing-allergies")).toHaveTextContent("Allergies not recorded");
    expect(within(list).getByTestId("missing-codeStatus")).toHaveTextContent("Code status not recorded");
    expect(within(list).getByTestId("missing-fallRisk")).toHaveTextContent("Fall risk not recorded");
  });

  it("lists overdue reviews with days overdue and a link to start the assessment", () => {
    wrap(<OverdueSection report={report({ overdueReviews: [{ leadId: lead, residentName: "Jane Doe", unitNumber: "12", id: "r1", kind: "reassessment", label: "Reassessment", dueDate: "2026-10-20", daysOverdue: 6 }] })} />);
    expect(screen.getByText("6 days overdue")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Start assessment/ })).toHaveAttribute("href", `/residents/${lead}?tab=assessments`);
  });

  it("lists who signed and when, and hides the button once you've signed", () => {
    wrap(<SignOffCard report={report({ acks: [{ userId: "u1" as Id<"users">, name: "Maria Lopez", acknowledgedAt: "2026-10-26T14:05:00.000Z" }], acknowledgedByMe: true })} target={target} />);
    expect(within(screen.getByTestId("signatures")).getByText(/Signed by/)).toHaveTextContent(/Signed by Maria Lopez at \d{1,2}:\d{2} [AP]M on Oct 26, 2026/);
    expect(screen.queryByRole("button", { name: /I've read this handoff/ })).toBeNull();
    expect(screen.getByText("You signed this handoff")).toBeInTheDocument();
  });

  it("shows stable residents with their notes and leaves changed ones out", () => {
    const safety = buildSafetySummary({ ...seeAll, allergies: "NKDA" });
    wrap(
      <StableResidents
        target={target}
        residents={[
          { leadId: lead, residentName: "Jane Doe", unitNumber: "12", changed: false, safety, notes: [{ id: "n1" as Id<"handoff_notes">, text: "Family visiting at 3", by: "Sam", at: "2026-10-26T13:00:00.000Z" }] },
          { leadId: "lead2" as Id<"leads">, residentName: "Bob Ray", unitNumber: "14", changed: true, safety, notes: [] },
        ]}
      />,
    );
    const list = screen.getByTestId("stable-list");
    expect(within(list).getByText("Jane Doe")).toBeInTheDocument();
    expect(within(list).queryByText("Bob Ray")).toBeNull();
    expect(within(list).getByText("Family visiting at 3")).toBeInTheDocument();
    expect(within(list).getByText(/^Sam ·/)).toBeInTheDocument();
  });

  it("folds long stable lists but always shows residents who have a note", async () => {
    const safety = buildSafetySummary(seeAll);
    const many = Array.from({ length: 12 }, (_, i) => ({
      leadId: `l${i}` as Id<"leads">, residentName: `Resident ${String(i).padStart(2, "0")}`, unitNumber: String(100 + i), changed: false, safety,
      notes: i === 11 ? [{ id: "n" as Id<"handoff_notes">, text: "Watch for confusion", by: "Sam", at: "2026-10-26T13:00:00.000Z" }] : [],
    }));
    wrap(<StableResidents target={target} residents={many} />);
    const list = screen.getByTestId("stable-list");
    expect(within(list).getAllByRole("link")).toHaveLength(8);
    expect(within(list).getByText("Resident 11")).toBeInTheDocument();
    const { default: userEvent } = await import("@testing-library/user-event");
    await userEvent.click(screen.getByRole("button", { name: "Show all 12 stable residents" }));
    expect(within(list).getAllByRole("link")).toHaveLength(12);
  });
});
