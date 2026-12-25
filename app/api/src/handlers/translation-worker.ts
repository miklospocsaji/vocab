import type { SQSBatchResponse, SQSEvent } from "aws-lambda";

// The worker Lambda of translation runs (change add-translate-many-words-at-once-and).

export function handler(_event: SQSEvent): Promise<SQSBatchResponse> {
  return Promise.reject(new Error("not implemented"));
}
