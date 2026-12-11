import type { Language, Trajectory } from "@vocab/contracts";
import type { Db } from "./db/db.ts";

export interface Conflict {
  readonly kind: "conflict";
  readonly message: string;
}

export interface NotFound {
  readonly kind: "not-found";
}

export function listTrajectories(_db: Db, _userId: string): Promise<Trajectory[]> {
  return Promise.reject(new Error("not implemented"));
}

export function createTrajectory(
  _db: Db,
  _userId: string,
  _input: { foreignLanguage: Language; ownLanguage: Language; name: string },
): Promise<Trajectory | Conflict> {
  return Promise.reject(new Error("not implemented"));
}

export function renameTrajectory(
  _db: Db,
  _userId: string,
  _id: string,
  _name: string,
): Promise<Trajectory | Conflict | NotFound> {
  return Promise.reject(new Error("not implemented"));
}

export function deleteTrajectory(_db: Db, _userId: string, _id: string): Promise<boolean> {
  return Promise.reject(new Error("not implemented"));
}
