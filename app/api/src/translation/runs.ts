import type { TranslationRun } from "@vocab/contracts";
import type { Db } from "../db/db.ts";

// Translation runs, the API's side (change add-translate-many-words-at-once-and).

/**
 * The trajectory's newest run with its counts, or undefined when it never had one. A run with no
 * progress for `TRANSLATION_RUN_STALE_MS` before `now` (epoch milliseconds) is closed first: its
 * pending words count as failed.
 */
export function getLatestRun(_db: Db, _trajectoryId: string, _now?: number): Promise<TranslationRun | undefined> {
  return Promise.reject(new Error("not implemented"));
}
