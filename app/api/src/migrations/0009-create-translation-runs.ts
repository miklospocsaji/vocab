import type { Migration } from "../migrate.ts";

// One statement (the runner runs one per migration), so the two tables and the index share a DO
// block. The partial unique index is the rule "at most one unfinished run per trajectory".
export const createTranslationRuns: Migration = {
  id: "0009-create-translation-runs",
  sql: `DO $migration$
BEGIN
  CREATE TABLE app.translation_runs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    trajectory_id uuid NOT NULL REFERENCES app.trajectories (id) ON DELETE CASCADE,
    scope text NOT NULL CHECK (scope IN ('missing', 'all', 'selected')),
    book_kindle_id text,
    word_count integer NOT NULL CHECK (word_count > 0),
    started_at timestamptz NOT NULL DEFAULT now(),
    progressed_at timestamptz NOT NULL DEFAULT now(),
    ended_at timestamptz
  );
  CREATE UNIQUE INDEX translation_runs_one_unfinished_idx
    ON app.translation_runs (trajectory_id) WHERE ended_at IS NULL;
  CREATE TABLE app.translation_run_words (
    run_id uuid NOT NULL REFERENCES app.translation_runs (id) ON DELETE CASCADE,
    trajectory_id uuid NOT NULL,
    word_kindle_id text NOT NULL,
    state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'translated', 'failed')),
    tries smallint NOT NULL DEFAULT 0,
    had_translation boolean NOT NULL,
    PRIMARY KEY (run_id, word_kindle_id),
    FOREIGN KEY (trajectory_id, word_kindle_id)
      REFERENCES app.trajectory_words (trajectory_id, kindle_id) ON DELETE CASCADE
  );
END
$migration$`,
};
