import { PGlite } from "@electric-sql/pglite";
import { TRANSLATION_RUN_STALE_MS, TranslationRunResponse } from "@vocab/contracts";
import type { TranslationRun, TranslationRunScope } from "@vocab/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../src/db/db.ts";
import { createPgliteDb } from "../src/db/pglite.ts";
import { handleBrowse } from "../src/handlers/browse.ts";
import { migrate } from "../src/migrate.ts";
import { migrations } from "../src/migrations/index.ts";
import { getLatestRun } from "../src/translation/runs.ts";

const MINUTE = 60_000;

let pglite: PGlite;
let db: Db;
let trajectoryId = "";
let otherTrajectoryId = "";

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
  const users = await db.query<{ id: string }>(
    "INSERT INTO app.users (sub, email) VALUES ('s1', 's1@example.com') RETURNING id",
  );
  const userId = users[0]?.id ?? "";
  trajectoryId = await insertTrajectory(userId, "English", "en");
  otherTrajectoryId = await insertTrajectory(userId, "German", "de");
});

async function insertTrajectory(userId: string, name: string, foreignLanguage: string): Promise<string> {
  const rows = await db.query<{ id: string }>(
    `INSERT INTO app.trajectories (user_id, name, foreign_language, own_language)
     VALUES (:u::uuid, :name, :foreign, 'hu') RETURNING id`,
    { u: userId, name, foreign: foreignLanguage },
  );
  return rows[0]?.id ?? "";
}

interface RunData {
  scope?: TranslationRunScope;
  book?: string;
  total: number;
  translated: number;
  failed: number;
  /** Epoch milliseconds. */
  startedAt: number;
  /** Epoch milliseconds; the start when not given. */
  progressedAt?: number;
  /** Epoch milliseconds; unfinished when not given. */
  endedAt?: number;
}

const iso = (ms: number): string => new Date(ms).toISOString();

/** Stores a run of the words w1 to w<total>: the first are translated, the next failed, the rest pending. */
async function insertRun(trajectory: string, run: RunData): Promise<string> {
  return db.transaction(async (tx) => {
    await tx.query(
      `INSERT INTO app.trajectory_words (trajectory_id, kindle_id)
       SELECT :t::uuid, 'w' || n FROM generate_series(1, :total::int) AS n
       ON CONFLICT DO NOTHING`,
      { t: trajectory, total: run.total },
    );
    const rows = await tx.query<{ id: string }>(
      `INSERT INTO app.translation_runs
         (trajectory_id, scope, book_kindle_id, word_count, started_at, progressed_at, ended_at)
       VALUES (:t::uuid, :scope, :book, :total::int, :started::timestamptz, :progressed::timestamptz,
         :ended::timestamptz)
       RETURNING id`,
      {
        t: trajectory,
        scope: run.scope ?? "all",
        book: run.book ?? null,
        total: run.total,
        started: iso(run.startedAt),
        progressed: iso(run.progressedAt ?? run.startedAt),
        ended: run.endedAt === undefined ? null : iso(run.endedAt),
      },
    );
    const id = rows[0]?.id ?? "";
    await tx.query(
      `INSERT INTO app.translation_run_words (run_id, trajectory_id, word_kindle_id, state, had_translation)
       SELECT :r::uuid, :t::uuid, 'w' || n,
         CASE WHEN n <= :translated::int THEN 'translated' WHEN n <= :done::int THEN 'failed' ELSE 'pending' END,
         false
       FROM generate_series(1, :total::int) AS n`,
      { r: id, t: trajectory, total: run.total, translated: run.translated, done: run.translated + run.failed },
    );
    return id;
  });
}

/** Reads the run through the route; the answer is 200 and matches the contract. */
async function read(id: string): Promise<TranslationRun | null> {
  const res = await handleBrowse(
    db,
    { sub: "s1" },
    {
      routeKey: "GET /trajectories/{id}/translation-run",
      rawPath: `/trajectories/${id}/translation-run`,
      rawQueryString: "",
      id,
    },
  );
  expect(res.statusCode).toBe(200);
  return TranslationRunResponse.parse(JSON.parse(res.body)).run;
}

