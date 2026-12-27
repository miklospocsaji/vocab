import { PGlite } from "@electric-sql/pglite";
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { PracticeSet, PracticeSetListResponse } from "@vocab/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/db/db.ts";
import { createPgliteDb } from "../src/db/pglite.ts";
import { handlePractice, handler } from "../src/handlers/practice.ts";
import type { PracticeHandlerResult } from "../src/handlers/practice.ts";
import { migrate } from "../src/migrate.ts";
import { migrations } from "../src/migrations/index.ts";

const LIST = "GET /trajectories/{id}/practice-sets";
const CREATE = "POST /trajectories/{id}/practice-sets";
const FOUR = ["en:abhors", "en:gossamer", "en:lantern", "en:thimble"];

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

/**
 * A trajectory of the caller's with these words, of which `translated` have a translation. A user
 * has one trajectory per language pair, so a second one takes another own language.
 */
async function trajectoryWith(
  words: readonly string[],
  translated: readonly string[] = words,
  ownLanguage: "hu" | "de" = "hu",
): Promise<string> {
  const id = await insertedId(
    `INSERT INTO app.trajectories (user_id, name, foreign_language, own_language)
     VALUES (:u::uuid, :name, 'en', :own) RETURNING id`,
    { u: userId, name: `English to ${ownLanguage}`, own: ownLanguage },
  );
  await db.query(
    `INSERT INTO app.trajectory_words (trajectory_id, kindle_id, word)
     SELECT :t::uuid, w, w FROM jsonb_array_elements_text(:ids::jsonb) AS w`,
    { t: id, ids: JSON.stringify(words) },
  );
  await db.query(
    `INSERT INTO app.word_translations
       (trajectory_id, word_kindle_id, lemma, meanings, sentences, model_id, input_tokens, output_tokens)
     SELECT :t::uuid, w, w, '[{"partOfSpeech":"noun","translations":["szó"],"hint":null}]'::jsonb, '[]'::jsonb,
       'arn:model', 1200, 300
     FROM jsonb_array_elements_text(:ids::jsonb) AS w`,
    { t: id, ids: JSON.stringify(translated) },
  );
  return id;
}

/** Creates a set through the API, and returns the set of the 201 answer. */
async function createSet(trajectoryId: string, wordCount: number, name: string): Promise<PracticeSet> {
  const res = await handlePractice(
    db,
    { sub: "sub-1" },
    { routeKey: CREATE, id: trajectoryId, body: JSON.stringify({ wordCount, name }) },
  );
  expect(res.statusCode).toBe(201);
  return PracticeSet.parse(JSON.parse(res.body));
}

/** Gives a set a creation time in the past, so that it is older than any set created now. */
async function createdAt(set: PracticeSet, iso: string): Promise<PracticeSet> {
  await db.query("UPDATE app.practice_sets SET created_at = :at::timestamptz WHERE id = :s::uuid", {
    at: iso,
    s: set.id,
  });
  return { ...set, createdAt: Date.parse(iso) };
}

/** Inserts a session of the set's words directly, and returns its id. */
async function insertSession(setId: string, state: "ended" | "unfinished"): Promise<string> {
  const id = await insertedId(
    `INSERT INTO app.practice_sessions (set_id, ended_at)
     VALUES (:s::uuid, ${state === "ended" ? "now()" : "NULL"}) RETURNING id`,
    { s: setId },
  );
  await db.query(
    `INSERT INTO app.practice_session_words (session_id, trajectory_id, word_kindle_id, position)
     SELECT :id::uuid, trajectory_id, word_kindle_id, row_number() OVER (ORDER BY word_kindle_id)
     FROM app.practice_set_words WHERE set_id = :s::uuid`,
    { id, s: setId },
  );
  return id;
}

/** The body of a 200 answer; the contract is strict. */
function listed(res: PracticeHandlerResult): PracticeSetListResponse {
  expect(res.statusCode).toBe(200);
  return PracticeSetListResponse.parse(JSON.parse(res.body));
}

