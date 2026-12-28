import { PGlite } from "@electric-sql/pglite";
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { PracticeSession } from "@vocab/contracts";
import type { PracticeAnswer, PracticeChooser } from "@vocab/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/db/db.ts";
import { createPgliteDb } from "../src/db/pglite.ts";
import { handlePractice, handler } from "../src/handlers/practice.ts";
import type { PracticeHandlerResult } from "../src/handlers/practice.ts";
import { migrate } from "../src/migrate.ts";
import { migrations } from "../src/migrations/index.ts";

const START = "POST /trajectories/{id}/practice-sets/{setId}/sessions";
const READ = "GET /trajectories/{id}/practice-sessions/{sessionId}";
const FOUR = ["en:abhors", "en:gossamer", "en:lantern", "en:thimble"];
const THIMBLE_SENTENCE = "The thimble rang twice against the glass.";

let pglite: PGlite;
let db: Db;
let userId = "";

// `handler` keeps its database for the life of the container, so it looks up the current one on
// each call.
vi.mock("../src/db/data-api.ts", async (original) => ({
  ...(await original<typeof import("../src/db/data-api.ts")>()),
  dataApiConfigFromEnv: () => ({ resourceArn: "r", secretArn: "s", database: "d" }),
  createDataApiDb: (): Db => ({
    query: (sql, params) => db.query(sql, params),
    transaction: (work) => db.transaction(work),
  }),
}));

// Starting a database is the slow part, so the tests share one and each begins with its own data.
beforeAll(async () => {
  pglite = await PGlite.create();
  db = createPgliteDb(pglite);
  await migrate(db, migrations, { reset: false });
});

afterAll(async () => {
  await pglite.close();
});

beforeEach(async () => {
  await db.query("TRUNCATE app.users CASCADE");
  userId = await insertedId("INSERT INTO app.users (sub, email) VALUES ('sub-1', 'sub-1@example.com') RETURNING id");
});

async function insertedId(sql: string, params: Record<string, string> = {}): Promise<string> {
  const rows = await db.query<{ id: string }>(sql, params);
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("The insert returned no id");
  return id;
}

/** The looked-up form of a word id: `en:abhors` is "abhors". */
const formOf = (wordId: string): string => wordId.slice(3);

/** The meanings stored for a word; they name the word, so that no two words have the same. */
const meaningsOf = (wordId: string) => [
  { partOfSpeech: "noun", translations: [`${formOf(wordId)} szó`, "másik szó"], hint: null },
  { partOfSpeech: "verb", translations: ["ige"], hint: "ritka" },
];

/**
 * A trajectory of the caller's with these words, all translated, and one book. A user has one
 * trajectory per language pair, so a second one takes another own language.
 */
async function trajectoryWith(words: readonly string[], ownLanguage: "hu" | "de" = "hu"): Promise<string> {
  const id = await insertedId(
    `INSERT INTO app.trajectories (user_id, name, foreign_language, own_language)
     VALUES (:u::uuid, :name, 'en', :own) RETURNING id`,
    { u: userId, name: `English to ${ownLanguage}`, own: ownLanguage },
  );
  await db.query(
    `INSERT INTO app.trajectory_words (trajectory_id, kindle_id, word)
     SELECT :t::uuid, w, substr(w, 4) FROM jsonb_array_elements_text(:ids::jsonb) AS w`,
    { t: id, ids: JSON.stringify(words) },
  );
  await db.query(
    `INSERT INTO app.word_translations
       (trajectory_id, word_kindle_id, lemma, meanings, sentences, model_id, input_tokens, output_tokens)
     SELECT :t::uuid, r.id, 'lemma of ' || r.id, r.meanings, '[]'::jsonb, 'arn:model', 1200, 300
     FROM jsonb_to_recordset(:rows::jsonb) AS r(id text, meanings jsonb)`,
    { t: id, rows: JSON.stringify(words.map((w) => ({ id: w, meanings: meaningsOf(w) }))) },
  );
  await db.query("INSERT INTO app.trajectory_books (trajectory_id, kindle_id, title) VALUES (:t::uuid, 'b1', 'Book')", {
    t: id,
  });
  return id;
}

interface Lookup {
  id: string;
  word: string;
  usage: string | null;
  at: number | null;
}

async function insertLookups(trajectoryId: string, lookups: readonly Lookup[]): Promise<void> {
  await db.query(
    `INSERT INTO app.trajectory_lookups (trajectory_id, kindle_id, word_kindle_id, book_kindle_id, usage, looked_up_at)
     SELECT :t::uuid, r.id, r.word, 'b1', r.usage, r.at
     FROM jsonb_to_recordset(:rows::jsonb) AS r(id text, word text, usage text, at bigint)`,
    { t: trajectoryId, rows: JSON.stringify(lookups) },
  );
}

