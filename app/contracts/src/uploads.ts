import { z } from "zod";
import type { VocabBook, VocabImport, VocabLookup, VocabWord } from "./vocab-import.ts";

// Uploading a Kindle `vocab.db` into a trajectory (change add-upload-a-kindle-vocab-db-into-a).

/** The largest file the upload takes: 4 MB (4 × 1024 × 1024 bytes). One byte more is 413. */
export const UPLOAD_MAX_BYTES = 4 * 1024 * 1024;

/**
 * The fixed messages of a refused upload, as the API sends them in an `ApiErrorResponse` and
 * the web app shows them. None holds a server path.
 */
export const UPLOAD_MESSAGES = {
  /** 400: the body is empty, not a SQLite database, or lacks a table. */
  notVocabDb: "This file is not a Kindle vocab.db",
  /** 400: the file has no rows in `LOOKUPS`. */
  noLookups: "This vocab.db has no lookups",
  /** 400: any other import error. */
  damaged: "This vocab.db is damaged and cannot be read",
  /** 413: the body is over `UPLOAD_MAX_BYTES`; the web app refuses such a file before sending. */
  tooLarge: "The file is larger than 4 MB",
  /** 404: the trajectory is another user's or does not exist. */
  trajectoryNotFound: "Trajectory not found",
  /** Web app only: the request failed with no response, or the response held no usable message. */
  failed: "The upload failed. Please try again.",
} as const;

/**
 * The 200 body of `POST /trajectories/{id}/uploads`. The `…Added` counts are rows the database
 * inserted in this upload (rows the trajectory already held are not counted); `lookupsSkipped`
 * counts the file's lookups whose book's language is not the trajectory's foreign language,
 * including books with no language.
 */
export const UploadResponse = z.strictObject({
  booksAdded: z.number().int().nonnegative(),
  wordsAdded: z.number().int().nonnegative(),
  lookupsAdded: z.number().int().nonnegative(),
  lookupsSkipped: z.number().int().nonnegative(),
});
export type UploadResponse = z.infer<typeof UploadResponse>;

/** The part of a parsed file a trajectory stores, and how many lookups were left out. */
export interface VocabSelection {
  /** Books referenced by a kept lookup, sorted by id. */
  readonly books: VocabBook[];
  /** Words referenced by a kept lookup, sorted by id. */
  readonly words: VocabWord[];
  /** Lookups whose book's language matches, sorted by id. */
  readonly lookups: VocabLookup[];
  /** Lookups left out because their book's language differs or is missing. */
  readonly lookupsSkipped: number;
}

/**
 * Keeps the lookups whose book's language is `foreignLanguage`, comparing only the part of the
 * book's language before the first `-` or `_`, ignoring case (`en-US`, `EN-gb` and `en` are
 * all `en`). A book with a null or empty language matches nothing. Returns the kept lookups
 * with only the books and words they reference. Pure; `parsed` is not modified.
 */
export type SelectVocabForLanguage = (parsed: VocabImport, foreignLanguage: string) => VocabSelection;
