import type { SQSBatchResponse, SQSEvent } from "aws-lambda";
import { TranslationRunMessage } from "@vocab/contracts";
import { createDataApiDb, dataApiConfigFromEnv } from "../db/data-api.ts";
import type { Db } from "../db/db.ts";
import { createBedrockClient } from "../translation/translate.ts";
import { processRunWord } from "../translation/worker.ts";
import type { Translator } from "./browse.ts";

// The worker Lambda of translation runs (change add-translate-many-words-at-once-and).

interface Worker {
  readonly db: Db;
  readonly translator: Translator;
  /** The queue's `maxReceiveCount`: a message received this many times is on its last delivery. */
  readonly maxReceives: number;
}

function workerFromEnv(env: Record<string, string | undefined>): Worker {
  const modelArn = env["TRANSLATION_MODEL_ARN"];
  if (modelArn === undefined || modelArn === "") throw new Error("TRANSLATION_MODEL_ARN is not set");
  const maxReceives = Number(env["MAX_RECEIVES"]);
  if (!Number.isInteger(maxReceives) || maxReceives < 1) throw new Error("MAX_RECEIVES is not a positive integer");
  return {
    db: createDataApiDb(dataApiConfigFromEnv(env)),
    translator: { client: createBedrockClient(), modelArn },
    maxReceives,
  };
}

/** Undefined when the body is not a run message. */
function parseMessage(body: string): TranslationRunMessage | undefined {
  try {
    return TranslationRunMessage.parse(JSON.parse(body));
  } catch {
    return undefined;
  }
}

// Built once per container, on the first event.
let worker: Worker | undefined;

/** Reports the messages to deliver again; SQS deletes the others. */
export async function handler(event: SQSEvent): Promise<SQSBatchResponse> {
  worker ??= workerFromEnv(process.env);
  const { db, translator, maxReceives } = worker;
  const batchItemFailures: SQSBatchResponse["batchItemFailures"] = [];
  for (const record of event.Records) {
    const message = parseMessage(record.body);
    if (message === undefined) {
      // Delivering it again would not make it readable.
      console.error(JSON.stringify({ translationRun: "invalid message", messageId: record.messageId }));
      continue;
    }
    let outcome: "done" | "retry";
    try {
      const receiveCount = Number(record.attributes.ApproximateReceiveCount);
      outcome = await processRunWord(db, translator, message, { receiveCount, maxReceives });
    } catch (cause) {
      console.error("Unexpected error", cause);
      outcome = "retry";
    }
    if (outcome === "retry") batchItemFailures.push({ itemIdentifier: record.messageId });
  }
  return { batchItemFailures };
}
