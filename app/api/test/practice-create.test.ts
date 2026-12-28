import { PGlite } from "@electric-sql/pglite";
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { ApiErrorResponse, PRACTICE_MESSAGES, PracticeSet } from "@vocab/contracts";
import type { PracticeChooser } from "@vocab/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/db/db.ts";
import { createPgliteDb } from "../src/db/pglite.ts";
import { handlePractice, handler } from "../src/handlers/practice.ts";
import type { PracticeHandlerResult } from "../src/handlers/practice.ts";
import { migrate } from "../src/migrate.ts";
import { migrations } from "../src/migrations/index.ts";
import { getTranslation, insertTranslation, replaceTranslation } from "../src/translation/store.ts";
import type { TranslationRow } from "../src/translation/store.ts";
import { storeUpload } from "../src/uploads.ts";

const ROUTE = "POST /trajectories/{id}/practice-sets";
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
  ownLanguage: "hu" | "de" | "fr" = "hu",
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

/** The ids en:w001 to en:w<count>. */
const numbered = (count: number): string[] =>
  Array.from({ length: count }, (_, i) => `en:w${String(i + 1).padStart(3, "0")}`);

/** Sends a create request as sub-1; a string or undefined body goes as it is, anything else as JSON. */
function create(trajectoryId: string, body: unknown, chooser?: PracticeChooser): Promise<PracticeHandlerResult> {
  const text = typeof body === "string" || body === undefined ? body : JSON.stringify(body);
  const request = { routeKey: ROUTE, id: trajectoryId, ...(text === undefined ? {} : { body: text }) };
  return chooser === undefined
    ? handlePractice(db, { sub: "sub-1" }, request)
    : handlePractice(db, { sub: "sub-1" }, request, chooser);
}

/** The set of a 201 answer; the contract is strict. */
function createdSet(res: PracticeHandlerResult): PracticeSet {
  expect(res.statusCode).toBe(201);
  return PracticeSet.parse(JSON.parse(res.body));
}

function expectRefused(res: PracticeHandlerResult, message?: string | RegExp): void {
  expect(res.statusCode).toBe(400);
  // The contract asks for a message that is not empty.
  const parsed = ApiErrorResponse.parse(JSON.parse(res.body));
  if (typeof message === "string") expect(parsed.message).toBe(message);
  else if (message !== undefined) expect(parsed.message).toMatch(message);
}

function storedSets() {
  return db.query<{ id: string; trajectory_id: string; name: string; deleted: boolean }>(
    `SELECT id, trajectory_id, name, deleted_at IS NOT NULL AS deleted
     FROM app.practice_sets ORDER BY created_at, id`,
  );
}

/** The word ids stored for a set, in byte order. */
async function storedWords(setId: string): Promise<string[]> {
  const rows = await db.query<{ id: string }>(
    "SELECT word_kindle_id AS id FROM app.practice_set_words WHERE set_id = :s::uuid",
    { s: setId },
  );
  return rows.map((row) => row.id).sort();
}

function lambdaEvent(id: string, body: string, isBase64Encoded: boolean): APIGatewayProxyEventV2WithJWTAuthorizer {
  return {
    routeKey: ROUTE,
    rawPath: `/trajectories/${id}/practice-sets`,
    rawQueryString: "",
    headers: {},
    pathParameters: { id },
    requestContext: { authorizer: { jwt: { claims: { sub: "sub-1" } } } },
    body: isBase64Encoded ? Buffer.from(body, "utf8").toString("base64") : body,
    isBase64Encoded,
  } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
}

