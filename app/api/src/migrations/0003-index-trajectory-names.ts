import type { Migration } from "../migrate.ts";

export const indexTrajectoryNames: Migration = {
  id: "0003-index-trajectory-names",
  get sql(): string {
    throw new Error("not implemented");
  },
};
