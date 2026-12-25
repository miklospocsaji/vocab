import { SQSClient } from "@aws-sdk/client-sqs";
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import {
  BROWSE_MESSAGES,
  StartTranslationRunRequest,
  TRANSLATION_MESSAGES,
  TRANSLATION_RUN_MESSAGES,
  TranslateWordRequest,
  TranslationRunResponse,
  WordTranslationResponse,
  TrajectoryDetailResponse,
  WORDS_PAGE_SIZE,
  WordLookupsQuery,
  WordLookupsResponse,
  WordPageResponse,
  WordsQuery,
} from "@vocab/contracts";
import { countWords, getTrajectoryDetail, listWordLookups, listWords } from "../browse.ts";
import { createDataApiDb, dataApiConfigFromEnv } from "../db/data-api.ts";
import type { Db } from "../db/db.ts";
import { getOwnTrajectory } from "../uploads.ts";
import { callModel, createBedrockClient } from "../translation/translate.ts";
import type { ConverseClient } from "../translation/translate.ts";
import { getLatestRun, startRun } from "../translation/runs.ts";
import type { QueueSender } from "../translation/runs.ts";
import {
  findWord,
  getTranslation,
  insertTranslation,
  listSentencesToSend,
  replaceTranslation,
} from "../translation/store.ts";
import type { TranslationRow } from "../translation/store.ts";

export interface Translator {
  readonly client: ConverseClient;
  readonly modelArn: string;
}

/** Where a translation run's words are queued. */
export interface RunQueue {
  readonly sender: QueueSender;
  readonly url: string;
}

// Browse routes (change add-browse-a-trajectory-s-words).

export interface BrowseResult {
  readonly statusCode: number;
  readonly headers: Record<string, string>;
  readonly body: string;
}

const HEADERS = { "content-type": "application/json", "cache-control": "no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(statusCode: number, value: unknown): BrowseResult {
  return { statusCode, headers: HEADERS, body: JSON.stringify(value) };
}

function error(statusCode: number, message: string): BrowseResult {
  return json(statusCode, { message });
}

function parseBody(body: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(body) as unknown };
  } catch {
    return { ok: false };
  }
}

export interface BrowseRequest {
  routeKey: string;
  rawPath: string;
  rawQueryString: string;
  id?: string;
  body?: string;
}

