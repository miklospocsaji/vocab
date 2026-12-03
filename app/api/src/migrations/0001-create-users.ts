import type { Migration } from "../migrate.ts";

export const createUsers: Migration = {
  id: "0001-create-users",
  sql: `CREATE TABLE app.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sub text NOT NULL UNIQUE,
  email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
)`,
};
