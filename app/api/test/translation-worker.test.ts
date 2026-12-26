import { PGlite } from "@electric-sql/pglite";
import type { ConverseCommand, ConverseCommandOutput } from "@aws-sdk/client-bedrock-runtime";
import type { SQSEvent } from "aws-lambda";
import { TRANSLATION_RUN_STALE_MS, TranslationRunMessage, WordTranslationResponse } from "@vocab/contracts";
import type { StartTranslationRunRequest, TranslationRun, WordTranslation } from "@vocab/contracts";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/db/db.ts";
import { createPgliteDb } from "../src/db/pglite.ts";
import { handleBrowse } from "../src/handlers/browse.ts";
import type { Translator } from "../src/handlers/browse.ts";
import { handler } from "../src/handlers/translation-worker.ts";
import { migrate } from "../src/migrate.ts";
import { migrations } from "../src/migrations/index.ts";
import { deleteTrajectory } from "../src/trajectories.ts";
import { systemPrompt } from "../src/translation/prompt.ts";
import { getLatestRun, startRun } from "../src/translation/runs.ts";
import type { QueueSender } from "../src/translation/runs.ts";
import { getTranslation, replaceTranslation } from "../src/translation/store.ts";
import type { ConverseClient } from "../src/translation/translate.ts";
import { processRunWord } from "../src/translation/worker.ts";
import { storeUpload } from "../src/uploads.ts";

const ARN = "arn:aws:bedrock:eu-central-1:123456789012:inference-profile/new-model";
const OLD_ARN = "arn:aws:bedrock:eu-central-1:123456789012:inference-profile/old-model";
const FOUR = ["alpha", "beta", "delta", "gamma"];
const MAX_RECEIVES = 10;

let pglite: PGlite;
let db: Db;
/** Transactions open now. */
let openTransactions = 0;
/** What the Lambda `handler` uses; `processRunWord` gets its own as arguments. */
let lambdaDb: Db | undefined;
let lambdaClient: ConverseClient | undefined;

// `handler` may keep its database and client for the life of the container, so both look up the
// current test's ones on each call.
vi.mock("../src/db/data-api.ts", async (original) => ({
  ...(await original<typeof import("../src/db/data-api.ts")>()),
  dataApiConfigFromEnv: () => ({ resourceArn: "r", secretArn: "s", database: "d" }),
  createDataApiDb: (): Db => ({
    query: (sql, params) => (lambdaDb ?? db).query(sql, params),
    transaction: (work) => (lambdaDb ?? db).transaction(work),
  }),
}));
vi.mock("../src/translation/translate.ts", async (original) => ({
  ...(await original<typeof import("../src/translation/translate.ts")>()),
  createBedrockClient: (): ConverseClient => ({
    send: (command, options) =>
      lambdaClient === undefined ? Promise.reject(new Error("no client")) : lambdaClient.send(command, options),
  }),
}));

function observed(inner: Db): Db {
  return {
    query: (sql, params) => inner.query(sql, params),
    async transaction(work) {
      openTransactions++;
      try {
        return await inner.transaction(work);
      } finally {
        openTransactions--;
      }
    },
  };
}

/** A database that rejects the statements `refuse` picks, in a transaction too. */
function refusing(inner: Db, refuse: (sql: string) => boolean): Db {
  return {
    query: (sql, params) =>
      refuse(sql) ? Promise.reject(new Error("the database is down")) : inner.query(sql, params),
    transaction: (work) => inner.transaction((tx) => work(refusing(tx, refuse))),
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
  vi.stubEnv("TRANSLATION_MODEL_ARN", ARN);
  vi.stubEnv("MAX_RECEIVES", String(MAX_RECEIVES));
  await db.query("TRUNCATE app.users CASCADE");
});

afterEach(() => {
  vi.unstubAllEnvs();
  lambdaDb = undefined;
  lambdaClient = undefined;
});

