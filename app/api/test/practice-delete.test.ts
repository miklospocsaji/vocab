import { PGlite } from "@electric-sql/pglite";
import { PRACTICE_MESSAGES, PracticeSession, PracticeSetListResponse } from "@vocab/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../src/db/db.ts";
import { createPgliteDb } from "../src/db/pglite.ts";
import { handlePractice } from "../src/handlers/practice.ts";
import type { PracticeHandlerResult } from "../src/handlers/practice.ts";
import { migrate } from "../src/migrate.ts";
import { migrations } from "../src/migrations/index.ts";

const LIST = "GET /trajectories/{id}/practice-sets";
const CREATE = "POST /trajectories/{id}/practice-sets";
const DELETE = "DELETE /trajectories/{id}/practice-sets/{setId}";
const START = "POST /trajectories/{id}/practice-sets/{setId}/sessions";
const READ = "GET /trajectories/{id}/practice-sessions/{sessionId}";
const ANSWER = "POST /trajectories/{id}/practice-sessions/{sessionId}/answers";
const END = "POST /trajectories/{id}/practice-sessions/{sessionId}/end";

const FOUR = ["en:abhors", "en:gossamer", "en:lantern", "en:thimble"];
const UNKNOWN = "00000000-0000-4000-8000-000000000000";

let pglite: PGlite;
let db: Db;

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
  await db.query(
    "INSERT INTO app.users (sub, email) VALUES ('sub-1', 'sub-1@example.com'), ('sub-2', 'sub-2@example.com')",
  );
});

async function insertedId(sql: string, params: Record<string, string>): Promise<string> {
  const rows = await db.query<{ id: string }>(sql, params);
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("The insert returned no id");
  return id;
}