async function list(trajectoryId: string): Promise<PracticeSetListResponse> {
  return listed(await handlePractice(db, { sub: "sub-1" }, { routeKey: LIST, id: trajectoryId }));
}

function lambdaEvent(id: string): APIGatewayProxyEventV2WithJWTAuthorizer {
  return {
    routeKey: LIST,
    rawPath: `/trajectories/${id}/practice-sets`,
    rawQueryString: "",
    headers: {},
    pathParameters: { id },
    requestContext: { authorizer: { jwt: { claims: { sub: "sub-1" } } } },
    isBase64Encoded: false,
  } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
}

// The red gate counts a failing test only under a scenario's title, so the further cases of a
// scenario (the Lambda event, a deleted set) are steps of its one test.
describe("listing practice sets", () => {
  it("Scenario: Two sets may have the same name", async () => {
    const id = await trajectoryWith(FOUR);

    // `createSet` checks that each answer is a 201.
    const first = await createSet(id, 2, "Evening");
    const second = await createSet(id, 2, "Evening");

    expect(second.id).not.toBe(first.id);
    const { sets } = await list(id);
    expect(sets.map((set) => set.name)).toEqual(["Evening", "Evening"]);
    expect(sets.map((set) => set.id).sort()).toEqual([first.id, second.id].sort());
  });

  it("Scenario: Sets are listed newest first", async () => {
    // The fifth word has no translation here, so it does not count.
    const id = await trajectoryWith([...FOUR, "en:quill"], FOUR);
    const other = await trajectoryWith(["en:abhors", "en:quill"], undefined, "de");
    const a = await createdAt(await createSet(id, 3, "A"), "2020-12-01T10:00:00Z");
    const b = await createSet(id, 2, "B");
    await createSet(other, 1, "Of another trajectory");

    // The strict contract is checked in `list`; each set is as its 201 answer gave it.
    expect(await list(id)).toEqual({ sets: [b, a], translatedWordCount: 4 });
    // The Lambda handler passes on the caller and the trajectory.
    expect(listed(await handler(lambdaEvent(id)))).toEqual({ sets: [b, a], translatedWordCount: 4 });

    // The creation time decides, not the order of the inserts, and a deleted set is left out.
    const oldest = await createdAt(await createSet(id, 1, "Oldest"), "2020-11-01T10:00:00Z");
    const deleted = await createSet(id, 4, "Deleted");
    await db.query("UPDATE app.practice_sets SET deleted_at = now() WHERE id = :s::uuid", { s: deleted.id });
    expect(await list(id)).toEqual({ sets: [b, a, oldest], translatedWordCount: 4 });
  });

  it("Scenario: Trajectory without sets lists none", async () => {
    const id = await trajectoryWith(FOUR, []);
    const other = await trajectoryWith(FOUR, undefined, "de");
    await createSet(other, 2, "Of another trajectory");

    expect(await list(id)).toEqual({ sets: [], translatedWordCount: 0 });
  });

  it("Scenario: Listed set names its unfinished session", async () => {
    const id = await trajectoryWith(FOUR);
    const practised = await createSet(id, 3, "Unfinished");
    const ended = await createSet(id, 2, "Ended");
    const untouched = await createSet(id, 1, "Never practised");
    // The first set was also practised to the end before, which must not list it twice.
    await insertSession(practised.id, "ended");
    await insertSession(practised.id, "ended");
    const unfinishedId = await insertSession(practised.id, "unfinished");
    await insertSession(ended.id, "ended");

    const { sets } = await list(id);

    expect(sets).toHaveLength(3);
    const byId = new Map(sets.map((set) => [set.id, set]));
    expect(byId.get(practised.id)).toEqual({ ...practised, unfinishedSessionId: unfinishedId });
    expect(byId.get(ended.id)).toEqual({ ...ended, unfinishedSessionId: null });
    expect(byId.get(untouched.id)).toEqual({ ...untouched, unfinishedSessionId: null });
  });
});
