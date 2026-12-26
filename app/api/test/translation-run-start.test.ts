import { PGlite } from "@electric-sql/pglite";
import type { SendMessageBatchCommand, SendMessageBatchCommandOutput } from "@aws-sdk/client-sqs";
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import {
  ApiErrorResponse,
  TRANSLATION_RUN_MESSAGES,
  TranslationRunMessage,
  TranslationRunResponse,
} from "@vocab/contracts";
import type { StartTranslationRunRequest, TranslationRun } from "@vocab/contracts";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/db/db.ts";
import { createPgliteDb } from "../src/db/pglite.ts";
import { handleBrowse, handler } from "../src/handlers/browse.ts";
import type { BrowseResult } from "../src/handlers/browse.ts";
import { handleUpload } from "../src/handlers/uploads.ts";
import { migrate } from "../src/migrate.ts";
import { migrations } from "../src/migrations/index.ts";
import type { ConverseClient } from "../src/translation/translate.ts";

const QUEUE_URL = "https://sqs.eu-central-1.amazonaws.com/123456789012/translation-runs";
const FOUR = ["en:alpha", "en:beta", "en:delta", "en:gamma"];

type QueueSender = { send(command: SendMessageBatchCommand): Promise<SendMessageBatchCommandOutput> };
type Translator = { client: ConverseClient; modelArn: string };
type Request = { routeKey: string; rawPath: string; rawQueryString: string; id?: string; body?: string };

// The queue is passed through this type, so the file compiles before the handler takes it.
const browse: (
  db: Db,
  caller: { sub: string },
  request: Request,
  translator?: Translator,
  queue?: { sender: QueueSender; url: string },
) => Promise<BrowseResult> = handleBrowse;

let pglite: PGlite;
let db: Db;
/** Statements run since the counter was last set to 0, and transactions open now. */
let statements = 0;
let openTransactions = 0;
/** The queue client the Lambda `handler` uses; `handleBrowse` gets its own as an argument. */
let lambdaQueue: QueueSender | undefined;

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
vi.mock("@aws-sdk/client-sqs", async (original) => ({
  ...(await original<typeof import("@aws-sdk/client-sqs")>()),
  SQSClient: class {
    send(command: SendMessageBatchCommand): Promise<SendMessageBatchCommandOutput> {
      return lambdaQueue === undefined ? Promise.reject(new Error("no queue")) : lambdaQueue.send(command);
    }
  },
}));

function observed(inner: Db): Db {
  return {
    query(sql, params) {
      statements++;
      return inner.query(sql, params);
    },
    async transaction(work) {
      openTransactions++;
      try {
        return await inner.transaction((tx) => work(observed(tx)));
      } finally {
        openTransactions--;
      }
    },
  };
}

// Starting a database is the slow part, so the tests share one and each begins with its own data.
beforeAll(async () => {
  pglite = await PGlite.create();
  db = observed(createPgliteDb(pglite));
  await migrate(db, migrations, { reset: false });
});

afterAll(async () => {
  await pglite.close();
});

beforeEach(async () => {
  await db.query("TRUNCATE app.users CASCADE");
});

afterEach(() => {
  vi.unstubAllEnvs();
  lambdaQueue = undefined;
});

/** A new user with an empty `en` → `hu` trajectory. */
async function trajectory(sub: string): Promise<string> {
  const u = await db.query<{ id: string }>("INSERT INTO app.users (sub, email) VALUES (:sub, :email) RETURNING id", {
    sub,
    email: `${sub}@example.com`,
  });
  const t = await db.query<{ id: string }>(
    `INSERT INTO app.trajectories (user_id, name, foreign_language, own_language)
     VALUES (:u::uuid, 'T', 'en', 'hu') RETURNING id`,
    { u: u[0]?.id ?? "" },
  );
  return t[0]?.id ?? "";
}

/** A new user's trajectory holding the uploaded file. */
async function trajectoryWith(sub: string, body: Uint8Array): Promise<string> {
  const id = await trajectory(sub);
  expect((await handleUpload(db, { sub }, { id, body })).statusCode).toBe(200);
  return id;
}

