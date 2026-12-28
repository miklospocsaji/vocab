import { randomInt as cryptoRandomInt } from "node:crypto";
import type { PracticeChooser } from "../../../contracts/src/index.ts";

/**
 * Returns a shuffled copy of `items` (Fisher–Yates), every order equally likely.
 * `randomInt(max)` gives a whole number from 0 up to, not including, `max`.
 */
export function shuffle<T>(items: readonly T[], randomInt: (max: number) => number): T[] {
  const shuffled = [...items];
  for (let last = shuffled.length - 1; last > 0; last--) {
    const picked = randomInt(last + 1);
    // Both indexes are within the array, so neither element is missing.
    [shuffled[last], shuffled[picked]] = [shuffled[picked] as T, shuffled[last] as T];
  }
  return shuffled;
}

/** Chooses and orders practice words at random, every choice and every order equally likely. */
export const randomPracticeChooser: PracticeChooser = {
  chooseSetWords: (wordIds, count) => shuffle(wordIds, cryptoRandomInt).slice(0, count),
  orderSessionWords: (wordIds) => shuffle(wordIds, cryptoRandomInt),
};
