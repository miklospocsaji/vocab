import { PGlite } from "@electric-sql/pglite";
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import type { ConverseCommand, ConverseCommandOutput } from "@aws-sdk/client-bedrock-runtime";
import { ApiErrorResponse, TRANSLATION_MESSAGES, WordTranslationResponse } from "@vocab/contracts";
import type { WordTranslation } from "@vocab/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/db/db.ts";
import { createPgliteDb } from "../src/db/pglite.ts";
import { handleBrowse, handler } from "../src/handlers/browse.ts";
import type { BrowseResult } from "../src/handlers/browse.ts";
import { migrate } from "../src/migrate.ts";
import { migrations } from "../src/migrations/index.ts";
import type { ConverseClient } from "../src/translation/translate.ts";
import { storeUpload } from "../src/uploads.ts";

const ARN = "arn:aws:bedrock:eu-central-1:123456789012:inference-profile/new-model";
const OLD_ARN = "arn:aws:bedrock:eu-central-1:123456789012:inference-profile/old-model";
const W = "en:word";
const AGAIN = JSON.stringify({ again: true });

type Translator = { client: ConverseClient; modelArn: string };
type Request = { routeKey: string; rawPath: string; rawQueryString: string; id?: string; body?: string };

// `body` is passed through this type, so the file compiles before the handler reads it.
const browse: (
  db: Db,
  caller: { sub: string },
  request: Request,
  translator?: Translator,
) => Promise<BrowseResult> = handleBrowse;

let pglite: PGlite;
let db: Db;
/** The model client the Lambda `handler` uses; `handleBrowse` gets its own as an argument. */
let lambdaClient: ConverseClient | undefined;

// `handler` keeps its database and client for the life of the container, so both look up the
// current test's ones on each call.
vi.mock("../src/db/data-api.ts", async (original) => ({
  ...(await original<typeof import("../src/db/data-api.ts")>()),
  dataApiConfigFromEnv: () => ({ resourceArn: "r", secretArn: "s", database: "d" }),
  createDataApiDb: (): Db => ({
    query: (sql, params) => db.query(sql, params),
    transaction: (work) => db.transaction(work),
  }),
}));
vi.mock("../src/translation/translate.ts", async (original) => ({
  ...(await original<typeof import("../src/translation/translate.ts")>()),
  createBedrockClient: (): ConverseClient => ({
    send: (command, options) =>
      lambdaClient === undefined ? Promise.reject(new Error("no client")) : lambdaClient.send(command, options),
  }),
}));

beforeEach(async () => {
  pglite = await PGlite.create();
  db = createPgliteDb(pglite);
  await migrate(db, migrations, { reset: false });
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  lambdaClient = undefined;
  await pglite.close();
});

async function user(sub: string): Promise<string> {
  const rows = await db.query<{ id: string }>("INSERT INTO app.users (sub, email) VALUES (:sub, :email) RETURNING id", {
    sub,
    email: `${sub}@example.com`,
  });
  return rows[0]?.id ?? "";
}

async function trajectory(sub: string): Promise<string> {
  const rows = await db.query<{ id: string }>(
    "INSERT INTO app.trajectories (user_id, name, foreign_language, own_language) VALUES (:u::uuid, 'T', 'en', 'hu') RETURNING id",
    { u: await user(sub) },
  );
  return rows[0]?.id ?? "";
}

/** Stores an upload in which `W` has these sentences; lookup `l<n>` is looked up at time n. */
async function upload(id: string, sentences: string[]): Promise<{ lookupsAdded: number }> {
  return storeUpload(db, id, {
    books: [{ id: "b", title: "Book", authors: null, language: "en" }],
    words: [{ id: W, word: "word", stem: "word", language: "en" }],
    lookups: sentences.map((usage, i) => ({
      id: `l${String(i + 1)}`,
      wordId: W,
      bookId: "b",
      usage,
      timestamp: i + 1,
    })),
    lookupsSkipped: 0,
  });
}

/** A trajectory of `s1` in which `W` has one sentence and a translation stored in 2020. */
async function translated(): Promise<string> {
  const id = await trajectory("s1");
  await upload(id, ["One word."]);
  await db.query(
    `INSERT INTO app.word_translations
  (trajectory_id, word_kindle_id, lemma, meanings, sentences, model_id, input_tokens, output_tokens, created_at)
VALUES (:t::uuid, :w, 'old lemma', :m::jsonb, :s::jsonb, :model, 11, 22, '2020-01-01T00:00:00Z')`,
    {
      t: id,
      w: W,
      m: JSON.stringify([
        { partOfSpeech: "noun", translations: ["régi"], hint: "old hint" },
        { partOfSpeech: "verb", translations: ["ó"], hint: null },
      ]),
      s: JSON.stringify([{ lookupId: "l1", meaning: 2, translation: "ó" }]),
      model: OLD_ARN,
    },
  );
  return id;
}

