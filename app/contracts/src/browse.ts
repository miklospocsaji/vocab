import { z } from "zod";
import { Trajectory } from "./trajectories.ts";

// Browsing a trajectory's words (change add-browse-a-trajectory-s-words): the trajectory with
// its totals, one page of its words, and one word's lookups. Text the Kindle may store as NULL
// (titles, words, stems, sentences) is `null` here too; times are epoch milliseconds as stored,
// formatted by the web app in the browser's time zone.
// This file is written by the design of that change; the build uses it as it is and does not
// edit it. A needed change to these shapes goes back to the design. The one exception: a field
// marked "Interim form" gets the final form it names from the task that finishes it.

/** Words per page of `GET /trajectories/{id}/words`. */
export const WORDS_PAGE_SIZE = 25;

/**
 * The sorts of `GET /trajectories/{id}/words`, as the `sort` query parameter and the web app's
 * address carry them:
 * - `last`: last lookup, newest first (the default)
 * - `lookups`: number of lookups, most first, then last lookup, newest first
 * - `az`: word A to Z, ignoring case
 * Remaining ties are broken by Kindle word id, ascending. A missing last lookup time sorts last.
 */
export const WORD_SORTS = ["last", "lookups", "az"] as const;
export const WordSort = z.enum(WORD_SORTS, { error: "Unknown sort" });
export type WordSort = z.infer<typeof WordSort>;

/** The sort used when none is given. */
export const DEFAULT_WORD_SORT: WordSort = "last";

/** The fixed messages of the browse routes, sent in an `ApiErrorResponse`. */
export const BROWSE_MESSAGES = {
  /** 404: the trajectory is another user's or does not exist. */
  trajectoryNotFound: "Trajectory not found",
  /** 404: the trajectory holds no word with this Kindle id. */
  wordNotFound: "Word not found",
  /** 400: `sort` is not one of `WORD_SORTS`. */
  invalidSort: "Unknown sort",
  /** 400: `page` is not a whole number of at least 1. */
  invalidPage: "The page must be a whole number of at least 1",
  /** 400: `page` is past the last page; page 1 is always valid. */
  pagePastEnd: "The page is past the last page",
} as const;

/**
 * The query of `GET /trajectories/{id}/words`, read from the query string (all values are
 * strings there). `page` defaults to 1, `sort` to `last`; `book` is a book's Kindle id and,
 * when present, filters to that book. Checking that `page` is not past the last page needs the
 * total, so the handler does it after counting.
 */
export const WordsQuery = z.strictObject(
  {
    book: z.string().min(1).optional(),
    sort: WordSort.default(DEFAULT_WORD_SORT),
    page: z
      .string()
      .regex(/^[1-9][0-9]{0,8}$/, { error: BROWSE_MESSAGES.invalidPage })
      .transform(Number)
      .default(1),
  },
  { error: "Unexpected query parameter" },
);
export type WordsQuery = z.infer<typeof WordsQuery>;

/** The query of `GET /trajectories/{id}/words/{wordId}/lookups`: an optional book filter. */
export const WordLookupsQuery = z.strictObject(
  { book: z.string().min(1).optional() },
  { error: "Unexpected query parameter" },
);
export type WordLookupsQuery = z.infer<typeof WordLookupsQuery>;

/** A stored book of a trajectory, with the number of distinct words looked up in it. */
export const TrajectoryBookSummary = z.strictObject({
  /** The book's Kindle id (`BOOK_INFO.id`). */
  id: z.string().min(1),
  title: z.string().nullable(),
  wordCount: z.number().int().nonnegative(),
});
export type TrajectoryBookSummary = z.infer<typeof TrajectoryBookSummary>;

/** The 200 body of `GET /trajectories/{id}`. `books` is ordered by title, then by id. */
export const TrajectoryDetailResponse = z.strictObject({
  trajectory: Trajectory,
  bookCount: z.number().int().nonnegative(),
  wordCount: z.number().int().nonnegative(),
  lookupCount: z.number().int().nonnegative(),
  books: z.array(TrajectoryBookSummary),
});
export type TrajectoryDetailResponse = z.infer<typeof TrajectoryDetailResponse>;

/**
 * One word of a page. With a book filter, every count and the last lookup cover that book only
 * and `otherBookCount` is 0.
 */
export const WordEntry = z.strictObject({
  /** The word's Kindle id, such as `en:abhors`. */
  id: z.string().min(1),
  word: z.string().nullable(),
  stem: z.string().nullable(),
  lookupCount: z.number().int().positive(),
  /** Epoch milliseconds of the newest lookup; null when no lookup has a time. */
  lastLookedUpAt: z.number().int().nullable(),
  /** Title of the newest lookup's book. */
  lastBookTitle: z.string().nullable(),
  /** Number of other books the word was looked up in. */
  otherBookCount: z.number().int().nonnegative(),
  /**
   * Whether the word has a stored translation (change add-translate-many-words-at-once-and).
   * Interim form I1 of that change's design; the final form is `z.boolean()`.
   */
  translated: z.boolean().optional(),
});
export type WordEntry = z.infer<typeof WordEntry>;

/** The 200 body of `GET /trajectories/{id}/words`: at most `WORDS_PAGE_SIZE` words. */
export const WordPageResponse = z.strictObject({
  words: z.array(WordEntry).max(WORDS_PAGE_SIZE),
  /** The number of words matching the book filter, across all pages. */
  total: z.number().int().nonnegative(),
  /**
   * How many of the `total` matching words have a stored translation, across all pages
   * (change add-translate-many-words-at-once-and).
   * Interim form I2 of that change's design; the final form is `z.number().int().nonnegative()`.
   */
  translatedCount: z.number().int().nonnegative().optional(),
  page: z.number().int().positive(),
});
export type WordPageResponse = z.infer<typeof WordPageResponse>;

/** One stored lookup of a word. */
export const WordLookup = z.strictObject({
  /** The lookup's Kindle id. */
  id: z.string().min(1),
  /** The usage sentence exactly as stored; null when none was stored. */
  sentence: z.string().nullable(),
  bookTitle: z.string().nullable(),
  /** Epoch milliseconds; null when the Kindle stored no time. */
  lookedUpAt: z.number().int().nullable(),
});
export type WordLookup = z.infer<typeof WordLookup>;

/** The 200 body of `GET /trajectories/{id}/words/{wordId}/lookups`: newest first. */
export const WordLookupsResponse = z.strictObject({
  lookups: z.array(WordLookup),
});
export type WordLookupsResponse = z.infer<typeof WordLookupsResponse>;
