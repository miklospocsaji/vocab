import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { PGlite } from "@electric-sql/pglite";
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import {
  AnswerPracticeWordResponse,
  PRACTICE_MESSAGES,
  PracticeSession,
  PracticeSet,
  PracticeSetListResponse,
} from "@vocab/contracts";
import type { AnswerPracticeWordRequest, PracticeAnswer } from "@vocab/contracts";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/db/db.ts";
import { createPgliteDb } from "../src/db/pglite.ts";
import { handlePractice, handler } from "../src/handlers/practice.ts";
import type { PracticeHandlerResult } from "../src/handlers/practice.ts";
import { migrate } from "../src/migrate.ts";
import { migrations } from "../src/migrations/index.ts";
import { createBedrockClient } from "../src/translation/translate.ts";

const LIST = "GET /trajectories/{id}/practice-sets";
const CREATE = "POST /trajectories/{id}/practice-sets";
const START = "POST /trajectories/{id}/practice-sets/{setId}/sessions";
const READ = "GET /trajectories/{id}/practice-sessions/{sessionId}";
const ANSWER = "POST /trajectories/{id}/practice-sessions/{sessionId}/answers";
const FOUR = ["en:abhors", "en:gossamer", "en:lantern", "en:thimble"];
const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";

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

afterEach(() => {
  vi.restoreAllMocks();
});

async function insertedId(sql: string, params: Record<string, string> = {}): Promise<string> {
  const rows = await db.query<{ id: string }>(sql, params);
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("The insert returned no id");
  return id;
}

/** A trajectory of the caller's with these words, all translated. */
async function trajectoryWith(words: readonly string[]): Promise<string> {
  const id = await insertedId(
    `INSERT INTO app.trajectories (user_id, name, foreign_language, own_language)
     VALUES (:u::uuid, 'English', 'en', 'hu') RETURNING id`,
    { u: userId },
  );
  const params = { t: id, ids: JSON.stringify(words) };
  await db.query(
    `INSERT INTO app.trajectory_words (trajectory_id, kindle_id, word)
     SELECT :t::uuid, w, substr(w, 4) FROM jsonb_array_elements_text(:ids::jsonb) AS w`,
    params,
  );
  await db.query(
    `INSERT INTO app.word_translations
       (trajectory_id, word_kindle_id, lemma, meanings, sentences, model_id, input_tokens, output_tokens)
     SELECT :t::uuid, w, substr(w, 4), '[{"partOfSpeech":"noun","translations":["szó"],"hint":null}]'::jsonb,
       '[]'::jsonb, 'arn:model', 1200, 300
     FROM jsonb_array_elements_text(:ids::jsonb) AS w`,
    params,
  );
  return id;
}

