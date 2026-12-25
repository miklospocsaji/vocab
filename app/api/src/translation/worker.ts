import type { TranslationRunMessage } from "@vocab/contracts";
import type { Db } from "../db/db.ts";
import type { Translator } from "../handlers/browse.ts";

// Translation runs, the worker's side (change add-translate-many-words-at-once-and).

export function processRunWord(
  _db: Db,
  _translator: Translator,
  _message: TranslationRunMessage,
  _delivery: { receiveCount: number; maxReceives: number },
  _now?: number,
): Promise<"done" | "retry"> {
  return Promise.reject(new Error("not implemented"));
}
