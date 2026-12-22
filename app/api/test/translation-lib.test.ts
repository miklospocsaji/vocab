import { describe, expect, it } from "vitest";
import { TRANSLATION_MAX_MEANINGS, TRANSLATION_MAX_SENTENCES, TRANSLATION_TIMEOUT_MS } from "@vocab/contracts";

// Task 1.2 makes no scenario pass: the prompt, model call and store are tested through the
// routes in task 1.3. This file only pins the limits those modules are built on.
describe("translation limits", () => {
  it("are those of the design", () => {
    expect(TRANSLATION_MAX_MEANINGS).toBe(5);
    expect(TRANSLATION_MAX_SENTENCES).toBe(10);
    expect(TRANSLATION_TIMEOUT_MS).toBe(20_000);
  });
});
