import { z } from "zod";

// Translating many words in the background (change add-translate-many-words-at-once-and): the
// start request and the run as `POST` and `GET /trajectories/{id}/translation-run` answer it,
// and the message the API queues for the worker, one per word.
// This file is written by the design of that change; the build uses it as it is and does not
// edit it. A needed change to these shapes goes back to the design.

/** A selection holds at most this many word ids; more gets 400. */
export const TRANSLATION_RUN_MAX_SELECTED = 2_000;

/** A word is tried at most this many times (throttled calls do not count), then counts as failed. */
export const TRANSLATION_RUN_MAX_TRIES = 3;

/** An unfinished run with no progress for this long counts as ended; its unfinished words count as failed. */
export const TRANSLATION_RUN_STALE_MS = 15 * 60 * 1000;

/** The web app sends at most one run request per this many milliseconds while a run is unfinished. */
export const TRANSLATION_RUN_POLL_MS = 3_000;

/** The fixed messages of the run routes, sent in an `ApiErrorResponse`. */
export const TRANSLATION_RUN_MESSAGES = {
  /** 404: the trajectory is another user's or does not exist. */
  trajectoryNotFound: "Trajectory not found",
  /** 409: the trajectory's latest run is unfinished. */
  runInProgress: "A translation run is already in progress",
  /** 400: the scope matches no word (all translated, empty trajectory or empty selection). */
  noWords: "There are no words to translate",
  /** 400: a selected word id is not a word of the trajectory. */
  unknownWord: "A selected word is not in this trajectory",
  /** 400: more than `TRANSLATION_RUN_MAX_SELECTED` word ids. */
  tooManySelected: "At most 2000 words can be selected",
  /** 400: the body is not JSON or does not match `StartTranslationRunRequest`. */
  invalidRequest: "Invalid translation run request",
} as const;

/**
 * Which words a run covers:
 * - `missing`: the words without a translation, of `book` when given, on all pages
 * - `all`: every word, of `book` when given, translated or not
 * - `selected`: exactly `wordIds`, translated or not (no book filter)
 */
export const TRANSLATION_RUN_SCOPES = ["missing", "all", "selected"] as const;
export const TranslationRunScope = z.enum(TRANSLATION_RUN_SCOPES);
export type TranslationRunScope = z.infer<typeof TranslationRunScope>;

/** The JSON body of `POST /trajectories/{id}/translation-run`. Duplicate ids count once. */
export const StartTranslationRunRequest = z.discriminatedUnion("scope", [
  z.strictObject({
    scope: z.literal("missing"),
    /** A book's Kindle id, as the words route's `book` query parameter. */
    book: z.string().min(1).optional(),
  }),
  z.strictObject({
    scope: z.literal("all"),
    book: z.string().min(1).optional(),
  }),
  z.strictObject({
    scope: z.literal("selected"),
    /** Word Kindle ids; an empty list gets 400 `noWords`. */
    wordIds: z
      .array(z.string().min(1))
      .max(TRANSLATION_RUN_MAX_SELECTED, { error: TRANSLATION_RUN_MESSAGES.tooManySelected }),
  }),
]);
export type StartTranslationRunRequest = z.infer<typeof StartTranslationRunRequest>;

/** A run with its counts. `translated + failed` is the done count; the run is finished when it equals `total`. */
export const TranslationRun = z
  .strictObject({
    id: z.uuid(),
    scope: TranslationRunScope,
    /** The book filter it started with; null for none and for `selected`. */
    book: z.string().min(1).nullable(),
    /** The number of words, fixed when it started. */
    total: z.int().positive(),
    translated: z.int().nonnegative(),
    failed: z.int().nonnegative(),
    /** Epoch milliseconds. */
    startedAt: z.int().nonnegative(),
    /** Epoch milliseconds of its end; null while it is unfinished. */
    endedAt: z.int().nonnegative().nullable(),
  })
  .refine((r) => r.translated + r.failed <= r.total, { error: "A run counts more words than it holds" })
  .refine((r) => r.endedAt === null || r.translated + r.failed === r.total, {
    error: "An ended run has unfinished words",
  });
export type TranslationRun = z.infer<typeof TranslationRun>;

/** The 201 body of `POST` (always a run) and the 200 body of `GET` (null when the trajectory never had a run). */
export const TranslationRunResponse = z.strictObject({
  run: TranslationRun.nullable(),
});
export type TranslationRunResponse = z.infer<typeof TranslationRunResponse>;

/** The body of one queue message: one word of one run. The trajectory comes from the run. */
export const TranslationRunMessage = z.strictObject({
  runId: z.uuid(),
  wordId: z.string().min(1),
});
export type TranslationRunMessage = z.infer<typeof TranslationRunMessage>;
