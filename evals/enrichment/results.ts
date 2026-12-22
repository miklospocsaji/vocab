/** The files of a trial run, in results/<run>/: `results.json` and the owner's `ratings.json`. */
import { z } from "zod";
import { Translation } from "./translate.ts";

/** What the review page calls the answers of one word: A, B, C and so on, in a new order for each word. */
export const LABELS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
const Label = z.string().regex(/^[A-Z]$/);

export const Results = z.strictObject({
  run: z.string(),
  words: z.array(
    z.strictObject({
      word: z.string(),
      sentences: z.array(z.strictObject({ text: z.string(), book: z.string() })),
      answers: z.array(
        z.strictObject({
          label: Label,
          model: z.string(),
          translation: Translation.optional(),
          problem: z.string().optional(),
          inputTokens: z.int(),
          outputTokens: z.int(),
          ms: z.int(),
          costUsd: z.number(),
        }),
      ),
    }),
  ),
});
export type Results = z.infer<typeof Results>;

/** The grade the owner gives each answer on the review page. */
export const GRADES = {
  good: "Good: right, in the right order, nothing important missing",
  usable: "Usable: small problems, such as the order, a missing meaning or clumsy Hungarian",
  wrong: "Wrong: a wrong meaning, or a sentence matched to the wrong meaning",
} as const;

/** What the review page's Download button writes. */
export const Ratings = z.strictObject({
  run: z.string(),
  words: z.record(
    z.string(),
    z.strictObject({
      grades: z.record(Label, z.enum(["good", "usable", "wrong"])),
      /** The label of the best answer. */
      best: Label.optional(),
      /** The right meanings, the most common first, one per line. */
      expectedMeanings: z.string(),
      /** The right translation in each sentence, in order. */
      expectedInSentences: z.array(z.string()),
      note: z.string(),
    }),
  ),
});
