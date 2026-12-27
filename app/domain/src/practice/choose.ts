import type { PracticeChooser } from "../../../contracts/src/index.ts";

/** Returns a shuffled copy of `items`. `randomInt(max)` gives a whole number from 0 up to, not including, `max`. */
export function shuffle<T>(_items: readonly T[], _randomInt: (max: number) => number): T[] {
  throw new Error("not implemented");
}

/** Chooses and orders practice words at random, every choice and every order equally likely. */
export const randomPracticeChooser: PracticeChooser = {
  chooseSetWords: (_wordIds, _count) => {
    throw new Error("not implemented");
  },
  orderSessionWords: (_wordIds) => {
    throw new Error("not implemented");
  },
};
