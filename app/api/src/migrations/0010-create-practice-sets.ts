import type { Migration } from "../migrate.ts";

// One statement (the runner runs one per migration), so the two tables and their indexes share a
// DO block. A deleted set only gets its `deleted_at`, so that its answers stay. The index on the
// words keeps the cascade from a deleted trajectory's words fast.
export const createPracticeSets: Migration = {
  id: "0010-create-practice-sets",
  sql: `DO $migration$
BEGIN
  CREATE TABLE app.practice_sets (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    trajectory_id uuid NOT NULL REFERENCES app.trajectories (id) ON DELETE CASCADE,
    name text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    deleted_at timestamptz
  );
  CREATE INDEX practice_sets_trajectory_idx ON app.practice_sets (trajectory_id);
  CREATE TABLE app.practice_set_words (
    set_id uuid NOT NULL REFERENCES app.practice_sets (id) ON DELETE CASCADE,
    trajectory_id uuid NOT NULL,
    word_kindle_id text NOT NULL,
    PRIMARY KEY (set_id, word_kindle_id),
    FOREIGN KEY (trajectory_id, word_kindle_id)
      REFERENCES app.trajectory_words (trajectory_id, kindle_id) ON DELETE CASCADE
  );
  CREATE INDEX practice_set_words_word_idx ON app.practice_set_words (trajectory_id, word_kindle_id);
END
$migration$`,
};
