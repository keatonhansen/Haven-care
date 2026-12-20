import { describe, expect, it } from "vitest";
import { plural, pluralWord } from "./plural.ts";

describe("plural", () => {
  it("uses the singular for exactly one", () => {
    expect(plural(1, "active lead")).toBe("1 active lead");
  });

  it("uses the plural for zero and many", () => {
    expect(plural(0, "active lead")).toBe("0 active leads");
    expect(plural(2, "active lead")).toBe("2 active leads");
  });

  it("accepts irregular plurals", () => {
    expect(plural(3, "person", "people")).toBe("3 people");
    expect(pluralWord(1, "person", "people")).toBe("person");
  });
});
