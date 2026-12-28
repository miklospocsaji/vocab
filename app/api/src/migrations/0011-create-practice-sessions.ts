import type { Migration } from "../migrate.ts";

// One DO block, as in 0010. The partial unique index is the rule "at most one unfinished session
// per set". `position` is the word's place in the session's order, fixed when it starts.
export const createPracticeSessions: Migration = {
  id: "0011-create-practice-sessions",
  sql: `DO $migration$
BEGIN
  CREATE TABLE app.practice_sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    set_id uuid NOT NULL REFERENCES app.practice_sets (id) ON DELETE CASCADE,
    started_at timestamptz NOT NULL DEFAULT now(),
    ended_at timestamptz
  );
  CREATE INDEX practice_sessions_set_idx ON app.practice_sessions (set_id);
  CREATE UNIQUE INDEX practice_sessions_one_unfinished_idx
    ON app.practice_sessions (set_id) WHERE ended_at IS NULL;
  CREATE TABLE app.practice_session_words (
    session_id uuid NOT NULL REFERENCES app.practice_sessions (id) ON DELETE CASCADE,
    trajectory_id uuid NOT NULL,
    word_kindle_id text NOT NULL,
    position integer NOT NULL CHECK (position > 0),
    PRIMARY KEY (session_id, word_kindle_id),
    UNIQUE (session_id, position),
    FOREIGN KEY (trajectory_id, word_kindle_id)
      REFERENCES app.trajectory_words (trajectory_id, kindle_id) ON DELETE CASCADE
  );
  CREATE INDEX practice_session_words_word_idx ON app.practice_session_words (trajectory_id, word_kindle_id);
END
$migration$`,
};
