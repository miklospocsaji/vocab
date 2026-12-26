import { z } from "zod";
import { WordTranslation } from "./enrichment.ts";

// Practising a trajectory's words (change add-practise-a-trajectory-s-words): the bodies of the
// routes under `/trajectories/{id}/practice-sets` and `/trajectories/{id}/practice-sessions`, their
// limits and messages, and the replaceable choice of words.
// This file is written by the design of that change; the build uses it as it is and does not
// edit it. A needed change to these shapes goes back to the design.

/** A set holds 1 to this many words. */
export const PRACTICE_SET_MAX_WORDS = 100;

/** The longest set name, counted after trimming. */
export const PRACTICE_SET_NAME_MAX = 60;

/** The fixed messages of the practice routes, sent in an `ApiErrorResponse`. */
export const PRACTICE_MESSAGES = {
  /** 404 of the set routes: the trajectory is another user's or does not exist. */
  trajectoryNotFound: "Trajectory not found",
  /** 404: the set is unknown, deleted or of another trajectory. */
  setNotFound: "Practice set not found",
  /** 404 of every session route, whichever of the trajectory, the set and the session is not found. */
  sessionNotFound: "Practice session not found",
  /** 400: `wordCount` is missing or not a whole number of at least 1. */
  invalidWordCount: "The number of words must be a whole number of at least 1",
  /** 400: `wordCount` is over `PRACTICE_SET_MAX_WORDS`. */
  tooManyWords: "A practice set has at most 100 words",
  /** 400: `wordCount` is over the trajectory's number of translated words. */
  notEnoughWords: "The trajectory does not have that many translated words",
  /** 400: the body is not JSON or does not match `AnswerPracticeWordRequest`. */
  invalidAnswer: "Invalid answer",
  /** 400: the session does not hold the word. */
  wordNotInSession: "The word is not in this practice session",
  /** 409: a first answer in a session that has ended. */
  sessionEnded: "This practice session has ended",
} as const;

/** A set's name in a request: trimmed, then 1 to 60 characters. Two sets may have the same name. */
export const PracticeSetName = z
  .string({ error: "The name must be text" })
  .trim()
  .min(1, { error: "The name must not be empty" })
  .max(PRACTICE_SET_NAME_MAX, { error: `The name must be at most ${String(PRACTICE_SET_NAME_MAX)} characters` });
export type PracticeSetName = z.infer<typeof PracticeSetName>;

/**
 * The JSON body of `POST /trajectories/{id}/practice-sets`. Without `name`, the API names the set
 * "<n> random words" ("1 random word"). The 201 body is a `PracticeSet`.
 */
export const CreatePracticeSetRequest = z.strictObject(
  {
    wordCount: z
      .number({ error: PRACTICE_MESSAGES.invalidWordCount })
      .int({ error: PRACTICE_MESSAGES.invalidWordCount })
      .min(1, { error: PRACTICE_MESSAGES.invalidWordCount })
      .max(PRACTICE_SET_MAX_WORDS, { error: PRACTICE_MESSAGES.tooManyWords }),
    name: PracticeSetName.optional(),
  },
  { error: "Unexpected field in the request" },
);
export type CreatePracticeSetRequest = z.infer<typeof CreatePracticeSetRequest>;

/** A set as the API lists it. */
export const PracticeSet = z.strictObject({
  id: z.uuid(),
  name: z.string().min(1).max(PRACTICE_SET_NAME_MAX),
  wordCount: z.int().min(1).max(PRACTICE_SET_MAX_WORDS),
  /** Epoch milliseconds. */
  createdAt: z.int().nonnegative(),
  /** The set's unfinished session, which "Continue" opens; null when it has none. */
  unfinishedSessionId: z.uuid().nullable(),
});
export type PracticeSet = z.infer<typeof PracticeSet>;

/** The 200 body of `GET /trajectories/{id}/practice-sets`. */
export const PracticeSetListResponse = z.strictObject({
  /** Newest first, without deleted sets. */
  sets: z.array(PracticeSet),
  /** The trajectory's words with a translation, in all books: how many there are to choose from. */
  translatedWordCount: z.int().nonnegative(),
});
export type PracticeSetListResponse = z.infer<typeof PracticeSetListResponse>;

export const PRACTICE_ANSWER_RESULTS = ["right", "wrong", "dont-know"] as const;
export const PracticeAnswerResult = z.enum(PRACTICE_ANSWER_RESULTS);
export type PracticeAnswerResult = z.infer<typeof PracticeAnswerResult>;

