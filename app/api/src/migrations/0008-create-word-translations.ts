import type { Migration } from "../migrate.ts";

export const createWordTranslations: Migration = {
  id: "0008-create-word-translations",
  sql: `CREATE TABLE app.word_translations (
  trajectory_id uuid NOT NULL,
  word_kindle_id text NOT NULL,
  lemma text NOT NULL,
  meanings jsonb NOT NULL,
  sentences jsonb NOT NULL,
  model_id text NOT NULL,
  input_tokens integer NOT NULL,
  output_tokens integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (trajectory_id, word_kindle_id),
  FOREIGN KEY (trajectory_id, word_kindle_id)
    REFERENCES app.trajectory_words (trajectory_id, kindle_id) ON DELETE CASCADE
)`,
};