/** Stores an upload in which each word has the sentences "One <word>." and then "Two <word>.". */
async function upload(trajectoryId: string, words: string[]): Promise<void> {
  await storeUpload(db, trajectoryId, {
    books: [{ id: "b", title: "Book", authors: null, language: "en" }],
    words: words.map((word) => ({ id: `en:${word}`, word, stem: word, language: "en" })),
    lookups: words.flatMap((word) =>
      ["One", "Two"].map((n, i) => ({
        id: `${word}-${String(i + 1)}`,
        wordId: `en:${word}`,
        bookId: "b",
        usage: `${n} ${word}.`,
        timestamp: i + 1,
      })),
    ),
    lookupsSkipped: 0,
  });
}

/** A new user's `en` → `hu` trajectory with the words of `FOUR`. */
async function trajectory(sub: string): Promise<{ id: string; userId: string }> {
  const u = await db.query<{ id: string }>("INSERT INTO app.users (sub, email) VALUES (:sub, :email) RETURNING id", {
    sub,
    email: `${sub}@example.com`,
  });
  const userId = u[0]?.id ?? "";
  const t = await db.query<{ id: string }>(
    `INSERT INTO app.trajectories (user_id, name, foreign_language, own_language)
     VALUES (:u::uuid, 'T', 'en', 'hu') RETURNING id`,
    { u: userId },
  );
  const id = t[0]?.id ?? "";
  await upload(id, FOUR);
  return { id, userId };
}

/** Stores the translation "old <word>" of a word. */
async function translated(trajectoryId: string, word: string): Promise<WordTranslation> {
  return replaceTranslation(db, {
    trajectoryId,
    wordId: `en:${word}`,
    lemma: `old ${word}`,
    meanings: [{ partOfSpeech: "noun", translations: ["régi"], hint: null }],
    sentences: [{ lookupId: `${word}-1`, meaning: 1, translation: "régi" }],
    modelId: OLD_ARN,
    inputTokens: 11,
    outputTokens: 22,
  });
}

/** Starts a run and returns the message queued for each word, by word. */
async function start(
  trajectoryId: string,
  request: StartTranslationRunRequest,
): Promise<{ run: TranslationRun; message: (word: string) => TranslationRunMessage; words: string[] }> {
  const messages: TranslationRunMessage[] = [];
  const queue: QueueSender = {
    send(command) {
      for (const e of command.input.Entries ?? []) {
        messages.push(TranslationRunMessage.parse(JSON.parse(e.MessageBody ?? "")));
      }
      return Promise.resolve({ Successful: [], Failed: [], $metadata: {} });
    },
  };
  const result = await startRun(db, queue, "https://sqs.example/queue", trajectoryId, request);
  if ("error" in result) throw new Error(result.message);
  return {
    run: result.run,
    words: messages.map((m) => m.wordId.slice("en:".length)).sort(),
    message(word) {
      const found = messages.find((m) => m.wordId === `en:${word}`);
      if (found === undefined) throw new Error(`No message was queued for ${word}`);
      return found;
    },
  };
}

type Call = { command: ConverseCommand; word: string; sentences: string[] };

/** A valid answer with the lemma "<prefix> <word>" and one meaning, used by every sentence. */
function answer(prefix: string, call: Call): ConverseCommandOutput {
  const lemma = `${prefix} ${call.word}`;
  const text = JSON.stringify({
    lemma,
    meanings: [{ partOfSpeech: "noun", translations: [`${lemma} meaning`] }],
    sentences: call.sentences.map((_, i) => ({ sentence: i + 1, meaning: 1, translation: lemma })),
  });
  return {
    output: { message: { role: "assistant", content: [{ text }] } },
    stopReason: "end_turn",
    usage: { inputTokens: 1200, outputTokens: 300, totalTokens: 1500 },
    $metadata: {},
  } as ConverseCommandOutput;
}