/** A valid answer with one meaning, used by each of `count` sentences. */
function answer(lemma: string, count: number): ConverseCommandOutput {
  const text = JSON.stringify({
    lemma,
    meanings: [{ partOfSpeech: "noun", translations: [`${lemma} meaning`] }],
    sentences: Array.from({ length: count }, (_, i) => ({ sentence: i + 1, meaning: 1, translation: lemma })),
  });
  return reply(text);
}

function reply(text: string): ConverseCommandOutput {
  return {
    output: { message: { role: "assistant", content: [{ text }] } },
    stopReason: "end_turn",
    usage: { inputTokens: 1200, outputTokens: 300, totalTokens: 1500 },
    $metadata: {},
  } as ConverseCommandOutput;
}

function fake(respond: () => Promise<ConverseCommandOutput>) {
  const commands: ConverseCommand[] = [];
  const client: ConverseClient = {
    send(command) {
      commands.push(command);
      return respond();
    },
  };
  return { commands, client, translator: { client, modelArn: ARN } satisfies Translator };
}

const answering = (lemma: string, count = 1) => fake(() => Promise.resolve(answer(lemma, count)));

function route(method: "GET" | "POST", sub: string, id: string, translator?: Translator, body?: string) {
  return browse(
    db,
    { sub },
    {
      routeKey: `${method} /trajectories/{id}/words/{wordId}/translation`,
      rawPath: `/trajectories/${id}/words/${encodeURIComponent(W)}/translation`,
      rawQueryString: "",
      id,
      ...(body === undefined ? {} : { body }),
    },
    translator,
  );
}

function ok(res: BrowseResult): WordTranslation {
  expect(res.statusCode).toBe(200);
  const { translation } = WordTranslationResponse.parse(JSON.parse(res.body));
  if (translation === null) throw new Error("The response holds no translation");
  return translation;
}

function refused(res: BrowseResult, status: number, message?: string): void {
  expect(res.statusCode).toBe(status);
  const parsed = ApiErrorResponse.parse(JSON.parse(res.body));
  if (message === undefined) expect(parsed.message).not.toBe("");
  else expect(parsed.message).toBe(message);
}

/** Every stored translation, with all its columns. */
function rows() {
  return db.query<{ lemma: string; model_id: string; input_tokens: number; output_tokens: number }>(
    `SELECT trajectory_id::text AS trajectory_id, word_kindle_id, lemma, meanings::text AS meanings,
  sentences::text AS sentences, model_id, input_tokens, output_tokens, created_at::text AS created_at
FROM app.word_translations`,
  );
}

/** The sentences a call sent to the model, in their order. */
function sentSentences(command: ConverseCommand | undefined): string[] {
  const text = command?.input.messages?.[0]?.content?.map((b) => b.text ?? "").join("") ?? "";
  const data = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as {
    sentences: { sentence: string }[];
  };
  return data.sentences.map((s) => s.sentence);
}

function lambdaEvent(id: string, body: string, isBase64Encoded: boolean): APIGatewayProxyEventV2WithJWTAuthorizer {
  return {
    routeKey: "POST /trajectories/{id}/words/{wordId}/translation",
    rawPath: `/trajectories/${id}/words/${encodeURIComponent(W)}/translation`,
    rawQueryString: "",
    pathParameters: { id, wordId: W },
    requestContext: { authorizer: { jwt: { claims: { sub: "s1" } } } },
    body: isBase64Encoded ? Buffer.from(body, "utf8").toString("base64") : body,
    isBase64Encoded,
  } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
}

