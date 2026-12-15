import type { Trajectory, TrajectoryDetailResponse } from "@vocab/contracts";
import type { Db } from "./db/db.ts";

// Browse queries (change add-browse-a-trajectory-s-words). Stub: the implementer fills it in.

export function getTrajectoryDetail(_db: Db, _trajectory: Trajectory): Promise<TrajectoryDetailResponse> {
  return Promise.reject(new Error("not implemented"));
}
