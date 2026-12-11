import { PGlite } from "@electric-sql/pglite";
import { ApiErrorResponse, Trajectory, TrajectoryListResponse } from "@vocab/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../src/db/db.ts";
import { createPgliteDb } from "../src/db/pglite.ts";
import { handleTrajectories } from "../src/handlers/trajectories.ts";
import { migrate } from "../src/migrate.ts";
import { migrations } from "../src/migrations/index.ts";

let pglite: PGlite;
let db: Db;

beforeEach(async () => {
  pglite = await PGlite.create();
  db = createPgliteDb(pglite);
  await migrate(db, migrations, { reset: false });
});

afterEach(async () => {
  await pglite.close();
});

function call(
  sub: string,
  routeKey: string,
  body?: unknown,
): Promise<{ statusCode: number; headers: Record<string, string>; body: string }> {
  const request: { routeKey: string; body?: string } = { routeKey };
  if (body !== undefined) request.body = JSON.stringify(body);
  return handleTrajectories(
    db,
    { sub, accessToken: "t" },
    () => Promise.resolve({ sub, email: `${sub}@example.com` }),
    request,
  );
}

const post = (sub: string, body: unknown) => call(sub, "POST /trajectories", body);
const list = async (sub: string) =>
  TrajectoryListResponse.parse(JSON.parse((await call(sub, "GET /trajectories")).body)).trajectories;

async function expectRefused(sub: string, status: number, body: unknown): Promise<void> {
  const res = await post(sub, body);
  expect(res.statusCode).toBe(status);
  expect(ApiErrorResponse.parse(JSON.parse(res.body)).message.length).toBeGreaterThan(0);
  const count = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM app.trajectories");
  expect(count[0]?.n).toBe(status === 409 ? 1 : 0);
}

describe("GET /trajectories", () => {
  it("Scenario: Trajectories are listed oldest first", async () => {
    const a = await post("sub-1", { foreignLanguage: "de", ownLanguage: "hu", name: "A" });
    const b = await post("sub-1", { foreignLanguage: "en", ownLanguage: "hu", name: "B" });
    await post("sub-2", { foreignLanguage: "fr", ownLanguage: "hu", name: "Other" });
    expect(a.statusCode).toBe(201);
    expect(b.statusCode).toBe(201);
    const res = await call("sub-1", "GET /trajectories");
    expect(res.statusCode).toBe(200);
    const parsed = TrajectoryListResponse.parse(JSON.parse(res.body));
    expect(parsed.trajectories.map((t) => t.name)).toEqual(["A", "B"]);
  });

  it("Scenario: New caller gets an empty list", async () => {
    const res = await call("sub-new", "GET /trajectories");
    expect(res.statusCode).toBe(200);
    expect(TrajectoryListResponse.parse(JSON.parse(res.body))).toEqual({ trajectories: [] });
    const users = await db.query("SELECT id FROM app.users WHERE sub = 'sub-new'");
    expect(users).toHaveLength(1);
  });
});

describe("POST /trajectories", () => {
  it("Scenario: Create answers 201 with the trajectory", async () => {
    const res = await post("sub-1", { foreignLanguage: "de", ownLanguage: "hu", name: "German reading" });
    expect(res.statusCode).toBe(201);
    const t = Trajectory.parse(JSON.parse(res.body));
    expect(t).toMatchObject({ name: "German reading", foreignLanguage: "de", ownLanguage: "hu" });
  });

  it("Scenario: Missing name defaults to the language pair", async () => {
    const res = await post("sub-1", { foreignLanguage: "en", ownLanguage: "hu" });
    expect(res.statusCode).toBe(201);
    expect(Trajectory.parse(JSON.parse(res.body)).name).toBe("English → Hungarian");
  });

  it("Scenario: Duplicate language pair is refused with 409", async () => {
    await post("sub-1", { foreignLanguage: "en", ownLanguage: "hu" });
    await expectRefused("sub-1", 409, { foreignLanguage: "en", ownLanguage: "hu", name: "Another" });
    expect((await list("sub-1")).filter((t) => t.foreignLanguage === "en" && t.ownLanguage === "hu")).toHaveLength(1);
  });

  it("Scenario: Duplicate name on create is refused with 409", async () => {
    await post("sub-1", { foreignLanguage: "en", ownLanguage: "hu", name: "Books" });
    await expectRefused("sub-1", 409, { foreignLanguage: "de", ownLanguage: "hu", name: "books" });
  });

  it("Scenario: Unknown language code is refused", async () => {
    await expectRefused("sub-1", 400, { foreignLanguage: "xx", ownLanguage: "hu" });
  });

  it("Scenario: Equal languages are refused", async () => {
    await expectRefused("sub-1", 400, { foreignLanguage: "en", ownLanguage: "en" });
  });

  it("Scenario: Blank name is refused", async () => {
    await expectRefused("sub-1", 400, { foreignLanguage: "en", ownLanguage: "hu", name: "   " });
  });

  it("Scenario: Name over 60 characters is refused", async () => {
    await expectRefused("sub-1", 400, { foreignLanguage: "en", ownLanguage: "hu", name: "x".repeat(61) });
  });

  it("Scenario: Surrounding spaces are trimmed", async () => {
    const res = await post("sub-1", { foreignLanguage: "en", ownLanguage: "hu", name: "  Novels  " });
    expect(res.statusCode).toBe(201);
    expect(Trajectory.parse(JSON.parse(res.body)).name).toBe("Novels");
  });
});
