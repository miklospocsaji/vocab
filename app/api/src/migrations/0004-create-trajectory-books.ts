import type { Migration } from "../migrate.ts";

export const createTrajectoryBooks: Migration = {
  id: "0004-create-trajectory-books",
  sql: `CREATE TABLE app.trajectory_books (
  trajectory_id uuid NOT NULL REFERENCES app.trajectories (id) ON DELETE CASCADE,
  kindle_id text NOT NULL,
  title text,
  authors text,
  language text,
  PRIMARY KEY (trajectory_id, kindle_id)
)`,
};