/** A stand-in for the Bedrock client; `respond` decides what it answers. */
function fakeModel(respond: (call: Call) => Promise<ConverseCommandOutput>) {
  const calls: Call[] = [];
  const seen = { duringTransaction: false };
  const client: ConverseClient = {
    send(command) {
      if (openTransactions > 0) seen.duringTransaction = true;
      const text = command.input.messages?.[0]?.content?.[0]?.text ?? "";
      const asked = JSON.parse(text) as { word: string; sentences: { sentence: string }[] };
      const call = { command, word: asked.word, sentences: asked.sentences.map((s) => s.sentence) };
      calls.push(call);
      return respond(call);
    },
  };
  return { calls, seen, client, translator: { client, modelArn: ARN } satisfies Translator };
}

const answering = (prefix: string) => fakeModel((call) => Promise.resolve(answer(prefix, call)));

const failing = () => fakeModel(() => Promise.reject(new Error("the model failed")));

/** A model that answers its one call only when released. */
function held(prefix: string) {
  let release = (): void => undefined;
  let called = (): void => undefined;
  const modelCalled = new Promise<void>((resolve) => {
    called = resolve;
  });
  const model = fakeModel(
    (call) =>
      new Promise((resolve) => {
        release = () => {
          resolve(answer(prefix, call));
        };
        called();
      }),
  );
  return {
    ...model,
    release: () => {
      release();
    },
    /** Waits until `work` has called the model; work that ends without a call ends the wait too. */
    async calledBy(work: Promise<unknown>): Promise<void> {
      await Promise.race([modelCalled, work]);
      expect(model.calls).toHaveLength(1);
      // A transaction left open during the call would block every other user of the database.
      expect(model.seen.duringTransaction).toBe(false);
    },
  };
}

const deliver = (translator: Translator, message: TranslationRunMessage, receiveCount = 1) =>
  processRunWord(db, translator, message, { receiveCount, maxReceives: MAX_RECEIVES });

/** The event of these message bodies; the message at index n has the id `m<n>`. */
function sqsEvent(bodies: string[], receiveCount = 1): SQSEvent {
  return {
    Records: bodies.map((body, i) => ({
      messageId: `m${String(i)}`,
      receiptHandle: `r${String(i)}`,
      body,
      attributes: {
        ApproximateReceiveCount: String(receiveCount),
        SentTimestamp: "0",
        SenderId: "s",
        ApproximateFirstReceiveTimestamp: "0",
      },
      messageAttributes: {},
      md5OfBody: "md5",
      eventSource: "aws:sqs",
      eventSourceARN: "arn:aws:sqs:eu-central-1:123456789012:runs",
      awsRegion: "eu-central-1",
    })),
  };
}

/** The trajectory's latest run; `later` moves the clock by this many milliseconds. */
async function latest(trajectoryId: string, later = 0): Promise<TranslationRun> {
  const run = await getLatestRun(db, trajectoryId, Date.now() + later);
  if (run === undefined) throw new Error("The trajectory has no run");
  return run;
}

/** The stored lemma of each translated word of a trajectory. */
async function lemmas(trajectoryId: string): Promise<Record<string, string>> {
  const rows = await db.query<{ id: string; lemma: string }>(
    "SELECT word_kindle_id AS id, lemma FROM app.word_translations WHERE trajectory_id = :t::uuid",
    { t: trajectoryId },
  );
  return Object.fromEntries(rows.map((r) => [r.id.slice("en:".length), r.lemma]));
}

/** The state of each word of a run. */
async function states(runId: string): Promise<Record<string, string>> {
  const rows = await db.query<{ id: string; state: string }>(
    "SELECT word_kindle_id AS id, state FROM app.translation_run_words WHERE run_id = :r::uuid",
    { r: runId },
  );
  return Object.fromEntries(rows.map((r) => [r.id.slice("en:".length), r.state]));
}

