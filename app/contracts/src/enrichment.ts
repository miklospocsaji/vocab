import { z } from "zod";

// Translating one trajectory word (change add-translate-a-word-with-its-meanings): the stored
// translation as the API answers it, and the fixed limits and messages of the translation routes
// `GET` and `POST /trajectories/{id}/words/{wordId}/translation`.
// This file is written by the design of that change; the build uses it as it is and does not
// edit it. A needed change to these shapes goes back to the design.

/** A translation holds 1 to this many meanings. */
export const TRANSLATION_MAX_MEANINGS = 5;

/** At most this many of a word's newest sentences go to the model. */
export const TRANSLATION_MAX_SENTENCES = 10;

/** The model call is abandoned after this many milliseconds (the HTTP API's limit is 30 s). */
export const TRANSLATION_TIMEOUT_MS = 20_000;

/** The fixed messages of the translation routes, sent in an `ApiErrorResponse`. */
export const TRANSLATION_MESSAGES = {
  /** 404: the trajectory is another user's or does not exist. */
  trajectoryNotFound: "Trajectory not found",
  /** 404: the trajectory holds no word with this Kindle id. */
  wordNotFound: "Word not found",
  /** 502: the model refused the call, stopped other than `end_turn`, or gave an answer that fails a check. */
  failed: "The translation failed",
  /** 504: the model did not answer within `TRANSLATION_TIMEOUT_MS`. */
  timedOut: "The translation timed out",
  /** 409: a simultaneous request is storing this word's translation (allowed by the spec; the design answers the stored one instead). */
  inProgress: "This word is being translated",
} as const;

const text = z.string().trim().min(1);

/** One meaning of the word; its number is its position in `meanings`, from 1. */
export const TranslationMeaning = z.strictObject({
  /** The part of speech, such as "noun" or "verb", as the model named it. */
  partOfSpeech: text,
  /** One or more equivalents in the trajectory's own language, the most usual first. */
  translations: z.array(text).min(1),
  /** A short note in the trajectory's own language telling this meaning from the others; null when the model gave none. */
  hint: text.nullable(),
});
export type TranslationMeaning = z.infer<typeof TranslationMeaning>;

/** The meaning one sent sentence uses. Lookups that were not sent have no entry. */
export const SentenceMeaning = z.strictObject({
  /** The lookup's Kindle id, as in `WordLookup.id`. */
  lookupId: z.string().min(1),
  /** The number of the meaning used, from 1, at most `meanings.length`. */
  meaning: z.int().min(1).max(TRANSLATION_MAX_MEANINGS),
  /** The word's translation in this sentence, in dictionary form; never the whole sentence. */
  translation: text,
});
export type SentenceMeaning = z.infer<typeof SentenceMeaning>;

/** A stored translation of one trajectory word. */
export const WordTranslation = z
  .strictObject({
    /** The word's Kindle id, such as `en:abhors`. */
    wordId: z.string().min(1),
    /** The word's dictionary form. */
    lemma: text,
    /** From the most to the least common, as the model ordered them. */
    meanings: z.array(TranslationMeaning).min(1).max(TRANSLATION_MAX_MEANINGS),
    /** One entry per sentence sent to the model, newest lookup first. */
    sentences: z.array(SentenceMeaning).max(TRANSLATION_MAX_SENTENCES),
    /** Epoch milliseconds of when the translation was stored. */
    createdAt: z.int().nonnegative(),
  })
  .refine((t) => t.sentences.every((s) => s.meaning <= t.meanings.length), {
    error: "A sentence names a meaning that is not in the list",
  });
export type WordTranslation = z.infer<typeof WordTranslation>;

/**
 * The 200 body of both translation routes. `GET` answers `null` when the word has no
 * translation; `POST` always answers one (the new or the stored translation).
 */
export const WordTranslationResponse = z.strictObject({
  translation: WordTranslation.nullable(),
});
export type WordTranslationResponse = z.infer<typeof WordTranslationResponse>;

/**
 * The optional JSON body of `POST /trajectories/{id}/words/{wordId}/translation`
 * (change add-translate-many-words-at-once-and). An empty body, `{}` or `again: false`
 * behaves as before: the stored translation is answered with no model call. `again: true`
 * translates the word anew and replaces the stored translation once the new one is checked.
 */
export const TranslateWordRequest = z.strictObject({
  again: z.boolean().optional(),
});
export type TranslateWordRequest = z.infer<typeof TranslateWordRequest>;
