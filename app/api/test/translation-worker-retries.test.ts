import { PGlite } from "@electric-sql/pglite";
import { ThrottlingException } from "@aws-sdk/client-bedrock-runtime";
import type { ConverseCommandOutput } from "@aws-sdk/client-bedrock-runtime";
import type { SQSEvent } from "aws-lambda";
import { ApiErrorResponse, TRANSLATION_MESSAGES, TRANSLATION_RUN_STALE_MS, TranslationRunMessage } from "@vocab/contracts";
import type { StartTranslationRunRequest, TranslationRun, WordTranslation } from "@vocab/contracts";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/db/db.ts";
import { createPgliteDb } from "../src/db/pglite.ts";
import { handleBrowse } from "../src/handlers/browse.ts";
import type { Translator } from "../src/handlers/browse.ts";
import { handler } from "../src/handlers/translation-worker.ts";
import { migrate } from "../src/migrate.ts";
import { migrations } from "../src/migrations/index.ts";
import { getLatestRun, startRun } from "../src/translation/runs.ts";
import type { QueueSender } from "../src/translation/runs.ts";
import { getTranslation, replaceTranslation } from "../src/translation/store.ts";
import { callModel } from "../src/translation/translate.ts";
import type { ConverseClient } from "../src/translation/translate.ts";
import { processRunWord } from "../src/translation/worker.ts";
import { storeUpload } from "../src/uploads.ts";

const ARN = "arn:aws:bedrock:eu-central-1:123456789012:inference-profile/new-model";
const OLD_ARN = "arn:aws:bedrock:eu-central-1:123456789012:inference-profile/old-model";
const FOUR = ["alpha", "beta", "delta", "gamma"];
const MAX_RECEIVES = 10;

let pglite: PGlite;
let db: Db;
/** What the Lambda `handler` calls; `processRunWord` gets its client as an argument. */
let lambdaClient: ConverseClient | undefined;

// `handler` may keep its database and client for the life of the container, so both look up the
// current ones on each call.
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
  vi.stubEnv("TRANSLATION_MODEL_ARN", ARN);
  vi.stubEnv("MAX_RECEIVES", String(MAX_RECEIVES));
  await db.query("TRUNCATE app.users CASCADE");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  lambdaClient = undefined;
});

/** A new user's `en` → `hu` trajectory with the words of `FOUR`, each with one sentence. */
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
  const id = t[0]?.id ?? "";
  await storeUpload(db, id, {
    books: [{ id: "b", title: "Book", authors: null, language: "en" }],
    words: FOUR.map((word) => ({ id: `en:${word}`, word, stem: word, language: "en" })),
    lookups: FOUR.map((word) => ({
      id: `${word}-1`,
      wordId: `en:${word}`,
      bookId: "b",
      usage: `One ${word}.`,
      timestamp: 1,
    })),
    lookupsSkipped: 0,
  });
  return id;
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

type Started = {
  run: TranslationRun;
  /** The queued words, sorted. */
  words: string[];
  message: (word: string) => TranslationRunMessage;
};