/** Inserts a set of these words directly, and returns its id. */
async function insertSet(trajectoryId: string, words: readonly string[] = FOUR): Promise<string> {
  const id = await insertedId(
    "INSERT INTO app.practice_sets (trajectory_id, name) VALUES (:t::uuid, 'Evening') RETURNING id",
    { t: trajectoryId },
  );
  await db.query(
    `INSERT INTO app.practice_set_words (set_id, trajectory_id, word_kindle_id)
     SELECT :s::uuid, :t::uuid, w FROM jsonb_array_elements_text(:ids::jsonb) AS w`,
    { s: id, t: trajectoryId, ids: JSON.stringify(words) },
  );
  return id;
}

/** Stores these answers of a session directly. */
async function insertAnswers(sessionId: string, answers: readonly PracticeAnswer[]): Promise<void> {
  await db.query(
    `INSERT INTO app.practice_answers (session_id, word_kindle_id, hint_used, result, answer_ms, answered_at)
     SELECT :s::uuid, r."wordId", r."hintUsed", r.result, r."answerMs", to_timestamp(r."answeredAt" / 1000.0)
     FROM jsonb_to_recordset(:rows::jsonb)
       AS r("wordId" text, "hintUsed" boolean, result text, "answerMs" bigint, "answeredAt" bigint)`,
    { s: sessionId, rows: JSON.stringify(answers) },
  );
}

/** Ends a session directly at this time. */
async function endAt(sessionId: string, iso: string): Promise<void> {
  await db.query(
    `UPDATE app.practice_sessions SET started_at = :at::timestamptz - interval '1 hour', ended_at = :at::timestamptz
     WHERE id = :s::uuid`,
    { s: sessionId, at: iso },
  );
}

/** A chooser that gives every new session this order, and keeps the ids it was asked to order. */
function fixedOrder(order: readonly string[]): { chooser: PracticeChooser; asked: string[][] } {
  const asked: string[][] = [];
  const chooser: PracticeChooser = {
    chooseSetWords: (wordIds, count) => wordIds.slice(0, count),
    orderSessionWords(wordIds) {
      asked.push([...wordIds]);
      return [...order];
    },
  };
  return { chooser, asked };
}

function start(trajectoryId: string, setId: string, chooser?: PracticeChooser): Promise<PracticeHandlerResult> {
  const request = { routeKey: START, id: trajectoryId, setId };
  return chooser === undefined
    ? handlePractice(db, { sub: "sub-1" }, request)
    : handlePractice(db, { sub: "sub-1" }, request, chooser);
}

/** The session of an answer with this status; the contract is strict. */
function sessionOf(res: PracticeHandlerResult, statusCode: 200 | 201): PracticeSession {
  expect(res.statusCode).toBe(statusCode);
  return PracticeSession.parse(JSON.parse(res.body));
}

async function read(trajectoryId: string, sessionId: string): Promise<PracticeSession> {
  return sessionOf(await handlePractice(db, { sub: "sub-1" }, { routeKey: READ, id: trajectoryId, sessionId }), 200);
}

const orderOf = (session: PracticeSession): string[] => session.words.map((w) => w.wordId);

/** Each word's sentence, by word id. */
const sentencesOf = (session: PracticeSession): Record<string, string | null> =>
  Object.fromEntries(session.words.map((w) => [w.wordId, w.sentence]));

async function storedSessionIds(setId: string): Promise<string[]> {
  const rows = await db.query<{ id: string }>("SELECT id FROM app.practice_sessions WHERE set_id = :s::uuid", {
    s: setId,
  });
  return rows.map((row) => row.id).sort();
}

/** The word ids stored for a session, by position. */
async function storedOrder(sessionId: string): Promise<string[]> {
  const rows = await db.query<{ id: string }>(
    "SELECT word_kindle_id AS id FROM app.practice_session_words WHERE session_id = :s::uuid ORDER BY position",
    { s: sessionId },
  );
  return rows.map((row) => row.id);
}

function lambdaEvent(routeKey: string, pathParameters: Record<string, string>): APIGatewayProxyEventV2WithJWTAuthorizer {
  return {
    routeKey,
    rawPath: "/",
    rawQueryString: "",
    headers: {},
    pathParameters,
    requestContext: { authorizer: { jwt: { claims: { sub: "sub-1" } } } },
    isBase64Encoded: false,
  } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
}