/** The JSON body of `POST /trajectories/{id}/practice-sessions/{sessionId}/answers`. */
export const AnswerPracticeWordRequest = z.strictObject({
  /** The word's Kindle id, as in `PracticeSessionWord.wordId`. */
  wordId: z.string().min(1),
  hintUsed: z.boolean(),
  result: PracticeAnswerResult,
  /** Milliseconds from showing the word to pressing "Got it" or "Don't know", measured in the browser. */
  answerMs: z.int().nonnegative(),
});
export type AnswerPracticeWordRequest = z.infer<typeof AnswerPracticeWordRequest>;

/** A stored answer: always the first one given for the word in its session. */
export const PracticeAnswer = z.strictObject({
  wordId: z.string().min(1),
  hintUsed: z.boolean(),
  result: PracticeAnswerResult,
  answerMs: z.int().nonnegative(),
  /** Epoch milliseconds of when the API stored it. */
  answeredAt: z.int().nonnegative(),
});
export type PracticeAnswer = z.infer<typeof PracticeAnswer>;

/** A session's counts, so far or final. */
export const PracticeResult = z
  .strictObject({
    words: z.int().min(1).max(PRACTICE_SET_MAX_WORDS),
    answered: z.int().nonnegative(),
    right: z.int().nonnegative(),
    wrong: z.int().nonnegative(),
    dontKnow: z.int().nonnegative(),
    /** Answered words with the hint used. */
    hints: z.int().nonnegative(),
  })
  .refine((r) => r.right + r.wrong + r.dontKnow === r.answered, { error: "The results do not add up to the answered words" })
  .refine((r) => r.answered <= r.words, { error: "A session has more answers than words" })
  .refine((r) => r.hints <= r.answered, { error: "A session has more hints than answers" });
export type PracticeResult = z.infer<typeof PracticeResult>;

/** The 200 body of `POST /trajectories/{id}/practice-sessions/{sessionId}/end`. */
export const PracticeSessionState = z.strictObject({
  /** Epoch milliseconds of the session's end; null while it is unfinished. */
  endedAt: z.int().nonnegative().nullable(),
  result: PracticeResult,
});
export type PracticeSessionState = z.infer<typeof PracticeSessionState>;

/** The 200 body of the answers route: the stored answer, and the session's state after it. */
export const AnswerPracticeWordResponse = z.strictObject({
  answer: PracticeAnswer,
  session: PracticeSessionState,
});
export type AnswerPracticeWordResponse = z.infer<typeof AnswerPracticeWordResponse>;

/** The part of a stored translation that shows a word's meaning. */
export const PracticeTranslation = z.strictObject({
  lemma: WordTranslation.shape.lemma,
  meanings: WordTranslation.shape.meanings,
});
export type PracticeTranslation = z.infer<typeof PracticeTranslation>;

export const PracticeSessionWord = z.strictObject({
  /** The word's Kindle id, such as `en:abhors`. */
  wordId: z.string().min(1),
  /** The word as it was looked up; null when the Kindle stored none, as in `WordEntry.word`. */
  word: z.string().nullable(),
  /** The word's stored translation at the time of reading. */
  translation: PracticeTranslation,
  /** The sentence of the newest lookup whose sentence is not blank, as stored; null when there is none. */
  sentence: z.string().min(1).nullable(),
  /** Null while the word is not answered. */
  answer: PracticeAnswer.nullable(),
});
export type PracticeSessionWord = z.infer<typeof PracticeSessionWord>;

/**
 * A session with its words: the body of `GET /trajectories/{id}/practice-sessions/{sessionId}`
 * (200) and of `POST /trajectories/{id}/practice-sets/{setId}/sessions` (201 for a new session,
 * 200 for the set's unfinished one).
 */
export const PracticeSession = z.strictObject({
  id: z.uuid(),
  setId: z.uuid(),
  /** Epoch milliseconds. */
  startedAt: z.int().nonnegative(),
  /** Epoch milliseconds of its end; null while it is unfinished. */
  endedAt: z.int().nonnegative().nullable(),
  /** Every word of the set once, in the session's order, which was fixed at its start. */
  words: z.array(PracticeSessionWord).min(1).max(PRACTICE_SET_MAX_WORDS),
  result: PracticeResult,
});
export type PracticeSession = z.infer<typeof PracticeSession>;

/**
 * Every choice of words in practice. The domain package's `randomPracticeChooser` is the one in
 * use; tests pass a fixed one, and a scheduler such as FSRS can replace it.
 */
export type PracticeChooser = {
  /** Chooses `count` different ids of `wordIds`; `count` is at most `wordIds.length`. */
  readonly chooseSetWords: (wordIds: readonly string[], count: number) => string[];
  /** Returns every id of `wordIds` once, in the order a new session shows them. */
  readonly orderSessionWords: (wordIds: readonly string[]) => string[];
};
