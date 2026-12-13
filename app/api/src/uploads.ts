import type { VocabSelection } from "@vocab/contracts";
import type { Db } from "./db/db.ts";

export function findOwnTrajectory(
  _db: Db,
  _sub: string,
  _id: string,
): Promise<{ id: string; foreignLanguage: string } | undefined> {
  return Promise.reject(new Error("not implemented"));
}

export function storeUpload(
  _db: Db,
  _trajectoryId: string,
  _selection: VocabSelection,
): Promise<{ booksAdded: number; wordsAdded: number; lookupsAdded: number }> {
  return Promise.reject(new Error("not implemented"));
}