async function start(trajectoryId: string, request: StartTranslationRunRequest): Promise<Started> {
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

/** What the model does on one call: `unusable` is an answer the checks refuse, `silent` never answers. */
type Step = "ok" | "fail" | "unusable" | "throttle" | "silent";

function respond(step: Step, word: string, sentences: number): Promise<ConverseCommandOutput> {
  if (step === "silent") return new Promise(() => undefined);
  if (step === "fail") return Promise.reject(new Error("the model failed"));
  if (step === "throttle") {
    return Promise.reject(new ThrottlingException({ message: "Too many requests", $metadata: {} }));
  }
  const valid = JSON.stringify({
    lemma: `new ${word}`,
    meanings: [{ partOfSpeech: "noun", translations: ["új"] }],
    sentences: Array.from({ length: sentences }, (_, i) => ({ sentence: i + 1, meaning: 1, translation: "új" })),
  });
  return Promise.resolve({
    output: { message: { role: "assistant", content: [{ text: step === "ok" ? valid : "I cannot help." }] } },
    stopReason: "end_turn",
    usage: { inputTokens: 1200, outputTokens: 300, totalTokens: 1500 },
    $metadata: {},
  } as ConverseCommandOutput);
}

/**
 * A stand-in for the Bedrock client. Each call for a word takes the next step of its list, and the
 * last one is repeated; a word without a list is answered. `calls` holds the word of each call.
 */
function fakeModel(steps: Record<string, Step[]> = {}) {
  const calls: string[] = [];
  const callsFor = (word: string) => calls.filter((w) => w === word).length;
  const client: ConverseClient = {
    send(command) {
      const text = command.input.messages?.[0]?.content?.[0]?.text ?? "";
      const asked = JSON.parse(text) as { word: string; sentences: unknown[] };
      const list = steps[asked.word] ?? ["ok"];
      const step = list[Math.min(callsFor(asked.word), list.length - 1)] ?? "ok";
      calls.push(asked.word);
      return respond(step, asked.word, asked.sentences.length);
    },
  };
  return { calls, callsFor, client, translator: { client, modelArn: ARN } satisfies Translator };
}

const deliver = (translator: Translator, message: TranslationRunMessage, receiveCount: number) =>
  processRunWord(db, translator, message, { receiveCount, maxReceives: MAX_RECEIVES });

/**
 * Delivers the messages as the queue does: one to be tried again goes to the back, and one received
 * `MAX_RECEIVES` times goes to the dead-letter queue. Returns the words that ended there.
 */
async function drain(translator: Translator, started: Started, words: string[]): Promise<string[]> {
  const queue = words.map((word) => ({ word, receiveCount: 1 }));
  const dead: string[] = [];
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    const { word, receiveCount } = next;
    if ((await deliver(translator, started.message(word), receiveCount)) === "done") continue;
    if (receiveCount === MAX_RECEIVES) dead.push(word);
    else queue.push({ word, receiveCount: receiveCount + 1 });
  }
  return dead;
}

