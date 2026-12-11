import type { Migration } from "../migrate.ts";

export const createTrajectories: Migration = {
  id: "0002-create-trajectories",
  get sql(): string {
    throw new Error("not implemented");
  },
};
