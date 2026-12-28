import { PGlite } from "@electric-sql/pglite";
import {
  AnswerPracticeWordResponse,
  PRACTICE_MESSAGES,
  PracticeSession,
  PracticeSessionState,
  PracticeSetListResponse,
} from "@vocab/contracts";
import type { AnswerPracticeWordRequest } from "@vocab/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../src/db/db.ts";
import { createPgliteDb } from "../src/db/pglite.ts";
import { handlePractice } from "../src/handlers/practice.ts";
import type { PracticeHandlerResult } from "../src/handlers/practice.ts";
import { migrate } from "../src/migrate.ts";
import { migrations } from "../src/migrations/index.ts";

const LIST = "GET /trajectories/{id}/practice-sets";
const START = "POST /trajectories/{id}/practice-sets/{setId}/sessions";
const READ = "GET /trajectories/{id}/practice-sessions/{sessionId}";
const ANSWER = "POST /trajectories/{id}/practice-sessions/{sessionId}/answers";
const END = "POST /trajectories/{id}/practice-sessions/{sessionId}/end";
const FOUR = ["en:abhors", "en:gossamer", "en:lantern", "en:thimble"];

let pglite: PGlite;
let db: Db;
let userId = "";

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

/** Where a session is: its trajectory, its set and its id. */
interface At {
  id: string;
  setId: string;
  sessionId: string;
}

/** Starts a session of the set, which must be a new one. */
async function start(id: string, setId: string): Promise<PracticeSession> {
  const res = await handlePractice(db, { sub: "sub-1" }, { routeKey: START, id, setId });
  expect(res.statusCode).toBe(201);
  return PracticeSession.parse(JSON.parse(res.body));
}

/** Starts a session of a new set of these words. */
async function startedSession(id: string, words: readonly string[]): Promise<At> {
  const setId = await insertSet(id, words);
  return { id, setId, sessionId: (await start(id, setId)).id };
}

const right = (wordId: string): AnswerPracticeWordRequest => ({
  wordId,
  hintUsed: false,
  result: "right",
  answerMs: 1000,
});

function send(at: At, answer: AnswerPracticeWordRequest, sub = "sub-1"): Promise<PracticeHandlerResult> {
  return handlePractice(
    db,
    { sub },
    { routeKey: ANSWER, id: at.id, sessionId: at.sessionId, body: JSON.stringify(answer) },
  );
}

/** Sends an answer that must be stored. */
async function answer(at: At, request: AnswerPracticeWordRequest): Promise<AnswerPracticeWordResponse> {
  const res = await send(at, request);
  expect(res.statusCode).toBe(200);
  return AnswerPracticeWordResponse.parse(JSON.parse(res.body));
}

/** Ends the session, without a body: the route needs none. */
function end(at: At, sub = "sub-1"): Promise<PracticeHandlerResult> {
  return handlePractice(db, { sub }, { routeKey: END, id: at.id, sessionId: at.sessionId });
}