// The red gate counts a failing test only under a scenario's title, so the further cases of a
// scenario (the Lambda event, invalid bodies) are steps of its one test.
describe("translating a word again", () => {
  it("Scenario: Translate again replaces the stored translation", async () => {
    const id = await translated();
    const before = Date.now();
    const f = answering("new lemma");

    const body = ok(await route("POST", "s1", id, f.translator, AGAIN));

    expect(f.commands).toHaveLength(1);
    expect(body.wordId).toBe(W);
    expect(body.lemma).toBe("new lemma");
    expect(body.meanings).toEqual([{ partOfSpeech: "noun", translations: ["new lemma meaning"], hint: null }]);
    expect(body.sentences).toEqual([{ lookupId: "l1", meaning: 1, translation: "new lemma" }]);
    // Stored now, not in 2020; the minute allows for a difference between the two clocks.
    expect(body.createdAt).toBeGreaterThan(before - 60_000);
    const stored = await rows();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ lemma: "new lemma", model_id: ARN, input_tokens: 1200, output_tokens: 300 });
    expect(ok(await route("GET", "s1", id))).toEqual(body);

    // The Lambda handler passes the event's body on, plain or base64.
    vi.stubEnv("TRANSLATION_MODEL_ARN", ARN);
    for (const [lemma, base64] of [["plain", false], ["encoded", true]] as const) {
      const viaLambda = answering(lemma);
      lambdaClient = viaLambda.client;
      expect(ok(await handler(lambdaEvent(id, AGAIN, base64))).lemma).toBe(lemma);
      expect(viaLambda.commands).toHaveLength(1);
      expect((await rows()).map((r) => r.lemma)).toEqual([lemma]);
    }
  });

  it("Scenario: Translate again uses the newest sentences", async () => {
    const id = await trajectory("s1");
    const sentences = ["First word.", "Second word.", "Third word.", "Fourth word.", "Fifth word."];
    await upload(id, sentences.slice(0, 3));
    const first = ok(await route("POST", "s1", id, answering("first", 3).translator));
    expect(first.sentences.map((s) => s.lookupId)).toEqual(["l3", "l2", "l1"]);
    // A Kindle's later file holds the earlier lookups too.
    expect((await upload(id, sentences)).lookupsAdded).toBe(2);

    const f = answering("second", 5);
    const body = ok(await route("POST", "s1", id, f.translator, AGAIN));

    expect(f.commands).toHaveLength(1);
    expect(sentSentences(f.commands[0])).toEqual([...sentences].reverse());
    expect(body.lemma).toBe("second");
    expect(body.sentences).toEqual(
      ["l5", "l4", "l3", "l2", "l1"].map((lookupId) => ({ lookupId, meaning: 1, translation: "second" })),
    );
    expect(ok(await route("GET", "s1", id))).toEqual(body);
  });

  it("Scenario: Old translation is readable while translating again", async () => {
    const id = await translated();
    const old = ok(await route("GET", "s1", id));
    let called = (): void => undefined;
    const modelCalled = new Promise<void>((resolve) => {
      called = resolve;
    });
    let release = (): void => undefined;
    const f = fake(
      () =>
        new Promise((resolve) => {
          release = () => {
            resolve(answer("new lemma", 1));
          };
          called();
        }),
    );

    const pending = route("POST", "s1", id, f.translator, AGAIN);
    try {
      // A request that ends without calling the model ends the wait too.
      await Promise.race([modelCalled, pending]);
      expect(f.commands).toHaveLength(1);
      const during = ok(await route("GET", "s1", id));
      expect(during).toEqual(old);
      expect(during.lemma).toBe("old lemma");
    } finally {
      release();
      await pending;
    }
    expect(ok(await pending).lemma).toBe("new lemma");
    expect(ok(await route("GET", "s1", id)).lemma).toBe("new lemma");
  });

  it("Scenario: Failed translate-again request keeps the stored translation", async () => {
    const id = await translated();
    const before = await rows();
    expect(before).toHaveLength(1);

    const failures = [
      fake(() => Promise.reject(new Error("AccessDenied"))),
      fake(() => Promise.resolve(reply("I cannot help with that."))),
    ];
    for (const f of failures) {
      refused(await route("POST", "s1", id, f.translator, AGAIN), 502, TRANSLATION_MESSAGES.failed);
      expect(f.commands).toHaveLength(1);
      expect(await rows()).toEqual(before);
    }

    // Never answers, and ignores the abort signal.
    let called = (): void => undefined;
    const modelCalled = new Promise<void>((resolve) => {
      called = resolve;
    });
    const silent = fake(() => {
      called();
      return new Promise(() => undefined);
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const pending = route("POST", "s1", id, silent.translator, AGAIN);
    await Promise.race([modelCalled, pending]);
    expect(silent.commands).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(20_000);
    const timedOut = await pending;
    vi.useRealTimers();
    refused(timedOut, 504, TRANSLATION_MESSAGES.timedOut);
    expect(await rows()).toEqual(before);

    // A body the contract refuses is a failed request too: 400, before any model call.
    for (const body of ["not json", "[]", '{"again":"yes"}', '{"again":true,"other":1}']) {
      const f = answering("new lemma");
      refused(await route("POST", "s1", id, f.translator, body), 400);
      expect(f.commands).toHaveLength(0);
      expect(await rows()).toEqual(before);
    }
  });

  it("Scenario: Request without translate again returns the stored translation", async () => {
    const id = await translated();
    // The stored translation is itself a replacement, so only the missing `again` stops a call below.
    const stored = ok(await route("POST", "s1", id, answering("replacement").translator, AGAIN));
    expect(stored.lemma).toBe("replacement");
    const before = await rows();

    for (const body of [undefined, "", "{}", '{"again":false}']) {
      const f = answering("unwanted");
      expect(ok(await route("POST", "s1", id, f.translator, body))).toEqual(stored);
      expect(f.commands).toHaveLength(0);
      expect(await rows()).toEqual(before);
    }
  });

  it("Scenario: Another user's word cannot be translated again", async () => {
    const id = await translated();
    await user("s2");
    const before = await rows();
    const f = answering("new lemma");

    refused(await route("POST", "s2", id, f.translator, AGAIN), 404, TRANSLATION_MESSAGES.trajectoryNotFound);
    expect(f.commands).toHaveLength(0);
    expect(await rows()).toEqual(before);

    // The owner's same request does translate, so the 404 above is the access rule.
    expect(ok(await route("POST", "s1", id, f.translator, AGAIN)).lemma).toBe("new lemma");
    expect(f.commands).toHaveLength(1);
  });
});
