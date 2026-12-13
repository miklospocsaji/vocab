import type { Migration } from "../migrate.ts";

export const createTrajectoryWords: Migration = {
  id: "0005-create-trajectory-words",
  sql: `CREATE TABLE app.trajectory_words (
  trajectory_id uuid NOT NULL REFERENCES app.trajectories (id) ON DELETE CASCADE,
  kindle_id text NOT NULL,
  word text,
  stem text,
  language text,
  PRIMARY KEY (trajectory_id, kindle_id)
)`,
};
