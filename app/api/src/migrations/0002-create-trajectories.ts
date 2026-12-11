import type { Migration } from "../migrate.ts";

export const createTrajectories: Migration = {
  id: "0002-create-trajectories",
  sql: `CREATE TABLE app.trajectories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app.users (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60 AND name = btrim(name)),
  foreign_language text NOT NULL CHECK (foreign_language ~ '^[a-z]{2}$'),
  own_language text NOT NULL CHECK (own_language ~ '^[a-z]{2}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT trajectories_languages_differ CHECK (foreign_language <> own_language),
  CONSTRAINT trajectories_user_pair_key UNIQUE (user_id, foreign_language, own_language)
)`,
};