describe("reading a trajectory's translation run", () => {
  it("Scenario: Latest run is read with its counts", async () => {
    const now = Date.now();
    const startedAt = now - 5 * MINUTE;
    const id = await insertRun(trajectoryId, {
      scope: "missing",
      book: "book-1",
      total: 640,
      translated: 120,
      failed: 2,
      startedAt,
      progressedAt: now - 1_000,
    });
    // Stored after it, but started before it; and a newer run of another trajectory.
    await insertRun(trajectoryId, {
      total: 3,
      translated: 3,
      failed: 0,
      startedAt: now - 60 * MINUTE,
      endedAt: now - 50 * MINUTE,
    });
    const otherStartedAt = now - MINUTE;
    const other = await insertRun(otherTrajectoryId, { total: 4, translated: 1, failed: 1, startedAt: otherStartedAt });

    const expected = {
      id,
      scope: "missing",
      book: "book-1",
      total: 640,
      translated: 120,
      failed: 2,
      startedAt,
      endedAt: null,
    };
    expect(await read(trajectoryId)).toEqual(expected);
    expect(await getLatestRun(db, trajectoryId)).toEqual(expected);
    expect(await read(otherTrajectoryId)).toEqual({
      id: other,
      scope: "all",
      book: null,
      total: 4,
      translated: 1,
      failed: 1,
      startedAt: otherStartedAt,
      endedAt: null,
    });
  });

  it("Scenario: Trajectory without a run reads as none", async () => {
    // Another trajectory's run is not this one's.
    await insertRun(otherTrajectoryId, { total: 2, translated: 0, failed: 0, startedAt: Date.now() });

    expect(await read(trajectoryId)).toBeNull();
    expect(await getLatestRun(db, trajectoryId)).toBeUndefined();
  });

  // The queue tells nobody that it moved a message to the dead-letter queue, so the word stays
  // pending with no further progress; the run is then closed when it is read.
  it("Scenario: Word in the dead-letter queue counts as failed", async () => {
    const now = Date.now();
    // Started long ago, but its last progress is recent: it is not stale yet.
    const progressedAt = now - MINUTE;
    const startedAt = now - 60 * MINUTE;
    const id = await insertRun(trajectoryId, { total: 4, translated: 2, failed: 1, startedAt, progressedAt });
    const other = await insertRun(otherTrajectoryId, { total: 2, translated: 0, failed: 0, startedAt: now });

    const unfinished = { id, total: 4, translated: 2, failed: 1, startedAt, endedAt: null };
    expect(await read(trajectoryId)).toMatchObject(unfinished);
    const justBefore = progressedAt + TRANSLATION_RUN_STALE_MS - 1_000;
    expect(await getLatestRun(db, trajectoryId, justBefore)).toMatchObject(unfinished);

    const justAfter = progressedAt + TRANSLATION_RUN_STALE_MS + 1_000;
    const closed = await getLatestRun(db, trajectoryId, justAfter);
    expect(closed).toMatchObject({ id, total: 4, translated: 2, failed: 2, startedAt });
    expect(closed?.endedAt).toEqual(expect.any(Number));

    // Counted once: later reads give the same ended run.
    expect(await getLatestRun(db, trajectoryId, justAfter + 60 * MINUTE)).toEqual(closed);
    expect(await read(trajectoryId)).toEqual(closed);

    // Closing one trajectory's run leaves another's alone.
    expect(await read(otherTrajectoryId)).toMatchObject({ id: other, translated: 0, failed: 0, endedAt: null });

    // The route applies the rule by the real clock.
    const next = await insertRun(trajectoryId, {
      total: 3,
      translated: 2,
      failed: 0,
      startedAt: now - 20 * MINUTE,
      progressedAt: now - 16 * MINUTE,
    });
    const viaRoute = await read(trajectoryId);
    expect(viaRoute).toMatchObject({ id: next, total: 3, translated: 2, failed: 1 });
    expect(viaRoute?.endedAt).toEqual(expect.any(Number));
  });
});
