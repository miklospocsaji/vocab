import type { Migration } from "../migrate.ts";

// The primary key is the rule "one answer per word of a session", and the foreign key refuses a
// word outside the session. `answer_ms` is a bigint: a page left open for more than 24 days would
// overflow an integer, and its answer could then never be saved.
export const createPracticeAnswers: Migration = {
  id: "0012-create-practice-answers",
  sql: `CREATE TABLE app.practice_answers (
  session_id uuid NOT NULL,
  word_kindle_id text NOT NULL,
  hint_used boolean NOT NULL,
  result text NOT NULL CHECK (result IN ('right', 'wrong', 'dont-know')),
  answer_ms bigint NOT NULL CHECK (answer_ms >= 0),
  answered_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, word_kindle_id),
  FOREIGN KEY (session_id, word_kindle_id)
    REFERENCES app.practice_session_words (session_id, word_kindle_id) ON DELETE CASCADE
)`,
};