function sqsEvent(message: TranslationRunMessage, receiveCount: number): SQSEvent {
  return {
    Records: [
      {
        messageId: "m0",
        receiptHandle: "r0",
        body: JSON.stringify(message),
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
      },
    ],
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

/** The state and the counted tries of a word in a run. */
async function progress(runId: string, word: string): Promise<{ state: string; tries: number } | undefined> {
  const rows = await db.query<{ state: string; tries: number }>(
    "SELECT state, tries FROM app.translation_run_words WHERE run_id = :r::uuid AND word_kindle_id = :w",
    { r: runId, w: `en:${word}` },
  );
  return rows[0];
}

const ENDED = expect.any(Number) as number;

// The red gate counts a failing test only under a scenario's title, so the further cases of a
// scenario (a timeout, the last delivery, the Lambda event) are steps of its one test.
describe("the translation worker's retries", () => {
  it("Scenario: Word failing three tries counts as failed", async () => {
    const id = await trajectory("s1");
    const old = await translated(id, "beta");
    const started = await start(id, { scope: "all" });
    // A refused call and an answer that fails the checks are both failed tries.
    const model = fakeModel({ beta: ["fail", "unusable", "fail"] });

    expect(await drain(model.translator, started, FOUR)).toEqual([]);
    expect(model.callsFor("beta")).toBe(3);
    expect(model.calls).toHaveLength(6);
    // The failed word finished last, and still ended the run.
    expect(await latest(id)).toMatchObject({ id: started.run.id, total: 4, translated: 3, failed: 1, endedAt: ENDED });
    expect(await getTranslation(db, id, "en:beta")).toEqual(old);
    expect(await lemmas(id)).toEqual({ alpha: "new alpha", beta: "old beta", delta: "new delta", gamma: "new gamma" });

    // Delivered once more, the failed word is finished: no call, and it is not counted again.
    expect(await deliver(model.translator, started.message("beta"), 4)).toBe("done");
    expect(model.callsFor("beta")).toBe(3);
    expect(await latest(id)).toMatchObject({ translated: 3, failed: 1 });
  });

  it("Scenario: Word succeeding on its second try counts as translated", async () => {
    const id = await trajectory("s1");
    const started = await start(id, { scope: "all" });
    const runId = started.run.id;
    const model = fakeModel({ alpha: ["fail", "ok"], beta: ["silent", "ok"] });

    expect(await deliver(model.translator, started.message("alpha"), 1)).toBe("retry");
    expect(await progress(runId, "alpha")).toEqual({ state: "pending", tries: 1 });
    expect(await latest(id)).toMatchObject({ translated: 0, failed: 0, endedAt: null });
    expect(await deliver(model.translator, started.message("alpha"), 2)).toBe("done");
    expect(model.callsFor("alpha")).toBe(2);
    expect(await latest(id)).toMatchObject({ translated: 1, failed: 0, endedAt: null });
    expect(await lemmas(id)).toEqual({ alpha: "new alpha" });

    // A call that times out is a failed try too.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const silent = deliver(model.translator, started.message("beta"), 1);
    for (let i = 0; i < 2000 && model.callsFor("beta") === 0; i++) await new Promise((r) => setImmediate(r));
    expect(model.callsFor("beta")).toBe(1);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await silent).toBe("retry");
    vi.useRealTimers();
    expect(await progress(runId, "beta")).toEqual({ state: "pending", tries: 1 });
    expect(await deliver(model.translator, started.message("beta"), 2)).toBe("done");
    expect(await latest(id)).toMatchObject({ translated: 2, failed: 0, endedAt: null });

    // A duplicate delivery whose call fails after the word was translated does not fail the word,
    // even on the last delivery.
    const answers = fakeModel();
    const late: ConverseClient = {
      async send() {
        expect(await deliver(answers.translator, started.message("delta"), 2)).toBe("done");
        throw new Error("the model failed");
      },
    };
    expect(await deliver({ client: late, modelArn: ARN }, started.message("delta"), MAX_RECEIVES)).toBe("done");
    expect(answers.callsFor("delta")).toBe(1);
    expect(await latest(id)).toMatchObject({ translated: 3, failed: 0, endedAt: null });

    // The last word ends the run on its second try.
    const last = fakeModel({ gamma: ["fail", "ok"] });
    expect(await drain(last.translator, started, ["gamma"])).toEqual([]);
    expect(last.callsFor("gamma")).toBe(2);
    expect(await latest(id)).toMatchObject({ id: runId, total: 4, translated: 4, failed: 0, endedAt: ENDED });
  });

  it("Scenario: Throttled call is tried again later", async () => {
    const id = await trajectory("s1");
    const started = await start(id, { scope: "selected", wordIds: ["en:alpha", "en:beta"] });
    const model = fakeModel({ alpha: ["throttle", "ok"], beta: ["throttle"] });

    expect(await deliver(model.translator, started.message("alpha"), 1)).toBe("retry");
    expect(await latest(id)).toMatchObject({ translated: 0, failed: 0, endedAt: null });
    // One model call per delivery: the call is repeated later, not at once.
    expect(model.callsFor("alpha")).toBe(1);
    expect(await deliver(model.translator, started.message("alpha"), 2)).toBe("done");
    expect(model.callsFor("alpha")).toBe(2);
    expect(await latest(id)).toMatchObject({ translated: 1, failed: 0, endedAt: null });
    expect(await lemmas(id)).toEqual({ alpha: "new alpha" });

    // A word still throttled on its last delivery counts as failed, or its run would not end.
    lambdaClient = model.client;
    expect(await handler(sqsEvent(started.message("beta"), MAX_RECEIVES - 1))).toEqual({
      batchItemFailures: [{ itemIdentifier: "m0" }],
    });
    expect(await latest(id)).toMatchObject({ translated: 1, failed: 0, endedAt: null });
    expect(await handler(sqsEvent(started.message("beta"), MAX_RECEIVES))).toEqual({ batchItemFailures: [] });
    expect(await latest(id)).toMatchObject({ total: 2, translated: 1, failed: 1, endedAt: ENDED });

    // The shared call tells a throttle from a failure; the single-word route answers both with 502.
    const ask = (step: Step) => callModel(fakeModel({ word: [step] }).client, ARN, "en", "hu", "word", ["A word."]);
    expect(await ask("throttle")).toEqual({ kind: "throttled" });
    expect(await ask("fail")).toMatchObject({ kind: "failed" });
    const res = await handleBrowse(
      db,
      { sub: "s1" },
      {
        routeKey: "POST /trajectories/{id}/words/{wordId}/translation",
        rawPath: `/trajectories/${id}/words/${encodeURIComponent("en:beta")}/translation`,
        rawQueryString: "",
        id,
      },
      model.translator,
    );
    expect(res.statusCode).toBe(502);
    expect(ApiErrorResponse.parse(JSON.parse(res.body)).message).toBe(TRANSLATION_MESSAGES.failed);
  });

  it("Scenario: Throttled calls do not use up the tries", async () => {
    const id = await trajectory("s1");
    const started = await start(id, { scope: "selected", wordIds: ["en:alpha", "en:beta"] });
    const throttled: Step[] = ["throttle", "throttle", "throttle"];
    const model = fakeModel({
      alpha: [...throttled, "fail", "fail", "ok"],
      beta: [...throttled, "fail", "throttle", "fail", "fail", "ok"],
    });

    const tries: (number | undefined)[] = [];
    for (let receive = 1; receive <= 5; receive++) {
      expect(await deliver(model.translator, started.message("alpha"), receive)).toBe("retry");
      tries.push((await progress(started.run.id, "alpha"))?.tries);
    }
    expect(tries).toEqual([0, 0, 0, 1, 2]);
    expect(await deliver(model.translator, started.message("alpha"), 6)).toBe("done");
    expect(model.callsFor("alpha")).toBe(6);
    expect(await latest(id)).toMatchObject({ translated: 1, failed: 0, endedAt: null });
    expect(await lemmas(id)).toEqual({ alpha: "new alpha" });

    // The failed tries still count, also with a throttled call between them: the third one is the last.
    expect(await drain(model.translator, started, ["beta"])).toEqual([]);
    expect(model.callsFor("beta")).toBe(7);
    expect(await latest(id)).toMatchObject({ total: 2, translated: 1, failed: 1, endedAt: ENDED });
  });

  it("Scenario: Failed word without a translation stays missing", async () => {
    const id = await trajectory("s1");
    await translated(id, "alpha");
    const first = await start(id, { scope: "missing" });
    expect(first.words).toEqual(["beta", "delta", "gamma"]);
    const model = fakeModel({ beta: ["fail", "fail", "fail", "fail", "ok"] });

    expect(await deliver(model.translator, first.message("beta"), 1)).toBe("retry");
    expect(await deliver(model.translator, first.message("beta"), 2)).toBe("retry");
    // A failed word is progress: the run is not stale 14 minutes after it, however old it is.
    await db.query(
      "UPDATE app.translation_runs SET progressed_at = now() - interval '14 minutes' WHERE id = :r::uuid",
      { r: first.run.id },
    );
    expect(await deliver(model.translator, first.message("beta"), 3)).toBe("done");
    const running = await latest(id, TRANSLATION_RUN_STALE_MS - 60_000);
    expect(running).toMatchObject({ translated: 0, failed: 1, endedAt: null });

    // It does not stop the run, which the other words end.
    expect(await drain(model.translator, first, ["delta", "gamma"])).toEqual([]);
    expect(await latest(id)).toMatchObject({ total: 3, translated: 2, failed: 1, endedAt: ENDED });
    expect(await lemmas(id)).toEqual({ alpha: "old alpha", delta: "new delta", gamma: "new gamma" });

    const second = await start(id, { scope: "missing" });
    expect(second.words).toEqual(["beta"]);
    expect(second.run).toMatchObject({ total: 1, translated: 0, failed: 0, endedAt: null });

    // The new run gives the word its own three tries.
    expect(await drain(model.translator, second, ["beta"])).toEqual([]);
    expect(model.callsFor("beta")).toBe(5);
    expect(await latest(id)).toMatchObject({ id: second.run.id, translated: 1, failed: 0, endedAt: ENDED });
    expect((await lemmas(id))["beta"]).toBe("new beta");
  });
});