// The red gate counts a failing test only under a scenario's title, so the further cases of a
// scenario (the Lambda event, another set, a tie) are steps of its one test.
describe("starting and reading a practice session", () => {
  it("Scenario: Started session holds every word once", async () => {
    // The fifth word is translated but not in the set.
    const id = await trajectoryWith([...FOUR, "en:quill"]);
    const setId = await insertSet(id);
    const before = Date.now();

    // Without a chooser, the order is the random one.
    const session = sessionOf(await start(id, setId), 201);

    expect(session.setId).toBe(setId);
    expect(orderOf(session).sort()).toEqual(FOUR);
    // Epoch milliseconds of now, with a second to spare for rounding.
    expect(session.startedAt).toBeGreaterThanOrEqual(before - 1000);
    expect(session.startedAt).toBeLessThanOrEqual(Date.now() + 1000);
    expect(session.endedAt).toBeNull();
    expect(session.result).toEqual({ words: 4, answered: 0, right: 0, wrong: 0, dontKnow: 0, hints: 0 });
    for (const word of session.words) {
      expect(word).toEqual({
        wordId: word.wordId,
        word: formOf(word.wordId),
        translation: { lemma: `lemma of ${word.wordId}`, meanings: meaningsOf(word.wordId) },
        sentence: null,
        answer: null,
      });
    }
    expect(await storedSessionIds(setId)).toEqual([session.id]);
    expect(await storedOrder(session.id)).toEqual(orderOf(session));

    // The Lambda handler passes on the caller, the trajectory and the set or the session.
    const other = await insertSet(id, ["en:quill"]);
    const viaLambda = sessionOf(await handler(lambdaEvent(START, { id, setId: other })), 201);
    expect(viaLambda.setId).toBe(other);
    expect(orderOf(viaLambda)).toEqual(["en:quill"]);
    expect(sessionOf(await handler(lambdaEvent(READ, { id, sessionId: session.id })), 200)).toEqual(session);
  });

  it("Scenario: Session follows the random order it was given", async () => {
    const id = await trajectoryWith(["en:thimble", "en:abhors", "en:lantern", "en:gossamer"]);
    const setId = await insertSet(id, ["en:thimble", "en:abhors", "en:lantern", "en:gossamer"]);
    const order = ["en:lantern", "en:abhors", "en:thimble", "en:gossamer"];
    const { chooser, asked } = fixedOrder(order);

    const session = sessionOf(await start(id, setId, chooser), 201);

    // The chooser is given the set's words by id, so that a fixed one always gives the same order.
    expect(asked).toEqual([FOUR]);
    expect(orderOf(session)).toEqual(order);
    expect(await read(id, session.id)).toEqual(session);
    expect(await read(id, session.id)).toEqual(session);
  });

  it("Scenario: New session has its own order", async () => {
    const id = await trajectoryWith(FOUR);
    const setId = await insertSet(id);
    const firstOrder = ["en:gossamer", "en:thimble", "en:abhors", "en:lantern"];
    const secondOrder = ["en:thimble", "en:lantern", "en:gossamer", "en:abhors"];
    const first = sessionOf(await start(id, setId, fixedOrder(firstOrder).chooser), 201);
    const answer: PracticeAnswer = {
      wordId: "en:gossamer",
      hintUsed: false,
      result: "wrong",
      answerMs: 900,
      answeredAt: Date.parse("2026-12-01T09:30:00Z"),
    };
    await insertAnswers(first.id, [answer]);
    await endAt(first.id, "2026-12-01T10:00:00Z");

    const second = sessionOf(await start(id, setId, fixedOrder(secondOrder).chooser), 201);

    expect(second.id).not.toBe(first.id);
    expect(orderOf(second)).toEqual(secondOrder);
    expect(second.endedAt).toBeNull();
    // An answer belongs to its session, so the new one starts without any.
    expect(second.words.map((w) => w.answer)).toEqual([null, null, null, null]);
    expect(second.result.answered).toBe(0);
    expect(await read(id, second.id)).toEqual(second);

    expect(await storedOrder(first.id)).toEqual(firstOrder);
    const firstAgain = await read(id, first.id);
    expect(orderOf(firstAgain)).toEqual(firstOrder);
    expect(firstAgain.words.map((w) => w.answer)).toEqual([answer, null, null, null]);
    expect(firstAgain.startedAt).toBe(Date.parse("2026-12-01T09:00:00Z"));
    expect(firstAgain.endedAt).toBe(Date.parse("2026-12-01T10:00:00Z"));
  });

  it("Scenario: Starting again returns the unfinished session", async () => {
    const id = await trajectoryWith(FOUR);
    const setId = await insertSet(id);
    const otherSetId = await insertSet(id);
    const order = ["en:lantern", "en:thimble", "en:abhors", "en:gossamer"];
    const first = sessionOf(await start(id, setId, fixedOrder(order).chooser), 201);
    const lantern: PracticeAnswer = {
      wordId: "en:lantern",
      hintUsed: true,
      result: "right",
      answerMs: 5250,
      answeredAt: Date.parse("2026-12-01T10:00:00.250Z"),
    };
    const thimble: PracticeAnswer = {
      wordId: "en:thimble",
      hintUsed: false,
      result: "dont-know",
      // More than 24 days, which is beyond a 32-bit integer.
      answerMs: 3_000_000_000,
      answeredAt: Date.parse("2026-12-01T10:01:00Z"),
    };
    await insertAnswers(first.id, [lantern, thimble]);

    const again = sessionOf(await start(id, setId, fixedOrder([...order].reverse()).chooser), 200);

    expect(again).toEqual({
      ...first,
      words: first.words.map((w, i) => ({ ...w, answer: [lantern, thimble][i] ?? null })),
      result: { words: 4, answered: 2, right: 1, wrong: 0, dontKnow: 1, hints: 1 },
    });
    expect(await read(id, first.id)).toEqual(again);
    expect(await storedSessionIds(setId)).toEqual([first.id]);

    // The unfinished session of one set does not stand in for another set's.
    const other = sessionOf(await start(id, otherSetId), 201);
    expect(other.id).not.toBe(first.id);
    expect(other.setId).toBe(otherSetId);
  });

  it("Scenario: Simultaneous starts give one session", async () => {
    const id = await trajectoryWith(FOUR);
    const setId = await insertSet(id);

    const both = await Promise.all([start(id, setId), start(id, setId)]);

    // One start stores the session, and the other finds it.
    expect(both.map((res) => res.statusCode).sort()).toEqual([200, 201]);
    const [first, second] = both.map((res) => PracticeSession.parse(JSON.parse(res.body)));
    expect(second).toEqual(first);
    expect(await storedSessionIds(setId)).toEqual([first?.id]);
    expect((await storedOrder(first?.id ?? "")).sort()).toEqual(FOUR);
  });

  it("Scenario: Session gives the newest sentence that is not blank", async () => {
    const id = await trajectoryWith(FOUR);
    await insertLookups(id, [
      // No time is known for this one, so it is not the newest.
      { id: "t0", word: "en:thimble", usage: "A thimble of no known time.", at: null },
      { id: "t1", word: "en:thimble", usage: "An older thimble.", at: 1000 },
      { id: "t2", word: "en:thimble", usage: THIMBLE_SENTENCE, at: 2000 },
      { id: "t3", word: "en:thimble", usage: null, at: 3000 },
      { id: "t4", word: "en:thimble", usage: "   ", at: 4000 },
      // Tabs and line breaks are blank too.
      { id: "l1", word: "en:lantern", usage: "The lantern swung.", at: 1000 },
      { id: "l2", word: "en:lantern", usage: "\t\n ", at: 2000 },
      // Of two lookups at the same time, the higher id counts as the newer. The sentence is as stored.
      { id: "a2", word: "en:abhors", usage: " She abhors the cold. ", at: 1000 },
      { id: "a1", word: "en:abhors", usage: "He abhors noise.", at: 1000 },
      { id: "g1", word: "en:gossamer", usage: "Gossamer of no known time.", at: null },
    ]);
    // The same word in another trajectory has its own lookups.
    const other = await trajectoryWith(["en:thimble"], "de");
    await insertLookups(other, [{ id: "o1", word: "en:thimble", usage: "Of another trajectory.", at: 9000 }]);

    const session = sessionOf(await start(id, await insertSet(id)), 201);

    expect(sentencesOf(session)).toEqual({
      "en:thimble": THIMBLE_SENTENCE,
      "en:lantern": "The lantern swung.",
      "en:abhors": " She abhors the cold. ",
      "en:gossamer": "Gossamer of no known time.",
    });
    expect(session.words).toHaveLength(4);
    expect(await read(id, session.id)).toEqual(session);
  });

  it("Scenario: Word without a sentence has none in the session", async () => {
    const id = await trajectoryWith(FOUR);
    await insertLookups(id, [
      { id: "g1", word: "en:gossamer", usage: null, at: 5000 },
      { id: "l1", word: "en:lantern", usage: "  ", at: 5000 },
      { id: "t1", word: "en:thimble", usage: THIMBLE_SENTENCE, at: 1000 },
    ]);
    const started = sessionOf(await start(id, await insertSet(id)), 201);

    const session = await read(id, started.id);

    // "lantern" has only a blank sentence, and "abhors" has no lookup.
    expect(sentencesOf(session)).toEqual({
      "en:gossamer": null,
      "en:lantern": null,
      "en:abhors": null,
      "en:thimble": THIMBLE_SENTENCE,
    });
  });
});