/** Inserts a set of these words directly, and returns its id. */
async function insertSet(trajectoryId: string, words: readonly string[]): Promise<string> {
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

/** Where a session is: its trajectory and its id. */
interface At {
  id: string;
  sessionId: string;
}

/** Starts a session of a new set of these words. */
async function startedSession(trajectoryId: string, words: readonly string[]): Promise<At & { setId: string }> {
  const setId = await insertSet(trajectoryId, words);
  const res = await handlePractice(db, { sub: "sub-1" }, { routeKey: START, id: trajectoryId, setId });
  expect(res.statusCode).toBe(201);
  return { id: trajectoryId, setId, sessionId: PracticeSession.parse(JSON.parse(res.body)).id };
}

const right = (wordId: string): AnswerPracticeWordRequest => ({
  wordId,
  hintUsed: false,
  result: "right",
  answerMs: 1000,
});

function sendBody(at: At, body: string | undefined, sub = "sub-1"): Promise<PracticeHandlerResult> {
  const request = { routeKey: ANSWER, id: at.id, sessionId: at.sessionId };
  return handlePractice(db, { sub }, body === undefined ? request : { ...request, body });
}

const send = (at: At, answer: AnswerPracticeWordRequest): Promise<PracticeHandlerResult> =>
  sendBody(at, JSON.stringify(answer));

/** The body of a 200 answer; the contract is strict. */
function answered(res: PracticeHandlerResult): AnswerPracticeWordResponse {
  expect(res.statusCode).toBe(200);
  return AnswerPracticeWordResponse.parse(JSON.parse(res.body));
}

function expectRefused(res: PracticeHandlerResult, statusCode: number, message: string): void {
  expect({ statusCode: res.statusCode, body: JSON.parse(res.body) as unknown }).toEqual({
    statusCode,
    body: { message },
  });
}

async function read(at: At): Promise<PracticeSession> {
  const res = await handlePractice(db, { sub: "sub-1" }, { routeKey: READ, id: at.id, sessionId: at.sessionId });
  expect(res.statusCode).toBe(200);
  return PracticeSession.parse(JSON.parse(res.body));
}

/** The stored answers of all sessions, by word id. */
async function storedAnswers(): Promise<(PracticeAnswer & { sessionId: string })[]> {
  const rows = await db.query<{
    session_id: string;
    word_kindle_id: string;
    hint_used: boolean;
    result: PracticeAnswer["result"];
    answer_ms: number | string;
    answered_ms: number | string;
  }>(
    `SELECT session_id, word_kindle_id, hint_used, result, answer_ms,
       (extract(epoch from answered_at) * 1000)::bigint AS answered_ms
     FROM app.practice_answers ORDER BY word_kindle_id COLLATE "C", session_id`,
  );
  return rows.map((row) => ({
    sessionId: row.session_id,
    wordId: row.word_kindle_id,
    hintUsed: row.hint_used,
    result: row.result,
    answerMs: Number(row.answer_ms),
    answeredAt: Number(row.answered_ms),
  }));
}

/** Moves the time of a stored answer into the past, so that a second write would show. */
async function answeredAt(sessionId: string, wordId: string, iso: string): Promise<void> {
  await db.query(
    `UPDATE app.practice_answers SET answered_at = :at::timestamptz
     WHERE session_id = :s::uuid AND word_kindle_id = :w`,
    { s: sessionId, w: wordId, at: iso },
  );
}

/** Ends a session directly at this time, or moves its end there. */
async function endAt(sessionId: string, iso: string): Promise<void> {
  await db.query(
    `UPDATE app.practice_sessions SET started_at = :at::timestamptz - interval '1 hour', ended_at = :at::timestamptz
     WHERE id = :s::uuid`,
    { s: sessionId, at: iso },
  );
}

/** Expects epoch milliseconds between `before` and now, with a second to spare for rounding. */
function expectJustNow(ms: number | null, before: number): void {
  expect(ms).not.toBeNull();
  expect(ms).toBeGreaterThanOrEqual(before - 1000);
  expect(ms).toBeLessThanOrEqual(Date.now() + 1000);
}

function lambdaEvent(
  routeKey: string,
  pathParameters: Record<string, string>,
  body?: unknown,
): APIGatewayProxyEventV2WithJWTAuthorizer {
  return {
    routeKey,
    rawPath: "/",
    rawQueryString: "",
    headers: {},
    pathParameters,
    requestContext: { authorizer: { jwt: { claims: { sub: "sub-1" } } } },
    isBase64Encoded: false,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
}

// The red gate counts a failing test only under a scenario's title, so the further cases of a
// scenario are steps of its one test.
describe("answering the words of a practice session", () => {
  it("Scenario: Answer is stored with its details", async () => {
    const at = await startedSession(await trajectoryWith(FOUR), FOUR);
    const before = Date.now();

    const { answer, session } = answered(
      await send(at, { wordId: "en:thimble", hintUsed: true, result: "right", answerMs: 5250 }),
    );

    expect(answer).toEqual({
      wordId: "en:thimble",
      hintUsed: true,
      result: "right",
      answerMs: 5250,
      answeredAt: answer.answeredAt,
    });
    expectJustNow(answer.answeredAt, before);
    expect(session).toEqual({
      endedAt: null,
      result: { words: 4, answered: 1, right: 1, wrong: 0, dontKnow: 0, hints: 1 },
    });
    expect(await storedAnswers()).toEqual([{ sessionId: at.sessionId, ...answer }]);

    // Reading the session gives the same answer, and the other words stay unanswered.
    const again = await read(at);
    expect(again.endedAt).toBeNull();
    expect(again.words.filter((w) => w.answer !== null).map((w) => w.answer)).toEqual([answer]);
  });

  it("Scenario: Same answer sent twice is stored once", async () => {
    const at = await startedSession(await trajectoryWith(FOUR), FOUR);
    const request: AnswerPracticeWordRequest = {
      wordId: "en:lantern",
      hintUsed: true,
      result: "dont-know",
      answerMs: 700,
    };
    const first = answered(await send(at, request));
    await answeredAt(at.sessionId, "en:lantern", "2026-12-01T10:00:00.250Z");

    const second = answered(await send(at, request));

    const stored = { ...first.answer, answeredAt: Date.parse("2026-12-01T10:00:00.250Z") };
    expect(second).toEqual({ answer: stored, session: first.session });
    expect(second.session.result.answered).toBe(1);
    expect(await storedAnswers()).toEqual([{ sessionId: at.sessionId, ...stored }]);

    // Also when both are on their way at the same time.
    const both = await Promise.all([send(at, right("en:abhors")), send(at, right("en:abhors"))]);
    const [one, other] = both.map(answered);
    expect(other).toEqual(one);
    expect((await storedAnswers()).map((a) => a.wordId)).toEqual(["en:abhors", "en:lantern"]);
  });

  it("Scenario: Different second answer keeps the first", async () => {
    const at = await startedSession(await trajectoryWith(FOUR), FOUR);
    const first = answered(await send(at, right("en:thimble")));

    const second = answered(
      await send(at, { wordId: "en:thimble", hintUsed: true, result: "wrong", answerMs: 9999 }),
    );

    expect(second.answer).toEqual(first.answer);
    expect(second.answer.result).toBe("right");
    expect(second.session.result).toEqual({ words: 4, answered: 1, right: 1, wrong: 0, dontKnow: 0, hints: 0 });
    expect(await storedAnswers()).toEqual([{ sessionId: at.sessionId, ...first.answer }]);
  });

  it("Scenario: Last answer sent again after the session ended", async () => {
    const at = await startedSession(await trajectoryWith(FOUR), ["en:abhors", "en:thimble"]);
    answered(await send(at, right("en:abhors")));
    const last = answered(await send(at, right("en:thimble")));
    expect(last.session.endedAt).not.toBeNull();
    // An end in the past, so that a second write of the end time would show.
    await endAt(at.sessionId, "2026-12-01T10:00:00Z");

    const again = answered(await send(at, right("en:thimble")));

    expect(again.answer).toEqual(last.answer);
    expect(again.session).toEqual({ ...last.session, endedAt: Date.parse("2026-12-01T10:00:00Z") });
    expect((await read(at)).endedAt).toBe(Date.parse("2026-12-01T10:00:00Z"));
    expect((await storedAnswers()).map((a) => a.wordId)).toEqual(["en:abhors", "en:thimble"]);
  });

  it("Scenario: Answer for a word outside the session is refused", async () => {
    // "quill" is translated and practised in another session, but not in this one.
    const id = await trajectoryWith([...FOUR, "en:quill"]);
    const at = await startedSession(id, FOUR);
    await startedSession(id, ["en:quill"]);

    expectRefused(await send(at, right("en:quill")), 400, PRACTICE_MESSAGES.wordNotInSession);
    expectRefused(await send(at, right("en:unknown")), 400, PRACTICE_MESSAGES.wordNotInSession);

    expect(await storedAnswers()).toEqual([]);
    expect((await read(at)).endedAt).toBeNull();
  });

  it("Scenario: Invalid answer is refused", async () => {
    const at = await startedSession(await trajectoryWith(FOUR), FOUR);
    const valid = right("en:thimble");
    const invalid: Record<string, string | undefined> = {
      "unknown result": JSON.stringify({ ...valid, result: "maybe" }),
      "negative time": JSON.stringify({ ...valid, answerMs: -1 }),
      "time that is not whole": JSON.stringify({ ...valid, answerMs: 5250.5 }),
      "time as text": JSON.stringify({ ...valid, answerMs: "5250" }),
      "no time": JSON.stringify({ wordId: valid.wordId, hintUsed: false, result: "right" }),
      "not JSON": "{",
      "no body": undefined,
    };

    for (const [name, body] of Object.entries(invalid)) {
      const res = await sendBody(at, body);
      expect({ name, statusCode: res.statusCode, body: JSON.parse(res.body) as unknown }).toEqual({
        name,
        statusCode: 400,
        body: { message: PRACTICE_MESSAGES.invalidAnswer },
      });
    }
    expect(await storedAnswers()).toEqual([]);

    // A session the caller cannot read is not found, whatever the body says.
    const negative = invalid["negative time"];
    const notFound = PRACTICE_MESSAGES.sessionNotFound;
    expectRefused(await sendBody({ ...at, sessionId: UNKNOWN_ID }, negative), 404, notFound);
    expectRefused(await sendBody({ ...at, sessionId: "not-a-uuid" }, negative), 404, notFound);
    await db.query("INSERT INTO app.users (sub, email) VALUES ('sub-2', 'sub-2@example.com')");
    expectRefused(await sendBody(at, negative, "sub-2"), 404, notFound);
  });

  it("Scenario: Answer after the end is refused", async () => {
    const at = await startedSession(await trajectoryWith(FOUR), FOUR);
    const { answer } = answered(await send(at, right("en:abhors")));
    await endAt(at.sessionId, "2026-12-01T10:00:00Z");

    expectRefused(await send(at, right("en:thimble")), 409, PRACTICE_MESSAGES.sessionEnded);

    const session = await read(at);
    expect(session.words.find((w) => w.wordId === "en:thimble")?.answer).toBeNull();
    expect(session.endedAt).toBe(Date.parse("2026-12-01T10:00:00Z"));
    expect(session.result.answered).toBe(1);
    expect(await storedAnswers()).toEqual([{ sessionId: at.sessionId, ...answer }]);
  });

  it("Scenario: Last answer ends the session", async () => {
    const id = await trajectoryWith(FOUR);
    const at = await startedSession(id, FOUR);
    const other = await startedSession(id, FOUR);
    const unfinished = async (): Promise<Record<string, string | null>> => {
      const res = await handlePractice(db, { sub: "sub-1" }, { routeKey: LIST, id });
      const { sets } = PracticeSetListResponse.parse(JSON.parse(res.body));
      return Object.fromEntries(sets.map((s) => [s.id, s.unfinishedSessionId]));
    };
    // The words are answered from the last to the first, so the end does not depend on the position.
    const [last, ...others] = (await read(at)).words.map((w) => w.wordId);
    for (const wordId of others.reverse()) {
      expect(answered(await send(at, right(wordId))).session.endedAt).toBeNull();
    }
    expect(await unfinished()).toEqual({ [at.setId]: at.sessionId, [other.setId]: other.sessionId });
    const before = Date.now();

    const { session } = answered(await send(at, right(last ?? "")));

    expectJustNow(session.endedAt, before);
    expect((await read(at)).endedAt).toBe(session.endedAt);
    // Only this session has ended.
    expect(await unfinished()).toEqual({ [at.setId]: null, [other.setId]: other.sessionId });
    expect((await read(other)).endedAt).toBeNull();
  });

  it("Scenario: Result counts every kind of answer", async () => {
    const at = await startedSession(await trajectoryWith(FOUR), FOUR);
    answered(await send(at, { wordId: "en:abhors", hintUsed: false, result: "right", answerMs: 0 }));
    answered(await send(at, { wordId: "en:gossamer", hintUsed: true, result: "right", answerMs: 1200 }));
    answered(await send(at, { wordId: "en:lantern", hintUsed: false, result: "wrong", answerMs: 800 }));

    // More than 24 days, which is beyond a 32-bit integer.
    const { answer, session } = answered(
      await send(at, { wordId: "en:thimble", hintUsed: false, result: "dont-know", answerMs: 3_000_000_000 }),
    );

    expect(answer.answerMs).toBe(3_000_000_000);
    expect(session.result).toEqual({ words: 4, answered: 4, right: 2, wrong: 1, dontKnow: 1, hints: 1 });
    expect((await read(at)).result).toEqual(session.result);
  });

  it("Scenario: Practising never calls the model", async () => {
    const sent = vi.spyOn(BedrockRuntimeClient.prototype, "send").mockImplementation(() => {
      throw new Error("The model was called");
    });
    const id = await trajectoryWith(FOUR);

    // The whole way goes through the Lambda handler.
    const created = await handler(lambdaEvent(CREATE, { id }, { wordCount: 4 }));
    expect(created.statusCode).toBe(201);
    const setId = PracticeSet.parse(JSON.parse(created.body)).id;
    const started = await handler(lambdaEvent(START, { id, setId }));
    expect(started.statusCode).toBe(201);
    const session = PracticeSession.parse(JSON.parse(started.body));
    for (const { wordId } of session.words) {
      answered(await handler(lambdaEvent(ANSWER, { id, sessionId: session.id }, right(wordId))));
    }
    const done = await handler(lambdaEvent(READ, { id, sessionId: session.id }));
    expect(done.statusCode).toBe(200);
    expect(PracticeSession.parse(JSON.parse(done.body)).result.answered).toBe(4);

    expect(sent).not.toHaveBeenCalled();
    // The API's own client is the one watched, so a call would have been seen.
    const command = new ConverseCommand({ modelId: "arn:model", messages: [] });
    expect(() => createBedrockClient().send(command)).toThrow("The model was called");
    expect(sent).toHaveBeenCalledTimes(1);
  });
});
