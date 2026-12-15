import type { Db } from "../db/db.ts";

// Browse routes (change add-browse-a-trajectory-s-words). Stub: the implementer fills it in.

export interface BrowseResult {
  readonly statusCode: number;
  readonly headers: Record<string, string>;
  readonly body: string;
}

export function handleBrowse(
  _db: Db,
  _caller: { sub: string },
  _request: { routeKey: string; rawPath: string; rawQueryString: string; id?: string },
): Promise<BrowseResult> {
  return Promise.reject(new Error("not implemented"));
}
