import { describe, expect, it } from "vitest";
import * as domain from "../src/index.ts";
import { randomPracticeChooser } from "../src/practice/choose.ts";

const WORD_IDS = ["en:abhors", "en:gossamer", "en:lantern", "en:thimble"];
const DRAWS = 4_000;

/** How often each value occurs in `values`. */
function countEach(values: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}

/**
 * Expects each of the four words, and nothing else, 800 to 1,200 times among the draws. A fair
 * choice gives 1,000 with a standard deviation of 27, so the bounds are over 7 deviations away.
 */
function expectEquallyLikely(drawn: readonly string[]): void {
  const counts = countEach(drawn);
  expect(drawn).toHaveLength(DRAWS);
  expect([...counts.keys()].sort()).toEqual(WORD_IDS);
  for (const [wordId, count] of counts) {
    expect(count, wordId).toBeGreaterThanOrEqual(800);
    expect(count, wordId).toBeLessThanOrEqual(1_200);
  }
}

describe("randomPracticeChooser", () => {
  // One test for the whole chooser: the scenario is the only one of this task.
  it("Scenario: Every translated word is equally likely", () => {
    const wordIds = [...WORD_IDS];

    const chosen = Array.from({ length: DRAWS }, () => randomPracticeChooser.chooseSetWords(wordIds, 1));
    expect(chosen.every((ids) => ids.length === 1)).toBe(true);
    expectEquallyLikely(chosen.flat());

    // A session's order comes from the same shuffle: every word once, and each equally likely at
    // every position.
    const orders = Array.from({ length: DRAWS }, () => randomPracticeChooser.orderSessionWords(wordIds));
    expect(orders.every((ids) => ids.length === WORD_IDS.length && new Set(ids).size === WORD_IDS.length)).toBe(true);
    for (const position of WORD_IDS.keys()) {
      expectEquallyLikely(orders.flatMap((ids) => ids.slice(position, position + 1)));
    }

    // Choosing works on a copy, and the API gets the chooser from the package's entry point.
    expect(wordIds).toEqual(WORD_IDS);
    expect(domain).toHaveProperty("randomPracticeChooser", randomPracticeChooser);
  });
});
