import { describe, expect, it } from "vitest";
import { isUrgentIncident } from "./urgentAlerts.ts";

describe("isUrgentIncident", () => {
  it("always pushes elopements, even at low severity", () => {
    expect(isUrgentIncident({ incidentType: "elopement", severity: "low" })).toBe(true);
  });

  it("always pushes deaths, suspected abuse and fights", () => {
    expect(isUrgentIncident({ incidentType: "death", severity: "low" })).toBe(true);
    expect(isUrgentIncident({ incidentType: "abuse_neglect", severity: "low" })).toBe(true);
    expect(isUrgentIncident({ incidentType: "resident_altercation", severity: "moderate" })).toBe(true);
    expect(isUrgentIncident({ incidentType: "restraint", severity: "low" })).toBe(false);
  });

  it("pushes high and critical incidents", () => {
    expect(isUrgentIncident({ incidentType: "fall", severity: "high" })).toBe(true);
    expect(isUrgentIncident({ incidentType: "behavioral", severity: "critical" })).toBe(true);
  });

  it("pushes lower-severity incidents only when someone was injured", () => {
    expect(isUrgentIncident({ incidentType: "fall", severity: "moderate", injuryOccurred: true })).toBe(true);
    expect(isUrgentIncident({ incidentType: "fall", severity: "moderate" })).toBe(false);
    expect(isUrgentIncident({ incidentType: "environmental", severity: "low", injuryOccurred: false })).toBe(false);
  });
});