/** A trajectory of this user with the four words, all translated. */
async function trajectoryOf(sub: string): Promise<string> {
  const id = await insertedId(
    `INSERT INTO app.trajectories (user_id, name, foreign_language, own_language)
     SELECT id, 'English', 'en', 'hu' FROM app.users WHERE sub = :sub RETURNING id`,
    { sub },
  );
  const params = { t: id, ids: JSON.stringify(FOUR) };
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

/** Inserts a set of the four words directly, and returns its id. */
async function insertSet(trajectoryId: string): Promise<string> {
  const id = await insertedId(
    "INSERT INTO app.practice_sets (trajectory_id, name) VALUES (:t::uuid, 'Evening') RETURNING id",
    { t: trajectoryId },
  );
  await db.query(
    `INSERT INTO app.practice_set_words (set_id, trajectory_id, word_kindle_id)
     SELECT :s::uuid, :t::uuid, w FROM jsonb_array_elements_text(:ids::jsonb) AS w`,
    { s: id, t: trajectoryId, ids: JSON.stringify(FOUR) },
  );
  return id;
}

/** The ids in the path of a request; each route uses the ones it has. */
interface At {
  id: string;
  setId: string;
  sessionId: string;
}

function call(sub: string, routeKey: string, at: Partial<At>, body?: unknown): Promise<PracticeHandlerResult> {
  const request = { routeKey, ...at };
  return handlePractice(db, { sub }, body === undefined ? request : { ...request, body: JSON.stringify(body) });
}

const right = (wordId: string) => ({ wordId, hintUsed: false, result: "right", answerMs: 1000 });

const list = (sub: string, at: At) => call(sub, LIST, { id: at.id });
const create = (sub: string, at: At) => call(sub, CREATE, { id: at.id }, { wordCount: 2 });
const start = (sub: string, at: At) => call(sub, START, { id: at.id, setId: at.setId });
const del = (sub: string, at: At) => call(sub, DELETE, { id: at.id, setId: at.setId });
const read = (sub: string, at: At) => call(sub, READ, { id: at.id, sessionId: at.sessionId });
const answer = (sub: string, at: At, wordId: string) =>
  call(sub, ANSWER, { id: at.id, sessionId: at.sessionId }, right(wordId));
const end = (sub: string, at: At) => call(sub, END, { id: at.id, sessionId: at.sessionId });

/** A set of a trajectory of this user, with an unfinished session in which these words are answered. */
async function practised(sub: string, trajectoryId: string, answered: readonly string[]): Promise<At> {
  const setId = await insertSet(trajectoryId);
  const started = await call(sub, START, { id: trajectoryId, setId });
  expect(started.statusCode).toBe(201);
  const at = { id: trajectoryId, setId, sessionId: PracticeSession.parse(JSON.parse(started.body)).id };
  for (const wordId of answered) expect((await answer(sub, at, wordId)).statusCode).toBe(200);
  return at;
}

function expectNotFound(res: PracticeHandlerResult, message: string): void {
  expect({ statusCode: res.statusCode, body: JSON.parse(res.body) as unknown }).toEqual({
    statusCode: 404,
    body: { message },
  });
}

/** The set is deleted: 204 without a body. */
async function expectDeleted(sub: string, at: At): Promise<void> {
  const res = await del(sub, at);
  expect({ statusCode: res.statusCode, body: res.body }).toEqual({ statusCode: 204, body: "" });
}

/** The unfinished session of each listed set, by set id. */
async function listed(sub: string, at: At): Promise<Record<string, string | null>> {
  const res = await list(sub, at);
  expect(res.statusCode).toBe(200);
  const { sets } = PracticeSetListResponse.parse(JSON.parse(res.body));
  return Object.fromEntries(sets.map((s) => [s.id, s.unfinishedSessionId]));
}

/** Every stored row of the practice tables, so a comparison shows anything stored, changed or removed. */
async function stored() {
  const rowsOf = async (table: string): Promise<string[]> => {
    const rows = await db.query<{ content: string }>(
      `SELECT row_to_json(x)::text AS content FROM app.${table} x ORDER BY 1`,
    );
    return rows.map((row) => row.content);
  };
  return {
    practice_sets: await rowsOf("practice_sets"),
    practice_set_words: await rowsOf("practice_set_words"),
    practice_sessions: await rowsOf("practice_sessions"),
    practice_session_words: await rowsOf("practice_session_words"),
    practice_answers: await rowsOf("practice_answers"),
  };
}

// The red gate counts a failing test only under a scenario's title, so the further cases of a
// scenario are steps of its one test.
describe("deleting a practice set, and what the caller cannot reach", () => {
  it("Scenario: Deleted set is gone but its answers are kept", async () => {
    const id = await trajectoryOf("sub-1");
    const at = await practised("sub-1", id, ["en:abhors", "en:thimble"]);
    const other = await practised("sub-1", id, ["en:lantern"]);
    const before = await stored();

    await expectDeleted("sub-1", at);

    // Only the deleted set is gone from the list.
    expect(await listed("sub-1", at)).toEqual({ [other.setId]: other.sessionId });
    expectNotFound(await read("sub-1", at), PRACTICE_MESSAGES.sessionNotFound);
    expect((await read("sub-1", other)).statusCode).toBe(200);

    // The answers are unchanged, and still linked to their session and its words.
    const after = await stored();
    const answers = await db.query<{ word: string }>(
      `SELECT word_kindle_id AS word FROM app.practice_answers
       WHERE session_id = :s::uuid ORDER BY word_kindle_id COLLATE "C"`,
      { s: at.sessionId },
    );
    expect(answers.map((row) => row.word)).toEqual(["en:abhors", "en:thimble"]);
    expect(after.practice_answers).toEqual(before.practice_answers);
    expect(after.practice_session_words).toEqual(before.practice_session_words);

    // A deleted set is not found when it is deleted again.
    expectNotFound(await del("sub-1", at), PRACTICE_MESSAGES.setNotFound);
    expect(await stored()).toEqual(after);
  });

  it("Scenario: Another user's practice sets get 404", async () => {
    const at = await practised("sub-1", await trajectoryOf("sub-1"), ["en:abhors"]);
    // A set without a session, for which a start would store one.
    const fresh = { ...at, setId: await insertSet(at.id) };
    await trajectoryOf("sub-2");
    const before = await stored();

    const responses = [
      await list("sub-2", at),
      await create("sub-2", at),
      await start("sub-2", at),
      await start("sub-2", fresh),
      await del("sub-2", at),
      await del("sub-2", fresh),
    ];

    for (const res of responses) expectNotFound(res, PRACTICE_MESSAGES.trajectoryNotFound);
    expect(await stored()).toEqual(before);

    // The same delete works for the owner, so it was refused only because of the user.
    await expectDeleted("sub-1", fresh);
    expect(await listed("sub-1", at)).toEqual({ [at.setId]: at.sessionId });
  });

  it("Scenario: Another user's ids under the caller's own trajectory get 404", async () => {
    const first = await practised("sub-1", await trajectoryOf("sub-1"), ["en:abhors"]);
    // The second user's trajectory holds the same words, and a set and a session of its own.
    const own = await practised("sub-2", await trajectoryOf("sub-2"), []);
    const mixed = { ...first, id: own.id };
    const fresh = { ...mixed, setId: await insertSet(first.id) };
    const before = await stored();

    for (const at of [mixed, fresh]) {
      expectNotFound(await start("sub-2", at), PRACTICE_MESSAGES.setNotFound);
      expectNotFound(await del("sub-2", at), PRACTICE_MESSAGES.setNotFound);
    }
    const responses = [
      await read("sub-2", mixed),
      // A first answer, and one for a word that has an answer.
      await answer("sub-2", mixed, "en:thimble"),
      await answer("sub-2", mixed, "en:abhors"),
      await end("sub-2", mixed),
    ];
    for (const res of responses) expectNotFound(res, PRACTICE_MESSAGES.sessionNotFound);

    expect(await listed("sub-2", own)).toEqual({ [own.setId]: own.sessionId });
    expect(await stored()).toEqual(before);
  });

  it("Scenario: Unknown practice ids get 404", async () => {
    const at = await practised("sub-1", await trajectoryOf("sub-1"), ["en:abhors"]);
    const before = await stored();

    // An id that is not a UUID does not exist either.
    for (const unknown of [UNKNOWN, "not-a-uuid"]) {
      const noTrajectory = { ...at, id: unknown };
      for (const send of [list, create, start, del]) {
        expectNotFound(await send("sub-1", noTrajectory), PRACTICE_MESSAGES.trajectoryNotFound);
      }
      const noSet = { ...at, setId: unknown };
      for (const send of [start, del]) {
        expectNotFound(await send("sub-1", noSet), PRACTICE_MESSAGES.setNotFound);
      }
      for (const noSession of [noTrajectory, { ...at, sessionId: unknown }]) {
        expectNotFound(await read("sub-1", noSession), PRACTICE_MESSAGES.sessionNotFound);
        expectNotFound(await answer("sub-1", noSession, "en:thimble"), PRACTICE_MESSAGES.sessionNotFound);
        expectNotFound(await end("sub-1", noSession), PRACTICE_MESSAGES.sessionNotFound);
      }
    }

    expect(await stored()).toEqual(before);
  });

  it("Scenario: Deleted set cannot be practised", async () => {
    const id = await trajectoryOf("sub-1");
    const at = await practised("sub-1", id, ["en:abhors"]);
    const other = await practised("sub-1", id, []);
    await expectDeleted("sub-1", at);
    const before = await stored();

    expectNotFound(await start("sub-1", at), PRACTICE_MESSAGES.setNotFound);
    const responses = [
      // A first answer, one for a word that has an answer, and an invalid one.
      await answer("sub-1", at, "en:thimble"),
      await answer("sub-1", at, "en:abhors"),
      await call("sub-1", ANSWER, { id, sessionId: at.sessionId }, { wordId: "en:thimble" }),
      await end("sub-1", at),
    ];
    for (const res of responses) expectNotFound(res, PRACTICE_MESSAGES.sessionNotFound);
    expect(await stored()).toEqual(before);

    // The trajectory's other set can still be practised.
    expect((await answer("sub-1", other, "en:thimble")).statusCode).toBe(200);
    expect((await end("sub-1", other)).statusCode).toBe(200);
    expect((await start("sub-1", other)).statusCode).toBe(201);
  });
});
