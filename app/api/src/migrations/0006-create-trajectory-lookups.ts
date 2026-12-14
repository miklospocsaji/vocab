import type { Migration } from "../migrate.ts";

export const createTrajectoryLookups: Migration = {
  id: "0006-create-trajectory-lookups",
  sql: `CREATE TABLE app.trajectory_lookups (
  trajectory_id uuid NOT NULL REFERENCES app.trajectories (id) ON DELETE CASCADE,
  kindle_id text NOT NULL,
  word_kindle_id text NOT NULL,
  book_kindle_id text NOT NULL,
  usage text,
  looked_up_at bigint,
  PRIMARY KEY (trajectory_id, kindle_id),
  FOREIGN KEY (trajectory_id, word_kindle_id) REFERENCES app.trajectory_words (trajectory_id, kindle_id) ON DELETE CASCADE,
  FOREIGN KEY (trajectory_id, book_kindle_id) REFERENCES app.trajectory_books (trajectory_id, kindle_id) ON DELETE CASCADE
)`,
};
