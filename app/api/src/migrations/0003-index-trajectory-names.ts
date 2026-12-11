import type { Migration } from "../migrate.ts";

export const indexTrajectoryNames: Migration = {
  id: "0003-index-trajectory-names",
  sql: "CREATE UNIQUE INDEX trajectories_user_name_key ON app.trajectories (user_id, lower(name))",
};