/** A new user's trajectory with the words w1 to w<count>, each looked up once. */
async function trajectoryOf(sub: string, count: number): Promise<string> {
  const id = await trajectory(sub);
  await db.transaction(async (tx) => {
    await tx.query("INSERT INTO app.trajectory_books (trajectory_id, kindle_id, title) VALUES (:t::uuid, 'b', 'Book')", {
      t: id,
    });
    await tx.query(
      `INSERT INTO app.trajectory_words (trajectory_id, kindle_id, word)
       SELECT :t::uuid, 'w' || n, 'word' || n FROM generate_series(1, :count::int) AS n`,
      { t: id, count },
    );
    await tx.query(
      `INSERT INTO app.trajectory_lookups (trajectory_id, kindle_id, word_kindle_id, book_kindle_id, looked_up_at)
       SELECT :t::uuid, 'l' || n, 'w' || n, 'b', n FROM generate_series(1, :count::int) AS n`,
      { t: id, count },
    );
  });
  return id;
}

const numbered = (count: number): string[] => Array.from({ length: count }, (_, i) => `w${String(i + 1)}`);

/** A `vocab.db` with the 4 words of `FOUR`. */
function fourWords(): Uint8Array {
  const dir = mkdtempSync(join(tmpdir(), "test-vocab-"));
  try {
    const path = join(dir, "v.db");
    const d = new DatabaseSync(path);
    d.exec(`BEGIN;
CREATE TABLE BOOK_INFO (id TEXT PRIMARY KEY, title TEXT, authors TEXT, lang TEXT);
CREATE TABLE WORDS (id TEXT PRIMARY KEY, word TEXT, stem TEXT, lang TEXT);
CREATE TABLE LOOKUPS (id TEXT PRIMARY KEY, word_key TEXT, book_key TEXT, usage TEXT, timestamp INTEGER);
INSERT INTO BOOK_INFO VALUES ('a', 'Book A', 'A', 'en'), ('b', 'Book B', 'B', 'en');
INSERT INTO WORDS VALUES ('en:alpha', 'alpha', 'alpha', 'en'), ('en:beta', 'beta', 'beta', 'en'),
  ('en:gamma', 'gamma', 'gamma', 'en'), ('en:delta', 'delta', 'delta', 'en');
INSERT INTO LOOKUPS VALUES ('l1', 'en:alpha', 'a', 'One alpha.', 1000), ('l2', 'en:alpha', 'b', 'Two alpha.', 2000),
  ('l3', 'en:beta', 'a', 'One beta.', 3000), ('l4', 'en:beta', 'a', 'Two beta.', 4000),
  ('l5', 'en:gamma', 'a', 'One gamma.', 5000), ('l6', 'en:delta', 'b', 'One delta.', 6000);
COMMIT;`);
    d.close();
    return new Uint8Array(readFileSync(path));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const fullFixture = () =>
  new Uint8Array(readFileSync(fileURLToPath(new URL("../../fixtures/vocab.db", import.meta.url))));

async function translate(id: string, wordIds: string[]): Promise<void> {
  await db.query(
    `INSERT INTO app.word_translations
  (trajectory_id, word_kindle_id, lemma, meanings, sentences, model_id, input_tokens, output_tokens)
SELECT :t::uuid, w, 'lemma', '[]'::jsonb, '[]'::jsonb, 'arn:model', 1200, 300
FROM jsonb_array_elements_text(:ids::jsonb) AS w`,
    { t: id, ids: JSON.stringify(wordIds) },
  );
}

/** A stand-in for the SQS client: it accepts every message, each call after a moment. */
function fakeQueue() {
  const commands: SendMessageBatchCommand[] = [];
  const seen = { inFlight: 0, peak: 0, duringTransaction: false };
  const sender: QueueSender = {
    async send(command) {
      commands.push(command);
      if (openTransactions > 0) seen.duringTransaction = true;
      seen.inFlight++;
      seen.peak = Math.max(seen.peak, seen.inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      seen.inFlight--;
      return {
        Successful: (command.input.Entries ?? []).map((e) => ({
          Id: e.Id,
          MessageId: `m-${e.Id ?? ""}`,
          MD5OfMessageBody: "md5",
        })),
        Failed: [],
        $metadata: {},
      };
    },
  };
  /** The queued messages, after checking that SQS would take each batch. */
  const messages = (): TranslationRunMessage[] =>
    commands.flatMap((c) => {
      const entries = c.input.Entries ?? [];
      expect(c.input.QueueUrl).toBe(QUEUE_URL);
      expect(entries.length).toBeGreaterThan(0);
      expect(entries.length).toBeLessThanOrEqual(10);
      expect(new Set(entries.map((e) => e.Id)).size).toBe(entries.length);
      for (const e of entries) expect(e.Id).toMatch(/^[A-Za-z0-9_-]{1,80}$/);
      return entries.map((e) => TranslationRunMessage.parse(JSON.parse(e.MessageBody ?? "")));
    });
  return { commands, seen, sender, messages };
}

type FakeQueue = ReturnType<typeof fakeQueue>;

function fakeModel() {
  const calls: unknown[] = [];
  const client: ConverseClient = {
    send(command) {
      calls.push(command);
      return Promise.reject(new Error("The model must not be called"));
    },
  };
  return { calls, translator: { client, modelArn: "arn:model" } satisfies Translator };
}

function post(sub: string, id: string, body: string | undefined, queue: FakeQueue, translator?: Translator) {
  return browse(
    db,
    { sub },
    {
      routeKey: "POST /trajectories/{id}/translation-run",
      rawPath: `/trajectories/${id}/translation-run`,
      rawQueryString: "",
      id,
      ...(body === undefined ? {} : { body }),
    },
    translator,
    { sender: queue.sender, url: QUEUE_URL },
  );
}

const start = (sub: string, id: string, request: StartTranslationRunRequest, queue: FakeQueue) =>
  post(sub, id, JSON.stringify(request), queue);

function get(sub: string, id: string): Promise<BrowseResult> {
  return browse(
    db,
    { sub },
    {
      routeKey: "GET /trajectories/{id}/translation-run",
      rawPath: `/trajectories/${id}/translation-run`,
      rawQueryString: "",
      id,
    },
  );
}

/** The run of an answer that must match the contract. */
function runOf(res: BrowseResult, status: 200 | 201): TranslationRun {
  expect(res.statusCode).toBe(status);
  const { run } = TranslationRunResponse.parse(JSON.parse(res.body));
  if (run === null) throw new Error("The response holds no run");
  return run;
}

function refused(res: BrowseResult, status: number, message?: string): void {
  expect(res.statusCode).toBe(status);
  // The contract is strict, so a body with a run in it does not parse.
  const parsed = ApiErrorResponse.parse(JSON.parse(res.body));
  if (message === undefined) expect(parsed.message).not.toBe("");
  else expect(parsed.message).toBe(message);
}

/** The stored words of a run, in byte order of their ids. */
function runWords(runId: string) {
  return db.query<{ id: string; state: string; had: boolean }>(
    `SELECT word_kindle_id AS id, state, had_translation AS had FROM app.translation_run_words
WHERE run_id = :r::uuid ORDER BY word_kindle_id COLLATE "C"`,
    { r: runId },
  );
}

async function runCount(): Promise<number> {
  const rows = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM app.translation_runs");
  return rows[0]?.n ?? -1;
}

/** Checks that the run holds and has queued exactly these words, each once. */
async function expectRunOf(run: TranslationRun, wordIds: string[], messages: TranslationRunMessage[]): Promise<void> {
  const expected = [...wordIds].sort();
  expect(run.total).toBe(expected.length);
  expect(run).toMatchObject({ translated: 0, failed: 0, endedAt: null });
  const stored = await runWords(run.id);
  expect(stored.map((w) => w.id)).toEqual(expected);
  expect(new Set(stored.map((w) => w.state))).toEqual(new Set(["pending"]));
  expect(messages.map((m) => m.wordId).sort()).toEqual(expected);
  expect(new Set(messages.map((m) => m.runId))).toEqual(new Set([run.id]));
}

/** Ends a run as the worker would, an hour ago. */
async function finish(runId: string): Promise<void> {
  await db.query("UPDATE app.translation_run_words SET state = 'translated' WHERE run_id = :r::uuid", { r: runId });
  await db.query(
    `UPDATE app.translation_runs SET started_at = now() - interval '1 hour', progressed_at = now() - interval '1 hour',
  ended_at = now() - interval '1 hour' WHERE id = :r::uuid`,
    { r: runId },
  );
}

/** Makes a run look started, and last progressed, this many minutes ago. */
async function age(runId: string, minutes: number): Promise<void> {
  await db.query(
    `UPDATE app.translation_runs SET started_at = now() - make_interval(mins => :m::int),
  progressed_at = now() - make_interval(mins => :m::int) WHERE id = :r::uuid`,
    { r: runId, m: minutes },
  );
}

function lambdaEvent(
  sub: string,
  id: string,
  body: string,
  isBase64Encoded: boolean,
): APIGatewayProxyEventV2WithJWTAuthorizer {
  return {
    routeKey: "POST /trajectories/{id}/translation-run",
    rawPath: `/trajectories/${id}/translation-run`,
    rawQueryString: "",
    pathParameters: { id },
    requestContext: { authorizer: { jwt: { claims: { sub } } } },
    body: isBase64Encoded ? Buffer.from(body, "utf8").toString("base64") : body,
    isBase64Encoded,
  } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
}

// The red gate counts a failing test only under a scenario's title, so the further cases of a
// scenario (the Lambda event, simultaneous starts, invalid bodies) are steps of its one test.
describe("starting a translation run", () => {
  it("Scenario: Translate missing starts a run of the untranslated words", async () => {
    const id = await trajectoryWith("s1", fourWords());
    await translate(id, ["en:alpha"]);
    // The same words in another trajectory: its translations do not count in the first one.
    const other = await trajectoryWith("s2", fourWords());
    await translate(other, ["en:alpha", "en:beta"]);
    const queue = fakeQueue();
    const model = fakeModel();

    const run = runOf(await post("s1", id, JSON.stringify({ scope: "missing" }), queue, model.translator), 201);

    expect(run).toMatchObject({ scope: "missing", book: null, total: 3 });
    await expectRunOf(run, ["en:beta", "en:delta", "en:gamma"], queue.messages());
    expect(model.calls).toHaveLength(0);
    // A worker drops a message whose run it cannot see yet, so queueing waits for the commit.
    expect(queue.seen.duringTransaction).toBe(false);
    expect(runOf(await get("s1", id), 200)).toEqual(run);

    // The Lambda handler passes on the event's body, plain or base64, and the queue of its environment.
    vi.stubEnv("TRANSLATION_QUEUE_URL", QUEUE_URL);
    const third = await trajectoryWith("s3", fourWords());
    for (const [sub, trajectoryId, base64, words] of [
      ["s2", other, false, ["en:delta", "en:gamma"]],
      ["s3", third, true, FOUR],
    ] as const) {
      const viaLambda = fakeQueue();
      lambdaQueue = viaLambda.sender;
      const event = lambdaEvent(sub, trajectoryId, JSON.stringify({ scope: "missing" }), base64);
      await expectRunOf(runOf(await handler(event), 201), [...words], viaLambda.messages());
    }
  });

  it("Scenario: Translate all includes translated words", async () => {
    const id = await trajectoryWith("s1", fourWords());
    await translate(id, FOUR);
    const queue = fakeQueue();

    const run = runOf(await start("s1", id, { scope: "all" }, queue), 201);

    expect(run).toMatchObject({ scope: "all", book: null, total: 4 });
    await expectRunOf(run, FOUR, queue.messages());
    expect((await runWords(run.id)).map((w) => w.had)).toEqual([true, true, true, true]);
  });

  it("Scenario: Missing run of the full fixture holds 640 words", async () => {
    const id = await trajectoryWith("s1", fullFixture());
    const queue = fakeQueue();

    const run = runOf(await start("s1", id, { scope: "missing" }, queue), 201);

    expect(run.total).toBe(640);
    const messages = queue.messages();
    expect(messages).toHaveLength(640);
    const words = await db.query<{ id: string }>(
      "SELECT kindle_id AS id FROM app.trajectory_words WHERE trajectory_id = :t::uuid",
      { t: id },
    );
    await expectRunOf(run, words.map((w) => w.id), messages);
  });

  it("Scenario: Book filter limits a run to that book's words", async () => {
    const id = await trajectoryWith("s1", fullFixture());
    const books = await db.query<{ id: string }>(
      "SELECT kindle_id AS id FROM app.trajectory_books WHERE trajectory_id = :t::uuid AND title = 'Project Hail Mary'",
      { t: id },
    );
    expect(books).toHaveLength(1);
    const book = books[0]?.id ?? "";
    const rows = await db.query<{ id: string }>(
      `SELECT DISTINCT word_kindle_id AS id FROM app.trajectory_lookups
WHERE trajectory_id = :t::uuid AND book_kindle_id = :book`,
      { t: id, book },
    );
    const words = rows.map((w) => w.id);
    const queue = fakeQueue();

    const run = runOf(await start("s1", id, { scope: "all", book }, queue), 201);

    expect(run).toMatchObject({ scope: "all", book, total: 271 });
    await expectRunOf(run, words, queue.messages());

    // The missing words follow the filter too.
    await finish(run.id);
    await translate(id, words.slice(0, 1));
    const next = fakeQueue();
    const missing = runOf(await start("s1", id, { scope: "missing", book }, next), 201);
    expect(missing).toMatchObject({ scope: "missing", book, total: 270 });
    await expectRunOf(missing, words.slice(1), next.messages());
  });

  it("Scenario: Selected words are run whether or not they are translated", async () => {
    const id = await trajectoryWith("s1", fourWords());
    await translate(id, ["en:alpha", "en:gamma"]);
    const queue = fakeQueue();

    // A repeated id counts once.
    const wordIds = ["en:beta", "en:alpha", "en:beta"];
    const run = runOf(await start("s1", id, { scope: "selected", wordIds }, queue), 201);

    expect(run).toMatchObject({ scope: "selected", book: null, total: 2 });
    await expectRunOf(run, ["en:alpha", "en:beta"], queue.messages());
    expect((await runWords(run.id)).map((w) => w.had)).toEqual([true, false]);
  });

  it("Scenario: Selection of 2,000 words is accepted", async () => {
    // One word more than the selection.
    const id = await trajectoryOf("s1", 2_001);
    const queue = fakeQueue();

    const run = runOf(await start("s1", id, { scope: "selected", wordIds: numbered(2_000) }, queue), 201);

    expect(run.total).toBe(2_000);
    await expectRunOf(run, numbered(2_000), queue.messages());
  });

  it("Scenario: Selection over 2,000 words gets 400", async () => {
    // The trajectory holds them all, so only the limit refuses them.
    const id = await trajectoryOf("s1", 2_001);
    const queue = fakeQueue();

    const res = await start("s1", id, { scope: "selected", wordIds: numbered(2_001) }, queue);

    refused(res, 400, TRANSLATION_RUN_MESSAGES.tooManySelected);
    expect(await runCount()).toBe(0);
    expect(queue.commands).toHaveLength(0);
  });

  it("Scenario: Start for 2,000 words answers in time", async () => {
    const id = await trajectoryOf("s1", 2_000);
    const queue = fakeQueue();
    statements = 0;
    const before = performance.now();

    const res = await start("s1", id, { scope: "missing" }, queue);

    const elapsed = performance.now() - before;
    const used = statements;
    const run = runOf(res, 201);
    expect(run.total).toBe(2_000);
    expect(elapsed).toBeLessThan(30_000);
    await expectRunOf(run, numbered(2_000), queue.messages());
    // The stand-ins answer faster than AWS, where each statement and each call is a round trip:
    // the start stays in time there only when their number does not grow with every word.
    expect(used).toBeLessThan(50);
    expect(queue.commands).toHaveLength(200);
    expect(queue.seen.peak).toBeLessThanOrEqual(10);
  });

  it("Scenario: Second start while a run is unfinished gets 409", async () => {
    const id = await trajectoryWith("s1", fourWords());
    const first = runOf(await start("s1", id, { scope: "all" }, fakeQueue()), 201);

    const queue = fakeQueue();
    for (const request of [
      { scope: "all" },
      { scope: "missing" },
      { scope: "selected", wordIds: ["en:alpha"] },
    ] satisfies StartTranslationRunRequest[]) {
      refused(await start("s1", id, request, queue), 409, TRANSLATION_RUN_MESSAGES.runInProgress);
    }
    expect(await runCount()).toBe(1);
    expect(queue.commands).toHaveLength(0);
    expect(runOf(await get("s1", id), 200)).toEqual(first);

    // Of two simultaneous starts, one wins and the other is refused.
    await finish(first.id);
    const both = await Promise.all([
      start("s1", id, { scope: "all" }, queue),
      start("s1", id, { scope: "all" }, queue),
    ]);
    const [won, lost] = both[0].statusCode === 201 ? both : [both[1], both[0]];
    refused(lost, 409, TRANSLATION_RUN_MESSAGES.runInProgress);
    expect(await runCount()).toBe(2);
    await expectRunOf(runOf(won, 201), FOUR, queue.messages());
  });

  it("Scenario: Start with no words gets 400", async () => {
    const id = await trajectoryWith("s1", fourWords());
    await translate(id, FOUR);
    // A word that only another trajectory holds.
    await trajectoryOf("s2", 1);
    const queue = fakeQueue();

    const { noWords, unknownWord } = TRANSLATION_RUN_MESSAGES;
    const cases: [StartTranslationRunRequest, string][] = [
      [{ scope: "missing" }, noWords],
      [{ scope: "selected", wordIds: [] }, noWords],
      [{ scope: "selected", wordIds: ["en:nope"] }, unknownWord],
      [{ scope: "selected", wordIds: ["en:alpha", "w1"] }, unknownWord],
      [{ scope: "all", book: "no such book" }, noWords],
    ];
    for (const [request, message] of cases) {
      refused(await start("s1", id, request, queue), 400, message);
      expect(await runCount()).toBe(0);
    }
    // A body that names no words the contract knows is refused as well.
    for (const body of [undefined, "", "not json", "{}", '{"scope":"some"}', '{"scope":"selected"}']) {
      refused(await post("s1", id, body, queue), 400);
      expect(await runCount()).toBe(0);
    }
    expect(queue.commands).toHaveLength(0);
  });

  it("Scenario: Another user's run gets 404", async () => {
    const id = await trajectoryWith("s1", fourWords());
    await trajectoryWith("s2", fourWords());
    const unknown = "00000000-0000-4000-8000-000000000000";
    const queue = fakeQueue();
    const { trajectoryNotFound } = TRANSLATION_RUN_MESSAGES;

    for (const target of [id, unknown]) {
      refused(await start("s2", target, { scope: "all" }, queue), 404, trajectoryNotFound);
      refused(await get("s2", target), 404, trajectoryNotFound);
    }
    expect(await runCount()).toBe(0);
    expect(queue.commands).toHaveLength(0);

    // The owner's same request does start a run, so the 404 above is the access rule. The
    // second user then learns nothing of it, not even that one is unfinished.
    const run = runOf(await start("s1", id, { scope: "all" }, fakeQueue()), 201);
    refused(await start("s2", id, { scope: "all" }, queue), 404, trajectoryNotFound);
    refused(await get("s2", id), 404, trajectoryNotFound);
    expect(await runCount()).toBe(1);
    expect(queue.commands).toHaveLength(0);
    expect(runOf(await get("s1", id), 200)).toEqual(run);
  });

  it("Scenario: Run abandoned by a crashed worker ends", async () => {
    const id = await trajectoryWith("s1", fourWords());
    const first = runOf(await start("s1", id, { scope: "all" }, fakeQueue()), 201);
    // The worker translated one word, then nothing more happened.
    await translate(id, ["en:alpha"]);
    await db.query(
      "UPDATE app.translation_run_words SET state = 'translated' WHERE run_id = :r::uuid AND word_kindle_id = 'en:alpha'",
      { r: first.id },
    );
    await age(first.id, 20);

    const ended = runOf(await get("s1", id), 200);
    expect(ended).toMatchObject({ id: first.id, total: 4, translated: 1, failed: 3 });
    expect(ended.endedAt).toEqual(expect.any(Number));

    const queue = fakeQueue();
    const second = runOf(await start("s1", id, { scope: "missing" }, queue), 201);
    expect(second.id).not.toBe(first.id);
    await expectRunOf(second, ["en:beta", "en:delta", "en:gamma"], queue.messages());

    // A start closes an abandoned run by itself, but not one that may still progress.
    await age(second.id, 14);
    refused(await start("s1", id, { scope: "all" }, fakeQueue()), 409, TRANSLATION_RUN_MESSAGES.runInProgress);
    await age(second.id, 16);
    const next = fakeQueue();
    const third = runOf(await start("s1", id, { scope: "all" }, next), 201);
    await expectRunOf(third, FOUR, next.messages());
    expect((await runWords(second.id)).map((w) => w.state)).toEqual(["failed", "failed", "failed"]);
    expect(runOf(await get("s1", id), 200)).toEqual(third);
  });
});
