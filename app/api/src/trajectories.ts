import { LANGUAGE_NAMES, Trajectory } from "@vocab/contracts";
import type { Language } from "@vocab/contracts";
import type { Db } from "./db/db.ts";

export interface Conflict {
  readonly kind: "conflict";
  readonly message: string;
}

export interface NotFound {
  readonly kind: "not-found";
}

const COLUMNS =
  "id, name, foreign_language, own_language, " +
  "to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') AS created_at";

type TrajectoryRow = {
  id: string;
  name: string;
  foreign_language: string;
  own_language: string;
  created_at: string;
};

function toTrajectory(row: TrajectoryRow): Trajectory {
  return Trajectory.parse({
    id: row.id,
    name: row.name,
    foreignLanguage: row.foreign_language,
    ownLanguage: row.own_language,
    createdAt: row.created_at,
  });
}

/** Matches a uniqueness violation by constraint name, in the error's field or its message. */
export function violated(error: unknown, constraint: string): boolean {
  if (typeof error !== "object" || error === null) return false;
  const fields = error as { constraint?: unknown; message?: unknown };
  if (fields.constraint === constraint) return true;
  return typeof fields.message === "string" && fields.message.includes(constraint);
}

function conflictOf(error: unknown, pair: string | undefined, name: string): Conflict | undefined {
  if (pair !== undefined && violated(error, "trajectories_user_pair_key")) {
    return { kind: "conflict", message: `You already have a trajectory from ${pair}` };
  }
  if (violated(error, "trajectories_user_name_key")) {
    return { kind: "conflict", message: `You already have a trajectory named ${name}` };
  }
  return undefined;
}

export async function listTrajectories(db: Db, userId: string): Promise<Trajectory[]> {
  const rows = await db.query<TrajectoryRow>(
    `SELECT ${COLUMNS} FROM app.trajectories WHERE user_id = :userId::uuid ORDER BY created_at, id`,
    { userId },
  );
  return rows.map(toTrajectory);
}

export async function createTrajectory(
  db: Db,
  userId: string,
  input: { foreignLanguage: Language; ownLanguage: Language; name: string },
): Promise<Trajectory | Conflict> {
  try {
    const rows = await db.query<TrajectoryRow>(
      "INSERT INTO app.trajectories (user_id, name, foreign_language, own_language) " +
        `VALUES (:userId::uuid, :name, :foreignLanguage, :ownLanguage) RETURNING ${COLUMNS}`,
      {
        userId,
        name: input.name,
        foreignLanguage: input.foreignLanguage,
        ownLanguage: input.ownLanguage,
      },
    );
    const row = rows[0];
    if (row === undefined) throw new Error("The insert returned no row");
    return toTrajectory(row);
  } catch (error) {
    const pair = `${LANGUAGE_NAMES[input.foreignLanguage]} to ${LANGUAGE_NAMES[input.ownLanguage]}`;
    const conflict = conflictOf(error, pair, input.name);
    if (conflict !== undefined) return conflict;
    throw error;
  }
}

export async function renameTrajectory(
  db: Db,
  userId: string,
  id: string,
  name: string,
): Promise<Trajectory | Conflict | NotFound> {
  try {
    const rows = await db.query<TrajectoryRow>(
      `UPDATE app.trajectories SET name = :name WHERE id = :id::uuid AND user_id = :userId::uuid RETURNING ${COLUMNS}`,
      { id, userId, name },
    );
    const row = rows[0];
    if (row === undefined) return { kind: "not-found" };
    return toTrajectory(row);
  } catch (error) {
    const conflict = conflictOf(error, undefined, name);
    if (conflict !== undefined) return conflict;
    throw error;
  }
}

export async function deleteTrajectory(db: Db, userId: string, id: string): Promise<boolean> {
  const rows = await db.query<{ id: string }>(
    "DELETE FROM app.trajectories WHERE id = :id::uuid AND user_id = :userId::uuid RETURNING id",
    { id, userId },
  );
  return rows.length > 0;
}