/** The body of a 200 end; the contract is strict. */
function ended(res: PracticeHandlerResult): PracticeSessionState {
  expect(res.statusCode).toBe(200);
  return PracticeSessionState.parse(JSON.parse(res.body));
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

/** The unfinished session of each set of the trajectory, by set id. */
async function unfinished(id: string): Promise<Record<string, string | null>> {
  const res = await handlePractice(db, { sub: "sub-1" }, { routeKey: LIST, id });
  expect(res.statusCode).toBe(200);
  const { sets } = PracticeSetListResponse.parse(JSON.parse(res.body));
  return Object.fromEntries(sets.map((s) => [s.id, s.unfinishedSessionId]));
}

/** Moves a session with its end into the past, so that a second write of the end time would show. */
async function moveEnd(sessionId: string, iso: string): Promise<void> {
  await db.query(
    `UPDATE app.practice_sessions SET started_at = :at::timestamptz - interval '1 hour', ended_at = :at::timestamptz
     WHERE id = :s::uuid`,
    { s: sessionId, at: iso },
  );
}

// The red gate counts a failing test only under a scenario's title, so the further cases of a
// scenario are steps of its one test.
describe("ending a practice session early", () => {
  it("Scenario: Ending early leaves words unanswered", async () => {
    const id = await trajectoryWith(FOUR);
    const at = await startedSession(id, FOUR);
    const other = await startedSession(id, FOUR);
    const { answer: stored } = await answer(at, right("en:lantern"));
    const before = Date.now();

    const state = ended(await end(at));

    expect(state.result).toEqual({ words: 4, answered: 1, right: 1, wrong: 0, dontKnow: 0, hints: 0 });
    // A second to spare for rounding.
    expect(state.endedAt).not.toBeNull();
    expect(state.endedAt).toBeGreaterThanOrEqual(before - 1000);
    expect(state.endedAt).toBeLessThanOrEqual(Date.now() + 1000);

    const session = await read(at);
    expect({ endedAt: session.endedAt, result: session.result }).toEqual(state);
    expect(Object.fromEntries(session.words.map((w) => [w.wordId, w.answer]))).toEqual({
      "en:abhors": null,
      "en:gossamer": null,
      "en:lantern": stored,
      "en:thimble": null,
    });
    // Only this session has ended.
    expect(await unfinished(id)).toEqual({ [at.setId]: null, [other.setId]: other.sessionId });
  });

  it("Scenario: Ending twice keeps the first end time", async () => {
    const id = await trajectoryWith(FOUR);
    const at = await startedSession(id, FOUR);
    await answer(at, { wordId: "en:abhors", hintUsed: true, result: "wrong", answerMs: 700 });
    const first = ended(await end(at));
    await moveEnd(at.sessionId, "2026-12-01T10:00:00Z");

    const second = ended(await end(at));

    expect(second).toEqual({
      endedAt: Date.parse("2026-12-01T10:00:00Z"),
      result: { words: 4, answered: 1, right: 0, wrong: 1, dontKnow: 0, hints: 1 },
    });
    expect(second.result).toEqual(first.result);
    expect((await read(at)).endedAt).toBe(second.endedAt);

    // Also when its last answer had ended the session.
    const done = await startedSession(id, ["en:thimble"]);
    const last = await answer(done, right("en:thimble"));
    expect(last.session.endedAt).not.toBeNull();
    await moveEnd(done.sessionId, "2026-12-02T10:00:00Z");
    expect(ended(await end(done))).toEqual({
      endedAt: Date.parse("2026-12-02T10:00:00Z"),
      result: last.session.result,
    });
  });

  it("Scenario: Starting after the end gives a new session", async () => {
    const id = await trajectoryWith(FOUR);
    const at = await startedSession(id, FOUR);
    await answer(at, right("en:abhors"));
    ended(await end(at));
    const old = await read(at);

    const session = await start(id, at.setId);

    expect(session.id).not.toBe(at.sessionId);
    expect(session.setId).toBe(at.setId);
    expect(session.endedAt).toBeNull();
    expect(session.words.map((w) => w.wordId).sort()).toEqual(FOUR);
    expect(session.words.map((w) => w.answer)).toEqual([null, null, null, null]);
    expect(session.result).toEqual({ words: 4, answered: 0, right: 0, wrong: 0, dontKnow: 0, hints: 0 });
    expect(await unfinished(id)).toEqual({ [at.setId]: session.id });
    // The ended session stays as it was.
    expect(await read(at)).toEqual(old);
  });

  it("Scenario: Another user's session gets 404", async () => {
    const at = await startedSession(await trajectoryWith(FOUR), FOUR);
    await answer(at, right("en:abhors"));
    await db.query("INSERT INTO app.users (sub, email) VALUES ('sub-2', 'sub-2@example.com')");
    const expectAllNotFound = async (): Promise<void> => {
      const unchanged = await read(at);
      const responses = [
        await handlePractice(db, { sub: "sub-2" }, { routeKey: READ, id: at.id, sessionId: at.sessionId }),
        // A first answer, and one for a word that has an answer.
        await send(at, right("en:thimble"), "sub-2"),
        await send(at, right("en:abhors"), "sub-2"),
        await end(at, "sub-2"),
      ];
      for (const res of responses) expectRefused(res, 404, PRACTICE_MESSAGES.sessionNotFound);
      expect(await read(at)).toEqual(unchanged);
    };

    await expectAllNotFound();
    expect((await read(at)).endedAt).toBeNull();

    // The same request ends the session for its owner, so it was refused only because of the user.
    expect(ended(await end(at)).endedAt).not.toBeNull();
    await expectAllNotFound();
  });
});
