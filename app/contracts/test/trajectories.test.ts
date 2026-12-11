import { describe, expect, it } from "vitest";
import { LANGUAGE_CODES, LANGUAGE_NAMES } from "../src/index.ts";

describe("Language list", () => {
  it("Scenario: Language list holds the eight codes with English names", () => {
    expect([...LANGUAGE_CODES]).toEqual(["en", "de", "fr", "es", "it", "pt", "nl", "hu"]);
    expect(Object.keys(LANGUAGE_NAMES).sort()).toEqual([...LANGUAGE_CODES].sort());
    expect(LANGUAGE_NAMES.en).toBe("English");
    expect(LANGUAGE_NAMES.hu).toBe("Hungarian");
  });
});