// The red gate counts a failing test only under a scenario's title, so the further cases of a
// scenario (the Lambda event, other invalid bodies) are steps of its one test.
describe("creating a practice set", () => {
  it("Scenario: Set of all translated words holds each word once", async () => {
    const id = await trajectoryWith(FOUR);
    await trajectoryWith(["en:abhors", "en:other"], undefined, "de");
    const before = Date.now();

    const set = createdSet(await create(id, { wordCount: 4 }));

    expect(set.wordCount).toBe(4);
    expect(set.unfinishedSessionId).toBeNull();
    // Epoch milliseconds of now, with a second to spare for rounding.
    expect(set.createdAt).toBeGreaterThanOrEqual(before - 1000);
    expect(set.createdAt).toBeLessThanOrEqual(Date.now() + 1000);
    expect(await storedSets()).toEqual([{ id: set.id, trajectory_id: id, name: set.name, deleted: false }]);
    expect(await storedWords(set.id)).toEqual(FOUR);

    // The Lambda handler passes on the caller, the trajectory and the body, plain or base64.
    for (const base64 of [false, true]) {
      const event = lambdaEvent(id, JSON.stringify({ wordCount: 4, name: "Esti szavak: ő" }), base64);
      const viaLambda = createdSet(await handler(event));
      expect(viaLambda.name).toBe("Esti szavak: ő");
      expect(await storedWords(viaLambda.id)).toEqual(FOUR);
    }
  });

  it("Scenario: Only translated words are chosen", async () => {
    const translated = ["en:abhors", "en:lantern", "en:thimble"];
    const id = await trajectoryWith(FOUR, translated);
    // The word is translated in another trajectory, which does not count here.
    await trajectoryWith(["en:gossamer"], undefined, "de");

    const set = createdSet(await create(id, { wordCount: 3 }));

    expect(set.wordCount).toBe(3);
    expect(await storedWords(set.id)).toEqual(translated);

    // The replaceable chooser gets the translated words only, and the set holds what it chose.
    const calls: { wordIds: string[]; count: number }[] = [];
    const chooser: PracticeChooser = {
      chooseSetWords(wordIds, count) {
        calls.push({ wordIds: [...wordIds], count });
        return ["en:thimble", "en:abhors"];
      },
      orderSessionWords: (wordIds) => [...wordIds],
    };
    const chosen = createdSet(await create(id, { wordCount: 2 }, chooser));
    expect(calls).toEqual([{ wordIds: translated, count: 2 }]);
    expect(chosen.wordCount).toBe(2);
    expect(await storedWords(chosen.id)).toEqual(["en:abhors", "en:thimble"]);
  });

  it("Scenario: More words than are translated is refused", async () => {
    // The fifth word is not translated here, only in another trajectory.
    const id = await trajectoryWith([...FOUR, "en:quill"], FOUR);
    await trajectoryWith(["en:quill"], undefined, "de");
    const untranslated = await trajectoryWith(FOUR, [], "fr");

    expectRefused(await create(id, { wordCount: 5 }), PRACTICE_MESSAGES.notEnoughWords);
    expectRefused(await create(untranslated, { wordCount: 1 }), PRACTICE_MESSAGES.notEnoughWords);
    expect(await storedSets()).toEqual([]);
  });

  it("Scenario: Set of 100 words is the largest", async () => {
    const words = numbered(101);
    const id = await trajectoryWith(words);

    const set = createdSet(await create(id, { wordCount: 100 }));
    expectRefused(await create(id, { wordCount: 101 }), PRACTICE_MESSAGES.tooManyWords);

    expect(set.wordCount).toBe(100);
    const stored = await storedWords(set.id);
    expect(new Set(stored).size).toBe(100);
    expect(words).toEqual(expect.arrayContaining(stored));
    expect((await storedSets()).map((s) => s.id)).toEqual([set.id]);
  });

  it("Scenario: Number that is not a whole number of at least 1 is refused", async () => {
    const id = await trajectoryWith(FOUR);

    for (const body of [{ wordCount: 0 }, { wordCount: -1 }, { wordCount: 2.5 }, {}, { name: "Evening" }]) {
      expectRefused(await create(id, body), PRACTICE_MESSAGES.invalidWordCount);
    }
    // No number can be read from these either; their message is not specified.
    for (const body of [{ wordCount: "2" }, { wordCount: null }, "not json", "", undefined]) {
      expectRefused(await create(id, body));
    }
    expect(await storedSets()).toEqual([]);
  });

  it("Scenario: Set without a name is named after its size", async () => {
    const id = await trajectoryWith(numbered(21));

    const twenty = createdSet(await create(id, { wordCount: 20 }));
    const one = createdSet(await create(id, { wordCount: 1 }));

    expect(twenty.name).toBe("20 random words");
    expect(one.name).toBe("1 random word");
    const names = new Map((await storedSets()).map((s) => [s.id, s.name]));
    expect(names).toEqual(
      new Map([
        [twenty.id, "20 random words"],
        [one.id, "1 random word"],
      ]),
    );
  });

  it("Scenario: Practice set name is trimmed", async () => {
    const id = await trajectoryWith(FOUR);

    const set = createdSet(await create(id, { wordCount: 2, name: "  Evening  " }));

    expect(set.name).toBe("Evening");
    expect((await storedSets()).map((s) => s.name)).toEqual(["Evening"]);
    // The spaces around a name do not count towards its 60 characters.
    const longest = createdSet(await create(id, { wordCount: 2, name: ` ${"x".repeat(60)} ` }));
    expect(longest.name).toBe("x".repeat(60));
  });

  it("Scenario: Blank or too long set name is refused", async () => {
    const id = await trajectoryWith(FOUR);

    expectRefused(await create(id, { wordCount: 2, name: "   " }), /name must not be empty/);
    expectRefused(await create(id, { wordCount: 2, name: "x".repeat(61) }), /at most 60 characters/);

    expect(await storedSets()).toEqual([]);
  });

  it("Scenario: Later uploads and translations leave a set unchanged", async () => {
    const id = await trajectoryWith(FOUR, ["en:abhors", "en:lantern", "en:thimble"]);
    const chooser: PracticeChooser = {
      chooseSetWords: () => ["en:thimble", "en:abhors"],
      orderSessionWords: (wordIds) => [...wordIds],
    };
    const set = createdSet(await create(id, { wordCount: 2 }, chooser));
    const setsBefore = await storedSets();
    expect(await storedWords(set.id)).toEqual(["en:abhors", "en:thimble"]);

    const added = await storeUpload(db, id, {
      books: [{ id: "b1", title: "Book", authors: null, language: "en" }],
      words: ["en:quill", "en:thimble"].map((w) => ({ id: w, word: w.slice(3), stem: w.slice(3), language: "en" })),
      lookups: ["en:quill", "en:thimble"].map((w, i) => ({
        id: `l${String(i)}`,
        wordId: w,
        bookId: "b1",
        usage: "The thimble lay by the quill.",
        timestamp: 1000 + i,
      })),
      lookupsSkipped: 0,
    });
    expect(added.wordsAdded).toBe(1);
    const translation = (wordId: string, lemma: string): TranslationRow => ({
      trajectoryId: id,
      wordId,
      lemma,
      meanings: [{ partOfSpeech: "noun", translations: ["szó"], hint: null }],
      sentences: [],
      modelId: "arn:model",
      inputTokens: 1200,
      outputTokens: 300,
    });
    await insertTranslation(db, translation("en:quill", "quill"));
    await insertTranslation(db, translation("en:gossamer", "gossamer"));
    await replaceTranslation(db, translation("en:thimble", "thimble, again"));
    expect((await getTranslation(db, id, "en:thimble"))?.lemma).toBe("thimble, again");

    expect(await storedWords(set.id)).toEqual(["en:abhors", "en:thimble"]);
    expect(await storedSets()).toEqual(setsBefore);
  });
});
