import { describe, expect, it } from "vitest";
import { migrations } from "../src/migrations/index.ts";

describe("browse migration", () => {
  it("keeps the earlier migrations in place", () => {
    expect(migrations.map((m) => m.id).slice(0, 6)).toEqual([
      "0001-create-users",
      "0002-create-trajectories",
      "0003-index-trajectory-names",
      "0004-create-trajectory-books",
      "0005-create-trajectory-words",
      "0006-create-trajectory-lookups",
    ]);
  });
});