async function count(table: "translation_runs" | "translation_run_words" | "word_translations"): Promise<number> {
  const rows = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM app.${table}`);
  return rows[0]?.n ?? -1;
}

// The red gate counts a failing test only under a scenario's title, so the further cases of a
// scenario (the Lambda event, a failed store, simultaneous deliveries) are steps of its one test.
describe("the translation worker", () => {
  it("Scenario: Run translates every queued word", async () => {
    const { id } = await trajectory("s1");
    const alpha = await translated(id, "alpha");
    const { run, words, message } = await start(id, { scope: "missing" });
    expect(words).toEqual(["beta", "delta", "gamma"]);
    const model = answering("new");

    expect(await deliver(model.translator, message("beta"))).toBe("done");
    expect(await latest(id)).toMatchObject({ id: run.id, total: 3, translated: 1, failed: 0, endedAt: null });

    // A finished word is progress: the run is not stale 14 minutes after it, however old it is.
    await db.query(
      "UPDATE app.translation_runs SET progressed_at = now() - interval '14 minutes' WHERE id = :r::uuid",
      { r: run.id },
    );
    expect(await deliver(model.translator, message("delta"))).toBe("done");
    const running = await latest(id, TRANSLATION_RUN_STALE_MS - 60_000);
    expect(running).toMatchObject({ translated: 2, failed: 0, endedAt: null });

    expect(await deliver(model.translator, message("gamma"))).toBe("done");
    const ended = await latest(id);
    expect(ended).toMatchObject({ id: run.id, total: 3, translated: 3, failed: 0 });
    expect(ended.endedAt).toEqual(expect.any(Number));

    // One call per word, asked as the single-word translation asks.
    expect(model.calls.map((c) => c.word)).toEqual(["beta", "delta", "gamma"]);
    for (const { command, word, sentences } of model.calls) {
      expect(command.input.modelId).toBe(ARN);
      expect(command.input.system).toEqual([{ text: systemPrompt("en", "hu") }]);
      expect(sentences).toEqual([`Two ${word}.`, `One ${word}.`]);
    }
    expect(model.seen.duringTransaction).toBe(false);
    expect(await lemmas(id)).toEqual({ alpha: "old alpha", beta: "new beta", delta: "new delta", gamma: "new gamma" });
    expect(await getTranslation(db, id, "en:alpha")).toEqual(alpha);
    expect(await getTranslation(db, id, "en:beta")).toMatchObject({
      meanings: [{ partOfSpeech: "noun", translations: ["new beta meaning"], hint: null }],
      sentences: [
        { lookupId: "beta-2", meaning: 1, translation: "new beta" },
        { lookupId: "beta-1", meaning: 1, translation: "new beta" },
      ],
    });
    const stored = await db.query(
      `SELECT DISTINCT model_id, input_tokens, output_tokens FROM app.word_translations
WHERE trajectory_id = :t::uuid AND word_kindle_id <> 'en:alpha'`,
      { t: id },
    );
    expect(stored).toEqual([{ model_id: ARN, input_tokens: 1200, output_tokens: 300 }]);

    // The Lambda handler reports only the messages to deliver again, and drops one it cannot read.
    const second = await trajectory("s2");
    const other = await start(second.id, { scope: "all" });
    const body = (word: string) => JSON.stringify(other.message(word));
    const partly = fakeModel((call) =>
      call.word === "beta" ? Promise.reject(new Error("the model failed")) : Promise.resolve(answer("new", call)),
    );
    lambdaClient = partly.client;
    expect(await handler(sqsEvent([body("alpha"), "not json", '{"runId":"x"}', body("beta")]))).toEqual({
      batchItemFailures: [{ itemIdentifier: "m3" }],
    });
    expect(partly.calls.map((c) => c.word).sort()).toEqual(["alpha", "beta"]);
    expect(partly.calls[0]?.command.input.modelId).toBe(ARN);
    const pending = { alpha: "translated", beta: "pending", delta: "pending", gamma: "pending" };
    expect(await states(other.run.id)).toEqual(pending);

    // So does a database error. The word and its translation are stored together or not at all.
    lambdaClient = answering("new").client;
    for (const refuse of [() => true, (sql: string) => sql.includes("INSERT INTO app.word_translations")]) {
      lambdaDb = refusing(db, refuse);
      expect(await handler(sqsEvent([body("beta")]))).toEqual({ batchItemFailures: [{ itemIdentifier: "m0" }] });
      expect(await states(other.run.id)).toEqual(pending);
      expect(await lemmas(second.id)).toEqual({ alpha: "new alpha" });
    }

    // Delivered again, the words are translated and the run ends.
    lambdaDb = undefined;
    for (const word of ["beta", "delta", "gamma"]) {
      expect(await handler(sqsEvent([body(word)], 2))).toEqual({ batchItemFailures: [] });
    }
    const done = await latest(second.id);
    expect(done).toMatchObject({ id: other.run.id, translated: 4, failed: 0 });
    expect(done.endedAt).toEqual(expect.any(Number));
  });

  it("Scenario: Words of a later upload are not added to a run", async () => {
    const { id } = await trajectory("s1");
    await translated(id, "alpha");
    const { run, words, message } = await start(id, { scope: "all" });
    expect(words).toEqual(FOUR);
    const model = answering("new");

    expect(await deliver(model.translator, message("alpha"))).toBe("done");
    await upload(id, [...FOUR, "epsilon"]);
    // Even a message naming the new word translates nothing: the run does not hold it.
    expect(await deliver(model.translator, { runId: run.id, wordId: "en:epsilon" })).toBe("done");
    for (const word of ["beta", "delta", "gamma"]) {
      expect(await deliver(model.translator, message(word))).toBe("done");
    }

    const ended = await latest(id);
    expect(ended).toMatchObject({ id: run.id, total: 4, translated: 4, failed: 0 });
    expect(ended.endedAt).toEqual(expect.any(Number));
    expect(Object.keys(await states(run.id)).sort()).toEqual(FOUR);
    expect(model.calls.map((c) => c.word)).toEqual(FOUR);
    expect(await lemmas(id)).toEqual({ alpha: "new alpha", beta: "new beta", delta: "new delta", gamma: "new gamma" });
  });

  it("Scenario: Redelivered finished word makes no model call", async () => {
    const { id } = await trajectory("s1");
    const { run, message } = await start(id, { scope: "all" });
    const first = answering("first");
    expect(await deliver(first.translator, message("alpha"))).toBe("done");
    const before = await latest(id);
    expect(before).toMatchObject({ translated: 1, failed: 0, endedAt: null });

    const again = answering("again");
    expect(await deliver(again.translator, message("alpha"), 2)).toBe("done");
    lambdaClient = again.client;
    expect(await handler(sqsEvent([JSON.stringify(message("alpha"))], 3))).toEqual({ batchItemFailures: [] });
    expect(again.calls).toHaveLength(0);
    expect(await latest(id)).toEqual(before);
    expect(await lemmas(id)).toEqual({ alpha: "first alpha" });

    // Two deliveries of an unfinished word at once: the one that finishes second changes nothing.
    const slow = held("slow");
    const fast = held("fast");
    const slowWork = deliver(slow.translator, message("beta"));
    await slow.calledBy(slowWork);
    const fastWork = deliver(fast.translator, message("beta"), 2);
    await fast.calledBy(fastWork);
    fast.release();
    expect(await fastWork).toBe("done");
    slow.release();
    expect(await slowWork).toBe("done");
    expect(await latest(id)).toMatchObject({ translated: 2, failed: 0, endedAt: null });
    expect(await lemmas(id)).toEqual({ alpha: "first alpha", beta: "fast beta" });

    // A word that failed in its run is finished too, here by the run's closing during its call.
    const late = held("late");
    const lateWork = deliver(late.translator, message("delta"));
    await late.calledBy(lateWork);
    const closed = await latest(id, TRANSLATION_RUN_STALE_MS + 60_000);
    expect(closed).toMatchObject({ id: run.id, translated: 2, failed: 2 });
    expect(closed.endedAt).toEqual(expect.any(Number));
    late.release();
    expect(await lateWork).toBe("done");
    for (const word of FOUR) expect(await deliver(again.translator, message(word), 2)).toBe("done");
    expect(again.calls).toHaveLength(0);
    expect(await latest(id)).toEqual(closed);
    expect(await lemmas(id)).toEqual({ alpha: "first alpha", beta: "fast beta" });
  });

  it("Scenario: Words of a deleted trajectory are dropped", async () => {
    const { id, userId } = await trajectory("s1");
    const { message } = await start(id, { scope: "all" });
    const kept = await trajectory("s2");
    const other = await start(kept.id, { scope: "all" });

    // One word is with the model when the trajectory goes; the others are still queued.
    const busy = held("late");
    const work = deliver(busy.translator, message("alpha"));
    await busy.calledBy(work);
    expect(await deleteTrajectory(db, userId, id)).toBe(true);
    busy.release();
    expect(await work).toBe("done");

    const model = answering("new");
    expect(await deliver(model.translator, message("beta"))).toBe("done");
    lambdaClient = model.client;
    const bodies = ["delta", "gamma"].map((word) => JSON.stringify(message(word)));
    expect(await handler(sqsEvent(bodies))).toEqual({ batchItemFailures: [] });
    expect(model.calls).toHaveLength(0);
    expect(await count("word_translations")).toBe(0);
    // Only the other trajectory's run is left, untouched, and its same words are translated.
    expect(await count("translation_runs")).toBe(1);
    expect(await count("translation_run_words")).toBe(4);
    expect(await latest(kept.id)).toEqual(other.run);
    expect(await deliver(model.translator, other.message("beta"))).toBe("done");
    expect(await lemmas(kept.id)).toEqual({ beta: "new beta" });
  });

  it("Scenario: Last stored translation wins", async () => {
    const { id } = await trajectory("s1");
    await translated(id, "alpha");
    await translated(id, "beta");
    const { message } = await start(id, { scope: "all" });
    const request = async (translator: Translator, word: string): Promise<string | undefined> => {
      const res = await handleBrowse(
        db,
        { sub: "s1" },
        {
          routeKey: "POST /trajectories/{id}/words/{wordId}/translation",
          rawPath: `/trajectories/${id}/words/${encodeURIComponent(`en:${word}`)}/translation`,
          rawQueryString: "",
          id,
          body: JSON.stringify({ again: true }),
        },
        translator,
      );
      expect(res.statusCode).toBe(200);
      return WordTranslationResponse.parse(JSON.parse(res.body)).translation?.lemma;
    };

    // Both are with the model at once; `runLast` says whose answer is stored last.
    for (const [word, runLast] of [["alpha", true], ["beta", false]] as const) {
      const run = held("run");
      const asked = held("request");
      const runWork = deliver(run.translator, message(word));
      await run.calledBy(runWork);
      const askedWork = request(asked.translator, word);
      await asked.calledBy(askedWork);
      expect((await lemmas(id))[word]).toBe(`old ${word}`);

      if (runLast) {
        asked.release();
        expect(await askedWork).toBe(`request ${word}`);
        expect((await lemmas(id))[word]).toBe(`request ${word}`);
        run.release();
        expect(await runWork).toBe("done");
      } else {
        run.release();
        expect(await runWork).toBe("done");
        expect((await lemmas(id))[word]).toBe(`run ${word}`);
        asked.release();
        expect(await askedWork).toBe(`request ${word}`);
      }
    }

    expect(await lemmas(id)).toEqual({ alpha: "run alpha", beta: "request beta" });
    expect(await count("word_translations")).toBe(2);
    // The run counts both words as translated, whichever translation stayed.
    expect(await latest(id)).toMatchObject({ total: 4, translated: 2, failed: 0, endedAt: null });

    // A failed try stores nothing, so the last stored translation stays and the word is tried again.
    await translated(id, "gamma");
    expect(await deliver(failing().translator, message("gamma"))).toBe("retry");
    expect((await lemmas(id))["gamma"]).toBe("old gamma");
    expect(await latest(id)).toMatchObject({ translated: 2, failed: 0, endedAt: null });
  });
});