export async function handleBrowse(
  db: Db,
  caller: { sub: string },
  request: BrowseRequest,
  translator?: Translator,
  queue?: RunQueue,
): Promise<BrowseResult> {
  try {
    const { id } = request;
    if (id === undefined || !UUID.test(id)) return error(404, BROWSE_MESSAGES.trajectoryNotFound);
    const trajectory = await getOwnTrajectory(db, caller.sub, id);
    if (trajectory === undefined) return error(404, BROWSE_MESSAGES.trajectoryNotFound);
    if (request.routeKey === "GET /trajectories/{id}") {
      return json(200, TrajectoryDetailResponse.parse(await getTrajectoryDetail(db, trajectory)));
    }
    if (request.routeKey === "GET /trajectories/{id}/words") {
      const raw: Record<string, string> = {};
      for (const [key, value] of new URLSearchParams(request.rawQueryString)) raw[key] = value;
      const parsed = WordsQuery.safeParse(raw);
      if (!parsed.success) return error(400, parsed.error.issues[0]?.message ?? "Invalid query");
      const query = parsed.data;
      const { total, translated } = await countWords(db, trajectory.id, query.book ?? null);
      if (query.page > Math.max(1, Math.ceil(total / WORDS_PAGE_SIZE))) {
        return error(400, BROWSE_MESSAGES.pagePastEnd);
      }
      const words = await listWords(db, trajectory.id, query);
      return json(200, WordPageResponse.parse({ words, total, translatedCount: translated, page: query.page }));
    }
    if (request.routeKey === "GET /trajectories/{id}/words/{wordId}/lookups") {
      const match = /\/words\/([^/]+)\/lookups$/.exec(request.rawPath);
      if (match?.[1] === undefined) return error(404, BROWSE_MESSAGES.wordNotFound);
      let wordId: string;
      try {
        wordId = decodeURIComponent(match[1]);
      } catch {
        return error(404, BROWSE_MESSAGES.wordNotFound);
      }
      const raw: Record<string, string> = {};
      for (const [key, value] of new URLSearchParams(request.rawQueryString)) raw[key] = value;
      const parsed = WordLookupsQuery.safeParse(raw);
      if (!parsed.success) return error(400, parsed.error.issues[0]?.message ?? "Invalid query");
      const lookups = await listWordLookups(db, trajectory.id, wordId, parsed.data.book ?? null);
      if (lookups === undefined) return error(404, BROWSE_MESSAGES.wordNotFound);
      return json(200, WordLookupsResponse.parse({ lookups }));
    }
    if (
      request.routeKey === "GET /trajectories/{id}/words/{wordId}/translation" ||
      request.routeKey === "POST /trajectories/{id}/words/{wordId}/translation"
    ) {
      const match = /\/words\/([^/]+)\/translation$/.exec(request.rawPath);
      if (match?.[1] === undefined) return error(404, TRANSLATION_MESSAGES.wordNotFound);
      let wordId: string;
      try {
        wordId = decodeURIComponent(match[1]);
      } catch {
        return error(404, TRANSLATION_MESSAGES.wordNotFound);
      }
      const word = await findWord(db, trajectory.id, wordId);
      if (word === undefined) return error(404, TRANSLATION_MESSAGES.wordNotFound);
      if (request.routeKey.startsWith("GET ")) {
        const stored = await getTranslation(db, trajectory.id, wordId);
        return json(200, WordTranslationResponse.parse({ translation: stored ?? null }));
      }
      // The body is optional; an empty one is `{}`.
      const raw = parseBody(request.body === undefined || request.body === "" ? "{}" : request.body);
      if (!raw.ok) return error(400, "The request body must be JSON");
      const parsed = TranslateWordRequest.safeParse(raw.value);
      if (!parsed.success) return error(400, parsed.error.issues[0]?.message ?? "Invalid request");
      const again = parsed.data.again === true;
      if (!again) {
        const stored = await getTranslation(db, trajectory.id, wordId);
        if (stored !== undefined) return json(200, WordTranslationResponse.parse({ translation: stored }));
      }
      if (translator === undefined) {
        console.error("TRANSLATION_MODEL_ARN is not set");
        return error(500, "internal error");
      }
      const sent = await listSentencesToSend(db, trajectory.id, wordId);
      const result = await callModel(
        translator.client,
        translator.modelArn,
        trajectory.foreignLanguage,
        trajectory.ownLanguage,
        word.word ?? "",
        sent.map((s) => s.sentence),
      );
      if ("kind" in result) {
        return result.kind === "timeout"
          ? error(504, TRANSLATION_MESSAGES.timedOut)
          : error(502, TRANSLATION_MESSAGES.failed);
      }
      const { answer } = result;
      const row: TranslationRow = {
        trajectoryId: trajectory.id,
        wordId,
        lemma: answer.lemma,
        meanings: answer.meanings,
        sentences: answer.sentences.map((a, i) => ({
          lookupId: sent[i]?.lookupId ?? "",
          meaning: a.meaning,
          translation: a.translation,
        })),
        modelId: translator.modelArn,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
      };
      const final = again
        ? await replaceTranslation(db, row)
        : ((await insertTranslation(db, row)) ?? (await getTranslation(db, trajectory.id, wordId)));
      return json(200, WordTranslationResponse.parse({ translation: final ?? null }));
    }
    if (request.routeKey === "GET /trajectories/{id}/translation-run") {
      const run = await getLatestRun(db, trajectory.id);
      return json(200, TranslationRunResponse.parse({ run: run ?? null }));
    }
    if (request.routeKey === "POST /trajectories/{id}/translation-run") {
      const raw = parseBody(request.body ?? "");
      if (!raw.ok) return error(400, TRANSLATION_RUN_MESSAGES.invalidRequest);
      const parsed = StartTranslationRunRequest.safeParse(raw.value);
      if (!parsed.success) {
        // The contract's fixed messages: the selection limit has its own, all else is invalid.
        const { tooManySelected, invalidRequest } = TRANSLATION_RUN_MESSAGES;
        const tooMany = parsed.error.issues.some((issue) => issue.message === tooManySelected);
        return error(400, tooMany ? tooManySelected : invalidRequest);
      }
      if (queue === undefined) {
        console.error("TRANSLATION_QUEUE_URL is not set");
        return error(500, "internal error");
      }
      const result = await startRun(db, queue.sender, queue.url, trajectory.id, parsed.data);
      if ("error" in result) return error(result.error, result.message);
      return json(201, TranslationRunResponse.parse({ run: result.run }));
    }
    return error(404, BROWSE_MESSAGES.trajectoryNotFound);
  } catch (cause) {
    console.error("Unexpected error", cause);
    return error(500, "internal error");
  }
}

// Built once per container, on the first request.
let db: Db | undefined;
let translatorInstance: Translator | undefined;
let queueInstance: RunQueue | undefined;

export async function handler(event: APIGatewayProxyEventV2WithJWTAuthorizer): Promise<BrowseResult> {
  db ??= createDataApiDb(dataApiConfigFromEnv(process.env));
  const sub = event.requestContext.authorizer.jwt.claims["sub"];
  if (typeof sub !== "string" || sub === "") return error(500, "internal error");
  const request: BrowseRequest = {
    routeKey: event.routeKey,
    rawPath: event.rawPath,
    rawQueryString: event.rawQueryString,
  };
  const id = event.pathParameters?.["id"];
  if (id !== undefined) request.id = id;
  if (event.body !== undefined) {
    request.body = event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body;
  }
  const modelArn = process.env["TRANSLATION_MODEL_ARN"];
  if (translatorInstance === undefined && modelArn !== undefined && modelArn !== "") {
    translatorInstance = { client: createBedrockClient(), modelArn };
  }
  const queueUrl = process.env["TRANSLATION_QUEUE_URL"];
  if (queueInstance === undefined && queueUrl !== undefined && queueUrl !== "") {
    queueInstance = { sender: new SQSClient({ region: "eu-central-1" }), url: queueUrl };
  }
  return handleBrowse(db, { sub }, request, translatorInstance, queueInstance);
}
